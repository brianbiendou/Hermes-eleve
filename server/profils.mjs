// Les profils (marques) de Hermes : contenu/poles.json (nom, couleur, description, niche) et donnees/comptes.json
// (les comptes de publication du Planning et leurs canaux Buffer). Le code ne connaît aucun id de marque : la première
// de poles.json est celle par défaut, et l'élève peut en renommer une ou changer sa niche (page Réglages, skill /niche).
//   GET /api/profils  { profils: [{ id, nom, couleur, description, reseaux: ["instagram"|"tiktok"|"youtube"], niche }] }
//   GET /api/marque?id=<id>  la marque (la première sans id), avec ses comptes de publication
//   PUT /api/marque { id, nom?, couleur?, description?, niche?: { description?, sujets?, motsCles? }, reseaux? }
// Un fichier illisible n'est jamais réécrit : on perdrait ce qu'il contient.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { CONTENU } from './atelier/config.mjs'
import { ecrireJSON as ecrireContenu } from './atelier/fichiers.mjs'
import { dossierDonnees, ecrireJSON } from './donnees.mjs'

export const RESEAUX = ['instagram', 'tiktok', 'youtube']
export const ID_PROFIL = /^[a-z0-9][a-z0-9-]{0,39}$/
// Un sujet de niche : un id court sans accent (« cuisine », « musculation »), 30 caractères au plus.
export const ID_SUJET = /^[a-z0-9][a-z0-9-]{0,29}$/
const MAX_SUJETS = 30
const MAX_MOTS = 100
const MAX_MOT = 60
const MAX_NOM = 40
const MAX_DESCRIPTION = 600
const COULEUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const COULEUR_DEFAUT = '#7c5cff'
const CAP_DEFAUT = 3
const CHAMPS = ['id', 'nom', 'couleur', 'description', 'niche', 'reseaux']
const CHAMPS_NICHE = ['description', 'sujets', 'motsCles']

const erreur = (message, status = 400) => Object.assign(new Error(message), { status })
const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const couleurValide = (v) => (typeof v === 'string' && COULEUR.test(v.trim()) ? v.trim().toLowerCase() : null)
const objet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

const fichierPoles = () => path.join(CONTENU, 'poles.json')
const fichierComptes = () => path.join(dossierDonnees(), 'comptes.json')

// Le réseau d'un compte du Planning : YouTube publie des Shorts (youtube-shorts) ou des vidéos longues (youtube).
export const reseauDe = (plateforme) => (plateforme === 'youtube' || plateforme === 'youtube-shorts' ? 'youtube' : RESEAUX.includes(plateforme) ? plateforme : null)
// La plateforme écrite dans comptes.json et poles.json pour un réseau coché : YouTube = des Shorts.
const plateformeDe = (reseau) => (reseau === 'youtube' ? 'youtube-shorts' : reseau)

// Lecture qui distingue un fichier absent d'un fichier cassé (Claude en train d'écrire, JSON invalide).
async function lireStrict(fichier) {
  try {
    return { valeur: JSON.parse((await readFile(fichier, 'utf8')).replace(/^﻿/, '')), etat: 'ok' }
  } catch (e) {
    if (e.code === 'ENOENT') return { valeur: null, etat: 'absent' }
    if (e instanceof SyntaxError) return { valeur: null, etat: 'casse' }
    throw e
  }
}

// La niche telle que l'interface et les relevés la lisent : une description, des sujets valides, leurs mots-clés.
export function normaliserNiche(brut) {
  const n = objet(brut) ? brut : {}
  const sujets = [...new Set((Array.isArray(n.sujets) ? n.sujets : []).filter((s) => typeof s === 'string' && ID_SUJET.test(s)))].slice(0, MAX_SUJETS)
  const motsCles = {}
  if (objet(n.motsCles)) {
    for (const s of sujets) {
      const mots = Array.isArray(n.motsCles[s]) ? n.motsCles[s] : []
      const propres = [...new Set(mots.map(texte).filter((m) => m && m.length <= MAX_MOT))].slice(0, MAX_MOTS)
      if (propres.length) motsCles[s] = propres
    }
  }
  return { description: texte(n.description) ?? '', sujets, motsCles }
}

