import { useSyncExternalStore } from 'react'

// Tes marques (profils), lues sur le serveur : GET /api/profils, d'après contenu/poles.json et donnees/comptes.json.
// Le menu, le Planning, les Stats et les Réseaux s'en servent ; aucun id de marque n'est écrit en dur dans l'interface.
export type ReseauProfil = 'instagram' | 'tiktok' | 'youtube'
export const RESEAUX_PROFIL: ReseauProfil[] = ['instagram', 'tiktok', 'youtube']
export const COULEUR_DEFAUT = '#7c5cff'

export interface Niche {
  description: string
  // Les sujets de ta niche (ids courts sans accents : cuisine, musculation…).
  sujets: string[]
  // Le classement de secours par mots-clés : sujet → mots qui le trahissent dans une légende.
  motsCles: Record<string, string[]>
}

export interface Profil {
  id: string
  nom: string
  couleur: string
  description: string
  reseaux: ReseauProfil[]
  niche: Niche
}

const texte = (v: unknown) => (typeof v === 'string' ? v : '')
const liste = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [])

export function nicheVide(): Niche {
  return { description: '', sujets: [], motsCles: {} }
}

export function normaliserNiche(n: unknown): Niche {
  if (!n || typeof n !== 'object') return nicheVide()
  const brut = n as Record<string, unknown>
  const motsCles: Record<string, string[]> = {}
  if (brut.motsCles && typeof brut.motsCles === 'object') {
    for (const [sujet, mots] of Object.entries(brut.motsCles as Record<string, unknown>)) motsCles[sujet] = liste(mots)
  }
  return { description: texte(brut.description), sujets: liste(brut.sujets), motsCles }
}

function normaliser(p: unknown): Profil | null {
  if (!p || typeof p !== 'object') return null
  const brut = p as Record<string, unknown>
  const id = texte(brut.id)
  if (!id) return null
  const reseaux = liste(brut.reseaux).filter((r): r is ReseauProfil => (RESEAUX_PROFIL as string[]).includes(r))
  return {
    id,
    nom: texte(brut.nom) || id,
    couleur: /^#[0-9a-f]{3,8}$/i.test(texte(brut.couleur)) ? texte(brut.couleur) : COULEUR_DEFAUT,
    description: texte(brut.description),
    reseaux,
    niche: normaliserNiche(brut.niche),
  }
}

// ---------- Le magasin : chargé avant le premier rendu (main.tsx), relu après chaque réglage ----------
let profils: Profil[] = []
let charges = false
const abonnes = new Set<() => void>()
let relance: ReturnType<typeof setTimeout> | undefined

function publier(suivants: Profil[]) {
  profils = suivants
  charges = true
  abonnes.forEach((f) => f())
}

// Relit /api/profils. Sans réponse du serveur, garde ce qu'il avait et réessaie toutes les 5 s jusqu'à la première
// réponse : l'interface s'affiche quand même, le menu se remplit dès que Hermes répond.
export async function chargerProfils(): Promise<void> {
  clearTimeout(relance)
  try {
    const r = await fetch('/api/profils')
    if (!r.ok) throw new Error(`Erreur ${r.status}`)
    const json = (await r.json()) as { profils?: unknown[] }
    publier((json.profils ?? []).map(normaliser).filter((p): p is Profil => p !== null))
  } catch {
    if (!charges) relance = setTimeout(chargerProfils, 5000)
  }
}

const abonner = (f: () => void) => {
  abonnes.add(f)
  return () => {
    abonnes.delete(f)
  }
}

export function useProfils(): Profil[] {
  return useSyncExternalStore(abonner, () => profils)
}

// Lecture hors composant (après le chargement de main.tsx).
export const profilsCharges = () => profils
export const trouverProfil = (id?: string | null) => profils.find((p) => p.id === id)
