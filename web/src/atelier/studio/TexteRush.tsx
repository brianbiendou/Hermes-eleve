// Onglet « Texte » du rush : la transcription mot à mot, phrase par phrase. Un clic va au mot et le choisit,
// Maj+clic ou un glissé choisit un passage, Ctrl+clic ajoute un mot ; les mots retirés sont barrés.
import { useEffect, useEffectEvent, useMemo, useRef, type PointerEvent as PointerEventReact } from 'react'
import { indexMot } from './outils'
import { secondes, type MotRush } from './rush'
import { useTempsDerive, type Horloge } from './useLecteur'

const positionDe = (cible: EventTarget | null): number | null => {
  if (!(cible instanceof HTMLElement)) return null
  const v = cible.dataset.k
  return v == null ? null : Number(v)
}

// Une phrase par ligne : coupe après un point, ou sur un long silence.
function phrases(mots: MotRush[]) {
  const out: number[][] = []
  let courant: number[] = []
  mots.forEach((m, k) => {
    const precedent = mots[k - 1]
    if (courant.length && precedent && (/[.!?…]$/.test(precedent.mot) || m.debut - precedent.fin > 1.2)) {
      out.push(courant)
      courant = []
    }
    courant.push(k)
  })
  if (courant.length) out.push(courant)
  return out
}

export default function TexteRush({ mots, horloge, retires, choisis, onAller, onChoisir }: {
  mots: MotRush[]
  horloge: Horloge
  retires: ReadonlySet<number>
  choisis: ReadonlySet<number>
  onAller: (t: number) => void
  // `ajouter` : Ctrl+clic, le choix s'ajoute aux mots déjà choisis au lieu de les remplacer.
  onChoisir: (ids: number[], mode: 'remplacer' | 'ajouter' | 'basculer') => void
}) {
  const refDefil = useRef<HTMLDivElement>(null)
  const ancre = useRef<number | null>(null)
  const glisse = useRef<{ depart: number; bouge: boolean; ajout: boolean } | null>(null)
  const interaction = useRef(0)
  const blocs = useMemo(() => phrases(mots), [mots])
  const actif = useTempsDerive(horloge, (t) => indexMot(mots, t))
  const plage = (a: number, b: number) => {
    const [d, f] = a <= b ? [a, b] : [b, a]
    return mots.slice(d, f + 1).map((m) => m.i)
  }

  const contenu = useMemo(
    () =>
      blocs.map((b) => (
        <p key={b[0]} className="rush-phrase">
          <button type="button" className="rush-horo" data-t={mots[b[0]].debut} tabIndex={-1}>
            {secondes(mots[b[0]].debut)}
          </button>
          <span className="rush-phrase-mots">
            {b.map((k) => (
              <span key={k}>
                <span data-k={k} className={`rush-mot${choisis.has(mots[k].i) ? ' choisi' : ''}${retires.has(mots[k].i) ? ' retire' : ''}`}>
                  {mots[k].mot}
                </span>{' '}
              </span>
            ))}
          </span>
        </p>
      )),
    [blocs, mots, choisis, retires],
  )

  // Le mot dit à l'instant est marqué dans le DOM, sans redessiner la transcription.
  useEffect(() => {
    const boite = refDefil.current
    if (!boite) return
    boite.querySelector('[data-actif]')?.removeAttribute('data-actif')
    if (actif < 0) return
    const el = boite.querySelector<HTMLElement>(`[data-k="${actif}"]`)
    if (!el) return
    el.setAttribute('data-actif', '')
    if (Date.now() - interaction.current < 3000) return
    const haut = el.offsetTop
    if (haut < boite.scrollTop + 8 || haut > boite.scrollTop + boite.clientHeight - 40) boite.scrollTop = Math.max(0, haut - boite.clientHeight * 0.3)
  }, [actif, contenu])

  const debut = (e: PointerEventReact<HTMLDivElement>) => {
    interaction.current = Date.now()
    const k = positionDe(e.target)
    if (k == null || e.button !== 0) return
    e.preventDefault()
    if (e.shiftKey && ancre.current != null) {
      onChoisir(plage(ancre.current, k), 'remplacer')
      return
    }
    if (e.ctrlKey || e.metaKey) {
      ancre.current = k
      onChoisir([mots[k].i], 'basculer')
      return
    }
    ancre.current = k
    glisse.current = { depart: k, bouge: false, ajout: false }
    onChoisir([mots[k].i], 'remplacer')
  }
  const survol = (e: PointerEventReact<HTMLDivElement>) => {
    const g = glisse.current
    const k = positionDe(e.target)
    if (!g || k == null) return
    if (k !== g.depart) g.bouge = true
    if (g.bouge) onChoisir(plage(g.depart, k), 'remplacer')
  }
  const relacher = useEffectEvent(() => {
    const g = glisse.current
    glisse.current = null
    if (g && !g.bouge) onAller(mots[g.depart].debut)
  })
  useEffect(() => {
    const haut = () => relacher()
    window.addEventListener('pointerup', haut)
    return () => window.removeEventListener('pointerup', haut)
  }, [])

  if (!mots.length) return <p className="rush-vide-liste discret">Pas de transcription pour ce montage.</p>

  return (
    <div className="rush-texte">
      <p className="rush-astuce">Clique un mot pour y aller. Glisse ou Maj+clic pour un passage, Ctrl+clic pour ajouter un mot.</p>
      <div
        className="rush-texte-defil"
        ref={refDefil}
        onWheel={() => (interaction.current = Date.now())}
        onPointerDown={debut}
        onPointerOver={survol}
        onClick={(e) => {
          const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-t]') : null
          if (b) onAller(Number(b.dataset.t))
        }}
      >
        {contenu}
      </div>
    </div>
  )
}
