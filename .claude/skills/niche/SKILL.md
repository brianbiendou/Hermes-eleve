---
name: niche
description: Décrit la niche de ta marque dans Hermes (contenu/poles.json, champ niche - description, sujets, mots-clés) puis propose 10 à 20 vrais comptes à suivre par réseau (Instagram, TikTok, YouTube), vérifiés sur le web, gros et moyens, dans ta langue, et les ajoute à ta veille (donnees/veille/<réseau>/comptes.json) seulement après ton accord. Utiliser pour « /niche », « /niche <description de ma niche> », « change ma niche », « trouve-moi des comptes à suivre », au premier démarrage de Hermes.
---

# /niche [ta niche en quelques mots] [marque=<id>]

La niche dit à Hermes de quoi parle ta marque : la veille classe les vidéos des comptes que tu suis selon ses sujets,
`/idees` et `/remake` écrivent pour ce public. Tant qu'elle est vide, la veille range tout dans des sujets génériques.

`marque` = l'id d'une marque de `contenu/poles.json` (par défaut la première, `moi`).

## 1. Comprendre la niche
- Lis `contenu/poles.json` (la marque visée : `nom`, `description`, `niche`) et les comptes déjà suivis
  (`donnees/veille/<instagram|tiktok|youtube>/comptes.json`, ceux dont `marque` est cette marque).
