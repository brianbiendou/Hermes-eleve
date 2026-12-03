"""Amélioration de la voix, façon Adobe Podcast « Enhance Speech », en local et gratuit.

    python -X utf8 outils/audio/ameliorer_voix.py <entree (wav/mp4/mov/webm)> <sortie.wav> [options]

Chaîne :
  1. extraction ffmpeg en 48 kHz mono (n'importe quel conteneur)
  2. DeepFilterNet 3 (GPU si dispo) : bruit de fond et une bonne part de l'écho de la pièce retirés
     (--force 0..1 : 1 = suppression sans limite ; en dessous, plafond d'atténuation 12 + 36 x force dB)
  3. (option --demucs) séparation de voix htdemucs avant DeepFilterNet, utile si musique ou TV derrière
  4. traitement ffmpeg léger : passe-haut 80 Hz, porte douce (déréverb des queues), creux 300 Hz,
     présence 4 kHz, air 10 kHz, dé-esseur, compresseur doux, normalisation (-16 LUFS par défaut, -1 dBTP)
Sortie : WAV 48 kHz mono 24 bits, voix seule.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
import time
import types
from pathlib import Path


def _shim_torchaudio() -> None:
    # DeepFilterNet 0.5.6 importe torchaudio.backend.common, retiré des torchaudio récents.
    try:
        import torchaudio.backend.common  # noqa: F401
    except Exception:
        m = types.ModuleType("torchaudio.backend")
        c = types.ModuleType("torchaudio.backend.common")

        class AudioMetaData:  # noqa: D401
            pass

        c.AudioMetaData = AudioMetaData
        m.common = c
        sys.modules["torchaudio.backend"] = m
        sys.modules["torchaudio.backend.common"] = c


def extraire(entree: Path, wav: Path) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(entree), "-vn", "-ac", "1", "-ar", "48000",
                    "-c:a", "pcm_f32le", str(wav)], check=True)


def separer_demucs(wav: Path, dossier: Path) -> Path:
    subprocess.run([sys.executable, "-m", "demucs", "-n", "htdemucs", "--two-stems", "vocals",
                    "-o", str(dossier), str(wav)], check=True)
    voix = dossier / "htdemucs" / wav.stem / "vocals.wav"
    sortie = dossier / "voix_demucs.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(voix), "-ac", "1", "-ar", "48000",
                    "-c:a", "pcm_f32le", str(sortie)], check=True)
    return sortie


def debruiter(wav: Path, sortie: Path, force: float) -> None:
    _shim_torchaudio()
    import logging
    import warnings

    warnings.filterwarnings("ignore")
    logging.getLogger().setLevel(logging.ERROR)
    import numpy as np
    import soundfile as sf
    import torch
    from df.enhance import enhance, init_df

    model, state, _ = init_df(log_level="ERROR")
    # force 1 = suppression sans limite ; en dessous, plafond d'atténuation (le bruit reste, mais très bas)
    atten = None if force >= 1.0 else 12.0 + 36.0 * force
    x, sr = sf.read(str(wav), dtype="float32", always_2d=False)
    assert sr == state.sr(), sr
    # Par morceaux de 60 s (chevauchement 1 s, fondu) pour garder la mémoire GPU basse sur les longues prises.
    bloc, recouvre = 60 * sr, sr
    y = np.zeros_like(x)
    poids = np.zeros_like(x)
    debut = 0
    while debut < len(x):
        fin = min(len(x), debut + bloc)
        morceau = torch.from_numpy(x[debut:fin].copy())[None]
        with torch.no_grad():
            propre = enhance(model, state, morceau, atten_lim_db=atten)[0].cpu().numpy()
        n = fin - debut
        w = np.ones(n, dtype="float32")
        if debut > 0:
            r = min(recouvre, n)
            w[:r] = np.linspace(0, 1, r)
        if fin < len(x):
            r = min(recouvre, n)
            w[-r:] = np.minimum(w[-r:], np.linspace(1, 0, r))
        y[debut:fin] += propre[:n] * w
        poids[debut:fin] += w
        if fin == len(x):
            break
        debut = fin - recouvre
    y = y / np.maximum(poids, 1e-6)
    sf.write(str(sortie), y, sr, subtype="FLOAT")


def finir(wav: Path, sortie: Path, lufs: float, porte: bool) -> None:
    filtres = [
        "highpass=f=80:poles=2",
        # porte douce : coupe les queues de réverbération et le souffle entre les phrases, sans hacher les mots
        "agate=threshold=0.012:ratio=2.5:range=0.25:attack=5:release=180" if porte else None,
        "equalizer=f=320:t=q:w=1.0:g=-2.5",   # léger creux 250-400 Hz (son de boîte)
        "equalizer=f=4200:t=q:w=1.2:g=3",     # présence
        "equalizer=f=10000:t=h:w=0.7:g=1.5",  # un peu d'air
        "deesser=i=0.35:m=0.5:f=0.5:s=o",
        "acompressor=threshold=-20dB:ratio=3:attack=8:release=120:makeup=2:knee=4",
        f"loudnorm=I={lufs}:TP=-1.0:LRA=9",
    ]
    chaine = ",".join(f for f in filtres if f)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af", chaine, "-ar", "48000", "-ac", "1",
                    "-c:a", "pcm_s24le", str(sortie)], check=True)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("entree")
    p.add_argument("sortie")
    p.add_argument("--force", type=float, default=0.85,
                   help="0..1, 0.85 par défaut (atténuation plafonnée à ~43 dB) ; 1 = sans limite")
    p.add_argument("--demucs", action="store_true", help="séparer la voix par htdemucs d'abord (musique derrière)")
    p.add_argument("--lufs", type=float, default=-16.0, help="sonie finale, -16 par défaut (le mixage fera -14)")
    p.add_argument("--sans-porte", action="store_true", help="pas de porte douce entre les phrases")
    p.add_argument("--brut", action="store_true", help="DeepFilterNet seul, sans EQ ni compression")
    a = p.parse_args()

    t0 = time.time()
    entree, sortie = Path(a.entree), Path(a.sortie)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="voix_") as tmp:
        tmp = Path(tmp)
        brut = tmp / "brut.wav"
        extraire(entree, brut)
        src = separer_demucs(brut, tmp) if a.demucs else brut
        propre = tmp / "propre.wav"
        debruiter(src, propre, max(0.0, min(1.0, a.force)))
        if a.brut:
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(propre), "-c:a", "pcm_s24le", str(sortie)],
                           check=True)
        else:
            finir(propre, sortie, a.lufs, not a.sans_porte)
    print(f"voix prête : {sortie} ({time.time() - t0:.1f} s)")


if __name__ == "__main__":
    os.environ.setdefault("PYTHONWARNINGS", "ignore")
    main()
