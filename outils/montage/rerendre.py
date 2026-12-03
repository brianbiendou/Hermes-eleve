"""Refait la vidéo d'un montage SANS IA, avec les retraits que tu as faits dans le Studio (contrat : outils/montage/CONTRAT-RUSH.md).

    python -X utf8 outils/rendu_seul.py -- python -X utf8 outils/montage/rerendre.py <slug> --qualite apercu|final [--suivi donnees/travaux/<id>.json]

Lit montage/retraits.json ({ elements: [ids de timeline.json], mots: [indices] }) et la timeline reconstruite en mémoire
(mêmes ids que timeline.py), puis :
- retire les morceaux du rush et les mots : la plage est coupée, tout ce qui suit avance (image, sous-titres, sons) ;
- retire une scène, un élément, un sous-titre : masqué dans une COPIE de la composition (liens physiques) ;
- retire un effet (punch-in, secousse, glitch…) : ses appels GSAP sont enlevés de la copie ;
- retire un bruitage ou la musique : refait le mixage du kit (voix -14 LUFS, musique -20 dB avec ducking, bruitages
  -10 dB, ensemble à -14 LUFS, crête sous -1 dBTP), ou coupe le clip <audio> dans la copie.
apercu : 1080p rapide -> montage/rendus/apercu.mp4. final : rendu comme l'original (4K si l'original l'était), contrôle,
puis livraison comme /montage section 6 (versions/v(N+1).mp4, mots, lien livraison/, ancienne version supprimée après).
Rien ne touche aux fichiers d'origine avant que le rendu final soit contrôlé. Dernière ligne de la sortie : un JSON.
Codes : 0 fini, 2 demande impossible, 1 panne technique.
"""
import argparse
import array
import contextlib
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import traceback
import wave
from datetime import datetime, timezone

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import timeline as T  # noqa: E402

RACINE = T.RACINE
Erreur = T.Erreur


class Echec(Exception):
    """Panne technique (ffmpeg, HyperFrames, contrôle raté) : code 1, les originaux sont intacts."""


def journal(msg):
    print(msg, flush=True)


def maintenant():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---------------------------------------------------------------- suivi, verrou
class Suivi:
    def __init__(self, etat):
        self.etat = etat
        self.dernier = 0.0

    def _node(self, *args):
        if not self.etat:
            return True
        try:
            r = subprocess.run(["node", os.path.join(RACINE, "outils", "suivi.mjs"), self.etat, *args], capture_output=True,
                               text=True, encoding="utf-8", errors="replace", cwd=RACINE)
            return r.returncode == 0
        except OSError:
            return False

    def etape(self, ident, texte):
        journal(f"[{ident}] {texte}")
        if self.etat and not self._node("etape", ident, texte):
            self._node("message", texte)

    def message(self, texte, force=False):
        if force or time.time() - self.dernier >= 4:
            self.dernier = time.time()
            journal(texte)
            self._node("message", texte)

    def fini(self, res):
        self._node("fini", json.dumps(res, ensure_ascii=False))

    def erreur(self, msg):
        self._node("erreur", msg)


@contextlib.contextmanager
def verrou():
    """Un seul rendu lourd sur le PC : sous rendu_seul.py on est déjà dans la file, sinon on prend le même verrou."""
    if os.environ.get("RENDU_SEUL_ACTIF"):
        yield
        return
    sys.path.insert(0, os.path.join(RACINE, "outils"))
    import rendu_seul
    rendu_seul.prendre("rerendre.py " + " ".join(sys.argv[1:]))
    os.environ["RENDU_SEUL_ACTIF"] = "1"
    if os.name == "nt":
        try:
            import ctypes
            ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)  # sous la normale
        except Exception:
            pass
    try:
        yield
    finally:
        try:
            os.remove(rendu_seul.VERROU)
        except OSError:
            pass


# ---------------------------------------------------------------- ffmpeg
FF = ["ffmpeg", "-hide_banner", "-y", "-v", "error", "-filter_threads", "2"]


def lancer(cmd, quoi, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)
    if r.returncode != 0:
        raise Echec(f"{quoi} a échoué : {(r.stderr or r.stdout or '').strip()[-700:]}")
    return r


def script_filtre(dossier, nom, parts):
    f = os.path.join(dossier, nom)
    with open(f, "w", encoding="utf-8") as h:
        h.write(";\n".join(parts))
    return f


def mesure(f):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", f, "-af", "loudnorm=print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    blocs = re.findall(r"\{[^{}]*\}", r.stderr)
    if not blocs:
        raise Echec(f"Mesure du volume impossible sur {os.path.basename(f)}")
    return json.loads(blocs[-1])


