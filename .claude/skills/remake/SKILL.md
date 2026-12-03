---
name: remake
description: Refait une vidéo qui a percé (outlier de ta veille TikTok, Instagram, YouTube Shorts, ou n'importe quel lien) pour ta marque - récupère vues et ratio, regarde la vidéo image par image, explique pourquoi elle a marché, relève sa grammaire de montage (zooms, coupes, sous-titres, mouvements) pour que /montage refasse le même style, puis écrit ton script : le même fond (même sujet, mêmes faits, même ordre, même durée), redit avec tes mots, aucune phrase reprise mot pour mot, et une seule invitation à la fin. Crée le projet et donne le lien du Recorder. Utiliser pour « /remake <url> [marque] », « refais cette vidéo », le bouton Refaire de la page Réseaux > <réseau> > Inspirations.
---

# /remake <url> [marque]

**Objectif principal : convertir** (`contenu/CONVERSION.md`). La fidélité au fond de l'original reste la règle ; la
conversion se joue sur ce qu'on adapte de toute façon : l'appel à l'action de fin (celui du créateur est faux dans la
bouche de l'élève), la légende et le commentaire épinglé.

Le bouton **Refaire** de Hermes (Réseaux > réseau > Inspirations) lance `/remake <url> <marque>` en arrière-plan
(section 7 bis). `marque` = l'id d'une marque de `contenu/poles.json` (par défaut la première, `moi`) : c'est le `pole`
du projet. Lis sa `niche` (public, sujets, ce qu'elle vend) avant d'écrire.
On reprend d'une vidéo qui a marché **son fond** (même sujet, mêmes faits, même ordre, même durée), redit avec les mots
de l'élève, jamais ses phrases mot pour mot (section 5), et son **style de montage** (zooms, coupes, cadrage,
sous-titres, textes, transitions), jamais ses images, son interface ni sa marque.
Durée cible de la session : 10 à 15 min. Tout ce qui suit est gratuit (yt-dlp, outils locaux).

## 1. Retrouver la vidéo
- Réseau d'après l'URL : `tiktok.com` → `tiktok`, `instagram.com` → `instagram`, `youtube.com/shorts` ou `youtu.be` →
  `youtube`. Normalise l'URL (sans paramètres).
- Lis `donnees/veille/<réseau>/publications.json` (ou l'API
  `http://127.0.0.1:4900/api/reseaux/<réseau>/veille?marque=<id>`, qui recalcule ratio, outlier et sujet) : si la vidéo
  y est, tu as déjà vues, likes, commentaires, partages, date, `ratio` (vues / médiane du compte), `outlier`, légende. La
  médiane du compte est dans `donnees/veille/<réseau>/comptes.json`.
- Sinon : `yt-dlp -J "<url>"` (titre, description, vues si dispo, durée, compte). Pour la médiane d'un compte inconnu :
  `yt-dlp --flat-playlist -I 1:15 -J "<url du compte>"`, médiane des vues des vidéos de moins de 90 jours (au moins 3,
  sinon pas de ratio).
- **Aucun chiffre inventé** : si les vues ou la médiane manquent, écris « inconnu », pas une estimation.

## 2. Vérifier qu'il n'existe pas déjà
- La veille : champ `scripte` déjà rempli → dis-le, donne le lien du projet existant et arrête-toi sauf demande
  contraire. Le bouton Refaire ne te relance jamais pour une vidéo déjà scriptée ; si `scripte` pointe vers un projet
  qui n'existe plus sur le disque, refais-le normalement.
- Cherche aussi dans `contenu/projets/*/projet.json` (champ `remake.url`) et `contenu/idees/*.json` (`sources[].url`) le
  même lien ou le même sujet ; un sujet très proche déjà scripté → propose `/script <slug>` plutôt qu'un doublon.

## 3. Regarder la vidéo
- Télécharge : `yt-dlp -o "contenu/veille/remake/<code>/video.%(ext)s" "<url>"` (Instagram refuse parfois : réessaie
  avec `--cookies-from-browser chrome`, sinon dis-le et finis par `erreur`).
- Planches 2 images par seconde : `python -X utf8 outils/planches.py <video> contenu/veille/remake/<code>/planches --ips 2`.
- Transcription mot à mot : `python -X utf8 outils/transcrire.py <video> --sortie contenu/veille/remake/<code>/mots.json --modele medium`.
- Un sous-agent (lecture et analyse seulement) lit les planches et la transcription et rend, seconde par seconde : ce
  qu'on voit, le texte à l'écran (recopié tel quel), la phrase dite, les changements de plan, le moment de la preuve,
  l'appel à l'action.
- Demande-lui aussi la **grammaire de montage** : cadrage, chaque zoom avant ou arrière (instant, durée, ampleur, coup
  sec ou progressif), mouvements de caméra et du corps, durée moyenne d'un plan, coupes sautées, sous-titres (position,
  taille, casse, couleur, mot surligné, animation), textes et titres à l'écran, illustrations (moment, durée, entrée et
  sortie), transitions, effets, musique et bruitages, carte de fin.

