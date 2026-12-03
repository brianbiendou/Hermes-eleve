// Archiveur : libère le disque, toutes les heures.
//   node outils/moteurs/archiver.mjs [--essai] [--projet <slug>]
// 1. Les vidéos publiées sont SUPPRIMÉES du PC : dès que l'heure de chaque publication d'un projet est passée d'une
//    heure et que plus rien n'attend (chaque réseau « publie », ou « programme » chez Buffer qui l'a envoyé), on efface
//    rushes/, montage/ et versions/ en entier, les vidéos du dossier de publication, et une ancienne copie rangée dans
//    <archives>/projets/<slug>/ s'il y en a une. Restent seulement projet.json, script.md, revues, plan.json, légendes
//    et la couverture du Planning, plus `archive.json` (ce qui a été effacé). Un projet en attente, en erreur ou en
//    banque ne bouge pas. Pour garder tes vidéos publiées, mets HERMES_GARDER_PUBLIEES=1 dans .env.
// 2. Les captures d'écran des tests (captures/) de plus de 7 jours, les vidéos et planches des remakes
//    (contenu/veille/remake/<code>/) de plus de 14 jours et les journaux des travaux de plus de 30 jours sont rangés
//    dans le dossier d'archives : HERMES_ARCHIVES (dans .env, chemin absolu ou relatif à la racine de Hermes), sinon
//    archives/ à la racine.
// Ranger = copier, vérifier la taille, puis seulement supprimer l'original. Rien n'est jamais rangé sans copie.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ESSAI = process.argv.includes('--essai')
const SEUL = (() => { const i = process.argv.indexOf('--projet'); return i > 0 ? process.argv[i + 1] : null })()
const JOUR = 86_400_000
// Marge après l'heure de publication : le temps que Buffer ou le publieur confirme la sortie.
const MARGE_MS = 60 * 60 * 1000
const MEDIAS = /\.(mp4|mov|webm|mkv|avi|m4v|wav|mp3|m4a|aac|flac|ogg|png|jpe?g|webp|gif|blend|blend1|psd|zip|exr|tif?f)$/i
const GROS = 1024 * 1024