def normaliser(src, dst, cible=-14.0, crete=-1.5, limiteur=False):
    """loudnorm en deux passes, comme mixer.py du kit."""
    m = mesure(src)
    try:
        i = float(m["input_i"])
    except ValueError:
        i = float("-inf")
    if not math.isfinite(i) or i < -70:
        lancer(FF + ["-i", src, "-ar", "48000", "-c:a", "pcm_s24le", dst], "La conversion du son")
        return
    af = (f"loudnorm=I={cible}:TP={crete}:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
          f"measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    if limiteur:
        af += ",alimiter=limit=0.85:level=false"
    lancer(FF + ["-i", src, "-af", af, "-ar", "48000", "-c:a", "pcm_s24le", dst], "La normalisation du son")


def couper_son(dossier, nom, source, segs, duree_source, entree_pad=True):
    """Garde les plages segs (temps de la source) d'un son, avec un fondu de 6 à 8 ms à chaque raccord."""
    n = len(segs)
    tete = "[0:a]aformat=sample_rates=48000:channel_layouts=stereo" + (f",apad=whole_dur={duree_source:.5f}" if entree_pad else "")
    parts = [tete + ((f",asplit={n}" + "".join(f"[s{k}]" for k in range(n))) if n > 1 else "[s0]")]
    for k, (a, b) in enumerate(segs):
        fondu = f",afade=t=in:d=0.006,afade=t=out:st={max(0.0, b - a - 0.008):.5f}:d=0.008" if n > 1 else ""
        parts.append(f"[s{k}]atrim=start={a:.5f}:end={b:.5f},asetpts=PTS-STARTPTS{fondu}[a{k}]")
    parts.append("".join(f"[a{k}]" for k in range(n)) + f"concat=n={n}:v=0:a=1[ao]")
    f = script_filtre(dossier, f"filtre-{nom}.txt", parts)
    sortie = os.path.join(dossier, f"{nom}.wav")
    lancer(FF + ["-i", source, "-filter_complex_script", f, "-map", "[ao]", "-ar", "48000", "-c:a", "pcm_s24le", sortie], f"La coupe du son ({nom})")
    return sortie


def enveloppe(wav):
    """dB par tranche de 10 ms d'un wav mono 16 bits."""
    with wave.open(wav) as w:
        sr = w.getframerate()
        a = array.array("h", w.readframes(w.getnframes()))
    pas = int(sr * 0.01)
    res = []
    for i in range(0, len(a) - pas + 1, pas):
        s = a[i:i + pas]
        res.append(20 * math.log10(math.sqrt(sum(x * x for x in s) / pas) / 32768 + 1e-9))
    return res


# ---------------------------------------------------------------- copie de travail
IGNORES = {".hyperframes", "renders", "snapshots", "node_modules", "rendus", "__pycache__"}


def copier_lie(src, dst):
    """Copie d'un dossier par liens physiques (rien n'est dupliqué, l'original n'est jamais réécrit : on remplace les liens)."""
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    for racine, dossiers, fichiers in os.walk(src, followlinks=True):
        dossiers[:] = [d for d in dossiers if d not in IGNORES]
        rel = os.path.relpath(racine, src)
        cible = dst if rel == "." else os.path.join(dst, rel)
        os.makedirs(cible, exist_ok=True)
        for f in fichiers:
            s, d = os.path.join(racine, f), os.path.join(cible, f)
            try:
                os.link(s, d)
            except OSError:
                shutil.copy2(s, d)


def ecrire_texte(f, texte):
    tmp = f"{f}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as h:
        h.write(texte)
    T.remplacer(tmp, f)


def injecter_css(texte, css):
    bloc = f'<style id="hermes-retraits">{css}</style>'
    for motif in (r"</head>", ):
        m = re.search(motif, texte, re.I)
        if m:
            return texte[:m.start()] + bloc + texte[m.start():]
    for motif in (r"<template[^>]*>", r"<body[^>]*>"):
        m = re.search(motif, texte, re.I)
        if m:
            return texte[:m.end()] + bloc + texte[m.end():]
    return bloc + texte


def rendre_muet(texte, ident):
    motif = re.compile(r'<audio\b[^>]*\bid\s*=\s*"' + re.escape(ident) + r'"[^>]*>', re.I)

    def f(m):
        tag = m.group(0)
        if re.search(r'data-volume\s*=\s*"[^"]*"', tag):
            return re.sub(r'data-volume\s*=\s*"[^"]*"', 'data-volume="0"', tag)
        return tag[:-1].rstrip("/") + ' data-volume="0" muted>'
    return motif.sub(f, texte, count=1)


def modifications(interne, ids):
    """Ce qu'il faut changer dans la composition pour ces éléments : masques CSS, appels GSAP, clips <audio>."""
    masques, tweens, audio = [], [], []
    for ident in ids:
        el = interne["els"].get(ident)
        if el is None:
            continue
        i = el["_i"]
        if el["genre"] == "effet":
            tweens += i["tweens"]
        elif el["genre"] in ("bruitage", "musique", "voix") and i.get("audio"):
            if el["genre"] != "voix":
                audio += i["audio"]
        elif i.get("masques"):
            masques += i["masques"]
    return masques, tweens, audio


def preparer_copie(interne, dossier, masques, tweens, audio):
    princ = interne["princ"]
    src = os.path.dirname(princ.chemin)
    par_fichier = {}
    for f, sel in masques:
        par_fichier.setdefault(f, {"masques": [], "tweens": [], "audio": []})["masques"].append(sel)
    for tw in tweens:
        par_fichier.setdefault(tw["fichier"], {"masques": [], "tweens": [], "audio": []})["tweens"].append(tw["span"])
    for f, ident in audio:
        par_fichier.setdefault(f, {"masques": [], "tweens": [], "audio": []})["audio"].append(ident)
    textes = {}
    for f, mods in par_fichier.items():
        with open(f, encoding="utf-8-sig") as h:
            texte = h.read()
        for a, b in sorted(set(mods["tweens"]), reverse=True):
            texte = texte[:a] + "0" + texte[b:]
        for ident in mods["audio"]:
            texte = rendre_muet(texte, ident)
        if mods["masques"]:
            sels = sorted(set(mods["masques"]))
            css = (",".join(sels) + "{opacity:0!important;visibility:hidden!important}"
                   + ",".join(f"{s} *" for s in sels) + "{visibility:hidden!important}")
            texte = injecter_css(texte, css)
        textes[os.path.relpath(f, src)] = texte
    empreinte = hashlib.sha1(json.dumps([T.empreinte_fichier(princ.chemin), sorted(textes.items())]).encode()).hexdigest()
    return textes, empreinte


def ecrire_copie(interne, dossier, textes):
    dst = os.path.join(dossier, "hyperframes")
    copier_lie(os.path.dirname(interne["princ"].chemin), dst)
    for rel, texte in textes.items():
        f = os.path.join(dst, rel)
        if os.path.exists(f):
            os.remove(f)  # on casse le lien physique avant d'écrire : l'original reste tel quel
        ecrire_texte(f, texte)
    return dst


# ---------------------------------------------------------------- rendu HyperFrames
def commande_hyperframes():
    env = os.environ.get("HERMES_HYPERFRAMES")
    if env:
        try:
            v = json.loads(env)
            return v if isinstance(v, list) else [str(v)]
        except ValueError:
            return env.split()
    return [shutil.which("npx") or "npx", "hyperframes"]


def resolution(interne, qualite):
    if qualite == "apercu":
        return None
    p, v = interne["princ"], interne["video"]
    if not (p.largeur and p.hauteur and v.get("largeur") and v.get("hauteur")):
        return None
    if v["hauteur"] / p.hauteur >= 1.9:
        return "portrait-4k" if p.hauteur > p.largeur else "landscape-4k" if p.largeur > p.hauteur else "square-4k"
    return None


def rendre_composition(interne, dossier_hf, sortie, qualite, suivi):
    fps = int(round(interne["fps"]))
    cmd = commande_hyperframes() + ["render", dossier_hf, "-o", sortie, "--quality", "draft" if qualite == "apercu" else "high",
                                    "--workers", "3", "--fps", str(fps)]
    res = resolution(interne, qualite)
    if res:
        cmd += ["--resolution", res]
    env = dict(os.environ, PRODUCER_PAGE_NAVIGATION_TIMEOUT_MS="300000", PRODUCER_PLAYER_READY_TIMEOUT_MS="300000")
    log = sortie + ".log"
    if os.path.exists(sortie):
        os.remove(sortie)
    with open(log, "w", encoding="utf-8") as j:
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
                             cwd=RACINE, env=env)
        for ligne in p.stdout:
            j.write(ligne)
            m = re.match(r"@hf-progress (\{.*\})", ligne.strip())
            if m:
                try:
                    pct = json.loads(m.group(1)).get("pct")
                except ValueError:
                    pct = None
                if pct is not None:
                    suivi.message(f"Rendu de l'image : {pct} %")
        code = p.wait()
    if code != 0 or not os.path.isfile(sortie) or os.path.getsize(sortie) == 0:
        with open(log, encoding="utf-8", errors="replace") as h:
            fin = h.read()[-600:]
        raise Echec(f"Le rendu HyperFrames a échoué (journal {log}) : {fin.strip()}")


