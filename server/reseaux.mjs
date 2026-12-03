// Réseaux : mes statistiques par compte, et la veille des comptes surveillés (concurrents, outliers, actus).
// Les scanners (étape 08) écrivent donnees/veille/<plateforme>/publications.json et donnees/stats/<marque>/<plateforme>.json ;
// l'interface gère la liste des comptes surveillés et les publications masquées (fichier à part, que le scan ne touche pas).
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { ecrireJSON, lireJSON } from './donnees.mjs'
import { lireComptes } from './planning.mjs'
import { ID_SUJET, lireProfils, nichesDe, profilExiste } from './profils.mjs'
import { cleVideo } from './travaux.mjs'
import { listerIdees } from './atelier/contenu.mjs'
import { CONTENU } from './atelier/config.mjs'

export const PLATEFORMES_VEILLE = ['instagram', 'tiktok', 'youtube']
export const SEUIL_RATIO = 2
export const SEUIL_VUES = 20_000
const HANDLE = /^[a-z0-9._-]{1,40}$/

// Les sujets d'une vidéo (analyses.json, écrit par Claude) viennent de la niche de chaque profil : contenu/poles.json,
// `niche.sujets` (ids courts sans accent) et `niche.motsCles` (le classement de secours). Tant que la niche d'un profil
// est vide, ses vidéos se classent dans ces sujets génériques, et la niche se lit sur la bascule « niche » du compte suivi.
// Le classement de secours, pour les vidéos arrivées depuis le dernier passage de Claude : des mots-clés sur la légende et
// les hashtags. Le sujet qui a le plus de mots gagne ; à égalité, l'ordre tranche (les sujets de la niche d'abord).
const MOTS_GENERIQUES = [
  ['ia', ['ia', 'intelligence artificielle', 'chatgpt', 'gpt', 'openai', 'claude', 'gemini', 'mistral', 'midjourney', 'prompt', 'prompts', 'llm']],
  ['tech', ['tech', 'informatique', 'ordinateur', 'pc', 'smartphone', 'iphone', 'android', 'logiciel', 'logiciels', 'appli', 'application', 'code', 'coder', 'programmation']],
  ['business', ['business', 'entrepreneur', 'entreprise', 'clients', 'freelance', 'marketing', 'vendre', 'startup', 'entrepreneuriat', 'rentable']],
  ['argent', ['argent', 'riche', 'investir', 'bourse', 'crypto', 'salaire', 'epargne', 'economiser', 'budget', 'finance', 'finances', 'patrimoine', 'investissement']],
  ['productivite', ['productivite', 'routine', 'discipline', 'habitude', 'habitudes', 'productif', 'productive', 'organisation', 'motivation']],
  ['sport', ['sport', 'musculation', 'muscu', 'fitness', 'running', 'entrainement', 'gym', 'football', 'basket']],
  ['sante', ['sante', 'nutrition', 'regime', 'sommeil', 'medecin', 'maladie', 'bien etre', 'stress']],
  ['cuisine', ['cuisine', 'recette', 'recettes', 'cuisiner', 'repas', 'patisserie', 'food']],
  ['beaute', ['beaute', 'skincare', 'peau', 'cheveux', 'maquillage', 'makeup', 'parfum', 'soin', 'soins', 'cosmetique', 'cosmetiques']],
  ['mode', ['tenue', 'outfit', 'vetements', 'sneakers', 'fashion']],
  ['voyage', ['voyage', 'voyager', 'vacances', 'travel', 'avion', 'hotel', 'road trip']],
  ['psychologie', ['psychologie', 'psycho', 'cerveau', 'emotion', 'emotions', 'confiance en soi', 'anxiete', 'manipulation', 'toxique']],
  ['couple', ['couple', 'amour', 'rupture', 'crush', 'celibataire']],
  ['education', ['apprendre', 'etudes', 'etudiant', 'ecole', 'examen', 'astuce', 'astuces', 'tuto', 'tutoriel']],
  ['divertissement', ['humour', 'drole', 'prank', 'pranks', 'blague', 'sketch']],
]
export const SUJETS_GENERIQUES = [...MOTS_GENERIQUES.map(([id]) => id), 'autre']
// Compatibilité : la liste des sujets connus sans niche.
export const SUJETS = SUJETS_GENERIQUES

// Les profils de veille : les marques de contenu/poles.json et du Planning.
export async function lireProfilsVeille() {
  return (await lireProfils()).map(({ id, nom, couleur }) => ({ id, nom, couleur }))
}
// Ce qui date une vidéo : une sortie, une annonce, une mise à jour, une année ou une date.
const MOTS_DATES = ['vient de sortir', 'viennent de sortir', 'nouvelle mise a jour', 'mise a jour', 'nouveau', 'nouvelle', 'nouveaute', 'annonce', 'officiel', 'breaking', 'a sorti', 'est sorti', 'est sortie', 'sortie', 'vient de lancer', 'a lance', 'enfin dispo', 'cette semaine']
const MOIS = 'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre'

