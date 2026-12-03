import { useEffect, useRef, useState } from 'react'
import { Bookmark, CalendarClock, Copy, EyeOff, Eye, FileText, Flame, Gauge, Heart, Hourglass, LoaderCircle, MessageCircle, Play, Send, Forward, Undo2, Wand2 } from 'lucide-react'
import { texteFile } from '../../travaux'
import { useRemakes } from './remakes'
import { court, decimale, dureeTexte, engagementDe, etapeTexte, ilYaLong, pourcent, vuesParJourDe, type PublicationVeille } from './types'
import './refaire.css'

export interface ActionsReel {
  onCopier: (p: PublicationVeille) => void
  // « Pas pour moi » (masque la vidéo pour toujours) ou « Remettre » sur une vidéo mise de côté.
  onMasquer: (p: PublicationVeille) => void
  // Ouvre la fenêtre Refaire : elle lance /remake, suit la file, ou montre le script déjà écrit.
  onRefaire: (p: PublicationVeille) => void
  // Vidéos dont le remake tourne (id de publication). Facultatif : les cartes lisent aussi l'état partagé des remakes.
  enCours?: ReadonlySet<string>
}

// Ce que la carte propose : « Refaire » la première fois, « En attente, 2e dans la file » ou « En cours… » pendant que
// Claude travaille, puis « Voir le script » pour toujours (une seule analyse par vidéo). Chaque bouton ouvre la fenêtre Refaire.
export function SuiteReel({ p, onRefaire, enCours }: { p: PublicationVeille; onRefaire: ActionsReel['onRefaire']; enCours?: boolean }) {
  const remakes = useRemakes()
  const rang = remakes.enFile.get(p.id)
  const projet = p.scripte ?? remakes.faits.get(p.id) ?? null
  if (rang !== undefined) {
    return (
      <button type="button" className="bouton refaire en-file" onClick={() => onRefaire(p)} title="Claude s’y met dès qu’une place se libère : clique pour suivre">
        <Hourglass size={15} />{texteFile(rang)}
      </button>
    )
  }
  if (enCours || remakes.enCours.has(p.id)) {
    return (
      <button type="button" className="bouton refaire en-cours" onClick={() => onRefaire(p)} title="Claude écrit ta version : clique pour suivre son avancement">
        <LoaderCircle size={15} className="tourne" />En cours…
      </button>
    )
  }
  if (projet) {
    // Au-delà du script, l'étape du projet (Monté, Programmé, Publié) suit le libellé.
    const etape = p.etape && !['script', 'tournage', 'idee'].includes(p.etape) ? etapeTexte(p.etape) : null
    return (
      <button type="button" className={`bouton refaire voir-script${p.etape ? ` etape-${p.etape}` : ''}`} onClick={() => onRefaire(p)} title="Ouvre ton script et la suite de la vidéo, sans rien relancer">
        <FileText size={15} />Voir le script{etape ? <small className="etape-mini">{etape}</small> : null}
      </button>
    )
  }
  return (
    <button type="button" className="bouton refaire" onClick={() => onRefaire(p)} disabled={!p.url} title={p.url ? 'Claude écrit ta version de cette vidéo' : 'Pas de lien vers la vidéo'}>
      <Wand2 size={15} />Refaire
    </button>
  )
}

// « Pas pour moi » : la vidéo sort des propositions pour toujours ; « Remettre » la fait revenir.
// Toujours visible (pas seulement au survol), avec un texte court.
export function PasPourMoi({ p, onMasquer, compact = false }: { p: PublicationVeille; onMasquer: ActionsReel['onMasquer']; compact?: boolean }) {
  return p.masque ? (
    <button type="button" className={`bouton pas-pour-moi remettre${compact ? ' compact' : ''}`} onClick={() => onMasquer(p)} aria-label="Remettre cette vidéo dans mes propositions" title="Remettre cette vidéo dans tes propositions">
      <Undo2 size={15} aria-hidden="true" />Remettre
    </button>
  ) : (
    <button type="button" className={`bouton pas-pour-moi${compact ? ' compact' : ''}`} onClick={() => onMasquer(p)} aria-label="Pas pour moi : ne plus me proposer cette vidéo" title="Ne plus te proposer cette vidéo (tu peux la remettre depuis « Voir les vidéos mises de côté »)">
      <EyeOff size={15} aria-hidden="true" />Pas pour moi
    </button>
  )
}

