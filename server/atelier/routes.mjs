// Atelier de production : idées, projets, prises du Recorder,
// retours du Studio, terminal Claude, presse-papiers. Les fichiers vivent dans contenu/ ;
// le planning, lui, est celui de Hermes (donnees/publications).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { WebSocketServer } from 'ws'
import { CONTENU, DONNEES, PORT_DEV, RACINE } from './config.mjs'
import {
  ajouterCommentaire, chemins, creerProjet, ecrireScript, ecrireTexteADire, lireProjet, lirePoles,
  listerIdees, listerProjets, listerRendus3d, listerVeille, majCommentaire, majIdee, majProjet, supprimerCommentaire,
} from './contenu.mjs'
import { ecrireReglages, journaliser, lireJournal, lireReglages } from './db.mjs'
import * as evenements from './evenements.mjs'
import { cheminSur, ecrireJSON, horodatage } from './fichiers.mjs'
import * as raccourci from './raccourci.mjs'
import * as terminal from './terminal.mjs'

const erreur = (message, status) => Object.assign(new Error(message), { status })
const json = express.json({ limit: '25mb' })
// Même contrat que l'orchestrateur : la valeur rendue devient la réponse, une erreur garde son statut.
const route = (fn) => async (req, res) => {
  try {
    const r = await fn(req, res)
    if (!res.headersSent) res.json(r ?? { ok: true })
  } catch (e) {
    if (!e.status) console.error(e)
    res.status(e.status || 500).json({ erreur: e.message })
  }
}

// Seul ce PC, par l'adresse locale et le port du serveur (ou celui de Vite en développement), peut lui parler :
// le contrôle d'hôte bloque le « DNS rebinding », le contrôle d'origine bloque les sites tiers (le terminal exécute des commandes).
function ports(req) {
  return [req.socket.localPort, PORT_DEV]
}
const hoteAutorise = (req) => ports(req).some((p) => req.headers.host === `127.0.0.1:${p}` || req.headers.host === `localhost:${p}`)
const origineAutorisee = (req, origine) => ports(req).some((p) => origine === `http://127.0.0.1:${p}` || origine === `http://localhost:${p}`)

export function garde(req, res, next) {
  if (!hoteAutorise(req)) return res.status(403).json({ erreur: 'Hôte refusé' })
  const origine = req.headers.origin
  if (!['GET', 'HEAD'].includes(req.method) && origine && !origineAutorisee(req, origine)) return res.status(403).json({ erreur: 'Origine refusée' })
  next()
}

