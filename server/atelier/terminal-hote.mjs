// Hôte du terminal Claude : un petit processus à part, lancé par le serveur et détaché de lui.
// Il garde la session Claude Code vivante quand le serveur redémarre (code modifié par Claude
// lui-même, mise à jour…). Il n'écoute que 127.0.0.1 et exige une clé que seul le serveur
// connaît : une page web ne peut pas envoyer cet en-tête, donc ne peut pas s'y brancher.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { WebSocketServer } from 'ws'
import { DONNEES, HOTE, PORT_TERMINAL } from './config.mjs'
import * as session from './terminal-session.mjs'

export const PORT_HOTE = PORT_TERMINAL
const CLE = fs.readFileSync(path.join(DONNEES, 'terminal.cle'), 'utf8').trim()
// Sans nouvelles du serveur pendant ce délai, l'hôte s'arrête (et ferme Claude).
const INACTIVITE_MAX = 20 * 60 * 1000
let dernierContact = Date.now()

const lireCorps = (req) =>
  new Promise((ok) => {
    let brut = ''
    req.on('data', (d) => (brut += d))
    req.on('end', () => {
      try {
        ok(JSON.parse(brut || '{}'))
      } catch {
        ok({})
      }
    })
  })

const serveur = http.createServer(async (req, res) => {
  if (req.headers['x-cle'] !== CLE) return res.writeHead(403).end()
  dernierContact = Date.now()
  const repondre = (obj) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(obj ?? { ok: true }))
  const corps = req.method === 'POST' ? await lireCorps(req) : {}
  switch (req.url) {
    case '/etat':
      return repondre(session.etat())
    case '/envoyer':
      session.envoyer(corps.texte, { entree: corps.entree !== false })
      return repondre()
    case '/message':
      session.envoyerMessage(corps.images ?? [], corps.texte ?? '')
      return repondre()
    case '/relancer':
      return repondre(session.demarrer(corps.mode ?? 'claude', { cols: corps.cols || 120, rows: corps.rows || 32 }))
    default:
      res.writeHead(404).end()
  }
})

const wss = new WebSocketServer({ noServer: true })
serveur.on('upgrade', (req, socket, head) => {
  if (req.headers['x-cle'] !== CLE || req.url !== '/ws') {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
    socket.destroy()
    return
  }
  dernierContact = Date.now()
  wss.handleUpgrade(req, socket, head, (ws) => {
    session.brancher(ws)
    ws.on('message', () => (dernierContact = Date.now()))
  })
})

setInterval(() => {
  if (Date.now() - dernierContact > INACTIVITE_MAX && wss.clients.size === 0) {
    session.arreter()
    process.exit(0)
  }
}, 60_000).unref()

serveur.on('error', (e) => {
  // Un autre hôte tourne déjà : il garde la session, celui-ci s'efface.
  if (e.code === 'EADDRINUSE') process.exit(0)
  throw e
})
serveur.listen(PORT_HOTE, HOTE)
