# Kit de montage commun du style par défaut

Un seul dossier commun pour le style par défaut (`contenu/styles/moi/`), que toutes les vidéos reprennent. Chaque
projet ne construit dans son `montage/` que ce qui lui est propre ; ce dossier `montage/` est supprimé dès que la vidéo
est validée et programmée (voir `/publication`).

## Les fichiers
| Fichier | Rôle | À régler pour chaque vidéo |
| --- | --- | --- |
| `nettoyer.py` | premier nettoyage depuis `montage/source.mp4` et `montage/voix-propre.wav` : enveloppe -40 dB, blancs retirés, plages `EXCLU` **soustraites** (une plage peut tomber au milieu d'un segment de parole), parole x1,07, caméra coupée par indices d'images et étalonnée ; écrit `coupes-v1.json`, `voix-v1.wav` et la caméra (`camera-v1.mp4`, ou `forme-v1.webm` détourée si fond vert) ; `--essai` affiche les coupes sans rien rendre | `DEBUT`, `FIN`, `EXCLU`, `FOND_VERT` |
| `prep_camera.py` | étalonne (et détoure) une prise seule, avec une image avant et après pour comparer | rien, sauf l'étalonnage si ta lumière est différente |
| `gen.py` | **exemple complet** de générateur de composition HyperFrames : intro choc (éclats, flash, typo énorme mot par mot, traits de vitesse, secousses), scènes, forme qui se déplace, sous-titres du style, `sons.json` | les scènes et leurs visuels (propres au script) ; garder les fonctions d'intro, de transitions, de sous-titres et de déplacement de la forme |
| `style.css` | styles de la composition (papier blanc, cartes, sous-titres, forme) | rien, sauf un élément nouveau |
| `mixer.py` | voix à -14 LUFS, musique libre de `../assets/sons/musiques/` (celle de `sons.json`) à -20 dB avec ducking, bruitages légers | rien : la liste des bruitages est dans `sons.json` |
| `index-exemple.html` | la composition produite par `gen.py`, pour voir le niveau attendu | rien |

## Comment s'en servir
1. Dans `contenu/projets/<slug>/montage/` : `nettoyage/nettoyer.py` (copie), puis `v1/` avec `gen.py`, `style.css`,
   `mixer.py` (copies). Ne pas les réécrire : régler les constantes en tête de fichier.
2. `python -X utf8 outils/rendu_seul.py -- python -X utf8 montage/nettoyage/nettoyer.py`, puis transcrire la voix
   recoupée : `python -X utf8 outils/transcrire.py montage/v1/voix-v1.wav --sortie montage/v1/mots-v1.json`.
3. Écrire les scènes du script dans `gen.py`, le lancer, rendre la composition (`npx hyperframes render`) vers
   `rendus/v1-image.mp4`, lancer `mixer.py` (et `mixer.py --sans-musique`), assembler image et son.
4. Suivre le skill `/montage` et ses contrôles : zéro blanc à -35 dB, aucun mot redit, planches regardées, -14 LUFS.
5. Quand une amélioration vaut pour toutes les vidéos (et que tu l'as validée), la reporter ICI, pas seulement dans le
   projet.

## Ce qu'il faut savoir
- **Resserrer sans casser la composition** : quand une prise dépasse 75 s, on coupe des lignes entières du texte plutôt
  qu'accélérer. Dans `gen.py`, un élément jamais animé reste visible : rends invisibles les éléments d'une partie coupée.
- **Synchro caméra** : la caméra se coupe par `trim=start_frame/end_frame` (indices d'images), jamais par des temps
  arrondis, qui perdent une image sur certaines coupes (lèvres en décalage croissant).
- **Finir sur le dernier mot** : `DUREE = max(fin de la voix + 0,03 s, durée de la caméra)` ; pas de sortie de la forme
  pendant le dernier mot.
- **Figé interdit** : sur la planche à 2 i/s, une zone haute immobile plus de 0,8 s se corrige (faire entrer l'élément
  suivant sur le mot d'avant).
- **« Voir le rush » du Studio** (contrat `outils/montage/CONTRAT-RUSH.md`) : chaque clip de la composition porte
  `data-piste` (`video|motion|texte|bruits|musique`), `data-id` stable et `data-label` en français (sans tiret cadratin
  ni demi-cadratin). `gen.py` le fait pour les scènes (`NOMS_SCENES`), les sous-titres et la caméra avec
  `pistes(piste, id, label)` ; les éléments animés importants d'une scène prennent `lab("Logo qui tourne")`. Dans
  `sons.json`, `etiquettes` (même ordre que `bruitages`) et `musique` nomment les sons. Garde à côté de la composition
  `mixer.py`, `sons.json`, `voix-v1.wav`, `coupes-v1.json` et `rendus/v1-image.mp4`, et les temps GSAP écrits en clair :
  tu peux alors retirer toi-même un morceau dans le Studio et `outils/montage/rerendre.py` refait la vidéo sans IA.

## Contrôle de la lumière du visage
L'étalonnage du style convient aux prises bien éclairées ; sur une prise sombre il peut trop noircir le visage. Avant le
rendu, mesure la luminance moyenne du visage (image réduite à 540 px, zone du visage) avant et après étalonnage : **elle
doit rester entre 60 et 85**. En dessous de 55, prends un étalonnage plus clair
(`eq=contrast=1.05:saturation=1.08:gamma=1.32`) ou ajuste le gamma, sans brûler un vêtement blanc (moins de 210).
