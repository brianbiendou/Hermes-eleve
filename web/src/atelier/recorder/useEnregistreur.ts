import { useCallback, useEffect, useRef, useState } from 'react'
import { api, formatDuree } from '../api'
import { horodatagePrise, LIBELLES_PISTE, type Marqueur, type NomPiste } from './pistes'

export interface FormatVideo {
  mime: string
  ext: 'mp4' | 'webm'
}

const PIXELS_1080P = 1920 * 1088
const PIXELS_1440P = 2560 * 1440

// Du meilleur au plus compatible : MP4 H.264 (+ AAC) se monte partout sans conversion.
// Au-delà du 1080p, le niveau 4.0 d'H.264 (avc1.640028) ne suffit plus : on tente d'abord le 5.1 (avc1.640033).
function formatsPossibles(audio: boolean, grand: boolean): FormatVideo[] {
  const codecs = (video: string, son: string) => (audio ? `${video},${son}` : video)
  const h264 = (niveau: string): FormatVideo => ({ mime: `video/mp4;codecs=${codecs(`avc1.6400${niveau}`, 'mp4a.40.2')}`, ext: 'mp4' })
  return [
    ...(grand ? [h264('33')] : []),
    h264('28'),
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: `video/webm;codecs=${codecs('vp9', 'opus')}`, ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ]
}

export function choisirFormat({ audio = true, pixels = 0 }: { audio?: boolean; pixels?: number } = {}): FormatVideo | null {
  if (typeof MediaRecorder === 'undefined') return null
  for (const f of formatsPossibles(audio, pixels > PIXELS_1080P)) if (MediaRecorder.isTypeSupported(f.mime)) return f
  return null
}

// Débits visés : écran 8 Mb/s en 1080p et 16 Mb/s au-delà (1440p) ;
// caméra 12 Mb/s jusqu'au 1080p, 20 Mb/s en 1440p, 35 Mb/s en 4K.
function debitVideo(piste: NomPiste | null, pixels: number) {
  if (piste === 'ecran') return pixels > PIXELS_1080P ? 16_000_000 : 8_000_000
  if (pixels <= PIXELS_1080P) return 12_000_000
  return pixels <= PIXELS_1440P ? 20_000_000 : 35_000_000
}

// Une source à filmer : `piste` vaut null en mode caméra (un seul fichier, nommé par le serveur).
export interface SourceEnregistrement {
  piste: NomPiste | null
  flux: MediaStream
}
export interface PisteEnregistree {
  piste: NomPiste | null
  blob: Blob
  ext: 'mp4' | 'webm'
  envoyee: boolean
}
export interface PriseEnregistree {
  prise: string | null // horodatage commun aux pistes (mode atelier)
  duree: number // secondes
  pistes: PisteEnregistree[]
  marqueurs: Marqueur[]
  marqueursEnvoyes: boolean
}
export type PriseEnAttente = PriseEnregistree & { erreur: string }
export interface ProgressionEnvoi {
  pourcent: number // sur l'ensemble des pistes à envoyer
  piste: NomPiste | null
  rang: number
  nombre: number
}
export type EtatEnregistreur = 'pret' | 'enregistrement' | 'envoi'

interface PisteEnCours {
  piste: NomPiste | null
  rec: MediaRecorder
  format: FormatVideo
  fin: Promise<Blob>
}
interface Session {
  pistes: PisteEnCours[]
  prise: string | null
  t0: number
  arretee: boolean
  jeter: boolean
  marqueurs?: () => Marqueur[]
}

const aDesMarqueursAEnvoyer = (p: PriseEnregistree) => p.prise !== null && p.marqueurs.length > 0 && !p.marqueursEnvoyes

// Ce qui n'est pas encore arrivé sur le serveur, pour le dire à l'écran.
export function resteAEnvoyer(p: PriseEnregistree): string[] {
  const reste = p.pistes.filter((x) => !x.envoyee).map((x) => (x.piste ? LIBELLES_PISTE[x.piste] : 'vidéo'))
  if (aDesMarqueursAEnvoyer(p)) reste.push('repères')
  return reste
}

