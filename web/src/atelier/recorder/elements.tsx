import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatDuree } from '../api'
import type { ProgressionEnvoi } from './useEnregistreur'

const QUOI_ENVOI = { ecran: 'Envoi de l’écran', camera: 'Envoi de la caméra' } as const

// Avancement de l'envoi d'une prise (toutes pistes confondues).
export function BarreEnvoi({ progression }: { progression: ProgressionEnvoi }) {
  const { pourcent, piste, rang, nombre } = progression
  const quoi = piste ? QUOI_ENVOI[piste] : 'Envoi de la prise'
  return (
    <div className="rc-envoi">
      <div className="rc-envoi-texte">
        <LoaderCircle size={14} className="rc-tourne" aria-hidden="true" />
        <span>
          {quoi}
          {nombre > 1 ? ` (${rang}/${nombre})` : ''}
        </span>
        <span className="rc-envoi-aide">Garde cette page ouverte</span>
        <span className="mono rc-envoi-pourcent">{pourcent} %</span>
      </div>
      <div
        className="rc-envoi-piste"
        role="progressbar"
        aria-label="Envoi de la prise"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pourcent}
        aria-valuetext={`${quoi}, ${pourcent} %`}
      >
        <div className="rc-envoi-remplissage" style={{ transform: `scaleX(${pourcent / 100})` }} />
      </div>
    </div>
  )
}

// <video> branché sur un MediaStream (srcObject n'est pas une prop React).
export function VideoFlux({ flux, miroir = false, className }: { flux: MediaStream | null; miroir?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (v.srcObject !== flux) v.srcObject = flux
    if (flux) v.play().catch(() => {})
  }, [flux])
  return <video ref={ref} className={`${className ?? ''}${miroir ? ' rc-miroir' : ''}`} muted playsInline autoPlay aria-hidden="true" />
}

// Chronomètre qui ne fait se redessiner que lui-même.
export function Chrono({ depuis }: { depuis: number }) {
  const [maintenant, setMaintenant] = useState(() => performance.now())
  useEffect(() => {
    const id = window.setInterval(() => setMaintenant(performance.now()), 250)
    return () => window.clearInterval(id)
  }, [])
  return <span className="rc-chrono">{formatDuree(Math.max(0, (maintenant - depuis) / 1000))}</span>
}

export function Interrupteur({
  actif,
  onChange,
  children,
  disabled,
  title,
}: {
  actif: boolean
  onChange: (v: boolean) => void
  children: ReactNode
  disabled?: boolean
  title?: string
}) {
  return (
    <button type="button" role="switch" aria-checked={actif} className="rc-interrupteur" disabled={disabled} title={title} onClick={() => onChange(!actif)}>
      <span className="rc-piste" aria-hidden="true">
        <span className="rc-curseur" />
      </span>
      <span className="rc-interrupteur-texte">{children}</span>
    </button>
  )
}

export function Segments<T extends string>({
  valeur,
  options,
  onChange,
  etiquette,
}: {
  valeur: T
  options: { id: T; nom: string; desactive?: boolean; titre?: string }[]
  onChange: (v: T) => void
  etiquette: string
}) {
  return (
    <div className="rc-segments" role="radiogroup" aria-label={etiquette}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={valeur === o.id}
          disabled={o.desactive}
          title={o.titre}
          onClick={() => onChange(o.id)}
        >
          {o.nom}
        </button>
      ))}
    </div>
  )
}

export function Touche({ children }: { children: ReactNode }) {
  return <kbd className="rc-touche">{children}</kbd>
}

// Bouton destructif en deux temps : premier clic arme, second clic confirme (3 s pour se décider).
export function useConfirmation(delai = 3000) {
  const [arme, setArme] = useState(false)
  useEffect(() => {
    if (!arme) return
    const id = window.setTimeout(() => setArme(false), delai)
    return () => window.clearTimeout(id)
  }, [arme, delai])
  return { arme, armer: () => setArme(true), desarmer: () => setArme(false) }
}
