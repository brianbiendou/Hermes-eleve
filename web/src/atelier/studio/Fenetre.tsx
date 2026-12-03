// Fenêtre modale du Studio (Programmer, rush, lecteur) : role="dialog", Échap ferme, le focus y entre et y reste.
import { X } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, type KeyboardEvent as ToucheReact, type ReactNode } from 'react'
import { parties } from '../../temps'

export default function Fenetre({ titre, sous, onFermer, pied, children, classe = '' }: {
  titre: ReactNode
  sous?: ReactNode
  onFermer: () => void
  pied?: ReactNode
  children: ReactNode
  classe?: string
}) {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const fermer = useEffectEvent(onFermer)
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null
    ref.current?.focus()
    // En capture : Échap ferme la fenêtre avant que les raccourcis du Studio ne la voient.
    const touche = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      fermer()
    }
    window.addEventListener('keydown', touche, true)
    return () => {
      window.removeEventListener('keydown', touche, true)
      avant?.focus?.()
    }
  }, [])
  // Tab boucle dans la fenêtre.
  const garderFocus = (e: ToucheReact) => {
    if (e.key !== 'Tab' || !ref.current) return
    const elements = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select, textarea, [tabindex="0"]')]
    if (!elements.length) return
    const premier = elements[0]
    const dernier = elements.at(-1)!
    if (e.shiftKey && (document.activeElement === premier || document.activeElement === ref.current)) {
      e.preventDefault()
      dernier.focus()
    } else if (!e.shiftKey && document.activeElement === dernier) {
      e.preventDefault()
      premier.focus()
    }
  }
  return (
    <div className="voile fs-voile" onMouseDown={(e) => e.target === e.currentTarget && onFermer()}>
      <div
        ref={ref}
        className={`fenetre etroite fs-fenetre ${classe}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-titre`}
        tabIndex={-1}
        onKeyDown={garderFocus}
      >
        <div className="haut">
          <div className="fs-titres">
            <h2 id={`${id}-titre`}>{titre}</h2>
            {sous ? <p className="discret">{sous}</p> : null}
          </div>
          <button type="button" className="bouton petit fantome icone" aria-label="Fermer" onClick={onFermer}>
            <X size={15} />
          </button>
        </div>
        {children}
        {pied ? <div className="fs-pied">{pied}</div> : null}
      </div>
    </div>
  )
}

const PARIS = 'Europe/Paris'
// « mardi 5 novembre à 19h07 », à l'heure de Paris.
export function dateLongue(iso: string) {
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))
  const p = parties(iso, PARIS)
  return `${jour} à ${p.heure}h${String(p.minute).padStart(2, '0')}`
}
export const jourParis = (t: number | string = Date.now()) => parties(t, PARIS).jour
export const heureLisible = (hhmm: string) => hhmm.replace(':', 'h').replace(/^0(\d)/, '$1')

// « TikTok », « TikTok et YouTube Shorts », « Instagram, TikTok et YouTube Shorts ».
export function enumerer(noms: string[]) {
  if (noms.length < 2) return noms.join('')
  return `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}`
}