function telecharger(blob: Blob, nom: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nom
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// Filet de sécurité : ce qui n'a pas pu partir va dans le dossier Téléchargements plutôt que d'être perdu,
// sous le nom que le serveur lui aurait donné (il suffit de le glisser dans rushes/).
export function telechargerPrise(p: PriseEnregistree, slug?: string) {
  const base = p.prise ? `prise-${p.prise}` : `prise-${slug ?? 'libre'}-${Date.now()}`
  for (const x of p.pistes) if (!x.envoyee) telecharger(x.blob, `${base}${x.piste ? `-${x.piste}` : ''}.${x.ext}`)
  if (aDesMarqueursAEnvoyer(p)) {
    const json = JSON.stringify({ prise: p.prise, marqueurs: p.marqueurs }, null, 2)
    telecharger(new Blob([json], { type: 'application/json' }), `${base}.marqueurs.json`)
  }
}

function messageEnvoyee(p: PriseEnregistree) {
  const duree = formatDuree(p.duree)
  if (!p.prise) return `Prise enregistrée (${duree})`
  const n = p.marqueurs.length
  return `Prise enregistrée (${duree}) : écran, caméra${n ? ` et ${n} repère${n > 1 ? 's' : ''}` : ''}`
}

export function useEnregistreur({
  slug,
  toast,
  surEnvoyee,
}: {
  slug?: string
  toast: (msg: string) => void
  surEnvoyee: () => void
}) {
  const [etat, setEtat] = useState<EtatEnregistreur>('pret')
  const [debut, setDebut] = useState(0)
  const [enAttente, setEnAttente] = useState<PriseEnAttente | null>(null)
  const [progression, setProgression] = useState<ProgressionEnvoi | null>(null)
  const session = useRef<Session | null>(null)
  const verrou = useRef<WakeLockSentinel | null>(null)
  const monte = useRef(true)
  const enAttenteRef = useRef(enAttente)
  const rappel = useRef(surEnvoyee)
  useEffect(() => {
    rappel.current = surEnvoyee
    enAttenteRef.current = enAttente
  })

  // Les pistes partent l'une après l'autre (une seule barre de progression), puis les repères.
  // En cas d'échec, seul ce qui manque sera renvoyé.
  const envoyer = useCallback(
    async (prise: PriseEnregistree) => {
      if (!slug) return
      setEtat('envoi')
      let pistes = prise.pistes
      let marqueursEnvoyes = prise.marqueursEnvoyes
      const aEnvoyer = pistes.filter((p) => !p.envoyee)
      const total = aEnvoyer.reduce((s, p) => s + p.blob.size, 0) || 1
      let fait = 0
      try {
        for (let i = 0; i < aEnvoyer.length; i++) {
          const p = aEnvoyer[i]
          let dernier = -1
          // Un rendu par point de pourcentage, pas à chaque paquet envoyé.
          const suivre = (envoye: number) => {
            const pourcent = Math.min(100, Math.floor(((fait + envoye) / total) * 100))
            if (pourcent === dernier) return
            dernier = pourcent
            setProgression({ pourcent, piste: p.piste, rang: i + 1, nombre: aEnvoyer.length })
          }
          suivre(0)
          await api.envoyerPrise(slug, p.blob, p.ext, prise.duree, {
            ...(prise.prise ? { prise: prise.prise } : {}),
            ...(p.piste ? { piste: p.piste } : {}),
            progression: suivre,
          })
          fait += p.blob.size
          pistes = pistes.map((x) => (x === p ? { ...x, envoyee: true } : x))
        }
        if (prise.prise && prise.marqueurs.length && !marqueursEnvoyes) {
          await api.envoyerMarqueurs(slug, prise.prise, prise.marqueurs)
          marqueursEnvoyes = true
        }
        setEnAttente(null)
        toast(messageEnvoyee(prise))
        rappel.current()
      } catch (e) {
        const reste: PriseEnregistree = { ...prise, pistes, marqueursEnvoyes }
        if (monte.current) {
          setEnAttente({ ...reste, erreur: (e as Error).message })
          toast('L’envoi de la prise a échoué, elle est gardée')
        } else {
          telechargerPrise(reste, slug)
          toast('Envoi impossible : la prise est dans tes Téléchargements')
        }
      } finally {
        setProgression(null)
        setEtat('pret')
      }
    },
    [slug, toast],
  )
  const envoyerRef = useRef(envoyer)
  useEffect(() => {
    envoyerRef.current = envoyer
  })

  // Arrête toutes les pistes ensemble, puis envoie la prise (ou la jette).
  const terminer = useCallback(
    (ses: Session, jeter: boolean) => {
      if (ses.arretee) return
      ses.arretee = true
      ses.jeter = jeter
      const duree = (performance.now() - ses.t0) / 1000
      const marqueurs = jeter ? [] : [...(ses.marqueurs?.() ?? [])]
      if (session.current === ses) session.current = null
      verrou.current?.release().catch(() => {})
      verrou.current = null
      for (const p of ses.pistes) {
        if (p.rec.state === 'inactive') continue
        try {
          p.rec.stop()
        } catch {
          /* déjà arrêtée */
        }
      }
      void Promise.all(ses.pistes.map((p) => p.fin)).then((blobs) => {
        if (jeter) return
        const pistes = ses.pistes
          .map((p, i): PisteEnregistree => ({ piste: p.piste, blob: blobs[i], ext: p.format.ext, envoyee: false }))
          .filter((p) => p.blob.size > 0)
        if (!pistes.length) {
          setEtat('pret')
          toast('La prise est vide, rien à envoyer')
          return
        }
        void envoyerRef.current({ prise: ses.prise, duree, pistes, marqueurs, marqueursEnvoyes: false })
      })
    },
    [toast],
  )
  const terminerRef = useRef(terminer)
  useEffect(() => {
    terminerRef.current = terminer
  })

  // Démarre une prise sur une ou plusieurs sources. `horodater` donne aux pistes un horodatage commun
  // (mode atelier) ; `marqueurs` est lu à l'arrêt pour partir avec la prise.
  const demarrer = useCallback(
    (sources: SourceEnregistrement[], options: { horodater?: boolean; marqueurs?: () => Marqueur[] } = {}): boolean => {
      if (session.current || !sources.length) return false
      const ses: Session = {
        pistes: [],
        prise: options.horodater ? horodatagePrise() : null,
        t0: 0,
        arretee: false,
        jeter: false,
        marqueurs: options.marqueurs,
      }
      for (const s of sources) {
        const video = s.flux.getVideoTracks()[0]
        if (!video || video.readyState !== 'live') {
          toast(s.piste === 'ecran' ? 'Le partage de l’écran est coupé : choisis à nouveau la fenêtre' : 'La caméra ne filme plus : réessaie')
          return false
        }
        const reglages = video.getSettings()
        const pixels = (reglages.width ?? 1920) * (reglages.height ?? 1080)
        const audio = s.flux.getAudioTracks().length > 0
        const format = choisirFormat({ audio, pixels })
        if (!format) {
          toast('Ce navigateur ne sait pas enregistrer de vidéo')
          return false
        }
        let rec: MediaRecorder
        try {
          rec = new MediaRecorder(s.flux, {
            mimeType: format.mime,
            videoBitsPerSecond: debitVideo(s.piste, pixels),
            ...(audio ? { audioBitsPerSecond: 192_000 } : {}),
          })
        } catch (e) {
          toast(`Impossible de démarrer l’enregistrement : ${(e as Error).message}`)
          return false
        }
        const morceaux: Blob[] = []
        const nom = s.piste ? ` de la piste ${LIBELLES_PISTE[s.piste]}` : ''
        rec.ondataavailable = (e) => {
          if (e.data.size) morceaux.push(e.data)
        }
        rec.onerror = () => toast(`L’enregistrement${nom} s’est interrompu, on garde ce qui a été filmé`)
        const fin = new Promise<Blob>((resoudre) => {
          rec.onstop = () => {
            resoudre(new Blob(morceaux, { type: format.mime.split(';')[0] }))
            // Arrêt imprévu (partage de l'écran coupé, erreur) : toute la prise s'arrête et part.
            if (!ses.arretee) {
              setEtat('envoi')
              terminerRef.current(ses, false)
            }
          }
        })
        ses.pistes.push({ piste: s.piste, rec, format, fin })
      }
      // Toutes les pistes démarrent dans le même tick : elles partagent le même zéro.
      try {
        for (const p of ses.pistes) p.rec.start(1000)
      } catch (e) {
        ses.arretee = true
        ses.jeter = true
        for (const p of ses.pistes) {
          if (p.rec.state === 'inactive') continue
          try {
            p.rec.stop()
          } catch {
            /* déjà arrêtée */
          }
        }
        toast(`Impossible de démarrer l’enregistrement : ${(e as Error).message}`)
        return false
      }
      ses.t0 = performance.now()
      session.current = ses
      setDebut(ses.t0)
      setEtat('enregistrement')
      // L'écran ne doit pas se mettre en veille au milieu d'une longue prise.
      navigator.wakeLock
        ?.request('screen')
        .then((v) => {
          if (session.current === ses) verrou.current = v
          else v.release().catch(() => {})
        })
        .catch(() => {})
      return true
    },
    [toast],
  )

  const arreter = useCallback(() => {
    const ses = session.current
    if (!ses || ses.arretee) return
    setEtat('envoi')
    terminer(ses, false)
  }, [terminer])

  // Jette la prise en cours sans l'envoyer.
  const abandonner = useCallback(() => {
    const ses = session.current
    if (!ses || ses.arretee) return
    setEtat('pret')
    terminer(ses, true)
  }, [terminer])

  const reessayerEnvoi = useCallback(() => {
    const p = enAttenteRef.current
    if (p) void envoyer(p)
  }, [envoyer])

  const telechargerEnAttente = useCallback(() => {
    const p = enAttenteRef.current
    if (p) telechargerPrise(p, slug)
  }, [slug])

  const jeterEnAttente = useCallback(() => setEnAttente(null), [])

  // On quitte la page : une prise en cours est arrêtée puis envoyée quand même,
  // une prise dont l'envoi a échoué part dans les Téléchargements.
  useEffect(() => {
    monte.current = true
    return () => {
      monte.current = false
      const ses = session.current
      if (ses) terminerRef.current(ses, false)
      const p = enAttenteRef.current
      if (p) {
        telechargerPrise(p, slug)
        enAttenteRef.current = null
      }
      verrou.current?.release().catch(() => {})
      verrou.current = null
    }
  }, [slug])

  // Fermer l'onglet pendant une prise ou un envoi : le navigateur demande confirmation.
  const occupe = etat !== 'pret' || enAttente !== null
  useEffect(() => {
    if (!occupe) return
    const f = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', f)
    return () => window.removeEventListener('beforeunload', f)
  }, [occupe])

  return { etat, debut, enAttente, progression, demarrer, arreter, abandonner, reessayerEnvoi, telechargerEnAttente, jeterEnAttente }
}
