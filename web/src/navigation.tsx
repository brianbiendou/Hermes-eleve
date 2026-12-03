import { useEffect, useState, type ComponentType } from 'react'
import { CalendarDays, Clapperboard, FolderKanban, House, Lightbulb, Mic, MonitorPlay, Settings, Sparkles, TrendingUp, type LucideProps } from 'lucide-react'
import { Instagram, TikTok, YouTube } from './components/Marques'
import { RESEAUX_PROFIL, type Profil, type ReseauProfil } from './profils'

export type Icone = ComponentType<LucideProps>

export interface Entree {
  chemin: string
  nom: string
  icone: Icone
  // Teinte propre de l'icône (sections et marques) ; les sous-entrées restent grises.
  teinte?: string
}

export interface Section extends Entree {
  enfants?: Entree[]
  // Petit titre affiché au-dessus de la section (les marques sont regroupées sous « Réseaux »).
  groupe?: string
}

const RESEAUX_NAV: Record<ReseauProfil, { nom: string; icone: Icone }> = {
  youtube: { nom: 'YouTube', icone: YouTube },
  instagram: { nom: 'Instagram', icone: Instagram },
  tiktok: { nom: 'TikTok', icone: TikTok },
}
const ORDRE_RESEAUX: ReseauProfil[] = ['instagram', 'tiktok', 'youtube']

// Les réseaux actifs d'une marque (Réglages) ; aucun coché : les trois, pour ne jamais laisser une marque sans page.
export function reseauxDe(p: Pick<Profil, 'reseaux'>): ReseauProfil[] {
  const actifs = ORDRE_RESEAUX.filter((r) => p.reseaux.includes(r))
  return actifs.length ? actifs : [...RESEAUX_PROFIL]
}

// Le menu se construit à partir de tes marques (GET /api/profils) : un groupe par marque, un onglet par réseau actif.
export function construireNavigation(profils: Profil[]): Section[] {
  return [
    { chemin: '/', nom: 'Accueil', icone: House },
    { chemin: '/planning', nom: 'Planning', icone: CalendarDays, teinte: 'var(--violet)' },
    ...profils.map((p, i): Section => ({
      chemin: `/reseaux/${p.id}`,
      nom: p.nom,
      icone: Sparkles,
      teinte: p.couleur,
      groupe: i === 0 ? 'Réseaux' : undefined,
      enfants: reseauxDe(p).map((r) => ({ chemin: `/reseaux/${p.id}/${r}`, nom: RESEAUX_NAV[r].nom, icone: RESEAUX_NAV[r].icone })),
    })),
    {
      chemin: '/contenu', nom: 'Contenu', icone: Clapperboard, teinte: 'var(--orange)',
      enfants: [
        { chemin: '/contenu/idees', nom: 'Idées', icone: Lightbulb },
        { chemin: '/contenu/projets', nom: 'Projets', icone: FolderKanban },
        { chemin: '/contenu/recorder', nom: 'Recorder', icone: Mic },
        { chemin: '/contenu/studio', nom: 'Studio', icone: MonitorPlay },
      ],
    },
    {
      chemin: '/stats', nom: 'Stats', icone: TrendingUp, teinte: 'var(--bleu)',
      enfants: [{ chemin: '/stats/reseaux', nom: 'Réseaux', icone: TrendingUp }],
    },
    { chemin: '/reglages', nom: 'Réglages', icone: Settings },
  ]
}

// La première sous-entrée tient lieu de page d'une section : /stats ouvre Stats > Réseaux.
// Un filtre posé dans l'adresse (« ?compte=x ») ne change pas la page.
export function resoudre(cheminComplet: string, navigation: Section[]): { section: Section; entree: Entree } {
  const chemin = cheminComplet.split('?')[0]
  for (const section of navigation) {
    if (section.chemin === chemin) return { section, entree: section.enfants?.[0] ?? section }
    // Une page peut avoir ses propres onglets : /reseaux/moi/instagram/inspirations reste sur l'entrée Instagram.
    const entree = section.enfants?.find((e) => chemin === e.chemin || chemin.startsWith(e.chemin + '/'))
    if (entree) return { section, entree }
  }
  return { section: navigation[0], entree: navigation[0] }
}

const cheminCourant = () => window.location.hash.replace(/^#/, '') || '/'

export function useChemin() {
  const [chemin, setChemin] = useState(cheminCourant)
  useEffect(() => {
    const suivre = () => setChemin(cheminCourant())
    window.addEventListener('hashchange', suivre)
    return () => window.removeEventListener('hashchange', suivre)
  }, [])
  return chemin
}
