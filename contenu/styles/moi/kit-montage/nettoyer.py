"""Premier nettoyage d'une prise : coupe les blancs, les redites et les faux départs, accélère un peu la parole.

À copier dans contenu/projets/<slug>/montage/nettoyage/ puis régler les constantes ci-dessous (DEBUT, FIN, EXCLU).
Entrées (dans montage/) : source.mp4 (la prise normalisée à 30 i/s) et voix-propre.wav (la voix améliorée, même durée).

- segments de parole lus sur l'enveloppe de la voix (-40 dB, pas de 10 ms), marge 0,04 s avant et 0,05 s après,
  tout blanc retiré, bornes calées sur la grille des images ;
- plages EXCLU retirées par soustraction (une plage peut tomber au milieu d'un segment de parole, par exemple le
  premier « ça » de « ça, ça ») : on y met les tentatives ratées, on garde la dernière tentative complète ;
- parole accélérée de VITESSE (hauteur de voix conservée) ;
- sorties : nettoyage/coupes-nettoyage.json, ../v1/coupes-v1.json, ../v1/voix-v1.wav et la caméra coupée, étalonnée
  (étalonnage de style.json > prise.etalonnage) dans ../v1/hyperframes/assets/ : camera-v1.mp4, ou forme-v1.webm
  (détourée, avec transparence) si la prise a été tournée en « forme seule sur fond vert ».

Options : --essai (affiche les coupes sans rien rendre), --voix (s'arrête après la voix).
Lancer seul (un seul rendu lourd à la fois) : python -X utf8 outils/rendu_seul.py -- python -X utf8 <ce fichier>
"""
import array
import json
import math
import os
import subprocess
import sys
import wave

# ---------- à régler pour chaque vidéo ----------
DEBUT, FIN = 0.0, None        # temps du premier et du dernier mot gardés (secondes du rush) ; None = jusqu'au bout
EXCLU = [                     # plages retirées (temps du rush), vérifiées à l'oreille et sur la transcription
    # (9.05, 19.30),  # exemple : deux tentatives ratées de la même phrase
]
VITESSE = 1.07                # parole un peu plus rapide (1.0 = vitesse normale)
FOND_VERT = False             # True si la caméra a été tournée en « forme seule sur fond vert » (Recorder)
VERSION = "v1"                # dossier de sortie : montage/<VERSION>/
ETALONNAGE = ("eq=contrast=1.08:saturation=1.10:gamma=0.98,"
              "curves=m='0/0 0.08/0.05 0.22/0.19 0.5/0.5 0.75/0.77 0.94/0.955 1/1',"
              "vibrance=0.10,unsharp=5:5:0.35:3:3:0.0")   # mettre "" pour ne rien étalonner
# -------------------------------------------------

ICI = os.path.dirname(os.path.abspath(__file__))
MONTAGE = os.path.dirname(ICI)
SORTIE = os.path.join(MONTAGE, VERSION)
ASSETS = os.path.join(SORTIE, "hyperframes", "assets")
SOURCE = os.path.join(MONTAGE, "source.mp4")
VOIX = os.path.join(MONTAGE, "voix-propre.wav")
FPS, PRE, POST, SEUIL_DB = 30, 0.04, 0.05, -40


def run(cmd):
    print(">>", " ".join(str(c) for c in cmd[:6]), "…", flush=True)
    subprocess.run(cmd, check=True)


# voix en 16 bits mono pour lire l'enveloppe
voix16 = os.path.join(ICI, "voix16.wav")
if not os.path.exists(voix16):
    run(["ffmpeg", "-y", "-v", "error", "-i", VOIX, "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", voix16])
w = wave.open(voix16)
sr = w.getframerate()
a = array.array("h", w.readframes(w.getnframes()))
duree_rush = len(a) / sr
fin = FIN if FIN is not None else duree_rush
st = 0.01
db = []
for i in range(int(duree_rush / st)):
    s = a[int(i * st * sr):int((i + 1) * st * sr)]
    db.append(20 * math.log10(math.sqrt(sum(x * x for x in s) / max(1, len(s))) / 32768 + 1e-9))
segs, on = [], None
for i, d in enumerate(db):
    if d > SEUIL_DB and on is None:
        on = i
    if d <= SEUIL_DB and on is not None:
        segs.append([on * st, i * st])
        on = None
if on is not None:
    segs.append([on * st, len(db) * st])
segs = [s for s in segs if s[1] - s[0] >= 0.03]   # clics ignorés


def soustraire(d, f):
    morceaux = [(d, f)]
    for e0, e1 in EXCLU:
        res = []
        for x, y in morceaux:
            if y <= e0 or x >= e1:
                res.append((x, y))
            else:
                if x < e0:
                    res.append((x, e0))
                if y > e1:
                    res.append((e1, y))
        morceaux = res
    return [m for m in morceaux if m[1] - m[0] >= 0.03]


out = []
for d, f in segs:
    d, f = max(DEBUT, d - PRE), min(fin, f + POST)
    if f - d >= 0.03:
        out += soustraire(d, f)
