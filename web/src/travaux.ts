import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

// Un travail de Claude en arrière-plan (server/travaux.mjs) : Refaire, montage, revue, programmation.
// « en-file » : toutes les places de son groupe sont prises (3 remakes, 1 rendu…) ; il part tout seul à son tour.
export type EtapeTravail = { id: string; titre: string; statut: 'a-faire' | 'en-cours' | 'fait' }
export type Travail = {
  id: string
  type: string
  titre: string
  commande: string
  contexte: Record<string, unknown> | null
  statut: 'en-cours' | 'en-file' | 'fini' | 'erreur' | 'annule'
  // Place dans la file (1 = le prochain à partir), null hors de la file.
  rang?: number | null
  etapes: EtapeTravail[]
  etape: string | null
  message: string
  resultat: Record<string, unknown> | null
  derniereAction: string | null
  debut: string
  fin: string | null
}
export type TravailCourt = Pick<Travail, 'id' | 'type' | 'statut' | 'rang' | 'contexte' | 'resultat' | 'debut' | 'fin'>

export const lancerTravail = (type: string, params: Record<string, unknown>) => api<Travail>('/api/travaux', 'POST', { type, ...params })
export const annulerTravail = (id: string) => api<Travail>(`/api/travaux/${encodeURIComponent(id)}/annuler`, 'POST')
export const listerTravaux = (type: string) => api<{ travaux: TravailCourt[] }>(`/api/travaux?type=${encodeURIComponent(type)}`).then((r) => r.travaux)

// Un travail qui attend encore Claude : il tourne, ou il attend sa place dans la file.
export const travailActif = (t: Pick<Travail, 'statut'> | null | undefined) => t?.statut === 'en-cours' || t?.statut === 'en-file'
// « En attente, 2e dans la file » ; le premier est le prochain à partir.
export const texteFile = (rang: number | null | undefined) => `En attente, ${!rang || rang <= 1 ? '1re' : `${rang}e`} dans la file`

// Suit un travail : relu toutes les 1,5 s tant qu'il tourne ou attend sa place, plus du tout ensuite.
// `id` null : rien à suivre. Un travail introuvable (jamais lancé) donne `travail` null sans erreur.
export function useTravail(id: string | null) {
  const [travail, setTravail] = useState<Travail | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [charge, setCharge] = useState(false)
  const relire = useCallback(async () => {
    if (!id) return
    try {
      setTravail(await api<Travail>(`/api/travaux/${encodeURIComponent(id)}`))
      setErreur(null)
    } catch (e) {
      const m = (e as Error).message
      if (/introuvable/i.test(m)) setTravail(null)
      else setErreur(m)
    } finally {
      setCharge(true)
    }
  }, [id])
  useEffect(() => {
    setTravail(null)
    setCharge(false)
    relire()
  }, [relire])
  const enCours = travailActif(travail)
  useEffect(() => {
    if (!enCours) return
    const t = setInterval(relire, 1500)
    return () => clearInterval(t)
  }, [enCours, relire])
  return { travail, setTravail, erreur, charge, relire }
}
