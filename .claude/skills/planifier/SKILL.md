---
name: planifier
description: Programme les publications d'une vidéo dans le Planning de Hermes - choisit le créneau (même minute sur chaque réseau de la marque ; minutes non rondes type 18h11, 12h04, 19h07), respecte le maximum par jour et par compte, décale ce qui gêne en le disant, sans jamais doubler un post. Utiliser pour « /planifier <slug> [heure] », « planifie à 18h11 », « mets ça au prochain créneau », « programme la vidéo ».
---

# /planifier <slug> [heure]

Le Planning de Hermes (`http://127.0.0.1:4900/#/planning`) lit `donnees/publications/<id>.json` : une publication = une
vidéo envoyée à un ou plusieurs comptes à la même minute (`quand`, instant ISO UTC ; `null` = banque). Le publieur
(tâche planifiée `publieur`) l'envoie tout seul à Buffer sur les comptes connectés (`BUFFER_API_KEY` dans `.env` et
canal Buffer rangé dans `donnees/comptes.json`). Tu choisis le créneau et tu passes par l'API. Tu ne publies jamais
toi-même.

## 1. Lire l'état
- Le planning complet : `curl -s http://127.0.0.1:4900/api/planning`
  (`marques` avec leurs `comptes` : `cle` « marque:plateforme », `cap` par jour, `connecte` ; `publications` ; `publieur`).
- Le projet visé : ses publications ont `projet: "<slug>"`. S'il n'en a aucune, regarde
  `contenu/projets/<slug>/publication/plan.json` : vide ou absent, arrête-toi et propose `/publication <slug>` ; prêt,
  envoie-le d'abord au Planning :
  `curl -s -X POST -H "content-type: application/json" -H "origin: http://127.0.0.1:4900" -d '{"slug":"<slug>"}' http://127.0.0.1:4900/api/publications/depuis-projet`
- Les heures se disent en heure de Paris (Europe/Paris, heure d'été comprise) ; « aujourd'hui », « demain », « ce soir »
  se comprennent à Paris.

## 2. Choisir le créneau
- Une vidéo sort **à la même minute** sur chaque réseau de sa marque (les comptes de la marque dans
  `donnees/comptes.json`). Une vidéo longue YouTube garde son propre créneau.
- Heure donnée avec ses minutes (« à 18h11 ») : prends-la telle quelle. Heure ronde (« à 18h », « 19h ») : garde l'heure
  et tire une minute au hasard dans cette heure, entre 01 et 19 et jamais un multiple de 5 (18:07, 19:13). Jamais 18:00
  ni 18:30 dans le Planning. Deux marques au même créneau prennent des minutes différentes.
- Sans heure (« au prochain créneau », bouton Programmer) : le meilleur créneau futur, libre sur **tous** les comptes
  concernés. Libre = aucune autre publication du même compte à moins de 30 min, et le compte n'a pas atteint son `cap` ce
  jour-là. Un créneau à moins de 10 min de maintenant ne compte pas.
- Le meilleur créneau, dans cet ordre :
  1. **Tes chiffres** : si `donnees/stats/<marque>/<réseau>.json` a au moins 10 vidéos publiées avec leur heure, prends
     les plages (semaine ou week-end, heure de Paris) où tes vidéos font la médiane de vues la plus haute. Dis lesquelles,
     sans inventer de chiffre.
  2. Sinon, les plages fortes habituelles : en semaine **18:00 à 20:59** d'abord, puis **12:00 à 13:29** ; le week-end
     **10:00 à 12:59** puis **17:00 à 20:59**. Le matin (07:30 à 08:59) seulement pour une deuxième vidéo du même jour.
  3. Jamais entre 22:30 et 07:30 : une vidéo qui sort la nuit meurt avant que ton public se réveille.
- **Au plus 2 vidéos par jour et par marque** ; la deuxième va dans l'autre plage du jour, au moins 4 h après la première.
- Varie les minutes d'un jour à l'autre (19:07, 18:11, 20:04, 12:04, 12:09) : jamais 00 ni 30.
- Hermes applique ces mêmes règles pour la fenêtre Programmer du Studio :
  `curl -s "http://127.0.0.1:4900/api/planning/creneaux?slug=<slug>&jour=AAAA-MM-JJ&reseaux=tiktok,instagram,youtube-shorts"`
  rend les heures libres de ce jour sur tous les comptes cochés (`heures`, la meilleure avec `conseille: true`) et le
  prochain bon créneau (`prochain`). Pour « au prochain créneau », `prochain` est ta réponse de départ ; croise-la avec
  tes chiffres (point 1) si tu en as.
- Instant imposé (`quand=<ISO>` venu de `/publication <slug> programmer`) : l'élève l'a choisi dans la fenêtre, prends-le
  tel quel.

## 3. Décaler ce qui gêne
- Si l'heure voulue est prise sur un compte (même minute, ou cap atteint), décale **l'autre** publication (celle déjà
  prévue, si aucune de ses cibles n'est `publie` ni `en-cours`) au créneau libre suivant, et dis-le clairement :
  « J'ai décalé “Ma routine du matin” de 12:04 à 19:07 pour laisser la place. »
- Ne déplace jamais une publication sortie ou en cours : l'API le refuse (409). C'est alors la nouvelle vidéo qui change
  d'heure.
- Si le cap du jour est plein partout, propose le lendemain au lieu de dépasser. L'élève peut forcer : alors tu le fais
  et tu signales le dépassement.

## 4. Écrire, par l'API
- Déplacer : `curl -s -X PATCH -H "content-type: application/json" -H "origin: http://127.0.0.1:4900" -d '{"quand":"2026-11-02T11:04:00.000Z"}' http://127.0.0.1:4900/api/publications/<id>`
  (`quand` en UTC : 12:04 à Paris = 11:04 UTC l'hiver, 10:04 l'été ; `null` remet en banque).
- Anti-doublon : jamais deux publications du même projet pour le même compte au même créneau ; tu déplaces l'existante.
- `contenu/projets/<slug>/projet.json` : `statut` = `publication` s'il n'y était pas encore.

## 5. Répondre
Un récapitulatif court, en français, sans tiret cadratin ni demi-cadratin :
« C'est programmé : “Titre” sort aujourd'hui à 19h07 sur Instagram, TikTok et YouTube Shorts. »
Puis, s'il y a lieu, une ligne par point :
- ce qui partira tout seul (comptes `connecte: true`) et ce que l'élève poste à la main (avec le dossier
  `contenu/projets/<slug>/publication/<plateforme>/`) ;
- ce que tu as décalé ;
- un cap dépassé ou un créneau refusé ;
- si `publieur` est absent ou à l'arrêt : « Le publieur ne tourne pas encore : rien ne partira tout seul. Installe les
  tâches planifiées (Installer les taches.cmd). »
- un compte sans canal Buffer : « Ton compte <réseau> n'est pas relié à Buffer : lance
  `node outils/buffer.mjs canaux --ecrire`. »
Tout est visible dans le Planning de Hermes, où l'élève peut glisser une carte pour la déplacer.

## Lancé en arrière-plan
`/planifier` n'a pas de travail à lui : il tourne dans l'étape `planning` du travail `programmer`
(`/publication <slug> programmer …`, voir ce skill). Le JSON de `fini` est celui de `/publication` :
`{ slug, quand, reseaux, publications, mot, decales, message }`.
