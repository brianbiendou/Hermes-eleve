import { CameraOff, ChevronDown, ChevronUp, Download, ExternalLink, Eye, EyeOff, Film, Flag, LoaderCircle, MonitorUp, Pencil, RefreshCw, RotateCcw, SkipForward, Square, TriangleAlert, Video } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, formatDuree, type Projet } from './api'
import { aller, useEtat, useMessageServeur, useProjet } from './etat'
import { aligner, ligneDe, preparerScript } from './recorder/alignement'
import { AlertesCapture, ApercusAtelier, descriptionEcran } from './recorder/Atelier'
import Conducteur from './recorder/Conducteur'
import EditeurTexte from './recorder/EditeurTexte'
import { BarreEnvoi, Chrono, Interrupteur, Segments, Touche, useConfirmation, VideoFlux } from './recorder/elements'
import { grouperPrises, type Marqueur } from './recorder/pistes'
import { LARGEURS_APERCU, useModeRecorder, usePrefsRecorder, type ModeRecorder } from './recorder/preferences'
import Prises from './recorder/Prises'
import Prompteur from './recorder/Prompteur'
import Reglages from './recorder/Reglages'
import Scripts from './recorder/Scripts'
import TranscriptionVoix from './recorder/TranscriptionVoix'
import { useCameraDetouree } from './recorder/useCameraDetouree'
import { useCaptureEcran } from './recorder/useCaptureEcran'
import { resteAEnvoyer, useEnregistreur } from './recorder/useEnregistreur'
import { useMedia, type ErreurMedia } from './recorder/useMedia'
import { useSuiviVoix, type EtatSuivi } from './recorder/useSuiviVoix'
import { formeCarree, styleCadre } from './formesCamera'

// Les raccourcis se taisent quand on écrit (champ, zone de texte, terminal) ou dans une liste.
function estSaisie(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file'].includes(el.type)
  return el.closest('.xterm') !== null
}

// La vidéo dont le script s'inspire, pour que tu la regardes avant de valider : l'original d'un remake (remake.url),
// sinon le premier lien de vidéo de la section « ## Sources » du script (idées issues de la veille). Les liens de sons,
// d'articles ou de pages ne comptent pas.
const LIEN_VIDEO =
  /https:\/\/(?:www\.|m\.|vm\.|vt\.)?(?:tiktok\.com\/@[^\s/]+\/video\/\d+|tiktok\.com\/t\/\w+|instagram\.com\/(?:reels?|p)\/[\w-]+|youtube\.com\/(?:shorts\/|watch\?v=)[\w-]+|youtu\.be\/[\w-]+)[^\s)>\]"']*/
