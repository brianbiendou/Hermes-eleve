// Toutes les vidéos montées, sur ce PC : les versions des projets de Hermes (contenu/projets/<slug>/versions) et, si tu
// en déclares, les dossiers de livraison d'ateliers vidéo hors de Hermes. Rien n'est copié : la page Studio lit les
// fichiers où ils sont, par /media/pc/<id>, et l'Explorateur les montre dans leur dossier.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { CONTENU } from './atelier/config.mjs'

// Les ateliers vidéo hors de Hermes : aucun par défaut. `HERMES_ATELIERS_VIDEO` (variable d'environnement) en déclare,
// en JSON : [{ "id": "mon-atelier", "nom": "Mon atelier", "pole": "<id de marque ou null>", "dossier": "<dossier de livraison>" }].
const ATELIERS_PAR_DEFAUT = []

export function ateliersVideo() {
  if (process.env.HERMES_ATELIERS_VIDEO) {
    try {
      const liste = JSON.parse(process.env.HERMES_ATELIERS_VIDEO)
      if (Array.isArray(liste)) return liste
    } catch { /* réglage illisible : les ateliers par défaut */ }
  }
  return ATELIERS_PAR_DEFAUT
}

// Les fichiers lourds des projets publiés, rangés par l'archiveur (outils/moteurs/archiver.mjs) dans le même dossier que
// lui : HERMES_ARCHIVES (variable d'environnement, sinon ligne de .env ; chemin absolu ou relatif à la racine de Hermes),
// sinon archives/ à la racine. Le .env n'est relu que quand il change (mêmes règles que server/connexions.mjs).
const RACINE = path.resolve(import.meta.dirname, '..')
let cacheEnv = { cle: null, valeur: '' }
function archivesDuFichierEnv() {
  const fichier = process.env.HERMES_ENV || path.join(RACINE, '.env')
  let cle = 'absent'
  try {
    const s = statSync(fichier)
    cle = `${fichier}:${s.mtimeMs}:${s.size}`
  } catch {
    /* pas de .env : le dossier par défaut */
  }
  if (cle === cacheEnv.cle) return cacheEnv.valeur
  let valeur = ''
  if (cle !== 'absent') {
    for (const ligne of readFileSync(fichier, 'utf8').split(/\r?\n/)) {
      const m = ligne.match(/^\s*(?:export\s+)?HERMES_ARCHIVES\s*=\s*(.*?)\s*$/)
      if (m && !ligne.trim().startsWith('#')) valeur = m[1].replace(/^(["'])(.*)\1$/, '$2').trim()
    }
  }
  cacheEnv = { cle, valeur }
  return valeur
}
function dossierArchives() {
  const choisi = String(process.env.HERMES_ARCHIVES ?? '').trim() || archivesDuFichierEnv()
  return choisi ? path.resolve(RACINE, choisi) : path.join(RACINE, 'archives')
}
const archivesProjets = () => path.join(dossierArchives(), 'projets')

// Une racine par source : « projets » (contenu/projets), « archives » (les projets publiés rangés par l'archiveur), puis chaque
// atelier. Un id = racine + chemin relatif encodé.
function racines() {
  return [
    { id: 'projets', dossier: path.join(CONTENU, 'projets') },
    { id: 'archives', dossier: archivesProjets() },
    ...ateliersVideo().map((a) => ({ id: a.id, dossier: a.dossier })),
  ]
}

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url')
export const idDe = (racine, relatif) => `${racine}~${b64(relatif.split(path.sep).join('/'))}`

// Un id ne sert que des vidéos et des images rangées sous une racine connue ; tout le reste est refusé.
export function cheminDeId(id) {
  const m = /^([a-z0-9-]+)~([A-Za-z0-9_-]+)$/.exec(String(id ?? ''))
  if (!m) return null
  const racine = racines().find((r) => r.id === m[1])
  if (!racine) return null
  const relatif = Buffer.from(m[2], 'base64url').toString('utf8')
  if (!relatif || relatif.split('/').some((s) => s === '..' || s === '' || s === '.')) return null
  if (!/\.(mp4|webm|mov|png|jpe?g)$/i.test(relatif)) return null
  const base = path.resolve(racine.dossier)
  const cible = path.resolve(base, ...relatif.split('/'))
  if (!cible.startsWith(base + path.sep)) return null
  return cible
}

const lireJson = async (f) => {
  try { return JSON.parse(await readFile(f, 'utf8')) } catch { return null }
}
const titreDeNom = (nom) => nom.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/^\s+|\s+$/g, '')
const numeroVersion = (nom) => Number(/^v(\d+)\.mp4$/i.exec(nom)?.[1] ?? 0)

async function videosDesProjets() {
  const base = path.join(CONTENU, 'projets')
  let slugs = []
  try { slugs = (await readdir(base, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name) } catch { return [] }
  const sorties = []
  for (const slug of slugs) {
    const dossier = path.join(base, slug)
    const projet = await lireJson(path.join(dossier, 'projet.json'))
    if (!projet) continue
    // Un projet publié a pu être rangé dans les archives (archive.json) : ses vidéos se lisent alors là-bas.
    const ou = [{ racine: 'projets', base: dossier }]
    if (existsSync(path.join(dossier, 'archive.json'))) ou.push({ racine: 'archives', base: path.join(archivesProjets(), slug) })
    let versions = []
    let fichier = null
    let lieu = ou[0]
    for (const l of ou) {
      let liste = []
      try { liste = (await readdir(path.join(l.base, 'versions'))).filter((n) => /^v\d+\.mp4$/i.test(n)).sort((a, b) => numeroVersion(a) - numeroVersion(b)) } catch { /* aucune version */ }
      if (liste.length) {
        versions = liste
        fichier = path.join('versions', liste.at(-1))
        lieu = l
        break
      }
    }
    // Les vidéos livrées par un atelier n'ont parfois que le dossier de publication.
    if (!fichier) {
      const l = ou.find((x) => existsSync(path.join(x.base, 'publication', 'video.mp4')))
      if (l) {
        fichier = path.join('publication', 'video.mp4')
        lieu = l
      }
    }
    if (!fichier) continue
    const infos = await stat(path.join(lieu.base, fichier)).catch(() => null)
    if (!infos) continue
    const couverture = ['couverture.jpg', 'couverture.png', 'miniature.png', 'miniature.jpg'].find((n) => existsSync(path.join(dossier, 'publication', n)))
    sorties.push({
      id: idDe(lieu.racine, path.join(slug, fichier)),
      archive: lieu.racine === 'archives',
      titre: projet.titre || slug,
      pole: projet.pole ?? null,
      origine: 'projets',
      nomOrigine: 'Hermes',
      fichier: path.join(lieu.base, fichier),
      miniature: couverture ? idDe('projets', path.join(slug, 'publication', couverture)) : null,
      date: infos.mtime.toISOString(),
      taille: infos.size,
      projet: slug,
      statut: projet.statut ?? null,
      versions: versions.length,
      version: versions.at(-1)?.replace(/\.mp4$/i, '') ?? null,
      // « Voir le rush » (server/rush.mjs) : seulement tant que le dossier montage/ est encore sur le PC.
      rush: existsSync(path.join(dossier, 'montage')),
      source: typeof projet.source === 'string' ? path.resolve(projet.source) : null,
    })
  }
  return sorties
}

async function videosDesAteliers() {
  const sorties = []
  for (const atelier of ateliersVideo()) {
    let noms = []
    try { noms = await readdir(atelier.dossier) } catch { continue }
    const images = new Set(noms.filter((n) => /\.(png|jpe?g)$/i.test(n)))
    for (const nom of noms.filter((n) => /\.(mp4|webm|mov)$/i.test(n))) {
      const infos = await stat(path.join(atelier.dossier, nom)).catch(() => null)
      if (!infos?.isFile()) continue
      const racineNom = nom.replace(/\.[^.]+$/, '')
      const image = ['png', 'jpg', 'jpeg'].map((e) => `${racineNom}.${e}`).find((n) => images.has(n))
      sorties.push({
        id: idDe(atelier.id, nom),
        titre: titreDeNom(nom),
        pole: atelier.pole ?? null,
        origine: atelier.id,
        nomOrigine: atelier.nom,
        fichier: path.join(atelier.dossier, nom),
        miniature: image ? idDe(atelier.id, image) : null,
        date: infos.mtime.toISOString(),
        taille: infos.size,
        projet: null,
        statut: null,
        versions: 0,
        version: null,
        rush: false,
        source: null,
      })
    }
  }
  return sorties
}

const cle = (f) => path.resolve(f).toLowerCase()

// Les projets sans vidéo sur le PC qui pointent vers une livraison d'atelier (projet.json « source »).
async function projetsParSource(dejaVus) {
  const base = path.join(CONTENU, 'projets')
  const map = new Map()
  let slugs = []
  try { slugs = (await readdir(base, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name) } catch { return map }
  for (const slug of slugs) {
    if (dejaVus.has(slug)) continue
    const projet = await lireJson(path.join(base, slug, 'projet.json'))
    if (typeof projet?.source === 'string') map.set(cle(projet.source), { slug, titre: projet.titre, statut: projet.statut })
  }
  return map
}

// Une vidéo d'atelier rangée dans un projet de Hermes (projet.json « source ») n'apparaît qu'une fois, avec son
// projet, son titre et la miniature de l'atelier si le projet n'en a pas.
export async function listerVideos() {
  const [projets, ateliers] = await Promise.all([videosDesProjets(), videosDesAteliers()])
  const parSource = new Map(projets.filter((p) => p.source).map((p) => [cle(p.source), p]))
  // Un projet publié dont les vidéos sont effacées du PC (archiveur) garde sa « source » d'atelier : la vidéo de
  // l'atelier prend alors le projet, son titre et son statut, pour ne jamais apparaître en double ni sans statut.
  const sansVideo = await projetsParSource(new Set(projets.map((p) => p.projet)))
  const restes = []
  for (const v of ateliers) {
    const projet = parSource.get(cle(v.fichier))
    if (projet) {
      projet.nomOrigine = v.nomOrigine
      projet.miniature ??= v.miniature
    } else {
      const p = sansVideo.get(cle(v.fichier))
      restes.push(p ? { ...v, projet: p.slug, titre: p.titre || v.titre, statut: p.statut ?? null } : v)
    }
  }
  const videos = [...projets, ...restes]
    .map(({ fichier, source, ...v }) => ({ ...v, dossier: path.dirname(fichier), nomFichier: path.basename(fichier) }))
    .sort((a, b) => b.date.localeCompare(a.date))
  return {
    videos,
    sources: [{ id: 'projets', nom: 'Hermes' }, ...ateliersVideo().map((a) => ({ id: a.id, nom: a.nom, trouve: existsSync(a.dossier) }))],
  }
}

// Montre la vidéo sélectionnée dans l'Explorateur Windows.
export function montrerVideo(id) {
  const cible = cheminDeId(id)
  if (!cible || !existsSync(cible)) throw Object.assign(new Error('vidéo introuvable'), { status: 404 })
  spawn('explorer.exe', [`/select,${cible}`], { detached: true, stdio: 'ignore' }).unref()
  return { ok: true }
}
