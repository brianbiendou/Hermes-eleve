import { useEffect, useRef, useSyncExternalStore } from 'react'
import { listerTravaux, type TravailCourt } from '../../travaux'

// L'état des « Refaire » (travaux /remake), partagé par toutes les cartes de toutes les pages (Inspirations, Dernières
// vidéos…) : une seule lecture de GET /api/travaux?type=remake, relue toutes les 3 s tant qu'un travail tourne ou attend
// sa place. Les cartes y lisent « En cours… », « En attente, 2e dans la file » et « Voir le script ». La clé d'une carte :
// l'id de la vidéo de veille (contexte.video), ou « idee:<slug> » pour une idée (contexte.idee).
export type TypeRefaire = 'remake'

export interface EtatRemakes {
  // clé de la carte → le travail tourne.
  enCours: ReadonlySet<string>
  // clé → sa place dans la file (1 = la prochaine à partir).
  enFile: ReadonlyMap<string, number>
  // clé → le projet que le travail a créé (déjà scriptée, même si la veille ne le sait pas encore).
  faits: ReadonlyMap<string, string>
  // clé → quand son dernier travail a fini (ou démarré, s'il tourne encore) : l'ordre du filtre Transcrit.
  dates: ReadonlyMap<string, string>
}

export const cleTravail = (t: Pick<TravailCourt, 'contexte'>) => {
  const video = String(t.contexte?.video ?? '')
  if (video) return video
  const idee = String(t.contexte?.idee ?? '')
  return idee ? `idee:${idee}` : ''
}

function calculer(liste: TravailCourt[]): EtatRemakes {
  const enCours = new Set<string>()
  const enFile = new Map<string, number>()
  const faits = new Map<string, string>()
  const dates = new Map<string, string>()
  const vus = new Set<string>()
  // Du plus récent au plus ancien : le dernier travail d'une vidéo fait foi.
  for (const t of liste) {
    const cle = cleTravail(t)
    if (!cle || vus.has(cle)) continue
    vus.add(cle)
    if (t.statut === 'en-cours') enCours.add(cle)
    else if (t.statut === 'en-file') enFile.set(cle, t.rang ?? 1)
    else if (t.statut === 'fini' && typeof t.resultat?.slug === 'string') faits.set(cle, t.resultat.slug)
    // Un travail en erreur ou annulé ne date rien : la veille garde la date du projet (refaitLe).
    const quand = t.statut === 'fini' ? t.fin ?? t.debut : t.statut === 'en-cours' || t.statut === 'en-file' ? t.debut : null
    if (quand) dates.set(cle, quand)
  }
  return { enCours, enFile, faits, dates }
}

interface Magasin {
  etat: EtatRemakes
  signature: string
  abonnes: Set<() => void>
  surFins: Set<(cle: string) => void>
  minuteur?: ReturnType<typeof setTimeout>
  enVol: Promise<void> | null
}
const magasins = new Map<TypeRefaire, Magasin>()
function magasin(type: TypeRefaire): Magasin {
  let m = magasins.get(type)
  if (!m) {
    m = { etat: { enCours: new Set(), enFile: new Map(), faits: new Map(), dates: new Map() }, signature: '', abonnes: new Set(), surFins: new Set(), enVol: null }
    magasins.set(type, m)
  }
  return m
}

function planifier(type: TypeRefaire) {
  const m = magasin(type)
  clearTimeout(m.minuteur)
  if (m.abonnes.size && m.etat.enCours.size + m.etat.enFile.size) m.minuteur = setTimeout(() => relire(type), 3000)
}

function relire(type: TypeRefaire): Promise<void> {
  const m = magasin(type)
  if (m.enVol) return m.enVol
  m.enVol = (async () => {
    try {
      const suivant = calculer(await listerTravaux(type))
      const sig = JSON.stringify([[...suivant.enCours].sort(), [...suivant.enFile].sort(), [...suivant.faits].sort(), [...suivant.dates].sort()])
      if (sig !== m.signature) {
        const avant = m.etat
        m.etat = suivant
        m.signature = sig
        // Un travail qui ne tourne plus (fini, en erreur, annulé) : la page relit sa veille pour l'étape du projet.
        for (const v of [...avant.enCours, ...avant.enFile.keys()]) if (!suivant.enCours.has(v) && !suivant.enFile.has(v)) m.surFins.forEach((f) => f(v))
        m.abonnes.forEach((f) => f())
      }
    } catch {
      // Sans la liste, les cartes gardent leur état : un clic retrouve quand même le travail.
    } finally {
      m.enVol = null
      planifier(type)
    }
  })()
  return m.enVol
}

// Relit maintenant (après un clic sur Refaire, une fenêtre qui se ferme…) : un type, sinon tous ceux qu'une page suit.
export function rafraichirRemakes(type?: TypeRefaire): Promise<void> {
  if (type) return relire(type)
  return Promise.all([...magasins.keys()].map(relire)).then(() => undefined)
}

const abonneurs = new Map<TypeRefaire, (f: () => void) => () => void>()
function abonneur(type: TypeRefaire) {
  let a = abonneurs.get(type)
  if (!a) {
    a = (f: () => void) => {
      const m = magasin(type)
      m.abonnes.add(f)
      if (m.abonnes.size === 1) relire(type)
      return () => {
        m.abonnes.delete(f)
        if (!m.abonnes.size) clearTimeout(m.minuteur)
      }
    }
    abonneurs.set(type, a)
  }
  return a
}

// L'état des travaux Refaire.
export function useRemakes(type: TypeRefaire = 'remake') {
  return useSyncExternalStore(abonneur(type), () => magasin(type).etat)
}

// Appelé quand un travail d'une carte cesse de tourner ou d'attendre.
export function useFinRemake(f: (cle: string) => void, type: TypeRefaire = 'remake') {
  const ref = useRef(f)
  ref.current = f
  useEffect(() => {
    const e = (v: string) => ref.current(v)
    const m = magasin(type)
    m.surFins.add(e)
    return () => {
      m.surFins.delete(e)
    }
  }, [type])
}
