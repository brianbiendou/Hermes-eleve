// Formes de la caméra (aperçu du Recorder, pastille au montage). La source est
// contenu/styles/formes-camera.json : Claude lit le même fichier quand il monte la vidéo.
import type { CSSProperties } from 'react'
import donnees from '@contenu/styles/formes-camera.json'

export interface FormeCamera {
  id: string
  nom: string
  rayon: string
  anime?: { duree_s: number; etapes: string[] }
}
export interface Choix {
  id: string
  nom: string
  css?: string
}

export const FORMES = donnees.formes as FormeCamera[]
export const CONTOURS = donnees.contours as Choix[]
export const POSITIONS = donnees.positions as Choix[]
export const FORME_DEFAUT = donnees.defaut

export interface ReglageCamera {
  forme: string
  contour: string
  position: string
}

export const formeDe = (id: string) => FORMES.find((f) => f.id === id) ?? FORMES.find((f) => f.id === FORME_DEFAUT)!

// Styles d'un cadre caméra : rayon de la forme, contour, et ondulation pour le blob vivant
// (les étapes passent par des variables CSS lues par l'animation « rc-blob » de recorder.css).
export function styleCadre(reglage: Pick<ReglageCamera, 'forme' | 'contour'>, accent = '#f0b84a'): CSSProperties {
  const forme = formeDe(reglage.forme)
  const contour = CONTOURS.find((c) => c.id === reglage.contour)
  const style: Record<string, string> = {
    borderRadius: forme.rayon,
    '--accent': accent,
  }
  if (contour?.css && contour.css !== 'none') style.boxShadow = contour.css
  if (forme.anime) {
    forme.anime.etapes.forEach((e, i) => {
      style[`--blob-${i}`] = e
    })
    style.animation = `rc-blob ${forme.anime.duree_s}s ease-in-out infinite`
  }
  return style as CSSProperties
}

// Une forme non rectangulaire se lit mieux dans un cadre carré.
export const formeCarree = (id: string) => id !== 'carre' && id !== 'carre-arrondi'
