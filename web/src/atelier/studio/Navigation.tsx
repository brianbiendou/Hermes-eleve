import { Search } from 'lucide-react'
import { useMemo } from 'react'
import type { Projet, ProjetResume, Version } from '../api'
import { useEtat } from '../etat'
import { dateVersion, pluriel, sansAccents } from './outils'

export const lienStudio = (...segments: string[]) => '#/contenu/' + ['studio', ...segments].map(encodeURIComponent).join('/')

// À revoir d'abord, puis le reste dans l'ordre du serveur (plus récents en premier).
export function trierVideos(liste: ProjetResume[]): ProjetResume[] {
  return [...liste].sort((a, b) => Number(b.statut === 'revue') - Number(a.statut === 'revue'))
}

function resumeRetours(projet: Projet, v: Version): string {
  const liste = projet.revues[v.nom]?.commentaires ?? []
  if (!liste.length) return 'Aucun retour'
  const ouverts = liste.filter((c) => c.statut === 'ouvert').length
  return ouverts ? `${pluriel(liste.length, 'retour', 'retours')}, ${ouverts} ouvert${ouverts > 1 ? 's' : ''}` : `${pluriel(liste.length, 'retour', 'retours')}, tout résolu`
}

export default function Navigation({
  projet,
  version,
  nouvelle,
  recherche,
  setRecherche,
}: {
  projet: Projet
  version: Version
  nouvelle: string | null
  recherche: string
  setRecherche: (s: string) => void
}) {
  const { etat, pole } = useEtat()
  const versions = [...projet.versionsDetail].reverse()
  const videos = useMemo(() => {
    const q = sansAccents(recherche.trim())
    const autres = (etat?.projets ?? []).filter((p) => p.slug !== projet.slug && p.versions.length > 0)
    return trierVideos(q ? autres.filter((p) => sansAccents(`${p.titre} ${p.slug}`).includes(q)) : autres)
  }, [etat, projet.slug, recherche])
  const total = (etat?.projets ?? []).filter((p) => p.slug !== projet.slug && p.versions.length > 0).length

  return (
    <nav className="st-gauche" aria-label="Versions et vidéos">
      <section>
        <h2 className="st-section">
          Versions <span className="mono discret">{versions.length}</span>
        </h2>
        <ul className="st-liste-nav">
          {versions.map((v) => (
            <li key={v.nom}>
              <a href={lienStudio(projet.slug, v.nom)} className="st-version" aria-current={v.nom === version.nom ? 'page' : undefined}>
                <span className="st-version-haut">
                  <b>{v.nom}</b>
                  {v.nom === nouvelle && <span className="st-nouveau">Nouvelle</span>}
                  <span className="date">{dateVersion(v.date)}</span>
                </span>
                <span className="st-version-retours">{resumeRetours(projet, v)}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="st-section-videos">
        <h2 className="st-section">
          Vidéos <span className="mono discret">{total}</span>
        </h2>
        {total > 0 && (
          <label className="st-recherche">
            <Search size={13} aria-hidden />
            <input
              id="studio-recherche"
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Rechercher une vidéo"
              aria-label="Rechercher une vidéo"
            />
          </label>
        )}
        {videos.length === 0 ? (
          <p className="discret st-nav-vide">{total ? 'Aucune vidéo ne correspond.' : 'Aucune autre vidéo montée.'}</p>
        ) : (
          <ul className="st-liste-nav">
            {videos.map((p) => (
              <li key={p.slug}>
                <a href={lienStudio(p.slug)} className="st-video">
                  <span className="point" style={{ background: pole(p.pole)?.couleur ?? 'var(--discret)' }} aria-hidden />
                  <span className="st-video-texte">
                    <span className="titre">{p.titre}</span>
                    <span className="meta">
                      {p.versions.at(-1)}
                      {p.statut === 'revue' ? ' · à revoir' : ''}
                      {p.commentairesOuverts ? ` · ${pluriel(p.commentairesOuverts, 'retour ouvert', 'retours ouverts')}` : ''}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </nav>
  )
}