// Une vidéo encore à décider : ni refaite, ni en cours, ni en file. Seules celles-là portent « Pas pour moi ».
export function useADecider(p: PublicationVeille, enCours?: boolean) {
  const remakes = useRemakes()
  return !p.scripte && !enCours && !remakes.enCours.has(p.id) && !remakes.enFile.has(p.id) && !remakes.faits.has(p.id)
}

const estNombre = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// Carte d'une vidéo : la miniature en 9:16 porte le ratio, les vues et les vues par jour.
export default function CarteReel({ p, maintenant, onCopier, onMasquer, onRefaire, enCours }: { p: PublicationVeille; maintenant: number } & ActionsReel) {
  const [vitesse, setVitesse] = useState(1)
  const [lecture, setLecture] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const aDecider = useADecider(p, enCours?.has(p.id))
  useEffect(() => {
    if (video.current) video.current.playbackRate = vitesse
  }, [vitesse])
  const parJour = vuesParJourDe(p, maintenant)
  const engagement = engagementDe(p)
  const duree = dureeTexte(p.duree)
  const image = p.miniature ? <img className="reel-media" src={p.miniature} alt="" loading="lazy" /> : <span className="reel-media vide-media" />
  const media = p.video ? (
    <video
      ref={video} className="reel-media" src={p.video} poster={p.miniature ?? undefined} controls preload="none" playsInline
      onPlay={(e) => { e.currentTarget.playbackRate = vitesse; setLecture(true) }} onPause={() => setLecture(false)}
    />
  ) : p.url ? (
    <a className="reel-lien" href={p.url} target="_blank" rel="noreferrer noopener" title="Ouvrir sur le réseau">{image}</a>
  ) : image
  const chiffres = [
    { cle: 'likes', I: Heart, v: p.likes, nom: 'likes' },
    { cle: 'commentaires', I: MessageCircle, v: p.commentaires, nom: 'commentaires' },
    { cle: 'partages', I: Forward, v: p.partages, nom: 'partages' },
    { cle: 'enregistrements', I: Bookmark, v: p.enregistrements, nom: 'enregistrements' },
  ].filter((c) => estNombre(c.v))

  return (
    <article className={`reel carte${p.masque ? ' masque' : ''}${lecture ? ' en-lecture' : ''}`}>
      <div className="reel-cadre">
        {media}
        {p.ratio !== null ? <span className="reel-pastille"><Flame size={14} />{decimale(p.ratio)}× la médiane</span> : null}
        <div className="reel-actions">
          {p.video ? (
            <button type="button" className="outil" aria-pressed={vitesse === 2} title="Lire en vitesse 2×" onClick={() => setVitesse(vitesse === 2 ? 1 : 2)}><Gauge size={15} />2×</button>
          ) : null}
          <button type="button" className="outil" onClick={() => onCopier(p)} disabled={!p.url} title="Copier le lien" aria-label="Copier le lien"><Copy size={15} /></button>
        </div>
        {!p.video && p.url ? <span className="lecture" aria-hidden="true"><Play size={18} fill="currentColor" /></span> : null}
        <div className="reel-bas">
          <span className="reel-vues"><Eye size={16} />{court(p.vues)}</span>
          {parJour !== null ? <span>+{court(parJour)}/jour</span> : null}
        </div>
      </div>
      <div className="reel-texte">
        <p className="reel-legende" title={p.legende || undefined}>{p.legende || 'Sans légende'}</p>
        {chiffres.length ? (
          <span className="reel-chiffres">
            {chiffres.map(({ cle, I, v, nom }) => <span key={cle} title={nom}><I size={14} />{court(v as number)}</span>)}
          </span>
        ) : null}
        <span className="reel-meta">
          {[ilYaLong(p.date, maintenant), engagement !== null ? `${pourcent(engagement)} d’engagement` : null, duree].filter(Boolean).join(' · ')}
        </span>
        <span className="reel-qui">
          @{p.compte}
          {p.inspiration ? <span className="jeton-violet" title="Vidéo que tu as envoyée"><Send size={11} />envoyée</span> : null}
          {p.intemporel === false ? <span className="jeton-orange jeton-date" title={p.raisonDatee ?? 'Parle d’une actualité'}><CalendarClock size={11} />Daté</span> : null}
        </span>
        <div className="reel-suite">
          <SuiteReel p={p} onRefaire={onRefaire} enCours={enCours?.has(p.id)} />
          {aDecider || p.masque ? <PasPourMoi p={p} onMasquer={onMasquer} /> : null}
        </div>
      </div>
    </article>
  )
}
