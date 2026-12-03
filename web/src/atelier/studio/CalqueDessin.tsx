import { Check, Eraser, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useRef, type PointerEvent as PointerEventReact } from 'react'
import { COULEURS, EPAISSEURS, tracer, type Dessin, type Point, type Trait } from './dessin'

const borner = (x: number) => Math.min(1, Math.max(0, x))

// Canvas transparent posé exactement sur l'image affichée.
export default function CalqueDessin({
  dessin,
  largeur,
  hauteur,
  visible,
  instant,
}: {
  dessin: Dessin
  largeur: number
  hauteur: number
  visible: boolean
  instant: () => number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const enCours = useRef<Trait | null>(null)
  const ratio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1

  const redessiner = useCallback(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, largeur, hauteur)
    const liste = enCours.current ? [...dessin.traits, enCours.current] : dessin.traits
    tracer(ctx, liste, largeur, hauteur)
  }, [dessin.traits, largeur, hauteur, ratio])

  useEffect(redessiner, [redessiner])

  const point = (x: number, y: number): Point => {
    const r = ref.current!.getBoundingClientRect()
    return [borner((x - r.left) / r.width), borner((y - r.top) / r.height)]
  }

  const debut = (e: PointerEventReact<HTMLCanvasElement>) => {
    if (!dessin.actif || e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    enCours.current = { couleur: dessin.couleur, epaisseur: dessin.epaisseur, points: [point(e.clientX, e.clientY)] }
    redessiner()
  }
  const mouvement = (e: PointerEventReact<HTMLCanvasElement>) => {
    const t = enCours.current
    if (!t) return
    const natifs = e.nativeEvent.getCoalescedEvents?.() ?? []
    const evenements = natifs.length ? natifs : [e.nativeEvent]
    for (const ev of evenements) {
      const p = point(ev.clientX, ev.clientY)
      const [px, py] = t.points[t.points.length - 1]
      // Moins d'un demi-pixel d'écart : point inutile.
      if (Math.abs(p[0] - px) * largeur < 0.5 && Math.abs(p[1] - py) * hauteur < 0.5) continue
      t.points.push(p)
    }
    redessiner()
  }
  const fin = () => {
    const t = enCours.current
    if (!t) return
    enCours.current = null
    dessin.ajouter(t, instant())
  }

  return (
    <canvas
      ref={ref}
      className={`st-calque${dessin.actif ? ' actif' : ''}`}
      width={Math.max(1, Math.round(largeur * ratio))}
      height={Math.max(1, Math.round(hauteur * ratio))}
      style={{ width: largeur, height: hauteur, opacity: visible ? 1 : 0 }}
      aria-label={dessin.actif ? 'Zone de dessin sur l’image' : undefined}
      aria-hidden={!dessin.actif}
      onPointerDown={debut}
      onPointerMove={mouvement}
      onPointerUp={fin}
      onPointerCancel={fin}
      onLostPointerCapture={fin}
    />
  )
}

// Barre d'outils flottante du mode Dessin.
export function OutilsDessin({ dessin, onTerminer }: { dessin: Dessin; onTerminer: () => void }) {
  return (
    <div className="st-outils-dessin" role="toolbar" aria-label="Outils de dessin">
      <div className="groupe" role="group" aria-label="Couleur">
        {COULEURS.map((c) => (
          <button
            key={c.valeur}
            type="button"
            className="st-pastille"
            style={{ ['--c' as string]: c.valeur }}
            aria-label={c.nom}
            aria-pressed={dessin.couleur === c.valeur}
            title={c.nom}
            onClick={() => dessin.setCouleur(c.valeur)}
          />
        ))}
      </div>
      <span className="separateur" aria-hidden />
      <div className="groupe" role="group" aria-label="Épaisseur">
        {EPAISSEURS.map((e, i) => (
          <button
            key={e.valeur}
            type="button"
            className="st-epaisseur"
            aria-label={`Trait ${e.nom.toLowerCase()}`}
            aria-pressed={dessin.epaisseur === e.valeur}
            title={e.nom}
            onClick={() => dessin.setEpaisseur(e.valeur)}
          >
            <span style={{ width: 4 + i * 4, height: 4 + i * 4 }} />
          </button>
        ))}
      </div>
      <span className="separateur" aria-hidden />
      <button type="button" className="bouton petit fantome" disabled={!dessin.traits.length} onClick={dessin.annuler} title="Annuler le dernier trait (Ctrl+Z)">
        <Undo2 size={14} /> Annuler
      </button>
      <button type="button" className="bouton petit fantome icone" disabled={!dessin.traits.length} onClick={dessin.effacer} aria-label="Tout effacer" title="Tout effacer">
        <Eraser size={14} />
      </button>
      <button type="button" className="bouton petit st-bouton-dessin" aria-pressed onClick={onTerminer} title="Terminer le dessin (D ou Échap)">
        <Check size={14} /> Terminer
      </button>
    </div>
  )
}
