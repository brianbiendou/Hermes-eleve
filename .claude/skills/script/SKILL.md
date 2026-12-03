---
name: script
description: Écrit ou retravaille le script d'un projet vidéo (contenu/projets/<slug>/script.md) - hook noté, texte à dire pour le téléprompteur, visuels plan par plan, légende. Utiliser pour « /script <slug> », « écris le script », « retravaille le hook ».
---

# /script <slug>

**Objectif principal : convertir.** Lis `contenu/CONVERSION.md` et `contenu/apprentissages/conversion.md` : le script
ouvre une question que le résultat ferme, finit par un seul appel à l'action dit et écrit juste après ce résultat, et la
légende le répète.

## Lire avant d'écrire
- `contenu/projets/<slug>/projet.json` (marque, format, hook éventuel), l'idée d'origine (`contenu/idees/<idee>.json` :
  sources, pourquoi, structure), la marque dans `contenu/poles.json` (`description`, `niche` : sujets, public, ce
  qu'elle vend), le `style.json` de la marque (`contenu/styles/<id>/`).
- Les faits : uniquement des chiffres sourcés (fichiers du projet, liens). Si un chiffre manque, écris le script sans.
- Si `script.md` existe déjà et que l'élève l'a modifié, pars de sa version.

## Ce que doit être une vidéo
- **On ne montre jamais comment faire.** On montre le résultat, on le présente, on donne envie. Aucun pas à pas, aucune
  commande à recopier, aucun « je t'explique comment ». Le « comment » se garde pour ce que l'élève vend (formation,
  service, accompagnement) ou pour une vidéo longue dédiée.
- La valeur arrive dans la première seconde : le résultat est à l'écran avant la première phrase.
- Tutoiement, phrases parlées, simples, une idée par phrase. Énergie, mais pas de ton vendeur.
- **Le texte colle au montage** : chaque phrase commente ce qu'on voit au même instant. Écris `## Visuels` d'abord, puis
  la phrase de chaque plan.
- **Donner envie : douleur, bascule, rêve, invitation** (détail dans `.claude/skills/reecrire/SKILL.md`) : diagnostique
  d'abord le format ; si c'est un outil, une méthode, un avant / après ou un gain, ouvre sur une douleur où le spectateur
  se reconnaît, fais arriver la solution comme la réponse, raconte la vie d'après avec les vrais gains de l'élève. Un
  format-concept, un sketch ou une vidéo pour rire ne prend pas cette structure.
- **Une seule invitation, à la fin**, qui découle de la vidéo : s'abonner pour la suite, le lien en bio, ou commenter
  (une question à laquelle on a envie de répondre). Pousser à commenter aide : « Dis-moi en commentaire si tu veux la
  partie 2. »
- Jamais de conte, de « il était une fois » ni de ton mièvre : moderne, crédible.

## Format de script.md
```
# <Titre de travail>

## Hook
- À l'écran (première image, déjà en mouvement) : …
- Texte écran : « … »
- Note : 9/10. Variantes : 1) … (8/10) 2) … (7/10)

## Texte à dire
Une phrase par ligne. C'est exactement ce que le téléprompteur affiche.
Chaque ligne dure 4 secondes maximum à l'oral (environ 10 mots).
…

## Visuels
1. (ligne 1) Zone haute : … · Son : …
2. (ligne 2) …

## Légende
Brouillon de légende pour TikTok et Reels, 3 à 5 hashtags.

## Sources
- chaque fait cité, avec son fichier ou son lien
```
- Durées : vertical 30 à 50 s (75 à 130 mots) ; YouTube long 8 à 15 min avec chapitres dans `## Visuels`.
- Vidéo 100 % motion design (sans visage) : laisse `## Texte à dire` vide avec un commentaire `<!-- pas de voix -->` et
  détaille `## Visuels` et les textes à l'écran.
- Un plan 3D Blender seulement si le style de la marque en demande (gabarits : `/blender-3d`).
- Jamais de tiret cadratin ni demi-cadratin.

## Après
- `projet.json` : `hook` = texte du hook retenu ; `statut` = `tournage` (avec voix) ou `montage` (motion design pur).
- Réponds en 4 lignes : durée estimée, hook retenu, et « Ouvre le Recorder pour tourner :
  http://127.0.0.1:4900/#/contenu/recorder/<slug> ».