function listes(poles, comptes) {
  const listePoles = (Array.isArray(poles?.poles) ? poles.poles : []).filter((p) => typeof p?.id === 'string' && ID_PROFIL.test(p.id))
  const marques = (Array.isArray(comptes?.marques) ? comptes.marques : []).filter((m) => typeof m?.id === 'string' && ID_PROFIL.test(m.id))
  return { listePoles, marques }
}

function profilDe(id, pole, marque) {
  // Les réseaux : les comptes de publication du Planning, sinon ceux que décrit poles.json.
  const plateformes = (Array.isArray(marque?.comptes) ? marque.comptes : Array.isArray(pole?.comptes) ? pole.comptes : []).map((c) => c?.plateforme)
  return {
    id,
    nom: texte(pole?.nom) ?? texte(marque?.nom) ?? id,
    couleur: couleurValide(pole?.couleur) ?? couleurValide(marque?.couleur) ?? COULEUR_DEFAUT,
    description: texte(pole?.description) ?? '',
    reseaux: RESEAUX.filter((r) => plateformes.some((p) => reseauDe(p) === r)),
    niche: normaliserNiche(pole?.niche),
  }
}

// Tous les profils : ceux de poles.json dans leur ordre, puis les marques du Planning qui n'y sont pas.
export async function lireProfils() {
  const [poles, comptes] = await Promise.all([lireStrict(fichierPoles()), lireStrict(fichierComptes())])
  const { listePoles, marques } = listes(poles.valeur, comptes.valeur)
  const ids = [...new Set([...listePoles.map((p) => p.id), ...marques.map((m) => m.id)])]
  return ids.map((id) => profilDe(id, listePoles.find((p) => p.id === id), marques.find((m) => m.id === id)))
}

export const profilParDefaut = async () => (await lireProfils())[0]?.id ?? null
export const profilExiste = async (id) => typeof id === 'string' && (await lireProfils()).some((p) => p.id === id)

// Les sujets de la niche de chaque profil ; null quand la niche est vide (la niche se lit alors sur le compte suivi).
export const nichesDe = (profils) => Object.fromEntries(profils.map((p) => [p.id, p.niche.sujets.length ? [...p.niche.sujets] : null]))

// La marque et ses comptes de publication (le pseudo, et si un canal Buffer est branché, jamais son identifiant).
export async function lireMarque(id = null) {
  if (id != null && (typeof id !== 'string' || !ID_PROFIL.test(id))) throw erreur('Marque inconnue', 404)
  const [poles, comptes] = await Promise.all([lireStrict(fichierPoles()), lireStrict(fichierComptes())])
  const { listePoles, marques } = listes(poles.valeur, comptes.valeur)
  const cible = id ?? listePoles[0]?.id ?? marques[0]?.id ?? null
  const pole = listePoles.find((p) => p.id === cible)
  const marque = marques.find((m) => m.id === cible)
  if (!cible || (!pole && !marque)) throw erreur(id ? 'Marque inconnue' : 'Aucune marque : contenu/poles.json est vide', 404)
  return {
    ...profilDe(cible, pole, marque),
    comptes: (Array.isArray(marque?.comptes) ? marque.comptes : [])
      .filter((c) => reseauDe(c?.plateforme))
      .map((c) => ({ plateforme: c.plateforme, reseau: reseauDe(c.plateforme), handle: texte(c.handle), canalBuffer: Boolean(texte(c.buffer?.canal)), nomBuffer: texte(c.buffer?.nom) })),
  }
}

// ---------- Validation stricte du corps de PUT /api/marque ----------
function lireNom(v) {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : null
  if (!t) throw erreur('Le nom ne peut pas être vide')
  if (t.length > MAX_NOM) throw erreur(`Nom trop long (${MAX_NOM} caractères au plus)`)
  if (/[–—]/.test(t)) throw erreur('Pas de tiret long dans le nom')
  return t
}

function lireDescription(v, quoi) {
  if (typeof v !== 'string') throw erreur(`${quoi} : il faut un texte`)
  const t = v.trim()
  if (t.length > MAX_DESCRIPTION) throw erreur(`${quoi} trop longue (${MAX_DESCRIPTION} caractères au plus)`)
  return t
}

