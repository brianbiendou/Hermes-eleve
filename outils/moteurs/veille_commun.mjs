// Outils partagés par les relevés gratuits de la veille (YouTube par yt-dlp, TikTok et Instagram par le navigateur) :
// lire .env, les marques et leur niche (contenu/poles.json), lancer yt-dlp ou Chrome, garder les miniatures, fusionner
// sans perte et écrire les fichiers que lit Hermes. Un seul format pour tous les réseaux.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const RACINE = path.resolve(import.meta.dirname, '..', '..')
export const dossierDonnees = () => process.env.HERMES_DONNEES || path.join(RACINE, 'donnees')
export const dossierContenu = () => process.env.HERMES_CONTENU || path.join(RACINE, 'contenu')
export const JOUR = 86400000
// Profil Chrome persistant de Hermes (celui de outils/visuels/capture_web.mjs) : tu t'y connectes une fois.
export const PROFIL_CHROME = path.join(RACINE, 'donnees', 'navigateur')
const CHROMES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean)

// ---------- Petits outils ----------
// .env de Hermes (HERMES_ENV pour les tests), complété par les variables d'environnement. Jamais affiché.
export function lireEnv() {
  const env = {}
  try {
    const brut = fs.readFileSync(process.env.HERMES_ENV || path.join(RACINE, '.env'), 'utf8')
    for (const ligne of brut.split(/\r?\n/)) {
      const m = ligne.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/)
      if (m && !ligne.trim().startsWith('#')) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2')
    }
  } catch {
    /* pas de .env */
  }
  return { ...env, ...process.env }
}

export async function lireJSON(p, defaut = null) {
  try {
    return JSON.parse((await fsp.readFile(p, 'utf8')).replace(/^\uFEFF/, ''))
  } catch (e) {
    if (e.code === 'ENOENT') return defaut
    throw new Error(`JSON illisible : ${p} (${e.message})`)
  }
}

export async function ecrireJSON(p, donnees) {
  await fsp.mkdir(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(donnees, null, 2) + '\n')
  await fsp.rename(tmp, p)
}

export async function ecrireJob(donnees, job) {
  await ecrireJSON(path.join(donnees, 'automatisations', 'jobs', `${job.id}.json`), job)
}

// --cle valeur, --drapeau ; le reste dans `_`.
export function options(argv) {
  const o = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) o._.push(a)
    else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) o[a.slice(2)] = true
    else o[a.slice(2)] = argv[++i]
  }
  return o
}

export function mediane(valeurs) {
  const v = valeurs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}

export const sansAccents = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// ---------- Les marques et leur niche (contenu/poles.json) ----------
// Une marque : { id, nom, niche: { description, sujets: [..], motsCles: { sujet: [..] } } }. Aucun id n'est connu
// d'avance : l'élève renomme sa marque ou en ajoute (ids [a-z0-9-]). Sans fichier lisible : aucune marque.
export async function lireMarques() {
  let poles = []
  try {
    poles = (await lireJSON(path.join(dossierContenu(), 'poles.json'), { poles: [] }))?.poles ?? []
  } catch {
    poles = []
  }
  return poles
    .filter((p) => typeof p?.id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(p.id))
    .map((p) => ({ id: p.id, nom: typeof p.nom === 'string' && p.nom.trim() ? p.nom.trim() : p.id, niche: nicheDe(p.niche) }))
}

// Un texte encore à remplir (« À remplir : … ») compte comme vide.
const rempli = (t) => (typeof t === 'string' && t.trim() && !/^\s*à remplir\b/i.test(t) ? t.trim() : '')
export function nicheDe(brut) {
  const sujets = [...new Set((Array.isArray(brut?.sujets) ? brut.sujets : []).filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()))]
  const motsCles = {}
  if (brut?.motsCles && typeof brut.motsCles === 'object') {
    for (const [sujet, mots] of Object.entries(brut.motsCles)) {
      const liste = (Array.isArray(mots) ? mots : []).filter((m) => typeof m === 'string' && m.trim()).map((m) => m.trim())
      if (liste.length) motsCles[sujet.trim()] = [...new Set(liste)]
    }
  }
  return { description: rempli(brut?.description), sujets, motsCles }
}

// La marque d'un compte suivi (champ `marque`), sinon la première marque de poles.json.
export const marqueDe = (compte, marques = []) => compte?.marque ?? compte?.pole ?? marques[0]?.id ?? 'moi'

