import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { LigneScript, ScriptPrepare } from './alignement'

type EtatLigne = 'lue' | 'courante' | 'suivante' | 'avenir'

const LignePrompteur = memo(function LignePrompteur({
  ligne,
  index,
  etat,
  pos,
  motAMot,
  onAller,
  refLigne,
}: {
  ligne: LigneScript
  index: number
  etat: EtatLigne
  pos: number // -1 hors ligne courante, pour ne pas redessiner les autres lignes à chaque mot
  motAMot: boolean
  onAller: (i: number) => void
  refLigne: (i: number, el: HTMLLIElement | null) => void
}) {
  const courante = etat === 'courante'
  return (
    <li
      ref={(el) => refLigne(index, el)}
      className="rc-ligne"
      data-etat={etat}
      aria-current={courante ? 'true' : undefined}
      onClick={() => onAller(index)}
      title={courante ? undefined : 'Aller à cette ligne'}
    >
      <span className="rc-num" aria-hidden="true">
        {String(index + 1).padStart(2, '0')}
      </span>
      <p className="rc-texte">
        {courante && motAMot
          ? ligne.jetons.map((j, i) => {
              const fin = j.premier + j.nb
              const etatMot = fin <= pos ? 'lu' : j.nb > 0 && j.premier <= pos ? 'courant' : undefined
              return (
                <Fragment key={i}>
                  {i > 0 && ' '}
                  <span className="rc-mot" data-etat={etatMot}>
                    {j.texte}
                  </span>
                </Fragment>
              )
            })
          : ligne.texte}
      </p>
    </li>
  )
})

export default function Prompteur({
  script,
  ligne,
  pos,
  motAMot,
  taille,
  onAller,
}: {
  script: ScriptPrepare
  ligne: number
  pos: number
  motAMot: boolean
  taille: number
  onAller: (ligne: number) => void
}) {
  const conteneur = useRef<HTMLDivElement>(null)
  const lignes = useRef<(HTMLLIElement | null)[]>([])
  const dejaPlace = useRef(false)
  const refLigne = useCallback((i: number, el: HTMLLIElement | null) => {
    lignes.current[i] = el
  }, [])

  // Garde le milieu de la ligne courante au tiers haut, là où le regard reste près de l'objectif.
  const placer = useCallback(
    (doux: boolean) => {
      const c = conteneur.current
      const el = lignes.current[ligne]
      if (!c || !el) return
      const cible = Math.max(0, el.offsetTop + el.offsetHeight / 2 - c.clientHeight / 3)
      const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      c.scrollTo({ top: cible, behavior: doux && !reduit ? 'smooth' : 'auto' })
    },
    [ligne],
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

  const finAtteinte = motAMot && script.mots.length > 0 && pos >= script.mots.length

  return (
    <div ref={conteneur} className="rc-prompteur" style={{ ['--taille' as string]: `${taille}px` }} aria-label="Téléprompteur">
      <div className="rc-espace-haut" aria-hidden="true" />
      <div className="rc-colonne">
        <ol className="rc-lignes">
          {script.lignes.map((l, i) => {
            const etat: EtatLigne = i < ligne ? 'lue' : i === ligne ? 'courante' : i === ligne + 1 ? 'suivante' : 'avenir'
            return (
              <LignePrompteur
                key={i}
                ligne={l}
                index={i}
                etat={etat}
                pos={etat === 'courante' ? pos : -1}
                motAMot={motAMot}
                onAller={onAller}
                refLigne={refLigne}
              />
            )
          })}
        </ol>
        <p className="rc-fin" data-atteinte={finAtteinte}>
          Fin du script
        </p>
      </div>
      <div className="rc-espace-bas" aria-hidden="true" />
    </div>
  )
}
