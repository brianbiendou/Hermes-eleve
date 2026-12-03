// Lecture brute d'un projet pour le Planning : sa fiche et son dossier de publication.
import path from 'node:path'
import { chemins } from './contenu.mjs'
import { lireJSON } from './fichiers.mjs'

export async function lireProjetBrut(slug) {
  const dossier = chemins.projet(slug)
  const [projet, plan] = await Promise.all([
    lireJSON(path.join(dossier, 'projet.json'), null),
    lireJSON(path.join(dossier, 'publication', 'plan.json'), null),
  ])
  return { projet, plan }
}
