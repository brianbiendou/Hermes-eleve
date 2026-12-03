import { useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { hhmm, instant, parties } from '../../temps'
import { logo, nomPlateforme, type Marque } from './types'

export default function NouveauPost({ marques, fuseau, maintenant, fermer, cree }: {
  marques: Marque[]
  fuseau: string
  maintenant: number
  fermer: () => void
  cree: () => void
}) {
  const now = parties(maintenant + 3600_000, fuseau)
  const [titre, setTitre] = useState('')
  const [comptes, setComptes] = useState<Set<string>>(new Set())
  const [enBanque, setEnBanque] = useState(false)
  const [jour, setJour] = useState(now.jour)
  const [heure, setHeure] = useState(hhmm(now.heure, 0))
  const [erreur, setErreur] = useState<string | null>(null)
  const [envoi, setEnvoi] = useState(false)

  const basculer = (cle: string) => {
    const s = new Set(comptes)
    s.has(cle) ? s.delete(cle) : s.add(cle)
    setComptes(s)
  }

  async function envoyer(e: FormEvent) {
    e.preventDefault()
    const [h, m] = heure.split(':').map(Number)
    setEnvoi(true)
    try {
      const r = await fetch('/api/publications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ titre, comptes: [...comptes], quand: enBanque ? null : instant(jour, h, m, fuseau) }),
      })
      if (!r.ok) throw new Error((await r.json()).erreur ?? 'Création impossible')
      cree()
    } catch (x) {
      setErreur((x as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <div className="modale-fond" onMouseDown={(e) => e.target === e.currentTarget && fermer()}>
      <form className="modale carte" onSubmit={envoyer} onKeyDown={(e) => e.key === 'Escape' && fermer()}>
        <div className="modale-tete">
          <h2>Nouveau post</h2>
          <button type="button" className="bouton-icone" aria-label="Fermer" onClick={fermer}><X size={18} /></button>
        </div>
        <label className="etiquette">
          Titre
          <input autoFocus className="champ" value={titre} maxLength={200} onChange={(e) => setTitre(e.target.value)} placeholder="Ex. Claude a monté ma vidéo tout seul" />
        </label>
        <div className="etiquette">
          Comptes
          <div className="choix-comptes">
            {marques.map((m) => (
              <div key={m.id}>
                <small>{m.nom}</small>
                {m.comptes.map((c) => {
                  const L = logo(c.plateforme)
                  return (
                    <button key={c.cle} type="button" className="puce" aria-pressed={comptes.has(c.cle)} onClick={() => basculer(c.cle)}>
                      <L size={15} />{nomPlateforme(c.plateforme)}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
        <label className="case-texte">
          <input type="checkbox" checked={enBanque} onChange={(e) => setEnBanque(e.target.checked)} />
          Pas encore de date : le mettre dans la banque
        </label>
        {enBanque ? null : (
          <div className="ligne-champs">
            <label className="etiquette">Jour<input type="date" className="champ" value={jour} required onChange={(e) => setJour(e.target.value)} /></label>
            <label className="etiquette">Heure<input type="time" className="champ" value={heure} required onChange={(e) => setHeure(e.target.value)} /></label>
          </div>
        )}
        {erreur ? <p className="ton-rouge">{erreur}</p> : null}
        <div className="modale-pied">
          <button type="button" className="bouton" onClick={fermer}>Annuler</button>
          <button type="submit" className="bouton principal" disabled={envoi || !titre.trim() || !comptes.size}>
            {enBanque ? 'Mettre en banque' : 'Programmer'}
          </button>
        </div>
      </form>
    </div>
  )
}
