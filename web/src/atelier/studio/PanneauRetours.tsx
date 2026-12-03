import { Check, Maximize2, MessageSquare, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { media, type Commentaire } from '../api'
import { formatPrecis, pluriel, trierCommentaires } from './outils'
import { useTempsDerive, type Horloge } from './useLecteur'

export type FiltreRetours = 'ouverts' | 'resolus' | 'tous'
export interface RecapPrecedente {
  nom: string
  total: number
  resolus: number
}

const FILTRES_LISTE: { id: FiltreRetours; nom: string }[] = [
  { id: 'ouverts', nom: 'Ouverts' },
  { id: 'resolus', nom: 'Résolus' },
  { id: 'tous', nom: 'Tous' },
]

// Retour en cours de lecture : celui dont la plage contient la position (le dernier si plusieurs).
function retourActif(liste: Commentaire[], t: number): string | null {
  let id: string | null = null
  for (const c of liste) if (t >= c.t - 0.05 && t <= (c.fin ?? c.t + 1.5)) id = c.id
  return id
}

function Agrandi({ src, legende, fermer }: { src: string; legende: string; fermer: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="st-agrandi"
      aria-label={legende}
      onClose={fermer}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close()
      }}
    >
      <img src={src} alt={legende} />
      <button type="button" className="bouton petit icone" aria-label="Fermer" onClick={() => ref.current?.close()} autoFocus>
        <X size={15} />
      </button>
    </dialog>
  )
}

function Retour({
  c,
  actif,
  choisi,
  occupe,
  onAller,
  onStatut,
  onSupprimer,
  onAgrandir,
}: {
  c: Commentaire
  actif: boolean
  choisi: boolean
  occupe: boolean
  onAller: (c: Commentaire) => void
  onStatut: (c: Commentaire, s: Commentaire['statut']) => void
  onSupprimer: (c: Commentaire) => void
  onAgrandir: (c: Commentaire) => void
}) {
  const [confirmer, setConfirmer] = useState(false)
  useEffect(() => {
    if (!confirmer) return
    const id = window.setTimeout(() => setConfirmer(false), 3000)
    return () => clearTimeout(id)
  }, [confirmer])
  const resolu = c.statut === 'resolu'

  return (
    <li className={`st-retour${resolu ? ' resolu' : ''}${actif ? ' actif' : ''}${choisi ? ' choisi' : ''}`} data-id={c.id}>
      <div className="st-retour-haut">
        <button type="button" className="st-horo" onClick={() => onAller(c)} aria-label={`Aller à ${formatPrecis(c.t)}`}>
          {formatPrecis(c.t)}
          {c.fin != null && <span className="discret"> à {formatPrecis(c.fin)}</span>}
        </button>
        {c.filtre && <span className="puce st-puce-filtre">{c.filtre}</span>}
        {resolu && (
          <span className="st-etat-resolu">
            <Check size={12} /> Résolu
          </span>
        )}
      </div>
      {c.mots && <blockquote className="st-citation">« {c.mots} »</blockquote>}
      {c.texte && <p className="st-retour-texte">{c.texte}</p>}
      {c.dessin && (
        <button type="button" className="st-vignette" onClick={() => onAgrandir(c)} aria-label={`Agrandir le dessin à ${formatPrecis(c.t)}`}>
          <img src={media(c.dessin)} alt="" loading="lazy" decoding="async" />
          <span className="loupe">
            <Maximize2 size={12} />
          </span>
        </button>
      )}
      {c.reponse && (
        <div className="st-reponse">
          <span className="etiquette-mini">Claude a changé</span>
          <p>{c.reponse}</p>
        </div>
      )}
      <div className="st-retour-actions">
        {resolu ? (
          <button type="button" className="bouton petit fantome" disabled={occupe} onClick={() => onStatut(c, 'ouvert')}>
            <RotateCcw size={13} /> Rouvrir
          </button>
        ) : (
          <button type="button" className="bouton petit fantome" disabled={occupe} onClick={() => onStatut(c, 'resolu')}>
            <Check size={13} /> Résoudre
          </button>
        )}
        <button
          type="button"
          className={`bouton petit fantome${confirmer ? ' st-danger' : ''}`}
          disabled={occupe}
          onClick={() => (confirmer ? onSupprimer(c) : setConfirmer(true))}
          aria-label={confirmer ? 'Confirmer la suppression' : 'Supprimer le retour'}
        >
          <Trash2 size={13} /> {confirmer ? 'Confirmer' : 'Supprimer'}
        </button>
      </div>
    </li>
  )
}

