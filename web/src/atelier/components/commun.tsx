import { Download } from 'lucide-react'
import type { ReactNode } from 'react'
import { LIBELLES_PLATEFORME, LIBELLES_STATUT, type Plateforme, type Statut } from '../api'
import { useEtat } from '../etat'
import { MARQUES } from '../marques'

export function LogoPlateforme({ plateforme, taille = 16 }: { plateforme: string; taille?: number }) {
  const m = MARQUES[plateforme]
  if (!m) return null
  return (
    <svg viewBox="0 0 24 24" width={taille} height={taille} role="img" aria-label={LIBELLES_PLATEFORME[plateforme as Plateforme] ?? plateforme} style={{ flex: 'none' }}>
      <path d={m.d} fill={m.couleur} />
    </svg>
  )
}

export function PucePole({ id }: { id?: string | null }) {
  const { pole } = useEtat()
  const p = pole(id)
  if (!p) return null
  return (
    <span className="puce" style={{ ['--c' as string]: p.couleur }}>
      <span className="point" />
      {p.nom}
    </span>
  )
}

const COULEURS_STATUT: Record<Statut, string> = {
  idee: 'var(--discret)',
  script: '#94a3b8',
  tournage: 'var(--rec)',
  montage: 'var(--alerte)',
  revue: 'var(--cyan)',
  publication: 'var(--mauve)',
  publie: 'var(--ok)',
}
export function PuceStatut({ statut }: { statut: Statut }) {
  return (
    <span className="puce" style={{ ['--c' as string]: COULEURS_STATUT[statut] }}>
      <span className="point" />
      {LIBELLES_STATUT[statut] ?? statut}
    </span>
  )
}

export function Entete({ titre, sous, children }: { titre: ReactNode; sous?: ReactNode; children?: ReactNode }) {
  return (
    <div className="entete">
      <div className="titres">
        <h1>{titre}</h1>
        {sous && <p className="second">{sous}</p>}
      </div>
      {children && <div className="rangee">{children}</div>}
    </div>
  )
}

export function Vide({ children }: { children: ReactNode }) {
  return <div className="vide">{children}</div>
}

export function dateCourte(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

export function ilYA(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'à l’instant'
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`
  return dateCourte(iso)
}

export async function copier(texte: string) {
  try {
    await navigator.clipboard.writeText(texte)
    return true
  } catch {
    return false
  }
}

// Télécharge un fichier de contenu/ via le navigateur (même origine : l'attribut download suffit).
export function Telecharger({ chemin, nom, libelle = 'Télécharger', petit = true }: { chemin: string; nom?: string; libelle?: string; petit?: boolean }) {
  const fichier = nom ?? chemin.split('/').pop() ?? 'video.mp4'
  return (
    <a className={`bouton${petit ? ' petit' : ''}`} href={'/media/contenu/' + chemin.split('/').map(encodeURIComponent).join('/')} download={fichier} title={`Télécharger ${fichier}`}>
      <Download size={petit ? 13 : 14} /> {libelle}
    </a>
  )
}
