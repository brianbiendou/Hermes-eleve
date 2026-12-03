import { useCallback, useEffect, useRef, useState } from 'react'

export type Surface = 'monitor' | 'window' | 'browser' | 'inconnue'
export const LIBELLES_SURFACE: Record<Surface, string> = {
  monitor: 'Écran entier',
  window: 'Fenêtre',
  browser: 'Onglet',
  inconnue: 'Source',
}

export interface InfosEcran {
  surface: Surface
  largeur: number
  hauteur: number
  ips: number
}

// Ce que l'on filme risque de montrer le conducteur lui-même.
export type AlerteEcran = 'orchestrateur' | 'onglet' | 'ecran-unique'
export const MESSAGES_ALERTE: Record<AlerteEcran, { titre: string; message: string }> = {
  orchestrateur: {
    titre: 'Tu filmes l’orchestrateur',
    message: 'Le conducteur serait dans la vidéo. Choisis plutôt la fenêtre de travail : Blender ou le terminal.',
  },
  onglet: {
    titre: 'Tu filmes un onglet du navigateur',
    message: 'Pour un atelier, filme plutôt la fenêtre de travail (Blender, terminal) : ni le conducteur ni tes onglets n’apparaîtront.',
  },
  'ecran-unique': {
    titre: 'Tu filmes ton seul écran',
    message: 'Le conducteur apparaîtra dans la vidéo. Sur un seul écran, partage seulement la fenêtre de travail.',
  },
}

// Poignée de capture (Chrome) : si un onglet de l'orchestrateur est filmé, on le reconnaît.
// Posée au chargement du module (importé par l'appli dès le démarrage), donc dans chaque onglet.
const POIGNEE = 'orchestrateur-hermes'
try {
  const md = navigator.mediaDevices as
    | (MediaDevices & { setCaptureHandleConfig?: (c: { handle: string; exposeOrigin: boolean; permittedOrigins: string[] }) => void })
    | undefined
  md?.setCaptureHandleConfig?.({ handle: POIGNEE, exposeOrigin: true, permittedOrigins: [location.origin] })
} catch {
  /* non pris en charge */
}

// Options propres à Chrome, ignorées ailleurs : l'onglet courant n'est pas proposé, les écrans entiers oui.
const OPTIONS: DisplayMediaStreamOptions & Record<string, unknown> = {
  video: { frameRate: 30, width: { ideal: 2560 }, height: { ideal: 1440 } },
  audio: false,
  selfBrowserSurface: 'exclude',
  monitorTypeSurfaces: 'include',
  surfaceSwitching: 'exclude',
}

type PisteCapturee = MediaStreamTrack & { getCaptureHandle?: () => { handle?: string } | null }

function lireInfos(piste: MediaStreamTrack): InfosEcran {
  const s = piste.getSettings()
  const surface: Surface = s.displaySurface === 'monitor' || s.displaySurface === 'window' || s.displaySurface === 'browser' ? s.displaySurface : 'inconnue'
  return { surface, largeur: s.width ?? 0, hauteur: s.height ?? 0, ips: Math.round(s.frameRate ?? 0) }
}

function analyser(piste: PisteCapturee, surface: Surface): AlerteEcran | null {
  let poignee: string | undefined
  try {
    poignee = piste.getCaptureHandle?.()?.handle
  } catch {
    /* API absente */
  }
  if (poignee === POIGNEE) return 'orchestrateur'
  if (surface === 'browser') return 'onglet'
  // Une fenêtre dont le titre est celui de l'orchestrateur (selon le navigateur, le libellé le contient).
  if (surface === 'window' && document.title && piste.label.includes(document.title)) return 'orchestrateur'
  // Un seul écran branché : l'écran entier contient forcément l'orchestrateur.
  const etendu = (window.screen as Screen & { isExtended?: boolean }).isExtended
  if (surface === 'monitor' && etendu === false) return 'ecran-unique'
  return null
}

