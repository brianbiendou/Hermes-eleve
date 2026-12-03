// Planning : les comptes (donnees/comptes.json) et une publication par fichier (donnees/publications/<id>.json).
// Une publication = une vidéo envoyée à un ou plusieurs comptes à la même minute ; sans « quand », elle est en banque.
import { randomBytes } from 'node:crypto'
import { statSync } from 'node:fs'
import path from 'node:path'
import { CONTENU } from './atelier/config.mjs'
import { estConnecte } from './connexions.mjs'
import { ecrireJSON, lireDossier, lireJSON } from './donnees.mjs'

export const PLATEFORMES = ['instagram', 'tiktok', 'youtube', 'youtube-shorts']
// « programme » : déjà créée dans Buffer à son heure (le publieur la suit, la recale si on la déplace).
const STATUTS = new Set(['a-publier', 'en-cours', 'programme', 'publie', 'erreur'])
const CAP_DEFAUT = 3
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/

const erreur = (message, status = 400) => Object.assign(new Error(message), { status })

export async function lireComptes() {
  const brut = await lireJSON(['comptes.json'], { marques: [] })
  return (Array.isArray(brut?.marques) ? brut.marques : [])
    .filter((m) => typeof m?.id === 'string')
    .map((m) => ({
      id: m.id,
      nom: m.nom ?? m.id,
      couleur: m.couleur ?? '#8a8a93',
      comptes: (m.comptes ?? [])
        .filter((c) => PLATEFORMES.includes(c?.plateforme))
        .map((c) => ({
          cle: `${m.id}:${c.plateforme}`,
          plateforme: c.plateforme,
          // Le nom du compte : son pseudo, sinon celui du canal Buffer qui le publie.
          handle: c.handle ?? c.buffer?.nom ?? null,
          via: c.buffer?.canal ? 'buffer' : null,
          cap: Number(c.cap) > 0 ? Number(c.cap) : CAP_DEFAUT,
          // Connecté = ses clés sont dans .env, comme le publieur le vérifie avant chaque post.
          connecte: c.connecte === true || estConnecte(m.id, c.plateforme, c),
        })),
    }))
}

function normaliser(p, cles) {
  const cibles = (Array.isArray(p.cibles) ? p.cibles : [])
    .filter((c) => cles.has(c?.compte))
    .map((c) => ({ ...c, statut: STATUTS.has(c.statut) ? c.statut : 'a-publier' }))
  const quand = typeof p.quand === 'string' && !Number.isNaN(Date.parse(p.quand)) ? new Date(p.quand).toISOString() : null
  return { ...p, titre: String(p.titre ?? 'Sans titre'), quand, cibles }
}

export async function lirePlanning() {
  const [marques, brutes, publieur] = await Promise.all([
    lireComptes(),
    lireDossier('publications'),
    lireJSON(['automatisations', 'jobs', 'publieur.json']),
  ])
  const cles = new Set(marques.flatMap((m) => m.comptes.map((c) => c.cle)))
  const publications = brutes
    .filter((p) => typeof p?.id === 'string' && ID.test(p.id))
    .map((p) => normaliser(p, cles))
    .filter((p) => p.cibles.length)
    .sort((a, b) => (a.quand ?? '9').localeCompare(b.quand ?? '9') || a.titre.localeCompare(b.titre, 'fr'))
    .map((p) => avecMarqueEtMiniature(p, marques))
  return { maintenant: new Date().toISOString(), marques, publications, publieur }
}

