import { CameraOff, Eye, EyeOff, MonitorUp, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { styleCadre } from '../formesCamera'
import { VideoFlux } from './elements'
import { LARGEURS_APERCU, type TailleApercu } from './preferences'
import { LIBELLES_SURFACE, MESSAGES_ALERTE, type AlerteEcran, type InfosEcran } from './useCaptureEcran'

export const descriptionEcran = (i: InfosEcran) => `${LIBELLES_SURFACE[i.surface]} · ${i.largeur} × ${i.hauteur}`

// Coin bas droit de la scène, en mode atelier : la caméra en pastille et l'écran filmé en vignette,
// comme au montage. Sans écran choisi, la vignette laisse place au bouton qui ouvre le sélecteur.
export function ApercusAtelier({
  ecranFlux,
  ecranInfos,
  choixEnCours,
  captureDisponible,
  onChoisir,
  cameraFlux,
  cameraChargement,
  miroir,
  apercu,
  setApercu,
  tailleApercu,
  verrouille,
  formeCamera,
  contourCamera,
  positionCamera,
}: {
  ecranFlux: MediaStream | null
  ecranInfos: InfosEcran | null
  choixEnCours: boolean
  captureDisponible: boolean
  onChoisir: () => void
  cameraFlux: MediaStream | null
  cameraChargement: boolean
  miroir: boolean
  apercu: boolean
  setApercu: (v: boolean) => void
  tailleApercu: TailleApercu
  verrouille: boolean
  formeCamera: string
  contourCamera: string
  positionCamera: string
}) {
  const largeur = LARGEURS_APERCU[tailleApercu]
  const diametre = Math.max(72, Math.round(largeur * 0.34))
  const ratio = ecranInfos && ecranInfos.largeur && ecranInfos.hauteur ? `${ecranInfos.largeur} / ${ecranInfos.hauteur}` : '16 / 9'

  if (ecranFlux && !apercu) {
    return (
      <button type="button" className="bouton petit rc-vignette-afficher" onClick={() => setApercu(true)}>
        <Eye size={14} aria-hidden="true" /> Aperçus
      </button>
    )
  }

  return (
    <div className="rc-apercus" data-position={positionCamera}>
      {apercu && (
        <div className="rc-pastille-camera" style={{ width: diametre, height: diametre, ...styleCadre({ forme: formeCamera, contour: contourCamera }) }} title="Ta caméra, en pastille au montage">
          {cameraFlux ? (
            <VideoFlux flux={cameraFlux} miroir={miroir} className="rc-video" />
          ) : (
            <div className="rc-vignette-vide">
              <CameraOff size={16} aria-hidden="true" />
              <span className="rc-visuellement-cache">{cameraChargement ? 'Ouverture de la caméra' : 'Pas de caméra'}</span>
            </div>
          )}
        </div>
      )}

      {ecranFlux ? (
        <div className="rc-vignette rc-vignette-ecran" style={{ width: largeur, aspectRatio: ratio }}>
          <VideoFlux flux={ecranFlux} className="rc-video" />
          {ecranInfos && <span className="rc-apercu-etiquette mono">{descriptionEcran(ecranInfos)}</span>}
          <div className="rc-apercu-actions">
            <button
              type="button"
              className="rc-vignette-bouton"
              onClick={onChoisir}
              disabled={verrouille || choixEnCours}
              aria-label="Changer d’écran ou de fenêtre"
              title={verrouille ? 'Impossible pendant la prise' : 'Changer d’écran ou de fenêtre'}
            >
              <RefreshCw size={14} aria-hidden="true" />
            </button>
            <button type="button" className="rc-vignette-bouton" onClick={() => setApercu(false)} aria-label="Masquer les aperçus" title="Masquer les aperçus">
              <EyeOff size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div className="rc-choix-ecran" style={{ width: Math.max(largeur, 260) }}>
          <MonitorUp size={18} aria-hidden="true" />
          <b>Quelle fenêtre filmer ?</b>
          <p>Blender, le terminal… Jamais l’orchestrateur : le conducteur serait dans la vidéo.</p>
          <button type="button" className="bouton principal petit" onClick={onChoisir} disabled={choixEnCours || !captureDisponible}>
            <MonitorUp size={13} aria-hidden="true" /> {choixEnCours ? 'Choix en cours…' : 'Choisir l’écran ou la fenêtre'}
          </button>
        </div>
      )}
    </div>
  )
}

// Bandeaux du mode atelier : capture refusée, ou source qui risque de filmer le conducteur.
export function AlertesCapture({
  erreur,
  alerte,
  masquerAlerte,
  onChoisir,
  onIgnorer,
  onOublierErreur,
}: {
  erreur: string | null
  alerte: AlerteEcran | null
  masquerAlerte: boolean
  onChoisir: () => void
  onIgnorer: () => void
  onOublierErreur: () => void
}) {
  return (
    <>
      {erreur && (
        <div className="rc-bandeau" role="alert">
          <TriangleAlert size={16} aria-hidden="true" className="rc-icone-alerte" />
          <div className="rc-bandeau-texte">
            <b>Capture de l’écran impossible</b>
            <span>{erreur}</span>
          </div>
          <button type="button" className="bouton petit fantome icone" onClick={onOublierErreur} aria-label="Fermer le message">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {alerte && !masquerAlerte && (
        <div className="rc-bandeau" data-ton="alerte" role="status">
          <TriangleAlert size={16} aria-hidden="true" className="rc-icone-avertissement" />
          <div className="rc-bandeau-texte">
            <b>{MESSAGES_ALERTE[alerte].titre}</b>
            <span>{MESSAGES_ALERTE[alerte].message}</span>
          </div>
          <button type="button" className="bouton petit" onClick={onChoisir}>
            <MonitorUp size={13} aria-hidden="true" /> Changer
          </button>
          <button type="button" className="bouton petit fantome icone" onClick={onIgnorer} aria-label="Ignorer cet avertissement" title="Ignorer">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  )
}
