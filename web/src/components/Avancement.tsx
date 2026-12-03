import { useEffect, useState } from 'react'
import { Check, Circle, Hourglass, LoaderCircle, RotateCcw, Square, TriangleAlert, X } from 'lucide-react'
import { texteFile, type Travail } from '../travaux'
import './avancement.css'

const duree = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`
}

// L'avancement d'un travail de Claude : les étapes qui se cochent, ce qu'il fait à l'instant, le temps passé.
// En file : sa place et un bouton pour le retirer. En erreur ou annulé : le message et, si on le passe, un bouton pour relancer.
export default function Avancement({ travail, onRelancer, onAnnuler }: {
  travail: Travail
  onRelancer?: () => void
  onAnnuler?: () => void
}) {
  const [maintenant, setMaintenant] = useState(() => Date.now())
  const enCours = travail.statut === 'en-cours'
  const enFile = travail.statut === 'en-file'
  useEffect(() => {
    if (!enCours && !enFile) return
    const t = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(t)
  }, [enCours, enFile])
  const ecoule = (travail.fin ? Date.parse(travail.fin) : maintenant) - Date.parse(travail.debut)

  return (
    <div className={`avancement${enFile ? ' en-file' : ''}`} aria-live="polite">
      {enFile && (
        <p className="avancement-file" role="status">
          <Hourglass size={16} />
          <span>
            <b>{texteFile(travail.rang)}</b>
            <span>Claude s’y met dès qu’une place se libère. Tu peux fermer et faire autre chose.</span>
          </span>
        </p>
      )}
      <ol className="avancement-etapes">
        {travail.etapes.map((e) => (
          <li key={e.id} className={`avancement-etape ${e.statut}`}>
            {e.statut === 'fait' ? <Check size={16} /> : e.statut === 'en-cours' && enCours ? <LoaderCircle size={16} className="tourne" /> : <Circle size={16} />}
            <span>{e.titre}</span>
          </li>
        ))}
      </ol>
      {enCours && (
        <p className="avancement-maintenant">
          <span>{travail.message}</span>
          {travail.derniereAction && <span className="avancement-action">{travail.derniereAction}</span>}
        </p>
      )}
      {(travail.statut === 'erreur' || travail.statut === 'annule') && (
        <p className="avancement-erreur" role="alert">
          <TriangleAlert size={16} />
          <span>{travail.message}</span>
        </p>
      )}
      <div className="avancement-pied">
        <span className="avancement-temps">{enFile ? `Dans la file depuis ${duree(ecoule)}` : enCours ? `Claude travaille depuis ${duree(ecoule)}` : `Fait en ${duree(ecoule)}`}</span>
        {enCours && onAnnuler && (
          <button type="button" className="bouton" onClick={onAnnuler}><Square size={14} />Arrêter</button>
        )}
        {enFile && onAnnuler && (
          <button type="button" className="bouton" onClick={onAnnuler}><X size={14} />Retirer de la file</button>
        )}
        {!enCours && !enFile && travail.statut !== 'fini' && onRelancer && (
          <button type="button" className="bouton" onClick={onRelancer}><RotateCcw size={14} />Relancer</button>
        )}
      </div>
    </div>
  )
}
