"""Rendu d'un gabarit Blender en vidéo.

Exemples :
  python -X utf8 outils/blender/rendu.py titre_chrome --params p.json --sortie contenu/demos/blender
  python -X utf8 outils/blender/rendu.py telephone_hero --params p.json --sortie out --apercu
  python -X utf8 outils/blender/rendu.py titre_chrome --params p.json --sortie out --alpha
  python -X utf8 outils/blender/rendu.py titre_chrome --params p.json --sortie out --images 20,60,120

Blender tourne en arrière-plan (-b -P), rend une séquence PNG, puis ffmpeg
assemble un MP4 H.264 (yuv420p, CRF 16, 30 i/s). Avec --alpha : PNG RGBA puis
MOV ProRes 4444 avec alpha (monteurs), WebM VP9 avec alpha (HyperFrames, Chrome) et
un MP4 de contrôle sur fond noir. En alpha, les gabarits retirent le décor (étoiles,
halos, sol, fonds) ; "decor_en_alpha": true dans le JSON le garde.
"""

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import time

ICI = os.path.dirname(os.path.abspath(__file__))
GABARITS = os.path.join(ICI, "gabarits")


def blender_du_env():
    """BLENDER_EXE de l'environnement, sinon du fichier .env à la racine de Hermes."""
    if os.environ.get("BLENDER_EXE"):
        return os.environ["BLENDER_EXE"]
    try:
        with open(os.environ.get("HERMES_ENV") or os.path.join(ICI, "..", "..", ".env"), encoding="utf-8") as f:
            for ligne in f:
                cle, egal, valeur = ligne.strip().partition("=")
                if egal and cle.strip() == "BLENDER_EXE":
                    return valeur.strip().strip("'\"")
    except OSError:
        pass
    return None


