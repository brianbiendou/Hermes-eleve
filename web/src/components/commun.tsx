import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Icone } from '../navigation'

export function EnTete({ icone: I, teinte, titre, onglets, droite }: {
  icone: Icone
  teinte?: string
  titre: string
  onglets?: ReactNode
  droite?: ReactNode
}) {
  return (
    <header className="entete">
      <div className="entete-titre">
        <I className="entete-icone" size={26} style={teinte ? { color: teinte } : undefined} />
        <h1>{titre}</h1>
        {onglets ? <nav className="onglets-section">{onglets}</nav> : null}
      </div>
      {droite ? <div className="entete-droite">{droite}</div> : null}
    </header>
  )
}

export function Titre({ titre, sousTitre, droite }: { titre: string; sousTitre?: ReactNode; droite?: ReactNode }) {
  return (
    <div className="titre-bloc">
      <div>
        <h2>{titre}</h2>
        {sousTitre ? <p>{sousTitre}</p> : null}
      </div>
      {droite ? <div className="titre-actions">{droite}</div> : null}
    </div>
  )
}

export function Bouton({ icone: I, children, principal, onClick, disabled }: {
  icone?: Icone
  children: ReactNode
  principal?: boolean
  onClick?: () => void
  disabled?: boolean
}) {
  return (
    <button type="button" className={principal ? 'bouton principal' : 'bouton'} onClick={onClick} disabled={disabled}>
      {I ? <I size={17} /> : null}
      {children}
    </button>
  )
}

export function Rafraichir({ onClick, enCours }: { onClick: () => void; enCours?: boolean }) {
  return (
    <button type="button" className="bouton" onClick={onClick} disabled={enCours}>
      <RefreshCw size={17} className={enCours ? 'tourne' : undefined} />
      Actualiser
    </button>
  )
}

export type Etat = 'ok' | 'alerte' | 'erreur' | 'inactif'

const LIBELLES: Record<Etat, string> = { ok: 'En forme', alerte: 'À surveiller', erreur: 'En erreur', inactif: 'À l’arrêt' }

export function Sante({ etat, children }: { etat: Etat; children?: ReactNode }) {
  return (
    <span className={`sante sante-${etat}`}>
      <i />
      {children ?? LIBELLES[etat]}
    </span>
  )
}

export function Kpis({ children }: { children: ReactNode }) {
  return <div className="kpis">{children}</div>
}

export function Kpi({ libelle, valeur, aide, ton }: { libelle: string; valeur: ReactNode; aide?: ReactNode; ton?: 'vert' | 'orange' | 'rouge' }) {
  return (
    <div className="kpi">
      <span className="kpi-libelle">{libelle}</span>
      <b className={ton ? `kpi-valeur ton-${ton}` : 'kpi-valeur'}>{valeur}</b>
      {aide ? <span className="kpi-aide">{aide}</span> : null}
    </div>
  )
}

export function Vide({ titre, children }: { titre: string; children?: ReactNode }) {
  return (
    <div className="vide">
      <b>{titre}</b>
      {children ? <p>{children}</p> : null}
    </div>
  )
}

// « à l'instant », « il y a 7 min », « il y a 19 h », « il y a 3 j ».
export function ilYa(iso: string | undefined, maintenant = Date.now()) {
  if (!iso) return 'jamais'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return 'jamais'
  const s = Math.max(0, Math.round((maintenant - t) / 1000))
  if (s < 60) return 'à l’instant'
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`
  return `il y a ${Math.floor(s / 86400)} j`
}

const NOMBRE = new Intl.NumberFormat('fr-FR')
export function nombre(v: unknown) {
  return typeof v === 'number' ? NOMBRE.format(v) : String(v ?? '')
}

// « 41,9 k », « 1,4 M ».
const COMPACT = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 })
export const compact = (v: number) => COMPACT.format(v)
