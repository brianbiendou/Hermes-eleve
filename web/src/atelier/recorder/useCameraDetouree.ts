import { useEffect, useState } from 'react'
import { styleCadre } from '../formesCamera'
import { RESOLUTIONS, type Resolution } from './useMedia'

// Caméra détourée : on n'enregistre que la forme de la caméra (carré, cercle, blob vivant…),
// posée sur un fond vert uni (#00FF00). Chaque image de la caméra est recadrée au carré,
// puis découpée avec le même border-radius que l'aperçu (lu à chaque image, donc le blob
// vivant ondule dans la vidéo comme à l'écran). Le son du micro est gardé tel quel.
export const VERT_INCRUSTATION = '#00ff00'

const COINS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'] as const
type Rayon = { rx: number; ry: number }

// Lit un border-radius calculé (« 50% », « 12px 30% », « 40px ») en pixels sur un carré de côté `c`.
function lire(valeur: string, c: number): Rayon {
  const parties = valeur.trim().split(/\s+/)
  const px = (t: string) => (t.endsWith('%') ? (parseFloat(t) / 100) * c : parseFloat(t) || 0)
  const rx = px(parties[0] ?? '0')
  const ry = parties[1] ? px(parties[1]) : rx
  return { rx, ry }
}

// Les quatre coins (haut-gauche, haut-droite, bas-droite, bas-gauche), réduits comme le fait le navigateur
// quand deux rayons voisins dépassent le côté.
export function rayonsDuCadre(style: CSSStyleDeclaration, c: number): Rayon[] {
  const coins = COINS.map((nom) => lire(style[nom] || '0', c))
  const facteur = Math.min(
    1,
    c / (coins[0].rx + coins[1].rx || 1),
    c / (coins[1].ry + coins[2].ry || 1),
    c / (coins[2].rx + coins[3].rx || 1),
    c / (coins[3].ry + coins[0].ry || 1),
  )
  return coins.map((r) => ({ rx: r.rx * facteur, ry: r.ry * facteur }))
}

// Trace le contour arrondi (ellipses dans les coins) sur le contexte, prêt à servir de découpe.
export function tracerCadre(ctx: CanvasRenderingContext2D, c: number, [tl, tr, br, bl]: Rayon[]) {
  ctx.beginPath()
  ctx.moveTo(tl.rx, 0)
  ctx.lineTo(c - tr.rx, 0)
  ctx.ellipse(c - tr.rx, tr.ry, tr.rx, tr.ry, 0, -Math.PI / 2, 0)
  ctx.lineTo(c, c - br.ry)
  ctx.ellipse(c - br.rx, c - br.ry, br.rx, br.ry, 0, 0, Math.PI / 2)
  ctx.lineTo(bl.rx, c)
  ctx.ellipse(bl.rx, c - bl.ry, bl.rx, bl.ry, 0, Math.PI / 2, Math.PI)
  ctx.lineTo(0, tl.ry)
  ctx.ellipse(tl.rx, tl.ry, tl.rx, tl.ry, 0, Math.PI, Math.PI * 1.5)
  ctx.closePath()
}

// Flux à enregistrer : la caméra détourée sur fond vert (vidéo du canevas + son du micro), ou null si inactive.
export function useCameraDetouree(flux: MediaStream | null, forme: string, resolution: Resolution, actif: boolean): MediaStream | null {
  const [sortie, setSortie] = useState<MediaStream | null>(null)

  useEffect(() => {
    if (!actif || !flux || typeof document === 'undefined') {
      setSortie(null)
      return
    }
    const hauteur = (RESOLUTIONS.find((r) => r.id === resolution) ?? RESOLUTIONS[1]).hauteur
    const c = hauteur

    // Cadre caché qui porte la forme : son border-radius calculé suit l'animation du blob vivant.
    const cadre = document.createElement('div')
    cadre.setAttribute('aria-hidden', 'true')
    Object.assign(cadre.style, { position: 'fixed', left: '-10000px', top: '0', width: `${c}px`, height: `${c}px`, pointerEvents: 'none' })
    for (const [cle, valeur] of Object.entries(styleCadre({ forme, contour: 'aucun' }))) {
      if (cle.startsWith('--')) cadre.style.setProperty(cle, String(valeur))
      else (cadre.style as unknown as Record<string, string>)[cle] = String(valeur)
    }
    document.body.appendChild(cadre)

    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = flux
    void video.play().catch(() => {})

    const canevas = document.createElement('canvas')
    canevas.width = c
    canevas.height = c
    const ctx = canevas.getContext('2d')
    if (!ctx) {
      cadre.remove()
      setSortie(null)
      return
    }

    let image = 0
    let arret = false
    const dessiner = () => {
      if (arret) return
      ctx.fillStyle = VERT_INCRUSTATION
      ctx.fillRect(0, 0, c, c)
      if (video.readyState >= 2 && video.videoWidth) {
        // Recadrage au centre, carré : la caméra est en paysage ou en portrait, la forme reste entière.
        const cote = Math.min(video.videoWidth, video.videoHeight)
        const sx = (video.videoWidth - cote) / 2
        const sy = (video.videoHeight - cote) / 2
        ctx.save()
        tracerCadre(ctx, c, rayonsDuCadre(getComputedStyle(cadre), c))
        ctx.clip()
        ctx.drawImage(video, sx, sy, cote, cote, 0, 0, c, c)
        ctx.restore()
      }
      image = requestAnimationFrame(dessiner)
    }
    image = requestAnimationFrame(dessiner)

    const pistesVideo = canevas.captureStream(30).getVideoTracks()
    const sortieFlux = new MediaStream([...pistesVideo, ...flux.getAudioTracks()])
    setSortie(sortieFlux)

    return () => {
      arret = true
      cancelAnimationFrame(image)
      pistesVideo.forEach((t) => t.stop())
      video.srcObject = null
      cadre.remove()
    }
  }, [flux, forme, resolution, actif])

  return sortie
}
