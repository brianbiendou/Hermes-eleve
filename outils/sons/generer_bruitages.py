"""Génère une banque de bruitages légers (clics, whoosh, pops) pour le style de montage d'une marque.

Sons synthétisés de zéro (aucun échantillon extérieur) : ils t'appartiennent, usage commercial libre. Sortie : WAV 48 kHz mono 24 bits, sonie momentanée maximale ramenée à -20 LUFS
(crête plafonnée à -1 dBFS), fondus
d'entrée et de sortie pour éviter tout clic, aucun souffle (bruit filtré seulement
là où il est voulu, coupé net par l'enveloppe).

    python -X utf8 outils/sons/generer_bruitages.py contenu/styles/<marque>/assets/sons/bruitages
"""
import sys
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.signal import butter, sosfilt

SR = 48000
rng = np.random.default_rng(6112026)


def t_(d):
    return np.arange(int(SR * d)) / SR


def env_exp(n, attaque=0.002, decroissance=0.08):
    t = np.arange(n) / SR
    a = np.clip(t / max(attaque, 1e-4), 0, 1)
    return a * np.exp(-np.maximum(t - attaque, 0) / decroissance)


def chirp(f0, f1, d, courbe="exp"):
    t = t_(d)
    if courbe == "exp":
        f = f0 * (f1 / f0) ** (t / d)
    else:
        f = f0 + (f1 - f0) * t / d
    return np.sin(2 * np.pi * np.cumsum(f) / SR), f


def bp(x, lo, hi, ordre=2):
    sos = butter(ordre, [lo, hi], btype="band", fs=SR, output="sos")
    return sosfilt(sos, x)


def hp(x, fc):
    return sosfilt(butter(2, fc, btype="high", fs=SR, output="sos"), x)


def lp(x, fc):
    return sosfilt(butter(2, fc, btype="low", fs=SR, output="sos"), x)


def finir(x, crete_db=-1.0, fondu_ms=3, queue=0.02):
    x = np.concatenate([x, np.zeros(int(SR * queue))])
    x = x - np.mean(x)
    x = hp(x, 40)
    n = int(SR * fondu_ms / 1000)
    x[:n] *= np.linspace(0, 1, n)
    m = int(SR * 0.012)
    x[-m:] *= np.linspace(1, 0, m)
    pic = np.max(np.abs(x)) or 1
    return x / pic * 10 ** (crete_db / 20)


def carre(phase, f_max_hz, limite=7000):
    """Onde carrée sans repliement : harmoniques impaires sous la limite."""
    out = np.zeros_like(phase)
    k = 1
    while k * f_max_hz < limite:
        out += np.sin(k * phase) / k
        k += 2
    return out * 4 / np.pi


# --- les sons -------------------------------------------------------------

def pop():  # pop de bouche, rond et court
    s, _ = chirp(1100, 260, 0.07)
    return s * env_exp(len(s), 0.001, 0.025)


def pop_aigu():
    s, _ = chirp(1800, 600, 0.05)
    return s * env_exp(len(s), 0.001, 0.016)


def pop_grave():  # plop
    s, _ = chirp(520, 140, 0.11)
    return s * env_exp(len(s), 0.001, 0.04)


def bulle():  # bulle qui monte
    s, _ = chirp(380, 1500, 0.09)
    return s * env_exp(len(s), 0.004, 0.05)


def bulles_trio():
    out = np.zeros(int(SR * 0.32))
    for i, (a, b) in enumerate([(420, 1300), (520, 1600), (640, 1900)]):
        s, _ = chirp(a, b, 0.07)
        s = s * env_exp(len(s), 0.003, 0.035) * (0.8 + 0.1 * i)
        k = int(SR * 0.085 * i)
        out[k:k + len(s)] += s
    return out


