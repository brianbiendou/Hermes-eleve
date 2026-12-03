// Studio : toutes les vidéos montées, lues sur ton PC (les versions de tes projets Hermes, et les dossiers de vidéos que
// le serveur connaît). Rien n'est copié dans Hermes : la carte lit le fichier où il est, l'Explorateur le montre.
import { ChartGantt, Film, FolderOpen, MonitorPlay, Play, Search, SquareArrowOutUpRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, useDonnees } from '../../api'
import { useProfils } from '../../profils'
import { dateCourte, PucePole, PuceStatut } from '../components/commun'
import type { Statut } from '../api'
import Fenetre from './Fenetre'
import { lienStudio } from './Navigation'
import PanneauRush from './PanneauRush'
import { sansAccents } from './outils'

export interface VideoPc {
  id: string
  titre: string
  pole: string | null
  origine: string
  nomOrigine: string
  miniature: string | null
  date: string
  taille: number
  projet: string | null
  statut: Statut | null
  versions: number
  version: string | null
  dossier: string
  nomFichier: string
  // Projet publié dont les fichiers lourds sont rangés sur D (archiveur) : lisible ici, plus dans le Studio de revue.
  archive?: boolean
  // Le montage (contenu/projets/<slug>/montage/) est encore sur le PC : « Voir le rush » montre sa timeline.
  rush?: boolean
}

const PAR_PAGE = 36
const fichierPc = (id: string) => `/media/pc/${encodeURIComponent(id)}`
const mo = (octets: number) => `${(octets / 1_048_576).toFixed(octets < 10_485_760 ? 1 : 0).replace('.', ',')} Mo`

// Sans miniature, la première image de la vidéo, chargée seulement quand la carte arrive à l'écran.
function Apercu({ v }: { v: VideoPc }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (v.miniature || !ref.current) return
    const obs = new IntersectionObserver((e) => {
      if (e.some((x) => x.isIntersecting)) {
        setVisible(true)
        obs.disconnect()
      }
    }, { rootMargin: '200px' })
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [v.miniature])
  return (
    <div ref={ref} className="tv-apercu">
      {v.miniature ? (
        <img src={fichierPc(v.miniature)} alt="" loading="lazy" />
      ) : visible ? (
        <video src={`${fichierPc(v.id)}#t=0.5`} preload="metadata" muted playsInline />
      ) : (
        <Film size={22} />
      )}
      <span className="tv-jouer"><Play size={18} /></span>
    </div>
  )
}

function Lecteur({ v, onFermer, notifier }: { v: VideoPc; onFermer: () => void; notifier: (t: string) => void }) {
  async function montrer() {
    try {
      await api('/api/videos/montrer', 'POST', { id: v.id })
    } catch (e) {
      notifier((e as Error).message)
    }
  }
  return (
    <Fenetre
      titre={v.titre}
      sous={`${v.nomOrigine} · ${dateCourte(v.date)} · ${mo(v.taille)}${v.archive ? ' · rangée sur D' : ''}`}
      onFermer={onFermer}
      classe="tv-fenetre"
      pied={
        <>
          <button type="button" className="bouton" onClick={montrer} title={`${v.dossier}\\${v.nomFichier}`}>
            <FolderOpen size={14} /> Montrer dans le dossier
          </button>
          {v.projet && v.versions > 0 && !v.archive ? (
            <a className="bouton" href={lienStudio(v.projet, v.version ?? '')}><MonitorPlay size={14} /> Revoir dans le Studio</a>
          ) : null}
          {v.projet ? (
            <a className="bouton" href={`#/contenu/projets/${encodeURIComponent(v.projet)}`}><SquareArrowOutUpRight size={14} /> Ouvrir le projet</a>
          ) : null}
        </>
      }
    >
      <video className="tv-video" src={fichierPc(v.id)} controls autoPlay playsInline />
      <p className="discret tv-chemin">{v.dossier}\{v.nomFichier}</p>
    </Fenetre>
  )
}

