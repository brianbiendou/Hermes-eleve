// Modèle de contenu : tout vit en fichiers dans contenu/, pour que Claude Code et
// l'orchestrateur lisent et écrivent la même chose. Voir CLAUDE.md à la racine.
import fs from 'node:fs/promises'
import path from 'node:path'
import { CONTENU } from './config.mjs'
import {
  aujourdhui,
  cheminSur,
  ecrireFichier,
  ecrireJSON,
  existe,
  infosFichier,
  lireJSON,
  lireTexte,
  listerDossier,
  slugifier,
  slugValide,
} from './fichiers.mjs'

export const STATUTS = ['idee', 'script', 'tournage', 'montage', 'revue', 'publication', 'publie']
export const STYLES_MONTAGE = ['reference', 'defaut']
const EXT_VIDEO = /\.(mp4|webm|mov|mkv)$/i

export const chemins = {
  poles: () => path.join(CONTENU, 'poles.json'),
  idees: () => path.join(CONTENU, 'idees'),
  veille: () => path.join(CONTENU, 'veille'),
  projets: () => path.join(CONTENU, 'projets'),
  projet: (slug) => {
    if (!slugValide(slug)) throw Object.assign(new Error('Projet introuvable'), { status: 404 })
    return path.join(CONTENU, 'projets', slug)
  },
}

function rel(p) {
  return path.relative(CONTENU, p).split(path.sep).join('/')
}

// ---------- Pôles ----------
export async function lirePoles() {
  return (await lireJSON(chemins.poles(), { poles: [] })).poles ?? []
}

// ---------- Idées ----------
export async function listerIdees() {
  const out = []
  for (const e of await listerDossier(chemins.idees())) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue
    const idee = await lireJSON(path.join(chemins.idees(), e.name), {})
    // Claude écrit parfois un texte là où une liste est attendue : on normalise plutôt que de casser l'affichage.
    for (const k of ['structure', 'conseils', 'sources']) {
      if (idee[k] == null) continue
      if (typeof idee[k] === 'string') idee[k] = idee[k].split(/\n+|(?<=\.)\s+(?=[A-ZÀ-Ý])/).map((x) => x.replace(/^[-*\d.)\s]+/, '').trim()).filter(Boolean)
      else if (!Array.isArray(idee[k])) idee[k] = []
    }
    if (idee.sources) idee.sources = idee.sources.map((s) => (typeof s === 'string' ? { url: s } : s)).filter((s) => s && s.url)
    out.push({ statut: 'nouvelle', ...idee, slug: e.name.replace(/\.json$/, '') })
  }
  return out.sort((a, b) => String(b.creeLe ?? '').localeCompare(String(a.creeLe ?? '')))
}

// Statuts posés à la main (atelier, page Idées d'un profil) ; « projet » ne vient que de creerProjet.
export const STATUTS_IDEE_MANUELS = ['nouvelle', 'retenue', 'ecartee']

export async function majIdee(slug, patch) {
  if (!slugValide(slug)) throw Object.assign(new Error('Idée introuvable'), { status: 404 })
  const p = path.join(chemins.idees(), `${slug}.json`)
  const idee = await lireJSON(p, null)
  if (!idee) throw Object.assign(new Error('Idée introuvable'), { status: 404 })
  // Un JSON cassé n'est jamais réécrit : on perdrait ce que Claude a écrit.
  if (idee._erreur) throw Object.assign(new Error(`${slug}.json est illisible, corrige-le d’abord`), { status: 409 })
  const corps = patch && typeof patch === 'object' ? patch : {}
  if ('statut' in corps && !STATUTS_IDEE_MANUELS.includes(corps.statut)) {
    throw Object.assign(new Error('Statut refusé : seulement « nouvelle », « retenue » ou « ecartee »'), { status: 400 })
  }
  if ('pole' in corps && !(await lirePoles()).some((x) => x?.id === corps.pole)) throw Object.assign(new Error('Pôle inconnu'), { status: 400 })
  const permis = ['statut', 'pole', 'note']
  if (!permis.some((k) => k in corps)) throw Object.assign(new Error('Rien à changer'), { status: 400 })
  for (const k of permis) if (k in corps) idee[k] = corps[k]
  await ecrireJSON(p, idee)
  return { ...idee, slug }
}