function videoInspiration(projet: Projet | null | undefined): { url: string; reseau: string | null } | null {
  if (!projet) return null
  const brut = projet.remake?.url
  let url = typeof brut === 'string' && LIEN_VIDEO.test(brut) ? brut : null
  if (!url && projet.script) {
    const i = projet.script.search(/^##\s*Sources/m)
    url = i >= 0 ? (projet.script.slice(i).match(LIEN_VIDEO)?.[0] ?? null) : null
  }
  if (!url) return null
  const reseau = /tiktok/.test(url) ? 'TikTok' : /instagram/.test(url) ? 'Instagram' : /youtu/.test(url) ? 'YouTube' : null
  return { url, reseau }
}

// Environ 2,6 mots par seconde à l'oral, rythme d'une vidéo courte.
const MOTS_PAR_SECONDE = 2.6
// Deux appuis sur M plus rapprochés que ça : c'est un rebond, pas deux étapes.
const ANTI_REBOND_REPERE = 700
const AUCUNE_ETAPE: Projet['etapes'] = []
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

function ErreurCamera({ erreur, onReessayer, compacte }: { erreur: ErreurMedia; onReessayer: () => void; compacte?: boolean }) {
  return (
    <div className={compacte ? 'rc-bandeau' : 'rc-carte-centre'} role="alert">
      <CameraOff size={compacte ? 16 : 22} aria-hidden="true" className="rc-icone-alerte" />
      <div className="rc-bandeau-texte">
        <b>{erreur.titre}</b>
        <span>{erreur.message}</span>
      </div>
      <button type="button" className="bouton petit" onClick={onReessayer}>
        <RefreshCw size={13} aria-hidden="true" /> Réessayer
      </button>
    </div>
  )
}

function EtatVoix({ disponible, possible, actif, etat, erreur }: { disponible: boolean; possible: boolean; actif: boolean; etat: EtatSuivi; erreur: string | null }) {
  if (!disponible) return <span className="rc-suivi-etat">Indisponible dans ce navigateur, utilise Chrome</span>
  if (!possible) return null
  if (!actif) return <span className="rc-suivi-etat">Flèches ou Espace pour avancer</span>
  if (erreur) return <span className="rc-suivi-etat" data-ton="alerte">{erreur}</span>
  if (etat === 'ecoute')
    return (
      <span className="rc-suivi-etat" data-ton="ok">
        <span className="rc-point-ecoute" aria-hidden="true" /> J’écoute
      </span>
    )
  return <span className="rc-suivi-etat">Démarrage…</span>
}

export default function Recorder({ slug }: { slug?: string }) {
  const { toast } = useEtat()
  const { projet, erreur: erreurProjet, recharger } = useProjet(slug)
  const prefs = usePrefsRecorder()
  const media = useMedia({ cameraId: prefs.camera, microId: prefs.micro, resolution: prefs.resolution })

  // ---------- Mode ----------
  // Atelier (écran + caméra) par défaut pour un script avec conducteur ; mémorisé par projet.
  const [modeChoisi, setMode] = useModeRecorder(slug)
  const etapes = projet?.etapes ?? AUCUNE_ETAPE
  const nbEtapes = etapes.length
  const modeParDefaut: ModeRecorder = projet && nbEtapes > 0 ? 'atelier' : 'camera'
  const mode: ModeRecorder = projet ? (modeChoisi ?? modeParDefaut) : 'camera'
  const atelier = mode === 'atelier'
  // Fond vert (mode caméra) : la caméra enregistrée est la seule forme, sur vert uni.
  const fluxFond = useCameraDetouree(media.flux, prefs.formeCamera, prefs.resolution, prefs.fondVert && !atelier)

  // Clé de contenu : un rechargement du projet (nouvelle prise) ne réinitialise pas la lecture.
  const cleLignes = projet ? projet.lignes.join('\n') : ''
  const script = useMemo(() => preparerScript(cleLignes ? cleLignes.split('\n') : []), [cleLignes])
  const nbLignes = script.lignes.length
  const aDuTexte = nbLignes > 0
  const suiviPossible = script.mots.length > 0

  // ---------- Modification du texte à dire (mode caméra, hors prise) ----------
  const [edition, setEdition] = useState(false)
  useEffect(() => {
    setEdition(false)
  }, [slug, atelier])

  // ---------- Position de lecture (mode caméra) ----------
  const [position, setPosition] = useState({ ligne: 0, pos: 0 })
  useEffect(() => {
    // Script réécrit pendant qu'on est là : on reste sur la même ligne, au début.
    setPosition((p) => {
      const ligne = Math.min(p.ligne, Math.max(0, script.lignes.length - 1))
      return { ligne, pos: script.lignes[ligne]?.debut ?? 0 }
    })
  }, [script])

  const surEntendus = useCallback(
    (mots: string[]) => {
      setPosition((p) => {
        const pos = aligner(script.mots, p.pos, mots)
        return pos === p.pos ? p : { pos, ligne: ligneDe(script, pos, p.ligne) }
      })
    },
    [script],
  )
  // Micro par défaut : la reconnaissance garde sa propre capture (avec traitement de la voix).
  // Micro choisi : on lui confie la piste de ce micro, si le navigateur le permet.
  // En mode atelier, pas de texte à suivre : la reconnaissance reste éteinte.
  const pisteVoix = prefs.micro && prefs.micro !== 'default' ? media.pisteAudio : null
  // Pendant la modification du texte, la reconnaissance se met en pause.
  const suiviVoulu = !atelier && prefs.suiviVoix && suiviPossible && !edition
  const suivi = useSuiviVoix({ actif: suiviVoulu, piste: pisteVoix, surEntendus })
  const suiviActif = suiviVoulu && suivi.disponible
  const { oublier } = suivi

  const allerLigne = useCallback(
    (l: number) => {
      if (!script.lignes.length) return
      const ligne = Math.min(script.lignes.length - 1, Math.max(0, l))
      setPosition({ ligne, pos: script.lignes[ligne].debut })
      oublier()
    },
    [script, oublier],
  )

  // ---------- Conducteur (mode atelier) ----------
  const [etape, setEtape] = useState(0)
  useEffect(() => {
    // Conducteur réécrit pendant qu'on est là : on reste sur une étape qui existe.
    setEtape((e) => Math.min(e, Math.max(0, nbEtapes - 1)))
  }, [nbEtapes])
  const allerEtape = useCallback(
    (i: number) => {
      if (!nbEtapes) return
      setEtape(Math.min(nbEtapes - 1, Math.max(0, i)))
    },
    [nbEtapes],
  )
  // Repères de la prise en cours (ou de la dernière) : l'état pour l'affichage, la référence pour l'envoi.
  const [reperes, setReperes] = useState<Marqueur[]>([])
  const reperesRef = useRef<Marqueur[]>([])
  const dernierRepere = useRef(0)

  // ---------- Enregistrement ----------
  const [panneau, setPanneau] = useState<null | 'apres' | 'liste'>(null)
  const enr = useEnregistreur({
    slug,
    toast,
    surEnvoyee: () => {
      recharger()
      setPanneau('apres')
    },
  })
  const enregistrement = enr.etat === 'enregistrement'
  const [decompte, setDecompte] = useState<number | null>(null)
  const debutPrise = useRef(0) // ligne (caméra) ou étape (atelier) où la prise a commencé

  // ---------- Écran filmé (mode atelier) ----------
  const ecran = useCaptureEcran({
    surFin: () => {
      if (enregistrement) {
        enr.arreter()
        toast('Partage de l’écran arrêté : la prise s’arrête et part au serveur')
      } else toast('Le partage de l’écran s’est arrêté')
    },
  })
  const { liberer: libererEcran, choisir: choisirEcranBrut } = ecran
  // Retour au mode caméra : on rend l'écran (le navigateur retire sa barre de partage).
  useEffect(() => {
    if (!atelier) libererEcran()
  }, [atelier, libererEcran])

  const verrouille = enregistrement || decompte !== null || enr.etat === 'envoi'
  const verrouilleRef = useRef(verrouille)
  useEffect(() => {
    verrouilleRef.current = verrouille
  })
  // Appelé directement depuis un clic : le sélecteur du navigateur exige un geste de l'utilisateur.
  const choisirEcran = useCallback(() => {
    if (verrouilleRef.current) {
      toast('Arrête d’abord la prise en cours')
      return
    }
    void choisirEcranBrut()
  }, [choisirEcranBrut, toast])

  const raisonBloque = !slug
    ? 'Choisis un script ou crée une prise libre pour enregistrer'
    : !projet
      ? 'Chargement du projet…'
      : !media.flux
        ? 'Caméra indisponible'
        : atelier && !ecran.flux
          ? 'Choisis d’abord l’écran ou la fenêtre à filmer'
          : enr.enAttente
            ? 'Réessaie l’envoi ou jette d’abord la prise en attente'
            : edition
              ? 'Enregistre ou annule d’abord la modification du texte'
              : null

  // Démarre les pistes du mode courant ; en atelier, pose le premier repère (étape de départ, t = 0).
  const demarrerPrise = (): boolean => {
    if (atelier) {
      if (!ecran.flux) {
        toast('Le partage de l’écran est coupé : choisis à nouveau la fenêtre')
        return false
      }
      if (!media.flux) {
        toast('Impossible de démarrer : vérifie la caméra')
        return false
      }
      const premier: Marqueur[] = nbEtapes ? [{ t: 0, etape: etape + 1, titre: etapes[etape].titre }] : []
      const ok = enr.demarrer(
        [
          { piste: 'ecran', flux: ecran.flux },
          { piste: 'camera', flux: media.flux },
        ],
        { horodater: true, marqueurs: () => reperesRef.current },
      )
      if (ok) {
        reperesRef.current = premier
        setReperes(premier)
        dernierRepere.current = 0
      }
      return ok
    }
    if (!media.flux) {
      toast('Impossible de démarrer : vérifie la caméra')
      return false
    }
    if (prefs.fondVert) {
      if (!fluxFond) {
        toast('Le fond vert se prépare, réessaie dans une seconde')
        return false
      }
      return enr.demarrer([{ piste: null, flux: fluxFond }])
    }
    return enr.demarrer([{ piste: null, flux: media.flux }])
  }
  const demarrerRef = useRef(demarrerPrise)
  useEffect(() => {
    demarrerRef.current = demarrerPrise
  })

  // La prise démarre au début d'une ligne (ou d'une étape), après 3 secondes.
  const demarrerDecompte = useCallback(
    (depart: number) => {
      if (atelier) {
        const e = Math.min(Math.max(0, depart), Math.max(0, nbEtapes - 1))
        debutPrise.current = e
        setEtape(e)
      } else {
        const l = Math.min(Math.max(0, depart), Math.max(0, script.lignes.length - 1))
        debutPrise.current = l
        setPosition({ ligne: l, pos: script.lignes[l]?.debut ?? 0 })
        oublier()
      }
      setPanneau(null)
      setDecompte(3)
    },
    [atelier, nbEtapes, script, oublier],
  )
  const lancerDecompte = (depart = atelier ? etape : position.ligne) => {
    if (enr.etat !== 'pret' || decompte !== null) return
    if (raisonBloque) {
      toast(raisonBloque)
      return
    }
    demarrerDecompte(depart)
  }

  useEffect(() => {
    if (decompte === null) return
    if (decompte <= 0) {
      setDecompte(null)
      oublier()
      demarrerRef.current()
      return
    }
    const id = window.setTimeout(() => setDecompte(decompte - 1), 1000)
    return () => window.clearTimeout(id)
  }, [decompte, oublier])

  const annulerDecompte = () => {
    setDecompte(null)
    toast('Compte à rebours annulé')
  }

  const recommencer = () => {
    if (!enregistrement) return
    enr.abandonner()
    toast('Prise abandonnée, on recommence')
    demarrerDecompte(debutPrise.current)
  }

  const basculerEnregistrement = () => {
    if (decompte !== null) return
    if (enregistrement) enr.arreter()
    else lancerDecompte()
  }

  const basculerSuivi = () => {
    if (!suivi.disponible) {
      toast('Le suivi de la voix demande Chrome (reconnaissance vocale)')
      return
    }
    if (!suiviPossible) {
      toast('Pas de texte à suivre dans ce projet')
      return
    }
    const actif = !prefs.suiviVoix
    prefs.setSuiviVoix(actif)
    if (actif) allerLigne(position.ligne)
    toast(actif ? 'Suivi de la voix activé' : 'Suivi de la voix coupé')
  }

  // M ou « Étape suivante » : pendant la prise, pose un repère (chapitre) puis passe à l'étape suivante.
  const etapeSuivante = () => {
    if (!nbEtapes) return
    if (etape >= nbEtapes - 1) {
      toast('C’est la dernière étape')
      return
    }
    const suivante = etape + 1
    if (enregistrement) {
      const maintenant = performance.now()
      if (maintenant - dernierRepere.current < ANTI_REBOND_REPERE) return
      dernierRepere.current = maintenant
      const t = Math.round(((maintenant - enr.debut) / 1000) * 100) / 100
      reperesRef.current = [...reperesRef.current, { t, etape: suivante + 1, titre: etapes[suivante].titre }]
      setReperes(reperesRef.current)
    }
    setEtape(suivante)
  }

  // Ctrl+Alt+M depuis n'importe quelle fenêtre (Blender, terminal) : le serveur réserve le raccourci
  // auprès de Windows pendant la prise d'atelier, puis nous prévient à chaque appui.
  const etapeSuivanteRef = useRef(etapeSuivante)
  etapeSuivanteRef.current = etapeSuivante
  const [raccourci, setRaccourci] = useState<string>('inactif')
  const raccourciVoulu = atelier && enregistrement
  useEffect(() => {
    if (!raccourciVoulu) return
    api.raccourci(true).then((r) => setRaccourci(r.etat)).catch(() => setRaccourci('indisponible'))
    return () => {
      api.raccourci(false).catch(() => {})
    }
  }, [raccourciVoulu])
  useMessageServeur('raccourci', () => etapeSuivanteRef.current())
  useMessageServeur('raccourci-etat', (m) => setRaccourci(String(m.etat)))
  useEffect(() => {
    if (raccourci === 'occupe') toast('Ctrl+Alt+M est déjà pris par un autre logiciel : utilise M ou le bouton')
  }, [raccourci, toast])

  // La forme, le contour et la position de la caméra vont dans projet.json : Claude les reprend au montage.
  const cameraProjet = projet?.camera
  useEffect(() => {
    if (!slug || !projet) return
    const voulu = { forme: prefs.formeCamera, contour: prefs.contourCamera, position: prefs.positionCamera, fondVert: prefs.fondVert }
    if (cameraProjet && cameraProjet.forme === voulu.forme && cameraProjet.contour === voulu.contour && cameraProjet.position === voulu.position && Boolean(cameraProjet.fondVert) === voulu.fondVert) return
    const id = window.setTimeout(() => api.majProjet(slug, { camera: voulu }).catch(() => {}), 600)
    return () => window.clearTimeout(id)
  }, [slug, projet, cameraProjet, prefs.formeCamera, prefs.contourCamera, prefs.positionCamera, prefs.fondVert])

  const jeter = useConfirmation()

  const ouvrirEdition = () => {
    if (verrouilleRef.current) {
      toast('Arrête d’abord la prise en cours')
      return
    }
    setPanneau(null)
    setEdition(true)
  }
  const lignesProjet = projet?.lignes
  const enregistrerTexte = useCallback(
    async (lignes: string[]) => {
      if (!slug || !lignesProjet) return false
      try {
        await api.ecrireTexte(slug, lignes, lignesProjet)
        toast('Texte enregistré dans le script')
        recharger()
        return true
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Échec de l’enregistrement du texte')
        return false
      }
    },
    [slug, lignesProjet, toast, recharger],
  )
  const fermerEdition = useCallback(() => setEdition(false), [])

  // ---------- Clavier ----------
  const clavier = useRef<{ bas: (e: KeyboardEvent) => void; haut: (e: KeyboardEvent) => void } | null>(null)
  useEffect(() => {
    clavier.current = {
      bas: (e) => {
        // L'éditeur du texte a ses propres touches (Ctrl+S, Échap).
        if (edition || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || estSaisie(e.target)) return
        const k = e.key
        if (k === 'Escape') {
          if (decompte !== null) {
            e.preventDefault()
            annulerDecompte()
          } else if (panneau) {
            e.preventDefault()
            setPanneau(null)
          }
          return
        }
        const lettre = k.length === 1 ? k.toLowerCase() : ''
        const lettres = atelier ? ['r', 's', 'm'] : ['r', 's', 'v']
        if (lettres.includes(lettre)) {
          e.preventDefault()
          if (e.repeat) return
          if (lettre === 'r') basculerEnregistrement()
          else if (lettre === 's') {
            if (enregistrement) enr.arreter()
          } else if (lettre === 'v') basculerSuivi()
          else if (!panneau) etapeSuivante()
          return
        }
        // Panneau des prises ouvert : flèches et Espace restent aux lecteurs vidéo.
        if (panneau) return
        const curseur = e.target instanceof HTMLInputElement && e.target.type === 'range'
        if (atelier) {
          // Changer d'étape sans poser de repère.
          if (k === 'ArrowDown' || k === 'PageDown') {
            if (curseur && k === 'ArrowDown') return
            e.preventDefault()
            allerEtape(etape + 1)
          } else if (k === 'ArrowUp' || k === 'PageUp') {
            if (curseur && k === 'ArrowUp') return
            e.preventDefault()
            allerEtape(etape - 1)
          }
          return
        }
        if (k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !curseur)) {
          if (curseur && k === 'ArrowDown') return
          e.preventDefault()
          allerLigne(position.ligne + 1)
        } else if (k === 'ArrowUp' || k === 'PageUp') {
          if (curseur && k === 'ArrowUp') return
          e.preventDefault()
          allerLigne(position.ligne - 1)
        }
      },
      // Espace sur un bouton qui a gardé le focus ne doit pas le déclencher (ex. Stop).
      haut: (e) => {
        if (e.key === ' ' && !panneau && !edition && !estSaisie(e.target)) e.preventDefault()
      },
    }
  })
  useEffect(() => {
    const bas = (e: KeyboardEvent) => clavier.current?.bas(e)
    const haut = (e: KeyboardEvent) => clavier.current?.haut(e)
    window.addEventListener('keydown', bas)
    window.addEventListener('keyup', haut)
    return () => {
      window.removeEventListener('keydown', bas)
      window.removeEventListener('keyup', haut)
    }
  }, [])

  // ---------- Affichage ----------
  const ratio = media.infos && media.infos.largeur && media.infos.hauteur ? `${media.infos.largeur} / ${media.infos.hauteur}` : '16 / 9'
  const nbMots = script.mots.length
  const nbPrises = useMemo(() => (projet ? grouperPrises(projet.rushes).length : 0), [projet])
  const sousTitre = !slug
    ? 'Choisis un script pour commencer'
    : !projet
      ? ''
      : atelier
        ? `${nbEtapes ? pluriel(nbEtapes, 'étape') : 'Sans conducteur'} · écran + caméra`
        : aDuTexte
          ? `${nbLignes} ligne${nbLignes > 1 ? 's' : ''} · ${nbMots} mots · ≈ ${formatDuree(nbMots / MOTS_PAR_SECONDE)} à l’oral`
          : projet.aScript
            ? 'Script sans texte à dire'
            : 'Prise libre, sans script'

  const cameraGrande = (
    <div className="rc-camera-grande">
      {media.flux ? (
        <VideoFlux flux={media.flux} miroir={prefs.miroir} className="rc-video" />
      ) : media.erreur ? (
        <ErreurCamera erreur={media.erreur} onReessayer={media.reessayer} />
      ) : (
        <p className="rc-aide">Ouverture de la caméra…</p>
      )}
    </div>
  )

  let contenu
  if (!slug) {
    contenu = (
      <>
        {cameraGrande}
        <div className="rc-invite">
          <Video size={18} aria-hidden="true" />
          <div>
            <b>Prêt à tourner ?</b>
            <p>Choisis un script à gauche pour l’afficher dans le téléprompteur, ou lance une prise libre.</p>
          </div>
        </div>
      </>
    )
  } else if (erreurProjet && !projet) {
    contenu = (
      <div className="rc-carte-centre" role="alert">
        <TriangleAlert size={22} aria-hidden="true" className="rc-icone-alerte" />
        <div className="rc-bandeau-texte">
          <b>Projet introuvable</b>
          <span>{erreurProjet}</span>
        </div>
        <button type="button" className="bouton petit" onClick={() => aller('projets')}>
          Voir les projets
        </button>
      </div>
    )
  } else if (!projet) {
    contenu = <p className="rc-chargement">Chargement du script…</p>
  } else if (atelier) {
    contenu = (
      <>
        <Conducteur
          etapes={etapes}
          lignes={projet.lignes}
          courante={etape}
          taille={prefs.tailleTexte}
          reperes={reperes}
          onAller={allerEtape}
          slug={projet.slug}
        />
        <div className="rc-bandeaux">
          {media.erreur && <ErreurCamera erreur={media.erreur} onReessayer={media.reessayer} compacte />}
          <AlertesCapture
            erreur={ecran.erreur}
            alerte={ecran.alerte}
            masquerAlerte={enregistrement}
            onChoisir={choisirEcran}
            onIgnorer={ecran.ignorerAlerte}
            onOublierErreur={ecran.oublierErreur}
          />
        </div>
        <ApercusAtelier
          ecranFlux={ecran.flux}
          ecranInfos={ecran.infos}
          choixEnCours={ecran.choix}
          captureDisponible={ecran.disponible}
          onChoisir={choisirEcran}
          cameraFlux={media.flux}
          cameraChargement={media.chargement}
          miroir={prefs.miroir}
          formeCamera={prefs.formeCamera}
          contourCamera={prefs.contourCamera}
          positionCamera={prefs.positionCamera}
          apercu={prefs.apercu}
          setApercu={prefs.setApercu}
          tailleApercu={prefs.tailleApercu}
          verrouille={verrouille}
        />
      </>
    )
  } else if (edition) {
    contenu = <EditeurTexte initiales={projet.lignes} courante={position.ligne} onEnregistrer={enregistrerTexte} onFermer={fermerEdition} />
  } else if (!aDuTexte) {
    contenu = (
      <>
        {cameraGrande}
        <div className="rc-invite">
          <Video size={18} aria-hidden="true" />
          {projet.aScript ? (
            <div>
              <b>Ce script n’a pas encore de texte à dire</b>
              <p>
                Ajoute une section « Texte à dire » dans le <a href={`#/contenu/projets/${encodeURIComponent(projet.slug)}/script`}>script</a>, ou filme
                librement.
              </p>
            </div>
          ) : (
            <div>
              <b>Prise libre</b>
              <p>Parle librement, Claude gardera le meilleur au montage.</p>
            </div>
          )}
        </div>
      </>
    )
  } else {
    contenu = (
      <>
        <Prompteur script={script} ligne={position.ligne} pos={position.pos} motAMot={suiviActif} taille={prefs.tailleTexte} onAller={allerLigne} />
        {media.erreur && <ErreurCamera erreur={media.erreur} onReessayer={media.reessayer} compacte />}
        {prefs.apercu ? (
          <div
            className="rc-vignette"
            data-position={prefs.positionCamera}
            style={{
              width: formeCarree(prefs.formeCamera) ? Math.round(LARGEURS_APERCU[prefs.tailleApercu] * 0.62) : LARGEURS_APERCU[prefs.tailleApercu],
              aspectRatio: formeCarree(prefs.formeCamera) ? '1 / 1' : ratio,
              ...styleCadre({ forme: prefs.formeCamera, contour: prefs.contourCamera }),
            }}
          >
            {media.flux ? (
              <VideoFlux flux={media.flux} miroir={prefs.miroir} className="rc-video" />
            ) : (
              <div className="rc-vignette-vide">
                <CameraOff size={16} aria-hidden="true" />
                {media.chargement ? 'Ouverture…' : 'Pas de caméra'}
              </div>
            )}
            <button type="button" className="rc-vignette-masquer" onClick={() => prefs.setApercu(false)} aria-label="Masquer l’aperçu caméra">
              <EyeOff size={14} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button type="button" className="bouton petit rc-vignette-afficher" onClick={() => prefs.setApercu(true)}>
            <Eye size={14} aria-hidden="true" /> Aperçu
          </button>
        )}
      </>
    )
  }

  const enAttente = enr.enAttente
  const dernier = reperes.length > 1 ? reperes[reperes.length - 1] : null
  const inspiration = videoInspiration(projet)

  return (
    <div className="rc">
      <Scripts slug={slug} verrouille={enregistrement || enr.etat === 'envoi'} />

      <section className="rc-centre" aria-label={atelier ? 'Conducteur' : 'Téléprompteur'}>
        <header className="rc-tete">
          <div className="rc-tete-titres">
            <h1>{projet?.titre ?? (slug ? 'Chargement…' : 'Recorder')}</h1>
            {sousTitre && <p className="rc-aide mono">{sousTitre}</p>}
          </div>
          {projet && (
            <div className="rc-tete-actions">
              {inspiration && (
                <a
                  className="bouton petit fantome"
                  href={inspiration.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Ouvrir la vidéo dont le script s’inspire : ${inspiration.url}`}
                >
                  <ExternalLink size={14} aria-hidden="true" /> Vidéo d’inspiration
                  {inspiration.reseau && <span className="discret">{inspiration.reseau}</span>}
                </a>
              )}
              <div className="rc-mode">
                <Segments<ModeRecorder>
                  etiquette="Mode d’enregistrement"
                  valeur={mode}
                  onChange={setMode}
                  options={[
                    { id: 'camera', nom: 'Caméra', desactive: verrouille || edition, titre: 'Webcam et téléprompteur' },
                    {
                      id: 'atelier',
                      nom: 'Écran + caméra',
                      desactive: verrouille || edition || !ecran.disponible,
                      titre: ecran.disponible ? 'Pour les ateliers : ton écran et ta caméra, avec le conducteur' : 'Ce navigateur ne sait pas filmer l’écran',
                    },
                  ]}
                />
              </div>
              {!atelier && (
                <button
                  type="button"
                  className="bouton petit fantome"
                  onClick={ouvrirEdition}
                  disabled={verrouille || edition}
                  title={verrouille ? 'Impossible pendant une prise' : 'Corriger, ajouter, supprimer ou déplacer des phrases du texte à dire'}
                >
                  <Pencil size={14} aria-hidden="true" /> Modifier le texte
                </button>
              )}
              <button type="button" className="bouton petit fantome" onClick={() => setPanneau('liste')} disabled={verrouille || edition}>
                <Film size={14} aria-hidden="true" /> Prises ({nbPrises})
              </button>
            </div>
          )}
        </header>

        <div className="rc-scene" data-rec={enregistrement} data-mode={mode}>
          {contenu}
          {enregistrement && (
            <div className="rc-badge-rec" role="status">
              <span className="rc-point-rec" aria-hidden="true" />
              REC <Chrono depuis={enr.debut} />
            </div>
          )}
          {decompte !== null && decompte > 0 && (
            <div className="rc-decompte" role="group" aria-label="Compte à rebours avant l’enregistrement">
              <span key={decompte} className="rc-decompte-chiffre" aria-live="assertive">
                {decompte}
              </span>
              <p>
                La prise démarre. <Touche>Échap</Touche> pour annuler
              </p>
              <button type="button" className="bouton petit" onClick={annulerDecompte}>
                Annuler
              </button>
            </div>
          )}
          {panneau && projet && (
            <Prises
              projet={projet}
              juste={panneau === 'apres'}
              onFermer={() => setPanneau(null)}
              onRefaire={() => lancerDecompte(debutPrise.current)}
              recharger={recharger}
            />
          )}
        </div>

        {suiviVoulu && (
          <TranscriptionVoix disponible={suivi.disponible} etat={suivi.etat} erreur={suivi.erreur} abonner={suivi.abonner} piste={media.pisteAudio} />
        )}

        {enr.progression && <BarreEnvoi progression={enr.progression} />}

        {enAttente && (
          <div className="rc-alerte" role="alert">
            <TriangleAlert size={16} aria-hidden="true" className="rc-icone-alerte" />
            <div className="rc-bandeau-texte">
              <b>L’envoi de la prise a échoué ({enAttente.erreur})</b>
              <span>
                {enAttente.prise ? `Reste à envoyer : ${resteAEnvoyer(enAttente).join(', ')}. ` : ''}
                La prise de {formatDuree(enAttente.duree)} est gardée en mémoire tant que tu restes sur cette page.
              </span>
            </div>
            <div className="rangee">
              <button type="button" className="bouton petit principal" onClick={enr.reessayerEnvoi} disabled={enr.etat === 'envoi'}>
                <RefreshCw size={13} aria-hidden="true" /> Réessayer l’envoi
              </button>
              <button type="button" className="bouton petit" onClick={enr.telechargerEnAttente}>
                <Download size={13} aria-hidden="true" /> Télécharger
              </button>
              <button
                type="button"
                className={`bouton petit ${jeter.arme ? 'rc-danger' : 'fantome'}`}
                onClick={() => {
                  if (!jeter.arme) return jeter.armer()
                  jeter.desarmer()
                  enr.jeterEnAttente()
                  toast('Prise jetée')
                }}
              >
                {jeter.arme ? 'Confirmer' : 'Jeter'}
              </button>
            </div>
          </div>
        )}

        <footer className="rc-bas">
          <div className="rc-bas-gauche mono" aria-live="polite">
            {atelier ? (
              nbEtapes ? (
                <>
                  Étape <b>{etape + 1}</b> / {nbEtapes}
                </>
              ) : (
                <span className="discret">Sans conducteur</span>
              )
            ) : aDuTexte ? (
              <>
                Ligne <b>{position.ligne + 1}</b> / {nbLignes}
              </>
            ) : (
              <span className="discret">{slug ? 'Sans texte' : 'Aucun script'}</span>
            )}
          </div>

          <div className="rc-bas-centre">
            {atelier ? (
              <button
                type="button"
                className="bouton"
                onClick={() => allerEtape(etape - 1)}
                disabled={!nbEtapes || etape === 0}
                aria-label="Étape précédente"
                title="Étape précédente, sans repère (flèche haut)"
              >
                <ChevronUp size={16} aria-hidden="true" />
                <span className="rc-libelle">Précédente</span>
              </button>
            ) : (
              <button
                type="button"
                className="bouton"
                onClick={() => allerLigne(position.ligne - 1)}
                disabled={!aDuTexte || position.ligne === 0}
                aria-label="Précédente"
                title="Ligne précédente (flèche haut)"
              >
                <ChevronUp size={16} aria-hidden="true" />
                <span className="rc-libelle">Précédente</span>
              </button>
            )}
            <button
              type="button"
              className="bouton rec rc-bouton-rec"
              data-etat={enr.etat}
              onClick={basculerEnregistrement}
              disabled={enr.etat === 'envoi' || decompte !== null || (!enregistrement && raisonBloque !== null)}
              title={enregistrement ? 'Arrêter (S ou R)' : (raisonBloque ?? 'Enregistrer (R)')}
            >
              {enregistrement ? (
                <>
                  <Square size={12} fill="currentColor" aria-hidden="true" /> Stop <Chrono depuis={enr.debut} />
                </>
              ) : enr.etat === 'envoi' ? (
                <>
                  <LoaderCircle size={15} className="rc-tourne" aria-hidden="true" /> Envoi…
                  {enr.progression && <span className="rc-chrono">{enr.progression.pourcent} %</span>}
                </>
              ) : (
                <>
                  <span className="rc-pastille-rec" aria-hidden="true" /> Enregistrer <Touche>R</Touche>
                </>
              )}
            </button>
            <button type="button" className="bouton" onClick={recommencer} disabled={!enregistrement} aria-label="Recommencer la prise" title="Jette la prise en cours et relance le compte à rebours">
              <RotateCcw size={14} aria-hidden="true" />
              <span className="rc-libelle">Recommencer la prise</span>
            </button>
            {atelier ? (
              <button
                type="button"
                className="bouton rc-bouton-etape"
                onClick={etapeSuivante}
                disabled={!nbEtapes || etape >= nbEtapes - 1}
                aria-label={enregistrement ? 'Étape suivante, avec repère (M ou Ctrl+Alt+M)' : 'Étape suivante (M)'}
                title={enregistrement ? 'Pose un repère et passe à l’étape suivante. Ctrl+Alt+M marche depuis n’importe quelle fenêtre.' : 'Étape suivante (M). Pendant la prise, Ctrl+Alt+M marche depuis n’importe quelle fenêtre.'}
              >
                <SkipForward size={14} aria-hidden="true" />
                <span className="rc-libelle">Étape suivante</span>
                <Touche>{enregistrement && raccourci === 'actif' ? 'Ctrl+Alt+M' : 'M'}</Touche>
              </button>
            ) : (
              <button
                type="button"
                className="bouton"
                onClick={() => allerLigne(position.ligne + 1)}
                disabled={!aDuTexte || position.ligne >= nbLignes - 1}
                aria-label="Suivante"
                title="Ligne suivante (flèche bas ou Espace)"
              >
                <span className="rc-libelle">Suivante</span>
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="rc-bas-droite">
            {atelier ? (
              <>
                {ecran.infos ? (
                  <span className="rc-suivi-etat">
                    <MonitorUp size={12} aria-hidden="true" /> {descriptionEcran(ecran.infos)}
                  </span>
                ) : (
                  <span className="rc-suivi-etat" data-ton="alerte">
                    <MonitorUp size={12} aria-hidden="true" /> Aucun écran choisi
                  </span>
                )}
                {reperes.length > 0 && (
                  <span className="rc-suivi-etat" data-ton={enregistrement ? 'ok' : undefined} aria-live="polite">
                    <Flag size={12} aria-hidden="true" /> {pluriel(reperes.length, 'repère')}
                    {dernier ? ` · dernier à ${formatDuree(dernier.t)}` : ''}
                  </span>
                )}
              </>
            ) : (
              <>
                <Interrupteur
                  actif={suiviActif}
                  onChange={basculerSuivi}
                  disabled={!suivi.disponible || !suiviPossible}
                  title={!suivi.disponible ? 'La reconnaissance vocale n’existe pas dans ce navigateur' : !suiviPossible ? 'Pas de texte à suivre' : 'Raccourci : V'}
                >
                  Suivi de la voix <Touche>V</Touche>
                </Interrupteur>
                <EtatVoix disponible={suivi.disponible} possible={suiviPossible} actif={suiviActif} etat={suivi.etat} erreur={suivi.erreur} />
              </>
            )}
          </div>
        </footer>
      </section>

      <Reglages
        prefs={prefs}
        cameras={media.cameras}
        micros={media.micros}
        infos={media.infos}
        pisteAudio={media.pisteAudio}
        verrouille={verrouille}
        mode={mode}
        ecranInfos={ecran.infos}
        ecranChoix={ecran.choix}
        captureDisponible={ecran.disponible}
        onChoisirEcran={choisirEcran}
      />
    </div>
  )
}
