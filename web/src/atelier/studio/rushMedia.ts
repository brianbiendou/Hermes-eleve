// Ce que la timeline du rush tire des fichiers eux-mêmes : les vignettes de la vidéo (piste Vidéo) et la forme
// d'onde d'une musique (piste Musique). Tout se calcule dans le navigateur, sans rien écrire sur le disque.
import { useEffect, useState } from 'react'

// N images de la vidéo, prises à intervalles réguliers, rendues petit à petit (la première arrive vite).
export function useVignettes(src: string | null, duree: number, nombre: number) {
  const [images, setImages] = useState<(string | null)[]>([])
  useEffect(() => {
    if (!src || !(duree > 0) || nombre <= 0) return
    let fini = false
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    video.playsInline = true
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const sorties: (string | null)[] = Array.from({ length: nombre }, () => null)
    setImages(sorties.slice())
    const attendre = (evenement: string, delai: number) =>
      new Promise<boolean>((resoudre) => {
        const ok = () => fin(true)
        const ko = () => fin(false)
        const garde = window.setTimeout(ko, delai)
        function fin(v: boolean) {
          clearTimeout(garde)
          video.removeEventListener(evenement, ok)
          video.removeEventListener('error', ko)
          resoudre(v)
        }
        video.addEventListener(evenement, ok)
        video.addEventListener('error', ko)
      })
    ;(async () => {
      const pret = attendre('loadeddata', 15000)
      video.src = src
      if (!(await pret) || fini || !ctx) return
      const hauteur = 112
      canvas.height = hauteur
      canvas.width = Math.max(1, Math.round((hauteur * (video.videoWidth || 9)) / (video.videoHeight || 16)))
      for (let k = 0; k < nombre && !fini; k++) {
        const t = Math.min(duree - 0.05, ((k + 0.5) * duree) / nombre)
        const vu = attendre('seeked', 4000)
        video.currentTime = Math.max(0, t)
        if (!(await vu) || fini) continue
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          sorties[k] = canvas.toDataURL('image/jpeg', 0.7)
        } catch {
          sorties[k] = null
        }
        setImages(sorties.slice())
      }
    })()
    return () => {
      fini = true
      video.removeAttribute('src')
      video.load()
    }
  }, [src, duree, nombre])
  return images
}

const AUDIO = /\.(wav|mp3|m4a|aac|ogg|oga|flac|opus)(\?|$)/i

// Pics d'une musique (0 à 1), répartis sur `nombre` barres. null tant que rien n'est lu (ou si ce n'est pas un son).
export function usePics(src: string | null | undefined, nombre: number) {
  const [pics, setPics] = useState<number[] | null>(null)
  useEffect(() => {
    setPics(null)
    if (!src || !AUDIO.test(src) || nombre <= 0) return
    let fini = false
    const controle = new AbortController()
    ;(async () => {
      try {
        const r = await fetch(src, { signal: controle.signal })
        if (!r.ok) return
        // Au-delà de 60 Mo, la forme d'onde ne vaut pas le temps de décodage.
        if (Number(r.headers.get('content-length') ?? 0) > 60 * 1_048_576) return
        const brut = await r.arrayBuffer()
        if (fini) return
        const audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(brut)
        if (fini) return
        const canal = audio.getChannelData(0)
        const pas = Math.max(1, Math.floor(canal.length / nombre))
        const sortie: number[] = []
        let max = 0
        for (let k = 0; k < nombre; k++) {
          let m = 0
          const fin = Math.min(canal.length, (k + 1) * pas)
          for (let i = k * pas; i < fin; i += 16) m = Math.max(m, Math.abs(canal[i]))
          sortie.push(m)
          max = Math.max(max, m)
        }
        setPics(sortie.map((v) => (max ? v / max : 0)))
      } catch {
        /* son illisible : la forme dessinée par défaut reste */
      }
    })()
    return () => {
      fini = true
      controle.abort()
    }
  }, [src, nombre])
  return pics
}

// Sans fichier lisible, une forme d'onde régulière (pulsation de la musique), stable pour un même élément.
export function picsParDefaut(cle: string, nombre: number) {
  let x = 0
  for (const c of cle) x = (x * 31 + c.charCodeAt(0)) >>> 0
  const hasard = () => ((x = (x * 1103515245 + 12345) >>> 0) / 4294967296)
  return Array.from({ length: nombre }, (_, k) => (k % 4 === 0 ? 0.75 + hasard() * 0.25 : 0.25 + hasard() * 0.35))
}
