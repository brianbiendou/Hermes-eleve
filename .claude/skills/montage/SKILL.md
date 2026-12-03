---
name: montage
description: Monte une vidéo à partir de tes prises (rushes) - voix améliorée, coupes, transcription mot à mot, motion design HyperFrames dans le style de ta marque, sous-titres, sons, plans 3D Blender si le style en demande - et livre versions/vN.mp4 pour le Studio. Utiliser pour « /montage <slug> », « monte la vidéo », « lance le montage ».
---

# /montage <slug> [style=reference|defaut]

**Objectif principal : convertir** (`contenu/CONVERSION.md`). Le résultat qui ferme la boucle est le plan le plus lisible
de la vidéo, et l'appel à l'action est écrit à l'écran pendant qu'il est dit, jusqu'à la dernière image.

Objectif : une vidéo soignée et dynamique, dans le bon style : `projet.style` s'il existe, sinon le style de la marque
du projet (`contenu/poles.json` → la marque `pole` → son champ `style`, par défaut `contenu/styles/moi/`) : lis
`style.json` (le contrat) et `STYLE.md` (le plan par plan). Le dynamisme vient de l'image (interfaces qui se construisent,
mises en situation, coupes), pas des bruitages.
Tout le travail intermédiaire va dans `contenu/projets/<slug>/montage/`. Seule la vidéo finale va dans `versions/`.

## La recette du style par défaut
Pour le style par défaut, chaque montage repart du kit commun `contenu/styles/<id>/kit-montage/` (`nettoyer.py`,
`gen.py`, `style.css`, `mixer.py`, `prep_camera.py`, mode d'emploi dans `LISEZMOI.md` : on copie et on règle les
constantes, on ne réécrit pas ; une amélioration valable pour toutes les vidéos se reporte dans le kit) et de ses
contrôles : dernière tentative bien dite gardée, aucun mot redit deux fois d'affilée, zéro blanc mesuré sur l'enveloppe
(silencedetect -35 dB, rien de 0,15 s), parole x1,05 à x1,10, intro choc dès l'image 0, motion design dense avec de
vraies images, musique libre très basse avec ducking, bruitages légers. Quand l'élève valide un montage, note ici ce qui
a changé et marché.