// Les réglages de .env (HERMES_ENV dans les tests), que l'environnement du processus remplace.
export function lireEnv() {
  const env = {}
  try {
    for (const ligne of fs.readFileSync(process.env.HERMES_ENV || path.join(RACINE, '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(ligne)
      if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
    }
  } catch { /* pas de .env : les valeurs par défaut */ }
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
  return env
}

// Le dossier d'archives : HERMES_ARCHIVES, sinon archives/ à la racine de Hermes.
export function dossierArchives(env = lireEnv()) {
  const choisi = String(env.HERMES_ARCHIVES ?? '').trim()
  return choisi ? path.resolve(RACINE, choisi) : path.join(RACINE, 'archives')
}

// HERMES_GARDER_PUBLIEES=1 : les vidéos publiées restent sur le PC.
export const gardePubliees = (env = lireEnv()) => /^(1|oui|true)$/i.test(String(env.HERMES_GARDER_PUBLIEES ?? '').trim())

export function dossiers() {
  const donnees = process.env.HERMES_DONNEES || path.join(RACINE, 'donnees')
  return {
    donnees,
    contenu: process.env.HERMES_CONTENU || path.join(RACINE, 'contenu'),
    captures: process.env.HERMES_CAPTURES || path.join(RACINE, 'captures'),
    archives: dossierArchives(),
    jobs: path.join(donnees, 'automatisations', 'jobs'),
  }
}

const lireJSON = async (f, defaut = null) => {
  try { return JSON.parse(await fsp.readFile(f, 'utf8')) } catch { return defaut }
}
async function ecrireJSON(f, donnees) {
  await fsp.mkdir(path.dirname(f), { recursive: true })
  const tmp = `${f}.${process.pid}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(donnees, null, 2) + '\n')
  await fsp.rename(tmp, f)
}

async function* fichiers(dossier) {
  let entrees = []
  try { entrees = await fsp.readdir(dossier, { withFileTypes: true }) } catch { return }
  for (const e of entrees) {
    const p = path.join(dossier, e.name)
    if (e.isDirectory()) yield* fichiers(p)
    else if (e.isFile()) yield p
  }
}

async function retirerDossiersVides(dossier, garder) {
  let entrees = []
  try { entrees = await fsp.readdir(dossier, { withFileTypes: true }) } catch { return }
  for (const e of entrees) if (e.isDirectory()) await retirerDossiersVides(path.join(dossier, e.name), false)
  if (garder) return
  try { if (!(await fsp.readdir(dossier)).length) await fsp.rmdir(dossier) } catch { /* pas vide ou occupé */ }
}

// Copie, vérifie la taille, puis supprime l'original. Un fichier déjà copié (même taille) est seulement retiré de sa place.
async function deplacer(source, cible, bilan) {
  const infos = await fsp.stat(source)
  bilan.fichiers++
  bilan.octets += infos.size
  if (ESSAI) return
  await fsp.mkdir(path.dirname(cible), { recursive: true })
  const deja = await fsp.stat(cible).catch(() => null)
  if (!deja || deja.size !== infos.size) {
    await fsp.copyFile(source, cible)
    const copie = await fsp.stat(cible)
    if (copie.size !== infos.size) throw new Error(`copie incomplète : ${cible}`)
    await fsp.utimes(cible, infos.atime, infos.mtime).catch(() => {})
  }
  await fsp.unlink(source)
}

// Supprime un fichier d'une vidéo publiée (compté dans le bilan).
async function supprimer(source, bilan) {
  const infos = await fsp.stat(source)
  bilan.fichiers++
  bilan.octets += infos.size
  if (!ESSAI) await fsp.unlink(source)
}

// Taille et nombre de fichiers d'un dossier (pour le bilan d'une ancienne archive effacée).
async function mesurer(dossier) {
  let fichiersN = 0
  let octets = 0
  for await (const f of fichiers(dossier)) {
    const s = await fsp.stat(f).catch(() => null)
    if (s) { fichiersN++; octets += s.size }
  }
  return { fichiers: fichiersN, octets }
}

// Un projet est prêt quand toutes ses publications ont passé leur heure et que plus rien n'attend ni n'a échoué.
export function projetPret(publications, projet, maintenant = Date.now()) {
  if (publications.length) {
    return publications.every((p) => {
      const t = p.quand ? Date.parse(p.quand) : NaN
      if (!Number.isFinite(t) || t + MARGE_MS > maintenant) return false
      const cibles = p.cibles ?? []
      return cibles.length > 0 && cibles.every((c) => c.statut === 'publie' || c.statut === 'programme')
    })
  }
  // Sans publication dans le Planning : seulement un projet marqué publié.
  return projet?.statut === 'publie'
}

// Ce qui reste dans le projet : les petits fichiers texte que Hermes lit, et la couverture affichée par le Planning.
// Les dossiers de travail d'une vidéo (rushes, montage, versions) partent en entier, petits fichiers compris.
const DOSSIERS_DE_TRAVAIL = new Set(['rushes', 'montage', 'versions'])
export function aGarder(relatif, taille) {
  const nom = path.basename(relatif)
  if (DOSSIERS_DE_TRAVAIL.has(relatif.split(/[\\/]/)[0])) return false
  if (/^couverture\.(jpe?g|png|webp)$/i.test(nom) && relatif.split(/[\\/]/)[0] === 'publication') return true
  if (nom === 'archive.json') return true
  if (MEDIAS.test(nom)) return false
  return taille < GROS
}

async function archiverProjets(d, bilan, messages) {
  const base = path.join(d.contenu, 'projets')
  let slugs = []
  try { slugs = (await fsp.readdir(base, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name) } catch { return }
  const publications = []
  for (const f of await fsp.readdir(path.join(d.donnees, 'publications')).catch(() => [])) {
    if (f.endsWith('.json')) {
      const p = await lireJSON(path.join(d.donnees, 'publications', f))
      if (p) publications.push(p)
    }
  }
  for (const slug of slugs) {
    if (SEUL && slug !== SEUL) continue
    const dossier = path.join(base, slug)
    const projet = await lireJSON(path.join(dossier, 'projet.json'))
    if (!projet) continue
    if (!projetPret(publications.filter((p) => p.projet === slug), projet)) continue
    const cible = path.join(d.archives, 'projets', slug)
    const avant = { fichiers: bilan.fichiers, octets: bilan.octets }
    for await (const f of fichiers(dossier)) {
      const relatif = path.relative(dossier, f)
      const infos = await fsp.stat(f).catch(() => null)
      if (!infos || aGarder(relatif, infos.size)) continue
      await supprimer(f, bilan)
    }
    // Une ancienne copie rangée dans le dossier d'archives part aussi.
    if (fs.existsSync(cible)) {
      const m = await mesurer(cible)
      bilan.fichiers += m.fichiers
      bilan.octets += m.octets
      if (!ESSAI) await fsp.rm(cible, { recursive: true, force: true })
    }
    const compte = bilan.fichiers - avant.fichiers
    if (!compte) continue
    bilan.projets.push(slug)
    messages.push(`${slug} : ${n(compte)}, ${mo(bilan.octets - avant.octets)}`)
    if (!ESSAI) {
      const ancien = await lireJSON(path.join(dossier, 'archive.json'), {})
      await ecrireJSON(path.join(dossier, 'archive.json'), {
        supprime: true,
        le: new Date().toISOString(),
        fichiers: (ancien.fichiers ?? 0) + compte,
        octets: (ancien.octets ?? 0) + (bilan.octets - avant.octets),
        note: 'Vidéo publiée : rushes, montage, versions et vidéos de publication supprimés du PC (outils/moteurs/archiver.mjs ; HERMES_GARDER_PUBLIEES=1 dans .env pour les garder).',
      })
      for (const sous of DOSSIERS_DE_TRAVAIL) await fsp.rm(path.join(dossier, sous), { recursive: true, force: true })
      await retirerDossiersVides(dossier, true)
    }
  }
}

// Fichiers plus vieux que `jours` sous `source`, rangés au même chemin sous `cible` ; `filtre` choisit lesquels.
async function archiverVieux(source, cible, jours, bilan, filtre = () => true) {
  const limite = Date.now() - jours * JOUR
  const avant = bilan.fichiers
  for await (const f of fichiers(source)) {
    const relatif = path.relative(source, f)
    const infos = await fsp.stat(f).catch(() => null)
    if (!infos || infos.mtimeMs > limite || !filtre(relatif, infos.size)) continue
    await deplacer(f, path.join(cible, relatif), bilan)
  }
  if (!ESSAI && bilan.fichiers > avant) await retirerDossiersVides(source, true)
  return bilan.fichiers - avant
}

const n = (x) => `${x} fichier${x > 1 ? 's' : ''}`
const mo = (o) => (o >= 1024 ** 3 ? `${(o / 1024 ** 3).toFixed(1).replace('.', ',')} Go` : `${Math.round(o / 1024 ** 2)} Mo`)

export async function archiver() {
  const d = dossiers()
  const racineArchives = path.parse(d.archives).root
  if (!fs.existsSync(racineArchives)) throw new Error(`le disque des archives (${racineArchives}) est introuvable : rien n'a bougé (règle HERMES_ARCHIVES dans .env)`)
  const bilan = { fichiers: 0, octets: 0, projets: [] }
  const messages = []
  if (!gardePubliees()) await archiverProjets(d, bilan, messages)
  if (!SEUL) {
    const autres = { fichiers: 0, octets: 0 }
    const c = await archiverVieux(d.captures, path.join(d.archives, 'captures'), 7, autres)
    // Remakes : on garde l'analyse et la transcription (petits fichiers), on range la vidéo et les planches.
    const r = await archiverVieux(path.join(d.contenu, 'veille', 'remake'), path.join(d.archives, 'veille-remake'), 14, autres, (rel, taille) => MEDIAS.test(rel) || taille >= GROS)
    const t = await archiverVieux(path.join(d.donnees, 'travaux'), path.join(d.archives, 'travaux'), 30, autres, (rel) => rel.endsWith('.log'))
    if (c) messages.push(`captures d'écran : ${n(c)}`)
    if (r) messages.push(`vidéos et planches des remakes : ${n(r)}`)
    if (t) messages.push(`journaux des travaux : ${n(t)}`)
    bilan.fichiers += autres.fichiers
    bilan.octets += autres.octets
  }
  return { ...bilan, messages, archives: d.archives }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const d = dossiers()
  const job = (sante, extra) => ({
    id: 'archiveur', nom: 'Archiveur', compte: 'tous', plateforme: 'disque', declencheur: 'toutes les heures',
    sante, dernierPassage: new Date().toISOString(), ...extra,
  })
  archiver().then(async (b) => {
    const resume = b.fichiers ? `${n(b.fichiers)}, ${mo(b.octets)} ${ESSAI ? 'à libérer' : 'libérés'} (vidéos publiées supprimées, le reste rangé dans ${b.archives})` : 'rien à libérer'
    console.log(`${ESSAI ? '[essai] ' : ''}Archiveur : ${resume}.`)
    for (const m of b.messages) console.log(`  ${m}`)
    if (!ESSAI) {
      const ancien = await lireJSON(path.join(d.jobs, 'archiveur.json'), {})
      const total = (ancien.totalOctets ?? 0) + b.octets
      await ecrireJSON(path.join(d.jobs, 'archiveur.json'), job('ok', {
        totalOctets: total,
        metriques: [
          { label: 'Rangés ce passage', valeur: mo(b.octets) },
          { label: 'Libérés au total', valeur: mo(total) },
          { label: 'Projets archivés ce passage', valeur: b.projets.length },
        ],
      }))
    }
  }).catch(async (e) => {
    console.error(`Archiveur : ${e.message}`)
    if (!ESSAI) await ecrireJSON(path.join(d.jobs, 'archiveur.json'), job('erreur', { metriques: [], derniereErreur: e.message.slice(0, 400) })).catch(() => {})
    process.exitCode = 1
  })
}
