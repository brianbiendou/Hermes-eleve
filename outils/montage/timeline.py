"""Timeline d'un montage pour « Voir le rush » du Studio (contrat : outils/montage/CONTRAT-RUSH.md).

    python -X utf8 outils/montage/timeline.py <slug> [--forcer] [--sortie f.json] [--composition index.html]

Lit la composition HyperFrames du montage (data-start, data-duration, data-track-index, classes, sous-compositions,
et en priorité data-piste, data-id, data-label), son script GSAP, les coupes du rush (coupes-vN.json ou
nettoyage/coupes-nettoyage.json), la transcription de la dernière version (versions/vN.mots.json) et le son
(sons.json, mixer.py, ou les <audio> de la composition), puis écrit contenu/projets/<slug>/montage/timeline.json.

Code 0 : écrit, ou déjà à jour (sans --forcer, l'empreinte des entrées n'a pas changé).
Code 2 : projet introuvable, montage/ absent, aucune version, composition introuvable ou illisible.
"""
import argparse
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import time
import wave
from datetime import datetime, timezone
from html.parser import HTMLParser

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(os.path.dirname(ICI))
CODE_OUTIL = "timeline-2026-11-07c"
PISTES = ("video", "motion", "texte", "bruits", "musique")


def dossier_contenu():
    return os.path.abspath(os.environ.get("HERMES_CONTENU") or os.path.join(RACINE, "contenu"))


class Erreur(Exception):
    """Demande impossible ou montage illisible : code 2, message à afficher dans Hermes."""


# ---------------------------------------------------------------- fichiers
def lire_json(f, defaut=None):
    try:
        with open(f, encoding="utf-8-sig") as h:
            return json.load(h)
    except (OSError, ValueError):
        return defaut


def remplacer(tmp, f):
    """os.replace qui réessaie quand Windows tient le fichier ouvert un instant (le Studio le lit)."""
    for essai in range(60):
        try:
            os.replace(tmp, f)
            return
        except PermissionError:
            if essai == 59:
                raise
            time.sleep(0.05)


def ecrire_json(f, valeur):
    """Écrit d'un coup : fichier temporaire puis renommage (casse aussi un éventuel lien physique, jamais l'original)."""
    os.makedirs(os.path.dirname(os.path.abspath(f)), exist_ok=True)
    tmp = f"{f}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as h:
        json.dump(valeur, h, ensure_ascii=False, indent=1)
        h.write("\n")
    remplacer(tmp, f)


def empreinte_fichier(f):
    h = hashlib.sha1()
    with open(f, "rb") as x:
        for bloc in iter(lambda: x.read(1 << 20), b""):
            h.update(bloc)
    return h.hexdigest()


def relatif(base, chemin):
    try:
        return os.path.relpath(chemin, base).replace(os.sep, "/")
    except ValueError:  # autre disque (une composition d'atelier sur D:)
        return os.path.abspath(chemin).replace(os.sep, "/")


def sonde(f):
    """Durée, définition, cadence et présence d'un son (ffprobe)."""
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate",
                        "-of", "json", f], capture_output=True, text=True, encoding="utf-8", errors="replace")
    try:
        d = json.loads(r.stdout or "{}")
    except ValueError:
        d = {}
    flux = d.get("streams", [])
    v = next((s for s in flux if s.get("codec_type") == "video"), {})
    fps = None
    if v.get("r_frame_rate"):
        a, _, b = v["r_frame_rate"].partition("/")
        try:
            fps = float(a) / float(b or 1)
        except (ValueError, ZeroDivisionError):
            fps = None
    try:
        duree = float(d.get("format", {}).get("duration") or 0)
    except ValueError:
        duree = 0.0
    return {"duree": duree, "largeur": v.get("width"), "hauteur": v.get("height"), "fps": fps,
            "audio": any(s.get("codec_type") == "audio" for s in flux), "video": bool(v)}


def duree_son(f):
    try:
        with wave.open(f) as w:
            return w.getnframes() / float(w.getframerate())
    except Exception:
        return sonde(f)["duree"]


def num(x, defaut=None):
    if isinstance(x, bool):
        return defaut
    if isinstance(x, (int, float)):
        return float(x)
    try:
        return float(str(x).strip())
    except (TypeError, ValueError):
        return defaut


# ---------------------------------------------------------------- textes
TIRETS = str.maketrans({"—": "-", "–": "-", "‒": "-", "―": "-", " ": " ", " ": " "})


def propre(t):
    return " ".join(str(t or "").translate(TIRETS).split())


def court(t, n=42):
    t = propre(t)
    return t if len(t) <= n else t[:n - 1].rstrip(" ,;:.") + "…"


def mot_nu(m):
    return re.sub(r"[^\wÀ-ÿ'’-]", "", str(m)).strip("-")


def guil(t):
    return f"« {t} »"


def nom_fichier(src):
    base = os.path.splitext(os.path.basename(src.split("?")[0]))[0]
    return base


NOMS_MARQUES = {"github": "GitHub", "openai": "OpenAI", "chatgpt": "ChatGPT", "youtube": "YouTube", "tiktok": "TikTok",
                "instagram": "Instagram", "claude": "Claude", "gemini": "Gemini", "glm": "GLM", "zhipu": "GLM",
                "kimi": "Kimi", "grok": "Grok", "mistral": "Mistral", "qwen": "Qwen", "whatsapp": "WhatsApp",
                "linkedin": "LinkedIn", "x": "X", "facebook": "Facebook", "blender": "Blender", "ffmpeg": "FFmpeg",
                "vscode": "VS Code", "notion": "Notion", "figma": "Figma", "canva": "Canva", "apple": "Apple",
                "google": "Google", "chrome": "Chrome", "anthropic": "Anthropic", "cursor": "Cursor"}


def joli_logo(nom):
    n = re.sub(r"-(color|text|blanc|noir|white|black|mono)$", "", nom.lower())
    return NOMS_MARQUES.get(n, n.replace("-", " ").replace("_", " ").capitalize())


def joli_image(src):
    n = nom_fichier(src)
    if re.fullmatch(r"[\d_-]+", n):
        return "miniature"
    return n.replace("-", " ").replace("_", " ")


ARTICLES = [("Texte tapé", "le texte tapé"), ("Logo ", "le logo "), ("Image ", "l'image "), ("Vidéo ", "la vidéo "),
            ("Curseur", "le curseur"), ("Tracé", "le tracé"), ("Tampon ", "le tampon "), ("Badge ", "le badge "),
            ("Carte", "la carte"), ("Compteur", "le compteur"), ("Élément", "l'élément"), ("Scène", "la scène"),
            ("Sous-titre", "le sous-titre"), ("Icône", "l'icône"), ("Bulle", "la bulle"), ("Bouton", "le bouton"),
            ("Fenêtre", "la fenêtre"), ("Groupe", "le groupe"), ("Forme", "la forme"), ("Dessin", "le dessin"),
            ("Doigt", "le doigt"), ("Lune", "la lune"), ("Soleil", "le soleil"), ("Ciel", "le ciel"), ("Mascotte", "la mascotte"),
            ("Anneau", "l'anneau"), ("Cadre", "le cadre"), ("Ligne", "la ligne"), ("Barre", "la barre"), ("Coche", "la coche"),
            ("Bande", "la bande"), ("Surlignage", "le surlignage"), ("Flèche", "la flèche"), ("Étoile", "l'étoile"),
            ("Cœur", "le cœur"), ("Points", "les points"), ("Interrupteur", "l'interrupteur"), ("Point", "le point"),
            ("Note", "la note"), ("Message", "le message"), ("Champ", "le champ"), ("Tuile", "la tuile"),
            ("Téléphone", "le téléphone"), ("Notification", "la notification"), ("Cache", "le cache"), ("Halo", "le halo"),
            ("Flou", "le flou"), ("Onde", "l'onde"), ("Batterie", "la batterie")]


def avec_article(label):
    for pre, art in ARTICLES:
        if label.startswith(pre):
            return art + label[len(pre):]
    if label.startswith("«"):
        return label
    return label[:1].lower() + label[1:]


