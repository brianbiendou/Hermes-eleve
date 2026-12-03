// Surveille contenu/ et prévient l'interface quand un fichier change
// (Claude qui écrit un script, livre une version, prépare un dossier de publication…).
import fs from 'node:fs'
import path from 'node:path'
import { CONTENU } from './config.mjs'
import { journaliser } from './db.mjs'

const clients = new Set()
let enAttente = new Set()
let minuteur = null
const versionsVues = new Set()
let surveillant = null

function diffuser() {
  const chemins = [...enAttente]
  enAttente = new Set()
  minuteur = null
  const s = JSON.stringify({ type: 'changement', chemins })
  for (const ws of clients) if (ws.readyState === 1) ws.send(s)
}

function noterVersion(rel) {
  const m = rel.match(/^projets\/([a-z0-9-]+)\/versions\/(v\d+)\.(mp4|webm|mov)$/i)
  if (!m || versionsVues.has(rel)) return
  fs.stat(path.join(CONTENU, rel), (err, s) => {
    if (err || !s.isFile() || versionsVues.has(rel)) return
    versionsVues.add(rel)
    journaliser('version', `Nouvelle version ${m[2]} prête à revoir`, m[1])
  })
}

export function surveiller() {
  fs.mkdirSync(CONTENU, { recursive: true })
  // Les versions déjà présentes au démarrage ne sont pas « nouvelles ».
  try {
    for (const d of fs.readdirSync(path.join(CONTENU, 'projets'))) {
      for (const f of fs.readdirSync(path.join(CONTENU, 'projets', d, 'versions'), { withFileTypes: true }))
        versionsVues.add(`projets/${d}/versions/${f.name}`)
    }
  } catch {
    /* pas encore de projets */
  }
  surveillant?.close()
  const w = fs.watch(CONTENU, { recursive: true }, (_type, nom) => {
    if (!nom) return
    const rel = nom.split(path.sep).join('/')
    if (rel.endsWith('.tmp') || rel.startsWith('.captures/')) return
    enAttente.add(rel)
    noterVersion(rel)
    if (!minuteur) minuteur = setTimeout(diffuser, 250)
  })
  w.on('error', (e) => console.error('[surveillance]', e.message))
  surveillant = w
}

// Arrête la surveillance de contenu/ (arrêt du serveur, fin d'un test qui a branché les WebSocket).
export function arreterSurveillance() {
  surveillant?.close()
  surveillant = null
  clearTimeout(minuteur)
  minuteur = null
}

// Message ponctuel à toutes les pages ouvertes (raccourci global, état d'un outil…).
export function diffuserMessage(msg) {
  const s = JSON.stringify(msg)
  for (const ws of clients) if (ws.readyState === 1) ws.send(s)
}

export function brancher(ws) {
  clients.add(ws)
  ws.on('close', () => clients.delete(ws))
}
