import fs from 'node:fs/promises'
import path from 'node:path'

// Résout un chemin relatif à `base` et refuse tout ce qui en sort (../, chemin absolu, lecteur).
export function cheminSur(base, relatif = '') {
  const cible = path.resolve(base, String(relatif).replace(/^[/\\]+/, ''))
  const racine = path.resolve(base)
  if (cible !== racine && !cible.startsWith(racine + path.sep)) {
    const err = new Error('Chemin hors de l’espace de travail')
    err.status = 400
    throw err
  }
  return cible
}

export function slugValide(slug) {
  return typeof slug === 'string' && /^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)
}

export function slugifier(texte) {
  return String(texte)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'sans-titre'
}

export async function existe(p) {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

export async function lireJSON(p, defaut = null) {
  try {
    const brut = await fs.readFile(p, 'utf8')
    return JSON.parse(brut.replace(/^﻿/, ''))
  } catch (e) {
    if (e.code === 'ENOENT') return defaut
    if (e instanceof SyntaxError) {
      // Fichier en cours d'écriture par Claude ou JSON cassé : on le signale sans planter la liste.
      return { ...(defaut ?? {}), _erreur: `JSON invalide : ${path.basename(p)}` }
    }
    throw e
  }
}

export async function lireTexte(p, defaut = null) {
  try {
    return await fs.readFile(p, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return defaut
    throw e
  }
}

const attendre = (ms) => new Promise((r) => setTimeout(r, ms))

// Écriture atomique : fichier temporaire puis renommage. Sous Windows, un fichier ouvert
// ailleurs (éditeur, antivirus) peut bloquer le renommage quelques millisecondes : on réessaie.
export async function ecrireFichier(p, contenu) {
  await fs.mkdir(path.dirname(p), { recursive: true })
  // Deux écritures du même fichier dans la même milliseconde (dépôts simultanés) ne doivent pas partager le temporaire.
  const tmp = `${p}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  await fs.writeFile(tmp, contenu)
  for (let essai = 0; ; essai++) {
    try {
      await fs.rename(tmp, p)
      return
    } catch (e) {
      if (essai >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        await fs.rm(tmp, { force: true })
        throw e
      }
      await attendre(40 * (essai + 1))
    }
  }
}

export async function ecrireJSON(p, donnees) {
  await ecrireFichier(p, JSON.stringify(donnees, null, 2) + '\n')
}

export async function listerDossier(p) {
  try {
    return await fs.readdir(p, { withFileTypes: true })
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
}

export async function infosFichier(p) {
  try {
    const s = await fs.stat(p)
    return { taille: s.size, date: s.mtime.toISOString() }
  } catch {
    return null
  }
}

export function horodatage(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`
}

export function aujourdhui(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}