function lireSujets(v) {
  if (!Array.isArray(v)) throw erreur('niche.sujets : il faut une liste')
  if (v.length > MAX_SUJETS) throw erreur(`${MAX_SUJETS} sujets au plus`)
  for (const s of v) {
    if (typeof s !== 'string' || !ID_SUJET.test(s)) throw erreur(`Sujet invalide : « ${String(s).slice(0, 40)} » (minuscules sans accent, chiffres et tirets, 30 caractères au plus)`)
  }
  return [...new Set(v)]
}

function lireMotsCles(v) {
  if (!objet(v)) throw erreur('niche.motsCles : il faut un objet { sujet: [mots] }')
  const out = {}
  for (const [sujet, mots] of Object.entries(v)) {
    if (!ID_SUJET.test(sujet)) throw erreur(`niche.motsCles : sujet invalide « ${sujet.slice(0, 40)} »`)
    if (!Array.isArray(mots) || mots.some((m) => typeof m !== 'string')) throw erreur(`niche.motsCles.${sujet} : il faut une liste de textes`)
    if (mots.length > MAX_MOTS) throw erreur(`niche.motsCles.${sujet} : ${MAX_MOTS} mots au plus`)
    const propres = mots.map((m) => m.trim()).filter(Boolean)
    if (propres.some((m) => m.length > MAX_MOT)) throw erreur(`niche.motsCles.${sujet} : un mot fait ${MAX_MOT} caractères au plus`)
    out[sujet] = [...new Set(propres)]
  }
  return out
}

function lireReseaux(v) {
  if (!Array.isArray(v)) throw erreur('reseaux : il faut une liste')
  for (const r of v) if (!RESEAUX.includes(r)) throw erreur(`Réseau inconnu : « ${String(r).slice(0, 30)} » (instagram, tiktok ou youtube)`)
  return RESEAUX.filter((r) => v.includes(r))
}

export function validerMarque(corps) {
  if (!objet(corps)) throw erreur('Corps invalide')
  const inconnu = Object.keys(corps).find((k) => !CHAMPS.includes(k))
  if (inconnu) throw erreur(`Champ inconnu : ${inconnu.slice(0, 40)}`)
  if (typeof corps.id !== 'string' || !ID_PROFIL.test(corps.id)) throw erreur('Il faut l’id de la marque (minuscules, chiffres et tirets)')
  const patch = { id: corps.id }
  if ('nom' in corps) patch.nom = lireNom(corps.nom)
  if ('couleur' in corps) {
    patch.couleur = couleurValide(corps.couleur)
    if (!patch.couleur) throw erreur('Couleur invalide : un code hexadécimal comme #7c5cff')
  }
  if ('description' in corps) patch.description = lireDescription(corps.description, 'La description')
  if ('niche' in corps) {
    if (!objet(corps.niche)) throw erreur('niche : il faut un objet { description, sujets, motsCles }')
    const inconnuNiche = Object.keys(corps.niche).find((k) => !CHAMPS_NICHE.includes(k))
    if (inconnuNiche) throw erreur(`Champ inconnu dans niche : ${inconnuNiche.slice(0, 40)}`)
    patch.niche = {}
    if ('description' in corps.niche) patch.niche.description = lireDescription(corps.niche.description, 'La description de la niche')
    if ('sujets' in corps.niche) patch.niche.sujets = lireSujets(corps.niche.sujets)
    if ('motsCles' in corps.niche) patch.niche.motsCles = lireMotsCles(corps.niche.motsCles)
  }
  if ('reseaux' in corps) patch.reseaux = lireReseaux(corps.reseaux)
  return patch
}

// ---------- Écriture ----------
// Deux enregistrements au même instant s'écrivent l'un après l'autre : le second relit ce que le premier a écrit.
let file = Promise.resolve()
const enSerie = (f) => {
  const suite = file.then(f, f)
  file = suite.catch(() => {})
  return suite
}

export function majMarque(corps) {
  const patch = validerMarque(corps)
  return enSerie(() => appliquer(patch))
}