// La carte d'un post montre sa marque et la miniature de la vidéo :
// la couverture du dossier de publication du projet, servie par /media/contenu. Un carrousel (cibles avec `fichiers`,
// la liste ordonnée de ses images) prend sa première image quand il n'a pas de couverture, et porte `carrousel` (le
// nombre d'images).
const COUVERTURES = ['couverture.jpg', 'couverture.png', 'miniature.jpg', 'miniature.png']
const IMAGE_DU_CONTENU = /^projets\/[a-z0-9][a-z0-9-]{0,80}\/publication\/[^\0]+\.(jpe?g|png|webp)$/i
export const imagesDe = (c) => (Array.isArray(c?.fichiers) ? c.fichiers.filter((f) => typeof f === 'string' && f) : [])
function avecMarqueEtMiniature(p, marques) {
  const ids = [...new Set(p.cibles.map((c) => c.compte.split(':')[0]))]
  const marquesPost = ids.map((id) => marques.find((m) => m.id === id)).filter(Boolean).map(({ id, nom, couleur }) => ({ id, nom, couleur }))
  const images = imagesDe(p.cibles.find((c) => imagesDe(c).length))
  let miniature = typeof p.miniature === 'string' && p.miniature.startsWith('/media/') ? p.miniature : null
  if (!miniature && typeof p.projet === 'string' && /^[a-z0-9][a-z0-9-]{0,80}$/.test(p.projet)) {
    const dossier = path.join(CONTENU, 'projets', p.projet, 'publication')
    for (const nom of COUVERTURES) {
      try {
        const { mtimeMs } = statSync(path.join(dossier, nom))
        miniature = `/media/contenu/projets/${p.projet}/publication/${nom}?v=${Math.round(mtimeMs)}`
        break
      } catch {
        /* pas cette couverture */
      }
    }
  }
  const premiere = images[0]
  if (!miniature && premiere && IMAGE_DU_CONTENU.test(premiere) && !premiere.split('/').includes('..')) {
    try {
      const { mtimeMs } = statSync(path.join(CONTENU, ...premiere.split('/')))
      miniature = `/media/contenu/${premiere.split('/').map(encodeURIComponent).join('/')}?v=${Math.round(mtimeMs)}`
    } catch {
      /* image rangée ou effacée après la publication */
    }
  }
  return { ...p, marques: marquesPost, ...(miniature ? { miniature } : {}), ...(images.length ? { carrousel: images.length } : {}) }
}

function lireQuand(v) {
  if (v === null || v === '') return null
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) throw erreur('Date invalide')
  return new Date(v).toISOString()
}

export async function creerPublication(corps) {
  const titre = String(corps?.titre ?? '').trim()
  if (!titre) throw erreur('Il faut un titre')
  if (titre.length > 200) throw erreur('Titre trop long (200 caractères au plus)')
  const marques = await lireComptes()
  const cles = new Set(marques.flatMap((m) => m.comptes.map((c) => c.cle)))
  const comptes = [...new Set(Array.isArray(corps?.comptes) ? corps.comptes : [])]
  if (!comptes.length) throw erreur('Choisis au moins un compte')
  if (comptes.some((c) => !cles.has(c))) throw erreur('Compte inconnu')
  const id = `${new Date().toISOString().slice(0, 10)}-${randomBytes(4).toString('hex')}`
  const publication = {
    id,
    titre,
    quand: lireQuand(corps?.quand ?? null),
    cibles: comptes.map((compte) => ({ compte, statut: 'a-publier' })),
    creeLe: new Date().toISOString(),
  }
  await ecrireJSON(['publications', `${id}.json`], publication)
  return publication
}

// Déplacer ou remettre en banque. Ce qui est sorti, ou en train de sortir, ne bouge plus. Une publication
// programmée dans Buffer se déplace : le publieur recale le post dans Buffer à son prochain passage.
export async function deplacerPublication(id, corps) {
  if (!ID.test(String(id))) throw erreur('Publication introuvable', 404)
  if (!corps || !('quand' in corps)) throw erreur('Rien à changer')
  const p = await lireJSON(['publications', `${id}.json`])
  if (!p) throw erreur('Publication introuvable', 404)
  const bloquee = (p.cibles ?? []).find((c) => c.statut === 'publie' || c.statut === 'en-cours')
  if (bloquee) throw erreur(bloquee.statut === 'publie' ? 'Ce post est déjà sorti : il ne se déplace plus.' : 'Le publieur est en train de poster ce post.', 409)
  const suivante = { ...p, quand: lireQuand(corps.quand), majLe: new Date().toISOString() }
  await ecrireJSON(['publications', `${id}.json`], suivante)
  return suivante
}