def image_de_base(interne):
    """Le rendu image d'origine (rendus/vN-image.mp4), s'il correspond encore à la composition."""
    ctx, princ = interne["ctx"], interne["princ"]
    rendus = os.path.join(ctx.montage, "rendus")
    if not os.path.isdir(rendus):
        return None
    limite = max(os.path.getmtime(c.chemin) for c in interne["compos"])
    cands = []
    for f in os.listdir(rendus):
        if re.fullmatch(r"v\d+-image\.mp4", f):
            p = os.path.join(rendus, f)
            if os.path.getmtime(p) > limite and abs(T.sonde(p)["duree"] - interne["duree_base"]) <= 0.1:
                cands.append(p)
    return max(cands, key=os.path.getmtime) if cands else None


# ---------------------------------------------------------------- les coupes
def caler(t, fps):
    return round(t * fps) / fps


def plages_de_mots(interne, indices, dossier):
    """Mots retirés -> plages coupées (temps de la vidéo actuelle), calées sur un creux de la voix puis sur les images."""
    mots, fps, duree = interne["mots"], interne["fps"], interne["video"]["duree"]
    if not indices:
        return [], []
    for i in indices:
        if not (0 <= i < len(mots)):
            raise Erreur(f"Mot inconnu : {i} (la transcription a changé, relance timeline.py)")
    # La voix seule si le kit l'a gardée (temps de la composition, la musique ne masque pas les creux), sinon le son
    # de la version actuelle.
    wav = os.path.join(dossier, "voix-actuelle-16k.wav")
    stems, prec, duree_base = interne["stems"], interne["coupes_base"], interne["duree_base"]
    source = stems["voix"] if stems.get("ok") else interne["ctx"].video
    vers_source = (lambda t: T.vers_base(t, prec, duree_base)) if stems.get("ok") else (lambda t: t)
    try:
        lancer(FF + ["-i", source, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], "L'extraction du son")
        env_source = enveloppe(wav)
    except Echec:
        env_source = None
    env = [env_source[min(len(env_source) - 1, int(vers_source(k * 0.01) / 0.01))] for k in range(int(duree / 0.01) + 1)] if env_source else None

    # Whisper place les frontières à 40 ou 60 ms près : on coupe dans le creux d'énergie le plus proche (la fermeture
    # d'un « d », la fin d'une nasale), cherché à 80 ms autour de la frontière sans entrer dans la moitié d'un mot
    # voisin, puis sur la plus silencieuse des deux images qui l'encadrent.
    def creux(cible, lo, hi):
        if not env:
            return caler(cible, fps)
        k0 = int(round(cible / 0.01))
        ks = range(max(0, int(math.floor(max(lo, cible - 0.08) / 0.01))), min(len(env), int(math.ceil(min(hi, cible + 0.08) / 0.01)) + 1))
        k = min(ks, key=lambda x: (round(env[x], 1), abs(x - k0)), default=k0)
        t = (k + 0.5) * 0.01
        bas, haut = math.floor(t * fps) / fps, math.ceil(t * fps) / fps
        niveau = lambda x: env[min(len(env) - 1, max(0, int(x / 0.01)))]  # noqa: E731
        return bas if niveau(bas) <= niveau(haut) else haut

    def milieu(w):
        return (w["debut"] + w["fin"]) / 2

    groupes, cur = [], []
    for i in sorted(set(indices)):
        if cur and i == cur[-1] + 1:
            cur.append(i)
        else:
            if cur:
                groupes.append(cur)
            cur = [i]
    if cur:
        groupes.append(cur)
    plages = []
    for g in groupes:
        i, j = g[0], g[-1]
        a, b = mots[i]["debut"], mots[j]["fin"]
        if i == 0:
            debut = 0.0
        else:
            avant = mots[i - 1]["fin"]
            cible = (avant + a) / 2 if a - avant < 0.3 else a - 0.05
            debut = creux(cible, milieu(mots[i - 1]), milieu(mots[i]))
        if j == len(mots) - 1:
            fin = duree
        else:
            apres = mots[j + 1]["debut"]
            cible = (b + apres) / 2 if apres - b < 0.3 else b + 0.05
            fin = creux(cible, milieu(mots[j]), milieu(mots[j + 1]))
        if fin - debut >= 0.5 / fps:
            plages.append([debut, fin])
    return plages, [mots[i]["mot"] for g in groupes for i in g]


