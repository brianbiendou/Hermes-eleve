import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle, Pause, Pencil, Play, RotateCcw, TriangleAlert, Volume2, VolumeX } from 'lucide-react'
import { memo, useEffect, useRef, useState, type PointerEvent as PointerEventReact } from 'react'
import type { Commentaire } from '../api'
import CalqueDessin, { OutilsDessin } from './CalqueDessin'
import type { Dessin } from './dessin'
import { formatPrecis, VITESSES } from './outils'
import { useTemps, useTempsDerive, type Horloge, type Lecteur } from './useLecteur'

// Taille de l'image affichée : la plus grande qui tient dans la scène en gardant le format de la vidéo.
function useTailleAjustee(ratio: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [boite, setBoite] = useState({ l: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBoite({ l: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const l = Math.max(0, Math.min(boite.l, boite.h * ratio))
  return { ref, largeur: Math.floor(l), hauteur: Math.floor(l / ratio) }
}

export function Scene({
  lecteur,
  src,
  ratioDefaut,
  dessin,
  surImage,
}: {
  lecteur: Lecteur
  src: string
  ratioDefaut: number
  dessin: Dessin
  surImage?: ReactNode // bouton posé en haut à droite de la vidéo (téléchargement)
}) {
  const ratio = lecteur.dimensions ? lecteur.dimensions.largeur / lecteur.dimensions.hauteur : ratioDefaut
  const { ref, largeur, hauteur } = useTailleAjustee(ratio)
  const surAncre = useTempsDerive(lecteur.horloge, (t) => dessin.ancre != null && Math.abs(t - dessin.ancre) < 0.04)
  const [essai, setEssai] = useState(0)

  return (
    <div className="st-scene">
      <div className="st-scene-zone" ref={ref}>
        <div
          className={`st-cadre${dessin.actif ? ' dessin' : ''}`}
          style={{ width: largeur, height: hauteur, ['--c' as string]: dessin.couleur }}
        >
          {surImage && !dessin.actif && <div className="st-sur-image">{surImage}</div>}
          <video
            key={`${src}#${essai}`}
            ref={lecteur.refVideo}
            src={src}
            preload="auto"
            playsInline
            onClick={lecteur.basculer}
            aria-label="Vidéo en revue"
          />
          <CalqueDessin
            dessin={dessin}
            largeur={largeur}
            hauteur={hauteur}
            visible={dessin.actif || surAncre}
            instant={lecteur.horloge.lire}
          />
          {lecteur.erreur ? (
            <div className="st-voile-video" role="alert">
              <TriangleAlert size={20} color="var(--alerte)" />
              <p>Impossible de lire cette version.</p>
              <p className="discret">Le fichier est peut-être encore en cours d’écriture par Claude.</p>
              <button type="button" className="bouton petit" onClick={() => setEssai((n) => n + 1)}>
                <RotateCcw size={13} /> Réessayer
              </button>
            </div>
          ) : (
            !lecteur.pret && (
              <div className="st-voile-video discret" aria-live="polite">
                <LoaderCircle size={18} className="st-tourne" /> Chargement de la vidéo…
              </div>
            )
          )}
        </div>
      </div>
    </div>
  )
}

function Chrono({ horloge, duree }: { horloge: Horloge; duree: number }) {
  const t = useTemps(horloge)
  return (
    <span className="st-chrono">
      <span>{formatPrecis(t)}</span>
      <span className="discret"> / {formatPrecis(duree)}</span>
    </span>
  )
}

// Repères des retours au-dessus de la barre ; mémorisés pour ne pas suivre la lecture image par image.
const Reperes = memo(function Reperes({
  commentaires,
  duree,
  onRepere,
}: {
  commentaires: Commentaire[]
  duree: number
  onRepere: (c: Commentaire) => void
}) {
  if (!duree) return <div className="st-reperes" />
  return (
    <div className="st-reperes">
      {commentaires.map((c) => {
        const etiquette = `${c.statut === 'resolu' ? 'Retour résolu' : 'Retour'} à ${formatPrecis(c.t)} : ${c.texte || c.filtre || 'dessin'}`
        return (
          <button
            key={c.id}
            type="button"
            className={`st-repere ${c.statut}`}
            style={{ left: `${Math.min(100, (c.t / duree) * 100)}%` }}
            aria-label={etiquette}
            title={etiquette}
            onClick={() => onRepere(c)}
          />
        )
      })}
    </div>
  )
})

function BarreTemps({
  horloge,
  duree,
  commentaires,
  onAller,
  onRepere,
}: {
  horloge: Horloge
  duree: number
  commentaires: Commentaire[]
  onAller: (t: number) => void
  onRepere: (c: Commentaire) => void
}) {
  const t = useTemps(horloge)
  const ref = useRef<HTMLDivElement>(null)
  const glisse = useRef(false)
  const [survol, setSurvol] = useState<number | null>(null)
  const fraction = (x: number) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r || !r.width) return 0
    return Math.min(1, Math.max(0, (x - r.left) / r.width))
  }
  const avance = duree ? Math.min(1, t / duree) : 0

  const debut = (e: PointerEventReact<HTMLDivElement>) => {
    if (e.button !== 0 || !duree) return
    e.currentTarget.setPointerCapture(e.pointerId)
    glisse.current = true
    onAller(fraction(e.clientX) * duree)
  }
  const mouvement = (e: PointerEventReact<HTMLDivElement>) => {
    const f = fraction(e.clientX)
    setSurvol(f)
    if (glisse.current) onAller(f * duree)
  }
  const fin = () => {
    glisse.current = false
  }

  return (
    <div className="st-barre">
      <Reperes commentaires={commentaires} duree={duree} onRepere={onRepere} />
      <div
        ref={ref}
        className="st-piste-zone"
        role="slider"
        tabIndex={0}
        aria-label="Position dans la vidéo (flèches pour avancer ou reculer)"
        aria-valuemin={0}
        aria-valuemax={Math.round(duree * 100) / 100}
        aria-valuenow={Math.round(t * 100) / 100}
        aria-valuetext={`${formatPrecis(t)} sur ${formatPrecis(duree)}`}
        onPointerDown={debut}
        onPointerMove={mouvement}
        onPointerUp={fin}
        onPointerCancel={fin}
        onPointerLeave={() => setSurvol(null)}
      >
        <div className="st-piste">
          {duree > 0 &&
            commentaires
              .filter((c) => c.fin != null && c.fin > c.t)
              .map((c) => (
                <span
                  key={c.id}
                  className={`st-plage ${c.statut}`}
                  style={{ left: `${(c.t / duree) * 100}%`, width: `${((c.fin! - c.t) / duree) * 100}%` }}
                />
              ))}
          <span className="st-lu" style={{ width: `${avance * 100}%` }} />
        </div>
        <span className="st-tete" style={{ left: `${avance * 100}%` }} />
        {survol != null && duree > 0 && (
          <span className="st-bulle" style={{ left: `${survol * 100}%` }}>
            {formatPrecis(survol * duree)}
          </span>
        )}
      </div>
    </div>
  )
}

export function Commandes({
  lecteur,
  commentaires,
  dessin,
  onBasculerDessin,
  onRepere,
}: {
  lecteur: Lecteur
  commentaires: Commentaire[]
  dessin: Dessin
  onBasculerDessin: () => void
  onRepere: (c: Commentaire) => void
}) {
  return (
    <div className="st-commandes">
      <BarreTemps horloge={lecteur.horloge} duree={lecteur.duree} commentaires={commentaires} onAller={lecteur.allerA} onRepere={onRepere} />
      <div className="st-commandes-rangee">
        <div className="rangee st-serre">
          <button
            type="button"
            className="bouton fantome icone st-lecture"
            onClick={lecteur.basculer}
            aria-label={lecteur.enLecture ? 'Pause (Espace)' : 'Lecture (Espace)'}
            title={lecteur.enLecture ? 'Pause (Espace)' : 'Lecture (Espace)'}
          >
            {lecteur.enLecture ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>
          <button type="button" className="bouton fantome icone" onClick={() => lecteur.image(-1)} aria-label="Image précédente (virgule)" title="Image précédente ( , )">
            <ChevronLeft size={16} />
          </button>
          <button type="button" className="bouton fantome icone" onClick={() => lecteur.image(1)} aria-label="Image suivante (point)" title="Image suivante ( . )">
            <ChevronRight size={16} />
          </button>
          <Chrono horloge={lecteur.horloge} duree={lecteur.duree} />
        </div>
        {dessin.actif ? (
          <OutilsDessin dessin={dessin} onTerminer={onBasculerDessin} />
        ) : (
          <div className="rangee st-serre">
            <div className="st-vitesses" role="group" aria-label="Vitesse de lecture">
              {VITESSES.map((v) => (
                <button key={v} type="button" aria-pressed={lecteur.vitesse === v} onClick={() => lecteur.changerVitesse(v)}>
                  {String(v).replace('.', ',')}x
                </button>
              ))}
            </div>
            <button
              type="button"
              className="bouton fantome icone"
              onClick={lecteur.basculerSon}
              aria-label={lecteur.muet ? 'Remettre le son (M)' : 'Couper le son (M)'}
              title={lecteur.muet ? 'Remettre le son (M)' : 'Couper le son (M)'}
            >
              {lecteur.muet ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button type="button" className="bouton petit st-bouton-dessin" aria-pressed={false} onClick={onBasculerDessin} title="Dessiner sur l’image (D)">
              <Pencil size={13} /> Dessiner <kbd>D</kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