def trouver_blender():
    env = blender_du_env()
    if env and os.path.isfile(env):
        return env
    base = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Blender")
    cands = sorted(glob.glob(os.path.join(base, "blender-*", "blender.exe")),
                   key=lambda p: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", p)])
    if cands:
        return cands[-1]
    for p in (r"C:\Program Files\Blender Foundation", ):
        cands = glob.glob(os.path.join(p, "Blender*", "blender.exe"))
        if cands:
            return sorted(cands)[-1]
    sys.exit("blender.exe introuvable : installe Blender, ou mets son chemin dans .env (BLENDER_EXE=…)")


def chemin_gabarit(nom):
    if os.path.isfile(nom):
        return os.path.abspath(nom)
    p = os.path.join(GABARITS, nom if nom.endswith(".py") else nom + ".py")
    if not os.path.isfile(p):
        dispo = sorted(os.path.splitext(f)[0] for f in os.listdir(GABARITS)
                       if f.endswith(".py") and f != "commun.py")
        sys.exit("gabarit inconnu : %s (disponibles : %s)" % (nom, ", ".join(dispo)))
    return p


def duree_txt(s):
    m, s = divmod(int(round(s)), 60)
    return "%d min %02d s" % (m, s) if m else "%d s" % s


def main():
    ap = argparse.ArgumentParser(description="Rendu d'un gabarit Blender en vidéo")
    ap.add_argument("gabarit")
    ap.add_argument("--params", default="", help="fichier JSON de paramètres")
    ap.add_argument("--sortie", required=True, help="dossier de sortie")
    ap.add_argument("--nom", default="", help="nom du fichier vidéo (sans extension)")
    ap.add_argument("--format", default="9:16", choices=["9:16", "16:9", "1:1"])
    ap.add_argument("--apercu", action="store_true", help="demi-résolution, peu d'échantillons")
    ap.add_argument("--alpha", action="store_true", help="fond transparent : MOV ProRes 4444")
    ap.add_argument("--images", default="", help="images fixes seulement, ex. 15,45,90")
    ap.add_argument("--echantillons", type=int, default=0, help="échantillons EEVEE (défaut 48)")
    ap.add_argument("--blend", action="store_true", help="enregistre aussi la scène .blend")
    ap.add_argument("--garder-images", action="store_true", help="garde la séquence PNG")
    a = ap.parse_args()

    blender = trouver_blender()
    gabarit = chemin_gabarit(a.gabarit)
    nom_g = os.path.splitext(os.path.basename(gabarit))[0]
    nom = a.nom or (nom_g + ("_apercu" if a.apercu else "") + ("_alpha" if a.alpha else ""))
    sortie = os.path.abspath(a.sortie)
    os.makedirs(sortie, exist_ok=True)
    dossier_img = os.path.join(sortie, "_images_" + nom)
    if os.path.isdir(dossier_img):
        shutil.rmtree(dossier_img)
    os.makedirs(dossier_img)
    params = os.path.abspath(a.params) if a.params else ""

    cmd = [blender, "-b", "--factory-startup", "--python-exit-code", "1", "-P", gabarit, "--",
           "--sortie", dossier_img, "--format", a.format]
    if params:
        cmd += ["--params", params]
    if a.apercu:
        cmd.append("--apercu")
    if a.alpha:
        cmd.append("--alpha")
    if a.images:
        cmd += ["--images", a.images]
    if a.echantillons:
        cmd += ["--echantillons", str(a.echantillons)]
    if a.blend:
        cmd += ["--blend", os.path.join(sortie, nom + ".blend")]

    print("Blender : %s" % blender)
    print("Gabarit : %s  format %s%s%s" % (nom_g, a.format, "  APERÇU" if a.apercu else "",
                                            "  ALPHA" if a.alpha else ""))
    t0 = time.time()
    journal = []
    t_premiere = None
    n_images = 0
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace")
    for ligne in proc.stdout:
        journal.append(ligne)
        if ligne.startswith("Saved:") or "Saved: '" in ligne:
            n_images += 1
            if t_premiere is None:
                t_premiere = time.time()
            if n_images == 1 or n_images % 30 == 0:
                print("  image %d  (%s)" % (n_images, duree_txt(time.time() - t0)), flush=True)
        elif "Error" in ligne or "Traceback" in ligne or "rror:" in ligne:
            sys.stdout.write("\n" + ligne)
    proc.wait()
    t_blender = time.time() - t0
    print()
    with open(os.path.join(sortie, nom + "_blender.log"), "w", encoding="utf-8") as fh:
        fh.writelines(journal)
    if proc.returncode != 0 or n_images == 0:
        print("".join(journal[-40:]))
        sys.exit("Échec du rendu Blender (code %s), journal : %s" % (
            proc.returncode, os.path.join(sortie, nom + "_blender.log")))

    resultat = {"gabarit": nom_g, "format": a.format, "apercu": a.apercu, "alpha": a.alpha,
                "images": n_images, "temps_blender_s": round(t_blender, 1),
                "params": json.load(open(params, encoding="utf-8")) if params else {}}
    if t_premiere and n_images > 1:
        resultat["s_par_image"] = round((time.time() - t_premiere) / max(1, n_images - 1), 2)

    # fichiers annexes écrits par le gabarit (commun.ecrire_annexe) : <nom>_<fichier>
    for f in sorted(glob.glob(os.path.join(dossier_img, "annexe_*"))):
        dest = os.path.join(sortie, nom + "_" + os.path.basename(f)[len("annexe_"):])
        shutil.copy(f, dest)
        resultat.setdefault("annexes", []).append(dest)
        print("Annexe : " + dest)

    if a.images:
        for f in sorted(glob.glob(os.path.join(dossier_img, "*.png"))):
            shutil.copy(f, os.path.join(sortie, nom + "_" + os.path.basename(f)))
        shutil.rmtree(dossier_img, ignore_errors=True)
        print("Images fixes : %s (%s)" % (sortie, duree_txt(t_blender)))
        return

    motif = os.path.join(dossier_img, "f_%04d.png")
    # un gabarit peut ne rendre qu'une partie des images (ex. salle_cadran, rendu_plage) : on part de la première
    nums = sorted(int(m.group(1)) for m in (re.search(r"f_(\d+)\.png$", f)
                                             for f in glob.glob(os.path.join(dossier_img, "f_*.png"))) if m)
    premiere = str(nums[0]) if nums else "1"
    t1 = time.time()
    sorties = []
    if a.alpha:
        mov = os.path.join(sortie, nom + ".mov")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "30", "-start_number", premiere,
                        "-i", motif, "-c:v", "prores_ks", "-profile:v", "4444",
                        "-pix_fmt", "yuva444p10le", "-alpha_bits", "16", "-vendor", "apl0", mov],
                       check=True)
        sorties.append(mov)
        webm = os.path.join(sortie, nom + ".webm")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "30", "-start_number", premiere,
                        "-i", motif, "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "18",
                        "-b:v", "0", "-auto-alt-ref", "0", "-row-mt", "1", "-deadline", "good",
                        "-cpu-used", "2", webm], check=True)
        sorties.append(webm)
        mp4 = os.path.join(sortie, nom + "_sur_noir.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "30", "-start_number", premiere,
                        "-i", motif, "-filter_complex",
                        "color=black:s=16x16:r=30[c];[c][0:v]scale2ref[c2][v];"
                        "[c2][v]overlay=format=auto:shortest=1,format=yuv420p",
                        "-c:v", "libx264", "-crf", "16", "-preset", "slow",
                        "-movflags", "+faststart", mp4], check=True)
        sorties.append(mp4)
    else:
        mp4 = os.path.join(sortie, nom + ".mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "30", "-start_number", premiere,
                        "-i", motif, "-c:v", "libx264", "-crf", "16", "-preset", "slow",
                        "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", mp4],
                       check=True)
        sorties.append(mp4)
    resultat["temps_ffmpeg_s"] = round(time.time() - t1, 1)
    resultat["temps_total_s"] = round(time.time() - t0, 1)
    resultat["fichiers"] = sorties
    with open(os.path.join(sortie, nom + ".json"), "w", encoding="utf-8") as fh:
        json.dump(resultat, fh, ensure_ascii=False, indent=2)
    if not a.garder_images:
        shutil.rmtree(dossier_img, ignore_errors=True)
    print("Rendu : %d images en %s (Blender %s, ffmpeg %s)%s" % (
        n_images, duree_txt(resultat["temps_total_s"]), duree_txt(t_blender),
        duree_txt(resultat["temps_ffmpeg_s"]),
        ", %.2f s/image" % resultat["s_par_image"] if "s_par_image" in resultat else ""))
    for s in sorties:
        print("  -> " + s)


if __name__ == "__main__":
    main()
