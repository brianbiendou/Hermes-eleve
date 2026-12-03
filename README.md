# Hermes

Hermes est ton tableau de bord pour faire grandir tes réseaux (Instagram, TikTok, YouTube). Il tourne sur ton PC,
dans ton navigateur, à l'adresse http://127.0.0.1:4900, et il travaille avec Claude :

- il **surveille les comptes de ta niche** et te montre les vidéos qui ont percé (les « outliers ») ;
- Claude en tire des **idées** et des **scripts** à ta façon ;
- tu **enregistres** tes prises dans le Recorder (avec un téléprompteur) ;
- Claude **monte** la vidéo, tu la **revois** dans le Studio et tu demandes tes retouches ;
- la vidéo est **programmée** dans le Planning et **part toute seule** par Buffer à l'heure choisie.

Hermes arrive vide : pas de clé, pas de compte, pas de contenu. Tout ce qui suit se fait une seule fois. Compte une
bonne heure pour tout installer et brancher.

> Les commandes de ce guide se tapent dans un terminal. Pour en ouvrir un dans un dossier : ouvre le dossier dans
> l'Explorateur de fichiers, fais un clic droit dans un espace vide, puis « Ouvrir dans le Terminal ».
> Après avoir installé un logiciel, **ferme et rouvre le terminal** pour qu'il le trouve.

---

## Sommaire

