"""Passe « vraie photo de téléphone » sur une image générée : casse le lissé d'IA sans abîmer l'image.

python -X utf8 realisme.py <entree.png> <sortie.jpg> [--force 1.0]

- léger adoucissement (le micro-détail trop parfait des IA disparaît), puis netteté de téléphone ;
- bruit de capteur en luminance, plus fort dans les ombres, et un peu de bruit de couleur ;
- vignettage doux, très légère aberration chromatique sur les bords ;
- export JPEG (comme un vrai fichier de téléphone).
"""
import sys

import numpy as np
from PIL import Image, ImageFilter

entree, sortie = sys.argv[1], sys.argv[2]
force = float(sys.argv[sys.argv.index("--force") + 1]) if "--force" in sys.argv else 1.0
rng = np.random.default_rng(7)

im = Image.open(entree).convert("RGB")
w, h = im.size
# 1. adoucir le micro-détail trop parfait puis rendre une netteté de téléphone
im = im.resize((int(w * 0.82), int(h * 0.82)), Image.LANCZOS).resize((w, h), Image.BICUBIC)
im = im.filter(ImageFilter.UnsharpMask(radius=1.2, percent=int(55 * force), threshold=2))
a = np.asarray(im).astype(np.float32) / 255.0

# 2. aberration chromatique très légère, croissante vers les bords
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
cx, cy = w / 2, h / 2
r = np.sqrt(((xx - cx) / cx) ** 2 + ((yy - cy) / cy) ** 2)
decal = (1.2 * force) * np.clip(r - 0.35, 0, None)
def deplacer(canal, d):
    xs = np.clip(xx + d * (xx - cx) / max(cx, 1), 0, w - 1).astype(np.int32)
    ys = np.clip(yy + d * (yy - cy) / max(cy, 1), 0, h - 1).astype(np.int32)
    return canal[ys, xs]
a[..., 0] = deplacer(a[..., 0], decal)
a[..., 2] = deplacer(a[..., 2], -decal)

# 3. bruit de capteur : luminance (plus fort dans les ombres) + un peu de couleur, grain légèrement agrégé
lum = a @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
sigma = (0.012 + 0.022 * (1 - lum)) * force
grain = rng.normal(0, 1, (h // 2 + 1, w // 2 + 1)).astype(np.float32)
grain = np.asarray(Image.fromarray(grain).resize((w, h), Image.BILINEAR))
grain = 0.6 * grain + 0.4 * rng.normal(0, 1, (h, w)).astype(np.float32)
a += (grain * sigma)[..., None]
a += rng.normal(0, 0.006 * force, a.shape).astype(np.float32)

# 4. vignettage doux
a *= (1 - 0.07 * force * np.clip(r - 0.5, 0, None) ** 1.5)[..., None]

out = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
out.save(sortie, quality=88, subsampling=2, optimize=True)
print(sortie, out.size)