def clic():  # clic de souris propre
    n = int(SR * 0.02)
    b = bp(rng.standard_normal(n), 2500, 7000) * env_exp(n, 0.0003, 0.003)
    s = np.sin(2 * np.pi * 1900 * t_(0.02)) * env_exp(n, 0.0003, 0.004) * 0.5
    return b + s


def clic_double():
    a = clic()
    out = np.zeros(int(SR * 0.12))
    out[:len(a)] += a
    out[int(SR * 0.075):int(SR * 0.075) + len(a)] += a * 0.8
    return out


def tic():  # tic léger (frappe, petit élément)
    n = int(SR * 0.012)
    s = np.sin(2 * np.pi * 3200 * t_(0.012)) * env_exp(n, 0.0002, 0.0025)
    return s + bp(rng.standard_normal(n), 4000, 9000) * env_exp(n, 0.0002, 0.0015) * 0.4


def whoosh_doux(d=0.42, montant=True):
    n = int(SR * d)
    bruit = rng.standard_normal(n)
    t = np.arange(n) / SR
    # balayage de filtre par blocs
    out = np.zeros(n)
    bloc = 512
    for i in range(0, n, bloc):
        r = i / n if montant else 1 - i / n
        fc = 300 + 2600 * r
        seg = bp(bruit[max(0, i - 2048):i + bloc], fc * 0.6, fc * 1.4)
        out[i:i + bloc] = seg[-len(out[i:i + bloc]):]
    forme = np.sin(np.pi * t / d) ** 2
    return out * forme


def whoosh_court():
    return whoosh_doux(0.24, True)


def swipe():  # glissé rapide de transition
    return whoosh_doux(0.18, False)


def ding():  # cloche claire
    t = t_(1.3)
    s = np.zeros_like(t)
    for ratio, amp, dec in [(1, 1, 0.5), (2.76, 0.45, 0.22), (5.4, 0.25, 0.1), (8.9, 0.1, 0.05)]:
        s += amp * np.sin(2 * np.pi * 1320 * ratio * t) * np.exp(-t / dec)
    s *= np.clip(t / 0.002, 0, 1)
    return s


def ding_doux():
    t = t_(0.9)
    s = np.sin(2 * np.pi * 988 * t) * np.exp(-t / 0.3) + 0.3 * np.sin(2 * np.pi * 1976 * t) * np.exp(-t / 0.15)
    return s * np.clip(t / 0.003, 0, 1)


def notif():  # deux notes montantes, type notification
    out = np.zeros(int(SR * 0.6))
    for i, f in enumerate([1047, 1568]):
        t = t_(0.45)
        s = (np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t)) * np.exp(-t / 0.12) * np.clip(t / 0.002, 0, 1)
        k = int(SR * 0.11 * i)
        out[k:k + len(s)] += s
    return out


def succes():  # petit arpège joyeux (bonne nouvelle, résultat)
    out = np.zeros(int(SR * 0.85))
    for i, f in enumerate([784, 988, 1175, 1568]):
        t = t_(0.4)
        s = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.1) * np.clip(t / 0.002, 0, 1)
        k = int(SR * 0.07 * i)
        out[k:k + len(s)] += s * (0.8 + 0.07 * i)
    return out


def piece():  # son de jeu, pièce
    out = np.zeros(int(SR * 0.45))
    a = int(SR * 0.07)
    t1 = t_(0.07)
    out[:a] += carre(2 * np.pi * 988 * t1, 988) * 0.5
    t2 = t_(0.38)
    out[a:a + len(t2)] += carre(2 * np.pi * 1319 * t2, 1319) * 0.5 * np.exp(-t2 / 0.12)
    return lp(out, 6000)


def niveau_sup():  # son de jeu, montée (power-up)
    d = 0.5
    t = t_(d)
    f = 300 * (4 ** (t / d))
    pas = np.floor(t / 0.04)
    f = 300 * (4 ** (pas * 0.04 / d))
    s = carre(2 * np.pi * np.cumsum(f) / SR, 1200) * 0.4 * np.exp(-t / 0.35)
    return lp(s, 5000)