export function brancherAtelier(app) {
  app.get('/api/etat', route(async () => {
    const [poles, idees, veille, projets] = await Promise.all([lirePoles(), listerIdees(), listerVeille(), listerProjets()])
    return { poles, idees, veille, projets, calendrier: [], journal: lireJournal(40), terminal: terminal.etat(), racine: RACINE }
  }))

  // ---------- Projets ----------
  app.get('/api/projets/:slug', route((req) => lireProjet(req.params.slug)))
  app.post('/api/projets', json, route(async (req) => {
    const slug = await creerProjet(req.body ?? {})
    journaliser('projet', `Projet créé : ${req.body.titre}`, slug)
    return { slug }
  }))
  app.patch('/api/projets/:slug', json, route((req) => majProjet(req.params.slug, req.body ?? {})))
  app.put('/api/projets/:slug/script', json, route(async (req) => {
    await ecrireScript(req.params.slug, req.body?.texte)
    const p = await lireProjet(req.params.slug, { complet: false })
    if (p.statut === 'idee') await majProjet(req.params.slug, { statut: 'script' })
  }))
  // Texte à dire corrigé depuis le téléprompteur : seule cette section de script.md est réécrite.
  app.put('/api/projets/:slug/texte', json, route((req) => ecrireTexteADire(req.params.slug, req.body?.lignes, req.body?.avant)))

  // Prise enregistrée par le Recorder : le corps de la requête est la vidéo brute.
  app.post('/api/projets/:slug/rushes', route(async (req) => {
    const ext = ['webm', 'mp4', 'mov'].includes(req.query.ext) ? req.query.ext : 'webm'
    const dossier = path.join(chemins.projet(req.params.slug), 'rushes')
    await fsp.mkdir(dossier, { recursive: true })
    // Mode atelier : une même prise a deux pistes (écran et caméra) qui partagent leur horodatage.
    const prise = /^\d{8}-\d{6}$/.test(req.query.prise ?? '') ? req.query.prise : horodatage()
    const piste = ['ecran', 'camera'].includes(req.query.piste) ? `-${req.query.piste}` : ''
    const nom = `prise-${prise}${piste}.${ext}`
    const cible = path.join(dossier, nom)
    const tmp = `${cible}.part`
    try {
      await pipeline(req, fs.createWriteStream(tmp))
      await fsp.rename(tmp, cible)
    } catch (e) {
      await fsp.rm(tmp, { force: true })
      throw e
    }
    const p = await lireProjet(req.params.slug, { complet: false })
    if (['idee', 'script'].includes(p.statut)) await majProjet(req.params.slug, { statut: 'tournage' })
    journaliser('prise', `Prise enregistrée (${Math.round(Number(req.query.duree) || 0)} s) : ${p.titre}`, req.params.slug)
    return { nom, fichier: `projets/${req.params.slug}/rushes/${nom}` }
  }))
  // Marqueurs d'étapes posés pendant une prise (mode atelier) : chapitres pour le montage.
  app.post('/api/projets/:slug/rushes/marqueurs', json, route(async (req) => {
    const prise = req.query.prise
    if (!/^\d{8}-\d{6}$/.test(prise ?? '')) throw erreur('Prise invalide', 400)
    const marqueurs = (Array.isArray(req.body?.marqueurs) ? req.body.marqueurs : [])
      .slice(0, 500)
      .map((m) => ({ t: Math.max(0, Number(m.t) || 0), etape: Number(m.etape) || 0, titre: String(m.titre ?? '').slice(0, 200) }))
    await ecrireJSON(path.join(chemins.projet(req.params.slug), 'rushes', `prise-${prise}.marqueurs.json`), { prise, marqueurs })
    return { ok: true, nombre: marqueurs.length }
  }))
  app.delete('/api/projets/:slug/rushes/:nom', route(async (req) => {
    if (!/^[\w.-]+\.(webm|mp4|mov)$/i.test(req.params.nom)) throw erreur('Nom invalide', 400)
    const dossier = path.join(chemins.projet(req.params.slug), 'rushes')
    await fsp.rm(path.join(dossier, req.params.nom), { force: true })
    // Prise d'atelier : quand ses deux pistes sont parties, ses repères n'ont plus rien à décrire.
    const m = req.params.nom.match(/^prise-([\w-]+?)-(ecran|camera)\.\w+$/i)
    if (m) {
      const restes = (await fsp.readdir(dossier).catch(() => [])).filter((f) => f.startsWith(`prise-${m[1]}-`))
      if (!restes.length) await fsp.rm(path.join(dossier, `prise-${m[1]}.marqueurs.json`), { force: true })
    }
  }))

  // ---------- Retours du Studio ----------
  app.post('/api/projets/:slug/revues/:version/commentaires', json, route(async (req) => {
    const c = await ajouterCommentaire(req.params.slug, req.params.version, req.body ?? {})
    journaliser('retour', `Retour sur ${req.params.version} : ${c.texte || c.filtre || 'dessin'}`, req.params.slug)
    return c
  }))
  app.patch('/api/projets/:slug/revues/:version/commentaires/:id', json, route((req) => majCommentaire(req.params.slug, req.params.version, req.params.id, req.body ?? {})))
  app.delete('/api/projets/:slug/revues/:version/commentaires/:id', route((req) => supprimerCommentaire(req.params.slug, req.params.version, req.params.id)))

  app.get('/api/rendus3d', route(() => listerRendus3d()))
  app.patch('/api/idees/:slug', json, route((req) => majIdee(req.params.slug, req.body ?? {})))

  // ---------- Réglages du Recorder ----------
  app.get('/api/reglages', route(() => lireReglages()))
  app.put('/api/reglages', json, route((req) => ecrireReglages(req.body)))

  // ---------- Explorateur Windows ----------
  app.post('/api/ouvrir', json, route(async (req) => {
    const cible = cheminSur(CONTENU, req.body?.chemin ?? '')
    const args = req.body?.selectionner ? [`/select,${cible}`] : [cible]
    spawn('explorer.exe', args, { detached: true, stdio: 'ignore' }).unref()
  }))

  // ---------- Captures et presse-papiers (pour le terminal Claude) ----------
  const CAPTURES = path.join(CONTENU, '.captures')
  const nouvelleCapture = (ext) => path.join(CAPTURES, `capture-${horodatage()}-${Math.random().toString(36).slice(2, 6)}.${ext}`)
  app.post('/api/captures', route(async (req) => {
    const types = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
    const ext = types[req.headers['content-type']]
    if (!ext) throw erreur('Format d’image non pris en charge', 415)
    await fsp.mkdir(CAPTURES, { recursive: true })
    const cible = nouvelleCapture(ext)
    let taille = 0
    req.on('data', (b) => {
      taille += b.length
      if (taille > 30 * 1024 * 1024) req.destroy(new Error('Image trop lourde (30 Mo maximum)'))
    })
    await pipeline(req, fs.createWriteStream(cible))
    return { chemin: cible }
  }))
  // Raccourci global Ctrl+Alt+M pour les marqueurs d'étape (mode atelier du Recorder).
  app.post('/api/raccourci', json, route((req) => ({ etat: req.body?.actif ? raccourci.activer() : raccourci.desactiver() })))
  app.get('/api/raccourci', route(() => ({ etat: raccourci.etatRaccourci() })))
  // Image du presse-papiers de Windows, lue par le serveur : ne dépend pas de ce que Chrome expose au collage.
  app.post('/api/captures/presse-papiers', route(async () => {
    await fsp.mkdir(CAPTURES, { recursive: true })
    const cible = nouvelleCapture('png')
    const script = fileURLToPath(new URL('./presse-papiers.ps1', import.meta.url))
    const sortie = await new Promise((ok) => {
      const p = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script, '-Sortie', cible], { windowsHide: true })
      let txt = ''
      p.stdout.on('data', (d) => (txt += d))
      p.on('close', () => ok(txt.trim()))
      setTimeout(() => p.kill(), 10000)
    })
    if (sortie !== 'OK') throw erreur(sortie === 'AUCUNE' ? 'Pas d’image dans le presse-papiers' : `Presse-papiers illisible : ${sortie}`, 404)
    return { chemin: cible }
  }))
  // Historique du presse-papiers Windows (Win+V) : on exporte ses images pour choisir laquelle coller.
  const HISTORIQUE = path.join(CAPTURES, 'historique')
  app.get('/api/presse-papiers/historique', route(async () => {
    const script = fileURLToPath(new URL('./historique_presse_papiers.py', import.meta.url))
    const sortie = await new Promise((ok) => {
      const p = spawn('python', ['-X', 'utf8', script, HISTORIQUE, '--max', '12'], { windowsHide: true })
      let txt = ''
      p.stdout.on('data', (d) => (txt += d))
      p.on('error', () => ok(''))
      p.on('close', () => ok(txt.trim()))
      setTimeout(() => p.kill(), 15000)
    })
    let r
    try {
      r = JSON.parse(sortie)
    } catch {
      r = { etat: 'erreur', images: [], message: 'Historique illisible' }
    }
    return { etat: r.etat, message: r.message, images: r.images.map((_, i) => ({ n: i, url: `/api/presse-papiers/image/${i}?t=${Date.now()}` })) }
  }))
  app.get('/api/presse-papiers/image/:n', (req, res) => {
    const n = Number.parseInt(req.params.n, 10)
    if (!(n >= 0 && n < 50)) return res.status(400).end()
    res.sendFile(path.join(HISTORIQUE, `historique-${String(n).padStart(2, '0')}.png`), { dotfiles: 'allow', headers: { 'cache-control': 'no-store' } }, (e) => e && !res.headersSent && res.status(404).end())
  })
  app.post('/api/presse-papiers/coller', json, route(async (req) => {
    const n = Number.parseInt(req.body?.n, 10)
    if (!(n >= 0 && n < 50)) throw erreur('Image invalide', 400)
    const cible = nouvelleCapture('png')
    await fsp.copyFile(path.join(HISTORIQUE, `historique-${String(n).padStart(2, '0')}.png`), cible)
    return { chemin: cible }
  }))
  // Miniature d'une capture (le dossier .captures n'est pas servi par /media).
  app.get('/api/captures/:nom', (req, res) => {
    if (!/^capture-[\w-]+\.(png|jpg|webp|gif)$/.test(req.params.nom)) return res.status(400).end()
    res.sendFile(path.join(CAPTURES, req.params.nom), { dotfiles: 'allow' }, (e) => e && !res.headersSent && res.status(404).end())
  })

  // ---------- Terminal Claude ----------
  app.post('/api/terminal/message', json, route((req) => {
    const images = (Array.isArray(req.body?.images) ? req.body.images : []).slice(0, 10).map((c) => {
      const abs = path.resolve(String(c))
      if (!abs.startsWith(CAPTURES + path.sep)) throw erreur('Image hors du dossier des captures', 400)
      return abs
    })
    terminal.envoyerMessage(images, req.body?.texte)
  }))
  // Modèle, effort et limites de session, transmis par la barre d'état de Claude Code (statut-claude.mjs).
  app.get('/api/claude/statut', route(async () => {
    const t = terminal.etat()
    let s = {}
    try {
      s = JSON.parse(await fsp.readFile(path.join(DONNEES, 'statut-claude.json'), 'utf8'))
    } catch {
      /* pas encore reçu */
    }
    return { modele: s.modele ?? t.modele ?? null, effort: s.effort ?? t.effort ?? null, cinqHeures: s.cinqHeures ?? null, septJours: s.septJours ?? null, maj: s.maj ?? null }
  }))
  app.post('/api/terminal/envoyer', json, route((req) => terminal.envoyer(req.body?.texte, { entree: req.body?.entree !== false })))
  app.post('/api/terminal/relancer', json, route((req) => terminal.demarrer(req.body?.mode ?? 'claude')))

  // ---------- Fichiers du contenu (vidéos avec lecture partielle pour la timeline) ----------
  app.use('/media/contenu', express.static(CONTENU, { dotfiles: 'ignore', acceptRanges: true, fallthrough: false, maxAge: 0 }))
}

// Événements de fichiers et terminal passent par WebSocket, avec le même garde que l'API.
export function brancherSockets(serveur) {
  const wss = new WebSocketServer({ noServer: true })
  serveur.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://local')
    const autorise = hoteAutorise(req) && origineAutorisee(req, req.headers.origin)
    if (!autorise || !['/ws/terminal', '/ws/evenements'].includes(pathname)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => (pathname === '/ws/terminal' ? terminal.brancher(ws) : evenements.brancher(ws)))
  })
  evenements.surveiller()
}

export function arreterAtelier() {
  terminal.arreter()
  raccourci.desactiver()
  evenements.arreterSurveillance()
}
