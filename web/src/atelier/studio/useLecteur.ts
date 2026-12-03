// État du lecteur vidéo. La position de lecture vit dans une « horloge » externe :
// seuls les composants qui l'affichent se redessinent à chaque image, pas toute la page.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { usePreference } from '../etat'

export interface Horloge {
  lire: () => number
  abonner: (f: () => void) => () => void
}

export interface Lecteur {
  refVideo: (el: HTMLVideoElement | null) => void
  video: () => HTMLVideoElement | null
  horloge: Horloge
  enLecture: boolean
  duree: number
  vitesse: number
  muet: boolean
  dimensions: { largeur: number; hauteur: number } | null
  pret: boolean
  erreur: string | null
  ips: number
  lire: () => void
  pause: () => void
  basculer: () => void
  allerA: (t: number) => void
  decaler: (s: number) => void
  image: (sens: 1 | -1) => void
  changerVitesse: (v: number) => void
  basculerSon: () => void
  positionnerEtAttendre: (t: number) => Promise<void>
}

// Cadences courantes : l'estimation mesurée est ramenée à la plus proche.
const CADENCES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60]
const IPS_DEFAUT = 30

export function useTemps(h: Horloge): number {
  return useSyncExternalStore(h.abonner, h.lire)
}

// Valeur dérivée de la position (un index, un booléen) : le composant ne se redessine que si elle change.
export function useTempsDerive<T extends string | number | boolean | null>(h: Horloge, f: (t: number) => T): T {
  return useSyncExternalStore(h.abonner, () => f(h.lire()))
}

