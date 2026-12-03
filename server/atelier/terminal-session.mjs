// Session du terminal intégré (utilisée par terminal-hote.mjs, un processus à part qui survit
// aux redémarrages du serveur) : un vrai PowerShell sur ce PC, dans lequel on lance le binaire
// officiel `claude`. C'est Claude Code lui-même, avec ta connexion, pas une intégration tierce.
// On garde la fin de la sortie pour la rejouer quand la page se reconnecte.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pty from 'node-pty'
import { DONNEES, RACINE } from './config.mjs'

export const estActive = () => Boolean(session?.actif)

const TAILLE_MEMOIRE = 400_000
// Claude Code met quelques secondes à démarrer : un message tapé avant partirait dans PowerShell
// et se perdrait. On le garde jusqu'à ce que Claude affiche sa bannière (25 s au plus).
const SIGNE_PRET = /for shortcuts|with\s+\w+\s+effort|Claude Code v?\d/i
const ATTENTE_MAX = 25_000
let session = null
const clients = new Set()
const infos = { modele: null, effort: null }

// Modèle et effort affichés par Claude Code (bannière, /model, /effort), pour la barre du bas.
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g
function lireInfos(data) {
  const texte = data.replace(ANSI, '')
  const banniere = texte.match(/(Opus|Sonnet|Haiku|Fable)\s*([\d.]+)\s*with\s*(\w+)\s*effort/i)
  if (banniere) {
    infos.modele = `${banniere[1]} ${banniere[2]}`
    infos.effort = banniere[3].toLowerCase()
  }
  const modele = texte.match(/Set model to\s+([A-Za-z]+\s*[\d.]+)/i)
  if (modele) infos.modele = modele[1].replace(/([a-z])(\d)/i, '$1 $2')
  const effort = texte.match(/effort\s+(?:level\s+)?(?:set\s+)?to\s+(low|medium|high|xhigh|max)/i)
  if (effort) infos.effort = effort[1].toLowerCase()
}

function diffuser(msg) {
  const s = JSON.stringify(msg)
  for (const ws of clients) if (ws.readyState === 1) ws.send(s)
}

// Si le serveur a été lancé depuis une session Claude Code, ses marqueurs ne doivent pas
// passer au Claude du terminal (il se croirait sous-session et couperait l'historique).
function environnementPropre() {
  const env = { ...process.env, FORCE_COLOR: '1', COLORTERM: 'truecolor' }
  for (const cle of Object.keys(env)) {
    if (/^CLAUDE_?CODE/i.test(cle) || cle === 'CLAUDECODE') delete env[cle]
  }
  return env
}

function ecrireReglagesSession() {
  const fichier = path.join(DONNEES, 'claude-reglages.json')
  const script = fileURLToPath(new URL('./statut-claude.mjs', import.meta.url))
  fs.mkdirSync(DONNEES, { recursive: true })
  fs.writeFileSync(fichier, JSON.stringify({ statusLine: { type: 'command', command: `node "${script}"`, padding: 0, refreshInterval: 30 } }, null, 2))
  return fichier
}

export function demarrer(mode = 'claude', taille = { cols: 120, rows: 32 }) {
  arreter()
  const p = pty.spawn('powershell.exe', ['-NoLogo'], {
    name: 'xterm-256color',
    cols: taille.cols,
    rows: taille.rows,
    cwd: RACINE,
    env: environnementPropre(),
  })
  session = { pty: p, sortie: '', mode, demarreLe: Date.now(), actif: true, pret: mode === 'shell', enAttente: [] }
  const courante = session
  setTimeout(() => marquerPret(courante), ATTENTE_MAX)
  p.onData((data) => {
    session.sortie = (session.sortie + data).slice(-TAILLE_MEMOIRE)
    lireInfos(data)
    if (!courante.pret && SIGNE_PRET.test(data.replace(ANSI, ''))) setTimeout(() => marquerPret(courante), 800)
    diffuser({ type: 'sortie', data })
  })
  p.onExit(({ exitCode }) => {
    if (session?.pty === p) session.actif = false
    diffuser({ type: 'fin', code: exitCode })
  })
  // La barre d'état de cette session (modèle, effort, limites) part dans statut-claude.json pour le chat de Hermes.
  // Passée par --settings : tes autres sessions Claude Code gardent leur propre barre d'état.
  const reglages = ecrireReglagesSession()
  // Tout ce que Hermes lance tourne en Opus, effort medium.
  const base = `claude --model opus --effort medium --settings "${reglages}"`
  const commande = { claude: base, reprendre: `${base} --continue`, shell: null }[mode] ?? base
  if (commande) setTimeout(() => session?.pty === p && p.write(`${commande}\r`), 600)
  diffuser({ type: 'demarre', mode })
  return etat()
}

