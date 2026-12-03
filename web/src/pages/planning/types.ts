import type { ComponentType } from 'react'
import { Clapperboard, type LucideProps } from 'lucide-react'
import { Instagram, Shorts, TikTok, YouTube } from '../../components/Marques'
import type { Etat } from '../../components/commun'

export type Plateforme = 'instagram' | 'tiktok' | 'youtube' | 'youtube-shorts'
// « programme » : le post est déjà créé dans Buffer à son heure ; il part même PC éteint.
export type Statut = 'a-publier' | 'en-cours' | 'programme' | 'publie' | 'erreur'

export interface Compte { cle: string; plateforme: Plateforme; handle: string | null; cap: number; connecte: boolean; via?: 'buffer' | null }
export interface Marque { id: string; nom: string; couleur: string; comptes: Compte[] }
export interface Cible { compte: string; statut: Statut; lien?: string; erreur?: string }
// marques : la ou les marques du post ; miniature : la couverture de la vidéo
// (d'un carrousel : sa première image) ; carrousel : le nombre d'images d'un carrousel (absent pour une vidéo).
export interface Publication { id: string; titre: string; quand: string | null; miniature?: string; carrousel?: number; marques?: { id: string; nom: string; couleur: string }[]; cibles: Cible[] }
export interface Planning {
  maintenant: string
  marques: Marque[]
  publications: Publication[]
  publieur: { sante?: Etat; dernierPassage?: string } | null
}

export type Vue = 'liste' | 'jour' | '3jours' | 'semaine' | 'mois' | 'banque'

export const PLATEFORMES: { id: Plateforme; nom: string; logo: ComponentType<LucideProps> }[] = [
  { id: 'instagram', nom: 'Instagram', logo: Instagram },
  { id: 'tiktok', nom: 'TikTok', logo: TikTok },
  { id: 'youtube', nom: 'YouTube', logo: YouTube },
  { id: 'youtube-shorts', nom: 'Shorts', logo: Shorts },
]
export const logo = (p: string) => PLATEFORMES.find((x) => x.id === p)?.logo ?? Clapperboard
export const nomPlateforme = (p: string) => PLATEFORMES.find((x) => x.id === p)?.nom ?? p

// Un post se déplace tant qu'aucun de ses comptes ne l'a publié ou n'est en train de le publier.
export const verrouille = (p: Publication) => p.cibles.some((c) => c.statut === 'publie' || c.statut === 'en-cours')

export function statutGlobal(p: Publication): Statut {
  if (p.cibles.some((c) => c.statut === 'erreur')) return 'erreur'
  if (p.cibles.some((c) => c.statut === 'en-cours')) return 'en-cours'
  if (p.cibles.every((c) => c.statut === 'publie')) return 'publie'
  if (p.cibles.every((c) => c.statut === 'publie' || c.statut === 'programme')) return 'programme'
  return 'a-publier'
}
