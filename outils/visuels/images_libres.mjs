#!/usr/bin/env node
// Vraies photos libres de droits pour le montage (Hermes) : Openverse et Wikimedia Commons sans clé,
// Pexels en plus si PEXELS_API_KEY est dans .env (gratuit, sans attribution).
//
//   node outils/visuels/images_libres.mjs "<requête>" --nombre 6 --sortie <dossier> [--portrait] [--paysage]
//        [--type photo|illustration|tout] [--min 1000] [--sources pexels,openverse,commons] [--liste]
//
//   requête      en anglais ; plusieurs variantes séparées par « | » élargissent la recherche
//   --nombre     images à télécharger (défaut 6)
//   --sortie     dossier (créé au besoin) ; credits.json y est complété, jamais écrasé
//   --portrait   images hautes d'abord (vertical 9:16), puis des larges assez grandes pour y recadrer un 9:16
//                (marquées « recadrer » dans credits.json) ; --paysage l'inverse
//   --type       photo (défaut) : pas de dessins ni de SVG ; illustration ; tout
//   --min        plus grand côté minimal en pixels (défaut 1000 ; Flickr via Openverse plafonne à 1024)
//   --liste      n'écrit rien : affiche les candidats retenus (JSON)
//
// Écris la requête en anglais : les trois banques sont indexées surtout en anglais
// (« person scrolling phone » donne bien plus que « personne qui scrolle »).
// Licences gardées : CC0, domaine public (PDM), CC BY, CC BY-SA. Jamais NC, ND ni licence inconnue.
// Ce qui est marqué comme généré par IA (tags, catégories, description) est écarté.
// credits.json : { images: [{ fichier, source, titre, auteur, licence, licenceUrl, lien, attribution, attributionTexte, requete }] }
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const AGENT = 'Hermes/1.0 (montage video local)'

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

