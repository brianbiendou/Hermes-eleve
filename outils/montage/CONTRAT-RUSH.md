# Contrat « Voir le rush » (Studio)

Sur chaque vidéo du Studio, un demi-panneau montre la vidéo, la liste des actions
horodatées et une timeline par pistes (Vidéo, Motion, Texte, Bruits, Musique). Tu retires toi-même des éléments puis
clique « Rendu » (refait la vidéo sans IA) ou « Demander à l'IA ». Disponible seulement tant que `montage/` existe
(avant la programmation : l'archiveur le supprime ensuite).

Trois zones : les outils de montage (ce dossier), le serveur (`server/`), l'interface (`web/src/`). Ce fichier est la
seule référence commune : un changement de format se documente ici d'abord.

Tous les chemins des JSON sont relatifs au dossier du projet (`contenu/projets/<slug>/`). Tous les temps sont en
secondes. Les JSON sont écrits en UTF-8, d'un coup (fichier temporaire puis renommage) : on ne lit jamais un fichier à
moitié écrit.

## 1. `montage/timeline.json` (écrit par `timeline.py`)

```
{ "version": 1, "slug", "video": "versions/vN.mp4", "duree": s, "fps",
  "pistes": { "video": [El], "motion": [El], "texte": [El], "bruits": [El], "musique": [El] },
  "actions": [ { "t": s, "texte": "…", "element": "<id>" } ],
  "mots": [ { "i", "mot", "debut", "fin" } ],          // temps de la vidéo finale
  "genereLe" }
El = { "id": "<stable>", "debut": s, "fin": s, "label": "…", "source"?: { "fichier", "debut", "fin" } (rush),
       "retirable": true|false, "raison"? }
```

- `video` est la dernière version livrée, `duree` et `fps` sont les siens (ffprobe). Tous les temps des pistes, des
  actions et des mots sont ceux de cette vidéo.
- `mots` vient de `versions/vN.mots.json` ; `i` est l'indice dans ce fichier (0, 1, 2…).
- `El.id` est stable : même composition, mêmes id (attribut `data-id`, sinon `id` HTML, sinon un id calculé). Un id
  vient toujours de la composition d'origine, même après un ou plusieurs « Rendu » (voir `retouches.json`).
- `El.label` : français lisible (« Logo GitHub », « Sous-titre « TA PROCHAINE » », « Transition fouettée »), jamais de
  tiret cadratin ni demi-cadratin. Pris dans `data-label` quand la composition le donne.
- `El.source` (piste vidéo, morceaux du rush) : `{ "fichier": "montage/source.mp4", "debut", "fin" }`, la plage du rush
  d'origine gardée dans ce morceau.
- `retirable: false` s'accompagne toujours d'une `raison` (« c'est la caméra de toute la vidéo : retire plutôt des
  morceaux du rush ou des mots »). L'interface grise ces éléments.
- `actions` : les moments marquants dans l'ordre (« Fait claquer « GRATUITEMENT » pile sur « gratuitement » »,
  « Glitch », « Bruitage pop »), `element` = l'id de l'El concerné. Le texte ne contient pas l'heure : l'interface
  affiche `t` (« 0,6 s »).