## 0. Préparer
- Lis `projet.json`, `script.md` (Texte à dire et Visuels), le style de la marque (y compris ses `notes` : ce sont les
  retours passés de l'élève, ils priment).
- `projet.json` : `statut` = `montage`.
- Lis le skill `/hyperframes` (et ceux qu'il désigne) avant d'écrire la composition. Lis `/blender-3d` avant de rendre
  un plan 3D.

## 0 bis. Remake : le style choisi
Avant le montage, l'élève choisit le style dans la fenêtre Refaire (ou le Recorder) : `projet.json` → `styleMontage`, et
la commande porte `style=reference` ou `style=defaut` (si les deux diffèrent, la commande prime : c'est le dernier choix).
- `style=defaut` (ou `styleMontage: "defaut"`) : **ignore `reference.md` et la vidéo de référence**. Monte dans le style
  de la marque, comme une vidéo qui n'est pas un remake. Seuls le texte et l'ordre du script viennent du remake.
- `style=reference` (ou `styleMontage: "reference"`) : le style de la vidéo d'origine. Sans `reference.md` lisible,
  monte dans le style de la marque et dis-le dans ta réponse.
- Rien de choisi : la référence si `remake.style` existe, sinon le style de la marque.
Note le style suivi (`reference` ou `defaut`) en première ligne de `montage/journal.md`.

Si le style suivi est la référence, refais **le même style de montage** que la vidéo d'origine : même cadrage, mêmes
zooms aux mêmes moments, même rythme de coupes, mêmes sous-titres (place, taille, animation, mot surligné), mêmes textes
à l'écran, mêmes transitions, même carte de fin.
- Lis `reference.md` et regarde les planches de `montage/reference/planches/` (et la vidéo `montage/reference/video.*`
  pour caler un zoom à l'image près).
- **Copie seconde par seconde** : chaque ligne de « Seconde par seconde » se refait, sans en sauter une, posée sur les
  mêmes mots de la prise de l'élève (calés sur `mots.json`, pas sur l'horloge de l'original).
- La référence prime sur le style de la marque pour la grammaire de montage. Le style de la marque reste pour ses
  polices quand la référence utilise une police banale, sa carte de fin et ses règles de son. Les `notes` du style
  gagnent toujours en cas de conflit.
- Jamais les éléments du créateur : ni ses images, ni son interface, ni sa marque.
- Dans ta réponse finale, liste en 3 lignes ce que tu as repris de la référence et ce que tu n'as pas pu refaire.

## 1. Les prises
- Liste `rushes/`. Plusieurs prises : garde la dernière prise complète, ou assemble les meilleures phrases en t'appuyant
  sur la transcription.
- Normalise : `ffmpeg -i <prise> -vf "fps=30" -c:v libx264 -crf 16 -preset medium -c:a aac -ar 48000 -b:a 256k montage/source.mp4`
  (les prises du navigateur ont un débit d'images variable : toujours normaliser).
- **Voix améliorée d'abord, toujours** : `python -X utf8 outils/audio/ameliorer_voix.py montage/source.mp4 montage/voix-propre.wav`
  (bruit de fond et écho retirés ; `--demucs` seulement s'il y a de la musique ou une télé derrière). Toute la suite
  (transcription, coupes, mixage) part de `voix-propre.wav`, jamais du son brut. Même durée que la source.
- Transcris : `python -X utf8 outils/transcrire.py montage/voix-propre.wav --sortie montage/mots-source.json`.

## 2. Les coupes
- **Premier nettoyage avant tout montage** : relis la transcription mot à mot et produis le rush nettoyé (kit :
  `nettoyer.py`, plages `EXCLU`). Règles : une phrase dite deux fois ou plus → on garde la **dernière** tentative
  complète, on coupe les autres ; un faux départ ou une phrase brisée → coupé ; tout blanc de plus de 0,25 s → coupé
  (marge 0,05 s de chaque côté) ; les mots de travers ou la fin brouillée → coupés, jamais corrigés dans les
  sous-titres. Vérifie sur le texte qu'aucune répétition ne reste.
- Une phrase commencée face caméra puis dite en regardant l'écran (ou l'inverse) reste si elle est juste. On coupe les
  silences où la personne regarde ailleurs sans parler.
- Vérifie sur la transcription de la découpe finale qu'aucun mot, groupe de mots ou phrase n'est redit
  (`montage/controle/repetitions.txt`). Regarde la caméra montée en planche à 2 i/s en entier avant de composer.
- **Whisper avale les phrases redites d'affilée** : sur la voix coupée, retranscris par fenêtres de 2,2 s chevauchées
  (pas de 1,1 s) ; un même début de phrase qui revient à plus de 2 s d'écart est une redite, on garde la dernière.
- **Un seul rendu lourd sur tout le PC** : `python -X utf8 outils/rendu_seul.py -- <commande>` (verrou, priorité basse),
  HyperFrames `--workers 3`, ffmpeg `-threads 4 -filter_threads 2`.
- Écris les coupes (`coupes-vN.json`), la voix recoupée (`voix-vN.wav`), puis recale les mots sur la nouvelle timeline
  (`mots-vN.json`). Vérifie à l'oreille le raccord de chaque coupe (pas de mot mangé).

## 3. Le plan visuel
- Ligne éditoriale : la vidéo montre le résultat et donne envie ; aucun pas à pas ni commande à recopier à l'écran.
- `montage/plan.md` : pour chaque phrase, la zone haute (illustration, capture réelle, maquette d'interface, plan 3D),
  les zooms, le son. Suis `## Visuels` du script quand il existe.
- La première image bouge déjà ; le hook est lisible dès la première seconde (`hook` de `style.json`).
- Respecte `illustrations.regle` du style (8 à 15 visuels pour 50 s). Un plan 3D Blender seulement si le style ou la
  référence en demande un.

### Les vraies images (étape `visuels`)
Pas d'images génériques : si le texte dit « tu scrolles sur TikTok », derrière on voit un vrai fil qui défile ; s'il faut
des gens, ce sont de vraies photos de vraies personnes. Tu vas chercher ces images toi-même, sans rien demander (le
montage tourne en arrière-plan). Pour chaque ligne de `## Visuels`, note dans `montage/plan.md` la source retenue, la
première qui marche dans cet ordre :
1. **Les vraies images de l'élève** : `contenu/.captures/` (ses captures collées), ses rushes, les fichiers cités dans le
   script. Toujours en premier pour un résultat à montrer.
2. **Une capture web réelle** (un fil, une page, un site) :
   `node outils/visuels/capture_web.mjs <url> --sortie montage/visuels/<nom>.mp4 --mobile --defiler 5 [--saut 1.6] [--masquer "<css>"]`
   (`.png` pour une image). `--saut` fait un swipe d'un écran toutes les N secondes (fil Shorts ou TikTok).
   - Sans connexion, ce qui marche : YouTube mobile (`https://www.youtube.com/shorts` en `--saut`), les sites publics.
     TikTok sans connexion affiche souvent un captcha.
   - Code de sortie 3 = captcha ou mur de connexion : prends une autre page publique et note dans le journal que l'élève
     peut connecter le navigateur une fois (`node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com`).
   - Regarde toujours l'image (Read) : pas de message privé, d'e-mail, de nom de compte privé, de notification, de
     visage généré par IA, de contenu choquant. Masque (`--masquer`) ou recadre, sinon change de page.
   - Droits : une interface publique sert d'illustration (le fil qui défile, en arrière-plan) ; jamais la vidéo d'un
     créateur en plein écran comme contenu, ni son son.
3. **De vraies photos libres de droits** :
   `node outils/visuels/images_libres.mjs "<requête en anglais> | <variante> | <variante>" --nombre 4 --portrait --sortie montage/visuels/photos`.
   Sources : Pexels si `PEXELS_API_KEY` est dans `.env`, Openverse, Wikimedia Commons ; seules CC0, domaine public,
   CC BY, CC BY-SA et la licence Pexels sont gardées, ce qui est marqué comme généré par IA est écarté. Ouvre-les (Read)
   et garde celles qui collent vraiment à la phrase.
4. **Un plan 3D Blender** seulement quand c'est la signature du style ou de la référence (voir `/blender-3d`).

Interdits : faux avatars, ronds avec des initiales, icônes ou dégradés à la place d'une vraie chose, interface inventée
qui imite un vrai produit (faux TikTok, faux Instagram), aucune clé, aucun `.env`, aucune donnée personnelle à l'écran.

Crédits : tout ce qui vient de l'extérieur est listé dans `montage/visuels/credits.json` (`images_libres.mjs` l'écrit ;
ajoute à la main les captures web avec `{ fichier, source: "capture-web", lien, captureLe }`). Si une entrée a
`attribution: true` (CC BY, CC BY-SA), écris son `attributionTexte` dans `montage/journal.md` sous « Crédits à mettre
dans la légende » pour que `/publication` les reprenne.

## 4. Les plans 3D (facultatif)
- Rends-les avec `outils/blender/rendu.py` (`--alpha` pour les incruster) dans `montage/blender/`. Commence en
  `--apercu`, rends en qualité finale une fois le plan validé. Au plus 2 rendus Blender en même temps.

## 5. La composition
- Projet HyperFrames dans `montage/vN/hyperframes/` au format du style (1080x1920, 30 i/s pour un vertical ; 1920x1080
  pour un long). Le kit (`gen.py`) l'écrit pour le style par défaut.
- Mise en page du style : exactement `mise_en_page` de `style.json`, zone haute animée, plein cadre seulement là où le
  style le prévoit.
- Caméra : si `projet.json` contient `camera` (choisie dans le Recorder), applique sa forme (`border-radius` de
  `contenu/styles/formes-camera.json`, avec l'ondulation pour `blob-vivant`), son contour et sa position. Sinon, la
  forme par défaut du style.
- Sous-titres mot à mot depuis les mots recalés, police et pastille du style.
- Polices locales : `contenu/styles/<id>/assets/polices/`. Bruitages : `contenu/styles/<id>/assets/sons/bruitages/`,
  selon `son.bruitages` du style (légers : 4 à 8 par minute, 14 à 20 dB sous la voix).
- Bande-son : voix à -14 LUFS intégrés, musique et bruitages aux niveaux du style, ducking sous la voix. Musique : celle
  que dit `son` dans `style.json`, toujours libre de droits pour un usage commercial (`assets/sons/musiques/`, licences
  dans `credits.json`), jamais un son sous droits incrusté. Garde aussi `montage/rendus/vN-sans-musique.mp4` (voix et
  bruitages seuls) : la publication peut s'en servir pour ajouter un son dans l'appli.
- **« Voir le rush » du Studio** (contrat `outils/montage/CONTRAT-RUSH.md`) : chaque clip de la composition porte
  `data-piste` (`video|motion|texte|bruits|musique`), `data-id` stable et `data-label` en français (scènes, sous-titres,
  caméra, illustrations, `<audio>`), et les éléments animés importants d'une scène au moins `data-label` ; les bruitages
  et la musique sont nommés dans `sons.json` (`etiquettes`, `musique`). Le `gen.py` du kit le fait (`pistes()`, `lab()`,
  `NOMS_SCENES`). Garde les temps GSAP écrits en clair et, à côté de la composition, `mixer.py`, `sons.json`,
  `voix-vN.wav`, les coupes et `rendus/vN-image.mp4` : l'élève retire lui-même un morceau de rush, un mot, un
  sous-titre, une animation ou un bruitage et `outils/montage/rerendre.py` refait la vidéo sans IA. Après le montage,
  `python -X utf8 outils/montage/timeline.py <slug>` doit sortir 0 (regarde ses `avertissements`). Si tu réécris une
  composition alors que `montage/retouches.json` existe, reprends ce qu'il a retiré puis supprime ce fichier.
- Composition lourde : exporte `PRODUCER_PAGE_NAVIGATION_TIMEOUT_MS=300000` et `PRODUCER_PLAYER_READY_TIMEOUT_MS=300000`
  avant le rendu.
- Pas plus de 4 sous-agents de rendu à la fois.

## 5 bis. Le niveau, contrôlé avant de livrer
Un motion design plat et vide ne se livre pas. Avant toute livraison :
- Pour un remake, regarde la référence à 4 i/s (`outils/planches.py --ips 4`), écris `montage/calque.md` (relevé plan par
  plan et correspondance avec les phrases) et reprends 70 à 80 % de ses moments clés.
- Applique la section « Le niveau à atteindre » de `STYLE.md` : zone haute remplie, un mouvement par mot, rien de figé
  plus de 0,8 s, vrais logos et vraies interfaces, une métaphore pleine par passage, ruptures de mise en page, caméra
  lumineuse.
- Planches côte à côte référence / nous (`montage/controle/calque-NN.jpg`), regardées, au moins deux passes de
  correction. Si l'écart saute aux yeux, on corrige, on ne livre pas.

## 6. Livrer
- N = numéro de la prochaine version (v1 si `versions/` est vide). Rends d'abord vers `montage/rendus/vN.mp4` (H.264
  high, yuv420p, CRF 18, AAC 192 k, `-movflags +faststart`), puis déplace le fichier terminé vers `versions/vN.mp4` : le
  Studio ne doit jamais voir une vidéo à moitié écrite.
- **Une seule version gardée** : dès que `versions/vN.mp4` est livrée et contrôlée, supprime la version précédente
  (`versions/v(N-1).*`). Jamais avant que la nouvelle soit contrôlée. Les fichiers du dossier `publication/` ne se
  touchent pas tant qu'une publication attend.
- Transcris la vidéo finale : `python -X utf8 outils/transcrire.py versions/vN.mp4 --sortie versions/vN.mots.json`. Le
  Studio s'en sert pour les retours ancrés sur un mot.

## 7. Contrôler avant d'annoncer
- `python -X utf8 outils/planches.py versions/vN.mp4 montage/controle --ips 2` puis regarde les planches toi-même : hook
  des 3 premières secondes, sous-titres jamais sur le visage ni coupés, aucun texte avec tiret cadratin, aucune zone
  vide, appel à l'action présent, aucun secret à l'écran.
- `ffmpeg -i versions/vN.mp4 -af loudnorm=print_format=summary -f null -` : environ -14 LUFS, crête sous -1 dBTP.
- Corrige et re-rends si besoin (la vN que voit l'élève doit être propre).

## 8. Conclure
- Lancé en arrière-plan (consignes de suivi à la fin de la demande, étapes `prises`, `coupes`, `visuels`, `rendu`,
  `controle`) : termine par `fini` avec `{"slug":"<slug>","version":"vN"}`. Si tu ne peux pas aller au bout (aucune
  prise, prise illisible) : `erreur` avec ce que l'élève doit faire.
- `projet.json` : `statut` = `revue`. Note en 5 lignes dans `montage/journal.md` ce que tu as fait.
- Termine ta réponse par le lien du Studio (`http://127.0.0.1:4900/#/contenu/studio/<slug>`) et : « Si elle te va,
  appuie sur Programmer : je prépare légendes et hashtags et je la cale au meilleur créneau sur tes réseaux. »
- Réponds : « vN prête dans le Studio », durée, 3 points sur lesquels tu attends l'avis de l'élève.