// Les comptes suivis d'une liste, filtrés par --pole (la marque) et --compte.
export function filtrerComptes(liste, o = {}, marques = [], normaliser = (h) => h) {
  const filtre = o.compte ? normaliser(o.compte) : null
  return (Array.isArray(liste) ? liste : []).filter((c) => typeof c?.handle === 'string'
    && (!o.pole || marqueDe(c, marques) === o.pole || c.secondaire === o.pole)
    && (!filtre || c.handle.toLowerCase() === String(filtre).toLowerCase()))
}

// Les recherches de fouille d'une marque, tirées de sa niche : pour chaque sujet, le sujet lui-même, ses mots-clés et
// son hashtag ; les sujets sont entrelacés pour que chaque passage en touche plusieurs. Sans sujet ni mot-clé : aucune.
export function recherchesDeNiche(niche) {
  const n = nicheDe(niche)
  const sujets = n.sujets.length ? n.sujets : Object.keys(n.motsCles)
  const listes = sujets.map((s) => {
    const mot = s.replace(/[-_]+/g, ' ').trim()
    const tag = sansAccents(mot).toLowerCase().replace(/[^a-z0-9]+/g, '')
    return [...new Set([mot, ...(n.motsCles[s] ?? []), ...(tag ? [`#${tag}`] : [])])]
  })
  const out = []
  for (let i = 0; listes.some((l) => i < l.length); i++) for (const l of listes) if (i < l.length) out.push(l[i])
  return [...new Set(out)]
}

export const attendre = (ms) => new Promise((r) => setTimeout(r, ms))
// Pause entre deux comptes : jamais en rafale (HERMES_VEILLE_PAUSE=0 dans les tests).
export function pause(min, max) {
  const facteur = process.env.HERMES_VEILLE_PAUSE === undefined ? 1 : Number(process.env.HERMES_VEILLE_PAUSE) || 0
  return attendre((min + Math.random() * (max - min)) * facteur)
}

export const nombre = (x) => (x === null || x === undefined || x === '' ? undefined : Number.isFinite(Number(x)) ? Number(x) : undefined)

// Le vrai Chrome sur le profil persistant, sans rien qui le déguise (ni plugin furtif, ni faux agent). Un seul Chrome
// à la fois sur ce profil : une capture ou une connexion en cours le tient, on attend un peu qu'elle finisse.
export async function ouvrirChrome({ visible = false } = {}) {
  const executablePath = [lireEnv().CHROME_PATH, ...CHROMES].filter(Boolean).find((c) => fs.existsSync(c))
  if (!executablePath) throw new Error('Chrome introuvable : installe Google Chrome, ou mets son chemin dans .env (CHROME_PATH=…)')
  const { default: puppeteer } = await import('puppeteer-core')
  fs.mkdirSync(PROFIL_CHROME, { recursive: true })
  for (let essai = 0; ; essai++) {
    try {
      return await puppeteer.launch({ executablePath, userDataDir: PROFIL_CHROME, headless: !visible, args: ['--lang=fr-FR', '--mute-audio', '--no-first-run', '--no-default-browser-check'] })
    } catch (e) {
      if (essai >= 3 || !/already running|in use|SingletonLock|ProcessSingleton/i.test(e.message)) throw new Error(/already running|in use|Singleton/i.test(e.message) ? 'le profil Chrome de Hermes est déjà ouvert (capture ou connexion en cours)' : e.message)
      await attendre(30000)
    }
  }
}

// yt-dlp du PATH, ou HERMES_YTDLP (un script Node qui joue yt-dlp dans les tests). Ne lève jamais : code, sorties.
export function ytDlp(args, { timeout = 180000 } = {}) {
  const faux = process.env.HERMES_YTDLP
  const [commande, debut] = faux ? [process.execPath, [faux]] : ['yt-dlp', []]
  return new Promise((ok) => {
    execFile(commande, [...debut, '--ignore-config', '--no-warnings', ...args], {
      timeout, maxBuffer: 1 << 27, windowsHide: true, encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    }, (err, stdout, stderr) => {
      ok({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), expire: Boolean(err?.killed) })
    })
  })
}

// Les objets JSON d'une sortie yt-dlp, une ligne par vidéo (-O "%(.{…})j") ; une ligne illisible est ignorée.
export function lignesJSON(texte) {
  const objets = []
  for (const ligne of String(texte).split(/\r?\n/)) {
    const t = ligne.trim()
    if (!t.startsWith('{')) continue
    try {
      objets.push(JSON.parse(t))
    } catch {
      /* ligne tronquée */
    }
  }
  return objets
}

