import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { decouper } from './alignement'

// ---------- Types minimaux de la Web Speech API (absente des types DOM) ----------
interface AlternativeVocale {
  readonly transcript: string
  readonly confidence: number
}
interface ResultatVocal {
  readonly isFinal: boolean
  readonly length: number
  readonly [i: number]: AlternativeVocale | undefined
}
interface ListeResultatsVocaux {
  readonly length: number
  readonly [i: number]: ResultatVocal
}
interface EvenementResultatVocal extends Event {
  readonly resultIndex: number
  readonly results: ListeResultatsVocaux
}
interface EvenementErreurVocale extends Event {
  readonly error: string
  readonly message: string
}
interface ReconnaissanceVocale extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: ((e: Event) => void) | null
  onresult: ((e: EvenementResultatVocal) => void) | null
  onerror: ((e: EvenementErreurVocale) => void) | null
  onend: ((e: Event) => void) | null
  // Les navigateurs récents acceptent une piste audio ; les autres ignorent l'argument.
  start(piste?: MediaStreamTrack): void
  stop(): void
  abort(): void
}
type ConstructeurReconnaissance = new () => ReconnaissanceVocale

export function constructeurReconnaissance(): ConstructeurReconnaissance | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: ConstructeurReconnaissance
    webkitSpeechRecognition?: ConstructeurReconnaissance
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export type EtatSuivi = 'arret' | 'demarrage' | 'ecoute' | 'erreur'

// Ce que la reconnaissance vient d'entendre, pour l'afficher tel quel (la partie provisoire peut encore changer).
export type Entendu = { definitif: string; provisoire: string; t: number }
export type AbonnementEntendu = (rappel: (e: Entendu | null) => void) => () => void

// Sans « start » au bout de ce délai, la reconnaissance est bloquée (permission, service) : on le dit.
const DELAI_DEMARRAGE = 6000