def mots_recales(mots, retires, coupes_cur):
    res = []
    for w in mots:
        if w["i"] in retires:
            continue
        coupe = sum(max(0.0, min(b, w["fin"]) - max(a, w["debut"])) for a, b in coupes_cur)
        if coupe >= 0.5 * max(0.01, w["fin"] - w["debut"]):
            continue
        res.append({"mot": w["mot"], "debut": round(T.vers_courant(w["debut"], coupes_cur), 3), "fin": round(T.vers_courant(w["fin"], coupes_cur), 3)})
    return res


# ---------------------------------------------------------------- le son du kit
def mixer_stems(interne, coupes_base, bruits_retires, sans_musique, dossier, avec_sans_musique):
    st, duree_base = interne["stems"], interne["duree_base"]
    segs = T.gardees(coupes_base, duree_base)
    duree = sum(b - a for a, b in segs)
    voix = couper_son(dossier, "voix-coupee", st["voix"], segs, duree_base)
    voix14 = os.path.join(dossier, "voix-14.wav")
    normaliser(voix, voix14, -14, -1.5)
    mus = None
    if st.get("musique") and not sans_musique:
        mus14 = os.path.join(dossier, "musique-14.wav")
        normaliser(st["musique"], mus14, -14, -2)
        L = T.duree_son(mus14)
        copies = max(2, int(math.ceil((duree + 2) / max(1.0, L - 2))) + 1)
        parts, prec = [], "[0:a]"
        for k in range(1, copies):
            parts.append(f"{prec}[{k}:a]acrossfade=d=2:c1=tri:c2=tri[x{k}]")
            prec = f"[x{k}]"
        parts.append(f"{prec}atrim=0:{duree:.5f},volume=-20dB,afade=t=out:st={max(0.0, duree - 0.4):.5f}:d=0.4[m]")
        mus = os.path.join(dossier, "musique-boucle.wav")
        f = script_filtre(dossier, "filtre-musique.txt", parts)
        lancer(FF + sum((["-i", mus14] for _ in range(copies)), []) + ["-filter_complex_script", f, "-map", "[m]", "-ar", "48000",
                                                                        "-c:a", "pcm_s24le", mus], "La musique de fond")
    id_bruit = {el["_i"]["bruit"]: el["id"] for el in interne["els"].values() if "bruit" in el["_i"]}
    bruits = []
    for k, b in enumerate(st["sons"]["bruitages"]):
        t, f = T.num(b[0], 0.0), str(b[1])
        if id_bruit.get(k) in bruits_retires or any(a <= t < z for a, z in coupes_base):
            continue
        t2 = T.vers_courant(t, coupes_base)
        if t2 < duree - 0.05:
            bruits.append((t2, os.path.join(st["banque"], f)))

    def melange(avec_musique, nom):
        entrees = ["-i", voix14]
        tete = f"[0:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:{duree:.5f}"
        if avec_musique and mus:
            entrees += ["-i", mus]
            parts = [tete + ",asplit=2[v][vsc]", "[1:a]aformat=sample_rates=48000:channel_layouts=stereo[mu]",
                     "[mu][vsc]sidechaincompress=threshold=0.04:ratio=3:attack=20:release=350:makeup=1[mud]"]
            labels = ["[v]", "[mud]"]
        else:
            parts, labels = [tete + "[v]"], ["[v]"]
        for k, (t2, fb) in enumerate(bruits):
            idx = len(entrees) // 2
            entrees += ["-i", fb]
            ms = int(round(t2 * 1000))
            parts.append(f"[{idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=-10dB,adelay={ms}|{ms}[b{k}]")
            labels.append(f"[b{k}]")
        parts.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:duration=first,atrim=0:{duree:.5f}[pre]")
        f = script_filtre(dossier, f"filtre-{nom}.txt", parts)
        brut = os.path.join(dossier, f"{nom}-brut.wav")
        lancer(FF + entrees + ["-filter_complex_script", f, "-map", "[pre]", "-c:a", "pcm_s24le", brut], "Le mixage")
        fin = os.path.join(dossier, f"{nom}.wav")
        normaliser(brut, fin, -14, -1.5, limiteur=True)
        return fin
    mix = melange(True, "mix")
    sans = melange(False, "mix-sans-musique") if (avec_sans_musique and mus) else None
    return mix, sans, len(bruits)


