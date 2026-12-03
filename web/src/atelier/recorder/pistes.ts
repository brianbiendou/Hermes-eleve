import type { Fichier } from '../api'

// Mode atelier : une prise = une piste écran + une piste caméra (avec le micro), démarrées
// ensemble et nommées par le serveur rushes/prise-<prise>-<piste>.<ext>.
export type NomPiste = 'ecran' | 'camera'
export const LIBELLES_PISTE: Record<NomPiste, string> = { ecran: 'écran', camera: 'caméra' }

// Repère posé pendant la prise : t en secondes depuis le début, etape numérotée à partir de 1.
export interface Marqueur {
  t: number
  etape: number
  titre: string
}

// Horodatage commun aux pistes d'une prise, heure locale : AAAAMMJJ-HHMMSS.
export function horodatagePrise(d = new Date()) {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`
}

export type GroupePrise =
  | { type: 'simple'; cle: string; numero: number; fichier: Fichier }
  | { type: 'atelier'; cle: string; numero: number; prise: string; ecran: Fichier | null; camera: Fichier | null }

const MOTIF_PISTE = /^prise-(\d{8}-\d{6})-(ecran|camera)\.[a-z0-9]+$/i

// Regroupe les fichiers de rushes/ par prise (les deux pistes d'une prise d'atelier n'en font qu'une),
// dans l'ordre du serveur (chronologique), numérotées à partir de 1.
export function grouperPrises(rushes: readonly Fichier[]): GroupePrise[] {
  const groupes: GroupePrise[] = []
  const paires = new Map<string, Extract<GroupePrise, { type: 'atelier' }>>()
  for (const f of rushes) {
    const m = f.nom.match(MOTIF_PISTE)
    if (!m) {
      groupes.push({ type: 'simple', cle: f.nom, numero: groupes.length + 1, fichier: f })
      continue
    }
    let g = paires.get(m[1])
    if (!g) {
      g = { type: 'atelier', cle: `prise-${m[1]}`, numero: groupes.length + 1, prise: m[1], ecran: null, camera: null }
      paires.set(m[1], g)
      groupes.push(g)
    }
    if (m[2].toLowerCase() === 'ecran') g.ecran = f
    else g.camera = f
  }
  return groupes
}

export const fichiersDuGroupe = (g: GroupePrise): Fichier[] =>
  g.type === 'simple' ? [g.fichier] : [g.ecran, g.camera].filter((f): f is Fichier => f !== null)
