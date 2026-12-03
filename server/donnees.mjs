// Le disque est l'API : les tâches écrivent des JSON dans donnees/, le serveur les lit tels quels.
import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

export function dossierDonnees() {
  return process.env.HERMES_DONNEES ?? path.resolve(import.meta.dirname, '..', 'donnees')
}

export async function lireJSON(segments, defaut = null) {
  try {
    return JSON.parse(await readFile(path.join(dossierDonnees(), ...segments), 'utf8'))
  } catch {
    return defaut
  }
}

// Écrit puis renomme : une tâche qui lit en même temps ne voit jamais un fichier à moitié écrit.
export async function ecrireJSON(segments, valeur) {
  const fichier = path.join(dossierDonnees(), ...segments)
  await mkdir(path.dirname(fichier), { recursive: true })
  const tmp = `${fichier}.${randomBytes(4).toString('hex')}.tmp`
  await writeFile(tmp, JSON.stringify(valeur, null, 2) + '\n', 'utf8')
  // Sous Windows, le renommage échoue si un autre processus lit le fichier au même instant : on réessaie un peu.
  for (let essai = 0; ; essai++) {
    try {
      return await rename(tmp, fichier)
    } catch (e) {
      if (essai >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e
      await new Promise((r) => setTimeout(r, 50))
    }
  }
}

// Lit tous les .json d'un dossier ; un fichier illisible ou à moitié écrit est ignoré, pas fatal.
export async function lireDossier(...segments) {
  const dossier = path.join(dossierDonnees(), ...segments)
  let noms
  try {
    noms = await readdir(dossier)
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  const lus = await Promise.all(
    noms
      .filter((n) => n.endsWith('.json'))
      .map(async (n) => {
        try {
          return JSON.parse(await readFile(path.join(dossier, n), 'utf8'))
        } catch {
          return null
        }
      }),
  )
  return lus.filter(Boolean)
}
