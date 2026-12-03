import { Mic, MicOff } from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import { Vumetre } from './Reglages'
import type { AbonnementEntendu, Entendu, EtatSuivi } from './useSuiviVoix'

// Au-delà, ce qui a été entendu n'est plus « en direct » : on revient à l'invitation à parler.
const FRAICHEUR = 5000
const MOTS_AFFICHES = 14

// Garde la fin de la phrase : le bandeau tient sur une ligne, les derniers mots comptent.
function queue(definitif: string, provisoire: string) {
  const mots = (texte: string, provisoire: boolean) => texte.split(/\s+/).filter(Boolean).map((m) => ({ m, provisoire }))
  const tous = [...mots(definitif, false), ...mots(provisoire, true)]
  const gardes = tous.slice(-MOTS_AFFICHES)
  const joindre = (p: boolean) => gardes.filter((x) => x.provisoire === p).map((x) => x.m).join(' ')
  return { coupe: tous.length > gardes.length, definitif: joindre(false), provisoire: joindre(true) }
}

// Bandeau sous le téléprompteur : l'état du suivi, les derniers mots entendus et le niveau du micro,
// pour voir tout de suite que la reconnaissance marche (ou pourquoi elle ne marche pas).
export default memo(function TranscriptionVoix({
  disponible,
  etat,
  erreur,
  abonner,
  piste,
}: {
  disponible: boolean
  etat: EtatSuivi
  erreur: string | null
  abonner: AbonnementEntendu
  piste: MediaStreamTrack | null
}) {
  const [entendu, setEntendu] = useState<Entendu | null>(null)
  useEffect(() => abonner(setEntendu), [abonner])
  // Silence prolongé : on efface, pour que le bandeau ne montre jamais de vieux mots comme s'ils étaient frais.
  useEffect(() => {
    if (!entendu) return
    const id = window.setTimeout(() => setEntendu(null), Math.max(0, FRAICHEUR - (performance.now() - entendu.t)))
    return () => window.clearTimeout(id)
  }, [entendu])

  const enPanne = !disponible || etat === 'erreur'
  let contenu
  if (!disponible) contenu = <span className="rc-entendu-alerte">La reconnaissance vocale n’existe pas dans ce navigateur : ouvre l’orchestrateur dans Chrome.</span>
  else if (erreur) contenu = <span className="rc-entendu-alerte">{erreur}</span>
  else if (etat !== 'ecoute') contenu = <span className="rc-entendu-attente">Démarrage de la reconnaissance vocale…</span>
  else if (!entendu) contenu = <span className="rc-entendu-attente">J’écoute. Parle : tes mots s’affichent ici.</span>
  else {
    const q = queue(entendu.definitif, entendu.provisoire)
    contenu = (
      <>
        <span className="rc-entendu-libelle">J’entends :</span>{' '}
        <span className="rc-entendu-texte">
          {q.coupe && '… '}
          {q.definitif}
          {q.definitif && q.provisoire && ' '}
          {q.provisoire && <span className="rc-entendu-provisoire">{q.provisoire}</span>}
        </span>
      </>
    )
  }

  return (
    <div className="rc-entendu" data-panne={enPanne || Boolean(erreur) || undefined} role="status" aria-live="polite" aria-label="Suivi de la voix">
      {enPanne ? <MicOff size={14} aria-hidden="true" className="rc-entendu-icone" /> : <Mic size={14} aria-hidden="true" className="rc-entendu-icone" />}
      <div className="rc-entendu-vu">
        <Vumetre piste={piste} compact />
      </div>
      <p className="rc-entendu-ligne">{contenu}</p>
    </div>
  )
})