# ---------------------------------------------------------------- HTML
VIDES = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class Noeud:
    __slots__ = ("tag", "attrs", "parent", "enfants", "textes")

    def __init__(self, tag, attrs, parent):
        self.tag, self.attrs, self.parent, self.enfants, self.textes = tag, attrs, parent, [], []

    @property
    def id(self):
        return self.attrs.get("id") or ""

    @property
    def classes(self):
        return (self.attrs.get("class") or "").split()

    def iter(self):
        pile = [self]
        while pile:
            n = pile.pop()
            yield n
            pile.extend(reversed(n.enfants))

    def ancetres(self):
        n = self.parent
        while n is not None:
            yield n
            n = n.parent

    def texte(self):
        if self.tag in ("script", "style"):
            return ""
        return "".join(self.textes) + " ".join(e.texte() for e in self.enfants)

    def descendants(self):
        it = self.iter()
        next(it)
        return list(it)


class _Lecteur(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.racine = Noeud("#document", {}, None)
        self.pile = [self.racine]

    def handle_starttag(self, tag, attrs):
        n = Noeud(tag, {k: (v if v is not None else "") for k, v in attrs}, self.pile[-1])
        self.pile[-1].enfants.append(n)
        if tag not in VIDES:
            self.pile.append(n)

    def handle_startendtag(self, tag, attrs):
        n = Noeud(tag, {k: (v if v is not None else "") for k, v in attrs}, self.pile[-1])
        self.pile[-1].enfants.append(n)

    def handle_endtag(self, tag):
        for k in range(len(self.pile) - 1, 0, -1):
            if self.pile[k].tag == tag:
                del self.pile[k:]
                return

    def handle_data(self, data):
        self.pile[-1].textes.append(data)


# ---------------------------------------------------------------- JavaScript (assez pour les scripts de gen.py)
def _fin_chaine(s, i):
    q, j = s[i], i + 1
    while j < len(s):
        c = s[j]
        if c == "\\":
            j += 2
            continue
        if q == "`" and c == "$" and s[j + 1:j + 2] == "{":
            j = _fin_bloc(s, j + 1) + 1
            continue
        if c == q:
            return j + 1
        j += 1
    return len(s)


def _fin_bloc(s, i):
    """s[i] est ( [ ou { : indice de la parenthèse fermante correspondante."""
    pile, j = 0, i
    while j < len(s):
        c = s[j]
        if c in "\"'`":
            j = _fin_chaine(s, j)
            continue
        if c == "/" and s[j + 1:j + 2] == "/":
            k = s.find("\n", j)
            j = len(s) if k < 0 else k
            continue
        if c == "/" and s[j + 1:j + 2] == "*":
            k = s.find("*/", j + 2)
            j = len(s) if k < 0 else k + 2
            continue
        if c in "([{":
            pile += 1
        elif c in ")]}":
            pile -= 1
            if pile == 0:
                return j
        j += 1
    return len(s) - 1


def _zones_mortes(s):
    """1 pour chaque caractère dans une chaîne ou un commentaire."""
    mortes, j = bytearray(len(s)), 0
    while j < len(s):
        c = s[j]
        if c in "\"'`":
            k = _fin_chaine(s, j)
        elif c == "/" and s[j + 1:j + 2] == "/":
            k = s.find("\n", j)
            k = len(s) if k < 0 else k
        elif c == "/" and s[j + 1:j + 2] == "*":
            k = s.find("*/", j + 2)
            k = len(s) if k < 0 else k + 2
        else:
            j += 1
            continue
        mortes[j:k] = b"\x01" * (k - j)
        j = k
    return mortes


def decouper(s):
    """Arguments ou membres séparés par des virgules au premier niveau."""
    parts, pile, debut, j = [], 0, 0, 0
    while j < len(s):
        c = s[j]
        if c in "\"'`":
            j = _fin_chaine(s, j)
            continue
        if c in "([{":
            pile += 1
        elif c in ")]}":
            pile -= 1
        elif c == "," and pile == 0:
            parts.append(s[debut:j].strip())
            debut = j + 1
        j += 1
    reste = s[debut:].strip()
    if reste or parts:
        parts.append(reste)
    return parts


NOMBRE = re.compile(r"-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$")


def chaine(v):
    v = (v or "").strip()
    if len(v) >= 2 and v[0] in "\"'`" and v[-1] == v[0]:
        return v[1:-1]
    return None


def valeur(v):
    v = (v or "").strip()
    if NOMBRE.match(v):
        return float(v)
    if v in ("true", "false"):
        return v == "true"
    c = chaine(v)
    return c if c is not None else v


def objet(v):
    v = (v or "").strip()
    if not (v.startswith("{") and v.endswith("}")):
        return {}
    d = {}
    for p in decouper(v[1:-1]):
        k, sep, x = p.partition(":")
        if sep:
            d[k.strip().strip("\"'")] = valeur(x)
    return d


def cibles_litterales(v):
    v = (v or "").strip()
    if v.startswith("[") and v.endswith("]"):
        res = [chaine(x) for x in decouper(v[1:-1])]
        return res if res and all(x for x in res) else None
    c = chaine(v)
    return [c] if c else None


AIDES_DEF = re.compile(r"(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\(([^)]*)\)\s*=>|function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)")
TL_DEF = re.compile(r"(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*gsap\.timeline\s*\(")
SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.S | re.I)


