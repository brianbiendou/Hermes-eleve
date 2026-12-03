#!/usr/bin/env node
// Avancement d'un travail de Claude en arrière-plan, affiché dans Hermes (server/travaux.mjs).
//   node outils/suivi.mjs donnees/travaux/<id>.json etape <id-étape> ["ce que tu fais"]
//   node outils/suivi.mjs donnees/travaux/<id>.json message "texte"
//   node outils/suivi.mjs donnees/travaux/<id>.json fini ['{"slug":"…"}']
//   node outils/suivi.mjs donnees/travaux/<id>.json erreur "pourquoi, et ce que tu dois décider"
// N'écrit que dans donnees/travaux/ (ou HERMES_DONNEES/travaux/).
import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const RACINE = path.resolve(import.meta.dirname, '..')
const TRAVAUX = path.join(process.env.HERMES_DONNEES || path.join(RACINE, 'donnees'), 'travaux')

export function appliquer(etat, action, valeur, detail, maintenant = new Date()) {
  const etapes = etat.etapes ?? []
  if (action === 'etape') {
    const i = etapes.findIndex((e) => e.id === valeur)
    if (i < 0) throw new Error(`Étape inconnue : ${valeur} (connues : ${etapes.map((e) => e.id).join(', ')})`)
    return {
      ...etat,
      etape: valeur,
      message: detail || etapes[i].titre,
      etapes: etapes.map((e, j) => ({ ...e, statut: j < i ? 'fait' : j === i ? 'en-cours' : e.statut === 'fait' ? 'fait' : 'a-faire' })),
    }
  }
  if (action === 'message') return { ...etat, message: String(valeur ?? '') }
  if (action === 'fini') {
    let resultat = null
    if (valeur) {
      try {
        resultat = JSON.parse(valeur)
      } catch {
        resultat = { texte: String(valeur) }
      }
    }
    return { ...etat, statut: 'fini', etape: null, message: 'Terminé', resultat, etapes: etapes.map((e) => ({ ...e, statut: 'fait' })), fin: maintenant.toISOString() }
  }
  if (action === 'erreur') return { ...etat, statut: 'erreur', message: String(valeur || 'Erreur'), fin: maintenant.toISOString() }
  throw new Error(`Action inconnue : ${action} (etape, message, fini, erreur)`)
}

function principal() {
  const [cible, action, valeur, detail] = process.argv.slice(2)
  const fichier = path.resolve(RACINE, cible ?? '')
  if (path.dirname(fichier) !== TRAVAUX || !fichier.endsWith('.json')) throw new Error(`Fichier hors de ${TRAVAUX}`)
  const etat = JSON.parse(readFileSync(fichier, 'utf8'))
  const suivant = appliquer(etat, action, valeur, detail)
  const tmp = `${fichier}.${randomBytes(4).toString('hex')}.tmp`
  writeFileSync(tmp, JSON.stringify(suivant, null, 2) + '\n')
  // Sous Windows, le renommage échoue quand Hermes lit l'état au même instant : on réessaie un peu.
  for (let essai = 0; ; essai++) {
    try {
      renameSync(tmp, fichier)
      break
    } catch (e) {
      if (essai >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
  console.log(`${suivant.statut} · ${suivant.message}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    principal()
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
