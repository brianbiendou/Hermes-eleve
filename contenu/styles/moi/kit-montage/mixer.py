"""Bande-son du kit : voix recoupée (voix-vN.wav), bruitages légers, musique libre de droits en fond.

À copier dans contenu/projets/<slug>/montage/vN/, à côté de sons.json (écrit par gen.py) :
    python -X utf8 mixer.py                 -> mix.wav (voix + musique + bruitages)
    python -X utf8 mixer.py --sans-musique  -> mix-sans-musique.wav (voix + bruitages : pour ajouter un son dans l'appli)

sons.json : { "duree": s, "bruitages": [[t, "fichier.wav"], …], "etiquettes": [{ id, label }, …],
              "musique": { "id": "musique", "fichier": "<fichier de assets/sons/musiques/>", "label": "…" } }
Musique normalisée à -14 LUFS puis baissée de MUSIQUE_DB, bouclée en fondu, ducking léger sous la voix, fondu de sortie
0,4 s. Voix à -14 LUFS, crête -1 dBTP au plus. Bruitages lus dans contenu/styles/<style>/assets/sons/bruitages/.
"""
import json
import os
import re
import subprocess
import sys

SANS = "--sans-musique" in sys.argv
MUSIQUE_DB = -20            # la musique s'entend légèrement, jamais par-dessus la voix
BRUITAGES_DB = -10          # environ 16 dB sous la voix
MUSIQUE_DEFAUT = "mixkit-a-happy-child.mp3"

ICI = os.path.dirname(os.path.abspath(__file__))


def banque_sons():
    """Le dossier assets/sons du style du projet (projet.json > style ou pole), sinon celui de « moi »."""
    d = ICI
    for _ in range(8):
        if os.path.isfile(os.path.join(d, "projet.json")):
            projet = json.load(open(os.path.join(d, "projet.json"), encoding="utf-8"))
            contenu = os.path.dirname(os.path.dirname(d))
            for nom in (projet.get("style"), projet.get("pole"), "moi"):
                if nom and os.path.isdir(os.path.join(contenu, "styles", nom, "assets", "sons")):
                    return os.path.join(contenu, "styles", nom, "assets", "sons")
        d = os.path.dirname(d)
    return os.path.abspath(os.path.join(ICI, "..", "assets", "sons"))   # kit lancé depuis son dossier de style


STY = banque_sons()
cfg = json.load(open(os.path.join(ICI, "sons.json"), encoding="utf-8"))
duree = cfg["duree"]
voix_src = next((os.path.join(ICI, f) for f in sorted(os.listdir(ICI)) if re.fullmatch(r"voix-v\d+\.wav", f)), None)
if not voix_src:
    raise SystemExit("voix-vN.wav introuvable à côté de mixer.py")
mus_fichier = ((cfg.get("musique") or {}).get("fichier")) or MUSIQUE_DEFAUT


def mesure(f, af=""):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", f, "-af", (af + "," if af else "") + "loudnorm=print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    return json.loads(re.findall(r"\{[^{}]*\}", r.stderr)[-1])


def deux_passes(src, dst, cible, tp):
    m = mesure(src)
    af = (f"loudnorm=I={cible}:TP={tp}:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
          f"measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", src, "-af", af, "-ar", "48000", "-c:a", "pcm_s24le", dst], check=True)


# 1. voix seule à -14 LUFS
voix = os.path.join(ICI, "voix-14.wav")
deux_passes(voix_src, voix, -14, -1.5)
# 2. musique à -14 LUFS puis bouclée (fondu enchaîné 2 s) sur toute la durée
mus14 = os.path.join(ICI, "musique-14.wav")
deux_passes(os.path.join(STY, "musiques", os.path.basename(mus_fichier)), mus14, -14, -2)
mus = os.path.join(ICI, "musique-boucle.wav")
subprocess.run(["ffmpeg", "-y", "-v", "error", "-stream_loop", "-1", "-i", mus14, "-filter_complex",
                f"[0:a]atrim=0:{duree},volume={MUSIQUE_DB}dB,afade=t=out:st={max(0, duree - 0.4)}:d=0.4[m]",
                "-map", "[m]", "-ar", "48000", "-c:a", "pcm_s24le", mus], check=True)
# 3. mélange : musique en ducking léger sous la voix, bruitages de la banque
entrees = ["-i", voix, "-i", mus]
fc = ["[0:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:%s,asplit=2[v][vsc]" % duree,
      "[1:a]aformat=sample_rates=48000:channel_layouts=stereo[mu]",
      "[mu][vsc]sidechaincompress=threshold=0.04:ratio=3:attack=20:release=350:makeup=1[mud]"]
labels = ["[v]", "[mud]"]
if SANS:
    fc = ["[0:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:%s[v]" % duree]
    labels = ["[v]"]
for k, (t, f, *_) in enumerate(cfg["bruitages"]):
    entrees += ["-i", os.path.join(STY, "bruitages", f)]
    ms = int(round(t * 1000))
    fc.append(f"[{k + 2}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume={BRUITAGES_DB}dB,adelay={ms}|{ms}[b{k}]")
    labels.append(f"[b{k}]")
fc.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:duration=first,atrim=0:{duree}[pre]")
brut = os.path.join(ICI, "mix-brut-sans-musique.wav" if SANS else "mix-brut.wav")
subprocess.run(["ffmpeg", "-y", "-v", "error", *entrees, "-filter_complex", ";".join(fc), "-map", "[pre]", "-c:a", "pcm_s24le", brut], check=True)
# 4. ensemble ramené à -14 LUFS, crête sous -1 dBTP
fin = os.path.join(ICI, "mix-sans-musique.wav" if SANS else "mix.wav")
m = mesure(brut)
af = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
      f"measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,alimiter=limit=0.85:level=false")
subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", brut, "-af", af, "-ar", "48000", "-c:a", "pcm_s24le", fin], check=True)
print("voix seule", mesure(voix)["input_i"], "LUFS ; musique", mesure(mus)["input_i"], "LUFS ; mix",
      mesure(fin)["input_i"], "LUFS", mesure(fin)["input_tp"], "dBTP")