## 4. Écrire l'analyse « Pourquoi cette vidéo a marché »
Dans `contenu/veille/remake/<code>/analyse.md` :
- chiffres réels : vues, âge, ratio vs médiane du compte (« x12,4 la médiane de @compte »), likes, commentaires ;
- **le hook** des 3 premières secondes (image + phrase + texte à l'écran) et pourquoi il arrête le pouce ;
- **la structure** temps par temps (hook, promesse, preuve, retournement, appel à l'action) avec les secondes ;
- ce qu'on garde (mécanique et style de montage) et ce qu'on ne copie surtout pas (ses images, son interface, sa marque,
  ses phrases).

## 4 bis. Écrire le style de la référence (`contenu/projets/<slug>/reference.md`, une fois le slug choisi à l'étape 6)
La fiche que `/montage` suivra pour refaire **le même style de montage**. Sections :
- `## Format` : cadrage, ratio, durée, nombre de plans, durée moyenne d'un plan.
- `## Seconde par seconde` : tableau `| t (s) | Phrase | Cadrage et mouvement | Zoom | Texte à l'écran | Illustration | Transition |`.
- `## Sous-titres` : position, police libre la plus proche, taille, casse, couleurs, mot surligné, animation.
- `## Signature` : les 3 à 5 effets qui font le style (ex. « coup de zoom à 115 % sur chaque mot clé »).
- `## Son` : musique (style, tempo approximatif, moment fort), bruitages.
- `## Jeu face caméra` : pour chaque phrase, ce que l'élève fait devant la caméra (regarde l'objectif, baisse la tête,
  se rapproche, montre l'écran…).
Garde la vidéo et les planches dans `contenu/projets/<slug>/montage/reference/` (hors git) : `/montage` les regarde.

## 5. Écrire le script : le même fond, avec les mots de l'élève
- **Le fond, identique** : même sujet, mêmes faits, mêmes noms, mêmes chiffres, même ordre des idées, même chute, même
  durée (le même nombre de mots, à 10 % près). On ne transpose pas le sujet vers les produits de l'élève.
- **La forme, la sienne** : aucune phrase reprise de l'original, pas même le hook. Chaque idée est redite autrement,
  comme l'élève la raconterait à un ami après avoir vu la vidéo. Garde le rythme (une liste reste une liste), pas les mots.
- **Le hook** : le même ressort que l'original (même promesse, même surprise, même tension), dit avec d'autres mots. Le
  texte à l'écran se reformule aussi.
- **Test avant d'écrire le fichier** : compare chaque ligne à la transcription. Aucune suite de plus de cinq mots
  identique à l'original (hors noms propres, chiffres et noms de fichiers à l'écran). Une ligne qui échoue se réécrit.
- **Le ton** : tutoiement, phrases courtes faites pour être dites, du concret, rien de littéraire ni de « marketing ».
- **Ce qui serait faux dans la bouche de l'élève** se remplace au plus près, et se note dans « Ce qui change » : une
  anecdote personnelle du créateur, sa présentation, son adresse ou son lien, son produit. Quand le format s'y prête
  (outil, méthode, gain ; pas un format-concept, un sketch ni une vidéo pour rire), applique la méthode « douleur,
  bascule, rêve, invitation » de `.claude/skills/reecrire/SKILL.md`.
- **Corrige la transcription** : Whisper se trompe sur les noms propres. Recoupe avec le texte à l'écran des planches.
- **Chiffres** : ceux de l'original, tels quels, vérifiés sur les planches ou la source. Ils vont dans « Sources » et
  « À vérifier ». Aucun chiffre ajouté.
- **Visuels** : les mêmes plans que l'original, au même moment, d'après « Seconde par seconde ». Le même sujet à
  l'écran (la vraie page de l'outil ou de l'article dont parle la vidéo, capturée par
  `outils/visuels/capture_web.mjs`), avec le visage et les écrans de l'élève. Jamais les images, l'interface ni la vidéo
  du créateur.
- Aucun tiret cadratin ni demi-cadratin.

### 5 bis. L'invitation : une seule, à la fin, et qui donne envie
- **Rien au milieu** : pas de « c'est dans ma bio » planté au milieu du texte, jamais d'« abonne-toi » au milieu.
- **Une seule invitation, à la fin**, à la place de l'appel à l'action du créateur : une ou deux phrases courtes qui
  découlent de ce qu'on vient de voir (s'abonner pour la suite, le lien en bio, une question à commenter). Varie d'une
  vidéo à l'autre.