1. [Installer les logiciels](#1-installer-les-logiciels)
2. [Récupérer Hermes](#2-récupérer-hermes)
3. [Lancer Hermes et régler ta marque](#3-lancer-hermes-et-régler-ta-marque)
4. [Le fichier .env (tes clés)](#4-le-fichier-env-tes-clés)
5. [Buffer : publier tout seul](#5-buffer--publier-tout-seul)
6. [L'hébergement des vidéos (Cloudflare R2)](#6-lhébergement-des-vidéos-cloudflare-r2)
7. [Ta niche et tes comptes à suivre](#7-ta-niche-et-tes-comptes-à-suivre)
8. [Ta première veille](#8-ta-première-veille)
9. [Les tâches automatiques](#9-les-tâches-automatiques)
10. [Le parcours d'une vidéo](#10-le-parcours-dune-vidéo)
11. [Les commandes utiles](#11-les-commandes-utiles)
12. [Si ça coince](#12-si-ça-coince)

---

## 1. Installer les logiciels

Hermes tourne sous **Windows 10 ou 11**. Une carte graphique NVIDIA accélère beaucoup la transcription et le nettoyage
de la voix, mais tout marche aussi sans (plus lentement).

Le plus simple est `winget`, déjà présent sur Windows. Dans un terminal (PowerShell) :

```powershell
winget install Git.Git
winget install OpenJS.NodeJS.LTS
winget install Python.Python.3.12
winget install Gyan.FFmpeg
winget install yt-dlp.yt-dlp
winget install Google.Chrome
```

Si une commande ne marche pas, prends le logiciel sur son site officiel :

| Logiciel | À quoi il sert | Où le prendre |
| --- | --- | --- |
| **Git** | récupérer Hermes et ses mises à jour | https://git-scm.com/downloads/win |
| **Node.js 24 ou plus récent** | fait tourner Hermes et ses robots | https://nodejs.org (version LTS) |
| **Python 3.11 ou 3.12** | transcription, voix, sons, plans 3D | https://www.python.org/downloads/windows/ (coche **« Add python.exe to PATH »** à l'installation) |
| **ffmpeg** | tout ce qui touche à la vidéo et au son | https://www.gyan.dev/ffmpeg/builds/ |
| **yt-dlp** | lire les vidéos et les chiffres des comptes suivis | https://github.com/yt-dlp/yt-dlp |
| **Google Chrome** | la veille TikTok et Instagram, les captures d'écran | https://www.google.com/chrome/ |

Prends Python **3.11 ou 3.12** : certains paquets audio ne s'installent pas encore sur les toutes dernières versions.

### Les paquets Python

Toujours dans un terminal, installe d'abord **PyTorch** (le moteur de calcul de la transcription et du nettoyage de
la voix) :

- **avec une carte NVIDIA** : va sur https://pytorch.org/get-started/locally/, choisis *Stable*, *Windows*, *Pip*,
  *Python* et la version *CUDA* proposée, puis copie la commande affichée (elle installe `torch` et `torchaudio`) ;
- **sans carte NVIDIA** :

  ```powershell
  python -m pip install torch torchaudio
  ```

Puis le reste :

```powershell
python -m pip install --upgrade pip
python -m pip install numpy scipy soundfile pyloudnorm pillow psutil faster-whisper deepfilternet
```

| Paquet | Utilisé par |
| --- | --- |
| `faster-whisper` | `outils/transcrire.py` : la transcription mot à mot (sous-titres, coupes) |
| `deepfilternet` | `outils/audio/ameliorer_voix.py` : retire le bruit et l'écho de ta voix |
| `numpy`, `scipy`, `soundfile`, `pyloudnorm` | le calage de la voix et de la musique, les bruitages |
| `pillow` | les images (papier du style, planches) |
| `psutil` | `outils/rendu_seul.py` : un seul rendu lourd à la fois |

Facultatif : `python -m pip install openai-whisper` (l'ancien moteur de transcription, `--moteur whisper`) et
`python -m pip install demucs` (option `--demucs` du nettoyage de voix, quand il y a de la musique derrière toi).

### Claude Code

Claude écrit tes idées, tes scripts, monte tes vidéos et prépare tes publications. Il te faut **Claude Code** et un
**abonnement Claude qui l'inclut** (Pro, Max…) : l'offre gratuite de claude.ai ne donne pas accès à Claude Code.

Dans PowerShell :

```powershell
irm https://claude.ai/install.ps1 | iex
```

(ou `winget install Anthropic.ClaudeCode`). Rouvre le terminal, tape `claude`, puis connecte-toi avec ton compte
Claude dans la page qui s'ouvre. Guide officiel : https://code.claude.com/docs/en/setup

Les travaux que Hermes lance tout seul (Refaire, montage, retouches, programmation, classement de la veille) passent
par `claude -p` sur **ton** abonnement, avec le modèle Opus en effort moyen. Ils consomment ton quota comme une
conversation normale.

### Facultatif : Blender

Pour les plans 3D (`/blender-3d`) : Blender depuis https://www.blender.org/download/. Hermes le cherche dans
`C:\Program Files\Blender Foundation\` et dans `%LOCALAPPDATA%\Programs\Blender\`. S'il est ailleurs, mets son chemin
dans ton fichier `.env` (étape 4) :

```
BLENDER_EXE=C:\Logiciels\Blender\blender.exe
```

### Vérifier

Rouvre un terminal et tape ces lignes une par une. Chacune doit afficher un numéro de version :

```powershell
git --version
node --version
python --version
ffmpeg -version
yt-dlp --version
claude --version
```

---

## 2. Récupérer Hermes

Choisis un dossier simple, **hors de OneDrive** (la synchronisation se bat avec les grosses vidéos), par exemple
`C:\`. Ouvre un terminal dans ce dossier, puis :

```powershell
git clone -b eleve --single-branch <adresse-du-depot> Hermes
cd Hermes
npm install
npm run build
```

`<adresse-du-depot>` est l'adresse du dépôt qu'on t'a donnée. Tu obtiens un dossier `C:\Hermes`.

### Les skills HyperFrames (le rendu des vidéos)

Le montage s'écrit en HTML et se rend en MP4 avec **HyperFrames**. Claude a besoin de ses skills pour bien s'en servir.
Dans le dossier de Hermes :

```powershell
npx skills add heygen-com/hyperframes
```

Choisis **« Core Skills »** dans la liste (et Claude Code si on te demande ton agent). Plus de détails sur
https://github.com/heygen-com/hyperframes. Le rendu lui-même (`npx hyperframes render`) se télécharge tout seul au
premier montage.

---

## 3. Lancer Hermes et régler ta marque

Double-clique sur **`Hermes.cmd`** dans le dossier de Hermes. La première fois, il installe et construit ce qui manque,
puis ton navigateur s'ouvre sur http://127.0.0.1:4900. **Fermer la fenêtre noire arrête Hermes.**

Hermes n'écoute que ton PC (127.0.0.1) : personne d'autre ne peut l'ouvrir.

Va dans **Réglages** (en bas du menu) :

1. **Ta marque** : son nom, sa couleur, une phrase qui dit ce qu'elle montre et à qui.
2. **Ta niche** : tu peux la remplir ici, mais le plus simple est de laisser Claude le faire avec `/niche` (étape 7).
3. **Tes réseaux** : coche Instagram, TikTok et YouTube selon où tu publies. Chaque réseau coché a sa page dans le menu
   Réseaux et un compte de publication dans le Planning.
4. Clique sur **Enregistrer**.

Le bloc **Connexions** de cette page te dira, au fil des étapes 4 à 6, ce qui est branché et ce qui manque.

---

## 4. Le fichier .env (tes clés)

Tes clés (Buffer, hébergement) vont dans un fichier `.env` à la racine de Hermes. Il ne quitte jamais ton PC : git
l'ignore et Hermes n'en affiche jamais le contenu (la page Réglages ne lit que les noms des clés).

Dans un terminal ouvert dans le dossier de Hermes :

```powershell
Copy-Item .env.example .env
notepad .env
```

Chaque ligne de `.env.example` est expliquée dans le fichier. Tu rempliras :

| Clé | Étape |
| --- | --- |
| `BUFFER_API_KEY` | 5 |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` | 6 |
| `PEXELS_API_KEY` (facultatif, gratuit) | de meilleures photos libres pour tes montages (https://www.pexels.com/api/) |
| `BLENDER_EXE`, `CHROME_PATH` (facultatifs) | seulement si Blender ou Chrome ne sont pas trouvés tout seuls |
| `HERMES_GARDER_PUBLIEES=1` (facultatif) | garder tes vidéos sur le PC après leur sortie (l'archiveur les efface sinon) |

**Ne montre jamais ce fichier** : pas en capture, pas dans une vidéo, pas dans un message.

---

## 5. Buffer : publier tout seul

Hermes publie par **Buffer**, avec **ton** compte Buffer. Tant que ce n'est pas branché, tu peux toujours publier à la
main depuis le dossier de publication de chaque vidéo.

### 5.1 Ton compte et tes réseaux

1. Crée un compte sur https://buffer.com et **vérifie ton adresse e-mail** (sans ça, pas de clé d'API).
2. Dans Buffer, connecte tes réseaux (les « canaux ») : Instagram, TikTok, YouTube.
   Instagram doit être un **compte professionnel** (Créateur ou Entreprise) pour publier tout seul ; Buffer te guide.
3. L'offre gratuite suffit pour commencer : **3 canaux** et **10 posts programmés à la fois par canal**. Hermes
   programme dans Buffer les vidéos des 7 prochains jours : au rythme maximum (2 par jour), garde moins de 10 vidéos
   prévues par réseau sur la semaine qui vient, ou passe à une offre payante.

### 5.2 Ta clé d'API

1. Ouvre https://publish.buffer.com/settings/api (ou : ton icône de profil en bas à gauche, puis **API**).
2. Onglet **Personal Access**, bouton **+ New Key**.
3. Donne-lui un nom (« Hermes »), garde les permissions proposées et choisis la durée la plus longue. **Note la date
   d'expiration** dans ton agenda : ce jour-là, il faudra en créer une nouvelle.
4. **Generate API Key**, puis copie la clé (elle ne s'affiche qu'une fois).
5. Colle-la dans `.env` :

   ```
   BUFFER_API_KEY=ta-cle
   ```

### 5.3 Relier tes canaux à Hermes

Dans un terminal ouvert dans le dossier de Hermes :

```powershell
node outils/buffer.mjs canaux
node outils/buffer.mjs canaux --ecrire
```

La première ligne liste les canaux de ton compte Buffer. La seconde relie chacun au compte du même réseau de ta marque
(dans `donnees/comptes.json`). S'il y a un doute (deux canaux Instagram, par exemple), il ne devine pas : il te donne
la commande exacte à lancer, du genre
`node outils/buffer.mjs canaux --ecrire --marque moi --canal <id du canal>`.

Recharge la page Réglages : chaque réseau doit afficher **« relié »**.

> Plusieurs marques sur des comptes Buffer différents ? Une marque peut avoir sa propre clé :
> `BUFFER_<ID>_API_KEY` (l'id de la marque en majuscules, tirets remplacés par `_`). Sans elle, `BUFFER_API_KEY` sert
> pour toutes.

---

## 6. L'hébergement des vidéos (Cloudflare R2)

**Pourquoi ?** Buffer n'accepte pas un fichier de ton PC : il télécharge la vidéo depuis une **adresse web publique**.
Hermes dépose donc chaque vidéo dans un espace de stockage en ligne, **seulement le temps** que Buffer la récupère, puis
l'en retire dès que le post est sorti. Tes vidéos restent sur ton PC.

On utilise **Cloudflare R2** : son offre gratuite suffit largement pour des vidéos qui ne restent en ligne que quelques
jours, et il n'y a pas de limite de taille de fichier. Cloudflare peut te demander une carte bancaire pour activer R2,
même si tu restes dans l'offre gratuite.

1. Crée un compte sur https://dash.cloudflare.com, puis ouvre **R2 Object Storage** dans le menu.
2. **Create bucket** : donne-lui un nom (par exemple `hermes-videos`), puis crée-le.
   Ce nom va dans `R2_BUCKET`.
3. Dans le bucket, onglet **Settings**, section **Public Development URL** : **Enable**, tape `allow` pour confirmer,
   puis copie l'adresse affichée (`https://pub-….r2.dev`). Elle va dans `R2_PUBLIC_URL`.
4. Reviens à la page d'accueil de R2 : **Manage R2 API tokens**, puis **Create API token**.
   Permission **Object Read & Write**, **Apply to specific buckets only**, choisis ton bucket, puis crée le jeton.
5. Copie tout de suite (ils ne s'affichent qu'une fois) :
   - **Access Key ID** dans `R2_ACCESS_KEY_ID` ;
   - **Secret Access Key** dans `R2_SECRET_ACCESS_KEY`.
6. Ton **Account ID** est affiché sur la page d'accueil de R2 (il apparaît aussi dans l'adresse
   `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`). Il va dans `R2_ACCOUNT_ID`.

Ton `.env` ressemble alors à ça :

```
BUFFER_API_KEY=…
R2_ACCOUNT_ID=…
R2_ACCESS_KEY_ID=…
R2_SECRET_ACCESS_KEY=…
R2_BUCKET=hermes-videos
R2_PUBLIC_URL=https://pub-….r2.dev
```

Recharge la page Réglages : « Hébergement des vidéos » doit être vert. Quand la clé Buffer, l'hébergement et les
canaux sont là, la page affiche **« Tout est branché »**.

> L'adresse `r2.dev` est prévue pour un usage léger, ce qui convient à quelques vidéos par jour. Tu peux la remplacer
> plus tard par un domaine à toi (réglage du bucket, « Custom Domains »).
>
> Secours possible : Supabase Storage (`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans `.env`, avec un bucket
> **public** nommé `publications`). Il ne sert que si R2 n'est pas configuré, et réencode les vidéos sous 48 Mo.

---

## 7. Ta niche et tes comptes à suivre

C'est l'étape la plus importante : la veille, les idées et les scripts partent de ta niche.

Ouvre un terminal dans le dossier de Hermes, lance Claude et tape `/niche` :

```powershell
claude
```

```
/niche je parle de cuisine rapide pour étudiants, recettes à moins de 5 euros
```

Claude :

1. écrit ta niche (description, sujets, mots-clés) dans `contenu/poles.json` ; tu la retrouves dans Réglages ;
2. cherche **10 à 20 vrais comptes par réseau**, dans ta langue, des gros et des moyens, et vérifie qu'ils existent ;
3. te montre la liste et **attend ton accord** avant d'ajouter quoi que ce soit à ta veille.

Tu peux aussi ajouter un compte toi-même : menu **Réseaux**, ta marque, le réseau, onglet **Inspirations**, champ
« @pseudo ou lien du profil », bouton **Surveiller**.

### Connecter Chrome à TikTok et Instagram (une seule fois)

La veille TikTok et Instagram lit les profils dans Chrome, en lecture seule (elle ne like, ne commente et ne publie
rien). Elle a besoin d'une session connectée, dans un profil Chrome à part réservé à Hermes (`donnees/navigateur/`) :

```powershell
node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com
node outils/visuels/capture_web.mjs --connexion https://www.instagram.com
```

Une fenêtre Chrome s'ouvre : connecte-toi (un compte secondaire suffit), puis **ferme la fenêtre**. YouTube n'a besoin
de rien.

---

## 8. Ta première veille

Sur la page d'un réseau (Réseaux, ta marque, le réseau), clique sur **Actualiser**. Ou dans un terminal :

```powershell
node outils/moteurs/veille.mjs
```

La veille relève les dernières vidéos des comptes que tu suis, puis Claude les classe selon les sujets de ta niche.
Compte quelques minutes la première fois. Ensuite :

- **Inspirations** : les outliers, les vidéos qui ont fait au moins **2 fois** les vues habituelles de leur compte (et
  au moins 20 000 vues). Ce sont elles qu'on refait.
- **Dernières vidéos** : tout ce que publient tes comptes suivis, flops compris.
- **Mes stats** : les chiffres publics de tes propres comptes.

---

## 9. Les tâches automatiques

Double-clique sur **`Installer les taches.cmd`**. Il crée trois tâches dans le Planificateur de tâches de Windows
(dossier « Hermes »), toutes gratuites :

| Tâche | Quand | Ce qu'elle fait |
| --- | --- | --- |
| `publieur` | toutes les 5 min | envoie à Buffer ce qui est prêt dans le Planning ; les vidéos des 7 prochains jours sont programmées tout de suite dans Buffer |
| `veille` | 8 h et 17 h | relève tes comptes suivis, fait classer les nouvelles vidéos par Claude, relève tes stats |
| `archiveur` | toutes les heures | libère ton disque : une heure après la sortie d'une vidéo sur tous ses réseaux, ses prises et montages sont effacés (restent le script, les légendes et la couverture) |

Les tâches tournent sous ton compte Windows, quand ta session est ouverte. Une vidéo déjà programmée dans Buffer part
à l'heure **même PC éteint**. Journaux : `donnees\taches\<nom>.log`.

Pour tout retirer :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File outils\taches\installer.ps1 -Retirer
```

---

## 10. Le parcours d'une vidéo

```
idée → script → Recorder → montage → Studio → publication → Planning → Buffer
```

1. **L'idée.** Dans Inspirations, une vidéo qui a percé te plaît : bouton **Refaire**. Claude la regarde, explique
   pourquoi elle a marché et écrit **ton** script : le même fond, avec tes mots (skill `/remake`). Tu peux aussi
   demander des idées à Claude avec `/idees` ; elles arrivent dans **Contenu > Idées**.
2. **Le script.** Il est dans le projet (Contenu > Projets). Pour le retravailler : `/script <slug>`, ou `/reecrire`
   pour qu'il donne plus envie.
3. **Le tournage.** **Contenu > Recorder** : le texte défile en téléprompteur, tu enregistres tes prises. Elles sont
   rangées dans le projet.
4. **Le montage.** Bouton **Lancer le montage** (ou `/montage <slug>` dans Claude). Claude nettoie ta voix, coupe les
   blancs, ajoute sous-titres, visuels et sons dans le style de ta marque (`contenu/styles/moi/`), puis livre
   `versions/v1.mp4`.
5. **La revue.** **Contenu > Studio** : regarde la vidéo, laisse tes commentaires sur la timeline, puis
   **Envoyer à Claude**. Claude applique tes retours et livre la version suivante (skill `/revue`).
6. **La publication.** Dans le Studio, **Programmer** : choisis tes réseaux et l'heure (ou laisse Claude choisir le
   meilleur créneau). Claude prépare la vidéo de chaque réseau, la légende, le titre, la couverture, puis l'envoie au
   Planning (skills `/publication` et `/planifier`).
7. **Le Planning.** La publication y apparaît. Glisse une carte pour la déplacer, ou remets-la dans la banque.
8. **Buffer.** Le publieur la programme dans Buffer, elle sort à l'heure dite, puis l'archiveur fait le ménage.

Règles de publication par défaut : **au plus 2 vidéos par jour et par marque**, jamais entre 22 h 30 et 7 h 30, et
jamais à une minute ronde (19 h 07 plutôt que 19 h 00).

Ta ligne éditoriale, ton style de montage et ta façon d'appeler à l'action se règlent dans `CLAUDE.md`,
`contenu/CONVERSION.md` et `contenu/styles/moi/`. Demande simplement à Claude de les adapter : « change mon style de
montage pour… », `/style moi`.

---

## 11. Les commandes utiles

À lancer dans un terminal ouvert dans le dossier de Hermes.

| Commande | Rôle |
| --- | --- |
| `Hermes.cmd` (double-clic) | lance Hermes et ouvre http://127.0.0.1:4900 |
| `claude` | ouvre Claude dans le dossier de Hermes (les skills `/niche`, `/idees`, `/remake`, `/script`, `/montage`…) |
| `node outils/buffer.mjs canaux` | liste tes canaux Buffer |
| `node outils/buffer.mjs canaux --ecrire` | relie tes canaux Buffer à ta marque |
| `node outils/moteurs/veille.mjs` | lance la veille à la main |
| `node outils/moteurs/publier.mjs --essai` | montre ce que le publieur enverrait, sans rien envoyer |
| `node outils/visuels/capture_web.mjs --connexion <adresse>` | reconnecte Chrome à TikTok ou Instagram |
| `Installer les taches.cmd` (double-clic) | installe les tâches automatiques |
| `git pull` puis `npm install` et `npm run build` | met Hermes à jour |

---

## 12. Si ça coince

- **« … n'est pas reconnu »** (`node`, `python`, `claude`, `ffmpeg`…) : ferme et rouvre le terminal. Si ça persiste,
  réinstalle le logiciel (pour Python, coche bien « Add python.exe to PATH »).
- **`npm install` échoue en parlant de `node-gyp` ou de `node-pty`** : installe les « Build Tools for Visual Studio »
  (https://visualstudio.microsoft.com/fr/downloads/) avec la charge « Développement Desktop en C++ », puis relance
  `npm install`.
- **Un paquet Python refuse de s'installer** : vérifie `python --version` (3.11 ou 3.12), puis relance la commande.
- **La veille TikTok ou Instagram ne trouve rien** (son journal parle de connexion, de captcha ou de « code 3 ») :
  refais la connexion de l'étape 7, puis Actualiser.
- **Rien ne part tout seul** : regarde le bloc Connexions de la page Réglages, il dit ce qui manque (clé Buffer,
  hébergement, canal pas relié). Vérifie aussi que les tâches sont installées (étape 9) et lis
  `donnees\taches\publieur.log`.
- **Buffer répond « limite atteinte »** : l'API de Buffer limite le nombre de requêtes ; le publieur réessaie tout seul
  au passage suivant.
- **Le port 4900 est déjà pris** : Hermes tourne sûrement déjà dans une autre fenêtre ; ferme-la ou garde-la.
- **Autre chose** : ouvre `claude` dans le dossier de Hermes, colle le message d'erreur et demande-lui de t'aider.
  Il connaît Hermes (il lit `CLAUDE.md`).