# ---------------------------------------------------------------- composition
class Compo:
    """Un fichier de composition (principal ou sous-composition), son DOM, ses clips et ses animations."""

    def __init__(self, chemin, decalage=0.0, hote=None):
        self.chemin, self.decalage, self.hote = chemin, decalage, hote
        with open(chemin, encoding="utf-8-sig") as h:
            self.source = h.read()
        lecteur = _Lecteur()
        lecteur.feed(self.source)
        lecteur.close()
        self.dom = lecteur.racine
        self.par_id = {}
        self.racine = None
        for n in self.dom.iter():
            if n.id and n.id not in self.par_id:
                self.par_id[n.id] = n
            if self.racine is None and "data-composition-id" in n.attrs and "data-composition-src" not in n.attrs:
                self.racine = n
        r = self.racine.attrs if self.racine is not None else {}
        self.duree = num(r.get("data-duration"))
        self.fps = num(r.get("data-fps"))
        self.largeur, self.hauteur = num(r.get("data-width")), num(r.get("data-height"))
        self.scripts = [(m.start(2), m.end(2), m.group(2)) for m in SCRIPT.finditer(self.source) if "src=" not in m.group(1)]

    def est_clip(self, n):
        if "data-start" not in n.attrs or n is self.racine or n.tag in ("#document", "html", "body"):
            return False
        if "data-composition-id" in n.attrs and "data-composition-src" not in n.attrs:
            return False
        return True

    def clips(self):
        return [n for n in self.dom.iter() if self.est_clip(n)]

    def clip_de(self, n):
        """Le clip qui contient n (n lui-même s'il en est un), sinon None."""
        for x in [n, *n.ancetres()]:
            if self.est_clip(x):
                return x
        return None

    SIMPLE = re.compile(r"([a-z][\w-]*)?(#[\w-]+)?((?:\.[\w-]+)*)$", re.I)

    @classmethod
    def _correspond(cls, n, jeton):
        m = cls.SIMPLE.match(jeton)
        tag, ident, classes = m.group(1), m.group(2), [c for c in (m.group(3) or "").split(".") if c]
        return (not tag or n.tag == tag.lower()) and (not ident or n.id == ident[1:]) and all(c in n.classes for c in classes)

    def resoudre(self, sel):
        """Sélecteurs simples (#id, .classe, balise) et descendants (« #rec img ») ; None si autre chose ou rien trouvé."""
        res = []
        for p in sel.split(","):
            jetons = p.split()
            if not jetons or not all(j and self.SIMPLE.match(j) for j in jetons):
                return None
            dernier = jetons[-1]
            if re.fullmatch(r"#[\w-]+", dernier):
                cands = [self.par_id[dernier[1:]]] if dernier[1:] in self.par_id else []
            else:
                cands = [n for n in self.dom.iter() if n.tag != "#document" and self._correspond(n, dernier)]
            trouves = []
            for n in cands:
                reste, anc = list(jetons[:-1]), list(n.ancetres())
                for a in anc:
                    if reste and self._correspond(a, reste[-1]):
                        reste.pop()
                if not reste:
                    trouves.append(n)
            if not trouves:
                return None
            res += trouves
        return res

    def tweens(self):
        res = []
        for d0, _, js in self.scripts:
            noms_tl = TL_DEF.findall(js) or ["tl"]
            aides = {}
            for m in AIDES_DEF.finditer(js):
                nom = m.group(1) or m.group(3)
                brut = m.group(2) if m.group(1) else m.group(4)
                aides[nom] = [p.strip().split("=")[0].strip() for p in brut.split(",") if p.strip()]
            for nt in noms_tl:
                aides.pop(nt, None)
            mortes = _zones_mortes(js)
            alts = [re.escape(n) + r"\.(?:set|to|from|fromTo)" for n in noms_tl] + [re.escape(a) for a in aides]
            motif = re.compile(r"(?<![\w$.])(" + "|".join(alts) + r")\s*\(")
            for m in motif.finditer(js):
                if mortes[m.start()]:
                    continue
                ouv = m.end() - 1
                ferm = _fin_bloc(js, ouv)
                tw = self._tween(m.group(1), decouper(js[ouv + 1:ferm]), aides)
                if tw is None:
                    continue
                tw["fichier"] = self.chemin
                tw["span"] = (d0 + m.start(), d0 + ferm + 1)
                tw["retirable"] = not js[ferm + 1:ferm + 40].lstrip().startswith(".")
                if tw["t"] is not None:
                    tw["t"] += self.decalage
                res.append(tw)
        return res

    @staticmethod
    def _tween(nom, args, aides):
        if not args:
            return None
        if "." in nom:
            methode = nom.split(".", 1)[1]
            cibles = cibles_litterales(args[0])
            if not cibles:
                return None
            if methode == "fromTo":
                de, vers, pos = objet(args[1] if len(args) > 1 else ""), objet(args[2] if len(args) > 2 else ""), args[3] if len(args) > 3 else ""
            else:
                de, vers, pos = {}, objet(args[1] if len(args) > 1 else ""), args[2] if len(args) > 2 else ""
                if methode == "from":
                    de, vers = vers, {}
            t = num(valeur(pos)) if pos else None
            cfg = de if methode == "from" else vers
            duree = 0.0 if methode == "set" else num(cfg.get("duration"), 0.5)
            rep = num(cfg.get("repeat"), 0)
            rd = num(cfg.get("repeatDelay"), 0)
            total = None if rep is not None and rep < 0 else duree * (rep + 1) + rd * rep
            return {"methode": methode, "cibles": cibles, "t": t, "duree": total, "de": de, "vers": vers}
        params = aides.get(nom, [])

        def arg(*noms):
            for x in noms:
                if x in params and params.index(x) < len(args):
                    return args[params.index(x)]
            return None
        c = chaine(args[0])
        if not c:
            return None
        sel = c if c[:1] in "#." else "#" + c
        t = num(valeur(arg("t", "t0", "debut", "start", "temps") or ""))
        pas = [float(x) for x in re.findall(r"\[\s*(-?\d+(?:\.\d+)?)\s*,", ",".join(args[1:]))]
        if t is None:
            nombres = re.findall(r"-?\d+(?:\.\d+)?", ",".join(args[1:]))
            t = float(nombres[0]) if nombres else None
        d = num(valeur(arg("d", "duree", "duration", "dur") or ""))
        if d is None:
            d = (pas[-1] - pas[0]) if len(pas) >= 2 else (0.4 if nom == "trace" else 0.3)
        return {"methode": nom, "cibles": [sel], "t": t, "duree": d, "de": {}, "vers": {}, "aide": True,
                "texte": chaine(arg("texte", "text", "txt") or ""),
                "nombres": (num(valeur(arg("a", "de", "from") or "")), num(valeur(arg("b", "vers", "to") or "")))}


# ---------------------------------------------------------------- temps
def fusionner(plages):
    res = []
    for a, b in sorted((min(a, b), max(a, b)) for a, b in plages):
        if b - a <= 1e-6:
            continue
        if res and a <= res[-1][1] + 1e-6:
            res[-1][1] = max(res[-1][1], b)
        else:
            res.append([a, b])
    return res


def gardees(coupes, duree):
    """Plages gardées de [0, duree] quand on retire les coupes."""
    res, t = [], 0.0
    for a, b in fusionner(coupes):
        a, b = max(0.0, a), min(duree, b)
        if a > t + 1e-6:
            res.append([t, a])
        t = max(t, b)
    if duree > t + 1e-6:
        res.append([t, duree])
    return res


def vers_courant(t, coupes):
    """Temps de la composition d'origine -> temps de la vidéo après les coupes (un temps coupé va au bord de la coupe)."""
    s = t
    for a, b in fusionner(coupes):
        if t >= b:
            s -= b - a
        elif t > a:
            s -= t - a
    return s


def vers_base(t, coupes, duree=float("inf")):
    """Inverse de vers_courant."""
    acc = 0.0
    for a, b in gardees(coupes, duree):
        if t <= acc + (b - a) + 1e-9:
            return a + max(0.0, t - acc)
        acc += b - a
    return duree if duree != float("inf") else t + sum(b - a for a, b in fusionner(coupes))


def soustraire(a, b, coupes):
    morceaux = [[a, b]]
    for x, y in fusionner(coupes):
        res = []
        for p, q in morceaux:
            if q <= x or p >= y:
                res.append([p, q])
            else:
                if p < x:
                    res.append([p, x])
                if q > y:
                    res.append([y, q])
        morceaux = res
    return morceaux


# ---------------------------------------------------------------- le projet
def versions(projet):
    d = os.path.join(projet, "versions")
    res = []
    if os.path.isdir(d):
        for f in os.listdir(d):
            m = re.fullmatch(r"v(\d+)\.mp4", f)
            if m:
                res.append((int(m.group(1)), os.path.join(d, f)))
    return sorted(res)


def lire_segments(d):
    if isinstance(d, dict):
        segs = d.get("segments") or d.get("coupes") or d.get("gardees")
        vitesse = num(d.get("vitesse"), 1.0) or 1.0
    else:
        segs, vitesse = d, 1.0
    res = []
    for s in segs or []:
        if isinstance(s, dict):
            a, b = num(s.get("debut")), num(s.get("fin"))
        elif isinstance(s, (list, tuple)) and len(s) >= 2:
            a, b = num(s[0]), num(s[1])
        else:
            continue
        if a is not None and b is not None and b > a:
            res.append((a, b))
    return res, vitesse