// ---------- Veille ----------
export async function listerVeille() {
  const out = []
  for (const e of await listerDossier(chemins.veille())) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue
    const p = path.join(chemins.veille(), e.name)
    const texte = (await lireTexte(p, '')) ?? ''
    const titre = texte.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? e.name
    out.push({ fichier: rel(p), titre, date: e.name.slice(0, 10), ...(await infosFichier(p)) })
  }
  return out.sort((a, b) => b.fichier.localeCompare(a.fichier))
}

// ---------- Rendus 3D (démos des gabarits Blender) ----------
export async function listerRendus3d() {
  const d = path.join(CONTENU, 'demos', 'blender')
  const out = []
  for (const e of await listerDossier(d)) {
    const m = e.isFile() && e.name.match(/^(.+).(mp4|webm)$/i)
    if (!m) continue
    const base = m[1]
    const params = await lireJSON(path.join(d, `${base}.json`), null)
    const planche = (await existe(path.join(d, `${base}_planche.png`))) ? rel(path.join(d, `${base}_planche.png`)) : null
    out.push({ nom: base, fichier: rel(path.join(d, e.name)), gabarit: params?.gabarit ?? base.split(/_(?=[a-z]+$)/)[0], params, planche, ...(await infosFichier(path.join(d, e.name))) })
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)))
}