Champs facultatifs ajoutés (07/11/2026), à ignorer si l'on n'en a pas besoin :
- en tête : `"composition"` (la composition lue, relative au projet), `"avertissements": ["…"]` (ce qui ne colle pas,
  à afficher en petit), `"empreinte"` (sert à `timeline.py` pour savoir s'il est à jour), `"base": { "video", "duree",
  "coupes": [[a, b]…], "retires": n }` quand des « Rendu » ont déjà été appliqués (voir 3), `"son": "stems" |
  "composition" | "video"` (d'où vient le son au prochain rendu).
- dans un El : `"genre"` = `rush` | `camera` | `voix` | `scene` | `element` | `effet` | `sous-titre` | `texte` |
  `bruitage` | `musique` | `inconnu` (pour l'icône), `"parent"` (id de la scène qui contient l'élément).

Ce que fait le retrait de chaque genre au rendu :
| genre | retrait |
| --- | --- |
| `rush`, `voix` | la plage est coupée de la vidéo, tout ce qui suit avance d'autant (image, sous-titres, sons) |
| `scene`, `element`, `sous-titre`, `texte` | l'élément est masqué dans une copie de la composition (CSS `opacity:0 !important`) |
| `effet` | les appels GSAP de l'effet (punch-in, secousse, glitch, transition…) sont retirés de la copie |
| `bruitage` | l'événement sonore n'est pas mixé (ou le clip `<audio>` est coupé dans la copie) |
| `musique` | mixage sans la musique de fond |
| `camera`, `inconnu` | jamais retirables |

Mots retirés (`retraits.mots`) : chaque suite de mots consécutifs devient une coupe. Chaque bord se place dans le creux
d'énergie de la voix (la voix seule du kit si elle existe, sinon le son de la version) à 80 ms au plus de la frontière
donnée par Whisper, sans entrer dans la moitié d'un mot voisin, puis sur la plus silencieuse des deux images qui
l'encadrent (image et son sont coupés aux mêmes instants : la synchro ne dérive pas). Retirer le premier mot coupe depuis
0, retirer le dernier coupe jusqu'à la fin. Limite : une liaison (« directemen‿t‿un ») appartient aux deux mots, son
« t » peut rester.

## 2. `montage/retraits.json` (écrit par le serveur)

```
{ "elements": ["<id>"…], "mots": [i…], "majLe" }
```
- `elements` : ids d'El de `timeline.json` (tous `retirable: true`). `mots` : indices `i` de `timeline.mots`.
- Un id inconnu ou non retirable fait échouer `rerendre.py` (code 2) : la timeline est périmée, on relance
  `timeline.py`.
- Après un rendu `final` livré, `rerendre.py` vide ce fichier (`{ "elements": [], "mots": [], "majLe", "appliqueDans":
  "vN" }`) : ses indices de mots ne valent plus pour la nouvelle version.

## 3. `montage/retouches.json` (écrit par `rerendre.py --qualite final`)

La composition d'origine n'est jamais modifiée. Chaque « Rendu » final s'ajoute à ce fichier, cumulatif :
```
{ "version": 1,
  "base": { "composition": "montage/v1/hyperframes/index.html", "empreinte": "<sha1 de la composition>",
            "video": "versions/v1.mp4", "duree": s },
  "video": "versions/v3.mp4",                  // la version produite par le dernier Rendu
  "elements": ["<id>"…],                       // tous les éléments retirés depuis la base
  "coupes": [[a, b]…],                         // toutes les plages coupées, en temps de la composition d'origine
  "bruits": ["<id>"…], "sansMusique": false,
  "historique": [ { "version": "v2", "depuis": "v1", "elements": […], "mots": ["texte des mots retirés"…],
                    "coupes": [[a, b]…], "le": "ISO" } ] }
