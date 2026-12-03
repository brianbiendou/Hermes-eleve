import { useCallback, useEffect, useMemo, useState } from 'react'

export type Resolution = '720p' | '1080p' | '4k'
export const RESOLUTIONS: { id: Resolution; nom: string; largeur: number; hauteur: number }[] = [
  { id: '720p', nom: '720p', largeur: 1280, hauteur: 720 },
  { id: '1080p', nom: '1080p', largeur: 1920, hauteur: 1080 },
  { id: '4k', nom: '4K', largeur: 3840, hauteur: 2160 },
]

export interface ErreurMedia {
  type: 'refus' | 'occupe' | 'absent' | 'deconnecte' | 'autre'
  titre: string
  message: string
}
export interface InfosFlux {
  largeur: number
  hauteur: number
  ips: number
  camera: string // deviceId réellement utilisé
  micro: string
  max4k: boolean // la caméra sait filmer en 4K
}
export interface Appareil {
  id: string
  nom: string
}

// ---------- Flux partagé ----------
// Le Recorder est remonté à chaque changement de script (clé du routeur) et deux fois en
// mode strict : on garde le flux ouvert un court instant pour ne pas rallumer la caméra.
interface Entree {
  cle: string
  promesse: Promise<MediaStream>
  flux: MediaStream | null
  utilisateurs: number
  minuteur?: number
}
let entree: Entree | null = null

function arreter(e: Entree) {
  window.clearTimeout(e.minuteur)
  const couper = (f: MediaStream) => f.getTracks().forEach((t) => t.stop())
  if (e.flux) couper(e.flux)
  else e.promesse.then(couper, () => {})
  if (entree === e) entree = null
}

function prendreFlux(cle: string, ouvrir: () => Promise<MediaStream>): Promise<MediaStream> {
  if (entree && entree.cle === cle) {
    window.clearTimeout(entree.minuteur)
    entree.utilisateurs++
    return entree.promesse
  }
  // Libère l'ancien périphérique avant d'en ouvrir un autre (certaines webcams refusent deux ouvertures).
  if (entree) arreter(entree)
  const e: Entree = { cle, promesse: ouvrir(), flux: null, utilisateurs: 1 }
  entree = e
  e.promesse.then(
    (f) => {
      e.flux = f
    },
    () => {
      if (entree === e) entree = null
    },
  )
  return e.promesse
}

function rendreFlux(cle: string) {
  const e = entree
  if (!e || e.cle !== cle) return
  e.utilisateurs--
  if (e.utilisateurs <= 0) e.minuteur = window.setTimeout(() => arreter(e), 1200)
}

function oublierFlux() {
  if (entree) arreter(entree)
}

// ---------- Ouverture ----------
async function ouvrir(cameraId: string, microId: string, resolution: Resolution): Promise<MediaStream> {
  const r = RESOLUTIONS.find((x) => x.id === resolution) ?? RESOLUTIONS[1]
  const contraintes = (avecIds: boolean): MediaStreamConstraints => ({
    video: {
      ...(avecIds && cameraId ? { deviceId: { exact: cameraId } } : {}),
      width: { ideal: r.largeur },
      height: { ideal: r.hauteur },
      frameRate: { ideal: 30 },
    },
    audio: {
      ...(avecIds && microId ? { deviceId: { exact: microId } } : {}),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      sampleRate: { ideal: 48000 },
    },
  })
  try {
    return await navigator.mediaDevices.getUserMedia(contraintes(true))
  } catch (e) {
    // Appareil mémorisé débranché : on reprend ceux par défaut.
    const nom = (e as DOMException).name
    if ((cameraId || microId) && (nom === 'OverconstrainedError' || nom === 'NotFoundError')) {
      return navigator.mediaDevices.getUserMedia(contraintes(false))
    }
    throw e
  }
}

function traduire(e: unknown): ErreurMedia {
  const nom = (e as DOMException)?.name ?? ''
  if (nom === 'NotAllowedError' || nom === 'SecurityError') {
    return {
      type: 'refus',
      titre: 'Accès à la caméra refusé',
      message: 'Autorise la caméra et le micro pour cette page (icône à gauche de l’adresse), puis réessaie.',
    }
  }
  if (nom === 'NotReadableError' || nom === 'AbortError' || nom === 'TrackStartError') {
    return {
      type: 'occupe',
      titre: 'Caméra déjà utilisée',
      message: 'Une autre appli utilise la caméra ou le micro (Teams, Zoom, OBS, un autre onglet…). Ferme-la, puis réessaie.',
    }
  }
  if (nom === 'NotFoundError' || nom === 'OverconstrainedError' || nom === 'DevicesNotFoundError') {
    return { type: 'absent', titre: 'Caméra ou micro introuvable', message: 'Il faut une caméra et un micro branchés. Vérifie-les, puis réessaie.' }
  }
  return { type: 'autre', titre: 'Caméra indisponible', message: (e as Error)?.message || 'Erreur inconnue.' }
}