// La dernière ligne « ERROR: » de yt-dlp, sans chemin ni avertissement Python.
export function erreurYtDlp(r) {
  const lignes = String(r.stderr).split(/\r?\n/).filter((l) => /^ERROR:/.test(l.trim()))
  const derniere = lignes.at(-1)?.trim().replace(/^ERROR:\s*/, '') ?? (r.expire ? 'yt-dlp trop long, arrêté' : r.code ? `yt-dlp a échoué (code ${r.code})` : 'aucune vidéo lisible dans la réponse')
  return derniere.replace(/;\s*please report this issue.*$/i, '').slice(0, 200)
}

// Les liens des CDN expirent : la miniature est gardée en local, une fois (miniatures/<id>.jpg).
export async function garderMiniature(video, dossier) {
  const nom = `${String(video.id).replace(/[^\w-]/g, '')}.jpg`
  const relatif = `miniatures/${nom}`
  if (fs.existsSync(path.join(dossier, nom))) return relatif
  if (!video.miniatureDistante) return video.miniature ?? null
  try {
    const r = await fetch(video.miniatureDistante, { signal: AbortSignal.timeout(20000) })
    if (!r.ok) return video.miniature ?? null
    await fsp.mkdir(dossier, { recursive: true })
    await fsp.writeFile(path.join(dossier, nom), Buffer.from(await r.arrayBuffer()))
    return relatif
  } catch {
    return video.miniature ?? null
  }
}

// Écrit puis renomme, en réessayant : sous Windows, le serveur de Hermes peut lire le fichier au même instant.
export async function ecrireJSONSur(p, donnees) {
  await fsp.mkdir(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(donnees, null, 2) + '\n')
  for (let essai = 0; ; essai++) {
    try {
      return await fsp.rename(tmp, p)
    } catch (e) {
      if (essai >= 30 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        await fsp.rm(tmp, { force: true })
        throw e
      }
      await attendre(100)
    }
  }
}

// Médiane par format (YouTube : Shorts et vidéos longues ne se comparent pas) ; sous 3 vidéos, pas de médiane.
export function medianesParFormat(publications, handle, maintenant = Date.now()) {
  const limite = maintenant - 90 * JOUR
  const medianes = {}
  for (const format of ['short', 'long']) {
    const vues = publications.filter((p) => p.compte === handle && p.format === format && Date.parse(p.date) >= limite && Number.isFinite(p.vues)).map((p) => p.vues).sort((a, b) => a - b)
    const m = Math.floor(vues.length / 2)
    medianes[format] = vues.length >= 3 ? (vues.length % 2 ? vues[m] : Math.round((vues[m - 1] + vues[m]) / 2)) : null
  }
  return medianes
}

// Fusionne le relevé avec l'historique : rien ne se perd, les compteurs connus sont mis à jour,
// `nouveau` = apparue depuis le relevé précédent (recalculé pour les seuls comptes relevés).
export function fusionner({ precedent, releves, comptesReleves, maintenant = Date.now() }) {
  const premierScan = !precedent?.dernierScan
  const parId = new Map((precedent?.publications ?? []).filter((p) => p?.id).map((p) => [p.id, { ...p }]))
  const vuLe = new Date(maintenant).toISOString()
  const nouveaux = new Set()
  for (const v of releves) {
    const ancien = parId.get(v.id)
    if (!ancien) nouveaux.add(v.id)
    const frais = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null))
    parId.set(v.id, { ...ancien, ...frais, vuLe })
  }
  const publications = [...parId.values()]
  for (const p of publications) {
    if (comptesReleves.has(p.compte)) {
      if (nouveaux.has(p.id) && !premierScan) p.nouveau = true
      else delete p.nouveau
    }
  }
  publications.sort((a, b) => String(b.date).localeCompare(String(a.date)))
  return { publications, nouveaux: premierScan ? 0 : nouveaux.size }
}

// Médiane des vues et nombre de vidéos des 90 derniers jours (sous 3 vidéos, pas de médiane).
export function statsComptes(publications, handles, maintenant = Date.now()) {
  const limite = maintenant - 90 * JOUR
  const stats = new Map()
  for (const h of handles) {
    const du90 = publications.filter((p) => p.compte === h && Date.parse(p.date) >= limite && Number.isFinite(p.vues))
    stats.set(h, { mediane90j: du90.length >= 3 ? mediane(du90.map((p) => p.vues)) : null, publications90j: du90.length })
  }
  return stats
}

