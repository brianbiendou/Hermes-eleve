// Côté serveur, le terminal n'est qu'un relais vers l'hôte du terminal (terminal-hote.mjs),
// un processus détaché qui garde la session Claude vivante quand ce serveur redémarre.
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { DONNEES, HOTE, PORT_TERMINAL } from './config.mjs'

const PORT_HOTE = PORT_TERMINAL
const BASE = `http://${HOTE}:${PORT_HOTE}`
const SCRIPT_HOTE = fileURLToPath(new URL('./terminal-hote.mjs', import.meta.url))

// Clé partagée avec l'hôte, créée une fois et gardée dans donnees/ (jamais servie au navigateur).
fs.mkdirSync(DONNEES, { recursive: true })
const fichierCle = path.join(DONNEES, 'terminal.cle')
if (!fs.existsSync(fichierCle)) fs.writeFileSync(fichierCle, crypto.randomBytes(32).toString('hex'))
const CLE = fs.readFileSync(fichierCle, 'utf8').trim()

let dernierEtat = { actif: false }

async function appel(chemin, corps) {
  const r = await fetch(BASE + chemin, {
    method: corps ? 'POST' : 'GET',
    headers: { 'x-cle': CLE, 'content-type': 'application/json' },
    body: corps ? JSON.stringify(corps) : undefined,
    signal: AbortSignal.timeout(3000),
  })
  if (!r.ok) throw new Error(`Hôte du terminal : ${r.status}`)
  return r.json()
}

let demarrage = null
// Démarre l'hôte s'il ne tourne pas encore, détaché du serveur pour survivre à ses redémarrages.
export function assurerHote() {
  if (demarrage) return demarrage
  demarrage = (async () => {
    try {
      dernierEtat = await appel('/etat')
      return
    } catch {
      /* pas encore lancé */
    }
    spawn(process.execPath, ['--disable-warning=ExperimentalWarning', SCRIPT_HOTE], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      cwd: path.dirname(SCRIPT_HOTE),
    }).unref()
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 150))
      try {
        dernierEtat = await appel('/etat')
        return
      } catch {
        /* encore en route */
      }
    }
    throw new Error('L’hôte du terminal ne démarre pas')
  })().finally(() => {
    demarrage = null
  })
  return demarrage
}

// État mis à jour régulièrement (sert aussi de signe de vie pour l'hôte).
setInterval(() => {
  appel('/etat')
    .then((e) => (dernierEtat = e))
    .catch(() => (dernierEtat = { ...dernierEtat, actif: false }))
}, 5000).unref()

export const etat = () => dernierEtat

export async function envoyer(texte, { entree = true } = {}) {
  await assurerHote()
  return appel('/envoyer', { texte, entree })
}
export async function envoyerMessage(images, texte) {
  await assurerHote()
  return appel('/message', { images, texte })
}
export async function demarrer(mode = 'claude', taille = {}) {
  await assurerHote()
  dernierEtat = await appel('/relancer', { mode, ...taille })
  return dernierEtat
}

// Relaie la WebSocket du navigateur vers celle de l'hôte, dans les deux sens.
export async function brancher(client) {
  const tampon = []
  const enAttente = (m) => tampon.push(m)
  client.on('message', enAttente)
  try {
    await assurerHote()
  } catch {
    client.close()
    return
  }
  const amont = new WebSocket(`ws://${HOTE}:${PORT_HOTE}/ws`, { headers: { 'x-cle': CLE } })
  amont.on('open', () => {
    client.off('message', enAttente)
    for (const m of tampon) amont.send(m.toString())
    client.on('message', (m) => amont.readyState === 1 && amont.send(m.toString()))
  })
  amont.on('message', (m) => client.readyState === 1 && client.send(m.toString()))
  amont.on('close', () => client.close())
  amont.on('error', () => client.close())
  client.on('close', () => amont.close())
}

// Le serveur s'arrête : l'hôte, lui, continue (c'est tout l'intérêt).
export function arreter() {}