export default function ToutesVideos() {
  const { donnees, erreur } = useDonnees<{ videos: VideoPc[] }>('/api/videos')
  // Le filtre : tout, chacune de tes marques, puis les vidéos sans marque connue.
  const marques = useProfils()
  const PROFILS = [{ id: 'tout', nom: 'Tout' }, ...marques.map((m) => ({ id: m.id, nom: m.nom })), { id: 'autre', nom: 'Autres' }]
  const CONNUS = new Set(marques.map((m) => m.id))
  const [profil, setProfil] = useState('tout')
  const [recherche, setRecherche] = useState('')
  const [nombre, setNombre] = useState(PAR_PAGE)
  const [ouverte, setOuverte] = useState<VideoPc | null>(null)
  const [rush, setRush] = useState<VideoPc | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const videos = useMemo(() => donnees?.videos ?? [], [donnees])
  const profilDe = (v: VideoPc) => (v.pole && CONNUS.has(v.pole) ? v.pole : 'autre')
  const comptes = useMemo(() => {
    const c: Record<string, number> = { tout: videos.length }
    for (const v of videos) c[profilDe(v)] = (c[profilDe(v)] ?? 0) + 1
    return c
  }, [videos, marques]) // eslint-disable-line react-hooks/exhaustive-deps
  const liste = useMemo(() => {
    const q = sansAccents(recherche.trim())
    return videos.filter((v) => (profil === 'tout' || profilDe(v) === profil) && (!q || sansAccents(`${v.titre} ${v.nomFichier} ${v.projet ?? ''}`).includes(q)))
  }, [videos, profil, recherche, marques]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setNombre(PAR_PAGE), [profil, recherche])

  return (
    <section className="pile tv">
      <div className="tv-tete">
        <div>
          <h2>Toutes les vidéos montées <span className="mono discret">{videos.length}</span></h2>
          <p className="discret">Lues directement sur ton PC, rien n’est copié : les versions de tes projets Hermes.</p>
        </div>
        <label className="tv-recherche">
          <Search size={14} />
          <input type="search" placeholder="Chercher une vidéo" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
        </label>
      </div>
      <div className="tv-filtres" role="group" aria-label="Profil">
        {PROFILS.filter((p) => p.id === 'tout' || comptes[p.id]).map((p) => (
          <button key={p.id} type="button" aria-pressed={profil === p.id} onClick={() => setProfil(p.id)}>
            {p.nom} <small>{comptes[p.id] ?? 0}</small>
          </button>
        ))}
      </div>
      {message ? <p className="erreur">{message}</p> : null}
      {erreur ? <p className="erreur">{erreur}</p> : !donnees ? <p className="discret">Chargement…</p> : liste.length === 0 ? (
        <p className="discret">Aucune vidéo ici.</p>
      ) : (
        <>
          <div className="tv-grille">
            {liste.slice(0, nombre).map((v) => (
              <div key={v.id} className="tv-carte">
                <button type="button" className="tv-ouvrir" onClick={() => setOuverte(v)} title={v.nomFichier}>
                  <Apercu v={v} />
                  <span className="tv-infos">
                    <b>{v.titre}</b>
                    <span className="discret">{dateCourte(v.date)} · {v.nomOrigine}{v.version ? ` · ${v.version}` : ''}</span>
                    <span className="tv-puces">
                      <PucePole id={v.pole} />
                      {v.statut ? <PuceStatut statut={v.statut} /> : null}
                    </span>
                  </span>
                </button>
                {/* Le rush n'existe que pour les vidéos montées dans Hermes (un projet). */}
                {v.projet ? (
                  <button
                    type="button"
                    className={`bouton petit tv-rush${v.rush === false ? ' fantome' : ''}`}
                    onClick={() => setRush(v)}
                    title={v.rush === false ? 'Le montage n’est plus sur le PC (vidéo programmée)' : 'La timeline du montage : actions, pistes, mots, retraits'}
                  >
                    <ChartGantt size={13} /> Voir le rush
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {liste.length > nombre ? (
            <button type="button" className="bouton tv-plus" onClick={() => setNombre((n) => n + PAR_PAGE)}>
              Voir plus ({liste.length - nombre})
            </button>
          ) : null}
        </>
      )}
      {ouverte ? <Lecteur v={ouverte} onFermer={() => setOuverte(null)} notifier={setMessage} /> : null}
      {rush?.projet ? <PanneauRush slug={rush.projet} titre={rush.titre} version={rush.version} onFermer={() => setRush(null)} /> : null}
    </section>
  )
}
