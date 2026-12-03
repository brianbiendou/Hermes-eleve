---
name: publication
description: Prépare le dossier de publication d'une vidéo - un export par réseau de la marque (format, durée), légende, titre, hashtags, couverture, commentaire épinglé, et les entrées du Planning (publication/plan.json) - puis l'envoie au Planning de Hermes, d'où le publieur la programme dans Buffer. Utiliser pour « /publication <slug> », « prépare la publication », le bouton Programmer du Studio.
---

# /publication <slug> [programmer [reseaux=<liste>] [quand=<ISO|auto>]]

**Objectif principal : convertir** (`contenu/CONVERSION.md`). La légende commence par la promesse et finit par l'appel à
l'action du script (s'abonner, lien en bio, commenter) ; écris aussi `publication/commentaire-epingle.txt`, une phrase
qui répète cet appel à l'action, à épingler sous chaque post.

Tu prépares tout pour que la vidéo parte sans effort : soit toute seule par le publieur (`outils/moteurs/publier.mjs`,
par Buffer) sur les comptes connectés, soit à la main par l'élève, qui n'a qu'à copier, coller et cocher. Une entrée
part toute seule seulement si son compte est relié à Buffer (`BUFFER_API_KEY` dans `.env` et `buffer.canal` rempli dans
`donnees/comptes.json`). Tu ne publies jamais toi-même.

**`programmer`** : c'est le bouton « Programmer » du Studio. L'élève a revu la vidéo et l'a validée : tu prépares le
dossier sans poser de question (légendes, titres et hashtags propres à chaque réseau), tu l'envoies au Planning (section
« Envoyer au Planning ») puis tu appliques `/planifier <slug>`. Il ne reste à l'élève qu'à lire ton récapitulatif.
- `reseaux=tiktok,instagram,youtube-shorts` : les seuls réseaux à préparer et à programmer (ceux laissés cochés).
  Absent : les réseaux de la marque (ses comptes dans `donnees/comptes.json`).