// « 2026-11-04 » + « 08:11 » à l'heure de Paris → instant ISO (deux passes, changements d'heure compris).
export function parisVersIso(date, heure) {
  const d = String(date ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const h = String(heure ?? '12:00').match(/^(\d{2}):(\d{2})$/)
  if (!d || !h) return null
  const naif = Date.UTC(+d[1], +d[2] - 1, +d[3], +h[1], +h[2])
  const local = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(t).map((x) => [x.type, x.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute)
  }
  let t = naif - (local(naif) - naif)
  t = naif - (local(t) - t)
  return new Date(t).toISOString()
}

// Le dossier de publication d'un projet (contenu/projets/<slug>/publication/plan.json, écrit par /publication)
// devient des publications du Planning : une par créneau, la même minute sur chaque réseau du créneau.
// Renvoyer le dossier remplace ce qui n'est pas encore parti ; un post publié ou en cours ne bouge plus.
export async function importerProjet(slug, lireProjetBrut) {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(String(slug))) throw erreur('Projet introuvable', 404)
  const { projet, plan } = await lireProjetBrut(slug)
  if (!projet) throw erreur('Projet introuvable', 404)
  const entrees = Array.isArray(plan?.entrees) ? plan.entrees : []
  if (!entrees.length) throw erreur('Le dossier de publication est vide : lance d’abord « Préparer le dossier avec Claude »')
  const marques = await lireComptes()
  const cles = new Set(marques.flatMap((m) => m.comptes.map((c) => c.cle)))
  const groupes = new Map()
  // Sans compte précisé, l'entrée part sur la marque du projet, sinon sur la première marque du Planning.
  const marqueProjet = typeof projet.pole === 'string' ? projet.pole : marques[0]?.id
  let ignores = 0
  // Une entrée déjà dans le Planning (même compte, même instant, quel que soit l'id de sa publication) ou passée ne
  // repart jamais : renvoyer le dossier ne doit pas reposter ce qui est sorti (le 05/11, des publications aux id
  // arrondis à l'heure ont failli être recréées à leur minute exacte).
  const deja = new Map((await lireDossier('publications')).filter((p) => p?.projet === slug).flatMap((p) => (p.cibles ?? []).map((c) => [`${c.compte}|${p.quand ?? 'banque'}`, p.id])))
  for (const e of entrees) {
    const cle = `${e.compte ?? marqueProjet}:${e.plateforme}`
    if (!cles.has(cle)) {
      ignores++
      continue
    }
    const quandEntree = e.date ? parisVersIso(e.date, e.heure) : null
    const creneauEntree = e.date ? `${e.date}-${(e.heure ?? '12:00').replace(':', '')}` : 'banque'
    const autre = deja.get(`${cle}|${quandEntree ?? 'banque'}`)
    if ((autre && autre !== `${slug}-${creneauEntree}`.slice(0, 80)) || (quandEntree && Date.parse(quandEntree) < Date.now())) continue
    const creneau = e.date ? `${e.date}-${(e.heure ?? '12:00').replace(':', '')}` : 'banque'
    const g = groupes.get(creneau) ?? { quand: e.date ? parisVersIso(e.date, e.heure) : null, cibles: [] }
    // Carrousel : `fichiers`, les images dans l'ordre (relatives à publication/), à la place de `fichier`.
    const images = imagesDe(e).filter((f) => !f.split(/[\\/]/).includes('..')).slice(0, 20)
    g.cibles.push({
      compte: cle, statut: 'a-publier',
      ...(images.length ? { fichiers: images.map((f) => `projets/${slug}/publication/${f.replace(/\\/g, '/')}`) } : e.fichier ? { fichier: `projets/${slug}/publication/${e.fichier}` } : {}),
      ...(e.legende ? { legende: `projets/${slug}/publication/${e.legende}` } : {}),
      ...(e.titre ? { titre: String(e.titre).slice(0, 200) } : {}),
    })
    groupes.set(creneau, g)
  }
  let ecrites = 0
  for (const [creneau, g] of groupes) {
    const id = `${slug}-${creneau}`.slice(0, 80)
    const existante = await lireJSON(['publications', `${id}.json`])
    // Déjà programmée dans Buffer : la réécrire créerait un deuxième post. On la déplace depuis le Planning.
    if (existante?.cibles?.some((c) => ['publie', 'en-cours', 'programme'].includes(c.statut))) continue
    await ecrireJSON(['publications', `${id}.json`], {
      id, titre: String(projet.titre ?? slug).slice(0, 200), quand: g.quand, projet: slug, cibles: g.cibles,
      creeLe: existante?.creeLe ?? new Date().toISOString(), majLe: new Date().toISOString(),
    })
    ecrites++
  }
  return { publications: ecrites, ignores }
}