// Minuscules sans accents, ponctuation en espaces : « #IA » devient le mot « ia ».
const normaliser = (t) => ` ${String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ')} `
const contient = (texte, mot) => texte.includes(` ${mot} `)

// La table de mots-clés d'un profil : les sujets de sa niche (ses mots-clés, écrits comme la légende normalisée), puis
// les sujets génériques qu'elle ne contient pas. Un sujet de la niche sans mots-clés à lui prend ceux du sujet générique
// du même nom. Un sujet de la niche qui trouve un mot l'emporte sur tout sujet générique (troisième élément : prioritaire).
const MOTS_PAR_SUJET = new Map(MOTS_GENERIQUES)
export function tableMotsDe(niche) {
  const sujets = Array.isArray(niche?.sujets) ? niche.sujets : []
  const propres = sujets
    .map((s) => {
      const siens = (Array.isArray(niche?.motsCles?.[s]) ? niche.motsCles[s] : []).map((m) => normaliser(m).trim()).filter(Boolean)
      return [s, siens.length ? siens : (MOTS_PAR_SUJET.get(s) ?? []), true]
    })
    .filter(([, mots]) => mots.length)
  return [...propres, ...MOTS_GENERIQUES.filter(([id]) => !sujets.includes(id))]
}

export function classerParMotsCles(legende, table = MOTS_GENERIQUES) {
  const brut = String(legende ?? '')
  const texte = normaliser(brut)
  let sujet = null
  let meilleur = 0
  for (const [id, mots, prioritaire] of table) {
    // « AI » ne compte qu'en capitales ou en hashtag : en minuscules, « j'ai » le donnerait partout.
    const trouves = mots.filter((m) => contient(texte, m)).length + (id === 'ia' && (/\bAI\b/.test(brut) || /#ai\b/i.test(brut)) ? 1 : 0)
    const n = trouves && prioritaire ? trouves + 1000 : trouves
    if (n > meilleur) [sujet, meilleur] = [id, n]
  }
  const mot = MOTS_DATES.find((m) => contient(texte, m))
  const annee = texte.match(/ (20[1-3]\d) /)?.[1]
  const date = texte.match(new RegExp(` (\\d{1,2} (?:${MOIS})) `))?.[1] ?? brut.match(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/)?.[0]
  const raison = mot ? `Parle d’une actualité (« ${mot} »)` : annee ? `Cite l’année ${annee}` : date ? `Cite une date (${date})` : null
  if (raison) return { sujet, intemporel: false, raisonDatee: raison, classePar: 'mots-cles' }
  return sujet ? { sujet, intemporel: true, raisonDatee: null, classePar: 'mots-cles' } : { sujet: null, intemporel: null, raisonDatee: null, classePar: null }
}

// analyses.json : le classement de Claude, que le relevé ne réécrit jamais. Un sujet mal formé vaut null.
function analyseDe(entree) {
  if (!entree || typeof entree !== 'object') return null
  return {
    sujet: typeof entree.sujet === 'string' && ID_SUJET.test(entree.sujet) ? entree.sujet : null,
    intemporel: typeof entree.intemporel === 'boolean' ? entree.intemporel : null,
    raisonDatee: entree.intemporel === false && typeof entree.raison === 'string' && entree.raison.trim() ? entree.raison.trim() : null,
    classePar: 'claude',
  }
}

// Le jour à Paris d'un instant (« AAAA-MM-JJ »), comme creeLe dans projet.json.
const jourParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' })
// Quand la vidéo a été refaite : la naissance du dossier du projet (à la minute près) si elle tombe le jour de creeLe,
// sinon creeLe à midi (un dossier copié ou recloné renaît plus tard), sinon la naissance seule ; null sans rien des deux.
function dateDuRemake(creeLe, neLe) {
  const ne = Number.isFinite(neLe) && neLe > 0 ? neLe : null
  const jour = typeof creeLe === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(creeLe) && !Number.isNaN(Date.parse(`${creeLe}T12:00:00Z`)) ? creeLe : null
  if (ne !== null && (!jour || jourParis.format(ne) === jour)) return new Date(ne).toISOString()
  return jour ? `${jour}T12:00:00.000Z` : null
}

// Les projets de contenu/projets/ : leur statut (l'étape d'une vidéo scriptée), la vidéo qu'ils refont (remake.url ou
// source.url : un remake fait au terminal, que scriptes.json ne connaît pas, compte aussi) et quand elle a été refaite.
// Un projet.json illisible ne compte pas : la vidéo garde une étape nulle, comme un dossier absent.
async function lireProjets() {
  let noms = []
  try {
    noms = await readdir(path.join(CONTENU, 'projets'))
  } catch {
    return new Map()
  }
  const lus = await Promise.all(noms.filter((n) => /^[a-z0-9][a-z0-9-]{0,80}$/i.test(n)).sort().map(async (slug) => {
    const dossier = path.join(CONTENU, 'projets', slug)
    try {
      const [brut, infos] = await Promise.all([readFile(path.join(dossier, 'projet.json'), 'utf8'), stat(dossier)])
      const projet = JSON.parse(brut)
      return [slug, {
        statut: typeof projet?.statut === 'string' ? projet.statut : null,
        videos: [projet?.remake?.url, projet?.source?.url].filter((u) => typeof u === 'string' && u).map(cleVideo).filter(Boolean),
        refaitLe: dateDuRemake(projet?.creeLe, infos.birthtimeMs),
      }]
    } catch {
      return null
    }
  }))
  return new Map(lus.filter(Boolean))
}

const erreur = (message, status = 400) => Object.assign(new Error(message), { status })

function plateformeValide(p) {
  if (!PLATEFORMES_VEILLE.includes(p)) throw erreur('Réseau inconnu', 404)
  return p
}

// La vidéo qu'un projet refait (remake.url ou source.url) → ce projet ; le premier par ordre alphabétique, comme
// travaux.mjs.
function refaitesParProjet(projets) {
  const refaitesPar = new Map()
  for (const [slug, projet] of projets) {
    for (const cle of projet.videos) if (!refaitesPar.has(cle)) refaitesPar.set(cle, slug)
  }
  return refaitesPar
}

// Les fichiers médias du scan sont servis par /media/veille/… ; tout autre chemin est ignoré.
function media(plateforme, v) {
  if (typeof v !== 'string' || !v) return null
  if (/^https:\/\//.test(v)) return v
  const relatif = v.replace(/\\/g, '/').replace(/^\/+/, '')
  return relatif.split('/').some((s) => s === '..' || s === '') ? null : `/media/veille/${plateforme}/${relatif}`
}

const nombre = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
// Un compteur que le réseau ne donne pas toujours (enregistrements, durée) : null plutôt que 0.
const nombreOuNull = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const JOUR = 86400000

// Les vidéos envoyées comme inspiration : fichier à part, que le relevé ne réécrit jamais.
const lireInspirations = async (plateforme) => {
  const brut = await lireJSON(['veille', plateforme, 'inspirations.json'], { videos: [] })
  return { ...brut, videos: (Array.isArray(brut?.videos) ? brut.videos : []).filter((v) => typeof v?.id === 'string') }
}

// `profil` : le profil qui regarde (gardé pour l'appel ; toutes les vidéos refaites comptent comme scriptées).
// Une vidéo scriptée l'est par scriptes.json de /remake ou par un projet qui la refait.
export async function lireVeille(plateforme, maintenant = Date.now(), { profil: _profil = null } = {}) {
  plateformeValide(plateforme)
  // masques.json (l'interface) et scriptes.json (/remake) vivent à part : le scan réécrit publications.json sans les perdre.
  const [brutComptes, brutPubs, masques, scriptes, inspirations, profils, analyses, projets] = await Promise.all([
    lireJSON(['veille', plateforme, 'comptes.json'], { comptes: [] }),
    lireJSON(['veille', plateforme, 'publications.json'], { publications: [] }),
    lireJSON(['veille', plateforme, 'masques.json'], { ids: [] }),
    lireJSON(['veille', plateforme, 'scriptes.json'], { ids: {} }),
    lireInspirations(plateforme),
    lireProfils(),
    lireJSON(['veille', plateforme, 'analyses.json'], { videos: {} }),
    lireProjets(),
  ])
  const marques = profils.map(({ id, nom, couleur }) => ({ id, nom, couleur }))
  // Un compte suivi sans marque appartient à la première (celle par défaut).
  const defaut = profils[0]?.id ?? null
  const tables = new Map(profils.map((p) => [p.id, tableMotsDe(p.niche)]))
  const refaitesPar = refaitesParProjet(projets)
  const classees = analyses?.videos && typeof analyses.videos === 'object' ? analyses.videos : {}
  const inspires = new Set(inspirations.videos.map((v) => v.id))
  const remakes = scriptes?.ids && typeof scriptes.ids === 'object' ? scriptes.ids : {}
  const caches = new Set(Array.isArray(masques?.ids) ? masques.ids : [])
  const validees = await lireValidees(plateforme)
  const comptes = (Array.isArray(brutComptes?.comptes) ? brutComptes.comptes : [])
    .filter((c) => typeof c?.handle === 'string')
    .map((c) => ({
      handle: c.handle, nom: typeof c.nom === 'string' ? c.nom : null, marque: c.marque ?? c.pole ?? defaut, secondaire: typeof c.secondaire === 'string' ? c.secondaire : null, niche: c.niche !== false, note: c.note ?? '', aVerifier: c.aVerifier === true,
      abonnes: Number.isFinite(c.abonnes) ? c.abonnes : null,
      mediane90j: Number.isFinite(c.mediane90j) ? c.mediane90j : null, publications90j: nombre(c.publications90j ?? c.reels90j),
      // YouTube : une médiane par format (Shorts, vidéos longues), écrite par la veille ; absente ailleurs.
      ...(c.medianes && typeof c.medianes === 'object' ? { medianes: { short: Number.isFinite(c.medianes.short) ? c.medianes.short : null, long: Number.isFinite(c.medianes.long) ? c.medianes.long : null } } : {}),
    }))
  const parHandle = new Map(comptes.map((c) => [c.handle, c]))
  const dernierScan = brutPubs?.dernierScan ?? null
  const publications = (Array.isArray(brutPubs?.publications) ? brutPubs.publications : Array.isArray(brutPubs?.reels) ? brutPubs.reels : [])
    .filter((p) => typeof p?.id === 'string' && typeof p.compte === 'string' && !Number.isNaN(Date.parse(p.date)))
    .map((p) => {
      const compte = parHandle.get(p.compte)
      const marque = compte?.marque ?? defaut
      // Un Short se compare aux Shorts de sa chaîne, une vidéo longue aux vidéos longues.
      const mediane = ((p.format === 'short' || p.format === 'long') && compte?.medianes?.[p.format]) || (compte?.mediane90j ?? null)
      const vues = nombre(p.vues)
      const ratio = mediane ? Math.round((vues / mediane) * 10) / 10 : null
      const likes = nombre(p.likes)
      const commentaires = nombre(p.commentaires)
      const partages = nombre(p.partages)
      const enregistrements = nombreOuNull(p.enregistrements)
      const jours = Math.max(1, (maintenant - Date.parse(p.date)) / JOUR)
      const engagement = vues > 0 ? Math.round(((likes + commentaires + partages + (enregistrements ?? 0)) / vues) * 1000) / 10 : null
      return {
        id: p.id, url: typeof p.url === 'string' && /^https:\/\//.test(p.url) ? p.url : null, compte: p.compte, marque, secondaire: compte?.secondaire ?? null,
        legende: String(p.legende ?? ''), miniature: media(plateforme, p.miniature), video: media(plateforme, p.video),
        vues, likes, commentaires, partages, enregistrements, duree: nombreOuNull(p.duree), format: p.format === 'short' || p.format === 'long' ? p.format : null,
        vuesParJour: Math.round(vues / jours), engagement,
        date: new Date(p.date).toISOString(), mediane, ratio,
        // Le calcul est refait ici : un seuil qui change n'oblige pas à relancer le scan.
        outlier: ratio !== null && ratio >= SEUIL_RATIO && vues >= SEUIL_VUES,
        nouveau: p.nouveau === true, niche: compte ? compte.niche : p.niche !== false, masque: caches.has(p.id), inspiration: inspires.has(p.id), validePour: validees.get(p.id) ?? [],
        scripte: typeof remakes[p.id] === 'string' ? remakes[p.id] : typeof p.scripte === 'string' ? p.scripte : (typeof p.url === 'string' && refaitesPar.get(cleVideo(p.url))) || null,
        // Sujet et intemporalité : Claude d'abord (analyses.json), les mots-clés de la niche pour ce qu'il n'a pas encore vu.
        ...(analyseDe(classees[p.id]) ?? classerParMotsCles(p.legende, tables.get(marque))),
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
  // Une vidéo scriptée porte l'étape de son projet et la date du remake (filtre « Transcrit », le plus récent d'abord).
  for (const p of publications) {
    if (typeof p.scripte !== 'string') continue
    const projet = projets.get(p.scripte)
    p.projet = p.scripte
    p.etape = projet?.statut ?? null
    p.refaitLe = projet?.refaitLe ?? null
  }
  const avecDonnees = new Set(publications.map((p) => p.compte))
  return {
    plateforme, dernierScan, maintenant: new Date(maintenant).toISOString(),
    seuils: { ratio: SEUIL_RATIO, vues: SEUIL_VUES }, niches: nichesDe(profils), classementMaj: typeof analyses?.maj === 'string' ? analyses.maj : null,
    marques,
    comptes: comptes.map((c) => ({ ...c, scanne: avecDonnees.has(c.handle) })),
    publications,
  }
}

// Validées : les vidéos d'inspiration validées pour un profil, à refaire puis programmer.
// donnees/veille/<réseau>/valides.json : { videos: { "<profil>:<id>": { le } } } ; le relevé ne le touche jamais.
async function lireValidees(plateforme) {
  const brut = await lireJSON(['veille', plateforme, 'valides.json'], { videos: {} })
  const parId = new Map()
  for (const cle of Object.keys(brut?.videos && typeof brut.videos === 'object' ? brut.videos : {})) {
    const i = cle.indexOf(':')
    if (i < 1) continue
    const marque = cle.slice(0, i)
    const id = cle.slice(i + 1)
    parId.set(id, [...(parId.get(id) ?? []), marque])
  }
  return parId
}

// PATCH d'une publication de la veille : { masque } et/ou { inspiration }, deux fichiers à part que le relevé ne touche pas.
export async function masquer(plateforme, id, corps) {
  plateformeValide(plateforme)
  if (typeof id !== 'string' || id.length > 120) throw erreur('Publication introuvable', 404)
  const aMasque = 'masque' in (corps ?? {})
  const aInspiration = 'inspiration' in (corps ?? {})
  const aValide = 'valide' in (corps ?? {})
  if (!aMasque && !aInspiration && !aValide) throw erreur('Il faut « masque », « inspiration » ou « valide » à vrai ou faux')
  if (aValide) {
    if (typeof corps.valide !== 'boolean') throw erreur('Il faut « valide » à vrai ou faux')
    if (!(await profilExiste(corps.marque))) throw erreur('Profil inconnu')
    const actuel = await lireJSON(['veille', plateforme, 'valides.json'], { videos: {} })
    const videos = actuel?.videos && typeof actuel.videos === 'object' ? { ...actuel.videos } : {}
    const cle = `${corps.marque}:${id}`
    if (corps.valide) videos[cle] = { le: new Date().toISOString() }
    else delete videos[cle]
    await ecrireJSON(['veille', plateforme, 'valides.json'], { videos })
  }
  if (aMasque && typeof corps.masque !== 'boolean') throw erreur('Il faut « masque » à vrai ou faux')
  if (aInspiration && typeof corps.inspiration !== 'boolean') throw erreur('Il faut « inspiration » à vrai ou faux')
  const reponse = { id, ...(aValide ? { valide: corps.valide } : {}) }
  if (aInspiration) {
    const actuel = await lireInspirations(plateforme)
    let videos = actuel.videos.filter((v) => v.id !== id)
    if (corps.inspiration) {
      const deja = actuel.videos.find((v) => v.id === id)
      if (deja) videos = actuel.videos
      else {
        const pubs = await lireJSON(['veille', plateforme, 'publications.json'], { publications: [] })
        const pub = (Array.isArray(pubs?.publications) ? pubs.publications : []).find((p) => p?.id === id)
        if (!pub) throw erreur('Publication introuvable', 404)
        videos = [...videos, { id, compte: pub.compte, ajouteLe: new Date().toISOString().slice(0, 10) }]
      }
    }
    await ecrireJSON(['veille', plateforme, 'inspirations.json'], { ...actuel, videos })
    reponse.inspiration = corps.inspiration
  }
  if (aMasque) {
    const actuel = await lireJSON(['veille', plateforme, 'masques.json'], { ids: [] })
    const ids = new Set(Array.isArray(actuel?.ids) ? actuel.ids : [])
    corps.masque ? ids.add(id) : ids.delete(id)
    await ecrireJSON(['veille', plateforme, 'masques.json'], { ids: [...ids] })
    reponse.masque = corps.masque
  }
  return reponse
}

// Trouvé en fouillant (Instagram et TikTok) : les vidéos en français qui font beaucoup de vues, trouvées par les recherches
// de la veille (ecrireFouille de outils/moteurs/veille_instagram_navigateur.mjs écrit fouille.json et suggestions.json,
// l'interface ne les réécrit jamais). Mêmes cartes que les Inspirations : classement de Claude, masquées, scriptées. Leur
// compte n'est pas forcément suivi : la médiane (vues récentes du compte, relevée à part) vient avec la vidéo quand elle
// est connue, et le ratio se calcule alors comme pour les Inspirations ; sinon ni médiane ni ratio. Une vidéo déjà dans la
// veille des comptes suivis n'y revient pas. Les suggestions : les comptes qui reviennent souvent, pas encore suivis
// (l'élève choisit « Suivre »), avec leur médiane, leurs abonnés et leur meilleur ratio quand la fouille les connaît.
const positif = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
const dixieme = (v) => Math.round(v * 10) / 10
export async function lireFouille(plateforme, marque, maintenant = Date.now()) {
  plateformeValide(plateforme)
  const [profils, fouille, suggestions, brutComptes, brutPubs, masques, scriptes, analyses, projets] = await Promise.all([
    lireProfils(),
    lireJSON(['veille', plateforme, 'fouille.json'], null),
    lireJSON(['veille', plateforme, 'suggestions.json'], { comptes: [] }),
    lireJSON(['veille', plateforme, 'comptes.json'], { comptes: [] }),
    lireJSON(['veille', plateforme, 'publications.json'], { publications: [] }),
    lireJSON(['veille', plateforme, 'masques.json'], { ids: [] }),
    lireJSON(['veille', plateforme, 'scriptes.json'], { ids: {} }),
    lireJSON(['veille', plateforme, 'analyses.json'], { videos: {} }),
    lireProjets(),
  ])
  const profil = marque || profils[0]?.id
  const choisi = profils.find((p) => p.id === profil)
  if (!choisi) throw erreur('Profil inconnu', 404)
  const table = tableMotsDe(choisi.niche)
  const suivis = new Set((Array.isArray(brutComptes?.comptes) ? brutComptes.comptes : []).map((c) => c?.handle).filter((h) => typeof h === 'string'))
  const dejaVues = new Set((Array.isArray(brutPubs?.publications) ? brutPubs.publications : Array.isArray(brutPubs?.reels) ? brutPubs.reels : []).map((p) => p?.id))
  const caches = new Set(Array.isArray(masques?.ids) ? masques.ids : [])
  const validees = await lireValidees(plateforme)
  const remakes = scriptes?.ids && typeof scriptes.ids === 'object' ? scriptes.ids : {}
  const classees = analyses?.videos && typeof analyses.videos === 'object' ? analyses.videos : {}
  const refaitesPar = refaitesParProjet(projets)
  const texte = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])
  const publications = (Array.isArray(fouille?.videos) ? fouille.videos : [])
    .filter((v) => typeof v?.id === 'string' && typeof v.compte === 'string' && !Number.isNaN(Date.parse(v.date)) && texte(v.profils).includes(profil) && !dejaVues.has(v.id))
    .map((v) => {
      const vues = nombre(v.vues)
      const likes = nombre(v.likes)
      const commentaires = nombre(v.commentaires)
      // La recherche ne donne pas toujours les partages : inconnus, pas zéro.
      const partages = nombreOuNull(v.partages)
      const url = typeof v.url === 'string' && /^https:\/\//.test(v.url) ? v.url : null
      const scripte = typeof remakes[v.id] === 'string' ? remakes[v.id] : (url && refaitesPar.get(cleVideo(url))) || null
      const projet = scripte ? projets.get(scripte) : null
      // Le ratio est refait depuis la médiane quand elle est là (les vues ont pu bouger), sinon celui de la fouille.
      const mediane = positif(v.mediane)
      const ratio = mediane ? dixieme(vues / mediane) : typeof v.ratio === 'number' && Number.isFinite(v.ratio) && v.ratio >= 0 ? dixieme(v.ratio) : null
      return {
        id: v.id, url, compte: v.compte, nom: typeof v.nom === 'string' ? v.nom : null, marque: profil, secondaire: null,
        legende: String(v.legende ?? ''), miniature: media(plateforme, v.miniature), video: null,
        vues, likes, commentaires, partages, enregistrements: null, duree: nombreOuNull(v.duree), format: null,
        vuesParJour: Math.round(vues / Math.max(1, (maintenant - Date.parse(v.date)) / JOUR)),
        engagement: vues > 0 ? Math.round(((likes + commentaires + (partages ?? 0)) / vues) * 1000) / 10 : null,
        date: new Date(v.date).toISOString(), mediane, ratio, outlier: ratio !== null && ratio >= SEUIL_RATIO && vues >= SEUIL_VUES,
        nouveau: v.nouveau === true, niche: true, masque: caches.has(v.id), inspiration: false, scripte, validePour: validees.get(v.id) ?? [],
        ...(scripte ? { projet: scripte, etape: projet?.statut ?? null, refaitLe: projet?.refaitLe ?? null } : {}),
        ...(analyseDe(classees[v.id]) ?? classerParMotsCles(v.legende, table)),
        fouille: { requetes: texte(v.requetes), trouveLe: typeof v.trouveLe === 'string' ? v.trouveLe : null },
        suivi: suivis.has(v.compte),
      }
    })
    .sort((a, b) => b.vues - a.vues)
  const comptesProposes = (Array.isArray(suggestions?.comptes) ? suggestions.comptes : [])
    .filter((s) => typeof s?.handle === 'string' && HANDLE.test(s.handle) && !suivis.has(s.handle) && (!Array.isArray(s.profils) || s.profils.includes(profil)))
    .map((s) => ({
      handle: s.handle, nom: typeof s.nom === 'string' ? s.nom : null, videos: nombre(s.videos), requetes: texte(s.requetes),
      vuesMax: nombreOuNull(s.vuesMax), exemples: texte(s.exemples), derniereFois: typeof s.derniereFois === 'string' ? s.derniereFois : null,
      mediane: positif(s.mediane), abonnes: positif(s.abonnes), ratioMax: positif(s.ratioMax) === null ? null : dixieme(s.ratioMax),
    }))
  const passe = fouille?.passe && typeof fouille.passe === 'object' ? fouille.passe : null
  return {
    plateforme, marque: profil, maintenant: new Date(maintenant).toISOString(),
    majLe: typeof fouille?.majLe === 'string' ? fouille.majLe : null,
    dernierePasse: typeof fouille?.dernierePasse === 'string' ? fouille.dernierePasse : null,
    connexion: typeof passe?.connexion === 'string' ? passe.connexion : null,
    regles: { vuesMin: nombreOuNull(fouille?.regles?.vuesMin), jours: nombreOuNull(fouille?.regles?.jours) },
    seuils: { ratio: SEUIL_RATIO, vues: SEUIL_VUES },
    requetes: (Array.isArray(passe?.requetes) ? passe.requetes : [])
      .filter((r) => r?.profil === profil && typeof r.requete === 'string')
      .map((r) => ({ requete: r.requete, gardees: nombre(r.gardees), erreur: typeof r.erreur === 'string' ? r.erreur : null })),
    niches: nichesDe(profils),
    publications,
    suggestions: comptesProposes,
  }
}

export function normaliserHandle(brut) {
  const h = String(brut ?? '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?[^/]+\/@?/, '').replace(/\/.*$/, '').toLowerCase()
  if (!HANDLE.test(h)) throw erreur('Pseudo invalide (lettres, chiffres, point, tiret, tiret bas)')
  return h
}

export async function ajouterCompte(plateforme, corps) {
  plateformeValide(plateforme)
  const handle = normaliserHandle(corps?.handle)
  const profils = await lireProfils()
  const marque = corps?.marque ?? profils[0]?.id
  if (!profils.some((m) => m.id === marque)) throw erreur('Marque inconnue')
  const actuel = await lireJSON(['veille', plateforme, 'comptes.json'], { comptes: [] })
  const comptes = Array.isArray(actuel?.comptes) ? actuel.comptes : []
  if (comptes.some((c) => c.handle === handle)) throw erreur(`@${handle} est déjà surveillé`, 409)
  const compte = { handle, marque, niche: corps?.niche !== false, note: String(corps?.note ?? '').trim().slice(0, 200), ajouteLe: new Date().toISOString() }
  await ecrireJSON(['veille', plateforme, 'comptes.json'], { ...actuel, comptes: [...comptes, compte] })
  return compte
}

export async function modifierCompte(plateforme, handleUrl, corps) {
  plateformeValide(plateforme)
  const handle = normaliserHandle(handleUrl)
  const actuel = await lireJSON(['veille', plateforme, 'comptes.json'], { comptes: [] })
  const comptes = Array.isArray(actuel?.comptes) ? actuel.comptes : []
  const i = comptes.findIndex((c) => c.handle === handle)
  if (i < 0) throw erreur('Compte introuvable', 404)
  if (corps?.retirer === true) comptes.splice(i, 1)
  else {
    if ('niche' in (corps ?? {})) comptes[i] = { ...comptes[i], niche: corps.niche === true }
    if ('note' in (corps ?? {})) comptes[i] = { ...comptes[i], note: String(corps.note ?? '').trim().slice(0, 200) }
    if ('marque' in (corps ?? {})) {
      if (!(await profilExiste(corps.marque))) throw erreur('Marque inconnue')
      comptes[i] = { ...comptes[i], marque: corps.marque }
    }
  }
  await ecrireJSON(['veille', plateforme, 'comptes.json'], { ...actuel, comptes })
  return { handle, retire: corps?.retirer === true }
}

// La page du compte sur le réseau (le lien de l'en-tête de Réseaux > profil > réseau), d'après son pseudo dans comptes.json.
export function lienProfil(plateforme, marque) {
  const comptes = marque?.comptes ?? []
  const c = plateforme === 'youtube'
    ? comptes.find((x) => (x.plateforme === 'youtube' || x.plateforme === 'youtube-shorts') && /^@/.test(x.handle ?? ''))
    : comptes.find((x) => x.plateforme === plateforme && x.handle)
  const h = String(c?.handle ?? '').replace(/^@/, '')
  if (!/^[\w.-]{1,60}$/.test(h)) return null
  return plateforme === 'youtube' ? `https://www.youtube.com/@${h}` : plateforme === 'tiktok' ? `https://www.tiktok.com/@${h}` : `https://www.instagram.com/${h}/`
}

// Mes statistiques : un fichier par marque et par réseau ; un compte pas encore connecté n'a pas de fichier.
export async function lireStats(plateforme, marque) {
  plateformeValide(plateforme)
  const marques = (await lireComptes()).filter((m) => m.comptes.some((c) => c.plateforme === plateforme || (plateforme === 'youtube' && c.plateforme === 'youtube-shorts')))
  // Un profil demandé qui n'a pas de compte sur ce réseau n'a pas de stats : jamais celles d'un autre profil à sa place. Sans profil demandé, le premier qui a ce réseau.
  const choisie = marque ? (marques.find((m) => m.id === marque) ?? null) : (marques[0] ?? null)
  const brut = choisie ? await lireJSON(['stats', choisie.id, `${plateforme}.json`]) : null
  const lien = choisie && (!marque || choisie.id === marque) ? lienProfil(plateforme, choisie) : null
  const parJour = Array.isArray(brut?.parJour)
    ? brut.parJour.filter((j) => /^\d{4}-\d{2}-\d{2}$/.test(j?.date ?? '')).map((j) => ({ date: j.date, vues: nombre(j.vues ?? j.reach), nouveauxAbonnes: nombre(j.nouveauxAbonnes) })).sort((a, b) => a.date.localeCompare(b.date))
    : []
  // Relevé public (outils/moteurs/stats_publiques.mjs) : seulement ce que montrent les vidéos du compte. Ce qu'il ne sait
  // pas (abonnés gagnés, portée, clics) reste null au lieu d'un zéro trompeur.
  if (brut?.source === 'public') {
    const ou = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Number(v))
    return {
      plateforme, lien,
      marques: marques.map((m) => ({ id: m.id, nom: m.nom, couleur: m.couleur })),
      marque: choisie?.id ?? null,
      stats: {
        source: 'public', majLe: brut.majLe ?? null, handle: brut.handle ?? null, abonnes: ou(brut.abonnes), gagnes30j: null, perdus30j: null,
        vues30j: ou(brut.vues30j), vues30jAvant: ou(brut.vues30jAvant), atteints30j: null, interactions30j: ou(brut.interactions30j),
        likes30j: ou(brut.likes30j), commentaires30j: ou(brut.commentaires30j), enregistrements30j: ou(brut.enregistrements30j),
        partages30j: ou(brut.partages30j), clicsLien30j: null, videos30j: ou(brut.videos30j),
        // Toutes les vidéos connues (le relevé les garde d'une fois sur l'autre) : la page filtre et trie.
        videos: (Array.isArray(brut.videos) ? brut.videos : []).filter((v) => !Number.isNaN(Date.parse(v?.date))).slice(0, 400).map((v) => ({
          id: String(v.id ?? v.url ?? v.date), url: /^https:\/\//.test(v.url ?? '') ? v.url : null, legende: String(v.legende ?? '').slice(0, 300), date: new Date(v.date).toISOString(),
          vues: ou(v.vues), likes: ou(v.likes), commentaires: ou(v.commentaires), partages: ou(v.partages), enregistrements: ou(v.enregistrements),
          format: v.format === 'short' || v.format === 'long' ? v.format : null, duree: ou(v.duree),
          miniature: /^https:\/\//.test(v.miniature ?? '') ? v.miniature : null,
        })),
        historique: (Array.isArray(brut.historique) ? brut.historique : []).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h?.date ?? '')).map((h) => ({ date: h.date, abonnes: ou(h.abonnes), vues: ou(h.vues) })),
        meilleure: brut.meilleure && typeof brut.meilleure === 'object' ? {
          url: /^https:\/\//.test(brut.meilleure.url ?? '') ? brut.meilleure.url : null, vues: ou(brut.meilleure.vues), legende: String(brut.meilleure.legende ?? '').slice(0, 200), date: brut.meilleure.date ?? null,
        } : null,
        parJour: parJour.slice(-30),
      },
    }
  }
  return {
    plateforme, lien,
    marques: marques.map((m) => ({ id: m.id, nom: m.nom, couleur: m.couleur })),
    marque: choisie?.id ?? null,
    stats: brut ? {
      source: 'api',
      majLe: brut.majLe ?? null, handle: brut.handle ?? null, abonnes: nombre(brut.abonnes ?? brut.followers),
      gagnes30j: nombre(brut.gagnes30j ?? brut.follows30j), perdus30j: nombre(brut.perdus30j ?? brut.unfollows30j),
      vues30j: nombre(brut.vues30j), vues30jAvant: nombre(brut.vues30jAvant), atteints30j: nombre(brut.atteints30j),
      interactions30j: nombre(brut.interactions30j), likes30j: nombre(brut.likes30j), commentaires30j: nombre(brut.commentaires30j),
      enregistrements30j: nombre(brut.enregistrements30j ?? brut.saves30j), partages30j: nombre(brut.partages30j), clicsLien30j: nombre(brut.clicsLien30j),
      parJour: parJour.slice(-30),
    } : null,
  }
}

// Stats > Réseaux : tous les profils sur tous les réseaux, avec leurs vidéos, pour la vue d'ensemble.
export async function lireStatsGlobales() {
  const comptes = []
  for (const m of await lireComptes()) {
    for (const plateforme of PLATEFORMES_VEILLE) {
      if (!m.comptes.some((c) => c.plateforme === plateforme || (plateforme === 'youtube' && c.plateforme === 'youtube-shorts'))) continue
      const { stats } = await lireStats(plateforme, m.id)
      comptes.push({
        marque: m.id, nom: m.nom, plateforme, handle: stats?.handle ?? null, majLe: stats?.majLe ?? null, abonnes: stats?.abonnes ?? null,
        historique: stats?.historique ?? [], videos: stats?.videos ?? [],
      })
    }
  }
  return { comptes }
}


// Les idées d'un profil, vues depuis un réseau : celles dont une source vient de ce réseau d'abord.
// Une vidéo verticale part sur les trois réseaux, donc les autres idées du profil restent visibles.
export async function lireIdeesProfil(plateforme, marque) {
  plateformeValide(plateforme)
  if (!(await profilExiste(marque))) throw erreur('Profil inconnu', 404)
  const idees = (await listerIdees())
    .filter((i) => i.pole === marque && i.statut !== 'ecartee')
    .map((i) => ({
      slug: i.slug, titre: String(i.titre ?? i.slug), hook: String(i.hook ?? ''), angle: String(i.angle ?? ''), pourquoi: String(i.pourquoi ?? ''),
      structure: Array.isArray(i.structure) ? i.structure.map(String) : [], statut: i.statut ?? 'nouvelle', format: i.format ?? null, creeLe: i.creeLe ?? null,
      sources: (Array.isArray(i.sources) ? i.sources : []).map((s) => ({ url: /^https:\/\//.test(s.url ?? '') ? s.url : null, plateforme: s.plateforme ?? null, compte: s.compte ?? null, vues: Number.isFinite(s.vues) ? s.vues : null })),
    }))
    .map((i) => ({ ...i, duReseau: i.sources.some((s) => s.plateforme === plateforme) }))
    .sort((a, b) => Number(b.duReseau) - Number(a.duReseau) || String(b.creeLe ?? '').localeCompare(String(a.creeLe ?? '')))
  return { plateforme, marque, idees }
}
