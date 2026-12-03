export type PlateformeVeille = 'instagram' | 'tiktok' | 'youtube'

export interface CompteSurveille {
  handle: string
  nom: string | null
  marque: string
  secondaire: string | null
  abonnes: number | null
  niche: boolean
  note: string
  aVerifier: boolean
  mediane90j: number | null
  publications90j: number
  scanne: boolean
}

export interface PublicationVeille {
  id: string
  url: string | null
  compte: string
  // Un vieux serveur ne renvoie pas toujours la marque : le profil se déduit du compte (profilsDe).
  marque?: string
  secondaire?: string | null
  legende: string
  miniature: string | null
  video: string | null
  vues: number
  likes: number
  commentaires: number
  partages: number
  enregistrements?: number | null
  duree?: number | null
  vuesParJour?: number | null
  engagement?: number | null
  // Vidéo que tu as envoyée toi-même.
  inspiration?: boolean
  date: string
  mediane: number | null
  ratio: number | null
  outlier: boolean
  nouveau: boolean
  niche: boolean
  masque: boolean
  scripte: string | null
  // Classement de la vidéo : Claude (analyses.json) ou mots-clés de la légende ; null quand rien n'a parlé.
  sujet?: Sujet | null
  intemporel?: boolean | null
  raisonDatee?: string | null
  classePar?: 'claude' | 'mots-cles' | null
  // Vidéo scriptée : le projet et son statut (null si le dossier n'existe pas).
  projet?: string
  etape?: string | null
  // Quand la vidéo a été refaite (naissance du projet, ou son creeLe), pour le filtre Transcrit ; null si inconnu.
  refaitLe?: string | null
}

// Un sujet de ta niche (Réglages, contenu/poles.json : niche.sujets), ou « autre ».
export type Sujet = string

export interface Veille {
  plateforme: PlateformeVeille
  dernierScan: string | null
  maintenant: string
  seuils: { ratio: number; vues: number }
  // Les sujets de chaque marque ; null ou absent : la niche se lit sur le compte.
  niches?: Record<string, Sujet[] | null>
  classementMaj?: string | null
  marques: { id: string; nom: string; couleur: string }[]
  comptes: CompteSurveille[]
  publications: PublicationVeille[]
}

// Le mot qui désigne une publication sur chaque réseau.
export const NOM_PUBLICATION: Record<PlateformeVeille, { un: string; des: string }> = {
  instagram: { un: 'reel', des: 'reels' },
  tiktok: { un: 'vidéo', des: 'vidéos' },
  youtube: { un: 'vidéo', des: 'vidéos' },
}

export const PROFIL: Record<PlateformeVeille, (h: string) => string> = {
  instagram: (h) => `https://www.instagram.com/${h}/`,
  tiktok: (h) => `https://www.tiktok.com/@${h}`,
  youtube: (h) => `https://www.youtube.com/@${h}`,
}

export const ratioTexte = (r: number | null) => (r === null ? '' : `×${r.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}`)

// Les profils d'une publication viennent de son compte (marque et secondaire), pas de la publication.
export function profilsDe(comptes: CompteSurveille[]) {
  const parHandle = new Map(comptes.map((c) => [c.handle, c]))
  return (p: PublicationVeille, profil: string) => {
    const c = parHandle.get(p.compte)
    if (c) return c.marque === profil || c.secondaire === profil
    return p.marque === profil || p.secondaire === profil
  }
}

// La niche d'une marque : ses sujets s'il en a (Réglages), sinon la bascule « niche » du compte.
export function nicheDe(veille: Veille, profil: string) {
  const sujets = veille.niches?.[profil]
  return (p: PublicationVeille) => (sujets?.length ? !!p.sujet && sujets.includes(p.sujet) : p.niche)
}

// L'étape d'un projet scripté, comme tu la lis sur la carte.
export function etapeTexte(etape: string | null | undefined) {
  if (etape === 'script' || etape === 'tournage') return 'Script prêt'
  if (etape === 'montage' || etape === 'revue') return 'Monté'
  if (etape === 'publication') return 'Programmé'
  if (etape === 'publie') return 'Publié'
  return 'Scripté'
}

const estNombre = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function vuesParJourDe(p: PublicationVeille, maintenant: number) {
  if (estNombre(p.vuesParJour)) return p.vuesParJour
  const t = Date.parse(p.date)
  if (Number.isNaN(t)) return null
  return p.vues / Math.max(1, (maintenant - t) / 86_400_000)
}

export function engagementDe(p: PublicationVeille) {
  if (estNombre(p.engagement)) return p.engagement
  if (!p.vues) return null
  return ((p.likes + p.commentaires + p.partages + (p.enregistrements ?? 0)) / p.vues) * 100
}

// Nombres à la française : « 100,5 k », « 1,4 M », « 15,6 % », « 43,9× ».
const COMPACT = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 })
const DECIMALE = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const FINE = '\u202f'
export const court = (v: number) => (Math.abs(v) < 1000 ? DECIMALE.format(Math.round(v)) : COMPACT.format(v).replace(/[\s\u00a0\u202f]+/g, FINE))
export const decimale = (v: number) => DECIMALE.format(v)
export const pourcent = (v: number) => `${DECIMALE.format(v)}${FINE}%`

export function dureeTexte(s: number | null | undefined) {
  if (!estNombre(s) || s <= 0) return null
  const r = Math.round(s)
  if (r < 60) return `${r}${FINE}s`
  const m = Math.floor(r / 60)
  const reste = r % 60
  return reste ? `${m}${FINE}min${FINE}${String(reste).padStart(2, '0')}` : `${m}${FINE}min`
}

export function ilYaLong(iso: string, maintenant: number) {
  const s = Math.max(0, (maintenant - Date.parse(iso)) / 1000)
  if (Number.isNaN(s)) return ''
  if (s < 3600) return `il y a ${Math.max(1, Math.floor(s / 60))}${FINE}min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)}${FINE}h`
  const j = Math.floor(s / 86400)
  if (j < 14) return j === 1 ? 'hier' : `il y a ${j} jours`
  if (j < 60) return `il y a ${Math.floor(j / 7)} semaines`
  return `il y a ${Math.floor(j / 30)} mois`
}