// ---------- Créneaux proposés (règles de .claude/skills/planifier/SKILL.md) ----------
// Les réseaux d'une vidéo verticale : elle sort à la même minute sur chacun.
export const RESEAUX_COURTS = ['tiktok', 'instagram', 'youtube-shorts']
const FUSEAU = 'Europe/Paris'
// Plages fortes en France pour des vidéos verticales, dans l'ordre de préférence.
const PLAGES = {
  semaine: [{ id: 'soir', debut: 18 * 60, fin: 20 * 60 + 59, rang: 1 }, { id: 'midi', debut: 12 * 60, fin: 13 * 60 + 29, rang: 2 }],
  weekend: [{ id: 'matinee', debut: 10 * 60, fin: 12 * 60 + 59, rang: 1 }, { id: 'soir', debut: 17 * 60, fin: 20 * 60 + 59, rang: 2 }],
}
// Le matin, seulement pour une deuxième vidéo du même jour.
const MATIN = { id: 'matin', debut: 7 * 60 + 30, fin: 8 * 60 + 59, rang: 3 }
// Minutes non rondes : jamais un multiple de 5 (ni 00, ni 30).
const MINUTES = [7, 11, 4, 13, 9, 17, 23, 19, 41, 34, 47, 37, 52, 43, 26, 56]
const ECART_MIN = 30 * 60e3 // une autre publication du même compte à moins de 30 min : pris
const ECART_DEUXIEME = 4 * 3600e3 // une deuxième vidéo du jour, au moins 4 h après la première
const DELAI_MIN = 10 * 60e3 // un créneau à moins de 10 min de maintenant ne compte pas

function partiesParis(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: FUSEAU, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]))
  return { jour: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}