export function useLecteur(): Lecteur {
  const [el, setEl] = useState<HTMLVideoElement | null>(null)
  const elRef = useRef<HTMLVideoElement | null>(null)
  const [enLecture, setEnLecture] = useState(false)
  const [duree, setDuree] = useState(0)
  const [vitesseRetenue, setVitesse] = usePreference('studio.vitesse', 1)
  const vitesse = typeof vitesseRetenue === 'number' && vitesseRetenue >= 0.25 && vitesseRetenue <= 4 ? vitesseRetenue : 1
  const [muet, setMuet] = useState(false)
  const [dimensions, setDimensions] = useState<{ largeur: number; hauteur: number } | null>(null)
  const [pret, setPret] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [ips, setIps] = useState(IPS_DEFAUT)

  // Horloge : valeur + abonnés, hors du cycle de rendu React.
  const temps = useRef(0)
  const abonnes = useRef(new Set<() => void>())
  const publier = useCallback((t: number) => {
    if (t === temps.current) return
    temps.current = t
    for (const f of abonnes.current) f()
  }, [])
  const horloge = useMemo<Horloge>(
    () => ({
      lire: () => temps.current,
      abonner: (f) => {
        abonnes.current.add(f)
        return () => {
          abonnes.current.delete(f)
        }
      },
    }),
    [],
  )

  const refVideo = useCallback((v: HTMLVideoElement | null) => {
    elRef.current = v
    setEl(v)
    if (v) {
      setPret(false)
      setErreur(null)
    }
  }, [])

  // Écouteurs de l'élément vidéo, retirés quand il change ou disparaît.
  useEffect(() => {
    if (!el) return
    const majTemps = () => publier(el.currentTime)
    const surMeta = () => {
      setDuree(Number.isFinite(el.duration) ? el.duration : 0)
      if (el.videoWidth && el.videoHeight) setDimensions({ largeur: el.videoWidth, hauteur: el.videoHeight })
      majTemps()
    }
    const surPret = () => {
      setPret(true)
      setErreur(null)
    }
    const surLecture = () => setEnLecture(true)
    const surPause = () => {
      setEnLecture(false)
      majTemps()
    }
    const surSon = () => setMuet(el.muted)
    const surErreur = () => {
      setPret(false)
      setErreur(el.error?.message || 'Lecture impossible')
    }
    const evenements: [string, () => void][] = [
      ['loadedmetadata', surMeta],
      ['durationchange', surMeta],
      ['loadeddata', surPret],
      ['play', surLecture],
      ['pause', surPause],
      ['ended', surPause],
      ['timeupdate', majTemps],
      ['seeking', majTemps],
      ['seeked', majTemps],
      ['volumechange', surSon],
      ['error', surErreur],
    ]
    for (const [nom, f] of evenements) el.addEventListener(nom, f)
    if (el.readyState >= 1) surMeta()
    if (el.readyState >= 2) surPret()

    // Cadence d'images mesurée pendant la lecture (pour l'image par image), quand le navigateur le permet.
    let rappel = 0
    if ('requestVideoFrameCallback' in el) {
      const ecarts: number[] = []
      let precedent: { media: number; images: number } | null = null
      const surImage = (_maintenant: number, meta: VideoFrameCallbackMetadata) => {
        if (precedent && meta.presentedFrames === precedent.images + 1) {
          const d = meta.mediaTime - precedent.media
          if (d > 0.008 && d < 0.1) ecarts.push(d)
        }
        precedent = { media: meta.mediaTime, images: meta.presentedFrames }
        if (ecarts.length >= 15) {
          const median = [...ecarts].sort((a, b) => a - b)[ecarts.length >> 1]
          const mesure = 1 / median
          setIps(CADENCES.reduce((a, b) => (Math.abs(b - mesure) < Math.abs(a - mesure) ? b : a)))
          return
        }
        rappel = el.requestVideoFrameCallback(surImage)
      }
      rappel = el.requestVideoFrameCallback(surImage)
    }

    return () => {
      for (const [nom, f] of evenements) el.removeEventListener(nom, f)
      if (rappel && 'cancelVideoFrameCallback' in el) el.cancelVideoFrameCallback(rappel)
    }
  }, [el, publier])

  // Pendant la lecture, la position est relevée à chaque image (timeupdate ne passe que 4 fois par seconde).
  useEffect(() => {
    if (!enLecture || !el) return
    let id = 0
    const boucle = () => {
      publier(el.currentTime)
      id = requestAnimationFrame(boucle)
    }
    id = requestAnimationFrame(boucle)
    return () => cancelAnimationFrame(id)
  }, [enLecture, el, publier])

  const borner = useCallback((t: number) => {
    const v = elRef.current
    const max = v && Number.isFinite(v.duration) ? v.duration : Infinity
    return Math.min(Math.max(0, t), max)
  }, [])

  const lire = useCallback(() => {
    const v = elRef.current
    if (!v) return
    if (v.ended) v.currentTime = 0
    v.play().catch(() => {
      /* lecture refusée (fichier illisible) : l'événement error l'affiche */
    })
  }, [])
  // L'événement pause arrive après coup : l'état suit tout de suite pour que l'interface ne voie pas une lecture fantôme.
  const pause = useCallback(() => {
    const v = elRef.current
    if (!v) return
    v.pause()
    setEnLecture(false)
  }, [])
  const basculer = useCallback(() => {
    const v = elRef.current
    if (!v) return
    if (v.paused) lire()
    else v.pause()
  }, [lire])

  const allerA = useCallback(
    (t: number) => {
      const v = elRef.current
      if (!v) return
      const cible = borner(t)
      v.currentTime = cible
      publier(cible)
    },
    [borner, publier],
  )
  const decaler = useCallback((s: number) => allerA((elRef.current?.currentTime ?? 0) + s), [allerA])

  const image = useCallback(
    (sens: 1 | -1) => {
      const v = elRef.current
      if (!v) return
      v.pause()
      const n = Math.floor(v.currentTime * ips + 1e-3)
      allerA((n + sens) / ips + 1e-4)
    },
    [allerA, ips],
  )

  const changerVitesse = useCallback(
    (x: number) => {
      const v = elRef.current
      if (v) v.defaultPlaybackRate = v.playbackRate = x
      setVitesse(x)
    },
    [setVitesse],
  )
  const basculerSon = useCallback(() => {
    const v = elRef.current
    if (v) v.muted = !v.muted
  }, [])

  // Place la vidéo sur un instant précis et attend que l'image soit affichée (capture du dessin).
  const positionnerEtAttendre = useCallback(
    (t: number) =>
      new Promise<void>((resolve) => {
        const v = elRef.current
        if (!v) return resolve()
        v.pause()
        if (Math.abs(v.currentTime - t) < 0.001 && v.readyState >= 2) return resolve()
        const fini = () => {
          clearTimeout(garde)
          v.removeEventListener('seeked', fini)
          resolve()
        }
        const garde = window.setTimeout(fini, 2000)
        v.addEventListener('seeked', fini)
        v.currentTime = t
        publier(t)
      }),
    [publier],
  )

  // La vitesse choisie est retenue d'une version et d'une séance à l'autre.
  useEffect(() => {
    if (el) el.defaultPlaybackRate = el.playbackRate = vitesse
  }, [el, vitesse])

  return {
    refVideo,
    video: () => elRef.current,
    horloge,
    enLecture,
    duree,
    vitesse,
    muet,
    dimensions,
    pret,
    erreur,
    ips,
    lire,
    pause,
    basculer,
    allerA,
    decaler,
    image,
    changerVitesse,
    basculerSon,
    positionnerEtAttendre,
  }
}
