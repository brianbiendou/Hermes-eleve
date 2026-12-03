# Mon style par défaut

Vidéos réseaux de type `reseaux` (face caméra, 9:16). La grammaire : **écran partagé**, papier à grains blanc en haut
où une vraie interface (ou une illustration) se construit mot par mot, caméra fixe pleine largeur en bas avec des jump
cuts serrés, sous-titres monospace en pastille sombre à cheval sur la jointure. C'est un point de départ : change-le
avec `/style moi` (couleurs, police, ambiance) ou en laissant tes retours dans le Studio (`/revue` note ce qui vaut pour
la suite).

Valeurs exactes : `style.json` (le contrat que lit `/montage`). Ce fichier explique comment monter, plan par plan.
Toutes les mesures sont en px pour du 1080x1920 à 30 i/s. Kit commun des scripts de montage : `kit-montage/`.

**Police des textes à l'écran : Plus Jakarta Sans 800** (`assets/polices/plus-jakarta-sans-800-normal.woff2`, 700 pour
le secondaire), interlettrage serré, mot clé dans une pastille bleu très clair. Les sous-titres sont en JetBrains Mono,
les interfaces et les gros chiffres en Inter. Toutes ces polices sont libres (SIL OFL).

## La signature en 10 traits

1. **Écran partagé fixe** : papier en haut (y 0 à 1176), liseré blanc de 9 px (y 1177 à 1185), caméra pleine largeur aux coins droits en bas (y 1186 à 1919, 734 px). 75 à 80 % du temps.
2. **Sous-titre sur la jointure** : pastille quasi noire `#111010` de 69 px centrée sur y 1177, moitié sur le papier, moitié sur la caméra.
3. **Sous-titres monospace grasse en majuscules** (JetBrains Mono 800, 60 px), 1 à 3 mots, aucune animation : le mot dit passe en blanc, les autres restent gris, les mots clés sont bleus.
4. **Caméra fixe** : cadrée une fois, jump cuts secs toutes les 1,1 à 2,8 s, respirations enlevées. Le dynamisme vient de la zone haute (un punch-in léger sur un mot fort reste permis, jamais un zoom qui coupe la tête).
5. **Une illustration par idée, un élément par mot** : une scène toutes les 3 à 7 s, et dans la scène un nouvel élément toutes les 0,5 à 1 s, posé sur le mot qui le nomme.
6. **Cartes d'interface posées sur le papier** : blanches ou sombres, 920 à 960 px de large, rayon 30 px, ombre douce vers le bas ; vraies interfaces, maquettes plates façon iOS et macOS, objets « autocollant ».
7. **Gestes bleus dessinés à la main** (`#268EFC`) : cercle, flèche, soulignement, trait barré, anneau de focus de 4 px, surligneur qui se déroule ; compteurs qui roulent.
8. **Un seul glitch RVB de 0,2 s** à la fin de la première phrase du hook.
9. **Toi dès la première image** : écran partagé dès l'image 0, ta tête en bas déjà en train de parler, le titre du hook et la vraie interface qui bougent déjà au-dessus.
10. **Son** : voix devant à -14 LUFS, musique libre légère 20 dB dessous, 4 à 8 bruitages discrets par minute.

## Le niveau à atteindre
Un montage plat et vide ne part pas. Avant de livrer :
1. **Taille** : l'illustration remplit toute la zone haute (70 % au moins). Jamais une petite carte dans un coin avec du vide.
2. **Mouvement sur chaque mot** : un compteur qui monte, des cartes qui s'empilent en profondeur, un curseur qui tape, des coches qui arrivent une par une. Aucune image figée plus de 0,8 s.
3. **Vrais éléments** : vrais logos (SVG officiels ou simple-icons), vraies interfaces capturées en 2x. Jamais une lettre dans un carré à la place d'un logo.
4. **Une métaphore visuelle par passage**, pleine et animée (une courbe avec un point qui glisse, un seau où tombent les cartes).
5. **Ruptures de mise en page** : plein papier au moment fort, plein visage pour une dernière phrase ; pas tout le temps l'écran partagé.
6. **Caméra lumineuse et chaude** : dominante corrigée, peau naturelle.
Pour un remake, 70 à 80 % des moments clés de la vidéo d'origine sont repris au plus près (relevé `montage/calque.md`),
le reste dans ce style.

