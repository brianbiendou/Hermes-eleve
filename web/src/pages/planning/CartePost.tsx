import { useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, CalendarCheck, CheckCircle2, ExternalLink, Film, Images, Loader2, X } from 'lucide-react'
import { hhmm, parties } from '../../temps'
import { logo, nomPlateforme, statutGlobal, verrouille, type Compte, type Publication } from './types'

const ETATS: Record<string, string> = {
  'a-publier': 'pas encore envoyée à Buffer',
  'en-cours': 'en cours d’envoi',
  programme: 'programmée dans Buffer',
  publie: 'publiée',
  erreur: 'en erreur',
}

// Clic sur une carte : chaque réseau de la publication, et le lien vers la vidéo quand elle est sortie.
function FenetreReseaux({ post, fuseau, fermer }: { post: Publication; fuseau: string; fermer: () => void }) {
  const p = post.quand ? parties(post.quand, fuseau) : null
  return createPortal(
    <div className="modale-fond" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.target === e.currentTarget && fermer()} onKeyDown={(e) => e.key === 'Escape' && fermer()}>
      <div className="modale carte fenetre-reseaux" role="dialog" aria-label={post.titre}>
        <div className="modale-tete">
          <h2>{post.titre}</h2>
          <button type="button" className="bouton-icone" aria-label="Fermer" autoFocus onClick={fermer}><X size={18} /></button>
        </div>
        <p className="aide">{p ? `${new Date(`${p.jour}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })} à ${hhmm(p.heure, p.minute)}` : 'En banque, pas encore datée'} · {post.cibles.length} réseau{post.cibles.length > 1 ? 'x' : ''}{post.carrousel ? ` · carrousel de ${post.carrousel} image${post.carrousel > 1 ? 's' : ''}` : ''}</p>
        <ul className="liste-reseaux-post">
          {post.cibles.map((c) => {
            const [marque, plateforme] = c.compte.split(':')
            const L = logo(plateforme)
            const contenu = (
              <>
                <L size={20} />
                <span className="reseau-post-texte">
                  <b>{nomPlateforme(plateforme)}</b>
                  <small>{(post.marques ?? []).find((m) => m.id === marque)?.nom ?? marque} · {ETATS[c.statut] ?? c.statut}{c.erreur ? ` : ${c.erreur}` : ''}</small>
                </span>
                {c.lien ? <span className="reseau-post-ouvrir">{post.carrousel ? 'Voir le post' : 'Voir la vidéo'}<ExternalLink size={14} /></span> : null}
              </>
            )
            return (
              <li key={c.compte}>
                {c.lien ? <a className={`reseau-post statut-${c.statut}`} href={c.lien} target="_blank" rel="noreferrer noopener">{contenu}</a> : <div className={`reseau-post statut-${c.statut}`}>{contenu}</div>}
              </li>
            )
          })}
        </ul>
      </div>
    </div>,
    document.body,
  )
}

export default function CartePost({ post, comptes, fuseau, compact, avecJour }: {
  post: Publication
  // Comptes visibles du post (filtrés par la sélection), dans l'ordre du panneau.
  comptes: Compte[]
  fuseau: string
  compact: boolean
  avecJour?: string
}) {
  const p = post.quand ? parties(post.quand, fuseau) : null
  const statut = statutGlobal(post)
  const mobile = !verrouille(post)
  const plateformes = [...new Set(comptes.map((c) => c.plateforme))]
  // La marque du post, dans sa couleur, à côté de l'heure.
  const marques = post.marques ?? []
  const [ouvert, setOuvert] = useState(false)
  return (
    <>
    {ouvert ? <FenetreReseaux post={post} fuseau={fuseau} fermer={() => setOuvert(false)} /> : null}
    <div
      className={`post statut-${statut}${compact ? ' compact' : ''}`}
      role="button" tabIndex={0}
      onClick={(e) => { e.stopPropagation(); setOuvert(true) }}
      onKeyDown={(e) => { if (e.key === 'Enter') setOuvert(true) }}
      draggable={mobile}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/hermes-post', post.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      title={`${p ? `${avecJour ?? ''} ${hhmm(p.heure, p.minute)} · ` : ''}${post.titre}${mobile ? '' : ' (déjà publié, ne se déplace plus)'}${statut === 'programme' ? ' (programmé dans Buffer : part à l’heure même PC éteint)' : ''}`}
    >
      {compact ? null : post.miniature ? (
        <img className="post-image" src={post.miniature} alt="" loading="lazy" />
      ) : (
        <span className="post-image vide-image">{post.carrousel ? <Images size={14} /> : <Film size={14} />}</span>
      )}
      <span className="post-ligne">
        <span className="post-reseaux">
          {plateformes.map((pl) => {
            const L = logo(pl)
            return <L key={pl} size={13} />
          })}
        </span>
        {p ? <b className="post-heure">{hhmm(p.heure, p.minute)}</b> : null}
        {compact ? marques.map((m) => <span key={m.id} className="post-marque" style={{ ['--c' as string]: m.couleur }} title={m.nom}>{initiales(m.nom)}</span>) : null}
        {statut === 'publie' ? <CheckCircle2 size={14} className="ton-vert post-etat" /> : null}
        {statut === 'programme' ? <CalendarCheck size={14} className="ton-bleu post-etat" aria-label="Programmé dans Buffer" /> : null}
        {statut === 'erreur' ? <AlertCircle size={14} className="ton-rouge post-etat" /> : null}
        {statut === 'en-cours' ? <Loader2 size={14} className="tourne post-etat" /> : null}
        {compact ? <span className="post-titre">{post.titre}</span> : null}
      </span>
      {compact || !marques.length ? null : (
        <span className="post-marques">
          {marques.map((m) => (
            <span key={m.id} className="post-marque" style={{ ['--c' as string]: m.couleur }} title={m.nom}>
              <span className="marque-long">{m.nom}</span>
              <span className="marque-court">{initiales(m.nom)}</span>
            </span>
          ))}
        </span>
      )}
      {compact ? null : <span className="post-titre">{post.titre}</span>}
    </div>
    </>
  )
}

// « Ma marque » → « MM » : la marque tient dans une carte compacte.
const initiales = (nom: string) => nom.split(/\s+/).map((m) => m[0] ?? '').join('').toUpperCase()
