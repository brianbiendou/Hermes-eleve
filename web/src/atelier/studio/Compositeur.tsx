import { Clock, CornerDownLeft, LoaderCircle, Pencil, Quote, X } from 'lucide-react'
import { useLayoutEffect, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Dessin } from './dessin'
import { FILTRES, formatPrecis, pluriel } from './outils'
import { useTemps, type Horloge } from './useLecteur'

export interface Passage {
  t: number
  fin: number
  mots: string
}
export interface Brouillon {
  texte: string
  filtre: string | null
  passage: Passage | null
}
export const BROUILLON_VIDE: Brouillon = { texte: '', filtre: null, passage: null }

const HAUTEUR_MAX = 168

function InstantCourant({ horloge }: { horloge: Horloge }) {
  const t = useTemps(horloge)
  return <>à {formatPrecis(t)}</>
}

const extrait = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

// Saisie d'un retour, sous le lecteur.
export default function Compositeur({
  horloge,
  brouillon,
  setBrouillon,
  dessin,
  envoi,
  erreur,
  refTexte,
  onAjouter,
  onSaisie,
  onRevoirDessin,
}: {
  horloge: Horloge
  brouillon: Brouillon
  setBrouillon: Dispatch<SetStateAction<Brouillon>>
  dessin: Dessin
  envoi: boolean
  erreur: string | null
  refTexte: RefObject<HTMLTextAreaElement | null>
  onAjouter: () => void
  onSaisie: () => void
  onRevoirDessin: () => void
}) {
  const possible = Boolean(brouillon.texte.trim() || brouillon.filtre || dessin.traits.length)

  // Hauteur ajustée au texte, dans la limite de quelques lignes.
  useLayoutEffect(() => {
    const el = refTexte.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, HAUTEUR_MAX)}px`
  }, [brouillon.texte, refTexte])

  const quand = brouillon.passage ? (
    <>
      de {formatPrecis(brouillon.passage.t)} à {formatPrecis(brouillon.passage.fin)}
    </>
  ) : dessin.traits.length && dessin.ancre != null ? (
    <>à {formatPrecis(dessin.ancre)}</>
  ) : (
    <InstantCourant horloge={horloge} />
  )

  return (
    <form
      className="st-compositeur"
      onSubmit={(e) => {
        e.preventDefault()
        onAjouter()
      }}
    >
      <div className={`st-saisie${envoi ? ' envoi' : ''}`}>
        {(brouillon.passage || dessin.traits.length > 0) && (
          <div className="st-joints">
            {brouillon.passage && (
              <span className="st-joint">
                <Quote size={12} />
                <span className="texte">« {extrait(brouillon.passage.mots)} »</span>
                <button type="button" aria-label="Retirer le passage cité" onClick={() => setBrouillon((b) => ({ ...b, passage: null }))}>
                  <X size={12} />
                </button>
              </span>
            )}
            {dessin.traits.length > 0 && (
              <span className="st-joint">
                <Pencil size={12} color={dessin.traits[0]?.couleur} />
                <button type="button" className="texte lien" onClick={onRevoirDessin} title="Revoir l’image dessinée">
                  Dessin joint, {pluriel(dessin.traits.length, 'trait', 'traits')}
                </button>
                <button type="button" aria-label="Retirer le dessin" onClick={dessin.effacer}>
                  <X size={12} />
                </button>
              </span>
            )}
          </div>
        )}
        <textarea
          ref={refTexte}
          id="studio-retour"
          className="st-texte"
          rows={2}
          value={brouillon.texte}
          placeholder="Décris ce que tu veux changer"
          aria-label="Ton retour sur la vidéo"
          onChange={(e) => {
            onSaisie()
            setBrouillon((b) => ({ ...b, texte: e.target.value }))
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              onAjouter()
            } else if (e.key === 'Escape') {
              e.currentTarget.blur()
            }
          }}
        />
        <div className="st-saisie-bas">
          <span className="st-quand">
            <Clock size={12} /> {quand}
          </span>
          {brouillon.filtre && (
            <span className="st-joint filtre">
              {brouillon.filtre}
              <button type="button" aria-label="Retirer le filtre" onClick={() => setBrouillon((b) => ({ ...b, filtre: null }))}>
                <X size={12} />
              </button>
            </span>
          )}
          <span className="st-aide">
            <kbd>Entrée</kbd> ajouter · <kbd>Maj+Entrée</kbd> à la ligne
          </span>
          <button type="submit" className="bouton principal petit" disabled={!possible || envoi}>
            {envoi ? <LoaderCircle size={13} className="st-tourne" /> : <CornerDownLeft size={13} />}
            Ajouter
          </button>
        </div>
      </div>
      {erreur && (
        <p className="erreur" role="alert">
          {erreur}
        </p>
      )}
      <div className="st-filtres" role="group" aria-label="Filtres de style">
        <span className="etiquette-mini">Filtres de style</span>
        {FILTRES.map((f) => (
          <button
            key={f}
            type="button"
            className="st-filtre"
            aria-pressed={brouillon.filtre === f}
            onClick={() => {
              setBrouillon((b) => ({ ...b, filtre: b.filtre === f ? null : f }))
              refTexte.current?.focus()
            }}
          >
            {f}
          </button>
        ))}
      </div>
    </form>
  )
}
