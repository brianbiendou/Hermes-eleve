---
name: style
description: Crée ou ajuste un style de montage de ta marque (contenu/styles/<id>/style.json + STYLE.md + assets) et rend un court échantillon pour validation. Utiliser pour « /style <id> », « crée mon style », « change les sous-titres pour toujours », « mets mes couleurs ».
---

# /style <id>

`id` = l'id d'une marque de `contenu/poles.json` (par défaut `moi`) ; son style vit dans `contenu/styles/<id>/`
(le champ `style` de la marque dans poles.json). Le style par défaut livré avec Hermes est `contenu/styles/moi/`
(papier blanc, écran partagé, sous-titres en pastille) : c'est le modèle de structure.

## Créer
- Pose à l'élève les questions qui manquent (couleurs de sa marque, police, ambiance, une ou deux vidéos qu'il aime)
  en proposant 2 ou 3 options concrètes à chaque fois. Lancé en arrière-plan : prends l'option la plus sobre et dis-le.
- S'il donne une vidéo de référence : regarde-la (`yt-dlp`, `python -X utf8 outils/planches.py <video> <dossier> --ips 2`)
  et relève sa grammaire (cadrage, rythme, sous-titres, zooms, transitions, son), jamais son identité (nom, logo,
  mascotte, visuels).
- Copie `contenu/styles/moi/` comme point de départ (`style.json`, `STYLE.md`, `assets/`, `kit-montage/`) puis change
  ce qui diffère. Structure de `style.json` : format, mise_en_page, rythme, zooms, sous_titres, titre_hook, couleurs,
  polices, fond, incrustations, illustrations, transitions, hook, son, fin, regles, notes, prise.
- Polices : seulement des polices libres (Google Fonts, SIL OFL), copiées dans `assets/polices/` avec leur licence.
- Sons : seulement des sons libres pour un usage commercial, notés dans `assets/sons/credits.json`.
- Logo ou visuels de l'élève : copiés dans `assets/` (jamais un fichier de clés ni de config).

## Ajuster
- Copie l'ancien `style.json` dans `historique/style-<AAAA-MM-JJ>.json` avant de le modifier.
- Ajoute une note datée dans `notes` avec la citation de l'élève, et une ligne dans l'historique de `STYLE.md`.

## Valider
Rends un échantillon de 5 à 8 secondes (HyperFrames, lis `/hyperframes` avant ; un plan 3D seulement si le style en
utilise) dans `contenu/styles/<id>/echantillon.mp4`, regarde-le en planches (`outils/planches.py --ips 2`), puis montre-le
à l'élève avec 3 lignes sur ce qui a changé.
