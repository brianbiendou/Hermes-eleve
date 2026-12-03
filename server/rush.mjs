// « Voir le rush » du Studio : la timeline d'un montage par pistes (Vidéo, Motion, Texte, Bruits, Musique), les éléments
// que tu retires, le rendu sans IA et la demande à l'IA. Tout vit dans contenu/projets/<slug>/montage/ :
//   timeline.json  écrit par `python -X utf8 outils/montage/timeline.py <slug> --forcer` (code 2 = montage absent ou illisible)
//   retraits.json  { elements: [id], mots: [i], majLe } écrit ici, après validation contre la timeline
//   rendus/apercu.mp4  le rendu « apercu » de outils/montage/rerendre.py (le « final » livre versions/v(N+1).mp4)
// Disponible seulement tant que montage/ existe : l'archiveur le supprime une fois la vidéo programmée.
// Rien ne sort de contenu/projets/<slug>/ : le slug est validé, tous les chemins sont des noms fixes sous ce dossier.
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { CONTENU, RACINE } from './atelier/config.mjs'
import { ajouterCommentaire, chemins } from './atelier/contenu.mjs'
import { journaliser } from './atelier/db.mjs'
import { ecrireJSON, lireJSON } from './atelier/fichiers.mjs'
import { commandeOutil, lancerTravail, lireTravail, QUALITES_RUSH } from './travaux.mjs'
import { idDe } from './videos.mjs'

const erreur = (message, status, travail = null) => Object.assign(new Error(message), { status }, travail ? { travail } : {})
const ACTIFS = new Set(['en-cours', 'en-file'])
const NOMS_PISTES = { video: 'Vidéo', motion: 'Motion', texte: 'Texte', bruits: 'Bruits', musique: 'Musique' }
const MAX_SELECTION = 3000
const MAX_CONSIGNE = 4000
// timeline.py lit la composition et la version : quelques secondes ; au-delà, il est bloqué.
const DELAI_TIMELINE = Number(process.env.HERMES_TIMELINE_DELAI) || 120_000
const SANS_MONTAGE = 'Pas de dossier montage/ pour cette vidéo : le rush ne se revoit que tant que le montage est sur le PC (il est supprimé une fois la vidéo programmée).'

