import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import type { PlateformeVeille } from './types'

// Réponse de /api/reseaux/<réseau>/releve (server/releves.mjs) : le relevé à la demande de ce réseau.
export type IssueReleve = 'ok' | 'alerte' | 'connexion' | 'vide' | 'erreur'
export interface ResumeReleve {
  issue: IssueReleve
  texte: string
  nouveaux: number | null
  // requise (pas de session dans le Chrome de Hermes), captcha…
  connexion: string | null
  // La commande de connexion à lancer une fois, quand le réseau l'attend.
  commande: string | null
  bilan: string | null
  erreurs: string[]
}
export interface Releve {
  plateforme: PlateformeVeille
  marque?: string
  statut: 'aucun' | 'en-cours' | 'fini' | 'erreur'
  message?: string
  debut?: string
  fin?: string | null
  derniereLigne?: string | null
  resume?: ResumeReleve | null
  // Réponse d'un clic : vrai si un relevé de ce réseau tournait déjà (rien n'a été relancé).
  deja?: boolean
}

const SUIVI = 3000

// Le relevé d'un réseau : son état, suivi toutes les 3 s tant qu'il tourne. surFin est appelé une fois par relevé que la
// page a vu tourner (lancé ici, ou déjà en cours à l'ouverture), pas pour un relevé fini avant qu'on arrive.
export function useReleve(plateforme: PlateformeVeille, surFin: (r: Releve) => void) {
  const [releve, setReleve] = useState<Releve | null>(null)
  const [demande, setDemande] = useState(false)
  const fin = useRef(surFin)
  useEffect(() => {
    fin.current = surFin
  }, [surFin])
  // Le début du relevé vu en cours, le plus récent reçu, et le dernier conclu : une réponse partie avant une autre plus
  // récente (une lecture lente doublée par un clic) n'efface jamais l'état ni ne conclut deux fois.
  const vu = useRef<string | null>(null)
  const plusRecent = useRef('')
  const conclu = useRef<string | null>(null)

  const recevoir = useCallback((r: Releve) => {
    const debut = r.debut ?? ''
    if (debut < plusRecent.current) return
    if (r.statut === 'en-cours' && conclu.current === debut) return
    plusRecent.current = debut
    setReleve(r)
    if (r.statut === 'en-cours') vu.current = debut
    else if (vu.current !== null) {
      vu.current = null
      if (r.statut === 'fini' || r.statut === 'erreur') {
        conclu.current = debut
        fin.current(r)
      }
    }
  }, [])

  const lire = useCallback(async () => {
    try {
      recevoir(await api<Releve>(`/api/reseaux/${plateforme}/releve`))
    } catch {
      // Le serveur ne répond pas : la lecture suivante réessaie.
    }
  }, [plateforme, recevoir])

  useEffect(() => {
    vu.current = null
    plusRecent.current = ''
    conclu.current = null
    setReleve(null)
    lire()
  }, [lire])

  const tourne = releve?.statut === 'en-cours'
  useEffect(() => {
    if (!tourne) return
    const t = setInterval(lire, SUIVI)
    return () => clearInterval(t)
  }, [tourne, lire])

  const lancer = useCallback(async (marque: string) => {
    setDemande(true)
    try {
      const r = await api<Releve>(`/api/reseaux/${plateforme}/releve`, 'POST', { marque })
      recevoir(r)
      return r
    } finally {
      setDemande(false)
    }
  }, [plateforme, recevoir])

  return { releve, occupe: tourne || demande, lancer }
}
