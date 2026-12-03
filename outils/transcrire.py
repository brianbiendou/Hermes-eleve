"""Transcription mot à mot d'une vidéo avec Whisper (GPU si disponible).

    python -X utf8 outils/transcrire.py <video> [--sortie mots.json] [--modele medium]

Sortie : tableau JSON [{"mot": "Bonjour", "debut": 0.12, "fin": 0.48}, ...], le format lu par le
Studio de l'orchestrateur (versions/vN.mots.json). Le texte complet est aussi écrit à côté (.txt).
"""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path


def extraire_audio(video: Path, wav: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000", str(wav)],
        check=True,
    )


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("video", type=Path)
    p.add_argument("--sortie", type=Path)
    p.add_argument("--modele", default="medium")
    p.add_argument("--langue", default="fr")
    p.add_argument("--amorce", default="", help="Vocabulaire à favoriser (noms propres, marques)")
    p.add_argument("--moteur", default="rapide", choices=["rapide", "whisper"],
                   help="rapide = faster-whisper large-v3-turbo par lots (défaut), whisper = openai-whisper")
    a = p.parse_args()

    if not a.video.exists():
        print(f"Vidéo introuvable : {a.video}", file=sys.stderr)
        return 1
    sortie = a.sortie or a.video.with_suffix(".mots.json")

    import torch

    appareil = "cuda" if torch.cuda.is_available() else "cpu"
    # Vocabulaire que Whisper écrit alors correctement ; --amorce pour ajouter tes noms propres et tes marques.
    amorce = a.amorce or "Claude, Claude Code, ChatGPT, Instagram, TikTok, YouTube."
    r = None
    if a.moteur == "rapide":
        # faster-whisper (CTranslate2, float16, par lots) : environ 30 fois le temps réel sur un GPU récent,
        # contre quelques minutes pour openai-whisper. Les DLL cuBLAS/cuDNN sont prises dans torch\lib.
        try:
            import os
            os.add_dll_directory(str(Path(torch.__file__).parent / "lib"))
            from faster_whisper import BatchedInferencePipeline, WhisperModel
            nom = "large-v3-turbo" if a.modele in ("medium", "turbo") else a.modele
            fw = WhisperModel(nom, device=appareil, compute_type="float16" if appareil == "cuda" else "int8")
            with tempfile.TemporaryDirectory() as d:
                wav = Path(d) / "audio.wav"
                extraire_audio(a.video, wav)
                segs, _ = BatchedInferencePipeline(fw).transcribe(
                    str(wav), language=a.langue, word_timestamps=True, batch_size=16,  # pas d initial_prompt : en lots il fait sauter des passages
                    # VAD permissif : avec les réglages par défaut, des passages parlés sur musique sautaient
                    vad_filter=True, chunk_length=30,
                    vad_parameters={"threshold": 0.2, "min_silence_duration_ms": 2000, "speech_pad_ms": 600})
                segs = list(segs)
            r = {"text": "".join(s.text for s in segs),
                 "segments": [{"words": [{"word": w.word, "start": w.start, "end": w.end} for w in (s.words or [])]}
                              for s in segs]}
        except Exception as e:  # pas de faster-whisper ou pas de GPU compatible : on reprend Whisper classique
            print(f"faster-whisper indisponible ({e}), Whisper classique", file=sys.stderr)
    if r is None:
        import whisper
        modele = whisper.load_model(a.modele, device=appareil)
        with tempfile.TemporaryDirectory() as d:
            wav = Path(d) / "audio.wav"
            extraire_audio(a.video, wav)
            r = modele.transcribe(
                str(wav),
                language=a.langue,
                word_timestamps=True,
                verbose=False,
                fp16=appareil == "cuda",
                condition_on_previous_text=False,
                initial_prompt=amorce,
            )

    # Whisper découpe parfois un mot en morceaux (« j » + « 'ai ») : un morceau qui ne commence
    # pas par une espace prolonge le mot précédent.
    mots = []
    for seg in r.get("segments", []):
        for m in seg.get("words", []):
            brut = m["word"]
            texte = brut.strip()
            if not texte:
                continue
            suite = mots and not brut[:1].isspace() and (texte[0] in "'’-" or mots[-1]["mot"][-1:] in "'’-")
            if suite:
                mots[-1]["mot"] += texte
                mots[-1]["fin"] = round(m["end"], 3)
            else:
                mots.append({"mot": texte, "debut": round(m["start"], 3), "fin": round(m["end"], 3)})

    sortie.parent.mkdir(parents=True, exist_ok=True)
    sortie.write_text(json.dumps(mots, ensure_ascii=False, indent=1), encoding="utf-8")
    sortie.with_suffix("").with_suffix(".txt").write_text(r.get("text", "").strip() + "\n", encoding="utf-8")
    print(f"{len(mots)} mots ({appareil}) -> {sortie}")
    return 0


def _dans_la_file(fonction):
    """Plusieurs transcriptions à la fois saturent le PC : une transcription attend son tour dans la file des
    travaux lourds (outils/rendu_seul.py), sauf si elle est déjà lancée par rendu_seul."""
    import os
    if os.environ.get("RENDU_SEUL_ACTIF"):
        return fonction()
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import rendu_seul
    rendu_seul.prendre("transcrire.py " + " ".join(sys.argv[1:]))
    try:
        return fonction()
    finally:
        try:
            # La place prise (la 1re, ou une place en plus quand HERMES_TRANSCRIPTIONS_EN_PARALLELE l'ouvre).
            os.remove(rendu_seul.MA_PLACE)
        except OSError:
            pass


if __name__ == "__main__":
    sys.exit(_dans_la_file(main))
