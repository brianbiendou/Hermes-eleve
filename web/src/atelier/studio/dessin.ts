// Dessin sur l'image : tracés stockés en coordonnées relatives (0 à 1),
// donc indépendants de la taille d'affichage et réutilisables à la résolution native.
import { useCallback, useState } from 'react'

export type Point = readonly [number, number]
export interface Trait {
  couleur: string
  epaisseur: number // fraction du plus grand côté de l'image
  points: Point[]
}

export const COULEURS = [
  { nom: 'Rouge', valeur: '#ff3b30' },
  { nom: 'Jaune', valeur: '#ffd60a' },
  { nom: 'Bleu', valeur: '#2f8cff' },
  { nom: 'Blanc', valeur: '#ffffff' },
] as const

export const EPAISSEURS = [
  { nom: 'Fin', valeur: 0.003 },
  { nom: 'Moyen', valeur: 0.006 },
  { nom: 'Épais', valeur: 0.012 },
] as const

// Au-delà, l'image exportée est réduite : un PNG 4K dépasserait vite la taille utile d'un retour.
const COTE_MAX = 1920

export function tracer(ctx: CanvasRenderingContext2D, traits: readonly Trait[], largeur: number, hauteur: number) {
  const cote = Math.max(largeur, hauteur)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const t of traits) {
    if (!t.points.length) continue
    const e = Math.max(1, t.epaisseur * cote)
    ctx.strokeStyle = t.couleur
    ctx.fillStyle = t.couleur
    ctx.lineWidth = e
    const [x0, y0] = t.points[0]
    if (t.points.length === 1) {
      ctx.beginPath()
      ctx.arc(x0 * largeur, y0 * hauteur, e / 2, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    // Courbe lissée : on passe par le milieu de chaque segment.
    ctx.beginPath()
    ctx.moveTo(x0 * largeur, y0 * hauteur)
    for (let i = 1; i < t.points.length - 1; i++) {
      const [x, y] = t.points[i]
      const [xs, ys] = t.points[i + 1]
      ctx.quadraticCurveTo(x * largeur, y * hauteur, ((x + xs) / 2) * largeur, ((y + ys) / 2) * hauteur)
    }
    const [xf, yf] = t.points[t.points.length - 1]
    ctx.lineTo(xf * largeur, yf * hauteur)
    ctx.stroke()
  }
}

// Image PNG de l'image vidéo affichée, dessin par-dessus, en dataURL (format attendu par l'API).
export async function exporterImage(video: HTMLVideoElement, traits: readonly Trait[]): Promise<string> {
  const vl = video.videoWidth
  const vh = video.videoHeight
  if (!vl || !vh) throw new Error('La vidéo n’est pas encore chargée')
  const k = Math.min(1, COTE_MAX / Math.max(vl, vh))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(vl * k)
  canvas.height = Math.round(vh * k)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Le navigateur refuse de créer l’image')
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  tracer(ctx, traits, canvas.width, canvas.height)
  // toBlob encode hors du fil principal, contrairement à toDataURL.
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Impossible d’exporter le dessin')
  return new Promise<string>((resolve, reject) => {
    const lecteur = new FileReader()
    lecteur.onload = () => resolve(String(lecteur.result))
    lecteur.onerror = () => reject(new Error('Impossible de lire le dessin exporté'))
    lecteur.readAsDataURL(blob)
  })
}

export interface Dessin {
  actif: boolean
  traits: Trait[]
  ancre: number | null // instant de la vidéo sur lequel on dessine
  couleur: string
  epaisseur: number
  setActif: (v: boolean) => void
  setCouleur: (c: string) => void
  setEpaisseur: (e: number) => void
  ajouter: (t: Trait, instant: number) => void
  annuler: () => void
  effacer: () => void
}

export function useDessin(): Dessin {
  const [actif, setActif] = useState(false)
  const [traits, setTraits] = useState<Trait[]>([])
  const [ancre, setAncre] = useState<number | null>(null)
  const [couleur, setCouleur] = useState<string>(COULEURS[0].valeur)
  const [epaisseur, setEpaisseur] = useState<number>(EPAISSEURS[1].valeur)

  const ajouter = useCallback((t: Trait, instant: number) => {
    setTraits((p) => [...p, t])
    setAncre((a) => a ?? instant)
  }, [])
  const annuler = useCallback(() => {
    if (traits.length <= 1) setAncre(null)
    setTraits((p) => p.slice(0, -1))
  }, [traits.length])
  const effacer = useCallback(() => {
    setTraits([])
    setAncre(null)
  }, [])

  return { actif, traits, ancre, couleur, epaisseur, setActif, setCouleur, setEpaisseur, ajouter, annuler, effacer }
}
