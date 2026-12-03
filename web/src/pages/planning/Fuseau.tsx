import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { decalageLibelle } from '../../temps'

const COURANTS: { id: string; nom: string }[] = [
  { id: 'Europe/Paris', nom: 'Paris' },
  { id: 'UTC', nom: 'UTC' },
  { id: 'Europe/London', nom: 'Londres' },
  { id: 'America/New_York', nom: 'New York' },
  { id: 'America/Los_Angeles', nom: 'Los Angeles' },
  { id: 'America/Sao_Paulo', nom: 'São Paulo' },
  { id: 'Africa/Douala', nom: 'Douala' },
  { id: 'Africa/Abidjan', nom: 'Abidjan' },
  { id: 'Asia/Dubai', nom: 'Dubaï' },
  { id: 'Asia/Bangkok', nom: 'Bangkok' },
  { id: 'Asia/Tokyo', nom: 'Tokyo' },
  { id: 'Australia/Sydney', nom: 'Sydney' },
]

let tousLesFuseaux: string[] | null = null
const listeComplete = () => (tousLesFuseaux ??= Intl.supportedValuesOf('timeZone'))

const nomDe = (id: string) => COURANTS.find((c) => c.id === id)?.nom ?? id.split('/').pop()!.replace(/_/g, ' ')

export default function Fuseau({ valeur, onChange }: { valeur: string; onChange: (f: string) => void }) {
  const [ouvert, setOuvert] = useState(false)
  const [recherche, setRecherche] = useState<string | null>(null)
  const boite = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!ouvert) return
    const fermer = (e: MouseEvent) => {
      if (!boite.current?.contains(e.target as Node)) setOuvert(false)
    }
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false)
    document.addEventListener('mousedown', fermer)
    document.addEventListener('keydown', echap)
    return () => {
      document.removeEventListener('mousedown', fermer)
      document.removeEventListener('keydown', echap)
    }
  }, [ouvert])

  const choisir = (id: string) => {
    onChange(id)
    setOuvert(false)
    setRecherche(null)
  }
  const trouves = recherche ? listeComplete().filter((t) => t.toLowerCase().includes(recherche.toLowerCase())).slice(0, 40) : []

  return (
    <div className="fuseau" ref={boite}>
      <button type="button" className="bouton choix-fuseau" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        {nomDe(valeur)} ({decalageLibelle(valeur)})
        <ChevronDown size={16} />
      </button>
      {ouvert ? (
        <div className="menu" role="listbox">
          {COURANTS.map((c) => (
            <button key={c.id} type="button" role="option" aria-selected={c.id === valeur} onClick={() => choisir(c.id)}>
              {c.nom} <small>({decalageLibelle(c.id)})</small>
              {c.id === valeur ? <Check size={16} /> : null}
            </button>
          ))}
          <div className="menu-separateur" />
          {recherche === null ? (
            <button type="button" onClick={() => setRecherche('')}>Autre fuseau…</button>
          ) : (
            <>
              <input autoFocus className="champ" placeholder="Ville ou fuseau, ex. Montreal" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
              {trouves.map((t) => (
                <button key={t} type="button" role="option" aria-selected={t === valeur} onClick={() => choisir(t)}>
                  {t.replace(/_/g, ' ')} <small>({decalageLibelle(t)})</small>
                </button>
              ))}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
