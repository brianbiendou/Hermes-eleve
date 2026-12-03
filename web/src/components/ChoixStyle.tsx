import { Clapperboard, Copy } from 'lucide-react'
import './choix-style.css'

export type StyleMontage = 'reference' | 'defaut'

// Le style du montage, choisi juste avant de lancer /montage (fenêtre Refaire et Recorder) :
// la grammaire de la vidéo d'origine (reference.md du remake) ou le style par défaut du pôle (contenu/styles/<pôle>/).
// Rangé dans projet.json (`styleMontage`) et passé au travail montage.
export default function ChoixStyle({ valeur, onChange, reference, origine }: {
  valeur: StyleMontage
  onChange: (s: StyleMontage) => void
  // reference.md existe : le style de la vidéo d'origine est disponible.
  reference: boolean
  // « @compte », pour dire de quelle vidéo on parle.
  origine?: string | null
}) {
  const options: { id: StyleMontage; titre: string; aide: string; I: typeof Copy; off?: boolean }[] = [
    {
      id: 'reference',
      titre: 'Le style de la vidéo d’origine',
      aide: reference
        ? `Mêmes zooms, mêmes coupes, mêmes sous-titres que ${origine || 'la vidéo que tu refais'}, avec tes images.`
        : 'Pas de relevé de la vidéo d’origine pour ce projet.',
      I: Copy,
      off: !reference,
    },
    { id: 'defaut', titre: 'Mon style par défaut', aide: 'Ton montage habituel, le même pour toutes tes vidéos.', I: Clapperboard },
  ]
  return (
    <div className="choix-style" role="radiogroup" aria-label="Style du montage">
      {options.map(({ id, titre, aide, I, off }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={valeur === id}
          disabled={off}
          className="choix-style-option"
          onClick={() => onChange(id)}
        >
          <I size={18} aria-hidden="true" />
          <span>
            <b>{titre}</b>
            <small>{aide}</small>
          </span>
        </button>
      ))}
    </div>
  )
}

// Le choix par défaut : celui déjà rangé dans le projet, sinon la vidéo d'origine quand elle a été relevée.
export const styleParDefaut = (deja: StyleMontage | undefined, reference: boolean): StyleMontage => deja ?? (reference ? 'reference' : 'defaut')