def erreur():  # buzzer gentil (faux, raté)
    out = np.zeros(int(SR * 0.5))
    for i, f in enumerate([330, 247]):
        t = t_(0.2)
        s = carre(2 * np.pi * f * t, f, 3000) * 0.5 * np.clip(t / 0.003, 0, 1) * np.exp(-t / 0.25)
        k = int(SR * 0.19 * i)
        out[k:k + len(s)] += s
    return out


def boing():  # ressort cartoon
    d = 0.55
    t = t_(d)
    f = 180 + 140 * np.exp(-t / 0.25) * np.sin(2 * np.pi * 14 * t) + 60 * (t / d)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR)
    return s * env_exp(len(s), 0.003, 0.2)


def sifflet_monte():  # slide whistle vers le haut
    d = 0.45
    t = t_(d)
    f = 600 * (3 ** (t / d)) * (1 + 0.01 * np.sin(2 * np.pi * 6 * t))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR)
    return s * np.sin(np.pi * t / d) ** 0.6


def sifflet_descend():
    d = 0.5
    t = t_(d)
    f = 1800 * (1 / 3) ** (t / d) * (1 + 0.012 * np.sin(2 * np.pi * 6 * t))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR)
    return s * np.sin(np.pi * t / d) ** 0.6


def scratch():  # arrêt sur image, « record scratch » synthétique
    d = 0.32
    n = int(SR * d)
    t = np.arange(n) / SR
    bruit = rng.standard_normal(n)
    vitesse = np.abs(np.sin(2 * np.pi * 3.2 * t)) + 0.2
    out = np.zeros(n)
    bloc = 256
    for i in range(0, n, bloc):
        fc = 400 + 2200 * vitesse[i]
        seg = bp(bruit[max(0, i - 1024):i + bloc], fc * 0.7, fc * 1.3)
        out[i:i + bloc] = seg[-len(out[i:i + bloc]):]
    ton = np.sin(2 * np.pi * np.cumsum(300 + 500 * vitesse) / SR) * 0.35
    return (out + ton) * env_exp(n, 0.002, 0.16)


def paillettes():  # scintillement (révélation douce, joli résultat)
    out = np.zeros(int(SR * 0.9))
    notes = [2093, 2637, 3136, 2349, 2794, 3520]
    for i, f in enumerate(notes):
        t = t_(0.3)
        s = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.07) * np.clip(t / 0.001, 0, 1)
        k = int(SR * (0.045 * i + rng.uniform(0, 0.01)))
        out[k:k + len(s)] += s * (0.9 - 0.08 * i)
    return out


def tadam():  # petite chute comique (deux notes « ta-dam »)
    out = np.zeros(int(SR * 0.9))
    for k0, f, d in [(0, 523, 0.12), (0.14, 784, 0.6)]:
        t = t_(d)
        s = sum(a * np.sin(2 * np.pi * f * h * t) for h, a in [(1, 1), (2, 0.4), (3, 0.2)])
        s = s * np.exp(-t / (d * 0.5)) * np.clip(t / 0.004, 0, 1)
        k = int(SR * k0)
        out[k:k + len(s)] += s
    return out


def touche():  # frappe de clavier unique
    n = int(SR * 0.04)
    b = bp(rng.standard_normal(n), 1500, 6000) * env_exp(n, 0.0003, 0.006)
    s = np.sin(2 * np.pi * 420 * t_(0.04)) * env_exp(n, 0.0005, 0.01) * 0.6
    return b + s


def frappe_rafale():  # quelques touches (texte qui s'écrit)
    out = np.zeros(int(SR * 0.6))
    k = 0
    for i in range(6):
        a = touche() * rng.uniform(0.6, 1.0)
        out[k:k + len(a)] += a
        k += int(SR * rng.uniform(0.06, 0.11))
    return out