export const jourParis = (t = Date.now()) => partiesParis(t).jour
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const decalerJour = (jour, n) => {
  const d = new Date(`${jour}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Jamais entre 22:30 et 07:30 (heure de Paris) : une vidéo qui sort la nuit meurt avant le réveil du public.
export function nuitParis(iso) {
  const m = partiesParis(iso).minutes
  return m >= 22 * 60 + 30 || m < 7 * 60 + 30
}

// Les heures candidates d'un jour : une par heure de chaque plage, à une minute non ronde qui change d'un jour à l'autre.
function candidats(jour, avecMatin) {
  const semaine = new Date(`${jour}T12:00:00Z`).getUTCDay()
  const plages = [...PLAGES[semaine === 0 || semaine === 6 ? 'weekend' : 'semaine'], ...(avecMatin ? [MATIN] : [])]
  const graine = Number(jour.replaceAll('-', '')) % 97
  const out = []
  for (const p of plages) {
    for (let h = Math.floor(p.debut / 60); h <= Math.floor(p.fin / 60); h++) {
      const permises = MINUTES.filter((m) => h * 60 + m >= p.debut && h * 60 + m <= p.fin)
      if (!permises.length) continue
      const m = h * 60 + permises[(graine + h) % permises.length]
      out.push({ heure: hhmm(m), minutes: m, plage: p.id, rang: p.rang })
    }
  }
  return out.sort((a, b) => a.minutes - b.minutes)
}

// Les publications déjà prévues d'un compte (hors banque et hors celles du projet, qu'on reprogramme).
function prevues(publications, cle, slug) {
  return publications
    .filter((p) => p.quand && (!slug || p.projet !== slug) && p.cibles.some((c) => c.compte === cle))
    .map((p) => Date.parse(p.quand))
}

// Pourquoi une heure ne va pas sur un compte (null = libre).
function obstacleCreneau(t, compte, publications, slug) {
  const jour = jourParis(t)
  const autres = prevues(publications, compte.cle, slug)
  const duJour = autres.filter((x) => jourParis(x) === jour)
  if (duJour.length >= compte.cap) return 'cap'
  if (autres.some((x) => Math.abs(x - t) < ECART_MIN)) return 'pris'
  if (duJour.some((x) => Math.abs(x - t) < ECART_DEUXIEME)) return 'trop-proche'
  return null
}

// Les heures libres d'un jour sur tous les comptes choisis, la meilleure marquée « conseille ».
export function creneauxDuJour({ jour, comptes, publications, slug = null, maintenant = Date.now() }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(jour)) || !parisVersIso(jour, '12:00')) throw erreur('Jour invalide')
  if (!comptes.length) return []
  const occupe = comptes.some((c) => prevues(publications, c.cle, slug).some((x) => jourParis(x) === jour))
  const libres = candidats(jour, occupe)
    .map((c) => ({ ...c, quand: parisVersIso(jour, c.heure) }))
    .filter((c) => Date.parse(c.quand) > maintenant + DELAI_MIN && !nuitParis(c.quand))
    .filter((c) => comptes.every((k) => !obstacleCreneau(Date.parse(c.quand), k, publications, slug)))
  const meilleur = [...libres].sort((a, b) => a.rang - b.rang || b.minutes - a.minutes)[0]
  return libres.map(({ minutes: _m, rang: _r, ...c }) => ({ ...c, conseille: c.quand === meilleur?.quand }))
}

// Le prochain bon créneau sur deux semaines : celui que Claude prendrait sans autre indication.
// Le premier jour qui a une plage forte libre ; le matin (deuxième vidéo du jour) seulement s'il n'y a rien d'autre.
export function prochainCreneau({ comptes, publications, slug = null, maintenant = Date.now() }) {
  const aujourdhui = jourParis(maintenant)
  let secours = null
  for (let i = 0; i < 14; i++) {
    const jour = decalerJour(aujourdhui, i)
    const heures = creneauxDuJour({ jour, comptes, publications, slug, maintenant })
    const c = heures.find((x) => x.conseille)
    if (c && c.plage !== 'matin') return { jour, heure: c.heure, quand: c.quand }
    if (c && !secours) secours = { jour, heure: c.heure, quand: c.quand }
  }
  return secours
}

// Ce que lit la fenêtre Programmer : comptes de la marque du projet, heures libres du jour, prochain créneau.
export async function creneauxProjet({ slug, jour, reseaux }, lireProjetBrut, maintenant = Date.now()) {
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(String(slug ?? ''))) throw erreur('Projet introuvable', 404)
  const { projet } = await lireProjetBrut(slug)
  if (!projet) throw erreur('Projet introuvable', 404)
  const { marques, publications } = await lirePlanning()
  const pole = typeof projet.pole === 'string' ? projet.pole : marques[0]?.id
  const marque = marques.find((m) => m.id === pole)
  const disponibles = RESEAUX_COURTS.map((pl) => marque?.comptes.find((c) => c.plateforme === pl)).filter(Boolean)
  const demandes = reseaux == null ? disponibles.map((c) => c.plateforme) : String(reseaux).split(',').filter(Boolean)
  const choisis = disponibles.filter((c) => demandes.includes(c.plateforme))
  const j = jour ? String(jour) : jourParis(maintenant)
  return {
    jour: j,
    fuseau: FUSEAU,
    marque: marque ? { id: marque.id, nom: marque.nom } : null,
    comptes: disponibles.map((c) => ({ cle: c.cle, plateforme: c.plateforme, handle: c.handle, connecte: c.connecte, via: c.via, cap: c.cap })),
    reseaux: choisis.map((c) => c.plateforme),
    heures: creneauxDuJour({ jour: j, comptes: choisis, publications, slug, maintenant }),
    prochain: prochainCreneau({ comptes: choisis, publications, slug, maintenant }),
  }
}