// La veille ne garde pas les vidéos des comptes suivis publiées il y a plus de JOURS_MAX jours (avec leur miniature),
// sauf celles refaites (scriptes.json) ou envoyées à la main (inspirations.json). Sert à tous les relevés : un seul
// endroit pour la règle. publications.json ne grossit pas sans fin.
export const JOURS_MAX = 180
export async function garderRecentes({ dossier, publications, maintenant = Date.now(), supprimer = true, jours = JOURS_MAX }) {
  const [scriptes, inspirations, fouille] = await Promise.all([
    lireJSON(path.join(dossier, 'scriptes.json'), { ids: {} }).catch(() => ({ ids: {} })),
    lireJSON(path.join(dossier, 'inspirations.json'), { videos: [] }).catch(() => ({ videos: [] })),
    lireJSON(path.join(dossier, 'fouille.json'), { videos: [] }).catch(() => ({ videos: [] })),
  ])
  const garder = new Set([...Object.keys(scriptes?.ids ?? {}), ...(Array.isArray(inspirations?.videos) ? inspirations.videos.map((v) => v?.id) : [])])
  const gardees = []
  const retirees = []
  for (const p of publications) {
    const t = Date.parse(p.date)
    if (jours && !garder.has(p.id) && Number.isFinite(t) && t < maintenant - jours * JOUR) retirees.push(p)
    else gardees.push(p)
  }
  if (supprimer) {
    // Une miniature encore utilisée ailleurs (une autre publication, la fouille) reste.
    const utilisees = new Set([...gardees, ...(Array.isArray(fouille?.videos) ? fouille.videos : [])].map((v) => v?.miniature).filter(Boolean))
    for (const p of retirees) {
      if (typeof p.miniature === 'string' && /^miniatures\/[\w.-]+$/.test(p.miniature) && !utilisees.has(p.miniature)) await fsp.rm(path.join(dossier, p.miniature), { force: true }).catch(() => {})
    }
  }
  return { publications: gardees, retirees: retirees.length }
}

// Fusionne un relevé dans publications.json (rien ne se perd), met à jour les stats de comptes.json et garde les miniatures.
//   listes      comptes dont la liste des dernières vidéos a été relevée (fait avancer dernierScan et releveLe)
//   rafraichis  comptes dont seules les vidéos déjà connues ont été remises à jour (compteurs, médiane)
// Les deux fichiers sont relus juste avant d'écrire : un autre relevé ou l'interface a pu passer entre-temps.
export async function ecrireReleve({ reseau, cible = path.join(dossierDonnees(), 'veille', reseau), releves, listes, rafraichis = new Set(), abonnes = new Map(), noms = new Map(), erreurs = [], source, comptes, maintenant = Date.now() }) {
  const fichierPubs = path.join(cible, 'publications.json')
  const brut = await lireJSON(fichierPubs, null)
  const precedent = brut ? { ...brut, publications: brut.publications ?? brut.reels ?? [] } : null
  const fusion = fusionner({ precedent, releves, comptesReleves: listes, maintenant })
  const { nouveaux } = fusion
  // Les vidéos trop anciennes s'en vont (garderRecentes) avant le calcul des médianes.
  const { publications } = await garderRecentes({ dossier: cible, publications: fusion.publications, maintenant })
  const touches = new Set([...listes, ...rafraichis])
  const stats = statsComptes(publications, touches, maintenant)
  const dossierMini = path.join(cible, 'miniatures')
  for (const p of publications) {
    if (p.miniatureDistante) p.miniature = await garderMiniature(p, dossierMini)
    delete p.miniatureDistante
  }
  const iso = new Date(maintenant).toISOString()
  // Un relevé qui n'a listé aucun compte ne fait pas avancer dernierScan.
  await ecrireJSONSur(fichierPubs, {
    majLe: iso,
    dernierScan: listes.size ? iso : (brut?.dernierScan ?? null),
    source,
    scan: { comptes, comptesOk: listes.size, rafraichis: rafraichis.size, nouveaux, erreurs: erreurs.slice(0, 30) },
    publications,
  })
  const fichierComptes = path.join(cible, 'comptes.json')
  const frais = await lireJSON(fichierComptes, { comptes: [] })
  for (const c of frais.comptes ?? []) {
    if (!touches.has(c.handle)) continue
    Object.assign(c, stats.get(c.handle), { majLe: iso })
    if (listes.has(c.handle)) c.releveLe = iso
    if (abonnes.has(c.handle)) c.abonnes = abonnes.get(c.handle)
    if (noms.has(c.handle) && !c.nom) c.nom = noms.get(c.handle)
    if (reseau === 'youtube') c.medianes = medianesParFormat(publications, c.handle, maintenant)
  }
  await ecrireJSONSur(fichierComptes, frais)
  return { total: publications.length, nouveaux, publications }
}