## Mise en page

```
y 0     ┌──────────────────────────────┐
        │  papier blanc (texture fixe)  │  titre du hook : haut des capitales vers y 172
        │                              │  cartes et objets : entre y 100 et y 1110
        │   carte 960 px, rayon 30     │
y 1143  │      ┌──────────────┐        │  pastille de sous-titre (69 px)
y 1176  ├──────┤ MOT MOT MOT  ├────────┤  1 px d'ombre sur le papier
y 1177  ╞══════╡   (y 1177)   ╞════════╡  liseré blanc #FFFFFF, 9 px
y 1186  │      └──────────────┘        │  haut de l'image caméra
        │   tête entière, 50 à 76 px   │  yeux vers y 1500, axe vers x 530
        │   sous la jointure, centrée  │  tête = 62 à 72 % de la hauteur de la zone
y 1919  └──────────────────────────────┘
```

Les trois dispositions :
- **Écran partagé** (par défaut, dès la première image).
- **Plein papier** sans visage, sous-titre centré sur y 1400 : une respiration de 5 s au moment fort, l'appel à l'action. Jamais à la première image.
- **Plein visage** : jamais à l'ouverture, seulement en variante pour la dernière phrase. Sous-titre à y 1177, tête entière dans l'image.

Cadrage de la prise : recadrer en 1080x734 (`object-fit: cover`), échelle proche de 1, pour que **toute la tête** soit
dans la zone, des cheveux au menton : le haut des cheveux 50 à 76 px sous la jointure, le menton au moins 90 px au-dessus
du bas de l'image, l'axe du visage vers x 530. Jamais un zoom qui coupe le crâne ou le menton. Le cadrage se fait une
fois pour toute la vidéo.

## Une vidéo de 50 s, plan par plan

| Moment | Disposition | Ce qu'on voit |
| --- | --- | --- |
| 0 à 2-3 s : ouverture | écran partagé | Toi en bas dès la première image, tête entière, déjà en train de dire la première phrase du hook ; en haut sur le papier, le titre du hook et la vraie interface déjà en mouvement ; le sous-titre sur la jointure. |
| fin de la première phrase | écran partagé | Le glitch RVB unique (0,2 s) au passage du premier au deuxième temps du hook. |
| suite du hook, jusqu'à 5-8 s | écran partagé | Titre du hook en haut (1 ou 2 lignes, un mot bleu souligné), sous lui la vraie interface ou l'objet qui montre la promesse, en mouvement dès son entrée. Un élément de plus sur chaque mot clé (étiquette qui pop, mot barré, surligneur). |
| corps | écran partagé | Une scène par idée (3 à 7 s). Changement de scène : coupe sèche vers le papier vide 1 à 3 images, puis la nouvelle carte entre (pop ou flou). Dans la scène, un élément par mot : jauge qui se remplit, chiffre qui roule, badge, coche, cercle bleu, flèche. Zoom dans une carte (x1,27 à x1,5, 0,45 à 0,7 s) pour montrer un détail. |
| moment fort (variante) | plein papier 5 s | La caméra sort par le bas (0,5 s, power3.inOut), la scène prend tout l'écran, puis la caméra revient (0,73 s, expo.out). |
| dernières 5 à 8 s : appel à l'action | plein papier (ou plein visage pour une phrase) | La caméra sort par le bas. On voit le geste réel : le lien en bio entouré à la main sur une vraie capture de ton profil, un mot tapé lettre par lettre dans un champ de commentaire neutre, ou ta vraie page ; un curseur clique. |
| fin | | Arrêt 0,2 à 0,6 s après le dernier mot, fondu du son. Pas de carte figée. Dernière image sur le geste de l'appel à l'action. |

