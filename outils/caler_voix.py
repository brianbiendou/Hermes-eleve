"""Découpe une prise de voix off en phrases et pose chaque phrase sur la grille rythmique.

Une seule prise ElevenLabs par vidéo (économie de crédits) : on la coupe aux silences
entre les phrases, puis on place l'attaque de chaque phrase exactement sur un temps
(ou un demi-temps) de la musique. Les mots (Whisper) sont recalés sur la vidéo.

    python -X utf8 outils/caler_voix.py plan_voix.json

plan_voix.json (chemins relatifs au plan) :
{
  "voix": "voix/prise.mp3", "mots": "voix/prise.mots.json",
  "t0": 0.1323, "periode": 0.572993,            # temps n de la vidéo à t0 + n x periode
  "phrases": [ {"mots": [0, 12], "temps": 2}, {"mots": [13, 19], "temps": 8}, ... ],
                                               # indices du premier et du dernier mot ; temps fractionnaire permis
                                               # "source": [s0, s1] (option) : bornes de la phrase dans la prise,
                                               # pour sauter des passages (la phrase suivante non contiguë en a besoin)
  "duree": 30.0,
  "sortie": "voix/voix_calee.wav", "mots_sortie": "voix/mots_cales.json",
  "lufs": -14, "crete": -1.5
}
Écrit la piste calée (48 kHz, mono, normalisée), les mots en temps vidéo
([{mot, debut, fin, phrase}]) et `voix/phrases.json` (début, fin, attaque de chaque phrase).
"""
import json
import os
import subprocess
import sys

import numpy as np
import soundfile as sf

SR = 48000


def lire(chemin):
    brut = subprocess.run(["ffmpeg", "-v", "error", "-i", chemin, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                          capture_output=True, check=True).stdout
    return np.frombuffer(brut, dtype=np.float32).astype(np.float64)


def enveloppe(y, pas=0.005, fen=0.02):
    h, w = int(pas * SR), int(fen * SR)
    n = len(y) // h
    e = np.array([np.sqrt(np.mean(y[max(0, i * h - w // 2):i * h + w // 2] ** 2) + 1e-12) for i in range(n)])
    return 20 * np.log10(e + 1e-9), pas


def main():
    plan_f = os.path.abspath(sys.argv[1])
    base = os.path.dirname(plan_f)
    p = json.load(open(plan_f, encoding="utf-8"))
    ch = lambda x: x if os.path.isabs(x) else os.path.join(base, x)
    y = lire(ch(p["voix"]))
    mots = json.load(open(ch(p["mots"]), encoding="utf-8"))
    env, pas = enveloppe(y)
    seuil = env.max() - 38.0
    idx = lambda t: int(max(0, min(len(env) - 1, round(t / pas))))
    t0, per = float(p["t0"]), float(p["periode"])
    phrases = p["phrases"]

    # 1. frontières entre phrases : le point le plus calme entre la fin de l'une et le début de la suivante
    bornes = []
    for k, ph in enumerate(phrases):
        a, b = ph["mots"]
        s, e = mots[a]["debut"], mots[b]["fin"]
        bornes.append([s, e])
    coupes = []
    for k in range(len(phrases)):
        if phrases[k].get("source"):                 # bornes explicites dans la prise (phrases non contiguës)
            coupes.append([float(phrases[k]["source"][0]), float(phrases[k]["source"][1])])
            continue
        if k == 0:
            debut = max(0.0, bornes[0][0] - 0.25)
        else:
            debut = coupes[-1][1]
        if k == len(phrases) - 1:
            fin = min(len(y) / SR, bornes[k][1] + 0.45)
        else:
            w0, w1 = bornes[k][1] - 0.10, bornes[k + 1][0] + 0.10
            if w1 <= w0:
                w1 = w0 + 0.12
            i0, i1 = idx(w0), idx(w1)
            fin = (i0 + int(np.argmin(env[i0:i1 + 1]))) * pas
        coupes.append([debut, fin])

    # 2. attaque de chaque phrase (premier point au-dessus du seuil après la coupe de début)
    sortie = np.zeros(int(round(float(p["duree"]) * SR)))
    fondu = int(0.008 * SR)
    infos, mots_out = [], []
    precedent_fin = -1.0
    for k, (ph, (c0, c1)) in enumerate(zip(phrases, coupes)):
        i = idx(c0)
        while i < idx(c1) and env[i] < seuil:
            i += 1
        attaque = i * pas
        c0 = max(c0, attaque - 0.06)
        j = idx(c1)
        while j > i and env[j] < seuil:              # fin réelle de la parole : on garde 0,15 s de queue
            j -= 1
        c1 = min(c1, j * pas + 0.15)
        t_beat = t0 + float(ph["temps"]) * per
        decal = t_beat - attaque                       # temps vidéo = temps prise + decal
        seg = y[int(c0 * SR):int(c1 * SR)].copy()
        if len(seg) > 2 * fondu:
            seg[:fondu] *= np.linspace(0, 1, fondu)
            seg[-fondu:] *= np.linspace(1, 0, fondu)
        a = int(round((c0 + decal) * SR))
        if a < 0:
            seg, a = seg[-a:], 0
        b = min(len(sortie), a + len(seg))
        sortie[a:b] += seg[:b - a]
        v0, v1 = c0 + decal, c1 + decal
        if v0 < precedent_fin - 0.005:
            print("ATTENTION : la phrase %d chevauche la précédente de %.2f s" % (k, precedent_fin - v0))
        precedent_fin = v1
        a_m, b_m = ph["mots"]
        for j in range(a_m, b_m + 1):
            w = mots[j]
            mots_out.append({"mot": w["mot"], "debut": round(w["debut"] + decal, 3), "fin": round(w["fin"] + decal, 3),
                             "phrase": k})
        infos.append({"phrase": k, "temps": ph["temps"], "attaque": round(t_beat, 3), "debut": round(v0, 3),
                      "fin": round(v1, 3), "texte": " ".join(mots[j]["mot"] for j in range(a_m, b_m + 1))})
        print("%2d  temps %5.1f  %6.2f -> %6.2f  %s" % (k, float(ph["temps"]), v0, v1, infos[-1]["texte"]))

    brut = ch(p["sortie"]).replace(".wav", "_brut.wav")
    sf.write(brut, sortie, SR, subtype="PCM_24")
    lufs, crete = float(p.get("lufs", -14)), float(p.get("crete", -1.5))
    mes = subprocess.run(["ffmpeg", "-hide_banner", "-i", brut, "-af",
                          "loudnorm=I=%s:TP=%s:LRA=11:print_format=json" % (lufs, crete), "-f", "null", "-"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    js = json.loads(mes[mes.rindex("{"):mes.rindex("}") + 1])
    ln = ("loudnorm=I={I}:TP={TP}:LRA=11:measured_I={mi}:measured_TP={mtp}:measured_LRA={mlra}:"
          "measured_thresh={mt}:offset={off}:linear=true").format(
        I=lufs, TP=crete, mi=js["input_i"], mtp=js["input_tp"], mlra=js["input_lra"], mt=js["input_thresh"],
        off=js["target_offset"])
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", brut, "-af", ln + ",aresample=48000", "-ar", "48000",
                    "-c:a", "pcm_s24le", ch(p["sortie"])], check=True)
    json.dump(mots_out, open(ch(p["mots_sortie"]), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    json.dump(infos, open(os.path.join(os.path.dirname(ch(p["sortie"])), "phrases.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    print("Voix calée : %s (fin de la dernière phrase %.2f s)" % (ch(p["sortie"]), precedent_fin))


if __name__ == "__main__":
    main()
