---
name: blender-3d
description: Plans 3D Blender pour tes vidéos - titres 3D chromés, téléphone 3D avec ta vraie capture d'écran, traînées de lumière (intro, transition, contour d'écran ou de logo), notifications en verre dépoli, plans « WTF » (centaines de bulles de messages qui s'échappent du téléphone puis sont aspirées, tornade de notes aspirée par l'écran), personnages 3D low poly dans une salle blanche. Rendu en arrière-plan par des gabarits pilotés en JSON (outils/blender/), MP4 9:16 ou plan alpha à incruster dans HyperFrames. Utiliser pour « /blender-3d », « un plan 3D », « titre 3D », « téléphone 3D », « transition lumineuse », ou quand /montage ou /script demande un plan Blender.
---

# /blender-3d

Les plans 3D se font avec des **gabarits** : un script bpy par type de plan, qui construit la
scène de zéro (aucun .blend) à partir d'un JSON, puis Blender rend en arrière-plan et ffmpeg
assemble. Tu écris un JSON, tu lances une commande, tu regardes la planche, tu corriges.

- Blender 5.x (installé ou portable) : `rendu.py` le cherche dans `%LOCALAPPDATA%\Programs\Blender\blender-*\` et
  `C:\Program Files\Blender Foundation\`, sinon mets son chemin dans la variable `BLENDER_EXE`. Rendu EEVEE sur la
  carte graphique (Cycles marche aussi mais il est bien plus lent).
- Code : `outils/blender/rendu.py` (CLI), `outils/blender/planche.py` (contrôle), `outils/blender/gabarits/`
  (`commun.py` + un fichier par gabarit), `outils/blender/exemples/*.json`, `outils/blender/polices/` (Montserrat, OFL).

## Commande

```
python -X utf8 outils/blender/rendu.py <gabarit> --params plan.json --sortie <dossier>
    [--nom fichier] [--format 9:16|16:9|1:1] [--apercu] [--alpha] [--images 20,60,120]
    [--echantillons 48] [--blend] [--garder-images]
```

| Option | Effet |
| --- | --- |
| (rien) | qualité finale 1080x1920, 30 i/s, EEVEE 48 échantillons, flou de mouvement, MP4 H.264 yuv420p CRF 16 |
| `--apercu` | demi-résolution, 12 échantillons, sans flou de mouvement : 4 à 5 fois plus rapide, pour itérer |
| `--images 20,60` | rend seulement ces images en PNG (`<nom>_image_0020.png`) : le plus rapide pour régler une mise en page |
| `--alpha` | fond transparent : `<nom>.mov` (ProRes 4444 + alpha, pour un monteur), `<nom>.webm` (VP9 + alpha, pour HyperFrames) et `<nom>_sur_noir.mp4` (contrôle). Le fond étoilé, les halos et le sol sont retirés |
| `--format` | 9:16 (1080x1920, défaut), 16:9 (1920x1080), 1:1 (1080x1080). Les gabarits recalent la mise en page |
| `--blend` | enregistre aussi la scène `.blend` (pour l'ouvrir dans Blender, la filmer, la retoucher) |
| `--garder-images` | garde la séquence PNG (`_images_<nom>/f_0001.png`...) |

Sorties dans `--sortie` : la vidéo, `<nom>.json` (paramètres, temps mesurés, fichiers), `<nom>_blender.log`.
Attention : un JSON de paramètres rangé dans `--sortie` sous le nom `<nom>.json` est écrasé par ce
JSON de résultat ; donne-lui un autre nom.
Les chemins de fichiers du JSON (`ecran`, `icone`, `svg`) sont absolus ou relatifs au fichier JSON.

Contrôle qualité, à faire pour chaque plan avant de le livrer :
```
python -X utf8 outils/blender/planche.py <video.mp4> [--fps 2] [--largeur 240] [--colonnes 5]
```
puis ouvre `<video>_planche.png` avec Read. Pour un détail (texte, écran), extrais une image pleine
résolution : `ffmpeg -ss 3.2 -i v.mp4 -frames:v 1 -vf crop=1080:700:0:520 crop.png`.

Méthode : `--images` (2 ou 3 images clés) → `--apercu` (le mouvement) → final. Au plus 2 rendus
Blender en même temps (GPU partagé).

## Temps mesurés (carte graphique récente de milieu de gamme, 1080x1920, qualité finale)

Repères : ta machine peut être plus lente ou plus rapide.

| Gabarit | Durée du plan | Rendu total | Par image |
| --- | --- | --- | --- |
| titre_chrome | 4,5 s (135 i) | 1 min 15 s | 0,53 s |
| telephone_hero (étoilé) | 5 s (150 i) | 1 min 43 s | 0,66 s |
| telephone_hero (dégradé + sol) | 5 s (150 i) | 2 min 14 s | 0,86 s |
| trainees_lumiere | 4 s (120 i) | 1 min 07 s | 0,53 s |
| notifications_verre (32 échantillons) | 5,5 s (165 i) | 2 min 24 s | 0,85 s |
| bulles_echappees (300 bulles, 200 traînées) | 11 s (330 i) | 4 min 43 s | 0,83 s |
| tornade_aspiration (170 notes, 71 traînées) | 9 s (270 i) | 4 min 15 s | 0,92 s |
| scanner_messages (10 bulles, noir_profond, 32 éch.) | 11,2 s (336 i) | 3 min 18 s | 0,57 s |
| radar_messages (8 bulles, noir_profond, 32 éch.) | 18,6 s (557 i) | 5 min 11 s | 0,54 s |
| salle_personnages duo (2 persos, 6 messages, 32 éch.) * | 8 s (240 i) | 4 min 51 s | 1,19 s |
| salle_personnages foule (6 persos, 260 bulles, gel, téléphone) * | 12,5 s (375 i) | 7 min 27 s | 1,17 s |

\* mesurés avec deux autres rendus Blender en cours sur la même carte (trois rendus partagent le
GPU) : seul, compter nettement moins. Aperçu du duo seul : 42 s (0,17 s par image). Le calcul de la
scène prend 2 à 4 s à chaque lancement (même pour `--images`).

Pubs en phases : un plan de 5 s (`phases`) se rend en 2 min 20 s en final (mesuré sur les deux
gabarits) et en 32 s en `--apercu` (le rendu complet en aperçu : 1 min 05 à 1 min 25) ; le calcul
des trajectoires prend 2 s à chaque lancement, même pour `--images`.

Aperçu (`--apercu`) : 20 à 35 s par plan. Images fixes : 3 à 8 s (Blender démarre en 2 s).
Repère : compte 0,5 à 0,9 s par image en final ; un plan de 8 s (240 images) dépasse 3 min dès
0,75 s par image : baisse `echantillons` (32) ou la durée. `--alpha` coûte pareil, plus 5 à 10 s
d'encodage. Deux rendus en parallèle se ralentissent mutuellement d'environ 30 %.
Cycles OPTIX fonctionne aussi (vérifié) mais reste réservé à un plan fixe très soigné : EEVEE suffit.

## Les gabarits

Paramètres communs à tous : `duree` (secondes, 3 à 8), `accent` (#RRGGBB), `graine` (hasard
reproductible), `vue` ("AgX" ou "Khronos PBR Neutral"), `look` (ex. "AgX - Punchy"), `exposition`,
`bloom`, `echantillons`, `decor_en_alpha` (garde étoiles et halos en `--alpha`). Couleurs en
hexadécimal sRGB.

### titre_chrome : titre 3D chromé qui se forme
Texte extrudé chromé, lettres qui basculent une à une au passage d'une traînée lumineuse (ou
apparition « glitch » avec fantômes RVB), point lumineux qui parcourt la ligne, reflet qui balaie
le chrome, sous-titre lumineux, fond étoilé avec nébuleuse, légère poussée de caméra.

| Paramètre | Défaut | Rôle |
| --- | --- | --- |
| `texte` | "Claude Code + Blender" | coupé automatiquement en lignes équilibrées (ou mets `\n`) |
| `sous_titre` | "" | une ligne en capitales sous la traînée |
| `accent`, `accent2` | #7C5CFF, #38C8FF | halo, reflets ; couleur de la traînée |
| `apparition` | "lettres" | "lettres" ou "glitch" |
| `camera` | "poussee" | "poussee", "orbite" ou "fixe" |
| `fond` | "etoile" | "etoile" ou "degrade" (`couleur_haut`, `couleur_bas`) |
| `teinte_chrome`, `police`, `max_car_ligne`, `trainee` | | réglages fins |

```json
{"texte": "Claude Code + Blender", "sous_titre": "Des vidéos 3D pilotées par l'IA",
 "accent": "#7C5CFF", "accent2": "#38C8FF", "duree": 4.5, "apparition": "lettres"}
```

### telephone_hero : smartphone 3D avec la vraie appli à l'écran
Téléphone procédural (cadre métal aux bords arrondis, verre avant, îlot, dos en verre dépoli,
bloc photo à 3 objectifs, boutons), écran = capture PNG/JPG/WEBP ou vidéo MP4/MOV (recadrée
sans jamais être étirée), allumage de l'écran, traînées qui font le tour du téléphone à
l'arrivée, contre-jours colorés, reflet qui traverse la vitre, flou de profondeur, titre chromé
optionnel au-dessus. Vue "Khronos PBR Neutral" par défaut : la capture garde ses vraies couleurs.

| Paramètre | Défaut | Rôle |
| --- | --- | --- |
| `ecran` | "" | chemin de la capture ou de la vidéo de l'appli |
| `mouvement` | "orbite" | "orbite" (arrive de dos en tournant), "revelation" (arrive du fond en vrillant), "survol" (la caméra descend le long de l'écran) |
| `couleur_coque` | #2B2B30 | couleur du cadre et du dos |
| `titre`, `sous_titre` | "" | nom de l'appli et promesse (9:16 : au-dessus ; 16:9 : à gauche) |
| `fond` | "etoile" | "etoile" ou "degrade" (avec sol brillant, ombre et reflet) |
| `force_ecran`, `allumage`, `cadrage_ecran`, `trainee`, `sol` | 1.15, true, "haut", true, auto | réglages fins |

```json
{"ecran": "contenu/.captures/mon-ecran.png",
 "couleur_coque": "#E9E4F5", "accent": "#8B5CF6", "accent2": "#F5A524", "mouvement": "revelation",
 "fond": "degrade", "couleur_haut": "#2A1B4D", "couleur_bas": "#07040F",
 "titre": "Mon appli", "sous_titre": "Ce qu'elle change pour toi", "duree": 5}
```

### trainees_lumiere : la lumière dessine
Traînées lumineuses à tête brillante et queue qui s'estompe, étincelles, sur fond étoilé.

| `forme` | Ce qui se passe |
| --- | --- |
| "telephone" | deux traînées partent du bas et dessinent le contour d'un téléphone, éclat à la rencontre, puis le contour de l'écran et l'îlot ; si `ecran` est donné, la capture s'allume dedans |
| "texte" | chaque contour de lettre de `texte` est tracé de gauche à droite, puis l'intérieur s'allume |
| "svg" | même chose avec un logo `svg` (chemins SVG simples, importés par Blender) ; le remplissage reprend les couleurs du fichier |
| "spirale" | trois traînées en hélice autour du centre (intro), `titre` optionnel au centre |
| "balayage" | cinq traînées traversent le cadre en diagonale ; `flash_final: true` finit en plein cadre lumineux (transition) |

Autres paramètres : `couleurs` (liste, ex. ["#A78BFA", "#F5A524", "#FFFFFF"]), `epaisseur`
(multiplicateur), `particules` (multiplicateur), `remplissage`, `titre`, `sous_titre`.

```json
{"forme": "telephone", "ecran": "contenu/.captures/mon-ecran.png",
 "couleurs": ["#A78BFA", "#F5A524", "#FFFFFF"], "accent": "#8B5CF6", "duree": 4}
```

### notifications_verre : notifications en verre dépoli
Cartes 3D en verre dépoli (réfraction floue réelle du fond), icône, nom de l'appli, titre, heure,
texte sur deux lignes au plus (coupé proprement avec « … »), arrivée en ressort une par une,
les anciennes glissent dessous. Horloge et date d'écran verrouillé en option. Fond de taches de
couleur qui dérivent.

| Paramètre | Défaut | Rôle |
| --- | --- | --- |
| `cartes` | | liste de `{titre, texte, heure, icone?}` (titre court : une ligne) |
| `icone`, `app` | "" | icône carrée par défaut (PNG) ; nom en petites capitales au-dessus du titre |
| `disposition` | "liste" | "liste" (la plus récente en haut) ou "pile" (empilées façon iOS) |
| `heure`, `date` | "" | ex. "21:47", "mardi 14 octobre" |
| `intervalle`, `debut` | 0.85, 0.35 | secondes entre deux cartes, arrivée de la première |
| `couleurs_fond`, `opacite_verre`, `fond` | | taches de couleur, voile laiteux (0.16), "orbes" ou "etoile" |
| `echantillons` | 32 | le verre dépoli coûte cher, 32 reste propre |

En `liste`, la dernière carte du JSON arrive en dernier et finit **en haut** : range les cartes
de la plus ancienne à la plus récente, et mets « maintenant » sur la dernière.

```json
{"cartes": [
   {"titre": "Ton résultat est prêt", "texte": "Viens voir ce qui a changé depuis la semaine dernière.", "heure": "maintenant"},
   {"titre": "Nouveau message", "texte": "Tu as une réponse qui t'attend. Viens voir.", "heure": "il y a 2 min"}],
 "icone": "contenu/styles/moi/assets/logo.png", "app": "Mon appli",
 "accent": "#B04BFF", "couleurs_fond": ["#8E3BFF", "#1FB6A6", "#FF4FA3"], "heure": "21:47",
 "date": "mardi 14 octobre", "duree": 5.5}
```

### Gabarits en phases (pubs « WTF ») : `durees` et `phases`
`bulles_echappees` et `tornade_aspiration` enchaînent des phases nommées. `durees` règle chaque
phase (secondes) ; `duree` écrite dans le JSON met toutes les durées à l'échelle ; `phases`
(liste de phases contiguës, vide = tout) rend seulement ce morceau : la scène est toujours
calculée sur toute la durée, donc l'image 1 d'un plan `["galaxie"]` est identique (au pixel) à
l'image de 1,5 s du rendu complet. Découpe ainsi une pub en plans de 5 s pour le montage.
Tout est précalculé à graine fixe (aucune simulation, aucun cache) : chaque image se rend seule.

### bulles_echappees : la conversation s'échappe du téléphone
Des centaines de bulles de messages 3D génériques (sans logo de messagerie : bulles pleines à
lignes fantômes, bulles « en train d'écrire », bulles avec un court texte) jaillissent de l'écran
du téléphone et foncent vers la caméra dès l'image 1 (flou de mouvement, profondeur de champ),
tournent en galaxie autour du téléphone avec des traînées de lumière et une poussière d'étoiles
en bras spiraux, se rassemblent d'un coup en titre chromé (coup de caméra), puis le titre se brise
en bulles et tout est aspiré en vortex (caméra de trois quarts) ; l'écran s'allume sur la capture
avec une pulsation de son contour.

| Phase | Défaut | Ce qui se passe |
| --- | --- | --- |
| `jaillissement` | 1,5 s | l'écran éclate en bulles vers la caméra, la caméra recule |
| `galaxie` | 3,5 s | anneau de bulles autour du téléphone, traînées, poussière en bras spiraux |
| `titre` | 3,0 s | les bulles forment le titre chromé, reflet qui balaie, la galaxie s'écarte |
| `aspiration` | 3,0 s | le titre se brise, vortex dans l'écran, la capture s'allume (0,85 s avant la fin) |

| Paramètre | Défaut | Rôle |
| --- | --- | --- |
| `ecran` | "" | capture (ou vidéo) révélée à la fin ; avant, l'écran diffuse une lueur |
| `accent`, `accent2` | #B04BFF, #2EE6C5 | bulles « envoyées » et « reçues » (texte foncé auto sur couleur claire) |
| `couleur_trainees` | "" (= accent2) | couleur des traînées de la galaxie |
| `titre` | "QUI TIENT À QUI ?" | vide = pas de titre (les bulles restent en galaxie) |
| `textes` | 14 messages courts | textes posés sur `part_textes` des bulles (sans nom, sans donnée réelle) |
| `nombre` | 300 | nombre de bulles ; `part_textes` 0,25, `part_points` 0,08, `part_titre` 0,55 |
| `couleur_coque`, `fond`, `couleur_haut`, `couleur_bas` | | téléphone et fond étoilé |
| `trainees` | 1.0 | multiplicateur du nombre de traînées |
| `flou_mouvement`, `ouverture` | 0.6, 2.8 | obturateur (fraction d'image) et f/ du flou de profondeur |
| `reflets` | "PROBE" | "SCREEN" ajoute les bulles dans les reflets mais laisse un fantôme du titre dans la vitre |

```json
{"ecran": "contenu/.captures/mon-ecran.png",
 "couleur_coque": "#2A2530", "accent": "#B04BFF", "accent2": "#2EE6C5",
 "titre": "QUI ÉCRIT EN PREMIER ?", "nombre": 300,
 "durees": {"jaillissement": 1.5, "galaxie": 3.5, "titre": 3.0, "aspiration": 3.0},
 "phases": ["jaillissement", "galaxie"]}
```

### tornade_aspiration : la tornade de notes aspirée par le téléphone
Une tempête de notes plates texturées (post-it écrits à la main en Ink Free, légèrement
recourbés ; tickets à encoches avec perforation ; petites cartes de code sombres en police
mono) fonce vers la caméra dès l'image 1, puis tourbillonne en tornade au-dessus d'un bureau
en noyer verni (carnet, stylo, tasse, lampe chaude, ombres des notes sur le plateau). Le
téléphone posé sur le bureau monte en vrillant au centre, l'œil de la tornade s'ouvre, tout est
aspiré en spirale dans l'écran ; la capture se dévoile de haut en bas au rythme des arrivées
(les notes « se rangent »), puis le contour de l'écran pulse.

| Phase | Défaut | Ce qui se passe |
| --- | --- | --- |
| `tempete` | 1,5 s | caméra dans la tempête, 40 % des notes foncent vers l'objectif |
| `tornade` | 3,5 s | la tempête se resserre en entonnoir au-dessus du bureau, filets de vent |
| `aspiration` | 2,8 s | le téléphone monte et vrille, vortex dans l'écran, rideau de capture |
| `rangement` | 1,2 s | capture entière, pulsation, la caméra cadre l'écran de face |

| Paramètre | Défaut | Rôle |
| --- | --- | --- |
| `ecran` | "" | capture de l'appli (révélée en rideau) |
| `postits` | 12 notes génériques | textes manuscrits (coupés en 2 lignes équilibrées) |
| `tickets` | 4 | `[ligne 1, ligne 2]` (ex. ["RDV dentiste", "mardi 14h30"]) |
| `codes` | 4 | `[étiquette, valeur]` (ex. ["Wi-Fi maison", "Soleil42!"]) |
| `couleurs_postits` | 6 couleurs | jaune, rose, bleu, vert, orange, lilas |
| `nombre` | 170 | notes ; `part_tickets` 0,2, `part_codes` 0,18, `part_foncent` 0,4 |
| `accent`, `accent2` | #8B5CF6, #F5A524 | lueur de l'écran, contre-jours, traînées, élastique du carnet |
| `bois`, `accessoires` | ["#1C0E07", "#5C3219"], true | veines du plateau ; carnet, stylo, tasse |
| `police_postit` | "Inkfree.ttf" | police manuscrite Windows (repli Montserrat si absente) |

```json
{"ecran": "contenu/.captures/mon-ecran.png",
 "couleur_coque": "#E9E4F5", "accent": "#8B5CF6", "accent2": "#F5A524",
 "postits": ["Appeler Julie", "Anniv maman 23 juin", "Sortir les poubelles", "Idée d'appli !"],
 "tickets": [["RDV dentiste", "mardi 14h30"]], "codes": [["Wi-Fi maison", "Soleil42!"]],
 "durees": {"tempete": 1.5, "tornade": 3.5, "aspiration": 2.8, "rangement": 1.2}}
```
Garde des textes génériques ; reprendre sur les post-it des mots visibles sur la capture finale fait le lien.

### Fond « noir étoilé en profondeur » : `"fond": "noir_profond"`
Accepté par telephone_hero, titre_chrome, trainees_lumiere, scanner_messages et radar_messages :
noir pur vu par la caméra (le studio de reflets reste pour le chrome), étoiles blanches sur trois
plans à des distances différentes (parallaxe dès que la caméra bouge), aucun halo coloré : la
couleur reste sur les objets. Réglages dans `"ciel"` (voir `commun.CIEL_PROFOND`) : `couches`
(nombre, distance, taille_px, force par plan), `ouverture`, `teinte_froide`, `derive` (le plan
proche dérive, fond vivant même caméra fixe), `scintillement`, `force`. Dans un gabarit :
`C.monde(ctx, fond=C.FOND_NOIR, ...)` puis `C.ciel_profond(ctx, p.get("ciel"))`.

### scanner_messages : la conversation passe au détecteur
Colonne de bulles 3D génériques (Inter, sans logo de messagerie) qui monte par à-coups et traverse
un faisceau horizontal : la couleur de la bulle change exactement à la ligne du faisceau, liseré
lumineux ; si la bulle a une `detection` (couleur), flash, onde, étincelles et le faisceau prend
cette couleur. Avant `faisceau_debut`, faisceau éteint : les messages arrivent un par un en bas
(`temps_apparition`) comme une discussion qui s'écrit. Tous les instants viennent d'une grille
rythmique (un mouvement par temps). Caméra : `camera` = clés `{t, az, el, d, cible, ease}`
(`expo_out` = mouvement qui part sur le temps). `faisceau_debut` <= 0 : faisceau déjà allumé
(plan qui en suit un autre). Écrit `<nom>_ancres.json` : boîte de chaque bulle à l'écran image
par image et instant de lecture, pour poser des étiquettes HTML qui suivent la 3D.
```json
{"messages": [{"texte": "Tu me manques déjà.", "cote": "recu", "detection": "#D6497F"},
              {"texte": "Moi aussi.", "cote": "envoye"}],
 "temps_apparition": [0.04, 0.5], "temps_scan": [3.73, 5.12], "faisceau_debut": 3.73,
 "camera": [{"t": 0, "az": -4, "el": -4, "d": 3.0, "cible": [0, 0, -0.6], "ease": "expo_out"}],
 "fond": "noir_profond", "duree": 6}
```

### radar_messages : le radar à messages
Emblème de l'appli en relief au centre (`logo`, image carrée), bulles qui arrivent une par une
(`temps_arrivee`) et se posent en anneau, balayage de radar au sol (secteur, cercles de portée)
à partir de `balayage_debut` ; la bulle k est détectée à `temps_detection[k]` (couleur, onde au
sol, étincelles). La caméra tourne avec le balayage : chaque détection tombe au même endroit de
l'image. `impacts` : grandes ondes au sol (drop). Caméra : clés `{t, el, d, z, ease}`. Écrit
aussi `<nom>_ancres.json`.

### salle_personnages : personnages low poly dans une salle blanche
Salle blanche lumineuse façon « studio produit » (cyclorama lavande très clair sans arête,
grande lumière douce du dessus, ombres de contact, sol satiné qui reflète, contre-jours rose et
teal qui suivent la caméra ; fond à 230-245, jamais brûlé). Dedans, des personnages cartoon low
poly (corps en haricot à facettes, tête icosphère, yeux en points qui clignent, joues, téléphone
tenu à deux mains, coiffure) qui vivent selon des états. Des bulles 3D (liseré encre, texte
Inter) volent d'un téléphone à l'autre, face caméra. Options : déluge de centaines de bulles,
gel du temps (la caméra continue), drapeaux rouges plantés sur des bulles, téléphone
qui monte du sol, avale toutes les bulles en spirale et s'allume sur la capture.
**Tous les temps du JSON sont en secondes de vidéo.** Repère : Z vertical, la caméra regarde +Y.

| Paramètre | Rôle |
| --- | --- |
| `personnages` | `[{id, position: [x, y], regarde: [x, y], couleur, tete?, coiffure: aucune\|chignon\|meche\|bonnet, couleur_coiffure?, cheveux?, bulle?, taille}]` ; un personnage fait 1,1 de haut (taille 1) ; `bulle` = couleur pastel de ses messages (sinon palette `couleurs_bulles`) |
| `etats` | `[{id, t, etat}]` : `neutre` (respire, se balance), `tape` (téléphone remonté, pouces, tête penchée), `impatient` (rebondit sur `battement` {t0, periode}, tête gauche-droite), `calme` (téléphone à la taille, penché en arrière, regarde ailleurs), `surpris` (petit saut écrasé-étiré, tête en arrière) ; fondu 0,25 s ; un état à t <= 0 est l'état de départ |
| `messages` | `[{de, vers, t, texte, type: texte\|points, vol, reste, drapeau, echelle}]` : texte vide = lignes fantômes ; `reste: true` = la bulle s'empile au-dessus du destinataire au lieu d'entrer dans son téléphone ; `drapeau` = instant où un drapeau rouge s'y plante |
| `flux` | `[{de, vers, debut, fin, cadence, echelle?}]` : bulles génériques en continu (lignes fantômes, `textes`, points) |
| `deluge` | `{debut, fin, nombre, vers_camera, avance, taille, hauteur_max, rayon_max}` : jaillit de tous les téléphones ; `vers_camera` = part qui fonce vers l'objectif ; `avance` (s) = bulles déjà en vol à l'image 1 ; le reste flotte en nuage puis s'écarte (`dispersion`) |
| `drapeaux_deluge` | `[{t, n, ecart}]` : n bulles du déluge bien visibles (dans le cadre, assez grandes, non masquées, espacées) reçoivent un drapeau, échelonnés de `ecart` (0,08 s) |
| `gel` | `[t0, t1]` : personnages, bulles et téléphone s'arrêtent net ; caméra et drapeaux continuent ; la scène reprend où elle s'était arrêtée |
| `telephone` | `{apparition, position: [x, y], hauteur?, taille, couleur_coque, ecran, aspiration: [t0, t1] \| null, revelation, accent, accent2, surpris_aspiration}` : monte du sol en vrillant (1,15 s, quart_out) ; `apparition` <= -1,2 = déjà en place à l'image 1 ; sans `aspiration`, il ne fait que s'allumer |
| `camera` | `[{t, az, el, d, cible, lentille, ease}]` (une valeur absente reprend la clé précédente) ; dérive douce ajoutée entre les clés (`derive`, `tremble`) |
| `salle` | `couleur`, `rose`, `teal`, `contre_jours`, `lumiere`, `plafond`, `cle`, `ambiance`, `lueur_mur`, `brillance_sol` |
| `taille_texte`, `vol`, `textes`, `couleur_drapeau`, `ouverture`, `obturateur`, `bloom`, `seuil_bloom` | 0,1 ; 0,9 s ; messages génériques ; #D0342C ; f/ (0 = net) ; 0,5 ; 0,25 ; 1,6 |

```json
{"duree": 8, "personnages": [
   {"id": "a", "position": [-0.55, -0.3], "regarde": [0.55, -1.15], "couleur": "#D6497F", "coiffure": "chignon"},
   {"id": "b", "position": [0.6, 0.45], "regarde": [-0.45, -0.55], "couleur": "#2E8B84", "coiffure": "bonnet"}],
 "etats": [{"id": "a", "t": 0, "etat": "impatient"}, {"id": "b", "t": 0, "etat": "calme"}],
 "messages": [{"de": "a", "vers": "b", "t": 1.28, "texte": "Tu fais quoi ?", "vol": 0.8, "reste": true},
              {"de": "b", "vers": "a", "t": 5.86, "texte": "ok"}],
 "camera": [{"t": 0, "az": -10, "el": 36, "d": 4.4, "cible": [0.05, 0.1, 0.95], "lentille": 35},
            {"t": 8, "az": 24, "el": 8, "d": 3.95, "cible": [0.1, 0.1, 1.25]}]}
```
Exemples complets : `outils/blender/exemples/salle_personnages_duo.json` et `_foule.json` (déluge,
gel, 6 drapeaux, duo en travelling, téléphone qui avale tout). Plan « téléphone seul » :
`"personnages": []`, `telephone` sans `aspiration`, `revelation` vers 0,5 s. « Salle vide » (fond de
motion design) : `"personnages": []`, `"telephone": null`.

Ancres (`<nom>_ancres.json`, pixels du cadre final, une entrée par image, `null` = invisible) :
`{fps, largeur, hauteur, images, duree, gel, personnages: [{id, tete: [[x, y]...], boite: [[x0, y0, x1, y1]...]}],
messages: [{index, de, vers, t, texte, type, drapeau, boite: [...]}], drapeaux: [{t, source: message|deluge,
index, pointe: [[x, y]...]}], telephone: {ordre, coins: [[[x, y] x 4]...], revelation}}`. La projection
est calculée en Python à l'identique de la caméra Blender (contrôlé à 0,05 px près en `--images`).

Réglages qui marchent (9:16) :
- Duo : les deux en profondeur (écart 1,2 en x, 0,75 en y), `regarde` vers un point devant eux
  (trois quarts face caméra, jamais face à face de profil) ; caméra `d` 3,9-4,3, lentille 35,
  el 8-13, `cible` à z 1,1-1,2 (pieds au-dessus de 82 % de la hauteur). Plongée d'ouverture : el 36.
- Foule de 6 en cercle de rayon 1,5 : `d` 6,3-6,8, lentille 30, `cible` à z 1,85 (le haut du cadre
  reste au déluge) ; le déluge en remplit 80 à 120 dans le cadre (compte écrit dans le journal :
  `DELUGE : bulles dans le cadre`).
- Bulles lisibles : `taille_texte` 0,1 jusqu'à `d` 3,7 et 0,115 jusqu'à `d` 4,4 (au-delà, `echelle`
  1,3). Un vol dure au moins 0,8 s (0,95 s pour plus de 15 caractères) : rapide au départ et à
  l'arrivée, lent au sommet de l'arc, où le texte est net malgré le flou de mouvement.
- Une pile `reste` de 5 bulles monte à z 2,7 au-dessus du destinataire ; les bulles suivantes montent
  près de l'expéditeur puis glissent sous la pile (une par temps à 105 BPM, ça tient).
- Téléphone : `hauteur` 1,7 et position au fond du cercle ; pendant l'aspiration, caméra de trois
  quarts (az -25 à -35, el 12-16), puis plan final de face plus haut et plus serré (el 16-17, `d` 3,
  lentille 40) : le premier rang sort du cadre, deux personnages encadrent l'écran.
- Une bulle du déluge qui serait figée à moins de 2,6 de l'objectif part plus tôt (elle a déjà
  dépassé la caméra quand le gel commence) : le cadre gelé n'est jamais bouché.
- Les poses `tape` et `bonnet` sont réglées pour une caméra au-dessus des têtes : visage visible.

### Les autres gabarits
D'autres gabarits sont dans `outils/blender/gabarits/` (décors, jauges, scènes de personnages) : avant de
t'en servir, lis leur docstring et leur `DEFAUTS` en tête de fichier, et commence par `--images` pour voir ce qu'ils
font.

### Fichiers annexes
Un gabarit peut écrire un JSON avec `C.ecrire_annexe(ctx, "nom.json", donnees)` ; `rendu.py` le
recopie en `<nom du rendu>_nom.json` dans `--sortie` (aussi en mode `--images`).

### Musique libre calée sur un son tendance
`python -X utf8 outils/caler_musique.py plan.json` : assemble une piste libre déjà étirée au
tempo (ffmpeg `rubberband`) sur la grille du son tendance (segments par mesures, fondus de 12 ms,
passe-bas optionnel qui s'ouvre jusqu'au drop), puis la normalise (-14 LUFS, crête réglable).

## Écrire un nouveau gabarit

Copie la structure d'un gabarit existant ; tout le savoir-faire est dans `commun.py` :

```python
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C

DEFAUTS = {"texte": "Bonjour", "accent": "#7C5CFF", "duree": 4.0, "graine": 3}

def construire(ctx):                      # ctx.p = paramètres, ctx.n = nb d'images, ctx.f(s) = image à s secondes
    acc = C.couleur(ctx.p["accent"]); ctx.accent = acc
    C.monde(ctx, fond="etoile", accent=acc)              # fond caméra + studio de reflets
    cam, vise = C.camera(ctx, (0, -8, 0), (0, 0, 0), 50)  # la caméra regarde +Y, Z est la verticale
    vw, vh = C.taille_visible(ctx, 8, 50)                 # largeur et hauteur du cadre à 8 unités
    info = C.titre_3d(ctx, ctx.p["texte"], 0.8 * vw, 0.2 * vh, (0, 0, 0))
    C.animer_lettres(ctx, info, debut=ctx.f(0.3))
    C.anim(cam, "location", [(1, (0, -9, 0.3), "sine_inout"), (ctx.n, (0, -8, 0))])
    C.eclairage_studio(ctx, echelle=2.0)
    if not ctx.alpha:
        C.etoiles(ctx); C.halo(ctx, (0, 5, 0), rayon=vw)
    C.compositeur(ctx, bloom=0.6)

if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
```

Boîte à outils de `commun.py` :
- Temps et mouvement : `ctx.f(sec)`, `ctx.t(fraction)`, `anim(cible, "prop", [(image, valeur, "expo_out"), ...])`
  (l'ease d'une clé vaut jusqu'à la clé suivante : `sine_inout`, `expo_out`, `back_out`, `quart_out`,
  `lineaire`, `constant`), `cuire(cible, "prop", fonction(image), f0, f1)` (une clé par image),
  `ease(t, nom)` en Python, `derive(objet, force)` (flottement organique).
- Scène : `monde`, `camera` (flou de profondeur `flou=2.8`), `lumiere`, `eclairage_studio` (clé,
  deux contre-jours colorés, remplissage, dessus), `etoiles` (vraie 3D, parallaxe), `halo`,
  `poussieres`, `fond_orbes`, `sol`, `compositeur` (bloom Glare, vignette, alpha).
- Matières : `mat_chrome`, `mat_metal`, `mat_plastique`, `mat_verre`, `mat_verre_noir`,
  `mat_emission`, `mat_texte_emissif` (renvoie la prise « Fondu » à animer), `mat_image`
  (capture ou vidéo, recadrage sans étirement), `ajouter_fondu(materiau)`.
- Objets : `texte`, `titre_3d` + `animer_lettres`, `sous_titre_3d`, `lettres` (un objet par
  caractère, crénage gardé), `limiter_texte` (coupe avec « … »), `plaque_arrondie`,
  `surface_arrondie` (UV exactes), `cylindre`, `boite_arrondie`, `telephone(ctx, ecran, couleur)`.
- Lumière qui dessine : `trainee(ctx, points, couleur, debut, fin, residuel=, tete=, etincelles_n=)`,
  `etincelles`, `catmull_rom` (courbe lisse par des points), `rectangle_arrondi`,
  `splines_en_polylignes` (texte ou SVG vers points).
- Centaines d'objets en mouvement (bulles, notes) : `Phases(ctx, ordre, durees)` (temps global,
  `ph.fr(t)`, `ph.t(fr)`, `ph.images()`), `cles_par_image(cible, "location", valeurs, f0)` (une clé
  par image posée en bloc : 300 objets en moins d'une seconde), `Trajet(depart).puis(t, regime,
  raccord=)` (régimes enchaînés par des courbes de Hermite : position et vitesse continues),
  `spirale_aspiration(repere, depart, t0, t1, tours=, arrivee=)` (vortex vers un écran),
  `trainee_trajet(ctx, position(fr), f0, f1, couleur, longueur=)` (traînée qui suit n'importe
  quelle trajectoire), `parcours_camera([(t, az, el, d, cible, ease)...])`, `orientation_face`,
  `quaternions_continus`.
- Écran et effets : `ecran_effets(tel, lueur, mode="fondu"|"rideau")` (lueur avant la capture,
  prise « Revelation » à animer), `pulsation_ecran(ctx, tel, image, couleur)` (contour de l'écran
  qui s'élargit), `onde` (anneau), `texte_en_maillage`, `contour_en_maillage` (contour 2D extrudé
  et biseauté), `ajouter_maillage`, `points_sur_faces` (cibles sur les lettres d'un titre).

Pièges de Blender 5.2 déjà réglés dans `commun.py` (à connaître si tu écris du bpy à la main) :
le compositeur est un groupe de nœuds (`scene.compositing_node_group` + sortie de groupe) ; les
réglages du Glare sont des prises (`inputs["Type"].default_value = "Bloom"`) ; les f-courbes
passent par les emplacements d'action (`commun.fcurves`) ; le moteur s'appelle `BLENDER_EEVEE` ;
les looks AgX s'écrivent "AgX - Medium High Contrast" ; avec un texte en boîte, aligne en
`TOP_BASELINE` (la ligne de base est à l'origine) ; les UV d'une courbe biseautée suivent la partie
visible (0 = queue, 1 = tête).

## Règles de qualité (apprises en itérant)

- Couleur : AgX délave les captures d'écran (blancs gris, couleurs ternes). Tout plan qui montre
  une vraie interface passe en `"vue": "Khronos PBR Neutral"` (défaut de telephone_hero,
  trainees_lumiere, notifications_verre). AgX reste pour les titres chromés (lueurs plus chaudes).
- Le chrome n'existe que par ce qu'il reflète : jamais de chrome sur un monde noir. `monde()`
  sépare le fond vu par la caméra (étoiles) et un studio de reflets (ciel, sol teinté, ligne
  d'horizon, bandes obliques qui glissent quand la caméra bouge).
- Éclairage : toujours deux contre-jours colorés (accent et accent2) pour détacher les bords ;
  un reflet qui traverse le sujet aux deux tiers du plan donne la touche « pub ». Garde son
  énergie basse (45 W devant un téléphone, 110 W sur un titre) : au-delà, un point blanc éclate dans le bloom.
- Bloom : seuil 0,9 pour les titres et traînées, 1,25 à 1,4 dès qu'il y a un écran ou du texte
  d'interface, sinon tout le blanc de l'écran bave.
- Texte : jamais coupé. Les gabarits mettent le titre à l'échelle dans le cadre de la position
  de caméra la plus proche ; en 9:16 garde le contenu important entre 10 % et 82 % de la hauteur
  (les interfaces TikTok et Reels couvrent le bas). Sous-titre lisible sur téléphone : capitales
  d'au moins 2 % de la hauteur de l'image.
- Écran : jamais étiré. `mat_image` recadre (« cover ») en gardant le haut de la capture.
- Mouvement : un plan ne reste jamais figé (dérive de caméra, rotation lente) ; entrées en
  `expo_out`, `quart_out` ou `back_out`, jamais linéaires. Une rotation d'entrée en `expo_out` est
  finie avant d'avoir été vue : prends `quart_out` sur 2 s pour qu'on voie le dos du téléphone.
- Poussières et étoiles : peu et petites. Avec le flou de profondeur, une particule proche de la
  caméra devient une grosse tache blanche.
- Un sol sur fond dégradé : petit (rayon 2,4), sombre, fondu radial, sinon il dessine un horizon gris.
- Notifications : textes émissifs (pas éclairés) pour rester nets ; titre sur une ligne, texte
  sur deux, coupés avec « … ».
- Des centaines d'objets : trajectoires calculées en Python puis `cles_par_image` (jamais
  `keyframe_insert` en boucle, jamais de simulation à cache). Tous les tirages au hasard doivent
  être faits quoi qu'il arrive (pas seulement si l'objet touche la fenêtre rendue), sinon un plan
  découpé avec `phases` ne ressemble plus au rendu complet.
- Galaxie, anneau, tornade : tirer la place de chaque objet uniformément sur l'anneau puis
  envoyer son jet vers cette place. Déduire la place de la direction du jet regroupe tout d'un
  seul côté (vérifié : 114 bulles sur 300 dans le même secteur).
- Couleurs vives sous « Khronos PBR Neutral » : base assombrie, émission faible (0,2), monde à
  `eclairage` 0,6 ; sinon le violet devient lavande et le cyan menthe pastel.
- Un objet devant un téléphone se reflète dans sa vitre (fantôme du titre). Les reflets en
  espace écran d'EEVEE ignorent `visible_glossy` : passer `scene.eevee.ray_tracing_method` à
  "PROBE" (le chrome garde ses reflets du studio, même temps de rendu). Une lumière ponctuelle
  devant un écran brillant dessine un disque : `specular=0`.
- Une émission qui s'éteint devient noire et opaque : mélanger avec du transparent (fait dans
  `pulsation_ecran`). Un anneau rond qui s'élargit fait « portail » bon marché : préférer la
  pulsation du contour de l'écran.
- Vortex vu de face = nuage illisible : passer la caméra de trois quarts pendant l'aspiration,
  faire rapetisser les objets en approchant, et revenir de face pour l'écran allumé.
- Contenus : captures réelles uniquement, sans clé, e-mail, nom réel ni visage (remplace les avatars
  d'une capture par des pastilles de couleur avant de la poser sur l'écran). Aucun chiffre inventé
  dans une notification. Jamais de tiret cadratin ni demi-cadratin dans un texte affiché.

## Livrer un plan alpha pour HyperFrames

1. Rends avec `--alpha` (fond, halos, étoiles et sol retirés ; lueur et bloom gardés dans l'alpha) :
   `python -X utf8 outils/blender/rendu.py titre_chrome --params t.json --sortie contenu/projets/<slug>/montage/blender --alpha`
2. Dans la composition HyperFrames, utilise le `.webm` (VP9 + alpha) dans un `<video>` placé au-dessus
   des autres pistes (règles de `/hyperframes-core` pour la lecture des médias). Vérifie le rendu :
   si la transparence saute dans Chromium, repasse par la séquence PNG (`--garder-images`) et
   incruste en post avec ffmpeg :
   `ffmpeg -i base.mp4 -framerate 30 -i _images_<nom>/f_%04d.png -filter_complex "[0][1]overlay=0:0:format=auto" -c:v libx264 -crf 16 -pix_fmt yuv420p sortie.mp4`
3. Le `.mov` ProRes 4444 sert aux monteurs (Premiere, Resolve, CapCut PC).
4. Contrôle : `<nom>_sur_noir.mp4` + planche.

## Piloter Blender en direct (facultatif, pour filmer les coulisses)

Avec un serveur MCP pour Blender (un add-on Blender qui ouvre un serveur local, déclaré dans `.mcp.json`), Claude peut
modifier une scène en direct pendant que tu filmes ton écran. Rien n'est installé par défaut : installe-le seulement si
tu en as besoin, depuis sa source officielle. Pour un tournage : `rendu.py ... --blend` enregistre la scène d'un
gabarit ; ouvre ce `.blend` dans Blender et fais-la modifier en direct. Les rendus de `rendu.py` ne chargent jamais
d'add-on (`--factory-startup`).