# ---------------------------------------------------------------- assemblage
def assembler(image, segs, fps, son, sortie, qualite, taille, dossier, copier_si_possible):
    """Coupe l'image par indices d'images (trim=start_frame/end_frame, comme nettoyer.py) et pose le son."""
    info = T.sonde(image)
    tout = len(segs) == 1 and segs[0][0] <= 1e-6 and abs(segs[0][1] - info["duree"]) <= 0.5 / fps
    besoin_taille = taille and (info["largeur"], info["hauteur"]) != tuple(taille)
    cmd = FF + ["-threads", "4", "-i", image, "-i", son]
    if tout and not besoin_taille and copier_si_possible:
        cmd += ["-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy"]
    else:
        parts = []
        for k, (a, b) in enumerate(segs):
            parts.append(f"[0:v]trim=start_frame={int(round(a * fps))}:end_frame={int(round(b * fps))},setpts=PTS-STARTPTS[v{k}]")
        parts.append("".join(f"[v{k}]" for k in range(len(segs))) + f"concat=n={len(segs)}:v=1:a=0[vc]")
        echelle = f"scale={taille[0]}:{taille[1]}:flags=lanczos,setsar=1," if besoin_taille else ""
        parts.append(f"[vc]{echelle}format=yuv420p[vo]")
        f = script_filtre(dossier, "filtre-image.txt", parts)
        cmd += ["-filter_complex_script", f, "-map", "[vo]", "-map", "1:a:0", "-c:v", "libx264", "-threads", "4"]
        if qualite == "apercu":
            cmd += ["-preset", "veryfast", "-crf", "23"]
        else:
            cmd += ["-profile:v", "high", "-preset", "medium", "-crf", "18"]
        cmd += ["-pix_fmt", "yuv420p", "-r", str(int(round(fps)))]
    cmd += ["-c:a", "aac", "-b:a", "160k" if qualite == "apercu" else "192k", "-shortest", "-movflags", "+faststart", sortie]
    lancer(cmd, "L'assemblage de la vidéo")


