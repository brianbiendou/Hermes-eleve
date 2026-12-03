# Carrousels d'images (Instagram et TikTok, par Buffer)

Un carrousel est un post de 1 à 10 images. Il part **seulement par Buffer**, sur Instagram et TikTok (YouTube n'en a pas).
Le publieur (`publier.mjs`) le programme dans Buffer comme une vidéo : 7 jours à l'avance au plus, statut `programme`,
recalé si on le déplace dans le Planning, retiré si on le remet en banque.

## 1. Préparer le projet

```
contenu/projets/<slug>/
  projet.json                  { titre, pole: "moi", type: "reseaux", format: "carrousel", statut: "publication", creeLe }
  publication/
    slides/01.jpg … 10.jpg     les images, mêmes pour les deux réseaux (sinon publication/<plateforme>/slides/)
    instagram/legende.txt      2196 caractères au plus
    tiktok/legende.txt         4000 caractères au plus
    couverture.jpg             facultatif : miniature de la carte du Planning (sinon la 1re image)
    plan.json
```

`plan.json` : une entrée par réseau, avec `fichiers` (liste **ordonnée**, relative à `publication/`) à la place de `fichier` :

```json
{ "entrees": [
  { "id": "instagram", "plateforme": "instagram", "compte": "moi", "fichiers": ["slides/01.jpg", "slides/02.jpg", "slides/03.jpg"],
    "legende": "instagram/legende.txt", "date": "2026-12-03", "heure": "19:07", "statut": "a-publier" },
  { "id": "tiktok", "plateforme": "tiktok", "compte": "moi", "fichiers": ["slides/01.jpg", "slides/02.jpg", "slides/03.jpg"],
    "legende": "tiktok/legende.txt", "titre": "Il répond à tout le monde sauf à toi", "date": "2026-12-03", "heure": "19:07", "statut": "a-publier" }
] }
```

- `titre` (TikTok seulement, facultatif) : le titre du post photo, 90 caractères au plus. Sans lui, pas de titre
  (`titre.txt` à côté de la légende sert aussi). Jamais le titre interne du projet.
- Même date et même heure sur les deux réseaux = une seule publication du Planning (heure de Paris, jamais ronde).

### Images

- **JPEG**, opaques, sRGB. Instagram : **1080x1350 (4:5)**, 8 Mo au plus. TikTok : 1080x1920 (9:16) ou 1080x1350, 20 Mo au plus.
- Le publieur met chaque image aux normes du réseau dans une copie temporaire (l'original ne bouge pas) :
  PNG ou WebP convertis en JPEG, transparence posée sur du blanc, image TikTok plus grande que 1080x1920 réduite,
  image Instagram hors des proportions 4:5 à 1,91:1 (une 9:16 par exemple) **posée entière sur un fond flou 1080x1350**,
  jamais recadrée. Pour un rendu maîtrisé, fournir directement du 4:5 pour Instagram.
- La 1re image est la couverture sur les deux réseaux (Buffer ne permet pas d'en choisir une autre).

## 2. Envoyer au Planning, puis programmer

Hermes allumé, bouton « Envoyer au Planning » de l'onglet Publication du projet, ou :

```bash
curl -s -X POST http://127.0.0.1:4900/api/publications/depuis-projet -H "content-type: application/json" -d '{"slug":"<slug>"}'
```

Voir la requête Buffer exacte sans rien envoyer (ni dépôt, ni appel, ni écriture) :

```bash
node outils/moteurs/publier.mjs --essai
```

La tâche planifiée « publieur » (toutes les 5 min) programme ensuite dans Buffer chaque publication des 7 prochains
jours : chaque image est déposée dans ton bucket R2 (`R2_BUCKET` de `.env`, sinon le stockage Supabase)
(`<projet>/<publication>/<plateforme>/<rang>-<empreinte>.jpg`), puis `createPost` part avec les images dans l'ordre.
Une image refaite sur le disque change d'empreinte : au passage suivant, seule elle repasse par le bucket et le post
est mis à jour dans Buffer. Les images quittent le bucket quand le post est sorti (ou en erreur, ou remis en banque).

## 3. Ce que Buffer permet (API GraphQL relue par introspection le 01/12/2026)

- `assets` : liste ordonnée, une entrée `{ image: { url } }` par image (URL HTTPS publique, lue par Buffer **à l'heure
  de sortie**, d'où le bucket gardé jusque-là). Pas de mélange photo et vidéo sur TikTok.
- Instagram : `metadata.instagram.type = "post"` (un post de plusieurs images est un carrousel ; Buffer refuse
  `carousel`, qu'aucun post ne porte), `shouldShareToFeed` obligatoire. Aussi disponibles : `firstComment`,
  `collaborators`, `userTags` par image, `altText`.
- TikTok : `metadata.tiktok.title` (post photo) ; `isAiGenerated` ne vaut que pour la vidéo. Rien d'autre.
- Limites : 10 images par post (TikTok chez Buffer, et l'API de Meta pour Instagram ; Buffer annonce 20 pour Instagram,
  on reste à 10). Formats que Buffer lit : JPG, PNG, WebP (TikTok : PNG converti en JPG).

### Musique

- **TikTok : impossible par l'API.** `TikTokPostMetadataInput` n'a que `title` et `isAiGenerated` : ni
  `auto_add_music` (qui existe dans l'API de TikTok), ni choix de son. L'aide de Buffer le confirme : « pas d'accès à
  la bibliothèque musicale de TikTok » ; la seule voie est la publication par rappel (« Notify Me »,
  `schedulingType: notification`) puis le son ajouté à la main dans l'appli TikTok. Le publieur ne fait que de la
  publication automatique : les carrousels TikTok partent **sans musique**.
- **Instagram : impossible pour un carrousel.** L'API expose une recherche de sons (`searchInstagramAudio`,
  `trendingInstagramAudio`, `instagramAudioCatalog`, comptes reliés par Facebook seulement), mais aucun champ de post ne
  prend un son ; Buffer réserve la musique aux Reels, et l'API de Meta n'en met pas sur un carrousel. Seule voie : le rappel
  (`stickerFields.music` n'est qu'un mémo à recopier) et la musique ajoutée à la main dans l'appli.
