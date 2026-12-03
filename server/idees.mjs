// Idées d'un profil (GET /api/profils/:id/idees) : après la veille, Claude (/idees) écrit des propositions de vidéo dans
// contenu/idees/<slug>.json (pole = l'id de la marque, statut « nouvelle »). L'élève les lit, valide celles qu'il veut
// tourner (statut « retenue ») et écarte les autres. Le changement de statut passe par PATCH /api/idees/:slug (majIdee de
// atelier/contenu.mjs), le même que l'atelier.
// Champs facultatifs, écrits par Claude :
//   confiance : "forte" | "moyenne" | "a-tester" (jamais un pourcentage de réussite)
//   preuves   : [{ type: "outlier"|"nos-videos"|"commentaires"|"recherche", texte, url?, vues?, ratio?, compte? }]
//   style     : { id: "defaut"|"reference", nom?, reference?: { url, compte, vues } }
import { listerIdees } from './atelier/contenu.mjs'
import { lireProfils } from './profils.mjs'

export const STATUTS_IDEE = ['nouvelle', 'retenue', 'ecartee', 'projet']
export const CONFIANCES = ['forte', 'moyenne', 'a-tester']
export const TYPES_PREUVE = ['outlier', 'nos-videos', 'commentaires', 'recherche']
// « defaut » = le style de montage de la marque, « reference » = celui de la vidéo d'origine (comme styleMontage).
export const STYLES_IDEE = ['defaut', 'reference']

const erreur = (message, status) => Object.assign(new Error(message), { status })
const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const lien = (v) => (typeof v === 'string' && /^https:\/\/\S+$/.test(v.trim()) ? v.trim() : null)
// Un compteur écrit en nombre ou en texte (« 607500 ») ; jamais négatif.
const positif = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? n : null
}
const handle = (v) => texte(v)?.replace(/^@+/, '') || null
const jour = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

// Claude écrit parfois un texte là où une liste est attendue : un texte devient une seule preuve.
function preuvesDe(brut) {
  const liste = typeof brut === 'string' ? [brut] : Array.isArray(brut) ? brut : []
  return liste
    .map((p) => (typeof p === 'string' ? { texte: p } : p && typeof p === 'object' ? p : null))
    .filter(Boolean)
    .map((p) => {
      const ratio = positif(p.ratio)
      return {
        type: TYPES_PREUVE.includes(p.type) ? p.type : null,
        texte: texte(p.texte) ?? texte(p.note),
        url: lien(p.url),
        vues: positif(p.vues),
        ratio: ratio === null ? null : Math.round(ratio * 10) / 10,
        compte: handle(p.compte),
      }
    })
    .filter((p) => p.texte)
    .slice(0, 12)
}

function styleDe(brut) {
  const s = typeof brut === 'string' ? { id: brut } : brut && typeof brut === 'object' ? brut : null
  if (!s || !STYLES_IDEE.includes(s.id)) return null
  const ref = s.reference && typeof s.reference === 'object' ? s.reference : null
  return {
    id: s.id,
    nom: texte(s.nom),
    reference: s.id === 'reference' && ref ? { url: lien(ref.url), compte: handle(ref.compte), vues: positif(ref.vues) } : null,
  }
}

function sourcesDe(brut) {
  return (Array.isArray(brut) ? brut : [])
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({ url: lien(s.url), plateforme: texte(s.plateforme), compte: handle(s.compte), vues: positif(s.vues), note: texte(s.note) }))
    .filter((s) => s.url || s.compte)
    .slice(0, 12)
}

const liste = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean) : [])

export function normaliserIdee(i) {
  return {
    slug: i.slug,
    titre: texte(i.titre) ?? i.slug,
    hook: texte(i.hook),
    angle: texte(i.angle),
    // Pourquoi celui qui a regardé va s'abonner ou cliquer sur le lien en bio, et l'appel à l'action exact.
    conversion: texte(i.conversion),
    pourquoi: texte(i.pourquoi),
    preuves: preuvesDe(i.preuves),
    confiance: CONFIANCES.includes(i.confiance) ? i.confiance : null,
    style: styleDe(i.style),
    structure: liste(i.structure),
    sources: sourcesDe(i.sources),
    statut: STATUTS_IDEE.includes(i.statut) ? i.statut : 'nouvelle',
    projet: typeof i.projet === 'string' && /^[a-z0-9][a-z0-9-]{0,80}$/.test(i.projet) ? i.projet : null,
    format: ['vertical', 'long', 'post'].includes(i.format) ? i.format : null,
    creeLe: jour(i.creeLe),
  }
}

// À décider d'abord (la confiance la plus forte en tête), puis les validées, celles déjà en projet, et les écartées.
const RANG_STATUT = { nouvelle: 0, retenue: 1, projet: 2, ecartee: 3 }
const RANG_CONFIANCE = { forte: 0, moyenne: 1, 'a-tester': 2 }
const rangConfiance = (c) => (c ? RANG_CONFIANCE[c] : 3)

export function trierIdees(idees) {
  return [...idees].sort((a, b) =>
    RANG_STATUT[a.statut] - RANG_STATUT[b.statut]
    || (a.statut === 'nouvelle' ? rangConfiance(a.confiance) - rangConfiance(b.confiance) : 0)
    || String(b.creeLe ?? '').localeCompare(String(a.creeLe ?? ''))
    || a.titre.localeCompare(b.titre, 'fr'))
}

export async function lireIdeesDuProfil(pole) {
  const profil = (await lireProfils()).find((p) => p.id === pole)
  if (!profil) throw erreur('Profil inconnu', 404)
  // Un JSON cassé (Claude en train d'écrire) n'a pas de pôle lisible : il ne compte pas, la liste reste lisible.
  const idees = trierIdees((await listerIdees()).filter((i) => i.pole === pole && !i._erreur).map(normaliserIdee))
  const compter = (s) => idees.filter((i) => i.statut === s).length
  const dates = idees.map((i) => i.creeLe).filter(Boolean).sort()
  return {
    pole: profil.id,
    nom: profil.nom,
    couleur: profil.couleur,
    derniereVeille: dates.at(-1) ?? null,
    compteurs: { total: idees.length, nouvelles: compter('nouvelle'), validees: compter('retenue'), enProjet: compter('projet'), ecartees: compter('ecartee') },
    idees,
  }
}