# ---------------------------------------------------------------- le travail
def rerendre(slug, qualite, suivi):
    suivi.etape("preparer", "Je lis la timeline et tes retraits")
    tl, interne = T.construire(slug)
    ctx = interne["ctx"]
    fps, duree_base, duree_cur = interne["fps"], interne["duree_base"], interne["video"]["duree"]
    dossier = os.path.join(ctx.montage, "rendus", "retouche")
    os.makedirs(dossier, exist_ok=True)
    retraits = T.lire_json(os.path.join(ctx.montage, "retraits.json"), {}) or {}
    ids = [str(x) for x in (retraits.get("elements") or [])]
    try:
        indices = sorted({int(x) for x in (retraits.get("mots") or [])})
    except (TypeError, ValueError):
        raise Erreur("retraits.json : « mots » doit être une liste d'indices.")

    # les retraits demandés
    coupes_cur, nouveaux_ids, bruits, musique_retiree = [], [], set(), False
    for ident in ids:
        if ident not in interne["courants"]:
            raise Erreur(f"Élément inconnu : {ident} (la timeline a changé depuis, relance timeline.py)")
        el, a, b = interne["courants"][ident]
        if not el["retirable"]:
            raise Erreur(f"« {el['label']} » ne se retire pas : {el.get('raison') or 'non retirable'}")
        if el["_i"].get("coupe"):
            coupes_cur.append([T.vers_courant(a, interne["coupes_base"]), T.vers_courant(b, interne["coupes_base"])])
        elif el["genre"] == "bruitage" and "bruit" in el["_i"]:
            bruits.add(el["id"])
        elif el["genre"] == "musique" and el["_i"].get("musique"):
            musique_retiree = True
        else:
            nouveaux_ids.append(el["id"])
    plages_mots, mots_retires = plages_de_mots(interne, indices, dossier)
    coupes_cur = T.fusionner([[caler(a, fps), caler(b, fps)] for a, b in coupes_cur] + plages_mots)
    coupes_cur = [[max(0.0, a), min(duree_cur, b)] for a, b in coupes_cur if b - a >= 0.5 / fps]
    if qualite == "final" and not (coupes_cur or nouveaux_ids or bruits or musique_retiree):
        raise Erreur("Rien à retirer : choisis au moins un élément ou un mot avant le rendu final.")

    # cumul depuis la composition d'origine
    prec = interne["coupes_base"]
    coupes_base = T.fusionner(prec + [[T.vers_base(a, prec, duree_base), T.vers_base(b, prec, duree_base)] for a, b in coupes_cur])
    coupes_base = [[caler(a, fps), caler(b, fps)] for a, b in coupes_base]
    segs_base = T.gardees(coupes_base, duree_base)
    segs_base = [[a, b] for a, b in segs_base if b - a >= 0.5 / fps]
    duree_finale = sum(b - a for a, b in segs_base)
    if duree_finale < 1.0:
        raise Erreur("Il ne resterait presque rien de la vidéo : retire moins de choses.")
    ret = ctx.retouches if ctx.retouches_valides else {}
    ids_cumul = list(dict.fromkeys([*(ret.get("elements") or []), *nouveaux_ids]))
    bruits_cumul = set(ret.get("bruits") or []) | bruits
    sans_musique = bool(ret.get("sansMusique")) or musique_retiree

    # l'image
    suivi.etape("rendu", "Je prépare l'image")
    masques_n, tweens_n, audio_n = modifications(interne, nouveaux_ids)
    masques_c, tweens_c, audio_c = modifications(interne, ids_cumul)
    if masques_c or tweens_c or audio_c:
        textes, emp = preparer_copie(interne, dossier, masques_c, tweens_c, audio_c)
    else:
        textes, emp = {}, None
    # Quelle image couper : la composition (temps d'origine, toutes les coupes) ou la version actuelle (nouvelles coupes).
    cache = {q: os.path.join(dossier, f"image-{q}.mp4") for q in ("apercu", "final")}

    def cache_valide(q):
        meta = T.lire_json(cache[q] + ".json") or {}
        return emp is not None and os.path.isfile(cache[q]) and meta.get("empreinte") == emp

    utilisable = [q for q in (("final", "apercu") if qualite == "apercu" else ("final",)) if cache_valide(q)]
    image, temps_image = None, "base"
    if emp is None:
        image = image_de_base(interne)  # la composition n'a jamais été retouchée : son rendu d'origine sert tel quel
    elif utilisable:
        image = cache[utilisable[0]]
    elif masques_n or tweens_n or audio_n:
        dossier_hf = ecrire_copie(interne, dossier, textes)
        suivi.message("Rendu de l'image de la composition retouchée", force=True)
        sortie = cache[qualite] + ".partiel.mp4"
        rendre_composition(interne, dossier_hf, sortie, qualite, suivi)
        T.remplacer(sortie, cache[qualite])
        T.ecrire_json(cache[qualite] + ".json", {"empreinte": emp, "le": maintenant()})
        image = cache[qualite]
    if image is None:  # rien de neuf à masquer : la version actuelle contient déjà tout le reste
        image, temps_image = ctx.video, "courant"
    journal(f"image : {T.relatif(ctx.projet, image)} ({'temps de la composition' if temps_image == 'base' else 'temps de la version actuelle'})")
    segs_image = segs_base if temps_image == "base" else T.gardees(coupes_cur, duree_cur)
    segs_image = [[caler(a, fps), caler(b, fps)] for a, b in segs_image if b - a >= 0.5 / fps]

    # le son
    suivi.etape("son", "Je refais le mixage")
    sans_mus_wav = None
    if interne["stems"]["ok"]:
        son, sans_mus_wav, nb = mixer_stems(interne, coupes_base, bruits_cumul, sans_musique, dossier, qualite == "final")
        journal(f"son : voix recoupée, {nb} bruitages, {'sans' if sans_musique else 'avec'} musique, -14 LUFS")
    else:
        if bruits or musique_retiree:
            raise Erreur("Ce montage n'a pas ses pistes son séparées : impossible de retirer un bruitage ou la musique sans l'IA.")
        src = image if T.sonde(image)["audio"] else ctx.video
        segs_son = segs_image if src == image else [[caler(a, fps), caler(b, fps)] for a, b in T.gardees(coupes_cur, duree_cur)]
        brut = couper_son(dossier, "son-coupe", src, segs_son, T.sonde(src)["duree"])
        son = os.path.join(dossier, "mix.wav")
        normaliser(brut, son, -14, -1.5, limiteur=True)
        journal(f"son : repris de {os.path.basename(src)}, coupé, -14 LUFS")

    # l'assemblage
    suivi.etape("assemblage", "J'assemble la vidéo")
    if qualite == "apercu":
        p = interne["princ"]
        taille = (int(p.largeur), int(p.hauteur)) if p.largeur and p.hauteur and p.hauteur <= 1920 else (1080, 1920)
    else:
        v = interne["video"]
        taille = (v["largeur"], v["hauteur"]) if v.get("largeur") else None
    tmp = os.path.join(dossier, f"{qualite}.partiel.mp4")
    assembler(image, segs_image, fps, son, tmp, qualite, taille, dossier, copier_si_possible=(qualite == "final"))
    attendu = sum(int(round(b * fps)) - int(round(a * fps)) for a, b in segs_image) / fps
    resume = {"coupes": len(coupes_cur), "masques": len(nouveaux_ids), "bruits": len(bruits), "sansMusique": sans_musique}

    if qualite == "apercu":
        dst = os.path.join(ctx.montage, "rendus", "apercu.mp4")
        T.remplacer(tmp, dst)
        return {"ok": True, "slug": slug, "qualite": "apercu", "apercu": f"projets/{slug}/montage/rendus/apercu.mp4",
                "fichier": T.relatif(ctx.projet, dst), "duree": round(T.sonde(dst)["duree"], 3), **resume}

    # contrôle du rendu final
    suivi.etape("controle", "Je contrôle la vidéo")
    info = T.sonde(tmp)
    defauts = []
    if not (info["video"] and info["audio"]):
        defauts.append("piste image ou son manquante")
    if abs(info["duree"] - attendu) > 0.1:
        defauts.append(f"durée {info['duree']:.2f} s au lieu de {attendu:.2f} s")
    if taille and (info["largeur"], info["hauteur"]) != tuple(taille):
        defauts.append(f"définition {info['largeur']}x{info['hauteur']} au lieu de {taille[0]}x{taille[1]}")
    m = mesure(tmp)
    try:
        lufs, crete = float(m["input_i"]), float(m["input_tp"])
    except ValueError:
        lufs, crete = float("-inf"), 0.0
    if not (-15.0 <= lufs <= -13.0):
        defauts.append(f"volume {lufs:.1f} LUFS au lieu de -14")
    if crete > -0.9:
        defauts.append(f"crête {crete:.1f} dBTP au-dessus de -1")
    if defauts:
        raise Echec("Contrôle raté, rien n'est livré (les originaux sont intacts) : " + " ; ".join(defauts))
    journal(f"contrôle : {info['duree']:.2f} s, {info['largeur']}x{info['hauteur']}, {lufs:.1f} LUFS, crête {crete:.1f} dBTP")

    # livraison
    suivi.etape("livraison", "Je livre la nouvelle version")
    ancien = ctx.n
    n = ancien + 1
    versions = os.path.join(ctx.projet, "versions")
    while os.path.exists(os.path.join(versions, f"v{n}.mp4")):
        n += 1
    dst = os.path.join(versions, f"v{n}.mp4")
    T.remplacer(tmp, dst)
    if sans_mus_wav:
        lancer(FF + ["-i", dst, "-i", sans_mus_wav, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                     "-shortest", "-movflags", "+faststart", os.path.join(ctx.montage, "rendus", f"v{n}-sans-musique.mp4")], "La version sans musique")
    mots = mots_recales(interne["mots"], set(indices), coupes_cur)
    T.ecrire_json(os.path.join(versions, f"v{n}.mots.json"), mots)
    ecrire_texte(os.path.join(versions, f"v{n}.txt"), " ".join(w["mot"] for w in mots) + "\n")
    if os.environ.get("HERMES_WHISPER", "1") != "0":
        suivi.message("Transcription de contrôle", force=True)
        r = subprocess.run([sys.executable, "-X", "utf8", os.path.join(RACINE, "outils", "transcrire.py"), dst, "--sortie",
                            os.path.join(dossier, f"v{n}.whisper.json")], capture_output=True, text=True, encoding="utf-8", errors="replace",
                           env=dict(os.environ, RENDU_SEUL_ACTIF="1"))
        journal(f"transcription de contrôle : {(r.stdout or r.stderr).strip()[-200:]}" + ("" if r.returncode == 0 else " (échec, sans conséquence)"))
    livraison = os.path.abspath(os.environ.get("HERMES_LIVRAISON") or os.path.join(os.path.dirname(ctx.contenu), "livraison"))
    os.makedirs(livraison, exist_ok=True)
    lien = os.path.join(livraison, f"{slug}-v{n}.mp4")
    if os.path.exists(lien):
        os.remove(lien)
    try:
        os.link(dst, lien)
    except OSError as e:
        journal(f"lien de livraison impossible ({e}), la vidéo reste dans versions/")
    base = (ret.get("base") if ret else None) or {"composition": T.relatif(ctx.projet, ctx.composition),
                                                   "empreinte": T.empreinte_fichier(ctx.composition),
                                                   "video": f"versions/v{ancien}.mp4", "duree": round(duree_base, 3)}
    historique = list(ret.get("historique") or []) + [{"version": f"v{n}", "depuis": f"v{ancien}", "elements": nouveaux_ids, "bruits": sorted(bruits),
                                                        "sansMusique": musique_retiree, "mots": mots_retires,
                                                        "coupes": [[round(a, 3), round(b, 3)] for a, b in coupes_cur], "le": maintenant()}]
    T.ecrire_json(os.path.join(ctx.montage, "retouches.json"), {
        "version": 1, "base": base, "video": f"versions/v{n}.mp4", "elements": ids_cumul, "bruits": sorted(bruits_cumul),
        "sansMusique": sans_musique, "coupes": [[round(a, 4), round(b, 4)] for a, b in coupes_base], "historique": historique})
    T.ecrire_json(os.path.join(ctx.montage, "retraits.json"), {"elements": [], "mots": [], "majLe": maintenant(), "appliqueDans": f"v{n}"})
    try:
        tl2, interne2 = T.construire(slug)
        T.ecrire_json(os.path.join(ctx.montage, "timeline.json"), tl2)
    except Exception as e:  # la vidéo est livrée ; la timeline se refera au prochain appel de timeline.py
        journal(f"timeline.json non réécrit : {e}")
    # l'ancienne version ne part qu'une fois la nouvelle livrée et contrôlée
    for f in (f"v{ancien}.mp4", f"v{ancien}.mots.json", f"v{ancien}.txt", f"v{ancien}-1080.mp4"):
        with contextlib.suppress(OSError):
            os.remove(os.path.join(versions, f))
    with contextlib.suppress(OSError):
        os.remove(os.path.join(livraison, f"{slug}-v{ancien}.mp4"))
    for f in os.listdir(dossier):  # les intermédiaires et les rendus image en cache (jusqu'à 200 Mo en 4K) ne servent plus
        if f.endswith(".wav") or f.startswith("filtre-") or f.startswith("image-"):
            with contextlib.suppress(OSError):
                os.remove(os.path.join(dossier, f))
    return {"ok": True, "slug": slug, "qualite": "final", "version": f"v{n}", "fichier": f"versions/v{n}.mp4", "duree": round(info["duree"], 3),
            "ancienne": f"v{ancien}", **resume}


def principal(argv=None):
    p = argparse.ArgumentParser(description="Refait la vidéo d'un montage sans IA, avec les retraits que tu as faits dans le Studio.")
    p.add_argument("slug")
    p.add_argument("--qualite", choices=["apercu", "final"], required=True)
    p.add_argument("--suivi", help="donnees/travaux/<id>.json (outils/suivi.mjs)")
    a = p.parse_args(argv)
    suivi = Suivi(a.suivi)
    try:
        with verrou():
            res = rerendre(a.slug, a.qualite, suivi)
    except Erreur as e:
        print(str(e), file=sys.stderr)
        suivi.erreur(str(e))
        print(json.dumps({"ok": False, "erreur": str(e)}, ensure_ascii=False))
        return 2
    except Exception as e:
        traceback.print_exc()
        msg = str(e) if isinstance(e, Echec) else f"Panne : {e}"
        suivi.erreur(msg)
        print(json.dumps({"ok": False, "erreur": msg}, ensure_ascii=False))
        return 1
    suivi.fini(res)
    print(json.dumps(res, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(principal())
