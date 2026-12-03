// Travaux de Claude en arrière-plan : un skill lancé par `claude -p` (l'abonnement, jamais une clé API),
// sans passer par le terminal, avec un avancement que l'interface affiche (fenêtre Refaire, Studio…).
// Un travail = donnees/travaux/<id>.json (l'état : étapes, message, résultat), tenu à jour par le skill
// avec `node outils/suivi.mjs` et par ce module, et <id>.log, la sortie stream-json de Claude.
// Claude tourne détaché : un redémarrage de Hermes ne l'interrompt pas, l'état reste sur le disque.
// L'interface ne choisit jamais la commande : elle donne un type et ses paramètres, validés ici.
// File d'attente : chaque groupe a un nombre de places (GROUPES) ; au-delà, le travail passe « en-file »
// et démarre tout seul quand une place se libère (le lanceur qui finit lance le suivant, une lecture rattrape un oubli).
import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { mkdir, open, readdir, readFile, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { CONTENU } from './atelier/config.mjs'
import { dossierDonnees, ecrireJSON, lireJSON } from './donnees.mjs'
import { lireComptes, nuitParis, RESEAUX_COURTS } from './planning.mjs'
import { ID_PROFIL, profilExiste, profilParDefaut } from './profils.mjs'

const RACINE = path.resolve(import.meta.dirname, '..')
const erreur = (message, status) => Object.assign(new Error(message), { status })
// Assez long pour « programmer-<slug de projet> ».
const ID = /^[a-z0-9][a-z0-9-]{2,120}$/
const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/
const VERSION = /^v\d{1,3}$/
export const STYLES_MONTAGE = ['reference', 'defaut']
// Places par groupe. Le montage et la revue rendent de la vidéo sur le GPU : un seul à la fois
// (jamais plus de 4 sous-agents de rendu au total). Un remake lit et écrit : trois en parallèle.
// Le rendu d'un rush (Studio, « Voir le rush ») ne passe pas par Claude : un seul à la fois, et rendu_seul.py
// le fait de plus attendre tout autre rendu lourd du PC.
export const GROUPES = { analyse: 3, rendu: 1, publication: 2, 'rendu-rush': 1 }
export const QUALITES_RUSH = ['apercu', 'final']
// Les étapes que outils/montage/rerendre.py annonce par `--suivi` (outils/montage/CONTRAT-RUSH.md, section 4) ;
// controle et livraison seulement pour un rendu final.
export const ETAPES_RUSH = [
  { id: 'preparer', titre: 'Appliquer tes retraits à une copie de la composition' },
  { id: 'rendu', titre: 'Rendre l’image' },
  { id: 'son', titre: 'Refaire le son' },
  { id: 'assemblage', titre: 'Assembler l’image et le son' },
  { id: 'controle', titre: 'Contrôler la durée, la définition et le volume', final: true },
  { id: 'livraison', titre: 'Livrer la nouvelle version', final: true },
]
// La commande d'un outil du rush, en liste d'arguments (jamais de shell). Les tests la remplacent par un faux
// script : HERMES_TIMELINE_CMD ou HERMES_RERENDRE_CMD = un tableau JSON, par exemple ["node", "faux.mjs"].
export function commandeOutil(variable, defaut) {
  const brut = process.env[variable]
  if (!brut) return defaut
  let v = null
  try {
    v = JSON.parse(brut)
  } catch { /* lu plus bas */ }
  if (!Array.isArray(v) || !v.length || !v.every((s) => typeof s === 'string' && s)) throw erreur(`${variable} doit être un tableau JSON de chaînes`, 500)
  return v
}
const PYTHON = ['python', '-X', 'utf8']
// Un travail qui attend encore quelque chose de Claude : on ne le relance pas, on le rend.
const ACTIFS = new Set(['en-cours', 'en-file'])
// Une vidéo de TikTok, d'Instagram ou de YouTube, rien d'autre : l'adresse part dans le texte donné à Claude.
const URL_VIDEO = /^https:\/\/(www\.|m\.|vm\.)?(tiktok\.com|instagram\.com|youtube\.com|youtu\.be)\/[\w@.\-/?=&%]+$/i

// Outils permis sans question : lire, écrire, les outils du projet et un sous-agent. Pas de suppression.
const OUTILS = [
  'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Task', 'Agent', 'WebFetch', 'WebSearch',
  ...['node', 'npx', 'python', 'yt-dlp', 'ffmpeg', 'ffprobe', 'mkdir', 'mv', 'cp', 'ls', 'curl'].map((c) => `Bash(${c}:*)`),
].join(',')

// Ce que chaque type de travail lance, et les étapes qui défilent dans la fenêtre.
// Tout ce que Hermes lance tourne en Opus, effort medium.
export const TYPES = {
  remake: {
    groupe: 'analyse',
    // Une seule analyse par vidéo : déjà scriptée (scriptes.json de la veille, ou un projet qui la refait), on rend son projet.
    deja: ({ url, video }) => projetDuRemake(url, video),
    // Sans profil, la vidéo est refaite pour la marque par défaut (la première de contenu/poles.json).
    async completer(params) {
      return params.profil == null ? { ...params, profil: await profilParDefaut() } : params
    },
    async verifier({ profil }) {
      if (!(await profilExiste(profil))) throw erreur('Profil inconnu', 400)
    },
    preparer({ url, profil, video }) {
      if (!URL_VIDEO.test(String(url ?? ''))) throw erreur('Adresse de vidéo invalide', 400)
      if (typeof profil !== 'string' || !ID_PROFIL.test(profil)) throw erreur('Profil inconnu', 400)
      const cle = String(video ?? '').replace(/[^a-z0-9-]/gi, '').toLowerCase() || String(Date.now())
      return {
        id: `remake-${cle}`,
        titre: 'Ta version de cette vidéo',
        commande: `/remake ${url} ${profil}`,
        modele: 'opus',
        effort: 'medium',
        contexte: { url, profil, video: video ?? null },
        etapes: [
          { id: 'video', titre: 'Récupérer la vidéo et ses chiffres' },
          { id: 'regarder', titre: 'La regarder image par image et la transcrire' },
          { id: 'analyser', titre: 'Comprendre pourquoi elle a marché et relever son montage' },
          { id: 'script', titre: 'Écrire ton script avec le même hook' },
          { id: 'projet', titre: 'Préparer le projet et le téléprompteur' },
        ],
      }
    },
  },
  // styleMontage (choisi dans la fenêtre Refaire ou le Recorder, rangé aussi dans projet.json) :
  // « reference » = la grammaire de la vidéo d'origine (reference.md), « defaut » = contenu/styles/<pôle>/.
  montage: {
    groupe: 'rendu',
    preparer({ slug, styleMontage = null }) {
      if (!SLUG.test(String(slug ?? ''))) throw erreur('Projet invalide', 400)
      if (styleMontage != null && !STYLES_MONTAGE.includes(styleMontage)) throw erreur('Style de montage inconnu', 400)
      return {
        id: `montage-${slug}`,
        titre: 'Montage de ta vidéo',
        commande: `/montage ${slug}${styleMontage ? ` style=${styleMontage}` : ''}`,
        modele: 'opus',
        effort: 'medium',
        contexte: { slug, styleMontage },
        etapes: [
          { id: 'prises', titre: 'Préparer tes prises et la transcription' },
          { id: 'coupes', titre: 'Couper les silences et les ratés' },
          { id: 'visuels', titre: 'Chercher les vraies images et construire le motion design' },
          { id: 'rendu', titre: 'Rendre la vidéo' },
          { id: 'controle', titre: 'Vérifier le résultat avant de te le montrer' },
        ],
      }
    },
  },
  // « Ce que tu veux changer » (fenêtre Refaire) : les retours ouverts de revues/vN.json, appliqués dans v(N+1).
  // « Demander à l'IA » du rush (server/rush.mjs) ajoute, côté serveur seulement, le détail des éléments choisis.
  revue: {
    groupe: 'rendu',
    preparer({ slug, version }, { rush = null } = {}) {
      if (!SLUG.test(String(slug ?? ''))) throw erreur('Projet invalide', 400)
      if (!VERSION.test(String(version ?? ''))) throw erreur('Version invalide', 400)
      return {
        id: `revue-${slug}`,
        titre: rush ? 'Ta demande sur le rush' : 'Tes corrections',
        commande: `/revue ${slug} ${version}`,
        details: rush?.details ?? null,
        modele: 'opus',
        effort: 'medium',
        contexte: { slug, version, ...(rush ? { rush: { commentaire: rush.commentaire, elements: rush.elements, mots: rush.mots } } : {}) },
        etapes: [
          { id: 'retours', titre: 'Relire tes retours et regarder les passages visés' },
          { id: 'corrections', titre: 'Corriger le montage' },
          { id: 'rendu', titre: 'Rendre la nouvelle version' },
          { id: 'controle', titre: 'Vérifier le résultat avant de te le montrer' },
        ],
      }
    },
  },
  // Fenêtre Programmer du Studio : réseaux cochés, et un instant choisi à la main ou « auto » (Claude choisit).
  programmer: {
    groupe: 'publication',
    // Chaque réseau coché doit être un compte de la marque du projet dans donnees/comptes.json. La fenêtre Programmer ne
    // propose que ces comptes ; une demande venue d'ailleurs est refusée avant de lancer Claude.
    async verifier({ slug, reseaux }) {
      const projet = await lireProjetJSON(slug)
      if (!projet) return
      const marques = await lireComptes()
      const pole = typeof projet.pole === 'string' ? projet.pole : marques[0]?.id
      const marque = marques.find((m) => m.id === pole)
      const absents = [...new Set(Array.isArray(reseaux) ? reseaux : [])].filter((r) => !marque?.comptes.some((c) => c.plateforme === r))
      if (absents.length) {
        const noms = absents.map((r) => NOMS_RESEAUX[r] ?? r).join(' ni ')
        throw erreur(`${marque?.nom ?? pole ?? 'Ta marque'} n’a pas de compte ${noms} : décoche ${absents.length > 1 ? 'ces réseaux' : 'ce réseau'}`, 400)
      }
    },
    preparer({ slug, reseaux, quand = null }) {
      if (!SLUG.test(String(slug ?? ''))) throw erreur('Projet invalide', 400)
      const liste = [...new Set(Array.isArray(reseaux) ? reseaux : [])]
      if (!liste.length || liste.some((r) => !RESEAUX_COURTS.includes(r))) throw erreur('Choisis au moins un réseau parmi TikTok, Instagram et YouTube Shorts', 400)
      let instant = null
      if (quand != null && quand !== 'auto') {
        if (typeof quand !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(quand) || Number.isNaN(Date.parse(quand))) throw erreur('Date invalide', 400)
        instant = new Date(quand).toISOString()
        if (Date.parse(instant) < Date.now() + 5 * 60e3) throw erreur('Cette heure est déjà passée : choisis-en une plus tard', 400)
        if (nuitParis(instant)) throw erreur('Pas entre 22h30 et 7h30 : une vidéo qui sort la nuit meurt avant le réveil de ton public', 400)
      }
      const ordre = RESEAUX_COURTS.filter((r) => liste.includes(r))
      return {
        id: `programmer-${slug}`,
        titre: 'Programmation de ta vidéo',
        commande: `/publication ${slug} programmer reseaux=${ordre.join(',')} quand=${instant ?? 'auto'}`,
        modele: 'opus',
        effort: 'medium',
        contexte: { slug, reseaux: ordre, quand: instant },
        etapes: [
          { id: 'video', titre: 'Relire la version validée' },
          { id: 'textes', titre: 'Écrire la légende, le titre et les hashtags de chaque réseau' },
          { id: 'dossier', titre: 'Préparer la vidéo de chaque réseau' },
          { id: 'planning', titre: 'Caler le créneau et l’envoyer au Planning' },
        ],
      }
    },
  },
  // « Rendu » du rush (Studio) : sans Claude, le montage refait sans les éléments retirés à la main
  // (montage/retraits.json). apercu → montage/rendus/apercu.mp4 ; final → versions/v(N+1).mp4.
  // rerendre.py conclut lui-même (suivi fini avec son JSON de sortie, ou erreur) ; sinon `conclure` lit le disque.
  // Interne : seul server/rush.mjs le lance, après avoir vérifié que le montage existe et que rien d'autre n'y touche.
  'rendu-rush': {
    groupe: 'rendu-rush',
    interne: true,
    preparer({ slug, qualite = 'apercu' }) {
      if (!SLUG.test(String(slug ?? ''))) throw erreur('Projet invalide', 400)
      if (!QUALITES_RUSH.includes(qualite)) throw erreur('Qualité inconnue : apercu ou final', 400)
      const id = `rendu-rush-${slug}`
      const outil = commandeOutil('HERMES_RERENDRE_CMD', [...PYTHON, 'outils/rendu_seul.py', '--', ...PYTHON, 'outils/montage/rerendre.py'])
      return {
        id,
        titre: qualite === 'final' ? 'Nouvelle version sans tes retraits' : 'Aperçu sans tes retraits',
        commande: `rerendre.py ${slug} --qualite ${qualite}`,
        programme: [...outil, slug, '--qualite', qualite, '--suivi', fichierEtat(id)],
        contexte: { slug, qualite },
        etapes: ETAPES_RUSH.filter((e) => qualite === 'final' || !e.final).map(({ final: _final, ...e }) => e),
      }
    },
    // Le script n'a pas conclu lui-même : ce qu'il a livré, lu sur le disque.
    async conclure({ slug, qualite }) {
      if (qualite === 'apercu') return { slug, qualite, apercu: `projets/${slug}/montage/rendus/apercu.mp4` }
      return { slug, qualite, version: await derniereVersion(slug) }
    },
  },
}

// La dernière version livrée d'un projet (versions/vN.mp4), null sans version.
async function derniereVersion(slug) {
  if (!SLUG.test(String(slug ?? ''))) return null
  const noms = await readdir(path.join(CONTENU, 'projets', slug, 'versions')).catch(() => [])
  const n = Math.max(0, ...noms.map((f) => Number(f.match(/^v(\d+)\.mp4$/i)?.[1] ?? 0)))
  return n ? `v${n}` : null
}

// Les réseaux d'une vidéo verticale, tels qu'on les lit dans la fenêtre.
const NOMS_RESEAUX = { tiktok: 'TikTok', instagram: 'Instagram', 'youtube-shorts': 'YouTube Shorts' }
// projet.json d'un projet, null s'il n'existe pas ou ne se lit pas.
const lireProjetJSON = (slug) => (SLUG.test(String(slug ?? ''))
  ? readFile(path.join(CONTENU, 'projets', slug, 'projet.json'), 'utf8').then(JSON.parse).catch(() => null)
  : Promise.resolve(null))

const fichierEtat = (id) => path.join(dossierDonnees(), 'travaux', `${id}.json`)
const fichierJournal = (id) => path.join(dossierDonnees(), 'travaux', `${id}.log`)

function enVie(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

// Ce que dit le texte donné à Claude en plus de la commande : comment rendre compte, et ne rien demander.
function consignes(id, etapes) {
  const suivi = `node outils/suivi.mjs "${fichierEtat(id)}"`
  return [
    'Tu travailles en arrière-plan : personne ne voit ce terminal, ton avancement s’affiche dans une fenêtre de Hermes.',
    `Au début de chaque étape, lance : ${suivi} etape <id> "<ce que tu fais, en une phrase courte>"`,
    `Étapes, dans l'ordre : ${etapes.map((e) => `${e.id} (${e.titre})`).join(', ')}.`,
    `À la fin, lance : ${suivi} fini '<résultat en JSON sur une ligne>' (ce que le skill demande de rendre, au moins le slug du projet).`,
    `Si tu ne peux pas aller au bout : ${suivi} erreur "<pourquoi, et ce qu'il faut faire>"`,
    'Ne pose aucune question : personne ne peut te répondre ici. Si une décision revient à l’utilisateur, finis par erreur en la lui posant.',
  ].join('\n')
}

const groupeDe = (type) => TYPES[type]?.groupe ?? type
const limiteDe = (groupe) => GROUPES[groupe] ?? 1
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const parDemande = (a, b) => String(a.demandeLe ?? a.debut).localeCompare(String(b.demandeLe ?? b.debut))
// Claude parti sans conclure (PC éteint, processus tué), ou un lanceur qui n'a jamais démarré.
const perdu = (e) => e.statut === 'en-cours' && (e.pid ? !enVie(e.pid) : Date.now() - Date.parse(e.debut) > 120_000)

async function lireEtat(id) {
  try {
    return JSON.parse(await readFile(fichierEtat(id), 'utf8'))
  } catch {
    throw erreur('Travail introuvable', 404)
  }
}

// Tous les états, bruts (avec la demande) : pour compter les places et ranger la file.
async function lireEtats() {
  let noms = []
  try {
    noms = (await readdir(path.join(dossierDonnees(), 'travaux'))).filter((n) => n.endsWith('.json') && !n.includes('.tmp'))
  } catch {
    return []
  }
  const etats = []
  for (const n of noms) {
    // Un état lu pendant qu'un autre processus le renomme peut échouer une fois : on relit avant de l'oublier
    // (un travail en cours oublié ferait partir un travail de trop).
    let e = null
    for (let essai = 0; essai < 3 && !e; essai++) {
      e = await lireJSON(['travaux', n], null)
      if (!e && essai < 2) await pause(20)
    }
    if (typeof e?.id === 'string' && ID.test(e.id)) etats.push(e)
  }
  return etats
}

// La place de chaque travail en file dans son groupe : 1 = le prochain à partir.
function rangs(etats) {
  const parGroupe = new Map()
  const out = new Map()
  for (const e of etats.filter((x) => x.statut === 'en-file').sort(parDemande)) {
    const f = groupeDe(e.type)
    parGroupe.set(f, (parGroupe.get(f) ?? 0) + 1)
    out.set(e.id, parGroupe.get(f))
  }
  return out
}

// Un verrou par groupe (un fichier créé en exclusif) : deux clics ou deux lanceurs qui finissent ensemble
// ne démarrent jamais plus de travaux qu'il n'y a de places. Un verrou oublié par un processus tué expire.
async function avecVerrou(groupe, f) {
  const dossier = path.join(dossierDonnees(), 'travaux')
  await mkdir(dossier, { recursive: true })
  const fichier = path.join(dossier, `.verrou-${groupe}`)
  for (let essai = 0; ; essai++) {
    try {
      await (await open(fichier, 'wx')).close()
      break
    } catch (e) {
      // Sous Windows, un fichier en cours de suppression répond EPERM : on réessaie comme pour EEXIST.
      if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e
      const age = await stat(fichier).then((s) => Date.now() - s.mtimeMs, () => 0)
      if (age > 20_000) await rm(fichier, { force: true })
      else if (essai > 400) throw erreur('La file des travaux est occupée : réessaie dans un instant', 503)
      else await pause(25)
    }
  }
  try {
    return await f()
  } finally {
    await rm(fichier, { force: true }).catch(() => {})
  }
}

// Un petit lanceur Node détaché (ce même fichier, voir en bas) garde Claude en vie si Hermes redémarre,
// conclut le travail quand Claude rend la main, puis démarre le suivant de la file.
async function demarrer(etat) {
  await ecrireJSON(['travaux', `${etat.id}.json`], { ...etat, statut: 'en-cours', message: 'Claude démarre…', debut: new Date().toISOString(), fin: null, pid: null })
  const lanceur = spawn(process.execPath, [import.meta.filename, etat.id], {
    cwd: RACINE,
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    env: process.env,
  })
  lanceur.on('error', () => {})
  lanceur.unref()
}

// Dans le verrou du groupe : conclut ce qui est parti sans finir, puis remplit les places libres, le plus ancien d'abord.
async function remplir(groupe) {
  const etats = (await lireEtats()).filter((e) => groupeDe(e.type) === groupe)
  const partis = etats.filter(perdu)
  for (const e of partis) await terminer(e.id, null)
  const occupees = etats.filter((e) => e.statut === 'en-cours' && !partis.includes(e)).length
  const file = etats.filter((e) => e.statut === 'en-file').sort(parDemande)
  for (const e of file.slice(0, Math.max(0, limiteDe(groupe) - occupees))) await demarrer(e)
}

// Une place s'est peut-être libérée : les premiers de la file démarrent.
const suivants = (groupe) => avecVerrou(groupe, () => remplir(groupe))

// Une vidéo déjà refaite : son projet, d'après scriptes.json de la veille ou un projet dont `remake.url` est la même vidéo
// (les remakes faits par le terminal, hors des travaux, comptent aussi). null si le projet n'existe pas ou plus.
const projetExiste = (slug) => SLUG.test(String(slug ?? '')) ? stat(path.join(CONTENU, 'projets', slug, 'projet.json')).then(() => true, () => false) : false
const reseauDe = (url) => (/tiktok\.com/i.test(url) ? 'tiktok' : /instagram\.com/i.test(url) ? 'instagram' : /youtu\.?be/i.test(url) ? 'youtube' : null)
export function cleVideo(url) {
  const u = String(url ?? '')
  const tiktok = u.match(/tiktok\.com\/.*\/video\/(\d+)/i)
  if (tiktok) return `tiktok:${tiktok[1]}`
  const insta = u.match(/instagram\.com\/(?:[\w.]+\/)?(?:reels?|p)\/([\w-]+)/i)
  if (insta) return `instagram:${insta[1]}`
  const yt = u.match(/(?:youtube\.com\/shorts\/|youtu\.be\/|[?&]v=)([\w-]{6,})/i)
  if (yt) return `youtube:${yt[1]}`
  return u.replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase() || null
}
export async function projetDuRemake(url, video) {
  const reseau = reseauDe(String(url ?? ''))
  if (reseau && video) {
    const scriptes = await lireJSON(['veille', reseau, 'scriptes.json'], { ids: {} })
    const slug = scriptes?.ids?.[video]
    if (typeof slug === 'string' && (await projetExiste(slug))) return slug
  }
  const cle = cleVideo(url)
  if (!cle) return null
  let noms = []
  try {
    noms = await readdir(path.join(CONTENU, 'projets'))
  } catch {
    return null
  }
  for (const slug of noms.filter((n) => SLUG.test(n)).sort()) {
    const p = await readFile(path.join(CONTENU, 'projets', slug, 'projet.json'), 'utf8').then(JSON.parse, () => null)
    if ([p?.remake?.url, p?.source?.url].some((s) => typeof s === 'string' && cleVideo(s) === cle)) return slug
  }
  return null
}

// `interne` : ce que seul le serveur donne (jamais le corps d'une requête) : { interne: true } pour un type interne,
// et ce que le type attend en plus (le détail d'une demande du rush pour la revue).
export async function lancerTravail(type, demande = {}, interne = null) {
  const t = Object.hasOwn(TYPES, type) ? TYPES[type] : null
  if (!t || (t.interne && !interne?.interne)) throw erreur('Type de travail inconnu', 400)
  // Ce qui se déduit du disque quand la demande ne le dit pas (le profil par défaut d'un remake).
  const params = t.completer ? await t.completer(demande ?? {}) : (demande ?? {})
  const travail = t.preparer(params, interne ?? {})
  if (!ID.test(travail.id)) throw erreur('Travail invalide', 400)
  // Ce que le disque doit confirmer avant de lancer quoi que ce soit (le profil existe, le projet a ce compte…).
  await t.verifier?.(params)
  const existant = await lireTravail(travail.id).catch(() => null)
  if (ACTIFS.has(existant?.statut)) return existant

  const maintenant = new Date().toISOString()
  const etat = {
    id: travail.id,
    type,
    titre: travail.titre,
    commande: travail.commande,
    contexte: travail.contexte,
    statut: 'en-file',
    etapes: travail.etapes.map((e) => ({ ...e, statut: 'a-faire' })),
    etape: null,
    message: 'En attente d’une place',
    resultat: null,
    demandeLe: maintenant,
    debut: maintenant,
    fin: null,
    pid: null,
  }
  // Déjà fait (une vidéo scriptée) : on rend le projet existant, Claude ne repart pas.
  if (t.deja) {
    if (existant?.statut === 'fini' && typeof existant.resultat?.slug === 'string' && (await projetExiste(existant.resultat.slug))) return existant
    const slug = await t.deja(params)
    if (slug) {
      await ecrireJSON(['travaux', `${travail.id}.json`], {
        ...etat, statut: 'fini', etapes: etat.etapes.map((e) => ({ ...e, statut: 'fait' })), message: 'Déjà scriptée : ton script est prêt.', resultat: { slug, deja: true }, fin: maintenant,
      })
      return lireTravail(travail.id)
    }
  }
  const groupe = groupeDe(type)
  await avecVerrou(groupe, async () => {
    // Deux demandes au même instant : la seconde retrouve la première.
    const actuel = await lireJSON(['travaux', `${travail.id}.json`], null)
    if (ACTIFS.has(actuel?.statut)) return
    // Un programme (le rendu d'un rush) se lance tel quel, sans Claude ; sinon la demande part à `claude -p`.
    await ecrireJSON(['travaux', `${travail.id}.json`], travail.programme
      ? { ...etat, programme: travail.programme }
      : { ...etat, modele: travail.modele, effort: travail.effort ?? 'medium', demande: `${travail.commande}\n\n${travail.details ? `${travail.details}\n\n` : ''}${consignes(travail.id, travail.etapes)}\n` })
    await remplir(groupe)
  })
  return lireTravail(travail.id)
}

// Côté lanceur : Claude reçoit toute la demande par l'entrée standard (la ligne de commande reste fixe,
// sans rien à échapper) et écrit son journal stream-json à côté de l'état.
async function executer(id) {
  const etat = await lireJSON(['travaux', `${id}.json`], null)
  // Annulé ou retiré de la file entre-temps : rien à lancer.
  const programme = Array.isArray(etat?.programme) && etat.programme.length && etat.programme.every((s) => typeof s === 'string') ? etat.programme : null
  if ((!etat?.demande && !programme) || etat.statut !== 'en-cours') return
  // Le lanceur note lui-même son pid avant de lancer Claude : personne d'autre n'écrit l'état à ce moment-là.
  await ecrireJSON(['travaux', `${id}.json`], { ...etat, pid: process.pid })
  const journal = openSync(fichierJournal(id), 'w')
  const env = { ...process.env, HERMES_TRAVAIL: id }
  let enfant
  if (programme) {
    // Le rendu d'un rush : une liste d'arguments fixée par le serveur, sans shell ni entrée standard.
    enfant = spawn(programme[0], programme.slice(1), { cwd: RACINE, windowsHide: true, stdio: ['ignore', journal, journal], env })
  } else {
    const ligne = process.env.HERMES_CLAUDE_CMD
      || `claude -p --model ${etat.modele ?? 'opus'} --effort ${etat.effort ?? 'medium'} --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "${OUTILS}"`
    enfant = spawn(ligne, { cwd: RACINE, shell: true, windowsHide: true, stdio: ['pipe', journal, journal], env })
  }
  closeSync(journal)
  if (!programme) enfant.stdin.end(etat.demande)
  const code = await new Promise((ok) => {
    enfant.on('exit', ok)
    enfant.on('error', () => ok(1))
  })
  await terminer(id, code)
  // La place est libre : le premier de la file démarre.
  await suivants(groupeDe(etat.type))
}

// Claude a rendu la main : si le skill n'a pas conclu lui-même, on conclut d'après le code de sortie
// (ou, quand Hermes a redémarré entre-temps et ne le connaît pas, d'après la fin du journal).
async function terminer(id, code) {
  const etat = await lireJSON(['travaux', `${id}.json`], null)
  if (!etat || etat.statut !== 'en-cours') return
  const fin = await derniereSortie(id)
  const reussi = code == null ? fin.reussi === true : code === 0
  // Un programme (rendu d'un rush) n'écrit pas de stream-json : sa dernière ligne dit pourquoi il s'est arrêté.
  const qui = etat.programme ? 'Le rendu' : 'Claude'
  const echec = etat.programme ? (fin.erreur ?? fin.derniere) : (fin.erreur ?? fin.texte)
  const resultat = etat.resultat ?? (reussi ? await TYPES[etat.type]?.conclure?.(etat.contexte ?? {}).catch(() => null) : null) ?? null
  await ecrireJSON(['travaux', `${id}.json`], {
    ...etat,
    statut: reussi ? 'fini' : 'erreur',
    etapes: reussi ? etat.etapes.map((e) => ({ ...e, statut: 'fait' })) : etat.etapes,
    message: reussi ? (fin.texte ?? 'Terminé') : (echec ?? (code == null ? `${qui} s’est arrêté sans finir` : `${qui} s’est arrêté (code ${code})`)),
    resultat,
    fin: new Date().toISOString(),
  })
}

// La fin du journal stream-json : la dernière action de Claude et, s'il a fini, son texte final.
async function derniereSortie(id) {
  let brut = ''
  try {
    const f = await open(fichierJournal(id), 'r')
    const { size } = await f.stat()
    const longueur = Math.min(size, 64_000)
    const tampon = Buffer.alloc(longueur)
    await f.read(tampon, 0, longueur, size - longueur)
    await f.close()
    brut = tampon.toString('utf8')
  } catch {
    return {}
  }
  const out = {}
  for (const ligne of brut.split(/\r?\n/)) {
    let m
    try {
      m = JSON.parse(ligne)
    } catch {
      if (/error|erreur/i.test(ligne) && ligne.length < 400) out.erreur = ligne.trim()
      if (ligne.trim()) out.derniere = ligne.trim().slice(0, 400)
      continue
    }
    if (!m || typeof m !== 'object') {
      out.derniere = ligne.trim().slice(0, 400)
      continue
    }
    if (m.type === 'result') {
      out.texte = typeof m.result === 'string' ? m.result.trim().slice(0, 2000) : out.texte
      out.reussi = !m.is_error
      if (m.is_error) out.erreur = out.texte
    }
    for (const c of m.message?.content ?? []) {
      if (c.type === 'tool_use') out.action = decrire(c)
      else if (c.type === 'text' && c.text?.trim()) out.action = c.text.trim().split('\n')[0].slice(0, 160)
    }
  }
  return out
}

function decrire(c) {
  const i = c.input ?? {}
  if (c.name === 'Bash' || c.name === 'PowerShell') return `Lance ${String(i.description || i.command || '').slice(0, 120)}`
  if (c.name === 'Read') return `Lit ${path.basename(String(i.file_path ?? ''))}`
  if (c.name === 'Write' || c.name === 'Edit') return `Écrit ${path.basename(String(i.file_path ?? ''))}`
  if (c.name === 'Task' || c.name === 'Agent') return `Confie une analyse à un sous-agent : ${String(i.description ?? '').slice(0, 100)}`
  if (c.name === 'WebSearch' || c.name === 'WebFetch') return `Cherche sur le web : ${String(i.query ?? i.url ?? '').slice(0, 100)}`
  return c.name
}

export async function lireTravail(id) {
  if (!ID.test(String(id ?? ''))) throw erreur('Travail introuvable', 404)
  let etat = await lireEtat(id)
  // Claude parti sans conclure : on le dit au lieu de tourner sans fin, et sa place revient à la file.
  // En file : une place libre que personne n'a prise (Hermes redémarré, lanceur tué) est rattrapée ici.
  if (perdu(etat) || etat.statut === 'en-file') {
    if (perdu(etat)) await terminer(id, null)
    await suivants(groupeDe(etat.type)).catch(() => {})
    etat = await lireEtat(id)
  }
  const sortie = etat.statut === 'en-cours' ? await derniereSortie(id) : {}
  const rang = etat.statut === 'en-file' ? rangs(await lireEtats()).get(id) ?? 1 : null
  const { demande: _demande, programme: _programme, ...visible } = etat
  // Un rendu de rush n'a pas d'actions de Claude : sa dernière ligne de journal en tient lieu.
  return { ...visible, rang, derniereAction: etat.statut === 'en-cours' ? sortie.action ?? (etat.programme ? sortie.derniere ?? null : null) : null }
}

// Les travaux d'un type (ou de plusieurs, séparés par des virgules : « remake,montage »), du plus récent au plus
// ancien, sans le détail (pour marquer les cartes en cours ou en file).
export async function listerTravaux(type) {
  let etats = await lireEtats()
  const groupes = new Set(etats.filter((e) => perdu(e) || e.statut === 'en-file').map((e) => groupeDe(e.type)))
  if (groupes.size) {
    for (const f of groupes) await suivants(f).catch(() => {})
    etats = await lireEtats()
  }
  const r = rangs(etats)
  const types = type ? new Set(String(type).split(',').map((t) => t.trim()).filter(Boolean)) : null
  return etats
    .filter((e) => !types || types.has(e.type))
    .map((e) => ({ id: e.id, type: e.type, statut: e.statut, rang: r.get(e.id) ?? null, contexte: e.contexte ?? null, resultat: e.resultat ?? null, debut: e.debut, fin: e.fin ?? null }))
    .sort((a, b) => String(b.debut).localeCompare(String(a.debut)))
}

// Arrête un travail qui tourne, ou le retire de la file ; sa place passe au suivant.
export async function annulerTravail(id) {
  const etat = await lireTravail(id)
  if (!ACTIFS.has(etat.statut)) return etat
  const groupe = groupeDe(etat.type)
  await avecVerrou(groupe, async () => {
    const actuel = await lireEtat(id)
    if (actuel.statut === 'en-cours' && actuel.pid) {
      if (process.platform === 'win32') spawn('taskkill', ['/PID', String(actuel.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {})
      else
        try {
          process.kill(-actuel.pid)
        } catch {
          /* déjà parti */
        }
    }
    if (ACTIFS.has(actuel.statut)) {
      await ecrireJSON(['travaux', `${id}.json`], { ...actuel, statut: 'annule', message: actuel.statut === 'en-file' ? 'Retiré de la file' : 'Annulé', fin: new Date().toISOString() })
    }
    await remplir(groupe)
  })
  return lireTravail(id)
}

// node server/travaux.mjs <id> : le lanceur détaché d'un travail.
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  executer(process.argv[2]).catch(() => process.exit(1))
}
