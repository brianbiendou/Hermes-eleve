import { useEffect, useRef, useState } from 'react'
import { compact, nombre } from '../../components/commun'

const HAUT = 190
const MARGE = { haut: 12, droite: 8, bas: 26, gauche: 44 }
const jourMois = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dateLongue = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const date = (j: string) => new Date(`${j}T12:00:00Z`)

// Un seul indicateur par graphique, jamais deux échelles : barres fines aux bouts arrondis, survol par barre.
export default function Histogramme({ titre, sousTitre, points, unite }: {
  titre: string
  sousTitre?: string
  points: { date: string; valeur: number }[]
  unite: string
}) {
  const boite = useRef<HTMLDivElement>(null)
  const [largeur, setLargeur] = useState(600)
  const [survol, setSurvol] = useState<number | null>(null)

  useEffect(() => {
    const r = new ResizeObserver(([e]) => setLargeur(Math.max(260, e.contentRect.width)))
    if (boite.current) r.observe(boite.current)
    return () => r.disconnect()
  }, [])

  const max = Math.max(1, ...points.map((p) => p.valeur))
  // Graduations rondes : 1, 2 ou 5 fois une puissance de dix.
  const pas = (() => {
    const brut = max / 3
    const p = 10 ** Math.floor(Math.log10(brut))
    return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= brut) ?? p * 10
  })()
  const sommet = Math.ceil(max / pas) * pas
  const graduations = Array.from({ length: Math.round(sommet / pas) + 1 }, (_, i) => i * pas)
  const l = largeur - MARGE.gauche - MARGE.droite
  const h = HAUT - MARGE.haut - MARGE.bas
  const colonne = l / Math.max(points.length, 1)
  const barre = Math.max(3, Math.min(22, colonne - 2))
  const y = (v: number) => MARGE.haut + h - (v / sommet) * h

  return (
    <figure className="histogramme carte">
      <figcaption>
        <b>{titre}</b>
        {sousTitre ? <small>{sousTitre}</small> : null}
      </figcaption>
      <div className="histogramme-zone" ref={boite} onPointerLeave={() => setSurvol(null)}>
        <svg width={largeur} height={HAUT} role="img" aria-label={`${titre}, ${points.length} jours`}>
          {graduations.map((g) => (
            <g key={g}>
              <line x1={MARGE.gauche} x2={largeur - MARGE.droite} y1={y(g)} y2={y(g)} className="grille-ligne" />
              <text x={MARGE.gauche - 8} y={y(g) + 4} textAnchor="end" className="axe">{compact(g)}</text>
            </g>
          ))}
          {points.map((p, i) => {
            const x = MARGE.gauche + i * colonne + (colonne - barre) / 2
            const haut = Math.max(1, y(0) - y(p.valeur))
            const r = Math.min(4, barre / 2, haut)
            const y0 = y(0)
            // Seul le bout de la barre est arrondi ; elle reste posée à plat sur la ligne de base.
            const d = `M${x},${y0} V${y0 - haut + r} Q${x},${y0 - haut} ${x + r},${y0 - haut} H${x + barre - r} Q${x + barre},${y0 - haut} ${x + barre},${y0 - haut + r} V${y0} Z`
            return (
              <g key={p.date} onPointerEnter={() => setSurvol(i)}>
                <rect x={MARGE.gauche + i * colonne} y={MARGE.haut} width={colonne} height={h} fill="transparent" />
                {p.valeur > 0 ? <path d={d} className={survol === i ? 'barre-donnee active' : 'barre-donnee'} /> : null}
              </g>
            )
          })}
          {points.map((p, i) => (i % 7 === points.length % 7 || i === points.length - 1 ? (
            <text key={p.date} x={MARGE.gauche + i * colonne + colonne / 2} y={HAUT - 6} textAnchor="middle" className="axe">{jourMois.format(date(p.date))}</text>
          ) : null))}
        </svg>
        {survol !== null && points[survol] ? (
          <div className="infobulle" style={{ left: Math.min(largeur - 170, Math.max(0, MARGE.gauche + survol * colonne + colonne / 2 - 80)) }}>
            <b>{nombre(points[survol].valeur)}</b> {unite}
            <small>{dateLongue.format(date(points[survol].date))}</small>
          </div>
        ) : null}
      </div>
      <details className="tableau-chiffres">
        <summary>Voir les chiffres jour par jour</summary>
        <table>
          <tbody>
            {points.map((p) => (
              <tr key={p.date}><td>{dateLongue.format(date(p.date))}</td><td>{nombre(p.valeur)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
