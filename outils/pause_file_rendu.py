"""Met la file des rendus lourds en pause pendant qu'une autre session fait un travail lourd hors de la file.

    python -X utf8 outils/pause_file_rendu.py [--seuil-go 4] [--max-min 180]

Quand une autre session de Claude lance un travail lourd sans passer par la file, les nôtres se mettent dans la queue.
Le script prend un ticket en tête de la file de rendu_seul.py, prend le verrou dès que le travail en cours se termine, puis le garde
tant qu'un processus Python d'une autre session occupe plus de `--seuil-go` Go de mémoire (ce n'est pas l'un des nôtres, puisque
nos travaux lourds attendent derrière ce verrou). Il rend la main quand il n'y en a plus depuis 2 contrôles, ou après `--max-min`.
"""
import argparse
import json
import os
import sys
import time

import psutil

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERROU = os.path.join(RACINE, "donnees", "travaux", "rendu-lourd.lock")
FILE = os.path.join(RACINE, "donnees", "travaux", "rendu-file")


def dans_la_file(p):
    """Vrai si le processus descend de rendu_seul.py : c'est un de nos travaux, déjà dans la file."""
    try:
        for a in p.parents():
            if "rendu_seul.py" in " ".join(a.cmdline() or []):
                return True
    except (psutil.Error, OSError):
        pass
    return False


def gros_pythons(seuil):
    moi = os.getpid()
    out = []
    for p in psutil.process_iter():
        try:
            if p.pid == moi or "python" not in p.name().lower():
                continue
            mo = p.memory_info().rss / 2**30
            if mo >= seuil and not dans_la_file(p):
                try:
                    cmd = " ".join(p.cmdline() or [])[-80:]
                except (psutil.Error, OSError):
                    cmd = "?"
                out.append((p.pid, round(mo, 1), cmd))
        except (psutil.Error, OSError):
            pass
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seuil-go", type=float, default=4)
    ap.add_argument("--max-min", type=float, default=180)
    ap.add_argument("--veille", action="store_true", help="surveille sans fin et ne met en pause que quand un gros travail étranger apparaît")
    a = ap.parse_args()
    if a.veille:
        while True:
            if gros_pythons(a.seuil_go):
                print(time.strftime("%H:%M"), "travail lourd d'une autre session :", gros_pythons(a.seuil_go), flush=True)
                pause(a)
            time.sleep(60)
    pause(a)


def pause(a):
    os.makedirs(FILE, exist_ok=True)
    ticket = os.path.join(FILE, f"{0:017.6f}-{os.getpid()}.ticket")  # tête de file
    open(ticket, "w").close()
    try:
        while True:
            try:
                fd = os.open(VERROU, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                os.write(fd, json.dumps({"pid": os.getpid(), "depuis": time.strftime("%H:%M:%S"),
                                         "commande": "pause : une autre session fait un travail lourd"}).encode())
                os.close(fd)
                break
            except FileExistsError:
                try:
                    info = json.load(open(VERROU, encoding="utf-8"))
                    if not psutil.pid_exists(info.get("pid", 0)):
                        os.remove(VERROU)
                        continue
                except Exception:
                    pass
                time.sleep(3)
        print(time.strftime("%H:%M"), "file en pause", flush=True)
        debut, libres = time.time(), 0
        while time.time() - debut < a.max_min * 60:
            g = gros_pythons(a.seuil_go)
            libres = 0 if g else libres + 1
            if libres >= 2:
                break
            time.sleep(30)
        print(time.strftime("%H:%M"), "fin de la pause", flush=True)
    finally:
        for f in (VERROU, ticket):
            try:
                os.remove(f)
            except OSError:
                pass


if __name__ == "__main__":
    main()
