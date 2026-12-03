---
name: reecrire
description: Réécrit un ou plusieurs scripts (contenu/projets/<slug>/script.md) pour qu'ils donnent envie - diagnostic du format d'abord (la méthode douleur, bascule, rêve, invitation ne s'applique que si le format s'y prête), puis réécriture en mots simples avec les vrais gains. Utiliser pour « réécris mes scripts », « repasse sur les scripts du Recorder », « applique douleur et rêve », et à chaque fois que /script ou /remake retravaillent un texte existant.
---

# /reecrire [slug…]

Sans slug : tous les scripts encore à tourner du Recorder (projets au statut `idee`, `script` ou `tournage`, non
rejetés : `GET http://127.0.0.1:4900/api/etat`).

Lis d'abord `CLAUDE.md` (ligne éditoriale), `contenu/CONVERSION.md`, la marque du projet dans `contenu/poles.json`
(`niche` : sujets, public, ce qu'elle vend) et `.claude/skills/script/SKILL.md` (format de script.md, le texte colle au
montage). Pars toujours de la version actuelle du script : l'élève les retouche lui-même.

## 1. Diagnostic : est-ce que la méthode colle à ce format ? (obligatoire, ne jamais l'appliquer bêtement)
Classe chaque script avant d'y toucher, et écris la décision dans le script (section « Réécriture du <date> » : format,
appliqué ou non, pourquoi).
- **Ne pas appliquer** (on garde le concept tel quel, on simplifie seulement les mots) :
  - les formats-concepts qu'on reprend parce qu'ils marchent : « dis ceci au lieu de cela », listes, mèmes, sketchs ;
  - les vidéos pour faire rire ;
  - les vidéos muettes sur un son, les démos sans voix ;
  - un script que l'élève a marqué à garder tel quel.
- **Appliquer** : les vidéos qui présentent un outil, une méthode, un avant / après, une transformation ou un gain.
- **Appliquer en douceur** : une vidéo d'actualité ou de démo : une phrase de douleur au début, une phrase de vie
  d'après à la fin, pas plus.

## 2. La structure : douleur, bascule, rêve, invitation
1. **Douleur (0 à 3 s, dans le hook ou juste après)** : une situation que le spectateur vit et dans laquelle il se
   reconnaît (« c'est moi, ça »), tirée de la niche de la marque. Dite avec empathie (« moi aussi j'étais là »), jamais
   pour culpabiliser ni insulter.
2. **Bascule (vers 20 à 30 %)** : la solution, le résultat ou la méthode de l'élève arrive comme la réponse. On montre
   le résultat, jamais le comment.
3. **Rêve, la vie d'après** : ce que ça change concrètement dans la semaine, pas une fonctionnalité. Avec les **vrais
   gains** de l'élève, jamais un chiffre inventé ; si un gain n'est pas sûr, écris-le sans chiffre et mets-le dans
   « À vérifier ».
4. **Invitation, une seule, à la fin** : s'abonner, le lien en bio, ou commenter (une question, un mot). Rien de tout
   ça au milieu.

## 3. Garde-fous
- Ne pas devenir « celui qui vend sa formation » : la douleur et le rêve servent l'histoire de la vidéo, ce ne sont pas
  un pitch. Ton « je partage ce que j'ai mis en place », jamais vendeur.
- Pas d'urgence par le prix dans les vidéos (codes promo, « le prix monte »).
- Preuve sociale : seulement de vrais retours (messages, chiffres) que l'élève a ; jamais inventés.
- **Mots simples**, phrases courtes faites pour être dites, une phrase par ligne pour le téléprompteur (10 à 12 mots au
  plus quand c'est possible). Aucun jargon. Jamais de tiret cadratin ni demi-cadratin.
- Garde les faits, les noms et la chute d'un remake (règle « même fond ») ; ce qui change est noté dans « Ce qui change
  par rapport à l'original ».

## 4. Après la réécriture
- Refais `## Visuels` pour qu'il colle au nouveau texte (un plan par phrase ; la douleur se montre aussi à l'image),
  mets à jour `## Hook`, `## Légende` et « À vérifier avant de tourner », et `hook` dans projet.json.
- Vérifie que le projet remonte dans `/api/etat` avec `aScript: true`.
- Compte rendu : pour chaque script, format, décision (appliqué, en douceur, non appliqué) et pourquoi, nouveau hook,
  durée estimée, ce qui reste à vérifier.