```
- `timeline.py` ne l'applique que si `empreinte` est celle de la composition actuelle et si `video` est la dernière
  version livrée. Sinon il l'ignore et le signale dans `avertissements`.
- **Pour `/revue` et `/montage`** : une composition réécrite après un « Rendu » doit reprendre ce qu'il a retiré
  (éléments masqués dans `gen.py`, coupes dans `EXCLU` ou `coupes`), puis supprimer `retouches.json` (la nouvelle
  composition devient la base).

## 4. Les commandes

### `python -X utf8 outils/montage/timeline.py <slug> [--forcer]`
- Écrit `montage/timeline.json`, sort 0 (et affiche « timeline.json écrit … » ou « timeline.json déjà à jour »).
  Sans `--forcer`, ne réécrit pas un fichier dont l'empreinte des entrées n'a pas changé.
- Code 2 et un message sur la sortie d'erreur : projet introuvable, `montage/` absent, aucune version livrée, aucune
  composition HyperFrames lisible.
- Léger (lecture de fichiers, ffprobe) : pas besoin de `rendu_seul.py`.
- `--sortie <fichier>` écrit ailleurs (essais), `--composition <index.html>` lit une autre composition (essais).

### `python -X utf8 outils/rendu_seul.py -- python -X utf8 outils/montage/rerendre.py <slug> --qualite apercu|final [--suivi <état.json>]`
- Lit `timeline.json` (reconstruit en mémoire, mêmes ids) et `retraits.json`, puis :
  - `apercu` : 1080p rapide → `montage/rendus/apercu.mp4` (remplacé d'un coup). Rien d'autre ne change.
  - `final` : rendu comme le montage d'origine (4K si la version actuelle l'est, H.264 high CRF 18, AAC 192 k,
    `+faststart`), contrôle (durée attendue à 0,1 s près, définition, environ -14 LUFS, crête sous -1 dBTP), puis
    livraison comme `/montage` section 6 : `versions/v(N+1).mp4`, `versions/v(N+1).mots.json` (+ `.txt`), lien
    physique `livraison/<slug>-v(N+1).mp4`, `montage/rendus/v(N+1)-sans-musique.mp4` si le son vient des pistes
    séparées, `retouches.json` complété, `retraits.json` vidé, `timeline.json` réécrit pour v(N+1). Seulement ensuite,
    l'ancienne version (`versions/vN.mp4`, `vN.mots.json`, `vN.txt`, `vN-1080.mp4`) et son lien `livraison/<slug>-vN.mp4`
    sont supprimés. Le dossier `publication/` n'est jamais touché.
- `v(N+1).mots.json` : les mots de vN sans les mots coupés, temps recalés (le texte corrigé de vN est gardé). Une
  transcription Whisper de contrôle va dans `montage/rendus/retouche/` (désactivée par `HERMES_WHISPER=0`).
- Rien ne touche aux fichiers d'origine avant le contrôle du rendu final : la composition est rendue depuis une copie
  (liens physiques) dans `montage/rendus/retouche/hyperframes/`.
- Un seul rendu lourd sur le PC : lancé hors de `rendu_seul.py`, `rerendre.py` prend lui-même le verrou de
  `rendu_seul.py` pour toute sa durée, en priorité basse (HyperFrames `--workers 3`, ffmpeg `-threads 4`).
- Sortie : la dernière ligne de la sortie standard est un JSON (le même part dans `suivi.mjs fini`) :
  `{"ok": true, "slug", "qualite": "apercu", "apercu": "projets/<slug>/montage/rendus/apercu.mp4", "fichier":
  "montage/rendus/apercu.mp4", "duree": 27.4, "coupes": 2, "masques": 1, "bruits": 0, "sansMusique": false}` ou, en
  final, `{"ok": true, "slug", "qualite": "final", "version": "v2", "fichier": "versions/v2.mp4", "duree", "ancienne": "v1", …}`.
  En échec : `{"ok": false, "erreur": "…"}` (et `suivi.mjs erreur`).
- Codes : 0 fini ; 2 demande impossible (montage absent, id inconnu ou non retirable, rien à retirer en final, vidéo
  trop courte) ; 1 panne technique (ffmpeg, HyperFrames, contrôle raté : les originaux sont intacts).
- `--suivi donnees/travaux/<id>.json` : `node outils/suivi.mjs` à chaque étape, ids `preparer`, `rendu`, `son`,
  `assemblage`, `controle`, `livraison` (les deux derniers en final), puis `fini '<le JSON de sortie>'` ou
  `erreur "<message>"`. Une étape absente de l'état devient un simple `message`.

## 5. Ce que lit `timeline.py`
- La composition : `montage/vN/hyperframes/index.html` de la dernière version, sinon la plus récente de
  `montage/v*/hyperframes/` et `montage/hyperframes/` (celle de `retouches.json` si elle s'applique), et ses
  sous-compositions (`data-composition-src`, un niveau).
- **En priorité** les attributs posés par `gen.py` (convention du 07/11/2026, voir `kit-montage/LISEZMOI.md`) :
  `data-piste` (`video|motion|texte|bruits|musique`), `data-id`, `data-label`, sur chaque clip et sur les éléments
  animés importants. Sans eux, il devine : `section.scene` = scène, `.cap` = sous-titre, la vidéo de la forme ou du
  panneau = caméra, un élément animé par GSAP dans une scène = élément (texte s'il n'a que du texte), une cible
  animée hors scène = effet (familles connues du kit : `#punch`, `#cam`, `#whip`, `#flash`, `#sl`, `#on*`, `#ec*`,
  `#stage`/`#glr`/`#glc`/`.bord`/`#tranche`, `#formew`) ; le reste va sur la piste la plus proche, non retirable.
- Le script GSAP : appels `tl.set|to|from|fromTo("<sélecteur>", …, <temps>)` et aides `trace`, `taper`, `compteur`,
  `etapes` (paramètres lus dans leur définition), avec des temps écrits en clair (c'est ce que produit `gen.py`).
- Les coupes du rush : `coupes-vN.json` (`segments`) du dossier de la composition, sinon
  `montage/nettoyage/coupes-nettoyage.json` (`coupes`), sinon `montage/coupes.json`, avec leur `vitesse`.
- Le son : `sons.json` (`bruitages: [[t, fichier]…]`, `etiquettes` et `musique` facultatifs), `mixer.py` (la musique
  de fond, un `.wav` de `contenu/styles/<style ou pôle du projet>/assets/sons/musiques/`, et la voix `voix-vN.wav`
  qu'il mélange), ou les `<audio>` de la composition.

## 6. Variables d'environnement (tests et outils)
`HERMES_CONTENU` (dossier `contenu/`), `HERMES_DONNEES` (pour `suivi.mjs`), `HERMES_LIVRAISON` (dossier `livraison/`,
par défaut à côté de `contenu/`), `HERMES_HYPERFRAMES` (commande de rendu en JSON, par défaut `["npx", "hyperframes"]`),
`HERMES_WHISPER=0` (pas de transcription de contrôle), `RENDU_SEUL_ACTIF` (posé par `rendu_seul.py`).
