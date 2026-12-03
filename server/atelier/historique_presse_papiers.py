"""Exporte en PNG les images de l'historique du presse-papiers Windows (Win+V), des plus récentes
aux plus anciennes, pour que l'orchestrateur propose de choisir laquelle coller dans Claude.

    python -X utf8 historique_presse_papiers.py <dossier> [--max 12]

Écrit du JSON sur la sortie : {"etat": "ok"|"desactive"|"erreur", "images": [chemins], "message"?}
"""
import argparse
import asyncio
import io
import json
import sys
from pathlib import Path


async def exporter(dossier: Path, maximum: int) -> dict:
    from PIL import Image
    from winrt.windows.applicationmodel.datatransfer import Clipboard, StandardDataFormats
    from winrt.windows.storage.streams import DataReader

    if not Clipboard.is_history_enabled():
        return {"etat": "desactive", "images": []}
    resultat = await Clipboard.get_history_items_async()
    dossier.mkdir(parents=True, exist_ok=True)
    for ancien in dossier.glob("historique-*.png"):
        ancien.unlink(missing_ok=True)
    images = []
    for element in resultat.items:
        if len(images) >= maximum:
            break
        contenu = element.content
        if not contenu.contains(StandardDataFormats.bitmap):
            continue
        reference = await contenu.get_bitmap_async()
        flux = await reference.open_read_async()
        taille = flux.size
        lecteur = DataReader(flux.get_input_stream_at(0))
        await lecteur.load_async(taille)
        octets = bytearray(taille)
        lecteur.read_bytes(octets)
        chemin = dossier / f"historique-{len(images):02d}.png"
        Image.open(io.BytesIO(bytes(octets))).save(chemin, "PNG")
        images.append(str(chemin))
    return {"etat": "ok", "images": images}


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("dossier", type=Path)
    p.add_argument("--max", type=int, default=12)
    a = p.parse_args()
    try:
        print(json.dumps(asyncio.run(exporter(a.dossier, a.max)), ensure_ascii=False))
    except Exception as e:  # le serveur affiche le message tel quel
        print(json.dumps({"etat": "erreur", "images": [], "message": str(e)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
