"""Étalonne (et détoure si fond vert) une prise caméra seule, et sort une image avant / après pour comparer.

    python -X utf8 prep_camera.py <entree.mp4> <sortie.mp4|sortie.webm> [--fond-vert] [--controle dossier]

- sortie .mp4 : la caméra étalonnée (H.264) ;
- sortie .webm avec --fond-vert : la forme détourée sur fond transparent (VP9 + alpha), clé sur le vert #00FF00 ;
- --controle : écrit avant.png et apres.png (image du milieu) pour regarder l'étalonnage avant de livrer.
L'étalonnage est celui de style.json > prise.etalonnage ; règle-le ici si ta lumière est différente
(luminance moyenne du visage visée : 60 à 85 sur 255, jamais un blanc brûlé).
Lancer seul (un seul rendu lourd à la fois) : python -X utf8 outils/rendu_seul.py -- python -X utf8 <ce fichier> …
"""
import os
import subprocess
import sys

ETALONNAGE = ("eq=contrast=1.08:saturation=1.10:gamma=0.98,"
              "curves=m='0/0 0.08/0.05 0.22/0.19 0.5/0.5 0.75/0.77 0.94/0.955 1/1',"
              "vibrance=0.10,unsharp=5:5:0.35:3:3:0.0")


def run(cmd):
    print(">>", " ".join(cmd[:6]), "…", flush=True)
    subprocess.run(cmd, check=True)


def duree(f):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f],
                       capture_output=True, text=True)
    return float(r.stdout.strip() or 0)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) < 2:
        raise SystemExit(__doc__)
    entree, sortie = args[0], args[1]
    fond_vert = "--fond-vert" in sys.argv
    if fond_vert:
        fc = ("[0:v]split[a][b];"
              "[a]colorkey=0x00FF00:0.22:0.08,format=yuva420p,alphaextract,erosion,erosion,gblur=sigma=0.7[m];"
              f"[b]{ETALONNAGE}[g];[g][m]alphamerge,format=yuva420p[o]")
        run(["ffmpeg", "-y", "-v", "error", "-threads", "4", "-filter_threads", "2", "-i", entree, "-filter_complex", fc,
             "-map", "[o]", "-an", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "18",
             "-deadline", "good", "-cpu-used", "3", "-row-mt", "1", "-threads", "4", "-metadata:s:v:0", "alpha_mode=1", sortie])
    else:
        run(["ffmpeg", "-y", "-v", "error", "-threads", "4", "-filter_threads", "2", "-i", entree, "-vf", ETALONNAGE,
             "-c:v", "libx264", "-crf", "14", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "copy",
             "-movflags", "+faststart", sortie])
    if "--controle" in sys.argv:
        dossier = sys.argv[sys.argv.index("--controle") + 1]
        os.makedirs(dossier, exist_ok=True)
        t = f"{duree(entree) / 2:.2f}"
        run(["ffmpeg", "-y", "-v", "error", "-ss", t, "-i", entree, "-frames:v", "1", os.path.join(dossier, "avant.png")])
        run(["ffmpeg", "-y", "-v", "error", "-ss", t, "-i", entree, "-vf", ETALONNAGE, "-frames:v", "1",
             os.path.join(dossier, "apres.png")])
    print("OK", sortie)


if __name__ == "__main__":
    main()