class Contexte:
    """Où sont les choses : version livrée, composition, coupes, pistes son séparées, retouches."""

    def __init__(self, slug, composition=None):
        self.slug = slug
        self.contenu = dossier_contenu()
        self.projet = os.path.join(self.contenu, "projets", slug)
        if not re.fullmatch(r"[A-Za-z0-9][\w-]*", slug or "") or not os.path.isdir(self.projet):
            raise Erreur(f"Projet introuvable : {slug}")
        self.montage = os.path.join(self.projet, "montage")
        if not os.path.isdir(self.montage):
            raise Erreur("Pas de dossier montage/ : la vidéo a déjà été programmée ou archivée, il n'y a plus de rush à revoir.")
        vs = versions(self.projet)
        if not vs:
            raise Erreur("Aucune version livrée dans versions/ (vN.mp4).")
        self.n, self.video = vs[-1]
        self.avertissements = []
        self.retouches = lire_json(os.path.join(self.montage, "retouches.json"))
        self.retouches_valides = False
        self.composition = os.path.abspath(composition) if composition else self._composition()
        if not os.path.isfile(self.composition):
            raise Erreur(f"Composition introuvable : {self.composition}")
        dossier = os.path.dirname(self.composition)
        self.atelier = os.path.dirname(dossier) if os.path.basename(dossier) == "hyperframes" else dossier
        self.mots_fichier = os.path.join(self.projet, "versions", f"v{self.n}.mots.json")

    def _composition(self):
        r = self.retouches
        if r:
            c = os.path.join(self.projet, (r.get("base") or {}).get("composition", ""))
            if os.path.isfile(c) and empreinte_fichier(c) == (r.get("base") or {}).get("empreinte") and r.get("video") == f"versions/v{self.n}.mp4":
                self.retouches_valides = True
                return c
            self.avertissements.append("retouches.json ignoré : la composition ou la version a changé depuis le dernier Rendu.")
        p = os.path.join(self.montage, f"v{self.n}", "hyperframes", "index.html")
        if os.path.isfile(p):
            return p
        cands = []
        for d in os.listdir(self.montage):
            if re.fullmatch(r"v\d+", d) or d == "hyperframes":
                f = os.path.join(self.montage, d, "index.html") if d == "hyperframes" else os.path.join(self.montage, d, "hyperframes", "index.html")
                if os.path.isfile(f):
                    cands.append(f)
        if not cands:
            raise Erreur("Aucune composition HyperFrames dans montage/ (montage/vN/hyperframes/index.html ou montage/hyperframes/index.html).")
        return max(cands, key=os.path.getmtime)

    def coupes(self, duree_base):
        cands = sorted((os.path.join(self.atelier, f) for f in os.listdir(self.atelier) if re.fullmatch(r"coupes-v\d+\.json", f)),
                       key=os.path.getmtime, reverse=True)
        cands += [os.path.join(self.montage, "nettoyage", "coupes-nettoyage.json"), os.path.join(self.montage, "coupes.json")]
        premier = None
        for f in cands:
            d = lire_json(f)
            if d is None:
                continue
            segs, vitesse = lire_segments(d)
            if not segs:
                continue
            duree = sum(b - a for a, b in segs) / vitesse
            if duree_base is None or abs(duree - duree_base) <= 0.35:
                return f, segs, vitesse
            premier = premier or (f, segs, vitesse, duree)
        if premier:
            self.avertissements.append(f"Coupes de {relatif(self.projet, premier[0])} : {premier[3]:.2f} s contre {duree_base:.2f} s de composition, les plages du rush sont approximatives.")
            return premier[:3]
        return None

    def stems(self, duree_base):
        """Les pistes séparées du kit (voix recoupée, sons.json, musique) : de quoi refaire le mixage sans la vidéo."""
        info = {"ok": False, "raison": None, "voix": None, "sons": None, "musique": None, "banque": None, "mixer": None}
        mixer = os.path.join(self.atelier, "mixer.py")
        txt = ""
        if os.path.isfile(mixer):
            with open(mixer, encoding="utf-8", errors="replace") as h:
                txt = h.read()
            info["mixer"] = mixer
        sons = lire_json(os.path.join(self.atelier, "sons.json"))
        if isinstance(sons, dict) and isinstance(sons.get("bruitages"), list):
            sons["bruitages"] = [b for b in sons["bruitages"] if isinstance(b, (list, tuple)) and len(b) >= 2 and num(b[0]) is not None]
            info["sons"] = sons
            info["sons_fichier"] = os.path.join(self.atelier, "sons.json")
        m = re.search(r"voix-v\d+\.wav", txt)
        voix = os.path.join(self.atelier, m.group(0)) if m else None
        if not voix or not os.path.isfile(voix):
            cands = [os.path.join(self.atelier, f) for f in os.listdir(self.atelier) if re.fullmatch(r"voix-v\d+\.wav", f)]
            voix = max(cands, key=os.path.getmtime) if cands else None
        # Les sons du style du projet : contenu/styles/<style ou pôle du projet>/assets/sons/.
        fiche = lire_json(os.path.join(self.projet, "projet.json"))
        fiche = fiche if isinstance(fiche, dict) else {}
        style = re.sub(r"^styles[\\/]", "", str(fiche.get("style") or fiche.get("pole") or "moi"))
        sons_style = os.path.join(self.contenu, "styles", style, "assets", "sons")
        info["banque"] = os.path.join(sons_style, "bruitages")
        mus = (sons or {}).get("musique") if isinstance(sons, dict) else None
        nommee = re.search(r"[\w-]*musique[\w-]*\.wav", txt)
        if isinstance(mus, dict) and mus.get("fichier"):
            f = mus["fichier"]
            info["musique"] = f if os.path.isabs(f) else os.path.join(sons_style, "musiques", os.path.basename(f))
        elif nommee:
            info["musique"] = os.path.join(sons_style, "musiques", nommee.group(0))
        if not info["mixer"]:
            info["raison"] = "pas de mixer.py à côté de la composition : le son est déjà mélangé dans la vidéo"
        elif not voix:
            info["raison"] = "voix recoupée (voix-vN.wav) introuvable"
        elif duree_base and abs(duree_son(voix) - duree_base) > 0.6:
            info["raison"] = f"la voix {os.path.basename(voix)} ne fait pas la durée de la composition"
        elif not info["sons"]:
            info["raison"] = "sons.json introuvable"
        elif info["musique"] and not os.path.isfile(info["musique"]):
            info["raison"] = "musique de fond introuvable"
        else:
            manquants = [f for _, f, *_ in info["sons"]["bruitages"] if not os.path.isfile(os.path.join(info["banque"], f))]
            if manquants:
                info["raison"] = "bruitages introuvables : " + ", ".join(manquants[:3])
            else:
                info["ok"] = True
        info["voix"] = voix
        return info


# ---------------------------------------------------------------- classement
FAMILLES = [(r"punch", "punch"), (r"cam", "derive"), (r"whip", "transition"), (r"flash", "flash"), (r"sl|vitesse", "vitesse"),
            (r"on\d+|ondes", "ondes"), (r"ec\d+|eclats", "eclats"), (r"stage|glr|glc|bord|tranche|gl", "glitch"),
            (r"formew|forme", "camera")]
LABELS_EFFETS = {"punch": "Punch-in", "secousse": "Secousse", "transition": "Transition fouettée", "flash": "Flash blanc",
                 "vitesse": "Traits de vitesse", "ondes": "Ondes", "eclats": "Éclats de verre", "glitch": "Glitch",
                 "derive": "Dérive lente de la zone haute"}
ECARTS = {"punch": 0.15, "secousse": 0.12, "camera": 0.4, "transition": 0.3}
EFFETS_MARQUANTS = {"eclats", "glitch", "transition", "secousse"}
CAMERA_IDS = {"cam1", "camvid", "panvid", "panneau", "visage", "camera", "cam"}


def famille(sel):
    nom = sel.lstrip("#.")
    for motif, f in FAMILLES:
        if re.fullmatch(motif, nom):
            return f
    return None


def est_camera(n):
    if n.attrs.get("data-piste") == "video":
        return True
    src = (n.attrs.get("src") or "").lower()
    return n.id in CAMERA_IDS or bool(re.search(r"forme|camera|cam\d|aroll|panneau|visage|rush", src))


def texte_visible(n):
    return propre(n.texte())


def est_texte(n):
    if n.tag in ("img", "video", "canvas", "svg", "image", "audio"):
        return False
    desc = n.descendants()
    if any(d.tag in ("img", "video", "canvas", "image") for d in desc):
        return False
    return bool(texte_visible(n)) and len(desc) <= 6


# Noms des formes du kit sans texte (classe ou id), avant de deviner
NOMS_FORMES = [(r"car|caret|curseur-texte", "Curseur de saisie"), (r"curseur|cursor", "Curseur"), (r"doigt|finger", "Doigt"),
               (r"lune|moon", "Lune"), (r"soleil|calsol|sun", "Soleil"), (r"soir|nuit", "Ciel du soir"), (r"masc|mascotte", "Mascotte Claude"),
               (r"anr|anneau|ring\d*", "Anneau de sélection"), (r"cadre\w*", "Cadre"), (r"ligne\w*|trait", "Ligne"), (r"barre\w*|bar", "Barre"),
               (r"okrond|check|coche", "Coche verte"), (r"bande\w*", "Bande d'images"), (r"surl\w*|surligne\w*", "Surlignage"),
               (r"fleche\w*|arrow", "Flèche"), (r"etoile\w*|star", "Étoile"), (r"coeur|heart", "Cœur"), (r"excl", "Points d'exclamation"),
               (r"tog\w*|switch", "Interrupteur"), (r"pv|point|dot", "Point"), (r"note", "Note"), (r"dm", "Message privé"),
               (r"champ", "Champ de saisie"), (r"tuile", "Tuile"), (r"tel|phone|telephone", "Téléphone"), (r"notif\w*", "Notification"),
               (r"masque\d*|cache\w*", "Cache"), (r"halo|glow", "Halo"), (r"flou|blur", "Flou"), (r"onde\w*", "Onde"),
               (r"bati|batterie|battery", "Batterie")]


