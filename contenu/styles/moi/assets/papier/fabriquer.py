"""Fabrique le papier à grains BLANC du style par défaut (procédural, sans aucune image d'origine).

    python -X utf8 contenu/styles/moi/assets/papier/fabriquer.py [--graine 7]

Même grammaire que le papier relevé sur les vidéos de référence (voir STYLE.md, « Fond papier ») :
  - texture fixe (jamais animée) de papier aquarelle : bosses de 10 à 40 px éclairées d'en haut à gauche,
    écart type environ 3 niveaux ;
  - grain fin d'environ 1,7 niveau ;
  - grandes plages plus claires et plus sombres de 300 à 600 px, environ 4 niveaux ;
  - lumière non uniforme : un peu plus clair au tiers haut, plus sombre vers le bas.
Le papier est blanc (moyenne #F5F4F1) ; change la teinte dans ce fichier pour un autre papier.

Sorties (dans ce dossier) :
  papier-blanc-tuile.png  1080x1920, raccord parfait sur les 4 bords (bruit filtré par FFT, donc périodique),
                          sans dégradé de lumière : à répéter (background-repeat) ou à poser tel quel.
  papier-blanc.png        1080x1920, la tuile + la lumière cuite : le fond par défaut d'un plan 9:16.
  papier-blanc-apercu.png extrait 540x540 contrasté, pour vérifier le grain à l'oeil.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

L, H = 1080, 1920
ICI = Path(__file__).resolve().parent

# Couleur de base (blanc chaud très léger, même teinte relative que le papier d'origine : R > G > B de 1 à 3 niveaux).
BASE = np.array([246.0, 245.0, 242.0])


def bruit_bande(rng, lmin, lmax):
    """Bruit périodique (raccord sur les bords) dont les longueurs d'onde vont de lmin à lmax pixels, écart type 1."""
    blanc = rng.standard_normal((H, L))
    f = np.fft.fft2(blanc)
    fy = np.fft.fftfreq(H)[:, None]
    fx = np.fft.fftfreq(L)[None, :]
    r = np.sqrt(fx * fx + fy * fy)
    r[0, 0] = 1e-9
    longueur = 1.0 / r
    # fenêtre douce en log de la longueur d'onde
    centre = np.sqrt(lmin * lmax)
    largeur = np.log(lmax / lmin) / 2.0
    filtre = np.exp(-0.5 * (np.log(longueur / centre) / max(largeur, 1e-6)) ** 2)
    filtre[0, 0] = 0.0
    champ = np.real(np.fft.ifft2(f * filtre))
    return champ / champ.std()


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--graine", type=int, default=7)
    a = p.parse_args()
    rng = np.random.default_rng(a.graine)

    # 1. relief du papier aquarelle : hauteur multi-échelle, ombrée par une lumière venant d'en haut à gauche.
    hauteur = 0.6 * bruit_bande(rng, 10, 22) + 0.4 * bruit_bande(rng, 20, 44)
    gx = (np.roll(hauteur, -1, axis=1) - np.roll(hauteur, 1, axis=1)) / 2.0
    gy = (np.roll(hauteur, -1, axis=0) - np.roll(hauteur, 1, axis=0)) / 2.0
    relief = -(0.7 * gx + 0.7 * gy)  # lumière (-0,7 ; -0,7) : en haut à gauche
    relief = relief / relief.std() * 3.0

    # 2. grain fin (1 à 2 px)
    grain = bruit_bande(rng, 1.5, 4.0) * 1.7

    # 3. plages nuageuses lentes (300 à 600 px)
    nuages = bruit_bande(rng, 300, 650) * 4.0

    lum = relief + grain + nuages
    tuile = np.clip(BASE[None, None, :] + lum[:, :, None], 0, 255)
    Image.fromarray(tuile.round().astype(np.uint8), "RGB").save(ICI / "papier-blanc-tuile.png", optimize=True)

    # 4. lumière cuite (non périodique) : +2 au tiers haut, -11 en bas au centre, -3 en haut, bords un peu plus sombres.
    y = np.linspace(0, 1, H)[:, None]
    x = np.linspace(-1, 1, L)[None, :]
    vertical = 2.0 * np.exp(-((y - 0.32) / 0.25) ** 2) - 11.0 * np.clip((y - 0.45) / 0.55, 0, 1) ** 1.6 - 3.0 * np.clip((0.12 - y) / 0.12, 0, 1)
    bords = -3.0 * (np.abs(x) ** 2.2)
    lumiere = vertical + bords
    plein = np.clip(BASE[None, None, :] + (lum + lumiere)[:, :, None], 0, 255)
    Image.fromarray(plein.round().astype(np.uint8), "RGB").save(ICI / "papier-blanc.png", optimize=True)

    # 5. aperçu contrasté d'un morceau (pour l'oeil, pas pour le montage)
    morceau = plein[900:1440, 0:540].mean(axis=2)
    morceau = (morceau - morceau.min()) / max(morceau.max() - morceau.min(), 1e-6) * 255
    Image.fromarray(morceau.astype(np.uint8), "L").save(ICI / "papier-blanc-apercu.png")

    m = plein.reshape(-1, 3).mean(axis=0)
    print("moyenne #%02X%02X%02X" % tuple(int(round(v)) for v in m), "écart type", round(float(plein.mean(axis=2).std()), 2))
    print("haut", plein[20:200].reshape(-1, 3).mean(0).round(1), "centre", plein[860:1060].reshape(-1, 3).mean(0).round(1), "bas", plein[1720:1900].reshape(-1, 3).mean(0).round(1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
