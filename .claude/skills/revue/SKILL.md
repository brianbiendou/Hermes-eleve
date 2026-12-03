---
name: revue
description: Applique les retours laissés dans le Studio de Hermes (contenu/projets/<slug>/revues/vN.json, avec dessins et passages ciblés) et livre la version suivante v(N+1). Met à jour le style de la marque quand un retour vaut pour les prochaines vidéos. Utiliser pour « /revue <slug> <vN> », « applique les retours ».
---

# /revue <slug> <vN>

## 1. Comprendre chaque retour
- Lis `revues/vN.json`. Ne traite que les retours `statut: "ouvert"`.
- Pour chacun : `t` (et `fin`) = moment visé dans vN ; `mots` = passage cité ; `dessin` = image PNG (image de la vidéo
  annotée par l'élève, chemin relatif à `contenu/`) : ouvre-la avec Read, c'est souvent là qu'est le vrai sens ;
  `filtre` = demande de style (« Plus de 3D Blender », « Plus de zooms et de rythme », « Détourer le sujet »,
  « Sous-titres plus gros », « Plus de motion design », « Couper les silences », « Ajouter des bruitages »).
- Regarde l'image concernée si besoin : `ffmpeg -ss <t> -i versions/vN.mp4 -frames:v 1 montage/revue-<id>.png`.
- Si un retour est ambigu, applique l'interprétation la plus probable et dis-le dans `reponse`.
- Retour `origine: "rush"` (bouton « Demander à l'IA » du panneau « Voir le rush ») : il porte la sélection exacte
  (éléments de `montage/timeline.json` avec piste, id, début, fin, et index de mots). Agis sur CES éléments précis. Si
  `montage/retouches.json` existe (retraits déjà rendus sans IA), reporte-les dans la nouvelle version.

## 2. Appliquer
- Modifie la composition dans `montage/` (et re-rends les plans 3D concernés). Ne touche jamais à `versions/vN.mp4` :
  c'est l'archive de ce que l'élève a vu.
- Si la voix du montage n'est pas encore passée par `outils/audio/ameliorer_voix.py` (pas de `montage/voix-propre.wav`),
  fais-le avant le mixage de la nouvelle version (voir `/montage` étape 1).
- Garde le style choisi pour ce montage (`projet.json` → `styleMontage` : `reference` = la vidéo d'origine, `defaut` =
  le style de la marque ; voir `/montage` 0 bis) : une correction ne fait jamais revenir l'autre style.
- « Détourer le sujet » : détourage de la caméra (par exemple `npx hyperframes remove-background` ou un matting vidéo)
  pour passer la personne devant les éléments.
- Un seul rendu lourd à la fois : `python -X utf8 outils/rendu_seul.py -- <commande>`. Jamais plus de 4 sous-agents de
  rendu en parallèle.
- Rends dans `montage/rendus/v(N+1).mp4`, déplace le fichier terminé vers `versions/v(N+1).mp4`, puis
  `python -X utf8 outils/transcrire.py versions/v(N+1).mp4 --sortie versions/v(N+1).mots.json`.
- **Une seule version gardée** : dès que `versions/v(N+1).mp4` est livrée et contrôlée, supprime la version précédente
  (`versions/vN.*` : mp4, mots.json, txt). Jamais avant que la nouvelle soit contrôlée. Les fichiers du dossier
  `publication/` ne se touchent pas tant qu'une publication attend.
- Contrôle comme dans `/montage` (planches à 2 i/s, loudness).

## 3. Mémoriser ce qui vaut pour la suite
- Un retour formulé pour toujours (« à chaque fois », « pour les prochaines », « jamais », une règle de style) ou un
  filtre redemandé : copie l'ancien `style.json` dans `contenu/styles/<id>/historique/style-<date>.json`, modifie
  `style.json`, ajoute une note datée dans `notes` (avec la citation de l'élève) et une ligne dans l'historique de
  `STYLE.md`.

## 4. Fermer la boucle
- Dans `revues/vN.json`, chaque retour traité passe `statut: "resolu"` avec `reponse` : une phrase sur ce qui a changé
  (et la mention « style mis à jour » si c'est le cas). JSON valide, UTF-8.
- `projet.json` reste en `revue`.
- Réponds : « v(N+1) prête dans le Studio », la liste des retours traités en une ligne chacun, et ce qui a été ajouté au
  style.

## Lancé en arrière-plan (fenêtre Refaire, « Ce que tu veux changer »)
Le retour écrit sous la vidéo part dans `revues/vN.json` avec le temps du lecteur (`t`), puis Hermes lance
`/revue <slug> <vN>` par `claude -p` et suit l'avancement avec `node outils/suivi.mjs` (la consigne exacte est ajoutée à
la demande). Personne ne peut te répondre : ne pose aucune question, applique l'interprétation la plus probable et
dis-la dans `reponse`. Un seul rendu à la fois : la revue attend dans la file si un montage ou une autre revue tourne.
Étapes, dans l'ordre :
- `retours` : lire les retours ouverts de `revues/vN.json`, regarder les passages visés (images, dessins) ;
- `corrections` : modifier la composition et les plans concernés ;
- `rendu` : rendre `montage/rendus/v(N+1).mp4`, le déplacer dans `versions/`, transcrire `v(N+1).mots.json` ;
- `controle` : planches à 2 i/s et loudness, puis chaque retour traité passe `resolu` avec `reponse`.
À la fin : `node outils/suivi.mjs "<état>" fini '{"slug":"<slug>","version":"v(N+1)"}'` (par exemple `"version":"v3"`
après une revue de la v2).
Si tu ne peux pas aller au bout : `node outils/suivi.mjs "<état>" erreur "<pourquoi, et ce que l'élève doit faire>"`.
