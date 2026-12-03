// Fonctions pures du Studio : formats de temps, transcription, prompt de revue.
import type { Commentaire, Mot, Projet, Version } from '../api'

export const FILTRES = [
  'Plus de 3D Blender',
  'Plus de zooms et de rythme',
  'Détourer le sujet',
  'Sous-titres plus gros',
  'Plus de motion design',
  'Couper les silences',
  'Ajouter des bruitages',
] as const

export const VITESSES = [0.5, 1, 1.5, 2] as const

// 0:08.54 : minutes, secondes, centièmes.
export function formatPrecis(s: number): string {
  const total = Number.isFinite(s) && s > 0 ? Math.floor(s * 100 + 1e-6) : 0
  const m = Math.floor(total / 6000)
  const sec = Math.floor((total % 6000) / 100)
  const c = total % 100
  return `${m}:${String(sec).padStart(2, '0')}.${String(c).padStart(2, '0')}`
}

// « 14 oct., 12:48 »
export function dateVersion(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const jour = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  const heure = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  return `${jour}, ${heure}`
}

// 1080×1920 donne « 9:16 ». Les rapports courants sont reconnus à 2 % près.
const RAPPORTS: [number, string][] = [
  [9 / 16, '9:16'],
  [16 / 9, '16:9'],
  [1, '1:1'],
  [4 / 5, '4:5'],
  [4 / 3, '4:3'],
  [3 / 4, '3:4'],
  [21 / 9, '21:9'],
]
export function formatImage(largeur: number, hauteur: number): string {
  if (!largeur || !hauteur) return ''
  const r = largeur / hauteur
  const connu = RAPPORTS.find(([v]) => Math.abs(v - r) / v < 0.02)
  return connu ? connu[1] : `${largeur}×${hauteur}`
}

export const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`

export function sansAccents(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

// Les raccourcis clavier se taisent quand on écrit (champ, zone de texte, terminal xterm, dialogue).
export function cibleDeSaisie(cible: EventTarget | null): boolean {
  if (!(cible instanceof Element)) return false
  if (cible.closest('dialog, .terminal')) return true
  if (cible instanceof HTMLElement && cible.isContentEditable) return true
  return cible.matches('input, textarea, select')
}

export function trierCommentaires(liste: Commentaire[]): Commentaire[] {
  return [...liste].sort((a, b) => a.t - b.t || a.creeLe.localeCompare(b.creeLe))
}

// Un fichier mots.json écrit à la main ou par un autre outil peut être imparfait : on garde ce qui est lisible.
export function lireMots(brut: unknown): Mot[] {
  if (!Array.isArray(brut)) return []
  const out: Mot[] = []
  for (const m of brut) {
    if (!m || typeof m !== 'object') continue
    const { mot, debut, fin } = m as Record<string, unknown>
    if (typeof mot !== 'string' || typeof debut !== 'number' || !Number.isFinite(debut)) continue
    const f = typeof fin === 'number' && Number.isFinite(fin) ? fin : debut
    out.push({ mot: mot.trim(), debut, fin: Math.max(f, debut) })
  }
  return out.filter((m) => m.mot).sort((a, b) => a.debut - b.debut)
}

// Mot prononcé à l'instant t (recherche dichotomique). -1 avant le premier mot ou dans un long silence.
export function indexMot(mots: Mot[], t: number): number {
  let bas = 0
  let haut = mots.length - 1
  let i = -1
  while (bas <= haut) {
    const milieu = (bas + haut) >> 1
    if (mots[milieu].debut <= t) {
      i = milieu
      bas = milieu + 1
    } else haut = milieu - 1
  }
  if (i < 0) return -1
  return t <= mots[i].fin + 0.6 ? i : -1
}

// Paragraphes de lecture : une coupure à chaque silence marqué, ou après une phrase longue.
export function paragraphes(mots: Mot[]): number[][] {
  const out: number[][] = []
  let courant: number[] = []
  mots.forEach((m, i) => {
    const precedent = mots[i - 1]
    const silence = precedent ? m.debut - precedent.fin : 0
    const finDePhrase = precedent ? /[.!?…]$/.test(precedent.mot) : false
    if (courant.length && (silence > 1.2 || (finDePhrase && courant.length > 35))) {
      out.push(courant)
      courant = []
    }
    courant.push(i)
  })
  if (courant.length) out.push(courant)
  return out
}

export function versionSuivante(projet: Projet): string {
  const max = projet.versionsDetail.reduce((n, v) => Math.max(n, v.numero), 0)
  return `v${max + 1}`
}

// Le prompt autonome de « Copier le prompt » : tout ce qu'il faut à Claude pour appliquer la revue.
export function construirePrompt(projet: Projet, version: Version, commentaires: Commentaire[]): string {
  const ouverts = trierCommentaires(commentaires.filter((c) => c.statut === 'ouvert'))
  const lignes = [
    `Revue de « ${projet.titre} » (projet ${projet.slug}), version ${version.nom} : contenu/${version.fichier}`,
    `Applique ${ouverts.length > 1 ? `ces ${ouverts.length} retours` : 'ce retour'} dans le montage, puis rends la ${versionSuivante(projet)}.`,
    `Quand un retour est traité, passe son statut à "resolu" dans contenu/${projet.dossier}/revues/${version.nom}.json et note dans "reponse" ce que tu as changé.`,
    '',
  ]
  ouverts.forEach((c, i) => {
    const quand = c.fin != null ? `${formatPrecis(c.t)} à ${formatPrecis(c.fin)}` : formatPrecis(c.t)
    let l = `${i + 1}. [${quand}]`
    if (c.mots) l += ` sur « ${c.mots} »`
    if (c.filtre) l += ` (filtre de style : ${c.filtre})`
    if (c.texte) l += ` : ${c.texte.replace(/\n+/g, '\n   ')}`
    lignes.push(l)
    if (c.dessin) lignes.push(`   Dessin sur l’image : contenu/${c.dessin}`)
  })
  return lignes.join('\n')
}