async function appliquer(patch) {
  const [poles, comptes] = await Promise.all([lireStrict(fichierPoles()), lireStrict(fichierComptes())])
  if (poles.etat === 'casse') throw erreur('contenu/poles.json est illisible : corrige-le d’abord', 409)
  if (comptes.etat === 'casse') throw erreur('donnees/comptes.json est illisible : corrige-le d’abord', 409)
  const racinePoles = objet(poles.valeur) ? { ...poles.valeur } : {}
  const racineComptes = objet(comptes.valeur) ? { ...comptes.valeur } : {}
  const listePoles = Array.isArray(racinePoles.poles) ? [...racinePoles.poles] : []
  const marques = Array.isArray(racineComptes.marques) ? [...racineComptes.marques] : []
  const iPole = listePoles.findIndex((p) => p?.id === patch.id)
  const iMarque = marques.findIndex((m) => m?.id === patch.id)
  if (iPole < 0 && iMarque < 0) throw erreur('Marque inconnue', 404)
  const avant = profilDe(patch.id, listePoles[iPole], marques[iMarque])

  // poles.json : tous les champs existants restent, seuls ceux du patch changent.
  const pole = iPole >= 0 ? { ...listePoles[iPole] } : { id: patch.id, nom: avant.nom, plan: patch.id, couleur: avant.couleur, description: '', style: `styles/${patch.id}` }
  const nom = patch.nom ?? avant.nom
  const couleur = patch.couleur ?? avant.couleur
  pole.nom = nom
  pole.couleur = couleur
  if ('description' in patch) pole.description = patch.description
  const nicheAvant = objet(pole.niche) ? pole.niche : {}
  const niche = { ...nicheAvant, ...normaliserNiche(nicheAvant) }
  if (patch.niche) {
    if ('description' in patch.niche) niche.description = patch.niche.description
    if ('sujets' in patch.niche) niche.sujets = patch.niche.sujets
    if ('motsCles' in patch.niche) {
      const horsNiche = Object.keys(patch.niche.motsCles).find((s) => !niche.sujets.includes(s))
      if (horsNiche) throw erreur(`niche.motsCles : « ${horsNiche} » n’est pas un sujet de la niche`)
      niche.motsCles = patch.niche.motsCles
    }
  }
  // Les mots-clés d'un sujet retiré de la niche partent avec lui.
  niche.motsCles = Object.fromEntries(Object.entries(niche.motsCles ?? {}).filter(([s]) => niche.sujets.includes(s)))
  pole.niche = niche
  // Le nom affiché des comptes suit la marque quand il était le même.
  let comptesPole = (Array.isArray(pole.comptes) ? pole.comptes.filter((c) => objet(c)) : []).map((c) => (c.nom === avant.nom ? { ...c, nom } : c))
  if (patch.reseaux) {
    comptesPole = comptesPole.filter((c) => !reseauDe(c.plateforme) || patch.reseaux.includes(reseauDe(c.plateforme)))
    const ajoutes = patch.reseaux.filter((r) => !comptesPole.some((c) => reseauDe(c.plateforme) === r)).map((r) => ({ plateforme: plateformeDe(r), nom }))
    comptesPole = [...comptesPole, ...ajoutes]
  }
  if (patch.reseaux || Array.isArray(pole.comptes)) pole.comptes = comptesPole
  if (iPole >= 0) listePoles[iPole] = pole
  else listePoles.push(pole)

  // comptes.json : la marque garde ses comptes et leurs canaux Buffer ; un réseau ajouté arrive sans canal, un réseau
  // retiré emporte seulement ses comptes à lui. Les autres marques ne bougent pas.
  const marque = iMarque >= 0 ? { ...marques[iMarque] } : { id: patch.id, comptes: [] }
  marque.nom = nom
  marque.couleur = couleur
  const comptesMarque = Array.isArray(marque.comptes) ? marque.comptes.filter((c) => objet(c)) : []
  if (patch.reseaux) {
    const gardes = comptesMarque.filter((c) => !reseauDe(c.plateforme) || patch.reseaux.includes(reseauDe(c.plateforme)))
    const ajoutes = patch.reseaux
      .filter((r) => !gardes.some((c) => reseauDe(c.plateforme) === r))
      .map((r) => ({ plateforme: plateformeDe(r), handle: null, cap: CAP_DEFAUT, buffer: { canal: null, nom: null } }))
    marque.comptes = [...gardes, ...ajoutes]
  } else marque.comptes = comptesMarque
  if (iMarque >= 0) marques[iMarque] = marque
  else marques.push(marque)

  await ecrireJSON(['comptes.json'], { ...racineComptes, marques })
  await ecrireContenu(fichierPoles(), { ...racinePoles, poles: listePoles })
  return lireMarque(patch.id)
}
