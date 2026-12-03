import { Captions, Copy, LoaderCircle, MessageSquarePlus, TriangleAlert } from 'lucide-react'
import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState, type MouseEvent as MouseEventReact, type PointerEvent as PointerEventReact } from 'react'
import { api, formatDuree, type Commentaire, type Mot, type Version } from '../api'
import { copier } from '../components/commun'
import { useChangements, useEtat } from '../etat'
import type { Passage } from './Compositeur'
import { formatPrecis, indexMot, lireMots, paragraphes } from './outils'
import { useTempsDerive, type Horloge } from './useLecteur'

type Plage = readonly [number, number]
const ordonner = (a: number, b: number): Plage => (a <= b ? [a, b] : [b, a])
const indiceDe = (cible: EventTarget | null): number | null => {
  if (!(cible instanceof HTMLElement)) return null
  const v = cible.dataset.i
  return v == null ? null : Number(v)
}
const mouvementReduit = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

type Chargement = { etat: 'chargement' } | { etat: 'pret'; mots: Mot[] } | { etat: 'erreur'; message: string }

function useMots(chemin: string | null) {
  const [rev, setRev] = useState(0)
  const [res, setRes] = useState<Chargement>({ etat: 'chargement' })
  useChangements((chemins) => {
    if (chemin && chemins.includes(chemin)) setRev((r) => r + 1)
  })
  useEffect(() => {
    if (!chemin) return
    let annule = false
    api
      .json<unknown>(chemin)
      .then((brut) => {
        if (annule) return
        if (brut === null) setRes({ etat: 'erreur', message: 'Le fichier de transcription est introuvable.' })
        else setRes({ etat: 'pret', mots: lireMots(brut) })
      })
      .catch(() => {
        if (!annule) setRes({ etat: 'erreur', message: 'Le fichier de transcription est illisible (JSON invalide).' })
      })
    return () => {
      annule = true
    }
  }, [chemin, rev])
  return res
}

export default function Transcription({
  version,
  horloge,
  commentaires,
  visible,
  onAller,
  onCommenter,
}: {
  version: Version
  horloge: Horloge
  commentaires: Commentaire[]
  visible: boolean
  onAller: (t: number) => void
  onCommenter: (p: Passage) => void
}) {
  const chargement = useMots(version.mots)

  if (!version.mots) {
    return (
      <div className="st-vide-panneau">
        <Captions size={20} color="var(--texte-2)" />
        <h3>Pas encore de transcription</h3>
        <p className="discret">
          Claude la génère pendant le montage ({version.nom}.mots.json). Elle apparaîtra ici toute seule, mot à mot, synchronisée avec la vidéo.
        </p>
      </div>
    )
  }
  if (chargement.etat === 'chargement') {
    return (
      <div className="st-vide-panneau discret">
        <LoaderCircle size={18} className="st-tourne" /> Chargement de la transcription…
      </div>
    )
  }
  if (chargement.etat === 'erreur') {
    return (
      <div className="st-vide-panneau" role="alert">
        <TriangleAlert size={20} color="var(--alerte)" />
        <p>{chargement.message}</p>
        <p className="discret mono">{version.mots}</p>
      </div>
    )
  }
  if (!chargement.mots.length) {
    return (
      <div className="st-vide-panneau">
        <Captions size={20} color="var(--texte-2)" />
        <p className="discret">La transcription de {version.nom} est vide.</p>
      </div>
    )
  }
  return <Mots mots={chargement.mots} horloge={horloge} commentaires={commentaires} visible={visible} onAller={onAller} onCommenter={onCommenter} />
}

