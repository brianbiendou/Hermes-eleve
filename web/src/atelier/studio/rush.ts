// « Voir le rush » : le montage d'une vidéo lu comme une timeline (pistes, actions horodatées, mots), où tu retires
// des éléments ou des mots, lance un aperçu, un rendu final, ou demande un changement à Claude.
// Contrat avec server/rush.mjs : GET /api/studio/:slug/rush, PUT …/rush/retraits, POST …/rush/rendu, POST …/rush/ia.
import { api } from '../../api'
import type { Travail } from '../../travaux'
import { media } from '../api'

export type PisteRush = 'video' | 'motion' | 'texte' | 'bruits' | 'musique'
export const PISTES: PisteRush[] = ['video', 'motion', 'texte', 'bruits', 'musique']

export interface ElementRush {
  id: string
  debut: number
  fin: number
  label: string
  // Fichier de l'élément (prise, son, musique), relatif à contenu/ ou adresse déjà servie.
  source?: string | null
  retirable: boolean
  // Pourquoi l'élément ne peut pas être retiré (ou ce qu'il porte), montré au survol.
  raison?: string | null
}
export interface ActionRush {
  t: number
  texte: string
  element?: string | null
}
export interface MotRush {
  i: number
  mot: string
  debut: number
  fin: number
}
export interface TimelineRush {
  video: string
  duree: number
  fps?: number
  pistes: Partial<Record<PisteRush, ElementRush[]>>
  actions?: ActionRush[]
  mots?: MotRush[]
}
export interface Retraits {
  elements: string[]
  mots: number[]
}
type RefTravail = Travail | { id: string } | string | null
export interface ReponseRush {
  disponible: boolean
  raison?: string | null
  timeline?: TimelineRush | null
  // Adresse servie de la vidéo que la timeline décrit (timeline.video est relatif au projet).
  videoUrl?: string | null
  actions?: ActionRush[]
  mots?: MotRush[]
  retraits?: Partial<Retraits> | null
  apercu?: string | null
  version?: string | null
  // Le rendu du rush en cours ; autreTravail : Claude qui retravaille ce montage (montage, revue, demande à l'IA).
  travail?: RefTravail
  autreTravail?: RefTravail
  avertissement?: string | null
}

// Ce que le panneau affiche, une fois la réponse du serveur remise d'aplomb.
export interface Rush {
  video: string
  duree: number
  fps: number
  pistes: Record<PisteRush, ElementRush[]>
  actions: ActionRush[]
  mots: MotRush[]
  retraits: Retraits
  apercu: string | null
  version: string | null
  travail: string | null
  avertissement: string | null
}

const base = (slug: string) => `/api/studio/${encodeURIComponent(slug)}/rush`

export const lireRush = (slug: string) => api<ReponseRush>(base(slug))
export const ecrireRetraits = (slug: string, r: Retraits) => api<Partial<Retraits> | null>(`${base(slug)}/retraits`, 'PUT', r)
export const lancerRendu = (slug: string, qualite: 'apercu' | 'final') => api<Travail>(`${base(slug)}/rendu`, 'POST', { qualite })
export const demanderIA = (slug: string, corps: Retraits & { consigne: string }) => api<Travail>(`${base(slug)}/ia`, 'POST', corps)

// Un chemin relatif à contenu/ passe par /media/contenu ; une adresse déjà servie reste telle quelle.
export const urlMedia = (chemin: string) => (/^(\/|https?:|blob:|data:)/.test(chemin) ? chemin : media(chemin))

// La source d'un élément de la timeline : une adresse servie, un chemin « contenu/… », sinon relatif au projet.
export const urlSource = (slug: string, source: string) =>
  /^(\/|https?:|blob:|data:)/.test(source) ? source : source.startsWith('contenu/') ? media(source.slice('contenu/'.length)) : media(`projets/${slug}/${source}`)

export const idTravail = (t: ReponseRush['travail']) => (typeof t === 'string' ? t : t?.id ?? null)

const nombre = (v: unknown, defaut = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : defaut)

export function normaliserRush(r: ReponseRush): Rush | null {
  const t = r.timeline
  if (!r.disponible || !t) return null
  const pistes = {} as Record<PisteRush, ElementRush[]>
  for (const p of PISTES) {
    pistes[p] = (t.pistes?.[p] ?? [])
      .filter((e) => e && typeof e.id === 'string')
      .map((e) => ({ ...e, debut: nombre(e.debut), fin: Math.max(nombre(e.fin), nombre(e.debut)), label: String(e.label ?? ''), retirable: e.retirable !== false }))
      .sort((a, b) => a.debut - b.debut)
  }
  const mots = (r.mots ?? t.mots ?? []).map((m, k) => ({ i: nombre(m.i, k), mot: String(m.mot ?? ''), debut: nombre(m.debut), fin: nombre(m.fin) }))
  const finMax = Math.max(0, ...PISTES.flatMap((p) => pistes[p].map((e) => e.fin)), ...mots.map((m) => m.fin))
  return {
    video: r.videoUrl || t.video,
    duree: nombre(t.duree) > 0 ? nombre(t.duree) : finMax,
    fps: nombre(t.fps, 30) || 30,
    pistes,
    actions: [...(r.actions ?? t.actions ?? [])].filter((a) => a && typeof a.texte === 'string').sort((a, b) => nombre(a.t) - nombre(b.t)),
    mots,
    retraits: { elements: [...(r.retraits?.elements ?? [])], mots: [...(r.retraits?.mots ?? [])] },
    apercu: r.apercu ?? null,
    version: r.version ?? null,
    travail: idTravail(r.travail) ?? idTravail(r.autreTravail),
    avertissement: r.avertissement ?? null,
  }
}

// « 0,6 s », « 12,4 s » : le temps d'une action.
export const secondes = (t: number) => `${(Math.round(t * 10) / 10).toFixed(1).replace('.', ',')} s`
// « 00:00,7 » : le temps courant sur la vidéo.
export function chrono(t: number) {
  const s = Math.max(0, t)
  const m = Math.floor(s / 60)
  const r = s - m * 60
  return `${String(m).padStart(2, '0')}:${String(Math.floor(r)).padStart(2, '0')},${Math.floor((r % 1) * 10)}`
}

export const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`