// Seul le NOM de la clé Pexels nous intéresse ; la valeur ne sort jamais de ce processus.
export function clePexels() {
  if (process.env.PEXELS_API_KEY) return process.env.PEXELS_API_KEY
  try {
    const brut = fs.readFileSync(process.env.HERMES_ENV || path.join(RACINE, '.env'), 'utf8')
    const m = brut.match(/^\s*PEXELS_API_KEY\s*=\s*(.*?)\s*$/m)
    return m ? m[1].replace(/^["']|["']$/g, '') || null : null
  } catch {
    return null
  }
}

// ---------- Licences ----------
// Ramène « CC BY-SA 4.0 », « cc-by-sa-3.0-de », « by-sa », « Public domain », « pdm »… à un code court.
export function normaliserLicence(brut) {
  const s = String(brut ?? '').toLowerCase().trim().replace(/[_\s]+/g, '-')
  if (!s) return null
  if (/^(cc-?)?zero|^cc0|^cc-0/.test(s)) return 'cc0'
  if (/^(pdm|pd|public-?domain|domaine-public|no-restrictions|pd-)/.test(s) || s.startsWith('pd-')) return 'pdm'
  if (s === 'pexels' || s === 'pexels-license') return 'pexels'
  const m = s.replace(/^creative-?commons-?/, 'cc-').replace(/^cc-?/, '').match(/^(by(?:-(?:nc|nd|sa))*)(?:-[\d.]+.*)?$/)
  if (m) return m[1]
  return s
}

const LICENCES = {
  cc0: { nom: 'CC0', attribution: false },
  pdm: { nom: 'Domaine public', attribution: false },
  pexels: { nom: 'Licence Pexels', attribution: false },
  by: { nom: 'CC BY', attribution: true },
  'by-sa': { nom: 'CC BY-SA', attribution: true },
}

// null si la licence ne permet pas une vidéo publiée (NC, ND, inconnue).
export function licenceUtilisable(brut) {
  const code = normaliserLicence(brut)
  return code && LICENCES[code] ? { code, ...LICENCES[code] } : null
}

// ---------- Génération par IA ----------
const MOTS_IA = /\b(ai[- ]?generated|generated (by|with) (ai|artificial intelligence)|g[ée]n[ée]r[ée]e? par (l')?ia|midjourney|stable[- ]?diffusion|dall[- ·]?e|text[- ]to[- ]image|ai[- ]art|image g[ée]n[ée]r[ée]e|firefly|flux\.1|sdxl)\b/i
export function estGenereIA(...textes) {
  return textes.flat(Infinity).some((t) => t && MOTS_IA.test(String(t)))
}

export const texteSansHtml = (html) =>
  String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

// ---------- Requêtes (aucun appel réseau ici) ----------
// Openverse anonyme : 20 résultats par page au plus, et ses filtres (catégorie, format) le font souvent
// tomber en 504 ; on ne filtre côté serveur que la licence, le reste est trié ici.
export function requeteOpenverse(q, { page = 1 } = {}) {
  const p = new URLSearchParams({ q, license: 'cc0,pdm,by,by-sa', page_size: '20', page: String(page), mature: 'false' })
  return `https://api.openverse.org/v1/images/?${p}`
}

export function requeteCommons(q, { nombre = 6, type = 'photo' } = {}) {
  const recherche = type === 'photo' ? `${q} filetype:bitmap` : q
  const p = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'search', gsrsearch: recherche, gsrnamespace: '6', gsrlimit: String(Math.min(50, Math.max(20, nombre * 5))),
    prop: 'imageinfo|categories', cllimit: 'max', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '2000',
    iiextmetadatafilter: 'LicenseShortName|License|LicenseUrl|Artist|ImageDescription|ObjectName|Categories|AttributionRequired',
  })
  return `https://commons.wikimedia.org/w/api.php?${p}`
}

export function requetePexels(q, { nombre = 6, portrait, paysage } = {}) {
  const p = new URLSearchParams({ query: q, per_page: String(Math.min(40, Math.max(15, nombre * 3))) })
  if (portrait) p.set('orientation', 'portrait')
  else if (paysage) p.set('orientation', 'landscape')
  return `https://api.pexels.com/v1/search?${p}`
}

// ---------- Lecture des réponses : une liste de candidats communs ----------
// Candidat : { source, id, titre, auteur, auteurUrl, licence, licenceUrl, lien, url, largeur, hauteur, attribution }
export function lireOpenverse(json, { type = 'photo' } = {}) {
  const sortie = []
  for (const r of json?.results ?? []) {
    const lic = licenceUtilisable(r.license)
    if (!lic || !r.url) continue
    if (type === 'photo' && (r.category && r.category !== 'photograph' || /\.(svg|gif)(\?|$)/i.test(r.url) || /^(svg|gif)$/i.test(r.filetype || ''))) continue
    const tags = (r.tags ?? []).map((t) => t?.name)
    if (r.mature || estGenereIA(r.title, tags)) continue
    sortie.push({
      source: 'openverse', fournisseur: r.source || r.provider || null, id: String(r.id), titre: r.title || null,
      auteur: r.creator || null, auteurUrl: r.creator_url || null,
      licence: `${lic.nom}${r.license_version && lic.code.startsWith('by') ? ` ${r.license_version}` : ''}`, code: lic.code,
      licenceUrl: r.license_url || null, lien: r.foreign_landing_url || null, url: r.url,
      largeur: r.width ?? null, hauteur: r.height ?? null, attribution: lic.attribution,
    })
  }
  return sortie
}

export function lireCommons(json, { type = 'photo' } = {}) {
  const pages = json?.query?.pages ?? []
  const liste = Array.isArray(pages) ? pages : Object.values(pages)
  const sortie = []
  for (const p of liste.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const info = p.imageinfo?.[0]
    if (!info) continue
    if (type === 'photo' && !/^image\/(jpeg|png|webp)$/.test(info.mime || '')) continue
    const m = info.extmetadata ?? {}
    const v = (k) => m[k]?.value ?? ''
    const lic = licenceUtilisable(v('License') || v('LicenseShortName'))
    if (!lic) continue
    const categories = [(p.categories ?? []).map((c) => c.title), v('Categories')]
    if (estGenereIA(categories, texteSansHtml(v('ImageDescription')), p.title)) continue
    const original = info.url
    const reduite = info.thumburl && info.width > 2000 ? info.thumburl : original
    const echelle = reduite === original ? 1 : (info.thumbwidth || 2000) / info.width
    sortie.push({
      source: 'commons', id: String(p.pageid ?? p.title), titre: texteSansHtml(v('ObjectName')) || String(p.title || '').replace(/^File:/, ''),
      auteur: texteSansHtml(v('Artist')) || null, auteurUrl: null,
      licence: texteSansHtml(v('LicenseShortName')) || lic.nom, code: lic.code,
      licenceUrl: v('LicenseUrl') || null, lien: info.descriptionurl || null, url: reduite,
      largeur: Math.round(info.width * echelle), hauteur: Math.round(info.height * echelle),
      attribution: lic.attribution || v('AttributionRequired') === 'true',
    })
  }
  return sortie
}

export function lirePexels(json) {
  return (json?.photos ?? []).filter((p) => !estGenereIA(p.alt)).map((p) => ({
    source: 'pexels', id: String(p.id), titre: p.alt || null, auteur: p.photographer || null, auteurUrl: p.photographer_url || null,
    licence: 'Licence Pexels', code: 'pexels', licenceUrl: 'https://www.pexels.com/license/', lien: p.url,
    // large2x = 940 px de large à densité 2 ; l'original est découpé à 2000 px par le CDN.
    url: p.src?.original ? `${p.src.original}?auto=compress&cs=tinysrgb&w=2000` : p.src?.large2x,
    largeur: p.width > 2000 ? 2000 : p.width, hauteur: p.width > 2000 ? Math.round((p.height * 2000) / p.width) : p.height, attribution: false,
  }))
}

// Garde la bonne définition (min = plus grand côté) et l'orientation demandée
// (dimensions inconnues : on laisse passer, c'est revérifié sur le fichier reçu).
// --portrait : les images hautes d'abord ; une image large n'est gardée que si on peut y recadrer un 9:16
// d'au moins RECADRAGE_MIN pixels de haut (elle est alors marquée « recadrer »).
export const RECADRAGE_MIN = 1300
export function orientationOk(largeur, hauteur, { portrait, paysage } = {}) {
  if (portrait && hauteur <= largeur) return hauteur >= RECADRAGE_MIN ? 'recadrer' : false
  if (paysage && largeur <= hauteur) return largeur >= RECADRAGE_MIN ? 'recadrer' : false
  return true
}
export function filtrer(candidats, { portrait, paysage, min = 1000 } = {}) {
  const gardes = []
  for (const c of candidats) {
    if (!c.largeur || !c.hauteur) { gardes.push(c); continue }
    if (Math.max(c.largeur, c.hauteur) < min) continue
    const ok = orientationOk(c.largeur, c.hauteur, { portrait, paysage })
    if (!ok) continue
    gardes.push(ok === 'recadrer' ? { ...c, recadrer: true } : c)
  }
  return gardes.sort((a, b) => Number(Boolean(a.recadrer)) - Number(Boolean(b.recadrer)))
}

// Alterne les sources pour varier les images (Pexels d'abord : meilleures photos, sans attribution).
export function entrelacer(...listes) {
  const sortie = []
  for (let i = 0; listes.some((l) => i < l.length); i++) for (const l of listes) if (i < l.length) sortie.push(l[i])
  return sortie
}

export function texteAttribution(c) {
  if (!c.attribution) return null
  return `« ${c.titre || 'Image'} » par ${c.auteur || 'auteur inconnu'}, ${c.licence}${c.lien ? `, ${c.lien}` : ''}`
}

// ---------- Réseau ----------
async function lireJson(url, entetes = {}, delai = 25000) {
  const r = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'application/json', ...entetes }, signal: AbortSignal.timeout(delai) })
  if (!r.ok) throw new Error(`HTTP ${r.status} sur ${new URL(url).host}`)
  return r.json()
}

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }

// Dimensions lues dans l'en-tête du fichier (JPEG, PNG, WebP) pour vérifier ce qu'on a vraiment reçu.
export function dimensionsImage(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return { largeur: buf.readUInt32BE(16), hauteur: buf.readUInt32BE(20) }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const fmt = buf.toString('ascii', 12, 16)
    if (fmt === 'VP8X') return { largeur: 1 + buf.readUIntLE(24, 3), hauteur: 1 + buf.readUIntLE(27, 3) }
    if (fmt === 'VP8 ') return { largeur: buf.readUInt16LE(26) & 0x3fff, hauteur: buf.readUInt16LE(28) & 0x3fff }
    if (fmt === 'VP8L') {
      const b = buf.readUInt32LE(21)
      return { largeur: (b & 0x3fff) + 1, hauteur: ((b >> 14) & 0x3fff) + 1 }
    }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue }
      const marqueur = buf[i + 1]
      if (marqueur >= 0xc0 && marqueur <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marqueur)) return { hauteur: buf.readUInt16BE(i + 5), largeur: buf.readUInt16BE(i + 7) }
      i += 2 + buf.readUInt16BE(i + 2)
    }
  }
  return null
}

async function telecharger(c, dossier, o) {
  const r = await fetch(c.url, { headers: { 'User-Agent': AGENT }, redirect: 'follow', signal: AbortSignal.timeout(45000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const type = (r.headers.get('content-type') || '').split(';')[0].trim()
  if (!EXT[type]) throw new Error(`pas une image (${type || 'type inconnu'})`)
  const buf = Buffer.from(await r.arrayBuffer())
  const dim = dimensionsImage(buf)
  if (dim) {
    if (Math.max(dim.largeur, dim.hauteur) < o.min) throw new Error(`trop petite (${dim.largeur}x${dim.hauteur})`)
    if (!orientationOk(dim.largeur, dim.hauteur, o)) throw new Error(`mauvaise orientation (${dim.largeur}x${dim.hauteur})`)
  }
  const nom = `${c.source}-${String(c.id).replace(/[^\w-]+/g, '').slice(0, 40)}${EXT[type]}`
  await fsp.writeFile(path.join(dossier, nom), buf)
  const d = dim || { largeur: c.largeur, hauteur: c.hauteur }
  return { nom, ...d, recadrer: d.largeur && orientationOk(d.largeur, d.hauteur, o) === 'recadrer' }
}

// Plusieurs variantes séparées par « | » : « person scrolling phone | woman using smartphone ».
export const variantes = (requete) => String(requete).split('|').map((q) => q.trim()).filter(Boolean)

export function dedoublonner(candidats) {
  const vus = new Set()
  return candidats.filter((c) => {
    const k = c.lien || c.url
    if (vus.has(k)) return false
    vus.add(k)
    return true
  })
}

export async function chercher(requete, o) {
  const cle = clePexels()
  const voulues = String(o.sources || 'pexels,openverse,commons').split(',').map((s) => s.trim())
  const erreurs = new Set()
  const essayer = async (nom, f) => {
    if (!voulues.includes(nom) || (nom === 'pexels' && !cle)) return []
    try {
      return filtrer(await f(), o)
    } catch (e) {
      erreurs.add(`${nom} : ${e.name === 'TimeoutError' ? 'trop lent' : e.message}`)
      return []
    }
  }
  const qs = variantes(requete)
  // Toutes les sources et variantes en parallèle (Openverse anonyme met parfois plus de 30 s : on ne l'attend pas plus).
  const parSource = await Promise.all([
    Promise.all(qs.map((q) => essayer('pexels', async () => lirePexels(await lireJson(requetePexels(q, o), { Authorization: cle }))))),
    Promise.all(qs.map((q) => essayer('openverse', async () => lireOpenverse(await lireJson(requeteOpenverse(q), {}, 35000), o)))),
    Promise.all(qs.map((q) => essayer('commons', async () => lireCommons(await lireJson(requeteCommons(q, o)), o)))),
  ])
  const listes = parSource.map((l) => dedoublonner(entrelacer(...l)))
  const candidats = dedoublonner(entrelacer(...listes)).sort((a, b) => Number(Boolean(a.recadrer)) - Number(Boolean(b.recadrer)))
  return { candidats, erreurs: [...erreurs], pexels: Boolean(cle) }
}

async function principal() {
  const o = options(process.argv.slice(2))
  const requete = o._.join(' ').trim()
  if (!requete || (!o.sortie && !o.liste)) {
    console.error('Usage : node outils/visuels/images_libres.mjs "<requête>" --nombre 6 --sortie <dossier> [--portrait] [--type photo]')
    process.exit(2)
  }
  o.nombre = Math.max(1, Number(o.nombre) || 6)
  o.min = Number(o.min) || 1000
  o.type = ['photo', 'illustration', 'tout'].includes(o.type) ? o.type : 'photo'
  const { candidats, erreurs, pexels } = await chercher(requete, o)
  for (const e of erreurs) console.error(`  source indisponible, ${e}`)
  if (!pexels) console.error('  (Pexels non branché : ajoute PEXELS_API_KEY, gratuite, dans .env pour de meilleures photos)')
  if (o.liste) {
    console.log(JSON.stringify(candidats.slice(0, o.nombre * 3), null, 2))
    return
  }
  const dossier = path.resolve(o.sortie)
  await fsp.mkdir(dossier, { recursive: true })
  const fichierCredits = path.join(dossier, 'credits.json')
  let credits = { images: [] }
  try {
    credits = JSON.parse(await fsp.readFile(fichierCredits, 'utf8'))
    if (!Array.isArray(credits.images)) credits.images = []
  } catch { /* nouveau dossier */ }
  const deja = new Set(credits.images.map((i) => i.lien || i.fichier))
  const gardees = []
  for (const c of candidats) {
    if (gardees.length >= o.nombre) break
    if (deja.has(c.lien)) continue
    try {
      const f = await telecharger(c, dossier, o)
      const entree = {
        fichier: f.nom, source: c.source, fournisseur: c.fournisseur, titre: c.titre, auteur: c.auteur, auteurUrl: c.auteurUrl,
        licence: c.licence, licenceUrl: c.licenceUrl, lien: c.lien, largeur: f.largeur, hauteur: f.hauteur,
        ...(f.recadrer ? { recadrer: o.portrait ? 'image large : recadrer en 9:16' : 'image haute : recadrer en 16:9' } : {}),
        attribution: c.attribution, attributionTexte: texteAttribution(c), requete, telechargeLe: new Date().toISOString().slice(0, 10),
      }
      gardees.push(entree)
      deja.add(c.lien)
      console.log(`${f.nom}  ${f.largeur}x${f.hauteur}  ${c.licence}  ${c.auteur || ''}`)
    } catch (e) {
      console.error(`  écartée ${c.source} ${c.id} : ${e.message}`)
    }
  }
  credits.images.push(...gardees)
  await fsp.writeFile(fichierCredits, JSON.stringify(credits, null, 2) + '\n', 'utf8')
  console.log(`${gardees.length}/${o.nombre} image(s) dans ${dossier} ; crédits : ${fichierCredits}`)
  if (gardees.some((g) => g.attribution)) console.log('Attribution demandée pour certaines images : à reprendre dans la légende de publication (attributionTexte).')
  if (!gardees.length) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await principal()