def nom_forme(n):
    for x in [*n.classes, re.sub(r"\d+$", "", n.id or "")]:
        for motif, nom in NOMS_FORMES:
            if x and re.fullmatch(motif, x.lower()):
                return nom
    return None


def etiquette_element(n, tws):
    if n.attrs.get("data-label"):
        return propre(n.attrs["data-label"])
    txt = court(texte_visible(n), 36)
    cls = n.classes
    desc = n.descendants()
    forme = nom_forme(n)
    if forme and (not txt or len(txt) <= 4):
        return forme
    img = n if n.tag == "img" else next((d for d in desc if d.tag == "img"), None)
    vid = n if n.tag == "video" else next((d for d in desc if d.tag == "video"), None)
    taper = next((tw for tw in tws if tw["methode"] == "taper" and tw.get("texte")), None)
    compteur = next((tw for tw in tws if tw["methode"] == "compteur"), None)
    if vid is not None:
        return f"Vidéo {joli_image(vid.attrs.get('src', ''))}"
    if img is not None and (n.tag == "img" or not txt or "rond" in cls or len(desc) <= 2):
        src = img.attrs.get("src", "")
        return f"Logo {joli_logo(nom_fichier(src))}" if "logos/" in src or src.endswith(".svg") else f"Image {joli_image(src)}"
    if "curseur" in cls:
        return "Curseur"
    if taper and not txt:
        return f"Texte tapé {guil(court(taper['texte'], 34))}"
    if compteur:
        a, b = compteur.get("nombres") or (None, None)
        return f"Compteur {a:g} à {b:g}" if a is not None and b is not None else "Compteur"
    if n.tag in ("svg", "path", "ellipse", "circle", "polyline", "line") or "geste" in cls:
        return "Tracé"
    if "tampon" in cls and txt:
        return f"Tampon {guil(txt)}"
    if "badge" in cls and txt:
        return f"Badge {guil(txt)}"
    if "card" in cls or "carte" in cls or len(desc) > 6:
        if txt:
            return f"Carte {guil(txt)}"
        return f"Carte {joli_image(img.attrs.get('src', ''))}" if img is not None else "Carte"
    if txt:
        return guil(txt)
    if img is not None:
        return f"Image {joli_image(img.attrs.get('src', ''))}"
    if any(d.tag == "svg" for d in desc):
        return "Dessin"
    return f"Forme #{n.id}" if n.id else "Forme"


def phrase_tween(tw, label):
    nom = avec_article(label)
    m = tw["methode"]
    if m == "taper":
        return f"Tape {guil(court(tw.get('texte') or '', 34))}"
    if m == "compteur":
        a, b = tw.get("nombres") or (None, None)
        return f"Fait défiler {nom} de {a:g} à {b:g}" if a is not None and b is not None else f"Fait défiler {nom}"
    if m == "trace":
        return f"Dessine {nom}"
    if m == "etapes":
        return f"Fait défiler {nom}"
    if m not in ("set", "to", "from", "fromTo"):
        return f"Anime {nom}"
    de, vers = tw.get("de") or {}, tw.get("vers") or {}
    if m == "set":
        return f"Fait disparaître {nom}" if num(vers.get("opacity")) == 0 else f"Affiche {nom}"
    if m in ("from", "fromTo"):
        s0, r0 = num(de.get("scale")), num(de.get("rotation"))
        y0, x0 = num(de.get("y")), num(de.get("x"))
        ease = f"{vers.get('ease', '')} {de.get('ease', '')}"
        if "bounce" in ease:
            return f"Fait tomber {nom}"
        if s0 is not None and s0 >= 1.5:
            return f"Fait claquer {nom}"
        if s0 is not None and s0 <= 0.5 and r0 is not None and abs(r0) >= 20:
            return f"Fait tourbillonner {nom}"
        if s0 is not None and s0 <= 0.5:
            return f"Fait jaillir {nom}"
        if y0 is not None and y0 >= 80:
            return f"Fait monter {nom}"
        if y0 is not None and y0 <= -80:
            return f"Fait descendre {nom}"
        if x0 is not None and abs(x0) >= 80:
            return f"Fait glisser {nom}"
        if "blur" in str(de.get("filter", "")):
            return f"Fait apparaître {nom} dans un flou"
        return f"Fait apparaître {nom}"
    s1, o1 = num(vers.get("scale")), num(vers.get("opacity"))
    if o1 == 0 and s1 is not None and s1 >= 1.8:
        return f"Fait exploser {nom}"
    if o1 == 0:
        return f"Fait disparaître {nom}"
    if s1 is not None and s1 >= 1.4:
        return f"Zoome sur {nom}"
    if vers.get("yoyo") is True or (num(vers.get("repeat")) or 0) > 0:
        return f"Fait pulser {nom}"
    if "x" in vers or "y" in vers:
        return f"Déplace {nom}"
    return f"Anime {nom}"


def ancre(t, mots):
    if not mots or t is None:
        return ""
    proche = min(mots, key=lambda w: abs(w["debut"] - t))
    if abs(proche["debut"] - t) <= 0.1 and mot_nu(proche["mot"]):
        return f" pile sur {guil(mot_nu(proche['mot']))}"
    dans = next((w for w in mots if w["debut"] <= t <= w["fin"] and mot_nu(w["mot"])), None)
    if dans:
        return f" pendant {guil(mot_nu(dans['mot']))}"
    suivant = next((w for w in mots if 0 < w["debut"] - t <= 0.4 and mot_nu(w["mot"])), None)
    return f" juste avant {guil(mot_nu(suivant['mot']))}" if suivant else ""


def mots_de(mots, a, b, n=6):
    """Les premiers mots dits entre a et b (un mot compte s'il y commence)."""
    txt = " ".join(w["mot"] for w in mots if a - 0.02 <= w["debut"] < b - 0.02 and mot_nu(w["mot"]))
    morceaux = propre(txt).split()
    if not morceaux:
        return ""
    return " ".join(morceaux[:n]) + ("…" if len(morceaux) > n else "")


def lire_mots(f):
    d = lire_json(f)
    if not isinstance(d, list):
        return None
    res = []
    for w in d:
        if isinstance(w, dict) and num(w.get("debut")) is not None and num(w.get("fin")) is not None:
            res.append({"i": len(res), "mot": propre(w.get("mot", "")), "debut": round(num(w["debut"]), 3), "fin": round(num(w["fin"]), 3)})
    return res