## Caméra sur fond vert
Quand la prise est une caméra détourée (`projet.json`, `camera.fondVert: true` : la forme seule sur fond #00FF00), **la
caméra n'est plus un panneau fixe en bas** : elle se déplace sur l'écran selon ce qu'elle explique. Détail dans
`style.json` (`camera_fond_vert`) :
- incrustation chroma key sur le vert, bords nets, forme inchangée (blob vivant compris) ;
- taille 40 à 46 % de la largeur ; jamais de zoom sur la forme ;
- placée au plus près de l'élément qu'elle commente ; elle ne cache jamais le titre du hook ni le sous-titre ;
- déplacement avec ressort (0,5 à 0,7 s) au mot qui change de place, un au plus par phrase.

## Caméra et coupes
- Une seule prise, cadrée une fois : le dynamisme vient de la zone haute.
- Jump cuts secs dans la parole, jamais de fondu sur la caméra. Aucun trou de plus de 0,12 s entre deux mots, débit final d'environ 4 à 4,5 mots par seconde.
- Les mouvements du panneau entier : entrée par le bas (0,65 s, expo.out), sortie par le bas (0,5 s, power3.inOut), passage au plein visage (0,53 s, power2.inOut).

## Sous-titres
- JetBrains Mono ExtraBold (800), 60 px, approche -2 px, MAJUSCULES.
- Pastille `#111010`, 69 px de haut, rayon 8 px, 12 px de marge à gauche et à droite, ombre `0 10px 30px rgba(0,0,0,0.45)`.
- Mot en train d'être dit : `#FDFBF9`. Autres mots du groupe : `#8A8A8A`. Mots clés (chiffres, outils, le mot qui porte l'idée, 1 ou 2 par phrase) : `#61A6FC`, blancs pendant qu'ils sont dits.
- Groupes de 1 à 3 mots, 16 caractères au plus, coupure après chaque ponctuation, un mot long reste seul.
- **Aucune animation** : seule la couleur du mot change.
- Centre y 1177 en écran partagé et en plein visage, y 1400 en plein papier ; pendant un mouvement du panneau, la pastille reste collée à son bord haut.

## Titre du hook
Plus Jakarta Sans 800 (ou Inter 900), 100 px, interligne 114 px, approche -0,03 em, `#161518`, centré, haut des
capitales vers y 172. Un mot en bleu `#268EFC` souligné d'une barre arrondie de 9 px, ou en blanc dans une pastille
bleue ; un mot peut être barré d'un trait bleu tracé de gauche à droite. Présent dès la première image, pendant le hook.