- Si l'élève a donné sa niche dans la commande, pars de là. Sinon, pose **une seule question**, en tutoyant :
  « En deux ou trois phrases : de quoi parlent tes vidéos, à qui elles s'adressent, et qu'est-ce que tu veux qu'ils
  fassent après (s'abonner, acheter, te contacter) ? Dans quelle langue tu publies ? »
- Lancé en arrière-plan (personne ne peut répondre) et rien de donné : arrête-toi avec
  `node outils/suivi.mjs "<état>" erreur "Décris ta niche : /niche <ta niche en deux phrases>"`.

## 2. Écrire la niche
Construis :
- `description` : 2 ou 3 phrases simples (sujets, public, ce que la marque vend ou veut faire faire), 600 caractères au plus ;
- `sujets` : 5 à 12 sujets de la niche, ids courts **sans accents ni espaces** (`[a-z0-9-]`, 30 caractères au plus),
  par exemple `recettes-rapides`, `batch-cooking`, `nutrition` ;
- `motsCles` : pour chaque sujet, 8 à 25 mots ou expressions qu'on trouve dans les titres, légendes et hashtags des
  vidéos de ce sujet, dans la langue de l'élève (et quelques mots anglais courants du milieu). C'est le classement de
  secours quand Claude n'a pas encore lu une vidéo : des mots précis, pas des mots vides (« vidéo », « astuce »).

Écris-la de préférence par l'API quand Hermes tourne (elle valide et garde poles.json et comptes.json cohérents) :
`curl -s -X PUT -H "content-type: application/json" -H "origin: http://127.0.0.1:4900" -d '<json>' http://127.0.0.1:4900/api/marque`
avec `{ "id": "<marque>", "niche": { "description", "sujets", "motsCles" } }` (et `description` de la marque si elle
commence encore par « À remplir »). Sinon écris directement le champ `niche` de cette marque dans `contenu/poles.json`
(JSON valide, UTF-8, sans toucher aux autres marques). Montre à l'élève la niche écrite en 6 lignes au plus.

## 3. Trouver les comptes à suivre
But : 10 à 20 comptes **par réseau** (Instagram, TikTok, YouTube), de vrais créateurs actifs de la niche, dans la langue
de l'élève, qui publient des vidéos courtes. Un mélange : 3 à 6 gros comptes (ceux qui font la tendance) et surtout des
comptes moyens (10 000 à 300 000 abonnés), dont les vidéos qui percent sont plus faciles à refaire.
- Cherche sur le web (WebSearch : « meilleurs créateurs <niche> TikTok », « <niche> youtubeur français », classements,
  articles récents) et note les pseudos exacts.
- **Vérifie chaque compte, aucun pseudo inventé** :
  - YouTube : `yt-dlp --flat-playlist -I 1:5 --print "%(title)s | %(view_count)s" "https://www.youtube.com/@<pseudo>/shorts"`
    (et `/videos` si la chaîne ne fait pas de Shorts) : la chaîne existe, publie encore, et ses vues ;
  - TikTok : `yt-dlp --flat-playlist -I 1:5 -J "https://www.tiktok.com/@<pseudo>"` (si TikTok bloque, WebFetch de la
    page publique du compte ou d'un article qui le cite) ;
  - Instagram : WebFetch ou WebSearch `site:instagram.com <pseudo>` ; Instagram bloque souvent les robots : un compte
    qu'on ne peut pas vérifier part avec `"aVerifier": true` et la mention « à vérifier » dans le tableau.
  - Écarte : compte inactif depuis plus de 3 mois, hors niche, dans une autre langue (sauf 2 ou 3 comptes anglais de
    référence si la niche s'y prête, signalés comme tels), compte de marque sans créateur, contenu choquant.
- Ne propose pas un compte déjà suivi.
- Présente un tableau par réseau : pseudo, nom, abonnés (ce que tu as pu lire, sinon « inconnu »), pourquoi le suivre en
  une ligne, gros ou moyen. **Aucun chiffre inventé.**
- Demande : « Je les ajoute tous à ta veille ? Tu peux aussi m'en retirer ou m'en demander d'autres. » Lancé en
  arrière-plan : n'ajoute rien, finis par `fini` avec la liste proposée.

## 4. Ajouter, seulement après l'accord de l'élève
Pour chaque compte accepté, ajoute une entrée dans `donnees/veille/<réseau>/comptes.json` (`{ "comptes": [ … ] }`,
relis le fichier juste avant de l'écrire, garde les autres champs et les comptes existants, JSON valide en UTF-8) :
```json
{ "handle": "<pseudo en minuscules, sans @>", "nom": "<nom affiché>", "marque": "<id de la marque>", "secondaire": null,
  "niche": true, "langue": "fr", "note": "<pourquoi le suivre, une ligne>", "source": "skill /niche",
  "ajouteLe": "<AAAA-MM-JJ>" }
```
(ajoute `"aVerifier": true` pour un compte Instagram non vérifié). Pour YouTube, `handle` = le @ de la chaîne sans
le @ (ou son id `UC…`). Hermes tourne : tu peux aussi passer par
`POST http://127.0.0.1:4900/api/reseaux/<réseau>/comptes` avec `{ "handle", "marque", "niche": true, "note" }`
(même en-tête `origin` que plus haut), puis compléter `nom`, `langue` et `source` dans le fichier.

## 5. Conclure
Réponds en 6 lignes au plus : la niche écrite, le nombre de comptes ajoutés par réseau, puis la suite :
- « Lance ta première veille : bouton Actualiser dans Réseaux, ou `node outils/moteurs/veille.mjs` (quelques minutes). »
- « Pour TikTok et Instagram, connecte-toi une fois dans le navigateur de Hermes :
  `node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com` (puis la même chose avec
  https://www.instagram.com). »
- « Ensuite, les vidéos qui ont percé apparaissent dans Réseaux > <réseau> > Inspirations : bouton Refaire. »

## Lancé en arrière-plan
Consignes de suivi à la fin de la demande (`node outils/suivi.mjs … etape <id>`), étapes `niche`, `comptes`, `ajout`.
Personne ne peut répondre : n'ajoute aucun compte sans accord écrit dans la demande (« ajoute-les », « oui »). Termine par
`fini` avec `{"marque":"<id>","sujets":[…],"proposes":{"instagram":n,"tiktok":n,"youtube":n},"ajoutes":{…}}`.
