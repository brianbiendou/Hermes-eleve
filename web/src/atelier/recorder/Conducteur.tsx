import { Flag, MessageSquareQuote } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { formatDuree, type Projet } from '../api'
import type { Marqueur } from './pistes'

type Etape = Projet['etapes'][number]
type EtatEtape = 'faite' | 'courante' | 'suivante' | 'avenir'

const EtapeConducteur = memo(function EtapeConducteur({
  etape,
  index,
  etat,
  repere,
  onAller,
  refEtape,
}: {
  etape: Etape
  index: number
  etat: EtatEtape
  repere: number | undefined // seconde du dernier repère posé sur cette étape
  onAller: (i: number) => void
  refEtape: (i: number, el: HTMLLIElement | null) => void
}) {
  const courante = etat === 'courante'
  return (
    <li ref={(el) => refEtape(index, el)} className="rc-etape" data-etat={etat} aria-current={courante ? 'step' : undefined}>
      <button
        type="button"
        className="rc-etape-tete"
        onClick={() => onAller(index)}
        title={courante ? undefined : 'Aller à cette étape, sans poser de repère'}
      >
        <span className="rc-etape-num" aria-hidden="true">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="rc-etape-titre">{etape.titre}</span>
        {repere !== undefined && (
          <span className="rc-etape-repere" title="Repère posé à ce moment de la prise">
            <Flag size={11} aria-hidden="true" />
            <span className="rc-chrono">{formatDuree(repere)}</span>
          </span>
        )}
      </button>
      {etape.points.length > 0 && (
        <ul className="rc-etape-points">
          {etape.points.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
    </li>
  )
})

// Conducteur du mode atelier : les étapes du script, l'étape en cours mise en avant,
// les suivantes visibles dessous. Pas de texte à lire mot à mot, des points à dérouler.
export default memo(function Conducteur({
  etapes,
  lignes,
  courante,
  taille,
  reperes,
  onAller,
  slug,
}: {
  etapes: Etape[]
  lignes: string[] // « Texte à dire » du script : l'intro, affichée en petit au-dessus
  courante: number
  taille: number
  reperes: Marqueur[]
  onAller: (i: number) => void
  slug: string
}) {
  const conteneur = useRef<HTMLDivElement>(null)
  const elements = useRef<(HTMLLIElement | null)[]>([])
  const dejaPlace = useRef(false)
  const refEtape = useCallback((i: number, el: HTMLLIElement | null) => {
    elements.current[i] = el
  }, [])

  // Dernier repère de chaque étape (numérotées à partir de 1 dans les repères).
  const reperesParEtape = useMemo(() => {
    const m = new Map<number, number>()
    for (const r of reperes) m.set(r.etape - 1, r.t)
    return m
  }, [reperes])

  // Haut de l'étape courante vers le cinquième de la hauteur : les suivantes restent visibles dessous.
  // Sur la première étape, on reste en haut pour garder l'encadré « À dire » en entier.
  const placer = useCallback(
    (doux: boolean) => {
      const c = conteneur.current
      const el = elements.current[courante]
      if (!c || !el) return
      const cible = courante === 0 ? 0 : Math.max(0, el.offsetTop - c.clientHeight * 0.2)
      const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      c.scrollTo({ top: cible, behavior: doux && !reduit ? 'smooth' : 'auto' })
    },
    [courante],
  )

  useLayoutEffect(() => {
    placer(dejaPlace.current)
    dejaPlace.current = true
  }, [placer])

  // Taille du texte ou de la fenêtre modifiée : on replace sans animation.
  const placerRef = useRef(placer)
  useEffect(() => {
    placerRef.current = placer
  })
  useLayoutEffect(() => {
    placerRef.current(false)
  }, [taille])
  useEffect(() => {
    const c = conteneur.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const obs = new ResizeObserver(() => placerRef.current(false))
    obs.observe(c)
    return () => obs.disconnect()
  }, [])

  return (
    <div ref={conteneur} className="rc-conducteur" style={{ ['--taille' as string]: `${taille}px` }}>
      <div className="rc-conducteur-colonne">
        {lignes.length > 0 && (
          <section className="rc-a-dire" aria-labelledby="rc-a-dire-titre">
            <h2 id="rc-a-dire-titre" className="rc-a-dire-titre">
              <MessageSquareQuote size={13} aria-hidden="true" /> À dire
            </h2>
            {lignes.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
          </section>
        )}

        {etapes.length > 0 ? (
          <>
            <ol className="rc-etapes" aria-label="Étapes du conducteur">
              {etapes.map((e, i) => (
                <EtapeConducteur
                  key={i}
                  etape={e}
                  index={i}
                  etat={i < courante ? 'faite' : i === courante ? 'courante' : i === courante + 1 ? 'suivante' : 'avenir'}
                  repere={reperesParEtape.get(i)}
                  onAller={onAller}
                  refEtape={refEtape}
                />
              ))}
            </ol>
            <p className="rc-fin" data-atteinte={courante >= etapes.length - 1}>
              Fin du conducteur
            </p>
          </>
        ) : (
          <div className="rc-conducteur-vide">
            <b>Ce script n’a pas de conducteur</b>
            <p>
              Ajoute une section « Conducteur » dans le <a href={`#/contenu/projets/${encodeURIComponent(slug)}/script`}>script</a> : une étape par ligne
              numérotée, ses points en dessous. Tu peux aussi filmer librement.
            </p>
          </div>
        )}
      </div>
      <div className="rc-conducteur-bas" aria-hidden="true" />
    </div>
  )
})
