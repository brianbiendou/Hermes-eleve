import { useMemo } from 'react'
import { usePreference } from '../etat'
import { CONTOURS, FORME_DEFAUT, FORMES, POSITIONS } from '../formesCamera'
import { RESOLUTIONS, type Resolution } from './useMedia'

export type TailleApercu = 'petite' | 'moyenne' | 'grande'
export const LARGEURS_APERCU: Record<TailleApercu, number> = { petite: 200, moyenne: 300, grande: 420 }

const entre = (x: unknown, min: number, max: number, defaut: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : defaut

// Réglages du Recorder, mémorisés dans ce navigateur.
export function usePrefsRecorder() {
  const [camera, setCamera] = usePreference('recorder.camera', '')
  const [micro, setMicro] = usePreference('recorder.micro', '')
  const [resolutionBrute, setResolution] = usePreference<Resolution>('recorder.resolution', '1080p')
  const [tailleBrute, setTailleTexte] = usePreference('recorder.tailleTexte', 44)
  const [miroir, setMiroir] = usePreference('recorder.miroir', true)
  const [apercu, setApercu] = usePreference('recorder.apercu', true)
  const [apercuBrut, setTailleApercu] = usePreference<TailleApercu>('recorder.tailleApercu', 'moyenne')
  const [suiviVoix, setSuiviVoix] = usePreference('recorder.suiviVoix', true)
  // Forme, contour et position de la caméra : aperçu ici, et repris au montage (projet.json, champ camera).
  const [formeBrute, setFormeCamera] = usePreference('recorder.formeCamera', FORME_DEFAUT)
  const [contourBrut, setContourCamera] = usePreference('recorder.contourCamera', 'fin')
  const [positionBrute, setPositionCamera] = usePreference('recorder.positionCamera', 'bas-droite')
  // Fond vert : on n'enregistre que la forme de la caméra, le reste de l'image est vert uni.
  const [fondVert, setFondVert] = usePreference('recorder.fondVert', false)

  const resolution: Resolution = RESOLUTIONS.some((r) => r.id === resolutionBrute) ? resolutionBrute : '1080p'
  const tailleApercu: TailleApercu = apercuBrut in LARGEURS_APERCU ? apercuBrut : 'moyenne'
  const tailleTexte = entre(tailleBrute, 24, 88, 44)
  const formeCamera = FORMES.some((f) => f.id === formeBrute) ? formeBrute : FORME_DEFAUT
  const contourCamera = CONTOURS.some((c) => c.id === contourBrut) ? contourBrut : 'fin'
  const positionCamera = POSITIONS.some((c) => c.id === positionBrute) ? positionBrute : 'bas-droite'
  // Objet stable tant que rien ne change : les panneaux mémoïsés ne se redessinent pas à chaque mot lu.
  return useMemo(
    () => ({
      camera: typeof camera === 'string' ? camera : '',
      setCamera,
      micro: typeof micro === 'string' ? micro : '',
      setMicro,
      resolution,
      setResolution,
      tailleTexte,
      setTailleTexte,
      miroir: miroir !== false,
      setMiroir,
      apercu: apercu !== false,
      setApercu,
      tailleApercu,
      setTailleApercu,
      suiviVoix: suiviVoix !== false,
      setSuiviVoix,
      formeCamera,
      setFormeCamera,
      contourCamera,
      setContourCamera,
      positionCamera,
      setPositionCamera,
      fondVert: fondVert === true,
      setFondVert,
    }),
    [fondVert, setFondVert, formeCamera, setFormeCamera, contourCamera, setContourCamera, positionCamera, setPositionCamera, camera, setCamera, micro, setMicro, resolution, setResolution, tailleTexte, setTailleTexte, miroir, setMiroir, apercu, setApercu, tailleApercu, setTailleApercu, suiviVoix, setSuiviVoix],
  )
}
export type PrefsRecorder = ReturnType<typeof usePrefsRecorder>

// « Caméra » : téléprompteur et webcam. « Atelier » : écran (ou fenêtre) + caméra, avec le conducteur.
export type ModeRecorder = 'camera' | 'atelier'

// Mode choisi pour ce projet, ou null tant que tu n'as rien choisi (le Recorder déduit alors
// le mode du projet). Le Recorder est remonté à chaque changement de projet : la clé reste fixe.
export function useModeRecorder(slug?: string) {
  const [brut, setMode] = usePreference<ModeRecorder | null>(`recorder.mode.${slug ?? 'aucun'}`, null)
  const choisi: ModeRecorder | null = brut === 'camera' || brut === 'atelier' ? brut : null
  return [choisi, setMode] as const
}