def gloups():  # gorgée cartoon (gêne, malaise)
    s, _ = chirp(900, 220, 0.16)
    return s * env_exp(len(s), 0.003, 0.06) * (1 + 0.3 * np.sin(2 * np.pi * 40 * t_(0.16)))


def bip_censure():  # bip de censure (gros mot, nom qu'on tait, pour rire)
    t = t_(0.5)
    return np.sin(2 * np.pi * 1000 * t) * np.clip(t / 0.004, 0, 1) * np.clip((0.5 - t) / 0.01, 0, 1)


SONS = {
    # nom: (fonction, crête dB) ; les crêtes sont réglées pour que les sons
    # sortent à une sonie proche entre eux (vérifiée par loudnorm ensuite)
    "pop": (pop, -1), "pop-aigu": (pop_aigu, -1), "pop-grave": (pop_grave, -1),
    "bulle": (bulle, -1), "bulles-trio": (bulles_trio, -1),
    "clic": (clic, -1), "clic-double": (clic_double, -1), "tic": (tic, -3),
    "touche": (touche, -2), "frappe-rafale": (frappe_rafale, -2),
    "whoosh-doux": (whoosh_doux, -1), "whoosh-court": (whoosh_court, -1), "swipe": (swipe, -1),
    "ding": (ding, -1), "ding-doux": (ding_doux, -1), "notif": (notif, -1),
    "succes": (succes, -1), "paillettes": (paillettes, -2), "tadam": (tadam, -1),
    "piece": (piece, -3), "niveau-sup": (niveau_sup, -3), "erreur": (erreur, -3),
    "boing": (boing, -1), "sifflet-monte": (sifflet_monte, -2), "sifflet-descend": (sifflet_descend, -2),
    "scratch": (scratch, -1), "gloups": (gloups, -1), "bip-censure": (bip_censure, -1),
}

CIBLE_LUFS_M = -20.0  # sonie momentanée maximale de chaque bruitage (fenêtre 400 ms)


def sonie_momentanee_max(x):
    m = pyln.Meter(SR, block_size=0.4)
    x = np.concatenate([np.zeros(int(SR * 0.2)), x, np.zeros(int(SR * 0.4))])
    pas, fen = int(SR * 0.05), int(SR * 0.4)
    vals = [m.integrated_loudness(x[i:i + fen]) for i in range(0, len(x) - fen, pas)]
    return max(v for v in vals if np.isfinite(v))


def normaliser(x, cible=CIBLE_LUFS_M, crete_max_db=-1.0):
    x = x * 10 ** ((cible - sonie_momentanee_max(x)) / 20)
    pic = np.max(np.abs(x))
    plafond = 10 ** (crete_max_db / 20)
    if pic > plafond:  # sons très courts : la crête prime, ils restent un peu sous la cible
        x = x * plafond / pic
    return x


if __name__ == "__main__":
    dossier = Path(sys.argv[1] if len(sys.argv) > 1 else "bruitages")
    dossier.mkdir(parents=True, exist_ok=True)
    for nom, (f, crete) in SONS.items():
        x = normaliser(finir(f(), crete))
        sf.write(dossier / f"{nom}.wav", x.astype(np.float32), SR, subtype="PCM_24")
        print(f"{nom:16s} {len(x) / SR:.2f} s  {sonie_momentanee_max(x):6.1f} LUFS-M  crete {20 * np.log10(np.max(np.abs(x))):5.1f} dBFS")


def demo(dossier):
    """Écoute rapide : tous les sons à la suite, 0,5 s d'écart (demo.wav à côté du dossier)."""
    morceaux = []
    for nom in SONS:
        x, _ = sf.read(dossier / f"{nom}.wav")
        morceaux += [x, np.zeros(int(SR * 0.5))]
    sf.write(dossier.parent / "demo-bruitages.wav", np.concatenate(morceaux).astype(np.float32), SR, subtype="PCM_24")


if __name__ == "__main__":
    demo(dossier)