# ---------------------------------------------------------------- construction
def construire(slug, composition=None):
    """Renvoie (timeline, interne) ; interne garde de quoi rendre (sélecteurs, appels GSAP, plages)."""
    ctx = Contexte(slug, composition)
    try:
        princ = Compo(ctx.composition)
    except Exception as e:
        raise Erreur(f"Composition illisible ({relatif(ctx.projet, ctx.composition)}) : {e}")
    if princ.racine is None:
        raise Erreur("Composition sans racine data-composition-id : ce n'est pas une composition HyperFrames.")
    compos = [princ]
    for hote in princ.clips():
        src = hote.attrs.get("data-composition-src")
        if src:
            f = os.path.join(os.path.dirname(princ.chemin), src)
            try:
                compos.append(Compo(f, decalage=num(hote.attrs.get("data-start"), 0.0), hote=hote))
            except Exception as e:
                ctx.avertissements.append(f"Sous-composition illisible {src} : {e}")
    info_video = sonde(ctx.video)
    duree_base = princ.duree or info_video["duree"]
    fps = info_video["fps"] or princ.fps or 30.0
    fps = round(fps, 3)
    coupes_base, retires, sans_musique = [], set(), False
    if ctx.retouches_valides:
        coupes_base = fusionner(ctx.retouches.get("coupes") or [])
        retires = set(ctx.retouches.get("elements") or []) | set(ctx.retouches.get("bruits") or [])
        sans_musique = bool(ctx.retouches.get("sansMusique"))
    mots = lire_mots(ctx.mots_fichier)
    if mots is None:
        mots = []
        ctx.avertissements.append(f"Pas de transcription versions/v{ctx.n}.mots.json : aucun mot à retirer.")

    els = {}  # id -> El en temps de la composition d'origine, avec "_i" (interne)

    def ajouter(el):
        base, k = el["id"], 2
        while el["id"] in els:
            el["id"] = f"{base}-{k}"
            k += 1
        els[el["id"]] = el
        return el

    def ident(n, defaut):
        return propre(n.attrs.get("data-id") or n.id or defaut)

    # 1. les clips
    clip_el = {}  # (fichier, id(noeud)) -> El
    scenes = []
    for compo in compos:
        for n in compo.clips():
            debut = num(n.attrs.get("data-start"))
            if debut is None:
                ctx.avertissements.append(f"Clip {n.id or n.tag} : data-start non numérique, ignoré.")
                continue
            debut += compo.decalage
            duree = num(n.attrs.get("data-duration"))
            fin = num(n.attrs.get("data-end"))
            fin = (fin + compo.decalage) if fin is not None else (debut + duree if duree is not None else (compo.decalage + (compo.duree or duree_base)))
            piste = n.attrs.get("data-piste") if n.attrs.get("data-piste") in PISTES else None
            cls, tag, src = n.classes, n.tag, (n.attrs.get("src") or "")
            el = {"debut": debut, "fin": fin, "retirable": True, "_i": {"fichier": compo.chemin, "noeud": n, "tweens": [], "masques": [], "audio": []}}
            if tag == "audio":
                clef = f"{n.id} {src}".lower()
                if re.search(r"bgm|musique|music", clef) or piste == "musique":
                    genre, p = "musique", "musique"
                elif re.search(r"voice|voix|narration|\bvo\b", clef) or piste == "video":
                    genre, p = "voix", "video"
                else:
                    genre, p = "bruitage", "bruits"
                nom_son = nom_fichier(src).replace("-", " ").replace("_", " ") or (n.id or "")
                el["label"] = propre(n.attrs.get("data-label")) or {"musique": f"Musique {nom_son}", "voix": f"Voix {nom_son}", "bruitage": f"Bruitage {nom_son}"}[genre]
                el["_i"]["audio"] = [(compo.chemin, n.id)] if n.id else []
                if genre == "voix":
                    el["_i"]["coupe"] = True
                elif not n.id:
                    el["retirable"], el["raison"] = False, "clip audio sans id : impossible de le couper dans la copie"
            elif tag == "video" and est_camera(n):
                genre, p = "camera", "video"
                el["label"] = propre(n.attrs.get("data-label")) or ("Caméra (forme détourée)" if "forme" in src else "Caméra")
                el["retirable"], el["raison"] = False, "c'est la caméra de toute la vidéo : retire plutôt des morceaux du rush ou des mots"
            elif "cap" in cls or re.fullmatch(r"cap\d+", n.id or "") or any(a.id == "caps" for a in n.ancetres()):
                genre, p = "sous-titre", "texte"
                el["label"] = propre(n.attrs.get("data-label")) or f"Sous-titre {guil(court(texte_visible(n), 34))}"
                el["_i"]["masques"] = [(compo.chemin, "#" + n.id)] if n.id else []
            elif n.attrs.get("data-composition-src") or "scene" in cls or tag == "section":
                genre, p = "scene", "motion"
                scenes.append(el)
                el["_i"]["masques"] = [(compo.chemin, "#" + n.id)] if n.id else []
            elif tag == "img" and n.parent is not None and any(x.tag == "video" and est_camera(x) for x in n.parent.enfants):
                genre, p = "camera", "video"
                el["label"] = propre(n.attrs.get("data-label")) or "Dernière image de la caméra"
                el["retirable"], el["raison"] = False, "image de fin de la caméra : elle suit la caméra"
            else:
                texte = est_texte(n)
                genre, p = ("texte" if texte else "element"), ("texte" if texte else "motion")
                el["label"] = propre(n.attrs.get("data-label")) or etiquette_element(n, [])
                el["_i"]["masques"] = [(compo.chemin, "#" + n.id)] if n.id else []
                if not n.descendants() and not texte_visible(n) and not src:
                    genre = "inconnu"
                    el["retirable"], el["raison"] = False, "élément de fond non reconnu : demande-le à l'IA"
            if piste and genre not in ("camera",):
                p = piste
            el.update(genre=genre, piste=p, id=ident(n, f"{genre}-{len(els) + 1}"))
            if genre in ("scene", "sous-titre", "texte", "element") and not el["_i"]["masques"] and el["retirable"]:
                el["retirable"], el["raison"] = False, "clip sans id : impossible de le masquer dans la copie"
            if compo.hote is not None:
                el["_i"]["hote"] = compo.hote
            clip_el[(compo.chemin, id(n))] = ajouter(el)
    for compo in compos[1:]:
        h = clip_el.get((princ.chemin, id(compo.hote)))
        if h:
            for el in els.values():
                if el["_i"].get("hote") is compo.hote and el is not h:
                    el["parent"] = h["id"]
    scenes.sort(key=lambda e: e["debut"])
    for k, sc in enumerate(scenes):
        sc["_i"]["numero"] = k + 1
        if "label" not in sc:
            n = sc["_i"]["noeud"]
            if n.attrs.get("data-label"):
                sc["label"] = propre(n.attrs["data-label"])
            else:
                dits = mots_de([dict(w, debut=vers_base(w["debut"], coupes_base), fin=vers_base(w["fin"], coupes_base)) for w in mots] if coupes_base else mots,
                               sc["debut"], sc["fin"], 5)
                sc["label"] = f"Scène {k + 1}" + (f" : {guil(dits)}" if dits else "")

    # 2. les animations
    elements = {}  # clé -> El
    effets = []
    globaux = {}
    for compo in compos:
        hote_el = clip_el.get((princ.chemin, id(compo.hote))) if compo.hote is not None else None
        for tw in compo.tweens():
            for sel in tw["cibles"]:
                noeuds = compo.resoudre(sel)
                fam = famille(sel)
                if not noeuds:
                    if fam:
                        effets.append((fam, tw, sel))
                    else:
                        globaux.setdefault((compo.chemin, sel), []).append(tw)
                    continue
                n = noeuds[0]
                clip = compo.clip_de(n)
                cel = clip_el.get((compo.chemin, id(clip))) if clip is not None else hote_el
                if cel is None:
                    if fam:
                        effets.append((fam, tw, sel))
                    else:
                        globaux.setdefault((compo.chemin, sel), []).append(tw)
                    continue
                if cel["genre"] in ("sous-titre", "camera", "voix", "musique", "bruitage", "inconnu") or (clip is n and len(noeuds) == 1):
                    cel["_i"]["tweens"].append(tw)
                    continue
                cle = (compo.chemin, id(n)) if (sel.startswith("#") and len(noeuds) == 1) else (compo.chemin, sel)
                el = elements.get(cle)
                if el is None:
                    masque = "#" + n.id if (sel.startswith("#") and len(noeuds) == 1 and n.id) else sel
                    el = {"genre": "texte" if est_texte(n) else "element", "retirable": True, "parent": cel["id"],
                          "_i": {"fichier": compo.chemin, "noeud": n, "tweens": [], "masques": [(compo.chemin, masque)], "audio": [], "clip": cel}}
                    elements[cle] = el
                el["_i"]["tweens"].append(tw)
    # éléments déclarés (data-id ou data-piste) même sans animation
    for compo in compos:
        hote_el = clip_el.get((princ.chemin, id(compo.hote))) if compo.hote is not None else None
        for n in compo.dom.iter():
            if compo.est_clip(n) or not (n.attrs.get("data-id") or n.attrs.get("data-piste")) or not n.id:
                continue
            clip = compo.clip_de(n)
            cel = clip_el.get((compo.chemin, id(clip))) if clip is not None else hote_el
            if cel is None or cel["genre"] not in ("scene", "element", "texte") or (compo.chemin, id(n)) in elements:
                continue
            elements[(compo.chemin, id(n))] = {"genre": "texte" if est_texte(n) else "element", "retirable": True, "parent": cel["id"],
                                                "_i": {"fichier": compo.chemin, "noeud": n, "tweens": [], "masques": [(compo.chemin, "#" + n.id)], "audio": [], "clip": cel}}
    prets = []
    for el in elements.values():
        n, cel = el["_i"]["noeud"], el["_i"]["clip"]
        tws = sorted((tw for tw in el["_i"]["tweens"] if tw["t"] is not None), key=lambda tw: tw["t"])
        piste = n.attrs.get("data-piste")
        el["label"] = etiquette_element(n, el["_i"]["tweens"])
        if el["label"].startswith(("Texte tapé", "Compteur")):
            el["genre"] = "texte"
        el["piste"] = piste if piste in PISTES else ("texte" if el["genre"] == "texte" else "motion")
        el["id"] = ident(n, "")
        if not el["id"]:
            sel = el["_i"]["masques"][0][1]
            el["id"] = f"{cel['id']}-{re.sub(r'[^A-Za-z0-9_-]+', '', sel) or 'el'}"
        debut = tws[0]["t"] if tws else cel["debut"]
        fin = cel["fin"]
        if tws:
            der = tws[-1]
            if num((der.get("vers") or {}).get("opacity")) == 0 and der["methode"] in ("to", "set", "fromTo"):
                fin = der["t"] + (der["duree"] or 0)
        el["debut"], el["fin"] = max(cel["debut"], min(debut, cel["fin"])), max(cel["debut"], min(fin, cel["fin"]))
        if el["fin"] - el["debut"] < 0.05:
            el["fin"] = min(cel["fin"], el["debut"] + 0.3)
        prets.append(el)
    # une série numérotée de frères (barres br0 à br23, coches rk0 à rk4) est une seule animation
    series = {}
    for el in prets:
        n = el["_i"]["noeud"]
        m = re.fullmatch(r"(.*?\D)(\d+)", n.id or "")
        if m and not n.attrs.get("data-id") and not n.attrs.get("data-label") and n.parent is not None:
            series.setdefault((el["_i"]["fichier"], id(n.parent), m.group(1)), []).append(el)
    fondus = set()
    for (fichier, _, prefixe), membres in series.items():
        if len(membres) < 5:
            continue
        tete = membres[0]
        groupe = {"id": f"groupe-{prefixe}", "genre": tete["genre"], "piste": tete["piste"], "retirable": True, "parent": tete["parent"],
                  "label": f"{tete['label']} (x{len(membres)})", "debut": min(e["debut"] for e in membres), "fin": max(e["fin"] for e in membres),
                  "_i": {**tete["_i"], "tweens": [tw for e in membres for tw in e["_i"]["tweens"]], "masques": [m for e in membres for m in e["_i"]["masques"]]}}
        if groupe["label"].startswith("Forme #"):
            groupe["label"] = f"Formes #{prefixe}0 à #{prefixe}{len(membres) - 1}"
        fondus.update(id(e) for e in membres)
        prets.append(groupe)
    for el in sorted((e for e in prets if id(e) not in fondus), key=lambda e: e["debut"]):
        ajouter(el)

    # 3. les effets globaux, regroupés par famille et par moment
    whips = [tw["t"] for fam, tw, _ in effets if fam == "transition" and tw["t"] is not None]
    par_famille = {}
    for fam, tw, sel in effets:
        if tw["t"] is None:
            continue
        if fam == "punch":
            tout = {**(tw.get("de") or {}), **(tw.get("vers") or {})}
            fam = "punch" if "scale" in tout else "secousse"
        if fam == "flash" and any(abs(w - tw["t"]) <= 0.02 for w in whips):
            fam = "transition"
        par_famille.setdefault(fam, []).append(tw)
    for fam, tws in par_famille.items():
        tws.sort(key=lambda tw: tw["t"])
        groupes = [tws] if fam == "derive" else []
        if fam != "derive":
            for tw in tws:
                if groupes and tw["t"] - groupes[-1][-1]["t"] <= ECARTS.get(fam, 0.45):
                    groupes[-1].append(tw)
                else:
                    groupes.append([tw])
        for g in groupes:
            t0 = g[0]["t"]
            fin = max(tw["t"] + (tw["duree"] if tw["duree"] is not None else 0.3) for tw in g)
            if fam == "camera":
                vers = next((tw.get("vers") or {} for tw in g if "x" in (tw.get("vers") or {})), {})
                de = next((tw.get("de") or {} for tw in g if tw.get("de")), {})
                x, y = num(vers.get("x")), num((g[0].get("vers") or {}).get("y"))
                if t0 < 0.05 and num(de.get("y"), 0) > 1400:
                    label = "La caméra entre par le bas"
                elif y is not None and y >= 1900:
                    label = "La caméra sort par le bas"
                elif x is not None:
                    label = "La caméra glisse " + ("à gauche" if x < 200 else "au centre" if x < 450 else "à droite")
                else:
                    label = "La caméra bouge"
            else:
                label = LABELS_EFFETS.get(fam, "Effet")
            ajouter({"id": "effet-derive" if fam == "derive" else f"effet-{fam}-{int(round(t0 * 1000))}", "piste": "motion", "genre": "effet",
                     "debut": t0, "fin": max(fin, t0 + 0.1), "label": label, "retirable": all(tw["retirable"] for tw in g),
                     "_i": {"famille": fam, "tweens": g, "masques": [], "audio": []}})
    for (fichier, sel), tws in globaux.items():
        tws = [tw for tw in tws if tw["t"] is not None]
        if not tws:
            continue
        ajouter({"id": f"effet-{re.sub(r'[^A-Za-z0-9_-]+', '', sel) or 'global'}", "piste": "motion", "genre": "inconnu",
                 "debut": min(tw["t"] for tw in tws), "fin": max(tw["t"] + (tw["duree"] or 0) for tw in tws),
                 "label": f"Animation globale {sel}", "retirable": False, "raison": "effet global non reconnu : demande-le à l'IA",
                 "_i": {"tweens": tws, "masques": [], "audio": []}})

    # 4. le rush : morceaux gardés
    coupes = ctx.coupes(duree_base)
    if coupes:
        fichier, segs, vitesse = coupes
        source = "montage/source.mp4" if os.path.isfile(os.path.join(ctx.montage, "source.mp4")) else None
        acc = 0.0
        mots_base = [dict(w, debut=vers_base(w["debut"], coupes_base), fin=vers_base(w["fin"], coupes_base)) for w in mots] if coupes_base else mots
        for a, b in segs:
            d0, d1 = acc / vitesse, (acc + b - a) / vitesse
            acc += b - a
            dits = mots_de(mots_base, d0, d1)
            el = {"id": f"rush-{int(round(a * 1000))}", "piste": "video", "genre": "rush", "debut": d0, "fin": min(d1, duree_base),
                  "label": guil(dits) if dits else "Plan sans parole", "retirable": True,
                  "_i": {"coupe": True, "masques": [], "audio": [], "tweens": []}}
            if source:
                el["source"] = {"fichier": source, "debut": round(a, 3), "fin": round(b, 3)}
            ajouter(el)
    else:
        ctx.avertissements.append("Coupes du rush introuvables : seuls les mots servent à couper.")

    # 5. le son du kit
    stems = ctx.stems(duree_base)
    sons = stems.get("sons")
    if sons:
        etiq = sons.get("etiquettes") if isinstance(sons.get("etiquettes"), list) else []
        for k, b in enumerate(sons["bruitages"]):
            t, f = num(b[0], 0.0), str(b[1])
            e = etiq[k] if k < len(etiq) and isinstance(etiq[k], dict) else {}
            fb = os.path.join(stems["banque"], f)
            d = duree_son(fb) if os.path.isfile(fb) else 0.5
            nom = nom_fichier(f).replace("-", " ").replace("_", " ")
            el = {"id": propre(e.get("id")) or f"bruit-{k}-{re.sub(r'[^a-z0-9]+', '-', nom.lower()).strip('-')}", "piste": "bruits", "genre": "bruitage",
                  "debut": t, "fin": min(duree_base, t + d), "label": propre(e.get("label")) or f"Bruitage {nom}", "retirable": stems["ok"],
                  "_i": {"bruit": k, "masques": [], "audio": [], "tweens": []}}
            if not stems["ok"]:
                el["raison"] = f"son déjà mélangé : {stems['raison']}"
            ajouter(el)
    if stems.get("musique"):
        mus = sons.get("musique") if isinstance((sons or {}).get("musique"), dict) else {}
        el = {"id": propre(mus.get("id")) or "musique", "piste": "musique", "genre": "musique", "debut": 0.0, "fin": duree_base,
              "label": propre(mus.get("label")) or f"Musique de fond ({nom_fichier(stems['musique'])})", "retirable": stems["ok"],
              "_i": {"musique": True, "masques": [], "audio": [], "tweens": []}}
        if not stems["ok"]:
            el["raison"] = f"son déjà mélangé : {stems['raison']}"
        ajouter(el)
    audio_compo = any(e["genre"] in ("voix", "musique", "bruitage") and e["_i"].get("noeud") is not None for e in els.values())
    son = "stems" if stems["ok"] else ("composition" if audio_compo else "video")

    # 6. retouches déjà faites : on retire, puis on recale sur la vidéo actuelle
    sortie = {p: [] for p in PISTES}
    courants = {}
    for el in els.values():
        if el["id"] in retires or (el["genre"] == "musique" and sans_musique and el["_i"].get("musique")):
            el["_i"]["retire"] = True
            continue
        morceaux = soustraire(el["debut"], el["fin"], coupes_base) if el["genre"] == "rush" else [[el["debut"], el["fin"]]]
        for k, (a, b) in enumerate(morceaux):
            a, b = max(0.0, a), min(duree_base, b)
            a2, b2 = vers_courant(a, coupes_base), vers_courant(b, coupes_base)
            if b2 - a2 < 0.5 / fps:
                continue
            label = el["label"]
            if el["genre"] == "rush" and coupes_base:
                dits = mots_de(mots, a2, b2)
                label = guil(dits) if dits else "Plan sans parole"
            sortie_el = {"id": el["id"] if k == 0 else f"{el['id']}-{k + 1}", "debut": round(a2, 3), "fin": round(b2, 3), "label": label}
            if el.get("source"):
                s = el["source"]
                v = (s["fin"] - s["debut"]) / max(1e-6, el["fin"] - el["debut"])
                sortie_el["source"] = {"fichier": s["fichier"], "debut": round(s["debut"] + (a - el["debut"]) * v, 3), "fin": round(s["debut"] + (b - el["debut"]) * v, 3)}
            sortie_el["retirable"] = bool(el["retirable"])
            if not el["retirable"]:
                sortie_el["raison"] = el.get("raison") or "non retirable"
            sortie_el["genre"] = el["genre"]
            if el.get("parent"):
                sortie_el["parent"] = el["parent"]
            sortie[el["piste"]].append(sortie_el)
            courants[sortie_el["id"]] = (el, a, b)
    for p in PISTES:
        sortie[p].sort(key=lambda e: (e["debut"], e["fin"]))

    # 7. les actions marquantes
    actions = []
    vus = {}
    for el in els.values():
        if el["_i"].get("retire") or el["id"] not in courants:
            continue
        t = None
        if el["genre"] in ("element", "texte"):
            tws = sorted((tw for tw in el["_i"]["tweens"] if tw["t"] is not None),
                         key=lambda tw: (tw["t"], 0 if tw["methode"] in ("fromTo", "from", "taper", "compteur", "trace") else 1))
            if not tws:
                continue
            tw = tws[0]
            t = vers_courant(tw["t"], coupes_base)
            texte = phrase_tween(tw, el["label"])
            vus[el["id"]] = t
        elif el["genre"] == "effet" and el["_i"].get("famille") in EFFETS_MARQUANTS:
            t = vers_courant(el["debut"], coupes_base)
            texte = el["label"]
        elif el["genre"] == "bruitage":
            t = vers_courant(el["debut"], coupes_base)
            texte = el["label"]
        else:
            continue
        if any(a <= el["debut"] + 1e-6 and el["debut"] < b for a, b in coupes_base):
            continue
        actions.append({"t": round(t, 3), "texte": propre(texte + ancre(t, mots)), "element": el["id"], "_el": el})
    garde = []
    for a in actions:
        el = a.pop("_el")
        parent_anime = any(abs(vus.get(x["id"], -9) - a["t"]) <= 0.06 for x in (elements.get((el["_i"].get("fichier"), id(anc))) for anc in (el["_i"]["noeud"].ancetres() if el["_i"].get("noeud") is not None and el["genre"] in ("element", "texte") else [])) if x)
        if not parent_anime:
            garde.append(a)
    garde.sort(key=lambda a: a["t"])

    # 8. contrôle de cohérence avec la vidéo
    attendu = duree_base - sum(max(0.0, min(b, duree_base) - max(a, 0.0)) for a, b in coupes_base)
    if abs(attendu - info_video["duree"]) > 0.5:
        ctx.avertissements.append(f"La composition ({attendu:.2f} s) ne correspond pas à v{ctx.n} ({info_video['duree']:.2f} s) : le rendu sans IA pourrait différer.")

    entrees = [ctx.composition, *[c.chemin for c in compos[1:]], ctx.video, ctx.mots_fichier, os.path.join(ctx.montage, "retouches.json"),
               os.path.join(ctx.atelier, "sons.json"), os.path.join(ctx.atelier, "mixer.py"), stems.get("voix") or "", os.path.abspath(__file__)]
    if coupes:
        entrees.append(coupes[0])
    sig = []
    for f in entrees:
        try:
            st = os.stat(f)
            sig.append([relatif(ctx.projet, f) if f.startswith(ctx.projet) else os.path.basename(f), st.st_size, st.st_mtime_ns])
        except OSError:
            sig.append([os.path.basename(f) if f else "", None, None])
    empreinte = hashlib.sha1(json.dumps([CODE_OUTIL, sig]).encode()).hexdigest()

    tl = {"version": 1, "slug": slug, "video": f"versions/v{ctx.n}.mp4", "duree": round(info_video["duree"] or duree_base, 3), "fps": fps,
          "pistes": sortie, "actions": garde, "mots": mots, "genereLe": datetime.now(timezone.utc).isoformat(timespec="seconds"),
          "composition": relatif(ctx.projet, ctx.composition), "son": son, "empreinte": empreinte,
          "avertissements": ctx.avertissements}
    if ctx.retouches_valides:
        b = ctx.retouches.get("base") or {}
        tl["base"] = {"video": b.get("video"), "duree": b.get("duree", round(duree_base, 3)), "coupes": [[round(a, 3), round(b_, 3)] for a, b_ in coupes_base],
                      "retires": len(retires)}
    interne = {"ctx": ctx, "compos": compos, "princ": princ, "fps": fps, "duree_base": duree_base, "video": info_video,
               "els": els, "courants": courants, "coupes_base": coupes_base, "retires": retires, "sans_musique": sans_musique,
               "stems": stems, "mots": mots, "son": son}
    return tl, interne


