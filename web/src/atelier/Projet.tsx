import { ArrowLeft, Check, Clapperboard, FolderOpen, MonitorPlay, MoreHorizontal, Save, Trash2, Video, Wand2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import Avancement from '../components/Avancement'
import { annulerTravail, lancerTravail, travailActif, useTravail } from '../travaux'
import { api, formatDuree, LIBELLES_STATUT, LIBELLES_TYPE, media, type Projet, type Statut } from './api'
import { PucePole, Telecharger } from './components/commun'
import { aller, useEtat, useProjet } from './etat'
import { PublicationProjet } from './Publication'

// Les 4 étapes de travail. Chacune regroupe les statuts du projet qui la concernent.
const ETAPES_TRAVAIL = [
  { id: 'script', nom: 'Script', statuts: ['idee', 'script'] },
  { id: 'tournage', nom: 'Tournage', statuts: ['tournage'] },
  { id: 'montage', nom: 'Montage', statuts: ['montage', 'revue'] },
  { id: 'publication', nom: 'Publication', statuts: ['publication', 'publie'] },
] as const
type EtapeTravail = (typeof ETAPES_TRAVAIL)[number]['id']
const TOUS_STATUTS: Statut[] = ['idee', 'script', 'tournage', 'montage', 'revue', 'publication', 'publie']

// Environ 2,6 mots par seconde à l'oral, rythme d'une vidéo courte.
const dureeEstimee = (lignes: string[]) => lignes.join(' ').split(/\s+/).filter(Boolean).length / 2.6

function OngletScript({ projet }: { projet: Projet }) {
  const { toast } = useEtat()
  const [texte, setTexte] = useState(projet.script ?? '')
  const [modifie, setModifie] = useState(false)
  useEffect(() => {
    if (!modifie) setTexte(projet.script ?? '')
  }, [projet.script, modifie])

  const enregistrer = async () => {
    await api.ecrireScript(projet.slug, texte)
    setModifie(false)
    toast('Script enregistré')
  }
  const demander = async () => {
    await api.envoyerAClaude(`/script ${projet.slug}`)
    toast('Claude écrit le script, il apparaîtra ici')
  }

  return (
    <div className="deux-colonnes">
      <div className="pile">
        <textarea
          id="script-texte"
          className="zone-texte mono editeur"
          value={texte}
          spellCheck
          placeholder={'# Titre\n\n## Hook\n…\n\n## Texte à dire\nUne phrase par ligne, c’est ce que le téléprompteur affiche.\n\n## Visuels\n…'}
          onChange={(e) => {
            setTexte(e.target.value)
            setModifie(true)
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
              e.preventDefault()
              enregistrer()
            }
          }}
        />
        <div className="rangee">
          <button className="bouton" disabled={!modifie} onClick={enregistrer}>
            <Save size={14} /> Enregistrer (Ctrl+S)
          </button>
          <button className="bouton" onClick={demander}>
            <Wand2 size={14} /> {projet.script ? 'Faire retravailler par Claude' : 'Faire écrire par Claude'}
          </button>
          <span style={{ flex: 1 }} />
          <button className="bouton principal" disabled={!projet.lignes.length} onClick={() => aller('recorder', projet.slug)}>
            <Video size={14} /> Tourner
          </button>
        </div>
      </div>
      <aside className="pile">
        <div className="carte">
          <h3>Téléprompteur</h3>
          <p className="discret" style={{ fontSize: 12 }}>
            {projet.lignes.length} lignes · environ {formatDuree(dureeEstimee(projet.lignes))} à l’oral
          </p>
          <ol className="lignes-prompteur">
            {projet.lignes.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ol>
          {!projet.lignes.length && <p className="discret">La section « ## Texte à dire » est vide.</p>}
        </div>
      </aside>
    </div>
  )
}

// Le montage tourne en arrière-plan (server/travaux.mjs), plus dans le terminal : le bouton le lance,
// l'avancement (étapes, action en cours, temps passé) s'affiche sous la rangée tant qu'il tourne ou vient de finir.
function useMontage(projet: Projet) {
  const { toast } = useEtat()
  const { travail, setTravail } = useTravail(`montage-${projet.slug}`)
  const [suivi, setSuivi] = useState(false)
  const [lancement, setLancement] = useState(false)
  // En cours ou en attente de sa place (un seul rendu à la fois) : on le suit, on ne le relance pas.
  const enCours = travailActif(travail)
  const lancer = async () => {
    setLancement(true)
    try {
      setTravail(await lancerTravail('montage', { slug: projet.slug }))
      setSuivi(true)
    } catch (e) {
      toast(`Le montage n’a pas pu partir : ${(e as Error).message}`)
    } finally {
      setLancement(false)
    }
  }
  const avancement = travail && (suivi || enCours) ? (
    <section className="carte pile" aria-label="Avancement du montage">
      <h3>Montage de ta vidéo</h3>
      <Avancement travail={travail} onRelancer={lancer} onAnnuler={async () => setTravail(await annulerTravail(travail.id))} />
      {travail.statut === 'fini' && (
        <div className="rangee">
          <button className="bouton principal" onClick={() => aller('studio', projet.slug)}>
            <MonitorPlay size={14} /> Revoir dans le Studio
          </button>
        </div>
      )}
    </section>
  ) : null
  return { lancer, enCours, occupe: lancement || enCours, avancement }
}

function OngletTournage({ projet }: { projet: Projet }) {
  const { toast } = useEtat()
  const montage = useMontage(projet)
  return (
    <div className="pile">
      <div className="rangee">
        <button className="bouton principal" onClick={() => aller('recorder', projet.slug)}>
          <Video size={14} /> Ouvrir le Recorder
        </button>
        <button className="bouton" onClick={() => api.ouvrir(`${projet.dossier}/rushes`)}>
          <FolderOpen size={14} /> Dossier des prises
        </button>
        {projet.rushes.length > 0 && (
          <button className="bouton" disabled={montage.occupe} onClick={montage.lancer}>
            <Clapperboard size={14} /> {montage.enCours ? 'Montage en cours…' : 'Lancer le montage'}
          </button>
        )}
      </div>
      {montage.avancement}
      {projet.rushes.length === 0 ? (
        <p className="discret">Aucune prise. Tu peux aussi déposer des vidéos dans le dossier rushes/.</p>
      ) : (
        <div className="grille">
          {projet.rushes.map((r) => (
            <div key={r.nom} className="carte">
              <video src={media(r.fichier)} controls preload="metadata" className="video-mini" />
              <div className="haut">
                <span className="mono">{r.nom}</span>
                <button
                  className="bouton petit icone fantome"
                  aria-label="Supprimer la prise"
                  onClick={async () => {
                    await api.supprimerPrise(projet.slug, r.nom)
                    toast('Prise supprimée')
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function OngletMontage({ projet }: { projet: Projet }) {
  const montage = useMontage(projet)
  const versions = [...projet.versionsDetail].reverse()
  return (
    <div className="pile">
      <div className="rangee">
        <button
          className="bouton"
          disabled={(!projet.rushes.length && projet.type !== 'pub') || montage.occupe}
          onClick={montage.lancer}
        >
          <Clapperboard size={14} /> {montage.enCours ? 'Montage en cours…' : versions.length ? 'Refaire le montage' : 'Lancer le montage'}
        </button>
        {versions.length > 0 && (
          <button className="bouton principal" onClick={() => aller('studio', projet.slug)}>
            <MonitorPlay size={14} /> Revoir dans le Studio
          </button>
        )}
        <button className="bouton" onClick={() => api.ouvrir(`${projet.dossier}/versions`)}>
          <FolderOpen size={14} /> Dossier des versions
        </button>
      </div>
      {montage.avancement}
      {projet.variantes?.length > 0 && (
        <section className="pile">
          <h3>Autres versions à télécharger</h3>
          <div className="liste">
            {projet.variantes.map((f) => (
              <div key={f.nom} className="ligne-liste">
                <span className="principal">
                  <span>{/sans-musique/.test(f.nom) ? 'Sans musique, à poster avec le son tendance ajouté dans l’appli' : /apercu/.test(f.nom) ? 'Aperçu privé avec le son tendance (ne pas publier)' : f.nom}</span>
                  <span className="discret mono">{f.nom}</span>
                </span>
                <Telecharger chemin={f.fichier} nom={`${projet.slug}-${f.nom}`} />
              </div>
            ))}
          </div>
        </section>
      )}
      {projet.plans3d.length > 0 && (
        <section className="pile">
          <h3>Plans 3D rendus pour cette vidéo</h3>
          <div className="galerie-3d">
            {projet.plans3d.map((f) => (
              <div key={f.nom} className="carte rendu-3d">
                <video src={media(f.fichier)} controls loop muted playsInline preload="metadata" />
                <span className="discret mono" style={{ fontSize: 11 }}>{f.nom}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {versions.length === 0 ? (
        <p className="discret">
          {!projet.rushes.length && projet.type !== 'pub'
            ? 'Pas encore de prise : tourne d’abord dans le Recorder, puis lance le montage.'
            : 'Pas encore de version. Lance le montage : la vidéo de Claude apparaîtra ici dès qu’elle est rendue.'}
        </p>
      ) : (
        <div className="grille">
          {versions.map((v) => {
            const retours = projet.revues[v.nom]?.commentaires ?? []
            return (
              <div key={v.nom} className="carte">
                <a href={`#/contenu/studio/${projet.slug}/${v.nom}`} title="Revoir dans le Studio">
                  <video src={media(v.fichier)} preload="metadata" muted className="video-mini" />
                </a>
                <div className="haut">
                  <b>{v.nom}</b>
                  <span className="discret" style={{ fontSize: 12 }}>
                    {retours.length ? `${retours.filter((c) => c.statut === 'resolu').length}/${retours.length} retours traités` : 'Pas de retour'}
                  </span>
                </div>
                <div className="rangee">
                  <a className="bouton petit" href={`#/contenu/studio/${projet.slug}/${v.nom}`}>Revoir</a>
                  <Telecharger chemin={v.fichier} nom={`${projet.slug}-${v.nom}.mp4`} />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Ce qui est écrit sous chaque étape : où en est la vidéo, en quelques mots.
function resumeEtape(projet: Projet, id: EtapeTravail, etat: 'fait' | 'encours' | 'afaire') {
  const derniere = projet.versionsDetail.at(-1)
  switch (id) {
    case 'script':
      if (!projet.script) return 'à écrire'
      if (projet.nbEtapes) return `${projet.nbEtapes} étapes`
      return projet.nbLignes ? `${projet.nbLignes} lignes` : 'prêt, sans voix'
    case 'tournage':
      if (projet.type === 'pub' && !projet.nbLignes && !projet.nbEtapes) return 'pas de tournage'
      if (projet.rushes.length) return `${projet.rushes.length} prise${projet.rushes.length > 1 ? 's' : ''}`
      return etat === 'afaire' ? 'à venir' : etat === 'fait' ? 'aucune prise' : 'à tourner'
    case 'montage':
      if (!derniere) return etat === 'afaire' ? 'à venir' : 'pas encore de version'
      return projet.commentairesOuverts ? `${derniere.nom} · ${projet.commentairesOuverts} retour${projet.commentairesOuverts > 1 ? 's' : ''}` : `${derniere.nom} à revoir`
    case 'publication':
      if (projet.statut === 'publie') return 'publié'
      return projet.publication.total ? `${projet.publication.publies}/${projet.publication.total} publiés` : 'à venir'
  }
}

function MenuEtape({ projet }: { projet: Projet }) {
  const { toast } = useEtat()
  const [ouvert, setOuvert] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ouvert) return
    const fermer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOuvert(false)
    }
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false)
    document.addEventListener('mousedown', fermer)
    document.addEventListener('keydown', echap)
    return () => {
      document.removeEventListener('mousedown', fermer)
      document.removeEventListener('keydown', echap)
    }
  }, [ouvert])
  return (
    <div className="menu" ref={ref}>
      <button className="bouton icone" aria-label="Plus d’options" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        <MoreHorizontal size={16} />
      </button>
      {ouvert && (
        <div className="menu-liste" role="menu">
          <p className="menu-titre">Corriger l’étape à la main</p>
          {TOUS_STATUTS.map((s) => (
            <button
              key={s}
              role="menuitemradio"
              aria-checked={projet.statut === s}
              className="menu-item"
              onClick={async () => {
                setOuvert(false)
                if (s === projet.statut) return
                await api.majProjet(projet.slug, { statut: s })
                toast(`Étape : ${LIBELLES_STATUT[s]}`)
              }}
            >
              {projet.statut === s ? <Check size={13} /> : <span style={{ width: 13 }} />}
              {LIBELLES_STATUT[s]}
            </button>
          ))}
          <p className="menu-aide">D’habitude l’étape avance toute seule : prise enregistrée, version livrée, publication cochée.</p>
        </div>
      )}
    </div>
  )
}

export default function ProjetPage({ slug, onglet }: { slug: string; onglet?: string }) {
  const { projet, erreur } = useProjet(slug)
  if (erreur)
    return (
      <div className="page-int">
        <p className="erreur">{erreur}</p>
      </div>
    )
  if (!projet) return <div className="page-int discret">Chargement…</div>

  const indexActuel = Math.max(0, ETAPES_TRAVAIL.findIndex((e) => (e.statuts as readonly Statut[]).includes(projet.statut)))
  const toutPublie = projet.statut === 'publie'
  const actif: EtapeTravail = ETAPES_TRAVAIL.find((e) => e.id === onglet)?.id ?? ETAPES_TRAVAIL[indexActuel].id
  const format = projet.format === 'long' ? 'YouTube long' : projet.format === 'post' ? 'post texte' : projet.format === 'carrousel' ? 'carrousel d’images' : 'vertical 9:16'

  return (
    <div className="page-int">
      <a href="#/contenu/projets" className="bouton petit fantome" style={{ justifySelf: 'start' }}>
        <ArrowLeft size={14} /> Projets
      </a>
      <div className="entete">
        <div className="titres">
          <h1>{projet.titre}</h1>
          <p className="rangee second meta-projet">
            <PucePole id={projet.pole} />
            <span>
              {(projet.type && LIBELLES_TYPE[projet.type]) || 'Vidéo'}, {format}
            </span>
          </p>
          {projet.hook && <p className="hook-projet">« {projet.hook} »</p>}
        </div>
        <div className="rangee">
          <button className="bouton" onClick={() => api.ouvrir(projet.dossier)} title={`contenu/${projet.dossier}`}>
            <FolderOpen size={14} /> Dossier
          </button>
          <MenuEtape projet={projet} />
        </div>
      </div>

      <nav className="parcours" role="tablist" aria-label="Étapes de la vidéo">
        {ETAPES_TRAVAIL.map((e, i) => {
          const etatEtape = toutPublie || i < indexActuel ? 'fait' : i === indexActuel ? 'encours' : 'afaire'
          return (
            <button
              key={e.id}
              role="tab"
              aria-selected={actif === e.id}
              className="parcours-etape"
              data-etat={etatEtape}
              onClick={() => aller('projets', projet.slug, e.id)}
            >
              <span className="parcours-num" aria-hidden="true">
                {etatEtape === 'fait' ? <Check size={13} /> : i + 1}
              </span>
              <span className="parcours-texte">
                <b>{e.nom}</b>
                <span>{resumeEtape(projet, e.id, etatEtape)}</span>
              </span>
            </button>
          )
        })}
      </nav>

      {actif === 'script' && <OngletScript projet={projet} />}
      {actif === 'tournage' && <OngletTournage projet={projet} />}
      {actif === 'montage' && <OngletMontage projet={projet} />}
      {actif === 'publication' && <PublicationProjet projet={projet} />}
    </div>
  )
}
