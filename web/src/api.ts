import { useCallback, useEffect, useState } from 'react'

// Appel JSON : une réponse en erreur lève son message, lisible tel quel.
export async function api<T>(url: string, methode = 'GET', corps?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, {
      method: methode,
      headers: corps === undefined ? undefined : { 'content-type': 'application/json' },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    })
  } catch {
    throw new Error('Le serveur Hermes ne répond pas.')
  }
  if (r.status === 204) return undefined as T
  const json = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(json.erreur ?? `Erreur ${r.status}`)
  return json as T
}

// Données d'une page, rechargées à la demande et toutes les `periode` ms. `url` null : rien à charger.
export function useDonnees<T>(url: string | null, periode = 60_000) {
  const [donnees, setDonnees] = useState<T | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const charger = useCallback(async () => {
    if (!url) return
    setEnCours(true)
    try {
      setDonnees(await api<T>(url))
      setErreur(null)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setEnCours(false)
    }
  }, [url])
  useEffect(() => {
    if (!url) return
    charger()
    const t = setInterval(charger, periode)
    return () => clearInterval(t)
  }, [charger, periode, url])
  return { donnees, setDonnees, erreur, enCours, charger }
}
