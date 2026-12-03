"""Bande-son d'une pub : voix off + musique en dessous (ducking), -14 LUFS, puis assemblage avec l'image.

    python -X utf8 outils/mixer_pub.py <image.mp4> <voix.wav> <sortie.mp4> [--musique m.wav] [--musique-db -9]
                                        [--duree 29.66]

Sans --musique : la voix seule (normalisée -14 LUFS, crête -1,5 dBTP).
Avec --musique : la musique est baissée (--musique-db, défaut -7 dB par rapport à son niveau) puis comprimée par la
voix (sidechain : elle se creuse quand la voix parle), le tout normalisé à -14 LUFS intégrés, crête -1,5 dBTP.
Vidéo copiée telle quelle, audio AAC 192 k, +faststart.
"""
import argparse
import json
import os
import subprocess
import tempfile


def mesurer(chemin, filtre):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", chemin, "-af", filtre + ",loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    return json.loads(r[r.rindex("{"):r.rindex("}") + 1])


def main():
    a = argparse.ArgumentParser()
    a.add_argument("image")
    a.add_argument("voix")
    a.add_argument("sortie")
    a.add_argument("--musique")
    a.add_argument("--musique-db", type=float, default=-7.0)
    a.add_argument("--duree", type=float)
    p = a.parse_args()
    tmp = tempfile.mkdtemp()
    brut = os.path.join(tmp, "mix.wav")
    duree = ["-t", str(p.duree)] if p.duree else []
    if p.musique:
        fc = ("[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[v][sc];"
              "[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=%sdB[m];"
              "[m][sc]sidechaincompress=threshold=0.03:ratio=4:attack=12:release=300:makeup=1[md];"
              "[v][md]amix=inputs=2:normalize=0:duration=first[out]" % p.musique_db)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", p.voix, "-i", p.musique, "-filter_complex", fc, "-map", "[out]"]
                       + duree + ["-c:a", "pcm_s24le", brut], check=True)
    else:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", p.voix, "-af",
                        "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"] + duree +
                       ["-c:a", "pcm_s24le", brut], check=True)
    js = mesurer(brut, "anull")
    ln = ("loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={mi}:measured_TP={mtp}:measured_LRA={mlra}:measured_thresh={mt}:"
          "offset={off}:linear=true").format(mi=js["input_i"], mtp=js["input_tp"], mlra=js["input_lra"],
                                             mt=js["input_thresh"], off=js["target_offset"])
    final = os.path.join(tmp, "final.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", brut, "-af", ln + ",aresample=48000", "-ar", "48000",
                    "-c:a", "pcm_s24le", final], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", p.image, "-i", final, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", p.sortie], check=True)
    v = mesurer(p.sortie, "anull")
    print("%s : %.1f LUFS, crête %.1f dBTP" % (p.sortie, float(v["input_i"]), float(v["input_tp"])))


if __name__ == "__main__":
    main()