// ---------- Projets ----------
// Le texte à dire est la section « ## Texte à dire » de script.md, une phrase par ligne.
export function lignesDuScript(script) {
  if (!script) return []
  const lignes = script.split(/\r?\n/)
  const debut = lignes.findIndex((l) => /^##\s+texte\s+(à|a)\s+dire/i.test(l.trim()))
  const zone = debut >= 0 ? lignes.slice(debut + 1) : lignes
  const out = []
  let commentaire = false // commentaire <!-- --> sur plusieurs lignes
  for (const brute of zone) {
    const l = brute.trim()
    if (commentaire) {
      if (l.includes('-->')) commentaire = false
      continue
    }
    if (debut >= 0 && /^##\s/.test(l)) break
    if (/^<!--/.test(l) && !l.includes('-->')) commentaire = true
    if (!l || /^#/.test(l) || /^>/.test(l) || /^<!--/.test(l)) continue
    out.push(l.replace(/^(\d+[.)]|[-*])\s+/, ''))
  }
  return out
}

// Une phrase saisie dans le Recorder devient une ligne propre : sans puce ni numéro, sans marque
// Markdown qui la ferait ignorer (#, >), sans tiret cadratin ni demi-cadratin.
function nettoyerLigne(brute) {
  return String(brute ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(\d+[.)]|[-*])\s+/, '')
    .replace(/^[#>]+\s*/, '')
    .replace(/^<!--.*$/, '')
    .replace(/\s*[—–]\s*/g, ', ')
    .trim()
}

// Récrit uniquement la section « ## Texte à dire ». Les lignes qui ne sont pas du texte à dire
// (commentaires <!-- -->, citations, sous-titres, lignes vides) restent en place : chacune suit
// la phrase devant laquelle elle était, retrouvée par un appariement (plus longue sous-suite commune).
export function remplacerTexteADire(script, nouvelles) {
  const lignes = (Array.isArray(nouvelles) ? nouvelles : []).map(nettoyerLigne).filter(Boolean)
  const texte = script ?? ''
  const fin = texte.includes('\r\n') ? '\r\n' : '\n'
  const tout = texte ? texte.split(/\r?\n/) : []
  const debut = tout.findIndex((l) => /^##\s+texte\s+(à|a)\s+dire/i.test(l.trim()))
  if (debut < 0) {
    // Pas de section : on la crée après le titre (ou en tête), le reste du fichier ne bouge pas.
    const titre = tout.findIndex((l) => /^#\s/.test(l.trim()))
    const section = ['## Texte à dire', ...lignes, '']
    if (titre < 0) return [...section, ...tout].join(fin)
    return [...tout.slice(0, titre + 1), '', ...section, ...tout.slice(titre + 1)].join(fin)
  }
  let finSection = tout.findIndex((l, i) => i > debut && /^##\s/.test(l.trim()))
  if (finSection < 0) finSection = tout.length

  // Section découpée en phrases et en « ancres » : ancres[k] = lignes gardées avant la phrase k.
  const anciennes = []
  const ancres = [[]]
  for (const brute of tout.slice(debut + 1, finSection)) {
    const l = brute.trim()
    if (!l || /^#/.test(l) || /^>/.test(l) || /^<!--/.test(l) || ancres.at(-1).ouvert) {
      const a = ancres.at(-1)
      a.push(brute)
      // Commentaire sur plusieurs lignes : tout jusqu'à --> reste d'un bloc.
      if (/<!--/.test(l) && !/-->/.test(l)) a.ouvert = true
      else if (a.ouvert && /-->/.test(l)) a.ouvert = false
      continue
    }
    anciennes.push(l.replace(/^(\d+[.)]|[-*])\s+/, ''))
    ancres.push([])
  }

  // Plus longue sous-suite commune : chaque ancienne phrase gardée telle quelle retrouve sa place.
  const n = anciennes.length
  const m = lignes.length
  const t = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) t[i][j] = anciennes[i] === lignes[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const correspond = new Array(n).fill(-1)
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (anciennes[i] === lignes[j]) correspond[i++] = j++
    else if (t[i + 1][j] >= t[i][j + 1]) i++
    else j++
  }
  // Phrase déplacée (même texte ailleurs) : son ancre la suit.
  const prises = new Set(correspond)
  const deplace = correspond.map((j, i) => {
    if (j >= 0) return -1
    const k = lignes.findIndex((l, x) => l === anciennes[i] && !prises.has(x))
    if (k >= 0) prises.add(k)
    return k
  })
  // Une phrase modifiée ou supprimée laisse son ancre juste après la dernière phrase retrouvée avant elle.
  const avant = Array.from({ length: m + 1 }, () => [])
  let suite = 0
  for (let k = 0; k <= n; k++) {
    const place = k === n ? m : correspond[k] >= 0 ? correspond[k] : deplace[k] >= 0 ? deplace[k] : suite
    avant[Math.min(place, m)].push(...ancres[k])
    if (k < n && correspond[k] >= 0) suite = correspond[k] + 1
  }

  const section = []
  for (let j = 0; j <= m; j++) {
    for (const l of avant[j]) if (l.trim() || !section.length || section.at(-1).trim()) section.push(l) // pas deux lignes vides de suite
    if (j < m) section.push(lignes[j])
  }
  // La section garde sa ligne vide de fin si une autre section suit.
  while (section.length && !section.at(-1).trim()) section.pop()
  if (finSection < tout.length || (tout.at(-1) === '' && finSection === tout.length)) section.push('')
  return [...tout.slice(0, debut + 1), ...section, ...tout.slice(finSection)].join(fin)
}

// Vidéos d'atelier : la section « ## Conducteur » liste les étapes (1. Titre) et leurs points (- point).
// Le Recorder l'affiche en mode atelier, à la place d'un texte à lire mot à mot.
export function etapesDuScript(script) {
  if (!script) return []
  const lignes = script.split(/\r?\n/)
  const debut = lignes.findIndex((l) => /^##\s+conducteur/i.test(l.trim()))
  if (debut < 0) return []
  const etapes = []
  for (const brute of lignes.slice(debut + 1)) {
    const l = brute.trim()
    if (/^##\s/.test(l)) break
    const etape = l.match(/^\d+[.)]\s+(.+)$/)
    const point = l.match(/^[-*]\s+(.+)$/)
    if (etape) etapes.push({ titre: etape[1], points: [] })
    else if (point && etapes.length) etapes.at(-1).points.push(point[1])
  }
  return etapes
}

async function versionsDe(dossier) {
  const out = []
  const d = path.join(dossier, 'versions')
  for (const e of await listerDossier(d)) {
    const m = e.isFile() && e.name.match(/^(v(\d+))\.(mp4|webm|mov)$/i)
    if (!m) continue
    const p = path.join(d, e.name)
    const mots = path.join(d, `${m[1]}.mots.json`)
    out.push({
      nom: m[1].toLowerCase(),
      numero: Number(m[2]),
      fichier: rel(p),
      mots: (await existe(mots)) ? rel(mots) : null,
      ...(await infosFichier(p)),
    })
  }
  return out.sort((a, b) => a.numero - b.numero)
}

async function rushesDe(dossier) {
  const out = []
  const d = path.join(dossier, 'rushes')
  for (const e of await listerDossier(d)) {
    if (!e.isFile() || !EXT_VIDEO.test(e.name)) continue
    const p = path.join(d, e.name)
    out.push({ nom: e.name, fichier: rel(p), ...(await infosFichier(p)) })
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom))
}

async function revuesDe(dossier) {
  const out = {}
  const d = path.join(dossier, 'revues')
  for (const e of await listerDossier(d)) {
    const m = e.isFile() && e.name.match(/^(v\d+)\.json$/i)
    if (!m) continue
    out[m[1].toLowerCase()] = await lireJSON(path.join(d, e.name), { commentaires: [] })
  }
  return out
}

async function variantesDe(dossier) {
  const d = path.join(dossier, 'montage', 'rendus')
  const out = []
  for (const e of await listerDossier(d)) {
    if (!e.isFile() || !/^v\d+-.+\.(mp4|webm|mov)$/i.test(e.name)) continue
    out.push({ nom: e.name, fichier: rel(path.join(d, e.name)), ...(await infosFichier(path.join(d, e.name))) })
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom))
}

async function plans3dDe(dossier) {
  const d = path.join(dossier, 'montage', 'blender')
  const out = []
  for (const e of await listerDossier(d)) {
    if (!e.isFile() || !/.(mp4|webm|mov)$/i.test(e.name)) continue
    out.push({ nom: e.name, fichier: rel(path.join(d, e.name)), ...(await infosFichier(path.join(d, e.name))) })
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom))
}

async function publicationDe(dossier) {
  const d = path.join(dossier, 'publication')
  const plan = await lireJSON(path.join(d, 'plan.json'), { entrees: [] })
  const dossiers = []
  for (const e of await listerDossier(d)) {
    if (!e.isDirectory()) continue
    const fichiers = (await listerDossier(path.join(d, e.name)))
      .filter((f) => f.isFile())
      .map((f) => rel(path.join(d, e.name, f.name)))
    dossiers.push({ plateforme: e.name, fichiers })
  }
  return { plan: { entrees: plan.entrees ?? [], ...plan }, dossiers, dossier: rel(d) }
}

export async function lireProjet(slug, { complet = true } = {}) {
  const dossier = chemins.projet(slug)
  const meta = await lireJSON(path.join(dossier, 'projet.json'), null)
  if (!meta) throw Object.assign(new Error('Projet introuvable'), { status: 404 })
  const script = await lireTexte(path.join(dossier, 'script.md'), null)
  const [versions, rushes, revues, publication, plans3d, variantes] = await Promise.all([
    versionsDe(dossier),
    rushesDe(dossier),
    revuesDe(dossier),
    publicationDe(dossier),
    plans3dDe(dossier),
    variantesDe(dossier),
  ])
  const derniere = versions.at(-1)
  const ouverts = derniere
    ? (revues[derniere.nom]?.commentaires ?? []).filter((c) => c.statut !== 'resolu').length
    : 0
  const entrees = publication.plan.entrees
  const resume = {
    statut: 'idee',
    format: 'vertical',
    ...meta,
    slug,
    dossier: rel(dossier),
    aScript: Boolean(script),
    nbLignes: lignesDuScript(script).length,
    nbEtapes: etapesDuScript(script).length,
    nbRushes: rushes.length,
    versions: versions.map((v) => v.nom),
    commentairesOuverts: ouverts,
    publication: { total: entrees.length, publies: entrees.filter((x) => x.statut === 'publie').length },
  }
  if (!complet) return resume
  return {
    ...resume,
    script,
    lignes: lignesDuScript(script),
    etapes: etapesDuScript(script),
    rushes,
    versionsDetail: versions,
    revues,
    publicationDetail: publication,
    plans3d,
    variantes,
  }
}

export async function listerProjets() {
  const out = []
  for (const e of await listerDossier(chemins.projets())) {
    if (!e.isDirectory() || !slugValide(e.name)) continue
    try {
      out.push(await lireProjet(e.name, { complet: false }))
    } catch (err) {
      if (err.status !== 404) throw err
    }
  }
  return out.sort((a, b) => String(b.creeLe ?? '').localeCompare(String(a.creeLe ?? '')))
}

// Sans pôle, le projet va à la marque par défaut (la première de contenu/poles.json).
export async function creerProjet({ titre, pole = null, type = null, serie = null, format = 'vertical', hook = '', idee = null, script = null }) {
  if (!titre?.trim()) throw Object.assign(new Error('Le titre est obligatoire'), { status: 400 })
  const poles = (await lirePoles()).filter((p) => typeof p?.id === 'string')
  if (pole == null) pole = poles[0]?.id ?? null
  if (!pole) throw Object.assign(new Error('Aucune marque dans contenu/poles.json'), { status: 400 })
  if (!poles.some((p) => p.id === pole)) throw Object.assign(new Error('Marque inconnue'), { status: 400 })
  let base = slugifier(titre)
  let slug = base
  for (let i = 2; await existe(path.join(chemins.projets(), slug)); i++) slug = `${base}-${i}`
  const dossier = chemins.projet(slug)
  await fs.mkdir(path.join(dossier, 'rushes'), { recursive: true })
  await fs.mkdir(path.join(dossier, 'versions'), { recursive: true })
  await fs.mkdir(path.join(dossier, 'revues'), { recursive: true })
  await fs.mkdir(path.join(dossier, 'publication'), { recursive: true })
  const meta = {
    titre: titre.trim(),
    pole,
    type: type ?? 'reseaux',
    serie,
    format,
    statut: script ? 'tournage' : 'script',
    hook,
    idee,
    creeLe: aujourdhui(),
  }
  await ecrireJSON(path.join(dossier, 'projet.json'), meta)
  if (script) await ecrireFichier(path.join(dossier, 'script.md'), script)
  if (idee && slugValide(idee)) {
    const p = path.join(chemins.idees(), `${idee}.json`)
    const i = await lireJSON(p, null)
    if (i) await ecrireJSON(p, { ...i, statut: 'projet', projet: slug })
  }
  return slug
}

export async function majProjet(slug, patch) {
  const p = path.join(chemins.projet(slug), 'projet.json')
  const meta = await lireJSON(p, null)
  if (!meta) throw Object.assign(new Error('Projet introuvable'), { status: 404 })
  for (const k of ['titre', 'pole', 'type', 'camera', 'serie', 'format', 'statut', 'hook', 'notes', 'styleMontage']) {
    if (k in patch) meta[k] = patch[k]
  }
  if (patch.statut && !STATUTS.includes(patch.statut)) {
    throw Object.assign(new Error('Statut inconnu'), { status: 400 })
  }
  // Script rejeté (poubelle du Recorder) : il disparaît des listes, le dossier reste et on peut le reprendre.
  if ('rejete' in patch) {
    if (typeof patch.rejete !== 'boolean') throw Object.assign(new Error('Il faut « rejete » à vrai ou faux'), { status: 400 })
    if (patch.rejete) {
      meta.rejete = true
      meta.rejeteLe = new Date().toISOString()
    } else {
      delete meta.rejete
      delete meta.rejeteLe
    }
  }
  // Le style que /montage suit : celui de la vidéo d'origine (reference.md du remake) ou le style par défaut du pôle.
  if ('styleMontage' in patch && !STYLES_MONTAGE.includes(patch.styleMontage)) {
    throw Object.assign(new Error('Style de montage inconnu'), { status: 400 })
  }
  await ecrireJSON(p, meta)
  return meta
}

export async function ecrireScript(slug, texte) {
  await ecrireFichier(path.join(chemins.projet(slug), 'script.md'), String(texte ?? ''))
}

// Texte à dire corrigé depuis le Recorder. `avant` = les lignes qu'on avait sous les yeux :
// si script.md a changé entre-temps (Claude qui réécrit), on refuse plutôt que d'écraser.
export async function ecrireTexteADire(slug, lignes, avant) {
  if (!Array.isArray(lignes) || lignes.length > 2000 || lignes.some((l) => typeof l !== 'string' || l.length > 5000)) {
    throw Object.assign(new Error('Texte invalide'), { status: 400 })
  }
  await lireProjet(slug, { complet: false })
  const p = path.join(chemins.projet(slug), 'script.md')
  const script = await lireTexte(p, null)
  if (Array.isArray(avant) && lignesDuScript(script).join('\n') !== avant.join('\n')) {
    throw Object.assign(new Error('Le script a changé pendant ta modification : recharge le texte puis recommence.'), { status: 409 })
  }
  await ecrireFichier(p, remplacerTexteADire(script, lignes))
  return { lignes: lignesDuScript(await lireTexte(p, null)) }
}

// ---------- Revues ----------
function cheminRevue(slug, version) {
  if (!/^v\d+$/.test(version)) throw Object.assign(new Error('Version invalide'), { status: 400 })
  return path.join(chemins.projet(slug), 'revues', `${version}.json`)
}

// `extra` : champs que seul le serveur ajoute (jamais le corps de la requête), par exemple la sélection d'un
// « Demander à l'IA » du rush ({ origine: 'rush', rush: { elements, mots } }).
export async function ajouterCommentaire(slug, version, { t = 0, fin = null, mots = null, texte = '', dessin = null, filtre = null }, extra = {}) {
  if (!String(texte).trim() && !dessin && !filtre) {
    throw Object.assign(new Error('Le retour est vide'), { status: 400 })
  }
  const p = cheminRevue(slug, version)
  const revue = await lireJSON(p, { version, commentaires: [] })
  const id = `c${Date.now().toString(36)}`
  let fichierDessin = null
  if (dessin) {
    const m = String(dessin).match(/^data:image\/png;base64,(.+)$/)
    if (!m) throw Object.assign(new Error('Dessin invalide'), { status: 400 })
    const png = path.join(chemins.projet(slug), 'revues', `${version}-${id}.png`)
    await ecrireFichier(png, Buffer.from(m[1], 'base64'))
    fichierDessin = rel(png)
  }
  const commentaire = {
    id,
    t: Math.max(0, Number(t) || 0),
    ...(fin != null ? { fin: Number(fin) } : {}),
    ...(mots ? { mots: String(mots) } : {}),
    texte: String(texte).trim(),
    ...(fichierDessin ? { dessin: fichierDessin } : {}),
    ...(filtre ? { filtre: String(filtre) } : {}),
    ...extra,
    statut: 'ouvert',
    creeLe: new Date().toISOString(),
  }
  revue.version = version
  revue.commentaires = [...(revue.commentaires ?? []), commentaire]
  await ecrireJSON(p, revue)
  return commentaire
}

export async function majCommentaire(slug, version, id, patch) {
  const p = cheminRevue(slug, version)
  const revue = await lireJSON(p, null)
  const c = revue?.commentaires?.find((x) => x.id === id)
  if (!c) throw Object.assign(new Error('Retour introuvable'), { status: 404 })
  if (patch.statut) c.statut = patch.statut === 'resolu' ? 'resolu' : 'ouvert'
  if (typeof patch.texte === 'string') c.texte = patch.texte
  await ecrireJSON(p, revue)
  return c
}

export async function supprimerCommentaire(slug, version, id) {
  const p = cheminRevue(slug, version)
  const revue = await lireJSON(p, null)
  if (!revue) return
  const c = revue.commentaires.find((x) => x.id === id)
  revue.commentaires = revue.commentaires.filter((x) => x.id !== id)
  await ecrireJSON(p, revue)
  if (c?.dessin) await fs.rm(cheminSur(CONTENU, c.dessin), { force: true })
}

// ---------- Publication et planning ----------
// a-publier = en attente, en-cours = le publieur poste, publie, erreur (3 tentatives ratées).
export const STATUTS_PUBLICATION = ['a-publier', 'en-cours', 'publie', 'erreur']

// Plusieurs entrées d'un même plan.json modifiées en même temps (une carte = 3 réseaux) :
// on les écrit l'une après l'autre, sinon la dernière écriture efface les autres.
const filesPlans = new Map()
function enSerie(cle, f) {
  const suite = (filesPlans.get(cle) ?? Promise.resolve()).then(f, f)
  const fin = suite.catch(() => {})
  filesPlans.set(cle, fin)
  fin.then(() => filesPlans.get(cle) === fin && filesPlans.delete(cle))
  return suite
}

export function majEntreePublication(slug, id, patch) {
  if ('statut' in patch && !STATUTS_PUBLICATION.includes(patch.statut)) {
    return Promise.reject(Object.assign(new Error('Statut de publication inconnu'), { status: 400 }))
  }
  return enSerie(slug, () => majEntreeSansVerrou(slug, id, patch))
}

async function majEntreeSansVerrou(slug, id, patch) {
  const p = path.join(chemins.projet(slug), 'publication', 'plan.json')
  const plan = await lireJSON(p, null)
  const e = plan?.entrees?.find((x) => x.id === id)
  if (!e) throw Object.assign(new Error('Publication introuvable'), { status: 404 })
  for (const k of ['statut', 'lien', 'date', 'heure']) {
    if (!(k in patch)) continue
    if (patch[k] == null || patch[k] === '') delete e[k]
    else e[k] = patch[k]
  }
  if ('auto' in patch) {
    if (patch.auto === true) e.auto = true
    else delete e.auto
  }
  // Sans date, l'entrée retourne à la banque : plus d'heure, plus de publication automatique.
  if (!e.date) {
    delete e.heure
    delete e.auto
  }
  if (patch.statut === 'publie' && !e.publieLe) e.publieLe = new Date().toISOString()
  if (patch.statut === 'a-publier') {
    for (const k of ['publieLe', 'erreur', 'tentatives', 'enCoursDepuis']) delete e[k]
  }
  await ecrireJSON(p, plan)
  // Quand tout est publié, le projet passe en « publié ».
  if (plan.entrees.every((x) => x.statut === 'publie')) await majProjet(slug, { statut: 'publie' })
  return e
}

export async function calendrier(projets) {
  const out = []
  for (const pr of projets) {
    const plan = await lireJSON(path.join(chemins.projet(pr.slug), 'publication', 'plan.json'), null)
    for (const e of plan?.entrees ?? []) {
      out.push({ ...e, projet: pr.slug, titreProjet: pr.titre, pole: e.compte ?? pr.pole })
    }
  }
  return out.sort((a, b) => `${a.date ?? '9'}${a.heure ?? ''}`.localeCompare(`${b.date ?? '9'}${b.heure ?? ''}`))
}