// Écoute en continu et transmet les derniers mots entendus (normalisés), résultats
// provisoires compris, pour que le téléprompteur suive au mot près.
export function useSuiviVoix({
  actif,
  piste,
  surEntendus,
}: {
  actif: boolean
  piste: MediaStreamTrack | null
  surEntendus: (mots: string[]) => void
}) {
  const Constructeur = useMemo(constructeurReconnaissance, [])
  const [etat, setEtat] = useState<EtatSuivi>('arret')
  const [erreur, setErreur] = useState<string | null>(null)
  const rappel = useRef(surEntendus)
  useEffect(() => {
    rappel.current = surEntendus
  })
  // Tout ce qui précède la barrière est déjà « consommé » (navigation manuelle, début de prise).
  const barriere = useRef({ resultat: 0, mots: 0 })
  const dernier = useRef({ resultats: 0, motsDernier: 0 })
  // Transcription en direct : passée aux abonnés sans repasser par React (pas de rendu du Recorder à chaque mot).
  const abonnes = useRef(new Set<(e: Entendu | null) => void>())
  const entendu = useRef<Entendu | null>(null)
  const diffuser = useCallback((e: Entendu | null) => {
    entendu.current = e
    for (const f of abonnes.current) f(e)
  }, [])
  const abonner = useCallback<AbonnementEntendu>((rappel) => {
    abonnes.current.add(rappel)
    rappel(entendu.current)
    return () => {
      abonnes.current.delete(rappel)
    }
  }, [])

  useEffect(() => {
    if (!actif || !Constructeur) {
      setEtat('arret')
      setErreur(null)
      return
    }
    const C = Constructeur
    let fini = false
    let definitif = false
    let rec: ReconnaissanceVocale | null = null
    let minuteur: number | undefined
    let surveillance: number | undefined
    let echecs = 0
    let debutSession = 0
    let erreurAffichee = false
    let clone: MediaStreamTrack | null = null
    let avecPiste = piste !== null && piste.readyState === 'live'

    const signaler = (msg: string | null) => {
      erreurAffichee = msg !== null
      setErreur(msg)
    }
    const fatal = (msg: string) => {
      definitif = true
      signaler(msg)
      setEtat('erreur')
    }
    const relancer = (delai: number) => {
      window.clearTimeout(minuteur)
      minuteur = window.setTimeout(lancer, delai)
    }

    // Le navigateur peut rester muet (ni start ni erreur) : on prévient au lieu d'attendre en silence.
    const surveiller = () => {
      window.clearTimeout(surveillance)
      surveillance = window.setTimeout(() => {
        if (!fini && !definitif) signaler('La reconnaissance vocale ne démarre pas : vérifie que le micro est autorisé pour cette page.')
      }, DELAI_DEMARRAGE)
    }

    function lancer() {
      if (fini || definitif) return
      let r: ReconnaissanceVocale
      try {
        r = new C()
      } catch {
        fatal('La reconnaissance vocale ne peut pas démarrer dans ce navigateur.')
        return
      }
      rec = r
      r.lang = 'fr-FR'
      r.continuous = true
      r.interimResults = true
      r.maxAlternatives = 1
      r.onstart = () => {
        window.clearTimeout(surveillance)
        if (erreurAffichee && !echecs) signaler(null)
        debutSession = performance.now()
        barriere.current = { resultat: 0, mots: 0 }
        dernier.current = { resultats: 0, motsDernier: 0 }
        setEtat('ecoute')
      }
      r.onresult = (e) => {
        echecs = 0
        if (erreurAffichee) signaler(null)
        const res = e.results
        const b = barriere.current
        const mots: string[] = []
        let motsDernier = 0
        for (let i = Math.max(b.resultat, res.length - 4); i < res.length; i++) {
          const tous = decouper(res[i][0]?.transcript ?? '')
          if (i === res.length - 1) motsDernier = tous.length
          mots.push(...(i === b.resultat ? tous.slice(b.mots) : tous))
        }
        dernier.current = { resultats: res.length, motsDernier }
        if (mots.length) rappel.current(mots.slice(-10))
        let definitifs = ''
        let provisoire = ''
        for (let i = Math.max(0, res.length - 3); i < res.length; i++) {
          const t = (res[i][0]?.transcript ?? '').trim()
          if (!t) continue
          if (res[i].isFinal) definitifs += `${definitifs ? ' ' : ''}${t}`
          else provisoire += `${provisoire ? ' ' : ''}${t}`
        }
        if (definitifs || provisoire) diffuser({ definitif: definitifs, provisoire, t: performance.now() })
      }
      r.onerror = (e) => {
        switch (e.error) {
          case 'no-speech':
          case 'aborted':
            return
          case 'audio-capture':
          case 'not-allowed':
          case 'service-not-allowed':
            // Le navigateur refuse peut-être la piste du micro choisi : on réessaie avec le micro par défaut.
            if (avecPiste) {
              avecPiste = false
              return
            }
            fatal(
              e.error === 'audio-capture'
                ? 'Le micro est indisponible pour le suivi de la voix.'
                : 'Le navigateur refuse la reconnaissance vocale : autorise le micro pour cette page.',
            )
            return
          case 'network':
            echecs++
            if (echecs >= 5) fatal('Le suivi de la voix a besoin d’Internet (service de reconnaissance du navigateur).')
            else signaler('Service de reconnaissance injoignable, nouvel essai…')
            return
          case 'language-not-supported':
            fatal('Le français n’est pas disponible pour la reconnaissance vocale de ce navigateur.')
            return
          default:
            // Erreur imprévue : on la montre (sinon le suivi semble marcher alors qu'il est muet) et on relance.
            echecs++
            signaler(`Reconnaissance vocale en erreur (${e.error}), nouvel essai…`)
        }
      }
      r.onend = () => {
        if (fini) return
        if (definitif) {
          setEtat('erreur')
          return
        }
        // Chrome coupe la session régulièrement (silence, durée) : on relance aussitôt,
        // en espaçant si les sessions échouent ou s'enchaînent trop vite.
        setEtat('demarrage')
        const courte = performance.now() - debutSession < 1000
        relancer(echecs ? Math.min(8000, 500 * 2 ** echecs) : courte ? 600 : 100)
      }
      setEtat((x) => (x === 'ecoute' ? x : 'demarrage'))
      surveiller()
      try {
        if (avecPiste && piste) {
          clone ??= piste.clone()
          r.start(clone)
        } else r.start()
      } catch {
        if (avecPiste) {
          avecPiste = false
          try {
            r.start()
          } catch {
            echouerDemarrage()
          }
        } else echouerDemarrage()
      }
    }
    function echouerDemarrage() {
      echecs++
      if (echecs >= 5) fatal('La reconnaissance vocale refuse de démarrer : recharge la page.')
      else relancer(1000)
    }

    lancer()
    return () => {
      fini = true
      window.clearTimeout(minuteur)
      window.clearTimeout(surveillance)
      diffuser(null)
      if (rec) {
        rec.onstart = null
        rec.onresult = null
        rec.onerror = null
        rec.onend = null
        try {
          rec.abort()
        } catch {
          /* déjà arrêtée */
        }
      }
      clone?.stop()
      setEtat('arret')
    }
  }, [actif, Constructeur, piste, diffuser])

  // Ignore tout ce qui a été entendu jusqu'ici (après un déplacement manuel ou au début d'une prise).
  const oublier = useCallback(() => {
    const d = dernier.current
    barriere.current = d.resultats ? { resultat: d.resultats - 1, mots: d.motsDernier } : { resultat: 0, mots: 0 }
  }, [])

  return { disponible: Constructeur !== null, etat, erreur, oublier, abonner }
}
