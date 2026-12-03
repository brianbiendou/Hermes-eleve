import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, type Etat, type Idee, type Pole, type Projet, type ProjetResume } from './api'

// ---------- Événements du serveur (fichiers modifiés dans contenu/) ----------
type Ecouteur = (chemins: string[]) => void
const ecouteurs = new Set<Ecouteur>()
type Message = { type: string; [cle: string]: unknown }
const ecouteursMessages = new Set<(m: Message) => void>()
let socket: WebSocket | null = null

function connecterEvenements() {
  if (socket) return
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/evenements`
  socket = new WebSocket(url)
  socket.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data)
      if (msg.type === 'changement') for (const f of ecouteurs) f(msg.chemins)
      else for (const f of ecouteursMessages) f(msg)
    } catch {
      /* message illisible ignoré */
    }
  }
  socket.onclose = () => {
    socket = null
    setTimeout(connecterEvenements, 1500)
  }
}

export function useChangements(f: Ecouteur) {
  const ref = useRef(f)
  ref.current = f
  useEffect(() => {
    connecterEvenements()
    const e: Ecouteur = (c) => ref.current(c)
    ecouteurs.add(e)
    return () => {
      ecouteurs.delete(e)
    }
  }, [])
}

// Messages ponctuels du serveur (raccourci global Ctrl+Alt+M, état d'un outil…).
export function useMessageServeur(type: string, f: (m: Message) => void) {
  const ref = useRef(f)
  ref.current = f
  useEffect(() => {
    connecterEvenements()
    const e = (m: Message) => {
      if (m.type === type) ref.current(m)
    }
    ecouteursMessages.add(e)
    return () => {
      ecouteursMessages.delete(e)
    }
  }, [type])
}

// ---------- Routage par ancre (#/contenu/projets/mon-slug/script) ----------
export function useRoute() {
  // Dans Hermes, l'atelier vit sous #/contenu/.
  const lire = () => {
    const s = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
    if (s[0] === 'contenu') s.shift()
    return s
  }
  const [segments, setSegments] = useState(lire)
  useEffect(() => {
    const f = () => setSegments(lire())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return segments
}
export const aller = (...segments: (string | undefined | null)[]) => {
  const morceaux = segments.filter(Boolean).map(String)
  location.hash = '#/contenu/' + morceaux.map(encodeURIComponent).join('/')
}

// ---------- Préférences locales (non critiques) ----------
export function usePreference<T>(cle: string, defaut: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const brut = localStorage.getItem(`orch.${cle}`)
      return brut ? (JSON.parse(brut) as T) : defaut
    } catch {
      return defaut
    }
  })
  const maj = useCallback(
    (x: T) => {
      setV(x)
      try {
        localStorage.setItem(`orch.${cle}`, JSON.stringify(x))
      } catch {
        /* stockage indisponible */
      }
    },
    [cle],
  )
  return [v, maj] as const
}

// ---------- État global ----------
interface Contexte {
  etat: Etat | null
  erreur: string | null
  recharger: () => void
  // Le filtre de l'atelier : « toutes » tes marques, ou l'id de l'une d'elles.
  marque: string
  setMarque: (m: string) => void
  polesDuFiltre: Pole[]
  pole: (id?: string | null) => Pole | undefined
  toast: (msg: string) => void
}
const Ctx = createContext<Contexte | null>(null)

export function EtatProvider({ children }: { children: ReactNode }) {
  const [etat, setEtat] = useState<Etat | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [marqueChoisie, setMarque] = usePreference<string>('marque', TOUTES)
  const [message, setMessage] = useState<string | null>(null)
  const minuteur = useRef<number | undefined>(undefined)

  const recharger = useCallback(() => {
    api
      .etat()
      .then((e) => {
        setEtat(e)
        setErreur(null)
      })
      .catch((e) => setErreur(e.message))
  }, [])

  useEffect(recharger, [recharger])
  useChangements(() => {
    clearTimeout(minuteur.current)
    minuteur.current = window.setTimeout(recharger, 300)
  })

  const toast = useCallback((msg: string) => {
    setMessage(msg)
    window.setTimeout(() => setMessage((m) => (m === msg ? null : m)), 2600)
  }, [])

  const valeur = useMemo<Contexte>(() => {
    const poles = etat?.poles ?? []
    // Une marque retirée depuis : retour à toutes.
    const marque = marqueChoisie !== TOUTES && poles.length && !poles.some((p) => p.id === marqueChoisie) ? TOUTES : marqueChoisie
    return {
      etat,
      erreur,
      recharger,
      marque,
      setMarque,
      polesDuFiltre: marque === TOUTES ? poles : poles.filter((p) => p.id === marque),
      pole: (id) => poles.find((p) => p.id === id),
      toast,
    }
  }, [etat, erreur, recharger, marqueChoisie, setMarque, toast])

  return (
    <Ctx.Provider value={valeur}>
      {children}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </Ctx.Provider>
  )
}

export function useEtat() {
  const c = useContext(Ctx)
  if (!c) throw new Error('EtatProvider manquant')
  return c
}

// Un projet complet, rechargé dès que Claude ou toi modifiez un de ses fichiers.
export function useProjet(slug?: string | null) {
  const [projet, setProjet] = useState<Projet | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const minuteur = useRef<number | undefined>(undefined)
  const charger = useCallback(() => {
    if (!slug) return
    api
      .projet(slug)
      .then((p) => {
        setProjet(p)
        setErreur(null)
      })
      .catch((e) => setErreur(e.message))
  }, [slug])
  useEffect(() => {
    setProjet(null)
    charger()
  }, [charger])
  useChangements((chemins) => {
    if (!slug || !chemins.some((c) => c.startsWith(`projets/${slug}/`))) return
    clearTimeout(minuteur.current)
    minuteur.current = window.setTimeout(charger, 250)
  })
  return { projet, erreur, recharger: charger }
}

// « Toutes » : le filtre de l'atelier montre les idées et les projets de toutes tes marques.
export const TOUTES = 'toutes'

// Un projet ou une idée passe le filtre quand il est de la marque choisie (ou que toutes le sont).
export const dansLeFiltre = (p: Pick<ProjetResume, 'pole'> | Pick<Idee, 'pole'>, marque: string) => marque === TOUTES || p.pole === marque

// Les projets de la marque choisie (ou de toutes), sans les scripts rejetés.
export function useProjetsDuFiltre() {
  const { etat, marque } = useEtat()
  return useMemo(() => (etat?.projets ?? []).filter((p) => !p.rejete && dansLeFiltre(p, marque)), [etat, marque])
}
