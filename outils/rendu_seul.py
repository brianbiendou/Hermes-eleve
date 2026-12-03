"""Lance une commande lourde (rendu HyperFrames, encodage ffmpeg 4K, transcription) seule sur le PC.

    python -X utf8 outils/rendu_seul.py -- <commande> [arguments…]

Un PC surchauffe et plante quand plusieurs rendus tournent ensemble. Un verrou (donnees/travaux/rendu-lourd.lock)
fait attendre toute autre commande lancée par ce script jusqu'à ce que la précédente ait fini ; la commande tourne en
priorité basse. Un verrou dont le processus est mort est repris. Premier arrivé, premier servi.
Pour HyperFrames, ajoute toi-même `--workers 3` ; pour ffmpeg, `-threads 4 -filter_threads 2`.

Si ton PC tient la charge, tu peux ouvrir plus de places dans .env (3 au plus chacune, 1 par défaut) :
    HERMES_RENDUS_EN_PARALLELE=2          rendus à la fois
    HERMES_TRANSCRIPTIONS_EN_PARALLELE=3  transcriptions à la fois (commande qui contient « transcri »)
Un rendu et une transcription ne tournent jamais ensemble.
"""
import json
import os
import subprocess
import sys
import time

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERROU = os.path.join(RACINE, "donnees", "travaux", "rendu-lourd.lock")
VERROU2 = os.path.join(RACINE, "donnees", "travaux", "rendu-lourd-2.lock")
VERROU3 = os.path.join(RACINE, "donnees", "travaux", "rendu-lourd-3.lock")
VERROU_R2 = os.path.join(RACINE, "donnees", "travaux", "rendu-lourd-r2.lock")
VERROU_R3 = os.path.join(RACINE, "donnees", "travaux", "rendu-lourd-r3.lock")


def reglage(nom):
    """Une valeur de l'environnement, sinon du fichier .env à la racine (HERMES_ENV pour un autre fichier)."""
    if os.environ.get(nom):
        return os.environ[nom]
    try:
        with open(os.environ.get("HERMES_ENV") or os.path.join(RACINE, ".env"), encoding="utf-8") as f:
            for ligne in f:
                cle, egal, valeur = ligne.strip().partition("=")
                if egal and cle.strip() == nom:
                    return valeur.strip().strip("'\"")
    except OSError:
        pass
    return None


def places(nom, maxi=3):
    try:
        return max(1, min(maxi, int(reglage(nom) or 1)))
    except ValueError:
        return 1


# Places en plus de la 1re : pour un 2e et un 3e rendu, et pour une 2e et une 3e transcription.
PLACES_RENDU = [VERROU_R2, VERROU_R3][: places("HERMES_RENDUS_EN_PARALLELE") - 1]
PLACES_TRANSCRIPTION = [VERROU2, VERROU3][: places("HERMES_TRANSCRIPTIONS_EN_PARALLELE") - 1]


def est_transcription(commande):
    return "transcri" in (commande or "").lower()


def commande_de(pid):
    """Ligne de commande d'un processus (vide si on ne peut pas la lire)."""
    try:
        import psutil
        return " ".join(psutil.Process(pid).cmdline() or [])
    except Exception:
        return ""


def lire_verrou(chemin):
    try:
        return json.load(open(chemin, encoding="utf-8"))
    except FileNotFoundError:
        return None
    except Exception:
        return {}