const couper = (f: MediaStream | null) => f?.getTracks().forEach((t) => t.stop())

// Capture d'un écran ou d'une fenêtre (mode atelier). Le choix demande un geste de l'utilisateur :
// `choisir` s'appelle directement depuis un clic.
export function useCaptureEcran({ surFin }: { surFin: () => void }) {
  const disponible = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia)
  const [flux, setFlux] = useState<MediaStream | null>(null)
  const [infos, setInfos] = useState<InfosEcran | null>(null)
  const [alerte, setAlerte] = useState<AlerteEcran | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [choix, setChoix] = useState(false) // sélecteur du navigateur ouvert
  const fluxRef = useRef<MediaStream | null>(null)
  const monte = useRef(true)
  const rappelFin = useRef(surFin)
  useEffect(() => {
    rappelFin.current = surFin
  })

  const liberer = useCallback(() => {
    const f = fluxRef.current
    if (!f) return
    fluxRef.current = null
    couper(f)
    setFlux(null)
    setInfos(null)
    setAlerte(null)
  }, [])

  const choisir = useCallback(async () => {
    if (!disponible) {
      setErreur('Ce navigateur ne sait pas filmer l’écran. Utilise Chrome ou Edge.')
      return
    }
    setChoix(true)
    let f: MediaStream
    try {
      f = await navigator.mediaDevices.getDisplayMedia(OPTIONS)
    } catch (e) {
      const ex = e as DOMException
      // Sélecteur fermé sans choisir : rien à signaler. Refus du système : on l'explique.
      if (ex.name === 'NotAllowedError' && /system/i.test(ex.message)) {
        setErreur('Le système refuse la capture d’écran à ce navigateur. Autorise-la dans les réglages de confidentialité, puis réessaie.')
      } else if (ex.name !== 'NotAllowedError' && ex.name !== 'AbortError') {
        setErreur(`Capture de l’écran impossible : ${ex.message || ex.name}`)
      }
      return
    } finally {
      if (monte.current) setChoix(false)
    }
    const piste = f.getVideoTracks()[0] as PisteCapturee | undefined
    if (!monte.current || !piste) {
      couper(f)
      return
    }
    // Du texte et des interfaces : l'encodeur privilégie la netteté plutôt que la fluidité.
    try {
      piste.contentHint = 'detail'
    } catch {
      /* indice ignoré */
    }
    couper(fluxRef.current)
    fluxRef.current = f
    piste.addEventListener('ended', () => {
      // « Arrêter le partage » dans la barre du navigateur, fenêtre fermée…
      if (fluxRef.current !== f) return
      fluxRef.current = null
      setFlux(null)
      setInfos(null)
      setAlerte(null)
      rappelFin.current()
    })
    const i = lireInfos(piste)
    setFlux(f)
    setInfos(i)
    setAlerte(analyser(piste, i.surface))
    setErreur(null)
  }, [disponible])

  // Une fenêtre filmée peut changer de taille : on garde les infos à jour.
  useEffect(() => {
    const piste = flux?.getVideoTracks()[0]
    if (!piste) return
    const id = window.setInterval(() => {
      const i = lireInfos(piste)
      setInfos((p) => (p && p.largeur === i.largeur && p.hauteur === i.hauteur && p.ips === i.ips && p.surface === i.surface ? p : i))
    }, 2000)
    return () => window.clearInterval(id)
  }, [flux])

  const ignorerAlerte = useCallback(() => setAlerte(null), [])
  const oublierErreur = useCallback(() => setErreur(null), [])

  // On quitte la page : le partage s'arrête (le navigateur retire sa barre « partage en cours »).
  useEffect(() => {
    monte.current = true
    return () => {
      monte.current = false
      const f = fluxRef.current
      fluxRef.current = null
      couper(f)
    }
  }, [])

  return { disponible, flux, infos, alerte, erreur, choix, choisir, liberer, ignorerAlerte, oublierErreur }
}