function Mots({
  mots,
  horloge,
  commentaires,
  visible,
  onAller,
  onCommenter,
}: {
  mots: Mot[]
  horloge: Horloge
  commentaires: Commentaire[]
  visible: boolean
  onAller: (t: number) => void
  onCommenter: (p: Passage) => void
}) {
  const { toast } = useEtat()
  const [sel, setSel] = useState<Plage | null>(null)
  const ancre = useRef<number | null>(null)
  const glisse = useRef<{ depart: number; bouge: boolean } | null>(null)
  const interaction = useRef(0)
  const refDefil = useRef<HTMLDivElement>(null)
  const actif = useTempsDerive(horloge, (t) => indexMot(mots, t))

  const blocs = useMemo(() => paragraphes(mots), [mots])
  // Mots déjà visés par un retour ouvert : soulignés.
  const commentes = useMemo(() => {
    const marque = new Uint8Array(mots.length)
    for (const c of commentaires) {
      if (c.statut !== 'ouvert' || c.fin == null) continue
      for (let i = 0; i < mots.length; i++) if (mots[i].debut >= c.t - 0.02 && mots[i].fin <= c.fin + 0.02) marque[i] = 1
    }
    return marque
  }, [mots, commentaires])

  // Le rendu des mots ne dépend pas de la position de lecture : le mot courant est marqué directement dans le DOM.
  const contenu = useMemo(
    () =>
      blocs.map((b) => (
        <p key={b[0]} className="st-paragraphe">
          <button type="button" className="st-horo-para" data-t={mots[b[0]].debut} aria-label={`Aller à ${formatDuree(mots[b[0]].debut)}`}>
            {formatDuree(mots[b[0]].debut)}
          </button>
          {b.map((i) => (
            <Fragment key={i}>
              <span data-i={i} className={`st-mot${sel && i >= sel[0] && i <= sel[1] ? ' choisi' : ''}${commentes[i] ? ' commente' : ''}`}>
                {mots[i].mot}
              </span>{' '}
            </Fragment>
          ))}
        </p>
      )),
    [blocs, mots, sel, commentes],
  )

  useEffect(() => {
    const boite = refDefil.current
    if (!boite) return
    boite.querySelector('[data-actif]')?.removeAttribute('data-actif')
    if (actif < 0) return
    const el = boite.querySelector<HTMLElement>(`[data-i="${actif}"]`)
    if (!el) return
    el.setAttribute('data-actif', '')
    // Défilement doux, sauf si tu viens de faire défiler ou de cliquer toi-même.
    if (!visible || Date.now() - interaction.current < 3000) return
    const haut = el.offsetTop
    const h = boite.clientHeight
    if (haut < boite.scrollTop + h * 0.2 || haut > boite.scrollTop + h * 0.7) {
      boite.scrollTo({ top: Math.max(0, haut - h * 0.35), behavior: mouvementReduit() ? 'auto' : 'smooth' })
    }
  }, [actif, contenu, visible])

  const noterInteraction = () => {
    interaction.current = Date.now()
  }

  const debut = (e: PointerEventReact<HTMLDivElement>) => {
    noterInteraction()
    const i = indiceDe(e.target)
    if (i == null || e.button !== 0) return
    if (e.shiftKey && ancre.current != null) {
      setSel(ordonner(ancre.current, i))
      return
    }
    ancre.current = i
    glisse.current = { depart: i, bouge: false }
  }
  const survol = (e: PointerEventReact<HTMLDivElement>) => {
    const g = glisse.current
    const i = indiceDe(e.target)
    if (!g || i == null) return
    if (i !== g.depart) g.bouge = true
    if (g.bouge) setSel(ordonner(g.depart, i))
  }
  const surClic = (e: MouseEventReact<HTMLDivElement>) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-t]') : null
    if (b) onAller(Number(b.dataset.t))
  }

  // Relâcher hors du panneau termine aussi la sélection. Un clic sans glisser = aller au mot.
  const relacher = useEffectEvent(() => {
    const g = glisse.current
    glisse.current = null
    if (g && !g.bouge) {
      setSel(null)
      onAller(mots[g.depart].debut)
    }
  })
  const echap = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && sel) setSel(null)
  })
  useEffect(() => {
    const haut = () => relacher()
    const touche = (e: KeyboardEvent) => echap(e)
    window.addEventListener('pointerup', haut)
    window.addEventListener('keydown', touche)
    return () => {
      window.removeEventListener('pointerup', haut)
      window.removeEventListener('keydown', touche)
    }
  }, [])

  const texteSel = sel ? mots.slice(sel[0], sel[1] + 1).map((m) => m.mot).join(' ') : ''

  return (
    <div className="st-transcription">
      <p className="st-astuce">Clique un mot pour y aller. Glisse, ou Maj+clic, pour choisir un passage.</p>
      <div className="st-mots-defil" ref={refDefil} onWheel={noterInteraction}>
        <div className="st-mots" onPointerDown={debut} onPointerOver={survol} onClick={surClic}>
          {contenu}
        </div>
      </div>
      {sel && (
        <div className="st-barre-selection" role="region" aria-label="Passage sélectionné">
          <div className="st-selection-texte">
            <span className="mono discret">
              {formatPrecis(mots[sel[0]].debut)} à {formatPrecis(mots[sel[1]].fin)}
            </span>
            <span className="extrait">« {texteSel} »</span>
          </div>
          <div className="rangee st-serre">
            <button type="button" className="bouton petit fantome" onClick={() => setSel(null)}>
              Annuler
            </button>
            <button
              type="button"
              className="bouton petit fantome icone"
              aria-label="Copier le passage"
              title="Copier le passage"
              onClick={async () => toast((await copier(texteSel)) ? 'Passage copié' : 'Copie refusée par le navigateur')}
            >
              <Copy size={13} />
            </button>
            <button
              type="button"
              className="bouton petit principal"
              onClick={() => {
                onCommenter({ t: mots[sel[0]].debut, fin: mots[sel[1]].fin, mots: texteSel })
                setSel(null)
              }}
            >
              <MessageSquarePlus size={13} /> Commenter ce passage
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
