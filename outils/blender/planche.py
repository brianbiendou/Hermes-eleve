"""Planche de contrôle : extrait des images d'une vidéo (2 i/s par défaut) et
les assemble en une seule image annotée (temps), à regarder avec l'outil Read.

  python -X utf8 outils/blender/planche.py contenu/demos/blender/titre_chrome.mp4
  python -X utf8 outils/blender/planche.py video.mp4 --fps 4 --largeur 360 --colonnes 5
"""

import argparse
import glob
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--fps", type=float, default=2.0)
    ap.add_argument("--largeur", type=int, default=0, help="largeur d'une vignette (px)")
    ap.add_argument("--colonnes", type=int, default=0)
    ap.add_argument("--sortie", default="")
    ap.add_argument("--debut", type=float, default=0.0)
    ap.add_argument("--fin", type=float, default=0.0)
    a = ap.parse_args()

    with tempfile.TemporaryDirectory() as tmp:
        cmd = ["ffmpeg", "-v", "error", "-y"]
        if a.debut:
            cmd += ["-ss", str(a.debut)]
        cmd += ["-i", a.video]
        if a.fin:
            cmd += ["-t", str(a.fin - a.debut)]
        cmd += ["-vf", "fps=%g" % a.fps, os.path.join(tmp, "i_%04d.png")]
        subprocess.run(cmd, check=True)
        fichiers = sorted(glob.glob(os.path.join(tmp, "i_*.png")))
        if not fichiers:
            raise SystemExit("aucune image extraite")
        ims = [Image.open(f).convert("RGB") for f in fichiers]
        w0, h0 = ims[0].size
        portrait = h0 > w0
        larg = a.largeur or (270 if portrait else 480)
        haut = int(h0 * larg / w0)
        cols = a.colonnes or (min(6, len(ims)) if portrait else min(4, len(ims)))
        lignes = (len(ims) + cols - 1) // cols
        bande = 22
        planche = Image.new("RGB", (cols * larg, lignes * (haut + bande)), (40, 40, 40))
        d = ImageDraw.Draw(planche)
        try:
            fonte = ImageFont.truetype("arial.ttf", 15)
        except OSError:
            fonte = ImageFont.load_default()
        for i, im in enumerate(ims):
            x, y = (i % cols) * larg, (i // cols) * (haut + bande)
            planche.paste(im.resize((larg, haut), Image.LANCZOS), (x, y + bande))
            t = a.debut + i / a.fps
            d.text((x + 6, y + 3), "%.1f s" % t, fill=(255, 220, 0), font=fonte)
        sortie = a.sortie or os.path.splitext(a.video)[0] + "_planche.png"
        planche.save(sortie)
        print(sortie)


if __name__ == "__main__":
    main()