bords_fin = {e0 for e0, _ in EXCLU}
bords_debut = {e1 for _, e1 in EXCLU}
grille = []
for d, f in sorted(out):
    # bornes sur la grille des images, vers l'extérieur (marge) sauf au bord d'une plage exclue : là, vers l'intérieur
    d2 = math.ceil(d * FPS - 1e-6) / FPS if d in bords_debut else math.floor(d * FPS) / FPS
    f2 = math.floor(f * FPS + 1e-6) / FPS if f in bords_fin else math.ceil(f * FPS) / FPS
    if f2 - d2 < 0.03:
        continue
    if grille and d2 <= grille[-1][1]:
        grille[-1][1] = max(grille[-1][1], f2)
    else:
        grille.append([round(d2, 4), round(f2, 4)])
total = sum(f - d for d, f in grille)
coupes = {"source": "montage/source.mp4", "voix": "montage/voix-propre.wav",
          "regle": "enveloppe -40 dB, marges 0,04/0,05 s, blancs retirés, début sur le premier mot, fin sur le dernier",
          "vitesse": VITESSE, "exclu": EXCLU, "coupes": grille, "duree_avant_vitesse": round(total, 3),
          "duree": round(total / VITESSE, 3)}
json.dump(coupes, open(os.path.join(ICI, "coupes-nettoyage.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(grille), "segments,", round(total, 2), "s ->", round(total / VITESSE, 2), "s")
if "--essai" in sys.argv:
    print(grille)
    raise SystemExit
os.makedirs(ASSETS, exist_ok=True)
json.dump(coupes, open(os.path.join(SORTIE, f"coupes-{VERSION}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

# voix recoupée et accélérée
fc = [f"[0:a]atrim={d}:{f},asetpts=PTS-STARTPTS,afade=t=in:d=0.006,afade=t=out:st={f - d - 0.008:.4f}:d=0.008[a{k}]"
      for k, (d, f) in enumerate(grille)]
fc.append("".join(f"[a{k}]" for k in range(len(grille))) + f"concat=n={len(grille)}:v=0:a=1,atempo={VITESSE}[ao]")
open(os.path.join(ICI, "filtre-voix.txt"), "w", encoding="utf-8").write(";".join(fc))
run(["ffmpeg", "-y", "-v", "error", "-i", VOIX, "-filter_complex_script", os.path.join(ICI, "filtre-voix.txt"),
     "-map", "[ao]", "-ar", "48000", "-c:a", "pcm_s16le", os.path.join(SORTIE, f"voix-{VERSION}.wav")])
if "--voix" in sys.argv:
    raise SystemExit

# caméra : coupes par indices d'images (jamais par temps arrondis : la synchro dériverait), puis vitesse
cut = os.path.join(ICI, "cam-coupe.mp4")
fc = [f"[0:v]trim=start_frame={round(d * FPS)}:end_frame={round(f * FPS)},setpts=PTS-STARTPTS[v{k}]"
      for k, (d, f) in enumerate(grille)]
fc.append("".join(f"[v{k}]" for k in range(len(grille))) + f"concat=n={len(grille)}:v=1:a=0,setpts=PTS/{VITESSE},fps={FPS}[vo]")
open(os.path.join(ICI, "filtre-cam.txt"), "w", encoding="utf-8").write(";".join(fc))
run(["ffmpeg", "-y", "-v", "error", "-threads", "4", "-filter_threads", "2", "-i", SOURCE,
     "-filter_complex_script", os.path.join(ICI, "filtre-cam.txt"), "-map", "[vo]", "-an", "-c:v", "libx264", "-crf", "10",
     "-pix_fmt", "yuv420p", cut])

if FOND_VERT:
    # forme détourée : clé sur le vert de l'image non étalonnée, bords rognés de 2 px puis adoucis (aucun liseré vert)
    fc = ("[0:v]split[a][b];"
          "[a]colorkey=0x00FF00:0.22:0.08,format=yuva420p,alphaextract,erosion,erosion,gblur=sigma=0.7[m];"
          f"[b]{ETALONNAGE or 'null'}[g];[g][m]alphamerge,format=yuva420p[o]")
    run(["ffmpeg", "-y", "-v", "error", "-threads", "4", "-filter_threads", "2", "-i", cut, "-filter_complex", fc,
         "-map", "[o]", "-an", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "18", "-deadline", "good",
         "-cpu-used", "3", "-row-mt", "1", "-threads", "4", "-metadata:s:v:0", "alpha_mode=1",
         os.path.join(ASSETS, f"forme-{VERSION}.webm")])
else:
    run(["ffmpeg", "-y", "-v", "error", "-threads", "4", "-filter_threads", "2", "-i", cut,
         "-vf", ETALONNAGE or "null", "-an", "-c:v", "libx264", "-crf", "14", "-preset", "medium", "-pix_fmt", "yuv420p",
         "-movflags", "+faststart", os.path.join(ASSETS, f"camera-{VERSION}.mp4")])
print("OK : transcris maintenant", os.path.join(SORTIE, f"voix-{VERSION}.wav"), "vers", os.path.join(SORTIE, f"mots-{VERSION}.json"))