const mtime = (f) => fs.stat(f).then((s) => s.mtimeMs, () => null)
const estDossier = (f) => fs.stat(f).then((s) => s.isDirectory(), () => false)
const uneLigne = (s, max = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const derniereLigne = (sortie) => String(sortie ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? null
const secondes = (n) => (typeof n === 'number' && Number.isFinite(n) ? `${n.toFixed(2).replace('.', ',')} s` : '?')
const urlMedia = (slug, relatif, quand) => `/media/pc/${idDe('projets', `${slug}/${relatif}`)}${quand ? `?v=${Math.round(quand)}` : ''}`

// Le dossier du projet : un slug valide (sinon 404, comme chemins.projet) et un projet.json présent.
async function dossierProjet(slug) {
  const dossier = chemins.projet(slug)
  if (!(await mtime(path.join(dossier, 'projet.json')))) throw erreur('Projet introuvable', 404)
  return dossier
}

async function exigerMontage(dossier) {
  if (!(await estDossier(path.join(dossier, 'montage')))) throw erreur(SANS_MONTAGE, 409)
}

// La version livrée la plus récente (versions/vN.mp4) : celle que tu revois, et celle que la revue corrige.
async function derniereVersion(dossier) {
  let n = 0
  let nom = null
  for (const f of await fs.readdir(path.join(dossier, 'versions')).catch(() => [])) {
    const m = f.match(/^v(\d+)\.mp4$/i)
    if (m && Number(m[1]) > n) [n, nom] = [Number(m[1]), f]
  }
  return nom ? { version: `v${n}`, fichier: path.join(dossier, 'versions', nom), relatif: `versions/${nom}` } : null
}

async function travailActif(id) {
  const t = await lireTravail(id).catch(() => null)
  return t && ACTIFS.has(t.statut) ? t : null
}

// Un montage ou une revue de Claude sur ce projet : ils réécrivent la composition, rien d'autre n'y touche en même temps.
async function travailClaude(slug) {
  return (await travailActif(`montage-${slug}`)) ?? (await travailActif(`revue-${slug}`))
}

// ---------- Timeline ----------
function executerTimeline(slug) {
  const cmd = commandeOutil('HERMES_TIMELINE_CMD', ['python', '-X', 'utf8', 'outils/montage/timeline.py'])
  return new Promise((ok) => {
    let sortie = ''
    let enfant
    try {
      enfant = spawn(cmd[0], [...cmd.slice(1), slug, '--forcer'], { cwd: RACINE, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: process.env })
    } catch (e) {
      return ok({ code: -1, sortie: e.message })
    }
    const lire = (d) => (sortie = (sortie + d).slice(-8000))
    enfant.stdout.on('data', lire)
    enfant.stderr.on('data', lire)
    const minuterie = setTimeout(() => {
      sortie += '\nLa timeline met trop de temps à se construire.'
      enfant.kill()
    }, DELAI_TIMELINE)
    enfant.on('error', (e) => {
      clearTimeout(minuterie)
      ok({ code: -1, sortie: e.code === 'ENOENT' ? `${cmd[0]} introuvable` : e.message })
    })
    enfant.on('close', (code) => {
      clearTimeout(minuterie)
      ok({ code: code ?? -1, sortie })
    })
  })
}

// Deux lectures du même rush au même instant ne lancent qu'un timeline.py.
const constructions = new Map()

// La composition la plus récente que timeline.py peut lire (CONTRAT-RUSH.md, section 5) : montage/hyperframes/ et
// montage/vN/hyperframes/, plus retouches.json (les « Rendu » finals déjà appliqués).
async function dateComposition(montage) {
  const dossiers = (await fs.readdir(montage, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && /^v\d+$/i.test(e.name)).map((e) => e.name)
  const fichiers = [path.join(montage, 'hyperframes', 'index.html'), path.join(montage, 'retouches.json'), ...dossiers.map((d) => path.join(montage, d, 'hyperframes', 'index.html'))]
  return Math.max(0, ...(await Promise.all(fichiers.map(mtime))).filter(Boolean))
}

// timeline.json, reconstruit s'il manque ou s'il est plus vieux que la composition ou que la dernière version.
// Pendant un rendu ou une revue de ce projet, on garde celui qui existe.
async function timelineAJour(slug, dossier) {
  const montage = path.join(dossier, 'montage')
  const fichier = path.join(montage, 'timeline.json')
  const version = await derniereVersion(dossier)
  const [quand, compo, video] = await Promise.all([mtime(fichier), dateComposition(montage), version ? mtime(version.fichier) : null])
  const perimee = quand == null || quand < Math.max(compo ?? 0, video ?? 0)
  let avertissement = null
  const occupe = quand != null && perimee && ((await travailActif(`rendu-rush-${slug}`)) ?? (await travailClaude(slug)))
  if (perimee && !occupe) {
    if (!constructions.has(slug)) constructions.set(slug, executerTimeline(slug).finally(() => constructions.delete(slug)))
    const r = await constructions.get(slug)
    const ligne = derniereLigne(r.sortie)
    if (r.code === 2) return { disponible: false, raison: ligne && ligne.length < 300 ? ligne : 'Le montage de cette vidéo est absent ou illisible : pas de rush à revoir.' }
    if (r.code !== 0) {
      const pourquoi = `La timeline n’a pas pu être reconstruite (${uneLigne(ligne ?? `code ${r.code}`, 300)})`
      if (quand == null) return { disponible: false, raison: pourquoi }
      avertissement = `${pourquoi} : voici la précédente.`
    }
  } else if (occupe) avertissement = 'Le montage change en ce moment : la timeline sera remise à jour à la fin du travail.'
  const timeline = await lireJSON(fichier, null)
  if (!timeline || timeline._erreur || typeof timeline.pistes !== 'object' || timeline.pistes === null) return { disponible: false, raison: 'montage/timeline.json est illisible.' }
  return { disponible: true, timeline, version, avertissement }
}

// Les éléments par id (avec leur piste) et les mots par index, pour valider une sélection.
function indexer(timeline) {
  const elements = new Map()
  for (const [piste, liste] of Object.entries(timeline.pistes ?? {})) {
    for (const e of Array.isArray(liste) ? liste : []) if (e && typeof e.id === 'string') elements.set(e.id, { ...e, piste })
  }
  const mots = new Map()
  for (const m of Array.isArray(timeline.mots) ? timeline.mots : []) if (m && Number.isInteger(m.i)) mots.set(m.i, m)
  return { elements, mots }
}

// Une sélection venue de l'interface : des ids qui existent dans la timeline (retirables si on les retire), des index de mots connus.
function validerSelection(corps, index, { retirer }) {
  const elements = corps?.elements ?? []
  const mots = corps?.mots ?? []
  if (!Array.isArray(elements) || !Array.isArray(mots)) throw erreur('elements et mots doivent être des listes', 400)
  if (elements.length + mots.length > MAX_SELECTION) throw erreur('Sélection trop grande', 400)
  const ids = [...new Set(elements)]
  for (const id of ids) {
    const e = typeof id === 'string' ? index.elements.get(id) : null
    if (!e) throw erreur(`Élément inconnu dans la timeline : ${uneLigne(id, 80)}`, 400)
    if (retirer && e.retirable !== true) throw erreur(`« ${uneLigne(e.label ?? id, 80)} » ne peut pas être retiré${e.raison ? ` : ${uneLigne(e.raison)}` : ''}`, 400)
  }
  const is = [...new Set(mots.map((i) => (typeof i === 'string' && /^\d{1,7}$/.test(i) ? Number(i) : i)))]
  for (const i of is) if (!Number.isInteger(i) || !index.mots.has(i)) throw erreur(`Mot inconnu dans la timeline : ${uneLigne(i, 20)}`, 400)
  return { elements: ids, mots: is.sort((a, b) => a - b) }
}

async function lireRetraits(montage) {
  const r = await lireJSON(path.join(montage, 'retraits.json'), null)
  if (!r || r._erreur) return { elements: [], mots: [], majLe: null }
  return {
    elements: Array.isArray(r.elements) ? r.elements.filter((s) => typeof s === 'string') : [],
    mots: Array.isArray(r.mots) ? r.mots.filter(Number.isInteger) : [],
    majLe: typeof r.majLe === 'string' ? r.majLe : null,
    // Vidé par rerendre.py après un rendu final : la version où ces retraits ont été appliqués.
    ...(typeof r.appliqueDans === 'string' ? { appliqueDans: r.appliqueDans } : {}),
  }
}

// La vidéo que la timeline décrit (timeline.video, relatif au projet ou à contenu/), sinon la dernière version.
async function urlVideo(slug, dossier, timeline, version) {
  if (typeof timeline.video === 'string' && timeline.video) {
    for (const base of [dossier, CONTENU]) {
      const cible = path.resolve(base, timeline.video)
      if (!cible.startsWith(dossier + path.sep) || !/\.(mp4|webm|mov)$/i.test(cible)) continue
      const quand = await mtime(cible)
      if (quand) return urlMedia(slug, path.relative(dossier, cible).split(path.sep).join('/'), quand)
    }
  }
  return version ? urlMedia(slug, version.relatif, await mtime(version.fichier)) : null
}

// ---------- Routes ----------
// GET /api/studio/:slug/rush
export async function lireRush(slug) {
  const dossier = await dossierProjet(slug)
  const montage = path.join(dossier, 'montage')
  const travail = await travailActif(`rendu-rush-${slug}`)
  const autreTravail = await travailClaude(slug)
  if (!(await estDossier(montage))) return { disponible: false, raison: SANS_MONTAGE, travail, autreTravail }
  const t = await timelineAJour(slug, dossier)
  if (!t.disponible) return { disponible: false, raison: t.raison, travail, autreTravail }
  const index = indexer(t.timeline)
  const brut = await lireRetraits(montage)
  // Une timeline reconstruite a pu perdre des éléments : on ne rend que ce qui existe encore.
  const retraits = { ...brut, elements: brut.elements.filter((id) => index.elements.has(id)), mots: brut.mots.filter((i) => index.mots.has(i)) }
  const [apercuLe, retraitsLe] = await Promise.all([mtime(path.join(montage, 'rendus', 'apercu.mp4')), mtime(path.join(montage, 'retraits.json'))])
  const apercu = apercuLe && (retraitsLe == null || apercuLe > retraitsLe) ? urlMedia(slug, 'montage/rendus/apercu.mp4', apercuLe) : null
  return {
    disponible: true,
    slug,
    version: t.version?.version ?? null,
    videoUrl: await urlVideo(slug, dossier, t.timeline, t.version),
    timeline: t.timeline,
    retraits,
    apercu,
    apercuLe: apercu ? new Date(apercuLe).toISOString() : null,
    travail,
    autreTravail,
    ...(t.avertissement ? { avertissement: t.avertissement } : {}),
  }
}

// PUT /api/studio/:slug/rush/retraits { elements, mots }
export async function ecrireRetraits(slug, corps) {
  const dossier = await dossierProjet(slug)
  await exigerMontage(dossier)
  const rendu = await travailActif(`rendu-rush-${slug}`)
  if (rendu?.statut === 'en-cours') throw erreur('Un rendu de ce rush tourne : attends qu’il finisse pour changer tes retraits.', 409, rendu)
  const t = await timelineAJour(slug, dossier)
  if (!t.disponible) throw erreur(t.raison, 409)
  const choix = validerSelection(corps, indexer(t.timeline), { retirer: true })
  const montage = path.join(dossier, 'montage')
  const actuel = await lireRetraits(montage)
  const pareil = (a, b) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i])
  // Rien n'a changé : le fichier ne bouge pas, et l'aperçu déjà rendu reste valable.
  if (actuel.majLe && pareil(actuel.elements, choix.elements) && pareil(actuel.mots.map(String), choix.mots.map(String))) return actuel
  const retraits = { elements: choix.elements, mots: choix.mots, majLe: new Date().toISOString() }
  await ecrireJSON(path.join(montage, 'retraits.json'), retraits)
  return retraits
}

// POST /api/studio/:slug/rush/rendu { qualite: apercu|final }
export async function lancerRenduRush(slug, corps) {
  const qualite = corps?.qualite ?? 'apercu'
  if (!QUALITES_RUSH.includes(qualite)) throw erreur('Qualité inconnue : apercu ou final', 400)
  const dossier = await dossierProjet(slug)
  await exigerMontage(dossier)
  const deja = await travailActif(`rendu-rush-${slug}`)
  if (deja) throw erreur(deja.statut === 'en-file' ? 'Un rendu de ce rush attend déjà son tour.' : 'Un rendu de ce rush tourne déjà.', 409, deja)
  const claude = await travailClaude(slug)
  if (claude) throw erreur('Claude retravaille ce montage en ce moment : relance le rendu quand il a fini.', 409, claude)
  const t = await timelineAJour(slug, dossier)
  if (!t.disponible) throw erreur(t.raison, 409)
  return lancerTravail('rendu-rush', { slug, qualite }, { interne: true })
}

// La source d'un élément : un fichier (texte) ou, pour un morceau du rush, { fichier, debut, fin } (CONTRAT-RUSH.md).
function decrireSource(s) {
  if (typeof s === 'string' && s) return `, source ${uneLigne(s)}`
  if (s && typeof s === 'object' && typeof s.fichier === 'string') {
    const plage = typeof s.debut === 'number' && typeof s.fin === 'number' ? ` (de ${secondes(s.debut)} à ${secondes(s.fin)} du rush)` : ''
    return `, source ${uneLigne(s.fichier)}${plage}`
  }
  return ''
}

// Le détail que /revue reçoit en plus de sa commande : la consigne et chaque élément choisi, exactement.
function detailDemande({ version, video, consigne, commentaire, elements, mots, retouches }) {
  const lignes = [
    `Demande faite depuis « Voir le rush » du Studio, sur ${version} : ${consigne}`,
    `Elle est aussi écrite dans revues/${version}.json (retour ${commentaire}, origine « rush », champ rush = la sélection) : traite-la avec les autres retours ouverts, puis passe-la « resolu » avec ta réponse.`,
  ]
  if (elements.length || mots.length) {
    lignes.push(`La sélection vient de montage/timeline.json (temps en secondes sur ${video ?? version}). Retire ou modifie exactement ces éléments, comme le dit la consigne, et rien d'autre :`)
    for (const e of elements) {
      const genre = typeof e.genre === 'string' && e.genre ? ` (${uneLigne(e.genre, 30)})` : ''
      lignes.push(`- Piste ${NOMS_PISTES[e.piste] ?? e.piste}${genre}, « ${uneLigne(e.label ?? e.id)} » (id ${e.id}), de ${secondes(e.debut)} à ${secondes(e.fin)}${decrireSource(e.source)}${e.retirable === false ? ', non retirable par le rendu sans IA' : ''}`)
    }
    if (mots.length) {
      lignes.push(`Mots choisis (index i de timeline.mots, c'est-à-dire de versions/${version}.mots.json) :`)
      for (const m of mots) lignes.push(`- n° ${m.i} « ${uneLigne(m.mot, 80)} », de ${secondes(m.debut)} à ${secondes(m.fin)}`)
    }
  }
  if (retouches) lignes.push('montage/retouches.json existe : des « Rendu » sans IA ont déjà retiré des éléments et coupé des plages. Ta nouvelle composition doit les reprendre, puis supprimer retouches.json (outils/montage/CONTRAT-RUSH.md, section 3).')
  lignes.push(`Livre ensuite ${version.replace(/\d+$/, (n) => String(Number(n) + 1))} comme d'habitude (montage/rendus/, puis versions/, transcription et contrôle).`)
  return lignes.join('\n')
}

// POST /api/studio/:slug/rush/ia { elements, mots, consigne }
export async function demanderIa(slug, corps) {
  if (corps?.consigne != null && typeof corps.consigne !== 'string') throw erreur('Consigne invalide', 400)
  const consigne = String(corps?.consigne ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim()
  if (consigne.length > MAX_CONSIGNE) throw erreur(`Consigne trop longue (${MAX_CONSIGNE} caractères au plus)`, 400)
  const dossier = await dossierProjet(slug)
  await exigerMontage(dossier)
  for (const id of [`rendu-rush-${slug}`, `revue-${slug}`, `montage-${slug}`]) {
    const actif = await travailActif(id)
    if (actif) throw erreur(id.startsWith('rendu-rush') ? 'Un rendu de ce rush tourne : attends qu’il finisse.' : 'Claude retravaille déjà ce montage : attends qu’il ait fini.', 409, actif)
  }
  const t = await timelineAJour(slug, dossier)
  if (!t.disponible) throw erreur(t.raison, 409)
  if (!t.version) throw erreur('Aucune version livrée à corriger pour cette vidéo.', 409)
  const index = indexer(t.timeline)
  const choix = validerSelection(corps, index, { retirer: false })
  if (!consigne && !choix.elements.length && !choix.mots.length) throw erreur('Dis à l’IA ce que tu veux changer, ou choisis au moins un élément.', 400)
  const elements = choix.elements.map((id) => index.elements.get(id)).sort((a, b) => (Number(a.debut) || 0) - (Number(b.debut) || 0))
  const mots = choix.mots.map((i) => index.mots.get(i))
  const debuts = [...elements, ...mots].map((x) => Number(x.debut)).filter(Number.isFinite)
  const fins = [...elements, ...mots].map((x) => Number(x.fin)).filter(Number.isFinite)
  const texte = consigne || 'Retire du montage exactement les éléments choisis.'
  // Le retour reste écrit dans revues/vN.json : le Studio l'affiche, /revue le traite et le résout comme les autres.
  const commentaire = await ajouterCommentaire(slug, t.version.version, {
    t: debuts.length ? Math.min(...debuts) : 0,
    fin: fins.length ? Math.max(...fins) : null,
    mots: mots.map((m) => m.mot).join(' ').slice(0, 500) || null,
    texte,
  }, {
    origine: 'rush',
    rush: {
      elements: elements.map((e) => ({ id: e.id, piste: e.piste, label: e.label ?? null, debut: e.debut ?? null, fin: e.fin ?? null, ...(e.source ? { source: e.source } : {}) })),
      mots: mots.map((m) => ({ i: m.i, mot: m.mot, debut: m.debut, fin: m.fin })),
    },
  })
  journaliser('retour', `Demande à l’IA sur le rush de ${t.version.version} : ${uneLigne(texte, 120)}`, slug)
  const details = detailDemande({
    version: t.version.version,
    video: typeof t.timeline.video === 'string' ? uneLigne(t.timeline.video) : null,
    consigne: texte,
    commentaire: commentaire.id,
    elements,
    mots,
    retouches: Boolean(await mtime(path.join(dossier, 'montage', 'retouches.json'))),
  })
  return lancerTravail('revue', { slug, version: t.version.version }, { rush: { details, commentaire: commentaire.id, elements: choix.elements, mots: choix.mots } })
}
