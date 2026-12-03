"""Assemble une musique libre sur la grille rythmique d'un son tendance.

On ne peut pas incruster un son tendance sous droits : on cale donc le montage
sur sa grille (temps mesurés), puis on fabrique une piste libre au même tempo
dont les sections tombent aux mêmes instants. La piste libre doit déjà être
étirée au bon tempo (ffmpeg rubberband).

    python -X utf8 outils/caler_musique.py plan.json

plan.json :
{
  "source": "libre_130.wav",                  # piste libre déjà au tempo (chemins relatifs au plan)
  "source_t0": 0.513, "source_periode": 0.461519,   # temps j de la source à t0 + j x periode
  "video_t0": 0.0386, "video_periode": 0.461494,    # temps n de la vidéo
  "segments": [ {"n": 0, "j": 8}, {"n": 40, "j": 32}, {"n": 72, "j": 64} ],
                                              # à partir du temps n de la vidéo, on joue la source depuis son temps j
  "duree": 33.57, "fondu_fin": 0.25, "fondu_debut": 0.0,
  "filtre_debut": {"jusqu_a": 3.731, "de_hz": 500},  # option : passe-bas qui s'ouvre jusqu'au drop
  "sortie": "musique_calee.wav", "lufs": -14, "crete": -1.0
}
Écrit la piste calée puis la normalise (loudnorm deux passes, 48 kHz).
"""
import json
import os
import subprocess
import sys

import numpy as np
import soundfile as sf


def main():
    plan_f = os.path.abspath(sys.argv[1])
    base = os.path.dirname(plan_f)
    p = json.load(open(plan_f, encoding="utf-8"))
    chemin = lambda x: x if os.path.isabs(x) else os.path.join(base, x)
    y, sr = sf.read(chemin(p["source"]), always_2d=True)
    s0, sp = float(p["source_t0"]), float(p["source_periode"])
    v0, vp = float(p["video_t0"]), float(p["video_periode"])
    duree = float(p["duree"])
    n_out = int(round(duree * sr))
    out = np.zeros((n_out, y.shape[1]))
    segs = sorted(p["segments"], key=lambda s: s["n"])
    xf = int(0.012 * sr)          # fondu enchaîné de 12 ms aux raccords
    avance = int(0.010 * sr)      # on coupe 10 ms avant le temps pour garder l'attaque
    for k, sg in enumerate(segs):
        tv = v0 + sg["n"] * vp if sg["n"] > 0 else 0.0
        decal = (s0 + sg["j"] * sp) - (v0 + sg["n"] * vp)      # temps source = temps vidéo + decal
        a = 0 if k == 0 else int(round(tv * sr)) - avance
        b = n_out if k == len(segs) - 1 else int(round((v0 + segs[k + 1]["n"] * vp) * sr)) - avance + xf
        b = min(b, n_out)
        src_a = a + int(round(decal * sr))
        bloc = np.zeros((b - a, y.shape[1]))
        lo, hi = max(0, src_a), min(len(y), src_a + (b - a))
        if hi > lo:
            bloc[lo - src_a:hi - src_a] = y[lo:hi]
        if k > 0:      # fondu d'entrée (puissance constante)
            r = np.linspace(0, 1, xf)[:, None]
            bloc[:xf] *= np.sin(r * np.pi / 2)
        if k < len(segs) - 1:
            r = np.linspace(0, 1, xf)[:, None]
            bloc[-xf:] *= np.cos(r * np.pi / 2)
        out[a:b] += bloc
    fd = float(p.get("fondu_fin", 0.0))
    if fd > 0:
        m = int(fd * sr)
        out[-m:] *= np.linspace(1, 0, m)[:, None] ** 1.5
    fdeb = float(p.get("fondu_debut", 0.0))
    if fdeb > 0:
        m = int(fdeb * sr)
        out[:m] *= np.linspace(0, 1, m)[:, None]
    fb = p.get("filtre_debut")
    if fb:
        # passe-bas qui s'ouvre (coupure exponentielle) jusqu'au drop, par blocs de 10 ms
        from scipy.signal import butter, sosfilt
        t1, hz = float(fb["jusqu_a"]), float(fb.get("de_hz", 500))
        bloc = int(0.01 * sr)
        fin = min(len(out), int(t1 * sr))
        zi = np.zeros((2, 2, out.shape[1]))
        for a in range(0, fin, bloc):
            t = a / sr
            fc = min(0.45 * sr, hz * (20000.0 / hz) ** (t / t1))
            sos = butter(4, fc, btype="low", fs=sr, output="sos")
            seg, zi = sosfilt(sos, out[a:a + bloc], axis=0, zi=zi)
            out[a:a + bloc] = seg
    brut = chemin(p["sortie"]).replace(".wav", "_brut.wav")
    sf.write(brut, out, sr, subtype="PCM_24")

    filtres = []
    lufs, crete = float(p.get("lufs", -14)), float(p.get("crete", -1.0))
    pre = ",".join(filtres) if filtres else "anull"
    mesure = subprocess.run(["ffmpeg", "-hide_banner", "-i", brut, "-af",
                             pre + ",loudnorm=I=%s:TP=%s:LRA=11:print_format=json" % (lufs, crete),
                             "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    txt = mesure.stderr
    js = json.loads(txt[txt.rindex("{"):txt.rindex("}") + 1])
    ln = ("loudnorm=I={I}:TP={TP}:LRA=11:measured_I={mi}:measured_TP={mtp}:measured_LRA={mlra}:"
          "measured_thresh={mt}:offset={off}:linear=true").format(
        I=lufs, TP=crete, mi=js["input_i"], mtp=js["input_tp"], mlra=js["input_lra"], mt=js["input_thresh"],
        off=js["target_offset"])
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", brut, "-af", pre + "," + ln + ",aresample=48000",
                    "-ar", "48000", "-c:a", "pcm_s24le", chemin(p["sortie"])], check=True)
    verif = subprocess.run(["ffmpeg", "-hide_banner", "-i", chemin(p["sortie"]), "-af",
                            "loudnorm=print_format=json", "-f", "null", "-"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    vj = json.loads(verif[verif.rindex("{"):verif.rindex("}") + 1])
    print("Piste calée : %s  (%.2f LUFS, crête %.2f dBTP)" % (chemin(p["sortie"]), float(vj["input_i"]),
                                                              float(vj["input_tp"])))


if __name__ == "__main__":
    main()
