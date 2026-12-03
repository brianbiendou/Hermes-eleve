# Hermes : le pilotage de tes réseaux et de tes vidéos

Hermes est ton interface unique (http://127.0.0.1:4900, lancée par `Hermes.cmd`) pour faire grandir ta présence sur
Instagram, TikTok et YouTube : veille des vidéos qui percent dans ta niche, idées, scripts, tournage (Recorder),
montage par Claude, revue (Studio), puis planning et publication automatique par Buffer.
Installation pas à pas : `README.md`.

## Ma marque et ma niche
- Ta marque est décrite dans `contenu/poles.json` : `id` (par défaut `moi`), `nom`, `couleur`, `description`, `style`
  (`styles/<id>`) et surtout `niche` (`description`, `sujets` : ids courts sans accents, `motsCles` : le classement de
  secours par mots-clés). Tu la changes dans la page Réglages de Hermes ou avec le skill `/niche`.
- **Tant que la niche est vide (« À remplir »), commence par `/niche`** : elle sert à classer la veille, à choisir les
  idées et à écrire les scripts pour le bon public.
- Les comptes où tu publies sont dans `donnees/comptes.json` (une marque, ses comptes par réseau, le canal Buffer de
  chacun). Tu peux ajouter d'autres marques (ids `[a-z0-9-]`) : rien n'est écrit en dur dans le code.
- **Tes clés, tes comptes** : la publication passe par TON compte Buffer (`BUFFER_API_KEY` dans `.env`, jamais
  ailleurs) et la veille suit les comptes que TU choisis (Réseaux > ta marque > réseau > Inspirations, bouton
« Surveiller », ou `/niche`). Hermes arrive
  vide : aucune clé, aucun compte, aucun contenu.

## Ligne éditoriale par défaut (à adapter à ta marque)
- **Objectif principal de chaque vidéo : convertir** (s'abonner, cliquer sur le lien en bio, commenter). La viralité
  sert la conversion. Toute idée, tout script, remake, montage ou publication suit `contenu/CONVERSION.md` et apprend
  des chiffres notés dans `contenu/apprentissages/conversion.md` (à mettre à jour après chaque relevé de stats).
- Les vidéos **montrent le résultat**, le présentent et donnent envie. Pas de pas à pas, pas de « je vous explique »,
  pas de commandes à recopier : le « comment » se garde pour ce que tu vends ou pour une vidéo longue dédiée.
- **Mots simples**, phrases courtes faites pour être dites, une idée par phrase, tutoiement, aucun jargon. Un sujet pour
  faire rire reste juste drôle.
- **Une seule invitation, à la fin**, qui découle de la vidéo (abonne-toi pour la suite, le lien en bio, une question à
  commenter), répétée dans la légende et le commentaire épinglé ; rien au milieu, jamais sur un ton de pub.
- **Remake** (bouton Refaire, `/remake`) : **le même fond, pas les mêmes phrases**. Même sujet, mêmes faits, même ordre,
  même chute, même durée ; mais chaque phrase, hook compris, redite avec tes mots (aucune suite de plus de cinq mots
  identique à l'original). On ne reprend jamais les images, l'interface ni la marque du créateur.
- Méthode « douleur, bascule, rêve, invitation » pour les vidéos qui présentent un outil, une méthode ou un gain
  (`/reecrire`), jamais pour un sketch ou un format-concept.

## Le principe : le disque est l'API

Deux dossiers, deux rôles :
- `contenu/` : la production, que toi, Claude, tu écris (idées, projets vidéo, styles). L'atelier de Hermes (menu
  Contenu) les lit et se met à jour tout seul. L'élève colle ses captures dans `contenu/.captures/`.
- `donnees/` : le système (planning, comptes, veille, stats), écrit par l'interface et les robots. Contrats dans
  `server/planning.mjs`, `server/reseaux.mjs`, `server/profils.mjs`, `server/stats.mjs`.

Quand Hermes tourne, tu peux appeler son API (`curl http://127.0.0.1:4900/api/...`, avec l'en-tête
`origin: http://127.0.0.1:4900` pour une écriture), mais écrire les fichiers suffit, sauf pour le Planning : un dossier
de publication prêt part avec `POST /api/publications/depuis-projet {"slug": "…"}` (bouton « Envoyer au Planning » de
l'onglet Publication du projet). Une publication par créneau, la même minute sur chaque réseau ; un post publié ne bouge
plus.

```
contenu/
  poles.json                    ta marque (et les autres) : nom, couleur, description, style, niche, comptes
  CONVERSION.md                 ce que veut dire convertir, les leviers
  apprentissages/conversion.md  ce que tes chiffres ont appris (à tenir à jour)
  styles/<id>/style.json        style de montage de la marque (+ STYLE.md, assets/, kit-montage/, historique/) ; styles/formes-camera.json
  idees/<slug>.json             idées issues de la veille (statut nouvelle|retenue|ecartee|projet)
  veille/<AAAA-MM-JJ>-<sujet>.md rapports de veille ; veille/remake/<code>/ analyses des remakes ; couts.jsonl = coûts treg (facultatif)
  projets/<slug>/               une vidéo
    projet.json                 titre, pole (id de la marque), type, serie, format (vertical|long|post|carrousel), statut, hook, creeLe, mot?, styleMontage? (reference = la grammaire de reference.md | defaut = le style de la marque, choisi avant le montage), camera? (forme choisie dans le Recorder), remake? ({ url, reseau, compte, vues, ratio, style })
    script.md                   # Titre / ## Hook / ## Texte à dire (une phrase par ligne = téléprompteur) / ## Visuels / ## Légende / ## Sources
    reference.md                remake : grammaire de montage de la vidéo d'origine, que /montage refait (vidéo et planches dans montage/reference/)
    rushes/                     prises du Recorder (prise-AAAAMMJJ-HHMMSS.webm|mp4)
    montage/                    ton atelier de montage (sources normalisées, coupes, composition HyperFrames, rendus)
    versions/vN.mp4             vidéos livrées, + vN.mots.json (transcription mot à mot)
    revues/vN.json              retours de l'élève sur vN (le Studio les écrit)
    publication/plan.json       une entrée par réseau + publication/<plateforme>/ (vidéo, legende.txt, couverture.jpg…)
donnees/
  comptes.json                  marques et comptes du Planning : { marques: [{ id, nom, couleur, comptes: [{ plateforme, handle, cap, buffer: { canal, nom } }] }] }
  publications/<id>.json        le Planning : { id, titre, quand (ISO UTC, null = banque), projet?, cibles: [{ compte "marque:plateforme", statut, fichier? (vidéo) ou fichiers? (images d'un carrousel), legende? }] }
  veille/<réseau>/              comptes.json (comptes suivis : { comptes: [{ handle, nom, marque, secondaire, niche, langue, note, source, ajouteLe }] }, plus releveLe et, pour YouTube, medianes), publications.json (réécrit par les relevés), analyses.json (classement par Claude : { videos: { id: { sujet, intemporel, raison } } }), scriptes.json (vidéos refaites : { ids: { "<id>": "<slug>" } }), masques.json, miniatures/ ; Instagram : fouille.json, suggestions.json (comptes qui reviennent, jamais ajoutés tout seuls)
  automatisations/jobs/         santé des robots (publieur, veille…)
  stats/<marque>/<réseau>.json  statistiques publiques de tes propres comptes
  travaux/                      travaux de Claude en arrière-plan (état + journal)
```

Type d'un projet (`type` dans projet.json) : `reseaux` (vidéo face caméra, style de la marque dans
`contenu/styles/<id>/`, par défaut `contenu/styles/moi/` : écran partagé papier blanc en haut et caméra en bas,
sous-titres monospace en pastille sombre sur la jointure, une vraie interface qui se construit mot par mot, jump cuts
serrés). Si `projet.json` contient `style`, il prime. Pour un remake, l'élève choisit avant le montage : le style de la
marque ou celui de la vidéo d'origine (`styleMontage`).

Statuts d'un projet : `idee → script → tournage → montage → revue → publication → publie`.
Tu mets à jour `projet.json` à chaque étape que tu fais avancer.

### Formats de fichiers
- `idees/<slug>.json` : `{ titre, pole, format, hook, angle, pourquoi, structure: [..], sources: [{ url, plateforme, compte, vues, likes, commentaires, date, note }], statut: "nouvelle", creeLe: "AAAA-MM-JJ" }`.
- `versions/vN.mots.json` : `[{ "mot": "Bonjour", "debut": 0.12, "fin": 0.48 }, ...]` calé sur la vidéo vN (produit par `outils/transcrire.py`).
- `revues/vN.json` : `{ version, commentaires: [{ id, t, fin?, mots?, texte, dessin? (png relatif à contenu/), filtre?, statut: "ouvert"|"resolu", reponse? }] }`
- `publication/plan.json` : `{ entrees: [{ id, plateforme (youtube|youtube-shorts|tiktok|instagram|facebook), compte (id de la marque), fichier (relatif à publication/), legende (fichier .txt relatif), titre?, mot?, date "AAAA-MM-JJ", heure "HH:MM" (Paris), statut: "a-publier", son?: { titre, lien, usage, note } }] }`
- **Carrousel d'images** (Instagram et TikTok, par Buffer ; détail dans `outils/moteurs/CARROUSELS.md`) : `projet.json`
  `format: "carrousel"` (pas de rushes, de montage ni de versions) ; l'entrée du plan porte `fichiers: ["slides/01.jpg", …]`
  (liste ordonnée, relative à publication/, 10 images au plus) **à la place de** `fichier`. Images JPEG, Instagram 4:5
  conseillé (1080x1350), TikTok 9:16 ou 4:5. Mêmes images pour les deux réseaux : `publication/slides/`. Les carrousels
  partent sans musique (Buffer n'en pose pas par l'API).
- Écris toujours du JSON valide en UTF-8 ; l'interface affiche un JSON cassé comme une erreur.

## Skills (commandes)
| Commande | Rôle |
| --- | --- |
| `/niche [ta niche]` | décrit ta niche dans `contenu/poles.json`, propose 10 à 20 vrais comptes à suivre par réseau et les ajoute à ta veille après ton accord |
| `/idees [marque] [sujet]` | veille du buzz : les outliers de ta veille d'abord (gratuit), analyse des vidéos qui ont percé, idées pour ta marque |
| `/remake <url> [marque]` | bouton Refaire des Inspirations : même fond, tes mots, script pour le téléprompteur, `reference.md` du style de montage |
| `/script <slug>` | script du projet : hook, texte à dire pour le téléprompteur, visuels plan par plan |
| `/reecrire [slug…]` | réécrit des scripts pour donner envie : diagnostic du format, puis douleur, bascule, rêve, invitation, en mots simples |
| `/montage <slug>` | prises → vidéo montée dans le style de la marque → `versions/vN.mp4` |
| `/revue <slug> <vN>` | applique les retours du Studio → `v(N+1)`, met à jour le style si le retour vaut pour la suite |
| `/publication <slug> [programmer]` | dossier de publication par réseau, puis envoi au Planning ; `programmer` (bouton du Studio) enchaîne `/planifier` au meilleur créneau |
| `/planifier <slug> [heure]` | créneau dans le Planning : tes meilleures heures, sinon le soir ou le midi, jamais la nuit |
| `/style <id>` | crée ou ajuste le style de montage d'une marque |
| `/blender-3d` | plans 3D Blender (gabarits dans `outils/blender/`) |
Les skills HyperFrames (`/hyperframes`, `/hyperframes-animation`…) font le rendu vidéo : lis `/hyperframes` avant d'écrire
une composition. S'ils ne sont pas installés : `npx skills add heygen-com/hyperframes` (voir `README.md`).

## Outils locaux
| Outil | Usage |
| --- | --- |
| `python -X utf8 outils/transcrire.py <video> [--sortie x.mots.json] [--modele medium] [--moteur rapide\|whisper]` | transcription mot à mot (faster-whisper, sur la carte graphique si elle est là) |
| `python -X utf8 outils/planches.py <video> <dossier> [--ips 1]` | planches d'images horodatées pour « regarder » une vidéo |
| `python -X utf8 outils/audio/ameliorer_voix.py <entree wav/mp4> <sortie.wav> [--force 0.85] [--demucs]` | voix nettoyée en local (bruit et écho retirés, -16 LUFS) : à passer sur la voix de chaque montage avant le mixage |
| `python -X utf8 outils/blender/rendu.py <gabarit> --params p.json --sortie <dossier>` | plans 3D (voir `/blender-3d`) |
| `python -X utf8 outils/rendu_seul.py -- <commande>` | un seul rendu lourd à la fois sur le PC (verrou, priorité basse) |
| `node outils/buffer.mjs canaux [--ecrire]` / `post <id>` | Buffer : liste tes canaux et range leurs identifiants dans `donnees/comptes.json` (`buffer.canal`), état d'un post |
| `node outils/visuels/capture_web.mjs <url> --sortie x.png ou x.mp4 [--mobile] [--defiler 5] [--saut 1.6]` / `--connexion <url>` | vraie capture d'une page ou d'un fil qui défile (profil Chrome `donnees/navigateur/`, où tu te connectes une fois) ; code 3 = captcha ou mur de connexion |
| `node outils/visuels/images_libres.mjs "<requête en anglais> \| variante" --nombre 3 [--portrait] --sortie <dossier>` | vraies photos libres (Commons, Openverse, Pexels si `PEXELS_API_KEY`), `credits.json` ; jamais NC, ND ni IA |
| `node outils/suivi.mjs <état.json> etape, message, fini ou erreur …` | avancement d'un travail en arrière-plan, affiché dans les fenêtres de Hermes |
| `python -X utf8 outils/montage/timeline.py <slug>` / `rerendre.py` | « Voir le rush » du Studio : timeline par pistes et rendu sans IA (contrat `outils/montage/CONTRAT-RUSH.md`) |
| `node outils/treg.mjs …` | facultatif et payant : catalogue treg (`TREG_TOKEN` dans `.env`), coût noté dans `contenu/veille/couts.jsonl` |
| `yt-dlp`, `ffmpeg`, `ffprobe` | dans le PATH |

## Règles qui ne se discutent pas
- Jamais de tiret cadratin ni demi-cadratin dans un texte affiché ou dit (sous-titres, légendes, scripts, interface).
- Aucun chiffre inventé : une donnée manquante s'écrit « inconnu », un gain non prouvé s'écrit sans chiffre.
- Ne jamais montrer à l'écran ni copier dans `contenu/` une clé, un `.env` ou une donnée personnelle.
- Les heures de publication sont en Europe/Paris, **jamais à une minute ronde** : une heure ronde donnée par l'élève
  (« 19 h ») garde son heure avec une minute tirée au hasard (19:07, 12:13), différente d'une marque à l'autre.
- Rythme : **au plus 2 vidéos par jour et par marque**, jamais entre 22 h 30 et 7 h 30 ; une vidéo qui a raté son
  créneau est replanifiée sur les jours suivants à ce rythme.
- Demander à l'élève avant toute dépense au-delà de quelques centimes (treg, crédits d'un service, abonnement).
- L'élève valide les choix de marque (nom, couleurs, prix) : propose, ne tranche pas.
- La publication part toute seule par Buffer à l'heure du Planning (tâche `publieur` ; les vidéos restent sur le PC dans
  `contenu/projets/<slug>/publication/` et ne passent par l'hébergement de passage, Cloudflare R2 ou Supabase en
  secours, que le temps que Buffer les télécharge). Une publication des 7 prochains jours est programmée tout de suite
  dans Buffer (statut `programme`, visible dans le calendrier de Buffer, part à l'heure même PC éteint) ; la déplacer
  dans le Planning la recale dans Buffer, la remettre en banque l'en retire. La couverture est la `couverture.jpg` du
  dossier de publication. Tu prépares le dossier et l'envoies au Planning, **tu ne lances jamais toi-même une
  publication réelle** sans l'accord de l'élève (jamais `publier.mjs --cible`, qui publie tout de suite).
- Un seul rendu lourd à la fois sur le PC (`outils/rendu_seul.py`), jamais plus de 4 sous-agents de rendu en parallèle.

## Moteurs (tâches planifiées Windows, dossier « Hermes » du Planificateur)
| Tâche | Script | Rythme |
| --- | --- | --- |
| publieur | `node outils/moteurs/publier.mjs [--essai]` (Buffer : programme ce qui tombe dans les 7 jours, suit les posts) | toutes les 5 min |
| veille | `node outils/moteurs/veille.mjs [--reseau youtube,tiktok,instagram] [--pole <marque>] [--compte h] [--limit n] [--sans-classement] [--sans-navigateur] [--force] [--essai]` (gratuit : YouTube par yt-dlp, TikTok et Instagram par Chrome et le profil `donnees/navigateur/`, lecture seule ; puis classement des nouvelles vidéos selon ta niche par `claude -p`, sur ton abonnement ; puis les stats publiques de tes comptes) | 8 h et 17 h |
| archiveur | `node outils/moteurs/archiver.mjs [--essai] [--projet slug]` (une vidéo publiée est supprimée du PC une heure après sa sortie sur tous les réseaux : restent projet.json, script, plan.json, légendes et couverture) | toutes les heures |
Installation : `Installer les taches.cmd` (ou `outils\taches\installer.ps1`, `-Retirer` pour tout enlever). Journaux :
`donnees/taches/<nom>.log`. Un compte part tout seul quand il a les trois : son canal Buffer rangé dans
`donnees/comptes.json` (`buffer.canal`), une clé Buffer dans `.env` et un hébergement de passage complet (R2, ou
Supabase en secours) ; la règle est dans `server/connexions.mjs` et la page Réglages la montre. Sinon, rien ne part
tout seul : l'élève poste à la main depuis le dossier de publication. L'archiveur range ses copies dans `archives/` à la
racine de Hermes, ou dans `HERMES_ARCHIVES` (`.env`).

## Travaux en arrière-plan
Les boutons Refaire, Lancer le montage, Envoyer à Claude (Studio) ou Ce que tu veux changer (fenêtre Refaire) et
Programmer ne passent pas par le terminal :
`server/travaux.mjs` lance le skill par `claude -p` (lanceur détaché, `donnees/travaux/<id>.json` + `.log`) et la
fenêtre suit les étapes. La demande se termine par les consignes de suivi : lance `node outils/suivi.mjs … etape <id>` au
début de chaque étape et `fini '<json>'` à la fin, ne pose aucune question (finis par `erreur` si l'élève doit décider).
File d'attente par type de travail (`server/travaux.mjs`) : plusieurs remakes en parallèle, un seul montage ou
revue à la fois ; au-delà le travail est `en-file` et démarre tout seul quand une place se libère. Statuts : en-cours |
en-file | fini | erreur | annule. Une vidéo déjà scriptée (`scriptes.json` ou `projet.remake.url`) n'est jamais
réanalysée : le serveur rend son projet et la carte montre « Voir le script ».
Les travaux lancés par Hermes tournent en Opus, effort `medium`, sur l'abonnement Claude de l'élève (jamais une clé API).

## Développer Hermes
- Serveur Node 24 sans compilation (`server/`, l'atelier dans `server/atelier/`), interface Vite + React + TypeScript
  (`web/src/`, l'atelier dans `web/src/atelier/`).
- `npm run build`, `npm start`, `npm test`, `npx tsc -p .`.
- Le serveur n'écoute que 127.0.0.1 et refuse tout autre hôte ou origine : le terminal intégré exécute des commandes,
  ne jamais assouplir ce contrôle.
