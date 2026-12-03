"""Découpe une vidéo en planches d'images horodatées, pour qu'un modèle léger (Haiku) la « regarde ».

    python -X utf8 outils/planches.py <video> <dossier_sortie> [--ips 1] [--grille 3x3] [--largeur 640]

Chaque planche regroupe plusieurs images (1 image = 1/ips seconde) avec le timecode en jaune.
Pour une vidéo verticale, préférer --grille 4x2 --largeur 288.
"""
import argparse
import subprocess
import sys
from pathlib import Path


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("video", type=Path)
    p.add_argument("sortie", type=Path)
    p.add_argument("--ips", type=float, default=1.0)
    p.add_argument("--grille", default=None, help="ex. 3x3 (horizontal) ou 4x2 (vertical)")
    p.add_argument("--largeur", type=int, default=None)
    a = p.parse_args()

    sonde = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", str(a.video)],
        capture_output=True, text=True, check=True,
    ).stdout.strip().split(",")
    largeur, hauteur = int(sonde[0]), int(sonde[1])
    vertical = hauteur > largeur
    grille = a.grille or ("4x2" if vertical else "3x3")
    vignette = a.largeur or (288 if vertical else 640)

    a.sortie.mkdir(parents=True, exist_ok=True)
    filtre = (
        f"fps={a.ips},scale={vignette}:-2,"
        "drawtext=text='%{pts\\:hms}':x=8:y=8:fontsize=20:fontcolor=yellow:box=1:boxcolor=black@0.6,"
        f"tile={grille}"
    )
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(a.video), "-vf", filtre, "-q:v", "4", str(a.sortie / "planche-%03d.jpg")],
        check=True,
    )
    n = len(list(a.sortie.glob("planche-*.jpg")))
    print(f"{n} planches ({grille}, {a.ips} i/s) -> {a.sortie}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