- Si l'original finit par « Commente MOT » : l'élève peut garder ce moment s'il a lui-même un moyen d'envoyer quelque
  chose à ceux qui commentent (réponse à la main ou son propre outil de messages) ; sinon remplace-le par une question
  à commenter ou le lien en bio. Note ce choix dans « Correspondance avec l'original » (« appel de fin »).
- La légende finit par une ligne simple qui répète l'invitation. Si un mot est dit, il va dans `projet.json` (`"mot"`).

Format de `script.md` (celui de `/script`, avec trois sections en plus) :
```
# <Titre de travail>

## Hook
- À l'écran : …
- Texte écran : « … »
- Note : 9/10. Hooks de rechange (pour republier) : 1) … (8/10) 2) … (8/10)

## Texte à dire
(une phrase par ligne, même ordre des idées que l'original, aucune phrase reprise mot pour mot)

## Visuels
1. (ligne 1) …

## Légende
…

## Pourquoi l'original a marché
Lien, @compte, vues, ratio, hook, structure (résumé de analyse.md).

## Correspondance avec l'original
| # | Original (s) | Phrase originale | Ma phrase | Ce qui change |
(« Ce qui change » : « redite autrement » partout ; « changée » pour une phrase qui serait fausse ; « appel de fin ».)

## À vérifier avant de tourner
- chaque affirmation que l'élève doit pouvoir prouver à l'écran
- les captures ou rushes à préparer (sa vraie interface, jamais celle du créateur)

## Sources
- la vidéo d'origine, analyse.md, chaque fait cité
```

## 6. Créer le projet
- Slug : titre slugifié (minuscules, tirets, sans accents) ; si `contenu/projets/<slug>/` existe, ajoute `-2`.
- Crée `contenu/projets/<slug>/` avec `rushes/`, `versions/`, `revues/`, `publication/`, `montage/reference/`, puis
  `projet.json` :
  `{ "titre", "pole": "<marque>", "type": "reseaux", "serie": null, "format": "vertical", "statut": "tournage", "hook": "<hook retenu>", "idee": null, "creeLe": "AAAA-MM-JJ", "remake": { "url": "<url>", "reseau": "<réseau>", "compte": "<@compte>", "vues": <nombre ou null>, "ratio": <nombre ou null>, "style": "reference.md" } }`
- Écris `script.md` au format ci-dessus et `reference.md` (étape 4 bis), en UTF-8. Le téléprompteur lit uniquement
  `## Texte à dire`.
- Marque la vidéo comme scriptée : ajoute `"<id de la vidéo>": "<slug>"` dans `donnees/veille/<réseau>/scriptes.json`
  (`{ "ids": { … } }`, JSON valide, crée le fichier s'il manque ; relis-le juste avant de l'écrire). Le relevé ne touche
  jamais ce fichier. Une vidéo absente de la veille : rien à marquer.
- Déplace `video.*` et `planches/` dans `contenu/projets/<slug>/montage/reference/` ; garde `analyse.md`, `mots.json`,
  `brut/` dans `contenu/veille/remake/<code>/`.

## 7 bis. Lancé par le bouton Refaire (en arrière-plan)
Le bouton lance ce skill par `claude -p`, sans terminal : l'élève suit l'avancement dans une fenêtre de Hermes.
Les consignes de suivi sont à la fin de la demande (`node outils/suivi.mjs … etape <id>`, étapes `video`, `regarder`,
`analyser`, `script`, `projet`). Personne ne peut répondre : ne pose aucune question.
Termine par `fini` avec `{"slug":"<slug>","hook":"<hook retenu>","duree":"<durée estimée>","phrases":<nombre>,"mot":"<MOT ou null>"}` :
la fenêtre affiche alors le script, le bouton Copier, le Recorder et l'import d'une vidéo déjà tournée.
Ensuite toute la vie de la vidéo se passe dans cette fenêtre : le choix du style du montage (`styleMontage` :
`reference` = ton `reference.md`, `defaut` = le style de la marque), le montage, « Ce que tu veux changer » (travail
`revue`), puis la programmation. Écris donc toujours `reference.md` et `projet.remake`.
Plusieurs remakes peuvent tourner en même temps : n'écris que dans ton projet et dans ta ligne de `scriptes.json`.

## 8. Répondre (10 lignes maximum)
- « Pourquoi la vidéo a marché » en 3 lignes (vues, ratio, hook).
- Le hook retenu et les 2 hooks de rechange.
- Durée estimée (comme l'original), nombre de phrases.
- Les points « À vérifier avant de tourner ».
- Le lien du Recorder : **http://127.0.0.1:4900/#/contenu/recorder/<slug>**
- La suite : « Tourne, puis appuie sur Lancer le montage : je monte dans le même style que l'original. Tu la revois dans
  le Studio, puis Programmer la cale sur tes réseaux. »
