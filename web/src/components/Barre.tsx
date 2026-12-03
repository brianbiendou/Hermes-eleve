import { useEffect, useState } from 'react'
import { ChevronDown, Menu, X } from 'lucide-react'
import type { Section } from '../navigation'

function Groupe({ section, chemin, fermer }: { section: Section; chemin: string; fermer: () => void }) {
  const dedans = chemin === section.chemin || chemin.startsWith(section.chemin + '/')
  // Toutes les sections démarrent repliées : tu les déplies toi-même. Arriver sur l'une de leurs pages (lien, Accueil,
  // Planning…) la déplie.
  const [ouvert, setOuvert] = useState(dedans)
  useEffect(() => {
    if (dedans) setOuvert(true)
  }, [dedans])
  const I = section.icone
  if (!section.enfants) {
    return (
      <a className="lien-section" href={`#${section.chemin}`} aria-current={dedans ? 'page' : undefined} onClick={fermer}>
        <I size={20} style={section.teinte ? { color: section.teinte } : undefined} />
        {section.nom}
      </a>
    )
  }
  return (
    <div className="groupe">
      {section.groupe ? <span className="titre-groupe">{section.groupe}</span> : null}
      <button type="button" className="lien-section" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        <I size={20} style={{ color: section.teinte }} />
        {section.nom}
        <ChevronDown size={16} className="chevron" />
      </button>
      {ouvert ? (
        <div className="sous-liens">
          {section.enfants.map((e) => {
            const E = e.icone
            return (
              <a key={e.chemin} href={`#${e.chemin}`} aria-current={chemin === e.chemin || chemin.startsWith(e.chemin + '/') ? 'page' : undefined} onClick={fermer}>
                <E size={17} />
                {e.nom}
              </a>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export default function Barre({ chemin, navigation }: { chemin: string; navigation: Section[] }) {
  const [ouverte, setOuverte] = useState(false)
  return (
    <>
      <div className="barre-mobile">
        <button type="button" className="bouton-icone" aria-label="Ouvrir le menu" onClick={() => setOuverte(true)}>
          <Menu size={20} />
        </button>
        <span className="logo">H</span>
        <b>Hermes</b>
      </div>
      <nav className={ouverte ? 'barre ouverte' : 'barre'} aria-label="Navigation">
        <div className="marque">
          <span className="logo">H</span>
          <b>Hermes</b>
          <button type="button" className="bouton-icone fermer" aria-label="Fermer le menu" onClick={() => setOuverte(false)}>
            <X size={20} />
          </button>
        </div>
        <div className="liens">
          {navigation.map((s) => (
            <Groupe key={s.chemin} section={s} chemin={chemin} fermer={() => setOuverte(false)} />
          ))}
        </div>
      </nav>
      {ouverte ? <div className="voile" onClick={() => setOuverte(false)} /> : null}
    </>
  )
}
