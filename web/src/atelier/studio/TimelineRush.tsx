// La timeline du rush : une règle des secondes, une piste par sorte d'éléments (Vidéo en vignettes, Motion, Texte,
// Bruits, Musique en forme d'onde) et une tête de lecture qui suit la vidéo sans redessiner toute la timeline.
import { AudioWaveform, Film, Lock, Music, Sparkles, Type, type LucideIcon } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PointerEventReact } from 'react'
import { PISTES, pluriel, secondes, urlMedia, urlSource, type ElementRush, type PisteRush, type Rush } from './rush'
import { picsParDefaut, usePics, useVignettes } from './rushMedia'
import { useTempsDerive, type Horloge } from './useLecteur'

export const NOMS_PISTES: Record<PisteRush, { nom: string; icone: LucideIcon }> = {
  video: { nom: 'Vidéo', icone: Film },
  motion: { nom: 'Motion', icone: Sparkles },
  texte: { nom: 'Texte', icone: Type },
  bruits: { nom: 'Bruits', icone: AudioWaveform },
  musique: { nom: 'Musique', icone: Music },
}

const PAS_REGLE = [0.5, 1, 2, 5, 10, 15, 30, 60]

// Le survol dit ce qu'est l'élément, quand il passe, et pourquoi il ne se retire pas.
function bulle(e: ElementRush, retire: boolean) {
  const lignes = [`${e.label} · ${secondes(e.debut)} à ${secondes(e.fin)}`]
  if (!e.retirable) lignes.push(`Ne peut pas être retiré${e.raison ? ` : ${e.raison}` : ''}`)
  else if (retire) lignes.push('Retiré : clique puis « Remettre » pour le garder')
  else if (e.raison) lignes.push(e.raison)
  return lignes.join('\n')
}

function Onde({ e, slug, largeurPx }: { e: ElementRush; slug: string; largeurPx: number }) {
  const nombre = Math.max(8, Math.min(240, Math.round(largeurPx / 5)))
  const lus = usePics(e.source ? urlSource(slug, e.source) : null, nombre)
  const pics = useMemo(() => lus ?? picsParDefaut(e.id, nombre), [lus, e.id, nombre])
  return (
    <svg className="rush-onde" viewBox={`0 0 ${nombre} 100`} preserveAspectRatio="none" aria-hidden="true">
      {pics.map((p, k) => {
        const h = Math.max(8, p * 84)
        return <rect key={k} x={k + 0.35} y={50 - h / 2} width={0.3} height={h} rx={0.15} />
      })}
    </svg>
  )
}

const Bloc = memo(function Bloc({ e, slug, piste, duree, actif, choisi, retire, largeurPx, onClic }: {
  e: ElementRush
  slug: string
  piste: PisteRush
  duree: number
  actif: boolean
  choisi: boolean
  retire: boolean
  largeurPx: number
  onClic: (e: ElementRush, ajouter: boolean) => void
}) {
  const gauche = (e.debut / duree) * 100
  const largeur = (Math.max(e.fin - e.debut, 0) / duree) * 100
  const classes = ['rush-el', `rush-el-${piste}`, actif && 'actif', choisi && 'choisi', retire && 'retire', !e.retirable && 'fige'].filter(Boolean).join(' ')
  const px = (largeur / 100) * largeurPx
  return (
    <button
      type="button"
      className={classes}
      style={{ left: `${gauche}%`, width: `${largeur}%` }}
      data-id={e.id}
      title={bulle(e, retire)}
      aria-pressed={choisi}
      aria-label={`${NOMS_PISTES[piste].nom} : ${e.label}, ${secondes(e.debut)}${retire ? ', retiré' : ''}${e.retirable ? '' : ', non retirable'}`}
      onClick={(ev) => onClic(e, ev.shiftKey || ev.ctrlKey || ev.metaKey)}
    >
      {piste === 'musique' ? <Onde e={e} slug={slug} largeurPx={px} /> : null}
      {/* Sur la piste Vidéo, le nom ne cache pas les vignettes des plans courts. */}
      {piste !== 'bruits' && piste !== 'musique' && px > (piste === 'video' ? 110 : 18) ? (
        <span className="rush-el-nom">
          {!e.retirable && px > 44 ? <Lock size={10} aria-hidden="true" /> : null}
          {e.label}
        </span>
      ) : null}
    </button>
  )
})