- `quand=auto` (« Laisse Claude choisir ») : le meilleur créneau libre selon `/planifier`, la même minute sur chaque réseau.
- `quand=2026-11-05T18:07:00.000Z` (« Je choisis ») : l'instant exact choisi par l'élève (UTC ; Hermes a déjà vérifié
  qu'il est libre, futur et hors de 22:30 à 07:30 à Paris). Prends-le tel quel ; s'il est devenu pris entre-temps, décale
  l'autre publication comme le dit `/planifier`, jamais celle de l'élève.
- Pose `date` et `heure` (Paris) sur chaque entrée du plan avant l'envoi, pour que le Planning reçoive une seule
  publication à ce créneau.

## 1. Source et destinations
- Source : la dernière version de `versions/` (ou celle que l'élève désigne). Si elle a des retours ouverts dans
  `revues/`, signale-le avant de continuer.
- Comptes : ceux de la marque du projet (`pole`) dans `donnees/comptes.json` ; un réseau sans compte dans le Planning est
  ignoré (dis-le). Format `long` : YouTube (16:9).
- Le mot (facultatif) : si le script demande de commenter un mot précis, note-le en MAJUSCULES dans chaque entrée
  (`mot`) et dans `projet.json`. Hermes n'envoie rien tout seul à ceux qui commentent : l'élève répond lui-même ou avec
  son propre outil de messages. Sans mot, l'appel à l'action reste celui du script.

## 2. Exports (dans `publication/<plateforme>/`)
Commande de base : `ffmpeg -i <source> -c:v libx264 -profile:v high -pix_fmt yuv420p -crf 18 -preset slow -r 30 -c:a aac -b:a 192k -af loudnorm=I=-14:TP=-1.5:LRA=11 -movflags +faststart video.mp4`.
| Plateforme | Vidéo | Texte |
| --- | --- | --- |
| tiktok | 9:16 1080x1920 | `legende.txt` : 1re ligne = hook, appel à l'action, 3 à 5 hashtags (1 large, 2 ou 3 de la niche, ceux de la vidéo d'origine s'il s'agit d'un remake) |
| instagram (Reels) | 9:16, 90 s max conseillé ; `couverture.jpg` 1080x1920 dont le centre 1080x1350 reste lisible dans la grille | `legende.txt` : hook, appel à l'action, ton un peu plus posé (2 200 caractères max) |
| youtube-shorts | 9:16, 3 min max | `titre.txt` (100 caractères max) + `legende.txt` (description courte, appel à l'action) |
| youtube (long) | 16:9 1920x1080 | `titre.txt` (70 caractères visibles), `legende.txt` (description + chapitres 00:00), `miniature.jpg` 1280x720 |
| facebook (Reels) | même fichier que TikTok | `legende.txt` comme TikTok |
- Le publieur prend `fichier`, `legende` et, s'ils sont à côté de la vidéo, `titre.txt` et `couverture.jpg` (ou
  `miniature.jpg`) : garde ces noms.
- **Toujours une couverture** : une `couverture.jpg` 1080x1920 à côté de chaque vidéo (titre court en gros, lisible en
  petit, dans le style de la marque). Buffer refuse les miniatures en image : le publieur en fait la toute première image
  d'une copie (`video-miniature.mp4`) pour Instagram et TikTok. Le Planning montre cette couverture sur la carte du post.
- Son dans l'appli (facultatif) : mets aussi `video-sans-musique.mp4` (depuis `montage/rendus/vN-sans-musique.mp4`) et,
  si l'élève a choisi un son, renseigne-le dans l'entrée du plan (`son: { titre, lien, usage, note }`) : il l'ajoutera à
  la main dans l'appli. Par l'API, Buffer ne pose aucun son.
- Si deux réseaux prennent exactement le même fichier, copie-le quand même dans chaque dossier (un dossier par réseau,
  prêt à glisser).
- Les légendes : langue de la marque, jamais de tiret cadratin ni demi-cadratin, aucun chiffre non sourcé.
- Crédits des images : si `montage/journal.md` liste des « Crédits à mettre dans la légende » (CC BY, CC BY-SA), ajoute
  en fin de légende une ligne courte « Images : auteur (licence), … ».
- Carrousel d'images (projet `format: "carrousel"`, Instagram et TikTok) : voir `outils/moteurs/CARROUSELS.md`.

## 3. plan.json
Écris `publication/plan.json` (contrat : `CLAUDE.md`) : une entrée par plateforme, `id` = nom de la plateforme,
`plateforme`, `compte` (id de la marque), `fichier` et `legende` relatifs à `publication/`, `titre` si utile, `mot` s'il y
en a un, `statut: "a-publier"`, `son` si utile.
- **Sans `date` ni `heure`** par défaut : la vidéo arrive dans la **Banque** du Planning. Le créneau se choisit avec
  `/planifier`. Si l'élève a donné une heure (« publie demain à 12h04 »), enchaîne directement avec `/planifier`.
- Ne crée jamais une deuxième entrée pour le même réseau et le même compte : mets à jour l'existante. Garde les entrées
  déjà `publie` intactes (avec `idPost`, `lien`, `publieLe`).
`projet.json` : `statut` = `publication`.

## 4. Envoyer au Planning de Hermes
Quand l'élève valide (ou en mode `programmer`), envoie le dossier au Planning :
`curl -s -X POST -H "content-type: application/json" -H "origin: http://127.0.0.1:4900" -d '{"slug":"<slug>"}' http://127.0.0.1:4900/api/publications/depuis-projet`
(une publication par créneau, la même minute sur chaque réseau ; un réseau sans compte dans `donnees/comptes.json` est
ignoré, dis-le). C'est aussi le bouton « Envoyer au Planning » de l'onglet Publication du projet.
**Ne lance JAMAIS `node outils/moteurs/publier.mjs --cible …` pour « accélérer »** : `--cible` publie tout de suite, hors
créneau. Laisse le publieur passer tout seul (toutes les 5 min) : il programme dans Buffer ce qui tombe dans les 7 jours.

## 5. Libérer l'espace dès que la vidéo est programmée
Une fois le dossier `publication/` prêt et l'envoi au Planning réussi (chaque vidéo de publication copiée et lisible),
supprime `contenu/projets/<slug>/montage/` en entier : c'est lui qui pèse des Go. Ne touche ni à `publication/`, ni à
`versions/vN.mp4`, ni à `rushes/` : l'archiveur les efface une heure après la sortie sur tous les réseaux. Dis dans ton
récapitulatif combien de Go ont été libérés.

## 6. Conclure
Réponds avec le tableau des entrées (plateforme, compte, fichier, mot) et, pour chaque réseau publié à la main, le chemin
complet du dossier à glisser (`<racine>\contenu\projets\<slug>\publication\<plateforme>\`). Tout apparaît dans
« Publication » et dans la Banque du « Planning ». Sans `programmer`, termine par : « Je la programme ? Dis
/planifier <slug> (ou “planifie à 19h07”) : même minute sur chaque réseau, au prochain créneau libre. »

## Lancé en arrière-plan (bouton « Programmer » du Studio)
Hermes lance `/publication <slug> programmer reseaux=<liste> quand=<ISO|auto>` par `claude -p` et suit l'avancement avec
`node outils/suivi.mjs` (la consigne exacte est ajoutée à la demande). Personne ne peut te répondre : ne pose aucune
question. Étapes, dans l'ordre :
- `video` : relire la version validée, ses retours et le mot éventuel ;
- `textes` : légende, titre et hashtags de chaque réseau coché ;
- `dossier` : exports dans `publication/<plateforme>/` et `publication/plan.json` ;
- `planning` : créneau (`quand` ou `/planifier`), envoi au Planning, déplacements éventuels.
À la fin : `node outils/suivi.mjs "<état>" fini '<JSON sur une ligne>'` avec
`{ "slug": "<slug>", "quand": "<ISO UTC du créneau>", "reseaux": ["tiktok", "instagram"], "publications": ["<id du Planning>"], "mot": "MOT" ou null, "decales": ["“Titre” de 12:04 à 19:07"], "message": "<ton récapitulatif en une phrase>" }`.
Si tu ne peux pas aller au bout (pas de version, réseau sans compte) :
`node outils/suivi.mjs "<état>" erreur "<pourquoi et ce que l'élève doit faire>"`.