def poser(chemin, commande):
    try:
        fd = os.open(chemin, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        info = lire_verrou(chemin)
        if info is not None and info.get("pid") and not vivant(info["pid"]):
            try:
                os.remove(chemin)
            except OSError:
                pass
        return False
    os.write(fd, json.dumps({"pid": os.getpid(), "depuis": time.strftime("%H:%M:%S"), "commande": commande[:200]}).encode())
    os.close(fd)
    return True


def avant_moi_aucune_transcription(ticket):
    for nom in sorted(os.listdir(FILE)):
        if nom == os.path.basename(ticket):
            return True
        try:
            pid = int(nom.rsplit("-", 1)[1].split(".")[0])
        except Exception:
            continue
        if vivant(pid) and est_transcription(commande_de(pid)):
            return False
    return True


def attendre_libre(places):
    for place in places:
        while os.path.exists(place):
            info = lire_verrou(place)
            if info and info.get("pid") and not vivant(info["pid"]):
                try:
                    os.remove(place)
                except OSError:
                    pass
                break
            time.sleep(3)


def avant_moi_que_des_transcriptions(ticket):
    for nom in sorted(os.listdir(FILE)):
        if nom == os.path.basename(ticket):
            return True
        try:
            pid = int(nom.rsplit("-", 1)[1].split(".")[0])
        except Exception:
            continue
        if vivant(pid) and not est_transcription(commande_de(pid)):
            return False
    return True


def vivant(pid):
    """Vrai si le processus existe. psutil d'abord : tasklist peut échouer en silence quand la mémoire est pleine, et un faux
    « mort » faisait sauter les verrous des autres (25/11/2026, 20 h : 4 transcriptions en même temps, mémoire vive à 0)."""
    try:
        import psutil
        return psutil.pid_exists(int(pid))
    except Exception:
        pass
    try:
        sortie = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if sortie.returncode != 0 or not sortie.stdout.strip():
            return True  # dans le doute, vivant
        return str(pid) in sortie.stdout
    except Exception:
        return True


FILE = os.path.join(RACINE, "donnees", "travaux", "rendu-file")


def mon_tour(ticket):
    """Premier arrivé, premier servi : on ne prend le verrou que si notre ticket est le plus ancien encore vivant."""
    for nom in sorted(os.listdir(FILE)):
        if nom == os.path.basename(ticket):
            return True
        try:
            pid = int(nom.rsplit("-", 1)[1].split(".")[0])
        except Exception:
            continue
        if vivant(pid):
            return False
        try:
            os.remove(os.path.join(FILE, nom))
        except OSError:
            pass
    return True


MA_PLACE = VERROU


def prendre(commande):
    os.makedirs(os.path.dirname(VERROU), exist_ok=True)
    os.makedirs(FILE, exist_ok=True)
    ticket = os.path.join(FILE, f"{time.time():017.6f}-{os.getpid()}.ticket")
    open(ticket, "w").close()
    try:
        _prendre(commande, ticket)
    finally:
        try:
            os.remove(ticket)
        except OSError:
            pass


def _prendre(commande, ticket):
    global MA_PLACE
    annonce = False
    transcription = est_transcription(commande)
    while True:
        if transcription and os.path.exists(VERROU):
            info = lire_verrou(VERROU) or {}
            if est_transcription(info.get("commande")) and avant_moi_que_des_transcriptions(ticket):
                for place in PLACES_TRANSCRIPTION:
                    if poser(place, commande):
                        MA_PLACE = place
                        return
        if not transcription and os.path.exists(VERROU):
            info = lire_verrou(VERROU) or {}
            if info.get("commande") and not est_transcription(info.get("commande")) and "pause" not in info.get("commande", "") and avant_moi_aucune_transcription(ticket):
                for place in PLACES_RENDU:
                    if poser(place, commande):
                        MA_PLACE = place
                        return
        if not mon_tour(ticket):
            if not annonce:
                print("rendu_seul : d'autres rendus attendent avant moi, j'attends mon tour…", flush=True)
                annonce = True
            time.sleep(3)
            continue
        try:
            fd = os.open(VERROU, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, json.dumps({"pid": os.getpid(), "depuis": time.strftime("%H:%M:%S"), "commande": commande[:200]}).encode())
            os.close(fd)
            MA_PLACE = VERROU
            if not transcription:  # un rendu n'attend que les transcriptions (un 2e rendu peut tourner à côté)
                attendre_libre(PLACES_TRANSCRIPTION)
            else:  # une transcription n'attend que les rendus de la 2e place
                attendre_libre(PLACES_RENDU)
            return
        except FileExistsError:
            try:
                info = json.load(open(VERROU, encoding="utf-8"))
                if not vivant(info.get("pid", 0)):
                    os.remove(VERROU)
                    continue
            except Exception:
                pass
            if not annonce:
                print("rendu_seul : un autre rendu lourd tourne, j'attends mon tour…", flush=True)
                annonce = True
            time.sleep(3)


def main():
    args = sys.argv[1:]
    if args and args[0] == "--":
        args = args[1:]
    if not args:
        sys.exit(__doc__)
    prendre(" ".join(args))
    try:
        drapeaux = 0x00004000 if os.name == "nt" else 0  # BELOW_NORMAL_PRIORITY_CLASS
        env = dict(os.environ, RENDU_SEUL_ACTIF="1")  # une commande lancée ici ne reprend pas le verrou
        code = subprocess.call(args, creationflags=drapeaux, shell=(os.name == "nt"), env=env)
    finally:
        try:
            os.remove(MA_PLACE)
        except FileNotFoundError:
            pass
    sys.exit(code)


if __name__ == "__main__":
    main()
