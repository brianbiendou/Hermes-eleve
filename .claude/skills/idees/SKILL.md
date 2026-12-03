---
name: idees
description: Veille du buzz pour ta marque. Trouve les vidéos qui ont percé dans ta niche (Instagram, TikTok, YouTube) d'abord dans ta veille gratuite (les outliers des comptes que tu suis), les regarde image par image, explique pourquoi elles marchent et écrit des idées adaptées à ta marque. Utiliser pour « /idees », « cherche le buzz », « quoi tourner », la tâche planifiée du matin.
---

# /idees [marque] [sujet]

**Objectif principal : convertir.** Lis `contenu/CONVERSION.md` et `contenu/apprentissages/conversion.md` avant de
chercher : une idée qui fera des vues sans faire cliquer ni s'abonner est écartée. Après la veille, ajoute au Journal de
`contenu/apprentissages/conversion.md` ce que les nouveaux chiffres apprennent.

`marque` = l'id d'une marque de `contenu/poles.json` (par défaut la première, `moi`). `sujet` facultatif resserre la
recherche.

## 1. Cadrer
- Lis `contenu/poles.json` : la marque (`nom`, `description`) et surtout sa `niche` (`description`, `sujets`,
  `motsCles`). Si la niche est encore vide (« À remplir »), arrête-toi et propose `/niche` : sans niche, les idées
  partent dans tous les sens.
- Lis le `style.json` de la marque (`contenu/styles/<id>/`) et les idées existantes (`contenu/idees/*.json`) pour ne pas
  proposer deux fois la même chose.
- Mots-clés : les `sujets` et `motsCles` de la niche, plus le `sujet` de la commande. Langue : celle de la niche
  d'abord, puis l'anglais pour repérer les formats qui arrivent.

## 2. Lire d'abord les outliers de ta veille (gratuit)
- `curl -s "http://127.0.0.1:4900/api/reseaux/<instagram|tiktok|youtube>/veille?marque=<id>"` (à défaut
  `donnees/veille/<réseau>/publications.json`) : prends les publications `outlier: true`, `niche: true`,
  `masque: false`, sans `scripte`, des 7 derniers jours (30 si peu), triées par `ratio`. Ce sont des vidéos qui battent
  au moins 2 fois la médiane de leur propre compte avec 20 000 vues ou plus : la meilleure source d'idées.
- Si la veille a plus de 24 h ou est vide, lance-la : `node outils/moteurs/veille.mjs --pole <id>` (gratuite :
  YouTube par yt-dlp, TikTok et Instagram par le navigateur de Hermes). Aucun compte suivi : propose `/niche`.
- Pour chacune des meilleures (3 à 6) : soit une idée `contenu/idees/<slug>.json`, soit, si la vidéo se refait presque
  telle quelle, propose `/remake <url> <id>` (même fond, avec les mots de l'élève) au lieu d'une idée.
- Ne propose jamais deux fois la même vidéo : regarde `sources[].url` des idées existantes et le champ `scripte`.

## 3. Compléter hors des comptes suivis (facultatif)
- Gratuit : recherche YouTube par yt-dlp, `yt-dlp --flat-playlist -J "ytsearch30:<mots-clés> shorts"` (titres, vues,
  chaînes) ; garde ce qui a beaucoup de vues par rapport à la taille de la chaîne et date de moins de 7 jours.
- Payant, seulement si `TREG_TOKEN` est dans `.env` et que l'élève a accepté le coût : le catalogue
  treg (`node outils/treg.mjs chercher "<job>"` puis `detail <id>` pour les paramètres et le prix). Vise moins de
  0,20 $ par session ; au-delà de 0,50 $, demande d'abord. Les coûts s'ajoutent dans `contenu/veille/couts.jsonl`.
- Enregistre les réponses brutes dans `contenu/veille/<date>-<sujet>/brut/`.

## 4. Regarder les meilleures (3 à 6 vidéos)
- Télécharge : `yt-dlp -o "contenu/veille/<date>-<sujet>/videos/%(id)s.%(ext)s" <url>`.
- Découpe : `python -X utf8 outils/planches.py <video> <dossier>/planches/<id> --ips 1` et transcris :
  `python -X utf8 outils/transcrire.py <video> --modele small`.
- Analyse chaque vidéo (un sous-agent par vidéo, en parallèle, lecture seule) : hook des 3 premières secondes, structure
  seconde par seconde, montage (rythme, sous-titres, zooms, 3D), preuve montrée, appel à l'action, et ce qui l'a fait
  marcher.

## 5. Écrire
- Rapport `contenu/veille/<date>-<sujet>.md` : `# Veille du <date> : <sujet>`, tableau des vidéos (vues, compte, ratio,
  durée, hook, lien), les formats gagnants, ce qu'on en retient.
- 3 à 5 idées `contenu/idees/<slug>.json` (schéma dans CLAUDE.md, `pole` = l'id de la marque, `statut: "nouvelle"`),
  chacune :
  - adaptée à la marque : ce que l'élève fait VRAIMENT (sa niche, ses résultats, ses produits), jamais une promesse
    qu'il ne peut pas tenir ;
  - qui montre un résultat et donne envie, jamais un tutoriel (on copie le mécanisme de succès d'une vidéo, pas sa
    pédagogie), avec une seule invitation à la fin (s'abonner, lien en bio, commenter) ;
  - avec un hook écrit, l'angle, `pourquoi` (le mécanisme du succès copié, pas le contenu), une `structure` en 4 à 7
    temps et les `sources` (`{ url, plateforme, compte, vues, likes, commentaires, date, note: "x<ratio> la médiane du
    compte" }`).
- **Aucun chiffre inventé** : une donnée manquante s'écrit « inconnu ».

## 6. Nettoyer et conclure
- Supprime `videos/` et `planches/` (analyse éphémère) ; garde le rapport et `brut/`.
- Réponds en 6 lignes : idées créées, la plus forte, les remakes proposés, coût de la session (0 $ sans treg). Elles
  apparaissent dans Contenu > Idées de Hermes.