export default function TimelineRush({ slug, rush, horloge, choisis, retires, onAller, onClic, compacte, apercu }: {
  slug: string
  rush: Rush
  horloge: Horloge
  choisis: ReadonlySet<string>
  retires: ReadonlySet<string>
  onAller: (t: number) => void
  onClic: (e: ElementRush, ajouter: boolean) => void
  // Téléphone : plus de place par seconde, la timeline défile à l'horizontale.
  compacte: boolean
  // Le lecteur montre l'aperçu : ses temps ne sont plus ceux de la timeline, la tête de lecture s'efface.
  apercu: boolean
}) {
  const duree = rush.duree || 1
  const refDefil = useRef<HTMLDivElement>(null)
  const refZone = useRef<HTMLDivElement>(null)
  const refTete = useRef<HTMLDivElement>(null)
  const [dispo, setDispo] = useState(0)
  const glisse = useRef(false)

  // Largeur offerte à la zone des pistes (sans la colonne des noms).
  useLayoutEffect(() => {
    const el = refDefil.current
    if (!el) return
    const mesurer = () => setDispo(el.clientWidth)
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  const colonne = compacte ? 88 : 92
  const pxMin = compacte ? 46 : 22
  const largeurPx = Math.max(dispo - colonne - 12, duree * pxMin, 120)
  const pxParS = largeurPx / duree
  const pas = PAS_REGLE.find((p) => p * pxParS >= 44) ?? 60
  const reperes = useMemo(() => Array.from({ length: Math.floor(duree / pas + 1e-6) + 1 }, (_, k) => k * pas), [duree, pas])

  // Pellicule de la piste Vidéo : une vignette tous les ~26 px, 40 au plus (décodées une à une).
  const nbVignettes = Math.max(6, Math.min(40, Math.round(largeurPx / 26)))
  const vignettes = useVignettes(urlMedia(rush.video), duree, dispo ? nbVignettes : 0)

  // Éléments sous la tête de lecture : la timeline ne se redessine que quand ils changent.
  const cleActifs = useTempsDerive(horloge, (t) =>
    PISTES.flatMap((p) => rush.pistes[p].filter((e) => e.debut <= t && t < e.fin).map((e) => e.id)).join('|'),
  )
  const actifs = useMemo(() => new Set(cleActifs.split('|')), [cleActifs])

  // Tête de lecture : placée directement dans le DOM à chaque image, et gardée en vue pendant la lecture.
  useEffect(() => {
    const placer = () => {
      const t = horloge.lire()
      const tete = refTete.current
      if (tete) tete.style.left = `${Math.min(100, Math.max(0, (t / duree) * 100))}%`
      const defil = refDefil.current
      if (!defil || glisse.current || defil.scrollWidth <= defil.clientWidth + 2) return
      const x = colonne + (t / duree) * largeurPx
      const vue = defil.clientWidth - colonne
      if (x < defil.scrollLeft + colonne + 8 || x > defil.scrollLeft + defil.clientWidth - 24) defil.scrollLeft = Math.max(0, x - colonne - vue * 0.3)
    }
    placer()
    return horloge.abonner(placer)
  }, [horloge, duree, colonne, largeurPx])

  const tempsDe = (clientX: number) => {
    const z = refZone.current
    if (!z) return 0
    const r = z.getBoundingClientRect()
    return Math.min(duree, Math.max(0, ((clientX - r.left) / r.width) * duree))
  }
  // Un clic ou un glissé sur la règle ou sur le fond d'une piste déplace la lecture.
  const surAppui = (ev: PointerEventReact<HTMLDivElement>) => {
    if (ev.button !== 0 || (ev.target instanceof Element && ev.target.closest('.rush-el'))) return
    glisse.current = true
    ev.currentTarget.setPointerCapture(ev.pointerId)
    onAller(tempsDe(ev.clientX))
  }
  const surGlisse = (ev: PointerEventReact<HTMLDivElement>) => {
    if (glisse.current) onAller(tempsDe(ev.clientX))
  }
  const surRelache = () => {
    glisse.current = false
  }

  return (
    <div className={`rush-timeline${apercu ? ' apercu' : ''}`} ref={refDefil} style={{ ['--noms' as string]: `${colonne}px` }}>
      <div className="rush-tl-grille" style={{ width: colonne + largeurPx + 12 }}>
        <div className="rush-tl-noms" aria-hidden="true">
          <span className="rush-tl-coin" />
          {PISTES.map((p) => {
            const I = NOMS_PISTES[p].icone
            return (
              <span key={p} className="rush-tl-nom">
                <I size={14} /> {NOMS_PISTES[p].nom}
              </span>
            )
          })}
        </div>
        <div
          className="rush-tl-zone"
          ref={refZone}
          style={{ width: largeurPx }}
          onPointerDown={surAppui}
          onPointerMove={surGlisse}
          onPointerUp={surRelache}
          onPointerCancel={surRelache}
        >
          <div className="rush-regle" aria-hidden="true">
            {reperes.map((s) => (
              <span key={s} className="rush-repere" style={{ left: `${(s / duree) * 100}%` }}>
                {Number.isInteger(s) ? `${s}s` : `${String(s).replace('.', ',')}s`}
              </span>
            ))}
          </div>
          {PISTES.map((p) => (
            <div key={p} className={`rush-piste rush-piste-${p}`} role="group" aria-label={`Piste ${NOMS_PISTES[p].nom}, ${pluriel(rush.pistes[p].length, 'élément', 'éléments')}`}>
              {p === 'video' ? (
                <div className="rush-pellicule" aria-hidden="true">
                  {vignettes.map((src, k) => (src ? <img key={k} src={src} alt="" /> : <span key={k} />))}
                </div>
              ) : null}
              {rush.pistes[p].map((e) => (
                <Bloc
                  key={e.id}
                  e={e}
                  slug={slug}
                  piste={p}
                  duree={duree}
                  actif={actifs.has(e.id)}
                  choisi={choisis.has(e.id)}
                  retire={retires.has(e.id)}
                  largeurPx={largeurPx}
                  onClic={onClic}
                />
              ))}
            </div>
          ))}
          <div className="rush-tete-lecture" ref={refTete} aria-hidden="true">
            <span />
          </div>
        </div>
      </div>
    </div>
  )
}