export default function PanneauRetours({
  commentaires,
  horloge,
  filtre,
  setFiltre,
  choisi,
  occupes,
  precedente,
  onAller,
  onStatut,
  onSupprimer,
}: {
  commentaires: Commentaire[]
  horloge: Horloge
  filtre: FiltreRetours
  setFiltre: (f: FiltreRetours) => void
  choisi: string | null
  occupes: ReadonlySet<string>
  precedente: RecapPrecedente | null
  onAller: (c: Commentaire) => void
  onStatut: (c: Commentaire, s: Commentaire['statut']) => void
  onSupprimer: (c: Commentaire) => void
}) {
  const [agrandi, setAgrandi] = useState<Commentaire | null>(null)
  const listeRef = useRef<HTMLUListElement>(null)
  const tries = trierCommentaires(commentaires)
  const nb = {
    ouverts: tries.filter((c) => c.statut === 'ouvert').length,
    resolus: tries.filter((c) => c.statut === 'resolu').length,
    tous: tries.length,
  }
  const visibles = filtre === 'tous' ? tries : tries.filter((c) => (filtre === 'ouverts' ? c.statut === 'ouvert' : c.statut === 'resolu'))
  const actif = useTempsDerive(horloge, (t) => retourActif(visibles, t))

  // Un repère cliqué sur la barre de temps amène son retour dans la vue.
  useEffect(() => {
    if (!choisi) return
    const el = listeRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(choisi)}"]`)
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [choisi])

  const rappel = precedente && (
    <p className="st-rappel">
      Version précédente {precedente.nom} :{' '}
      {precedente.total ? `${pluriel(precedente.total, 'retour', 'retours')}, ${pluriel(precedente.resolus, 'résolu', 'résolus')}` : 'aucun retour'}
    </p>
  )

  return (
    <div className="st-panneau-retours">
      <div className="st-segments" role="group" aria-label="Filtrer les retours">
        {FILTRES_LISTE.map((f) => (
          <button key={f.id} type="button" aria-pressed={filtre === f.id} onClick={() => setFiltre(f.id)}>
            {f.nom} <span className="mono">{nb[f.id]}</span>
          </button>
        ))}
      </div>

      {tries.length === 0 ? (
        <div className="st-mode-emploi">
          <MessageSquare size={18} color="var(--texte-2)" />
          <h3>Aucun retour sur cette version</h3>
          <ol>
            <li>
              Lis la vidéo, appuie sur <kbd>C</kbd> et écris ce que tu veux changer.
            </li>
            <li>Sélectionne des mots dans la transcription pour cibler un passage.</li>
            <li>
              <kbd>D</kbd> pour dessiner sur l’image.
            </li>
          </ol>
          {rappel}
        </div>
      ) : visibles.length === 0 ? (
        <div className="st-vide-filtre">
          <p className="discret">{filtre === 'ouverts' ? 'Tout est résolu sur cette version.' : 'Aucun retour résolu pour l’instant.'}</p>
          {rappel}
        </div>
      ) : (
        <ul className="st-retours" ref={listeRef}>
          {visibles.map((c) => (
            <Retour
              key={c.id}
              c={c}
              actif={actif === c.id}
              choisi={choisi === c.id}
              occupe={occupes.has(c.id)}
              onAller={onAller}
              onStatut={onStatut}
              onSupprimer={onSupprimer}
              onAgrandir={setAgrandi}
            />
          ))}
        </ul>
      )}

      {agrandi?.dessin && (
        <Agrandi src={media(agrandi.dessin)} legende={`Dessin du retour à ${formatPrecis(agrandi.t)}`} fermer={() => setAgrandi(null)} />
      )}
    </div>
  )
}