const nettoyer = (nom: string) => nom.replace(/[\u2013\u2014]/g, '-').trim()

async function listerAppareils(): Promise<{ cameras: Appareil[]; micros: Appareil[] }> {
  const liste = await navigator.mediaDevices.enumerateDevices()
  const cameras: Appareil[] = []
  const micros: Appareil[] = []
  for (const d of liste) {
    if (!d.deviceId || d.deviceId === 'communications') continue
    if (d.kind === 'videoinput') cameras.push({ id: d.deviceId, nom: nettoyer(d.label) || `Caméra ${cameras.length + 1}` })
    if (d.kind === 'audioinput') micros.push({ id: d.deviceId, nom: nettoyer(d.label) || `Micro ${micros.length + 1}` })
  }
  return { cameras, micros }
}

function lireInfos(f: MediaStream): InfosFlux {
  const v = f.getVideoTracks()[0]
  const a = f.getAudioTracks()[0]
  const s: MediaTrackSettings = v?.getSettings() ?? {}
  const cap: MediaTrackCapabilities = v && typeof v.getCapabilities === 'function' ? v.getCapabilities() : {}
  return {
    largeur: s.width ?? 0,
    hauteur: s.height ?? 0,
    ips: Math.round(s.frameRate ?? 0),
    camera: s.deviceId ?? '',
    micro: a?.getSettings().deviceId ?? '',
    max4k: (cap.width?.max ?? 0) >= 3840 && (cap.height?.max ?? 0) >= 2160,
  }
}

// ---------- Hook ----------
export function useMedia({ cameraId, microId, resolution }: { cameraId: string; microId: string; resolution: Resolution }) {
  const disponible = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
  const [flux, setFlux] = useState<MediaStream | null>(null)
  const [erreur, setErreur] = useState<ErreurMedia | null>(
    disponible
      ? null
      : { type: 'autre', titre: 'Caméra inaccessible', message: 'Ce navigateur ne donne pas accès à la caméra sur cette page.' },
  )
  const [chargement, setChargement] = useState(disponible)
  const [infos, setInfos] = useState<InfosFlux | null>(null)
  const [appareils, setAppareils] = useState<{ cameras: Appareil[]; micros: Appareil[] }>({ cameras: [], micros: [] })
  const [essai, setEssai] = useState(0)

  useEffect(() => {
    if (!disponible) return
    let annule = false
    const cle = `${cameraId}|${microId}|${resolution}`
    let pistes: MediaStreamTrack[] = []
    const surFin = () => {
      if (annule) return
      oublierFlux()
      setFlux(null)
      setErreur({ type: 'deconnecte', titre: 'Caméra ou micro déconnecté', message: 'Le périphérique s’est arrêté. Rebranche-le, puis réessaie.' })
    }
    setChargement(true)
    prendreFlux(cle, () => ouvrir(cameraId, microId, resolution)).then(
      (f) => {
        if (annule) return
        pistes = f.getTracks()
        // Flux déjà coupé (débranché pendant la pause) : on en rouvre un.
        if (pistes.some((t) => t.readyState === 'ended')) {
          oublierFlux()
          setEssai((n) => n + 1)
          return
        }
        pistes.forEach((t) => t.addEventListener('ended', surFin))
        setFlux(f)
        setErreur(null)
        setInfos(lireInfos(f))
        setChargement(false)
        listerAppareils().then((a) => !annule && setAppareils(a), () => {})
      },
      (e) => {
        if (annule) return
        setFlux(null)
        setErreur(traduire(e))
        setChargement(false)
        listerAppareils().then((a) => !annule && setAppareils(a), () => {})
      },
    )
    return () => {
      annule = true
      pistes.forEach((t) => t.removeEventListener('ended', surFin))
      rendreFlux(cle)
    }
  }, [disponible, cameraId, microId, resolution, essai])

  // Branchement ou débranchement d'un périphérique.
  useEffect(() => {
    if (!disponible) return
    let actif = true
    const maj = () => listerAppareils().then((a) => actif && setAppareils(a), () => {})
    navigator.mediaDevices.addEventListener('devicechange', maj)
    return () => {
      actif = false
      navigator.mediaDevices.removeEventListener('devicechange', maj)
    }
  }, [disponible])

  const reessayer = useCallback(() => {
    oublierFlux()
    setErreur(null)
    setEssai((n) => n + 1)
  }, [])

  const pisteAudio = useMemo(() => flux?.getAudioTracks()[0] ?? null, [flux])

  return { flux, erreur, chargement, infos, cameras: appareils.cameras, micros: appareils.micros, pisteAudio, reessayer }
}