## Fond papier blanc
- `assets/papier/papier-blanc.png` (plein cadre) et `assets/papier/papier-blanc-tuile.png` (raccord sur les 4 bords), fabriqués par `assets/papier/fabriquer.py` (procédural, aucune image d'origine).
- **Fixe** : jamais animé, jamais zoomé, jamais déplacé. Seules les cartes posées dessus bougent.
- Pour une autre couleur de papier, relance `fabriquer.py` avec ta teinte.

## Incrustations
- **Cartes** : 920 à 960 px de large, rayon 30 px, ombre `0 12px 40px rgba(0,0,0,0.30)`, fond `#FFFFFF` ou sombre `#1B1917`.
- **Quoi** : d'abord tes vraies interfaces et tes vrais résultats, puis des maquettes plates (notification, jauge, calendrier, navigateur ou terminal à 3 pastilles), des objets « autocollant », des icônes d'applis, des chiffres géants. Un fil rouge d'un bout à l'autre aide (un même objet qui se transforme).
- **Entrée** : pop (échelle 0,85 → 1, opacité 0 → 1, montée de 15 px, 0,2 s, back.out(1.7)) ou entrée floue (flou 12 px → 0, 0,15 s). Cascade de 0,07 à 0,13 s. **Sortie** : fondu 0,2 s.
- **Dans la scène** : morph, rotation 3D en Y, compteurs qui roulent, texte tapé lettre par lettre, curseur qui clique, zoom dans la carte sur un détail puis dézoom.
- **Gestes à la main** en bleu `#268EFC`, trait de 6 à 8 px aux bouts ronds, tracés en 0,3 à 0,45 s.
- Palette d'états : rouge `#E4464B` (trop, erreur), vert `#1CA058` (coche, réussi), jaune `#D2A62C` (attention).

## Transitions
- Glitch RVB : une fois par vidéo, 6 images (0,2 s), rouge et cyan décalés de 10 à 20 px, tranches horizontales décalées.
- Entre deux scènes : coupe sèche vers le papier vide (1 à 3 images), puis entrée pop ou floue.

## Son
- La voix passe d'abord par `outils/audio/ameliorer_voix.py` (bruit de fond et écho retirés), puis le mixage.
- Voix à -14 LUFS intégrés, crête -1 dBTP.
- Musique de fond libre de droits (`assets/sons/musiques/`, licences dans `assets/sons/credits.json`), à -14 LUFS puis -20 dB, bouclée, ducking léger sous la voix. Tu peux ajouter tes propres musiques (libres pour un usage commercial) et les noter dans `credits.json`.
- Bruitages légers (`assets/sons/bruitages/`) : 4 à 8 par minute, un au plus par phrase, 14 à 20 dB sous la voix.
- Garde toujours une version sans musique (`vN-sans-musique.mp4`) pour ajouter un son dans l'appli au moment de publier.

## La prise : couper, garder la dernière, accélérer, étalonner
- **La dernière tentative est la bonne.** Une phrase redite plusieurs fois : on garde la dernière tentative complète, sauf si elle est ratée (mot avalé, bégaiement) ; dans ce cas la précédente.
- **On retire tout le reste** : essais, faux départs, hésitations, blancs, phrases parasites, mots répétés.
- **Légèrement accéléré** : la parole gardée passe à x1,05 à x1,10 (hauteur de voix conservée). Sous-titres et animations se calent sur la version accélérée.
- **Étalonnage** de la caméra : un peu plus de contraste et de couleur sans faire faux (`style.json` > `prise.etalonnage`), peau naturelle, noirs denses mais pas bouchés. Compare une image avant et après (`kit-montage/prep_camera.py --controle`).

## Recette HyperFrames (pour /montage)
Calques, du fond vers le dessus, dans un `#stage` plein cadre (le glitch s'applique à `#stage`) :
1. `#papier` : `assets/papier/papier-blanc.png` en `background-size: cover`, jamais animé.
2. Scènes de la zone haute : un clip par scène, cartes positionnées entre y 100 et y 1110.
3. `#panneau` caméra : `top: 1177px`, `height: 743px`, `border-top: 9px solid #FFFFFF`, la vidéo en 1080x734 dedans ; on anime le `y` du panneau.
4. Sous-titres : un conteneur `top: 1143px; height: 69px` dont le `y` suit celui du panneau (et +223 px en plein papier), un clip par groupe, une couleur posée par `tl.set` au début et à la fin de chaque mot.
5. Glitch : filtre SVG (canal rouge et canaux vert et bleu séparés par deux `feOffset`, recombinés en `screen`) posé sur `#stage` pendant 6 images.
Polices locales : `assets/polices/` (licences OFL à côté). Exemple complet : `kit-montage/gen.py`.

## Historique
<!-- Une ligne par changement de style, la plus récente en bas : date, ce qui change, pourquoi (ta citation). -->
- Création : style par défaut livré avec Hermes.