function marquerPret(s) {
  if (s.pret) return
  s.pret = true
  for (const f of s.enAttente.splice(0)) f()
}

// Exécute f quand Claude Code est prêt à lire la saisie (tout de suite s'il l'est déjà).
function quandPret(f) {
  if (!session?.actif) demarrer()
  const s = session
  if (s.pret) f(s.pty)
  else s.enAttente.push(() => session === s && f(s.pty))
}

export function arreter() {
  if (!session) return
  try {
    session.pty.kill()
  } catch {
    /* déjà fermé */
  }
  session = null
}

export function etat() {
  return session
    ? { actif: session.actif, mode: session.mode, demarreLe: session.demarreLe, ...infos }
    : { actif: false, ...infos }
}

export function ecrire(data) {
  if (!session?.actif) demarrer()
  session.pty.write(data)
}

// Envoie un message à Claude comme si tu l'avais tapé, puis Entrée.
// Le texte multiligne passe en « collage » (bracketed paste) pour ne pas être envoyé ligne par ligne.
export function envoyer(texte, { entree = true } = {}) {
  const t = String(texte ?? '')
  if (!t) return
  quandPret((p) => {
    if (t.includes('\n')) p.write(`\x1b[200~${t}\x1b[201~`)
    else p.write(t)
    // Laisse Claude Code traiter la saisie avant Entrée, sinon elle serait lue comme un retour à la ligne.
    if (entree) setTimeout(() => session?.pty === p && p.write('\r'), 250)
  })
}

// Message composé dans l'orchestrateur : chaque image part comme un fichier glissé (Claude Code
// la joint en [Image #n]), puis le texte, puis Entrée.
export function envoyerMessage(images = [], texte = '') {
  quandPret((p) => envoyerMorceaux(p, images, texte))
}

function envoyerMorceaux(p, images, texte) {
  const colle = (x) => `\x1b[200~${x}\x1b[201~`
  const etapes = []
  for (const chemin of images) etapes.push(() => p.write(colle(/\s/.test(chemin) ? `"${chemin}"` : chemin)))
  const t = String(texte ?? '').trim()
  if (t) etapes.push(() => p.write(t.includes('\n') ? colle(t) : (images.length ? ' ' : '') + t))
  etapes.push(() => p.write('\r'))
  etapes.forEach((f, i) => setTimeout(() => session?.pty === p && f(), i * 220))
}

export function redimensionner(cols, rows) {
  if (!session?.actif) return
  const c = Math.max(20, Math.min(400, Number(cols) || 80))
  const r = Math.max(5, Math.min(200, Number(rows) || 24))
  try {
    session.pty.resize(c, r)
  } catch {
    /* ignoré si le processus vient de se fermer */
  }
}

export function brancher(ws) {
  clients.add(ws)
  if (!session) demarrer()
  ws.send(JSON.stringify({ type: 'rejeu', data: session.sortie, etat: etat() }))
  ws.on('message', (brut) => {
    let msg
    try {
      msg = JSON.parse(brut.toString())
    } catch {
      return
    }
    if (msg.type === 'entree') ecrire(String(msg.data ?? ''))
    else if (msg.type === 'taille') redimensionner(msg.cols, msg.rows)
    else if (msg.type === 'relancer') demarrer(msg.mode, { cols: msg.cols || 120, rows: msg.rows || 32 })
  })
  ws.on('close', () => clients.delete(ws))
}