def principal(argv=None):
    p = argparse.ArgumentParser(description="Écrit montage/timeline.json pour « Voir le rush » du Studio.")
    p.add_argument("slug")
    p.add_argument("--forcer", action="store_true", help="réécrit même si rien n'a changé")
    p.add_argument("--sortie", help="écrit ailleurs (essais)")
    p.add_argument("--composition", help="lit une autre composition (essais)")
    a = p.parse_args(argv)
    try:
        tl, interne = construire(a.slug, a.composition)
    except Erreur as e:
        print(str(e), file=sys.stderr)
        return 2
    except Exception as e:  # montage illisible : on le dit, sans planter le serveur
        import traceback
        traceback.print_exc()
        print(f"Montage illisible : {e}", file=sys.stderr)
        return 2
    sortie = a.sortie or os.path.join(interne["ctx"].montage, "timeline.json")
    if not a.forcer and os.path.isfile(sortie) and (lire_json(sortie) or {}).get("empreinte") == tl["empreinte"]:
        print(f"timeline.json déjà à jour ({tl['video']})")
        return 0
    ecrire_json(sortie, tl)
    n = {k: len(v) for k, v in tl["pistes"].items()}
    print(f"timeline.json écrit ({tl['video']}, {tl['duree']} s) : vidéo {n['video']}, motion {n['motion']}, texte {n['texte']}, "
          f"bruits {n['bruits']}, musique {n['musique']}, {len(tl['actions'])} actions, {len(tl['mots'])} mots"
          + (f", {len(tl['avertissements'])} avertissement(s)" if tl["avertissements"] else ""))
    return 0


if __name__ == "__main__":
    sys.exit(principal())
