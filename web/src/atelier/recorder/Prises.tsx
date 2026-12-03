import { Clapperboard, Copy, Maximize2, MonitorPlay, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import Avancement from '../../components/Avancement'
import ChoixStyle, { styleParDefaut, type StyleMontage } from '../../components/ChoixStyle'
import { annulerTravail, lancerTravail, travailActif, useTravail } from '../../travaux'
import { api, media, type Projet } from '../api'
import { copier } from '../components/commun'
import { useEtat } from '../etat'
import { useConfirmation } from './elements'
import { fichiersDuGroupe, grouperPrises, type GroupePrise } from './pistes'

function taille(octets?: number) {
  if (!octets) return ''
  return octets >= 1e9 ? `${(octets / 1e9).toFixed(1).replace('.', ',')} Go` : `${Math.max(1, Math.round(octets / 1e6))} Mo`
}
function heure(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  const memeJour = d.toDateString() === new Date().toDateString()
  const h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return memeJour ? h : `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}, ${h}`
}

// La caméra (qui porte le son) suit la lecture de l'écran : lecture, pause, position, vitesse.
function useLectureSynchro(maitre: RefObject<HTMLVideoElement | null>, suiveur: RefObject<HTMLVideoElement | null>, actif: boolean) {
  useEffect(() => {
    const m = maitre.current
    const s = suiveur.current
    if (!actif || !m || !s) return
    const caler = (ecart = 0.05) => {
      if (Math.abs(s.currentTime - m.currentTime) > ecart) s.currentTime = m.currentTime
    }
    const lire = () => {
      caler()
      s.play().catch(() => {})
    }
    const pause = () => {
      s.pause()
      caler()
    }
    const sauter = () => caler()
    const deriver = () => {
      if (!m.paused) caler(0.3)
    }
    const vitesse = () => {
      s.playbackRate = m.playbackRate
    }
    m.addEventListener('play', lire)
    m.addEventListener('pause', pause)
    m.addEventListener('seeked', sauter)
    m.addEventListener('timeupdate', deriver)
    m.addEventListener('ratechange', vitesse)
    return () => {
      m.removeEventListener('play', lire)
      m.removeEventListener('pause', pause)
      m.removeEventListener('seeked', sauter)
      m.removeEventListener('timeupdate', deriver)
      m.removeEventListener('ratechange', vitesse)
    }
  }, [maitre, suiveur, actif])
}

function CartePrise({ groupe, projet, surSupprimee }: { groupe: GroupePrise; projet: Projet; surSupprimee: () => void }) {
  const { toast } = useEtat()
  const { arme: confirmer, armer, desarmer } = useConfirmation()
  const [suppression, setSuppression] = useState(false)
  const [nbReperes, setNbReperes] = useState<number | null>(null)
  const ecranRef = useRef<HTMLVideoElement>(null)
  const cameraRef = useRef<HTMLVideoElement>(null)
  const paireRef = useRef<HTMLDivElement>(null)
  const numero = groupe.numero
  const fichiers = fichiersDuGroupe(groupe)
  const paire = groupe.type === 'atelier' && groupe.ecran !== null && groupe.camera !== null
  useLectureSynchro(ecranRef, cameraRef, paire)

  // Nombre de repères (chapitres) posés pendant une prise d'atelier.
  const prise = groupe.type === 'atelier' ? groupe.prise : null
  useEffect(() => {
    if (!prise) return
    let actif = true
    api.json<{ marqueurs?: unknown[] }>(`${projet.dossier}/rushes/prise-${prise}.marqueurs.json`).then(
      (d) => actif && setNbReperes(Array.isArray(d?.marqueurs) ? d.marqueurs.length : null),
      () => {},
    )
    return () => {
      actif = false
    }
  }, [prise, projet.dossier])

  const supprimer = async () => {
    if (!confirmer) {
      armer()
      return
    }
    setSuppression(true)
    try {
      for (const f of fichiers) await api.supprimerPrise(projet.slug, f.nom)
      toast(`Prise ${numero} supprimée`)
      surSupprimee()
    } catch (e) {
      toast(`Suppression impossible : ${(e as Error).message}`)
      surSupprimee()
      setSuppression(false)
      desarmer()
    }
  }

  const total = fichiers.reduce((s, f) => s + (f.taille ?? 0), 0)
  let video: ReactNode
  let details: string[]
  let manque: string | null = null
  if (groupe.type === 'simple') {
    video = <video className="rc-prise-video" src={media(groupe.fichier.fichier)} controls preload="metadata" />
    details = [heure(groupe.fichier.date), taille(groupe.fichier.taille)]
  } else {
    const principal = groupe.ecran ?? groupe.camera
    // Le plein écran natif d'une <video> n'agrandit qu'elle : la pastille caméra disparaissait.
    // On met donc en plein écran le cadre qui contient l'écran ET la caméra.
    const pleinEcran = () => {
      const cadre = paireRef.current
      if (!cadre) return
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      else cadre.requestFullscreen().catch(() => {})
    }
    video = (
      <div ref={paireRef} className="rc-prise-paire" data-position={projet.camera?.position ?? 'bas-droite'}>
        {principal && (
          <video
            ref={groupe.ecran ? ecranRef : cameraRef}
            className="rc-prise-video"
            src={media(principal.fichier)}
            controls
            controlsList={paire ? 'nofullscreen nopictureinpicture' : undefined}
            disablePictureInPicture={paire}
            onDoubleClick={paire ? pleinEcran : undefined}
            preload="metadata"
            aria-label={groupe.ecran ? `Prise ${numero}, écran` : `Prise ${numero}, caméra`}
          />
        )}
        {paire && groupe.camera && (
          <video ref={cameraRef} className="rc-prise-pastille" src={media(groupe.camera.fichier)} preload="metadata" playsInline aria-label={`Prise ${numero}, caméra`} />
        )}
        {paire && (
          <button type="button" className="rc-prise-plein" onClick={pleinEcran} aria-label={`Prise ${numero} en plein écran, avec la caméra`} title="Plein écran (écran + caméra)">
            <Maximize2 size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    )
    details = [
      'Écran + caméra',
      heure(principal?.date),
      taille(total),
      nbReperes !== null ? `${nbReperes} repère${nbReperes > 1 ? 's' : ''}` : '',
    ]
    if (!groupe.ecran) manque = 'Piste écran manquante'
    else if (!groupe.camera) manque = 'Piste caméra manquante (pas de son)'
  }

  return (
    <li className="rc-prise">
      {video}
      <div className="rc-prise-infos">
        <div className="rc-prise-titres">
          <b>Prise {numero}</b>
          <span className="mono discret">{details.filter(Boolean).join(' · ')}</span>
          {manque && <span className="rc-prise-manque">{manque}</span>}
        </div>
        <button
          type="button"
          className={`bouton petit ${confirmer ? 'rc-danger' : 'fantome icone'}`}
          onClick={supprimer}
          disabled={suppression}
          aria-label={confirmer ? `Confirmer la suppression de la prise ${numero}` : `Supprimer la prise ${numero}`}
          title={confirmer ? undefined : fichiers.length > 1 ? 'Supprimer les deux pistes' : 'Supprimer'}
        >
          <Trash2 size={14} aria-hidden="true" />
          {confirmer && 'Confirmer'}
        </button>
      </div>
    </li>
  )
}

export default function Prises({
  projet,
  juste,
  onFermer,
  onRefaire,
  recharger,
}: {
  projet: Projet
  juste: boolean // ouvert juste après une prise
  onFermer: () => void
  onRefaire: () => void
  recharger: () => void
}) {
  const { toast } = useEtat()
  const fermer = useRef<HTMLButtonElement>(null)
  const [lancement, setLancement] = useState(false)
  // Le montage tourne en arrière-plan (server/travaux.mjs) : son avancement s'affiche ici, plus dans le terminal.
  const { travail: montage, setTravail: setMontage } = useTravail(`montage-${projet.slug}`)
  const [suivi, setSuivi] = useState(false)
  const montageEnCours = travailActif(montage)
  const voirMontage = montage && (suivi || montageEnCours)
  // Un remake (reference.md relevé par /remake) : tu choisis le style avant le montage, comme dans la fenêtre Refaire.
  const [reference, setReference] = useState(false)
  const [style, setStyle] = useState<StyleMontage | null>(null)
  useEffect(() => {
    let vivant = true
    api.texte(`projets/${projet.slug}/reference.md`).then((t) => vivant && setReference(Boolean(t?.trim())), () => {})
    return () => {
      vivant = false
    }
  }, [projet.slug])
  const styleChoisi = style ?? styleParDefaut(projet.styleMontage, reference)
  // Les plus récentes d'abord ; le numéro suit l'ordre chronologique. Écran et caméra d'une prise d'atelier vont ensemble.
  const prises = useMemo(() => grouperPrises(projet.rushes).reverse(), [projet.rushes])
  const prompt = `/montage ${projet.slug}`

  useEffect(() => {
    fermer.current?.focus()
  }, [])

  const lancerMontage = async () => {
    setLancement(true)
    try {
      if (reference) await api.majProjet(projet.slug, { styleMontage: styleChoisi })
      setMontage(await lancerTravail('montage', reference ? { slug: projet.slug, styleMontage: styleChoisi } : { slug: projet.slug }))
      setSuivi(true)
    } catch (e) {
      toast(`Le montage n’a pas pu partir : ${(e as Error).message}`)
    } finally {
      setLancement(false)
    }
  }

  return (
    <div className="rc-panneau" role="dialog" aria-modal="true" aria-labelledby="rc-prises-titre">
      <div className="rc-panneau-carte">
        <div className="rc-panneau-tete">
          <div>
            <h2 id="rc-prises-titre">{juste ? 'Prise enregistrée' : 'Prises du projet'}</h2>
            <p className="rc-aide">
              {prises.length === 0
                ? 'Aucune prise pour l’instant.'
                : `${prises.length} prise${prises.length > 1 ? 's' : ''} dans ${projet.dossier}/rushes`}
            </p>
          </div>
          <button ref={fermer} type="button" className="bouton fantome icone" onClick={onFermer} aria-label="Fermer le panneau des prises">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {prises.length > 0 ? (
          <ul className="rc-prises">
            {prises.map((g) => (
              <CartePrise key={g.cle} groupe={g} projet={projet} surSupprimee={recharger} />
            ))}
          </ul>
        ) : (
          <div className="vide">Lance une prise : elle apparaîtra ici dès la fin de l’envoi.</div>
        )}

        {voirMontage && (
          <section className="rc-montage" aria-label="Avancement du montage" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>Montage de ta vidéo</h3>
            <div style={{ justifySelf: 'stretch' }}>
              <Avancement travail={montage} onRelancer={lancerMontage} onAnnuler={async () => setMontage(await annulerTravail(montage.id))} />
            </div>
            {montage.statut === 'fini' && (
              <a className="bouton principal" href={`#/contenu/studio/${encodeURIComponent(projet.slug)}`}>
                <MonitorPlay size={14} aria-hidden="true" /> Revoir dans le Studio
              </a>
            )}
          </section>
        )}

        {reference && prises.length > 0 && !montageEnCours && (
          <section className="rc-style" aria-label="Style du montage" style={{ display: 'grid', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>Le style du montage</h3>
            <ChoixStyle valeur={styleChoisi} onChange={setStyle} reference={reference} origine={projet.remake?.compte ?? null} />
          </section>
        )}

        <div className="rc-panneau-actions">
          <button type="button" className="bouton" onClick={onRefaire}>
            <RotateCcw size={14} aria-hidden="true" /> Refaire une prise
          </button>
          <span className="rc-espace" />
          <button
            type="button"
            className="bouton"
            onClick={async () => toast((await copier(prompt)) ? 'Prompt copié' : 'Copie impossible')}
            title={prompt}
          >
            <Copy size={14} aria-hidden="true" /> Copier le prompt
          </button>
          <button type="button" className="bouton principal" onClick={lancerMontage} disabled={lancement || montageEnCours || prises.length === 0}>
            <Clapperboard size={14} aria-hidden="true" /> {lancement ? 'Lancement…' : montageEnCours ? 'Montage en cours…' : 'Lancer le montage avec Claude'}
          </button>
        </div>
      </div>
    </div>
  )
}

