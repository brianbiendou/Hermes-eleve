import { CalendarDays, Copy, FolderOpen, Music, Send } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, LIBELLES_PLATEFORME, media, type EntreePublication, type Plateforme, type Projet } from './api'
import { copier, Entete, LogoPlateforme, PucePole, Telecharger, Vide } from './components/commun'
import { useEtat, useProjet, useProjetsDuFiltre } from './etat'

function TexteCopiable({ chemin, libelle }: { chemin: string; libelle: string }) {
  const { toast } = useEtat()
  const [texte, setTexte] = useState<string | null>(null)
  useEffect(() => {
    api.texte(chemin).then(setTexte)
  }, [chemin])
  if (texte == null) return null
  return (
    <div className="texte-copiable">
      <div className="haut">
        <span className="etiquette-mini">{libelle}</span>
        <button
          className="bouton petit fantome"
          onClick={async () => toast((await copier(texte)) ? `${libelle} copié` : 'Copie impossible, sélectionne le texte')}
        >
          <Copy size={13} /> Copier
        </button>
      </div>
      <pre>{texte}</pre>
    </div>
  )
}

function CartePublication({ projet, entree }: { projet: Projet; entree: EntreePublication }) {
  const { toast, pole } = useEtat()
  const base = projet.publicationDetail.dossier
  // Carrousel : `fichiers`, les images dans l'ordre ; le bouton Fichier ouvre la première.
  const images = (entree.fichiers ?? []).filter((f) => typeof f === 'string' && f).map((f) => `${base}/${f}`)
  const fichier = entree.fichier ? `${base}/${entree.fichier}` : images[0] ?? null
  const estVideo = fichier && /\.(mp4|webm|mov)$/i.test(fichier)
  const compte = pole(entree.compte ?? projet.pole)
  const publie = entree.statut === 'publie'

  return (
    <article className={`carte publication${publie ? ' publiee' : ''}`}>
      <div className="haut">
        <span className="rangee">
          <LogoPlateforme plateforme={entree.plateforme} taille={18} />
          <b>{LIBELLES_PLATEFORME[entree.plateforme as Plateforme] ?? entree.plateforme}</b>
          {compte && <span className="discret">· {compte.nom}</span>}
        </span>
        {publie ? <span className="puce" style={{ ['--c' as string]: 'var(--ok)' }}><span className="point" />Publié</span> : null}
      </div>
      {estVideo && <video src={media(fichier)} controls preload="metadata" className="video-pub" />}
      {images.length > 0 && (
        <div className="carrousel-pub" role="list" aria-label={`Carrousel de ${images.length} image${images.length > 1 ? 's' : ''}`}>
          {images.map((src, i) => (
            <figure key={`${i}-${src}`} role="listitem">
              <img src={media(src)} alt={`Image ${i + 1}`} loading="lazy" />
              <figcaption>{i + 1}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {entree.titre && (
        <div className="texte-copiable">
          <div className="haut">
            <span className="etiquette-mini">Titre</span>
            <button className="bouton petit fantome" onClick={async () => toast((await copier(entree.titre!)) ? 'Titre copié' : 'Copie impossible')}>
              <Copy size={13} /> Copier
            </button>
          </div>
          <pre>{entree.titre}</pre>
        </div>
      )}
      {entree.legende && <TexteCopiable chemin={`${base}/${entree.legende}`} libelle="Légende" />}
      {entree.son && (
        <div className="son-tendance">
          <Music size={14} />
          <div>
            <span className="etiquette-mini">Son tendance à ajouter dans l’appli</span>
            <p>
              {entree.son.lien ? (
                <a href={entree.son.lien} target="_blank" rel="noreferrer">{entree.son.titre}</a>
              ) : (
                entree.son.titre
              )}
              {entree.son.usage === 'commercial' && <span className="discret"> · bibliothèque commerciale</span>}
            </p>
            {entree.son.note && <p className="discret" style={{ fontSize: 12 }}>{entree.son.note}</p>}
            <p className="discret" style={{ fontSize: 12 }}>Poste la version sans musique et choisis ce son dans l’appli.</p>
          </div>
        </div>
      )}
      <div className="rangee">
        {fichier && entree.fichier && <Telecharger chemin={fichier} nom={`${projet.slug}-${entree.plateforme}.mp4`} libelle="" />}
        {fichier && (
          <button className="bouton petit" onClick={() => api.ouvrir(fichier, true)}>
            <FolderOpen size={13} /> Fichier
          </button>
        )}
        {entree.date ? <span className="discret">Créneau conseillé : {entree.date} {entree.heure ?? ''}</span> : null}
      </div>
    </article>
  )
}

export function PublicationProjet({ projet }: { projet: Projet }) {
  const { toast } = useEtat()
  const { plan, dossiers, dossier } = projet.publicationDetail
  const preparer = async () => {
    await api.envoyerAClaude(`/publication ${projet.slug}`)
    toast('Claude prépare le dossier de publication')
  }
  // Le dossier prêt part dans le Planning de Hermes : une publication par créneau, la même minute sur chaque réseau.
  const versPlanning = async () => {
    try {
      const r = await fetch('/api/publications/depuis-projet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug: projet.slug }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.erreur ?? 'Envoi impossible')
      toast(`${j.publications} publication${j.publications > 1 ? 's' : ''} dans le Planning${j.ignores ? `, ${j.ignores} réseau${j.ignores > 1 ? 'x' : ''} sans compte ignoré${j.ignores > 1 ? 's' : ''}` : ''}`)
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <div className="pile">
      <div className="rangee">
        <button className="bouton" onClick={preparer} disabled={!projet.versionsDetail.length}>
          <Send size={14} /> {plan.entrees.length ? 'Refaire le dossier avec Claude' : 'Préparer le dossier avec Claude'}
        </button>
        <button className="bouton principal" onClick={versPlanning} disabled={!plan.entrees.length}>
          <CalendarDays size={14} /> Envoyer au Planning
        </button>
        <button className="bouton" onClick={() => api.ouvrir(dossier)}>
          <FolderOpen size={14} /> Ouvrir publication/
        </button>
        {!projet.versionsDetail.length && projet.format !== 'carrousel' && <span className="discret">Il faut d’abord une version montée.</span>}
      </div>
      {plan.entrees.length === 0 ? (
        <Vide>
          <p>Pas encore de dossier de publication.</p>
          <p className="discret">Claude exporte une vidéo par réseau (format, durée, sous-titres) avec légende, titre, hashtags et créneau conseillé.</p>
          {dossiers.length > 0 && <p className="discret">{dossiers.length} dossiers présents sans plan.json.</p>}
        </Vide>
      ) : (
        <div className="grille">
          {plan.entrees.map((e) => (
            <CartePublication key={e.id} projet={projet} entree={e} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function Publication({ slug }: { slug?: string }) {
  const { projet, erreur } = useProjet(slug)
  const projets = useProjetsDuFiltre()

  if (slug) {
    if (erreur) return <div className="page-int"><p className="erreur">{erreur}</p></div>
    if (!projet) return <div className="page-int discret">Chargement…</div>
    return (
      <div className="page-int">
        <Entete titre={projet.titre} sous="Dossier de publication : une carte par réseau. « Envoyer au Planning » le programme dans Hermes.">
          <a className="bouton" href={`#/contenu/projets/${projet.slug}`}>Fiche du projet</a>
        </Entete>
        <PublicationProjet projet={projet} />
      </div>
    )
  }

  const prets = projets.filter((p) => p.publication.total > 0 || p.statut === 'publication' || p.statut === 'revue')
  return (
    <div className="page-int">
      <Entete titre="Publication" sous="Les vidéos montées et leurs dossiers prêts à poster." />
      {prets.length === 0 ? (
        <Vide>Aucune vidéo prête à publier pour l’instant.</Vide>
      ) : (
        <div className="liste">
          {prets.map((p) => (
            <a key={p.slug} href={'#/planning'} className="ligne-liste" style={{ textDecoration: 'none' }}>
              <span className="principal">
                <span style={{ fontWeight: 550 }}>{p.titre}</span>
                <span className="rangee discret" style={{ fontSize: 12 }}>
                  <PucePole id={p.pole} /> {p.versions.at(-1) ?? 'pas de version'}
                </span>
              </span>
              <span className="mono discret">
                {p.publication.total ? `${p.publication.publies}/${p.publication.total} publiés` : 'dossier à préparer'}
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
