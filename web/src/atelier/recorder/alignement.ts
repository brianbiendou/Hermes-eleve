// Alignement de ce que la reconnaissance vocale entend sur le texte du téléprompteur.
// Fonctions pures et sans dépendance : node les exécute directement pour les tests.
//
// Principe : on aligne les derniers mots entendus sur une fenêtre du script qui couvre
// la fin de ce qui est déjà lu et les mots à venir (alignement local à la Smith-Waterman).
// La meilleure explication des mots les plus récents dit où en est la lecture :
// si elle tombe dans ce qui est déjà lu, on ne bouge pas ; si elle tombe devant, on avance.
// Un saut de plusieurs mots exige des preuves nouvelles (plusieurs mots reconnus d'affilée).

// Les nombres sont ramenés en chiffres, des deux côtés, pour que « trois » et « 3 » se rejoignent.
const NOMBRES: Record<string, string> = {
  deux: '2', trois: '3', quatre: '4', cinq: '5', six: '6', sept: '7', huit: '8', neuf: '9', dix: '10',
  onze: '11', douze: '12', treize: '13', quatorze: '14', quinze: '15', seize: '16', vingt: '20',
  trente: '30', quarante: '40', cinquante: '50', soixante: '60', cent: '100', mille: '1000',
}

// Mots-outils : trop fréquents pour prouver à eux seuls où l'on en est.
const MOTS_OUTILS = new Set(
  ('a au aux avec c ca ce ces cet cette d dans de des du elle en est et il ils j je l la le les leur lui m ma ' +
    'mais me mes moi mon n ne nous on ou par pas pour qu que qui s sa se ses si son sur t ta te tes toi ton tu ' +
    'un une vos votre vous y')
    .split(' '),
)

// Minuscules, sans accents ni ponctuation ; apostrophes et traits d'union séparent les mots
// (« aujourd'hui » donne « aujourd hui » des deux côtés, la reconnaissance faisant pareil).
export function decouper(texte: string): string[] {
  return texte
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean)
    .map((m) => NOMBRES[m] ?? m)
}

export function poids(mot: string): number {
  if (/^\d+$/.test(mot)) return 0.8
  if (mot.length <= 2 || MOTS_OUTILS.has(mot)) return 0.35
  if (mot.length === 3) return 0.6
  return 1
}

// Distance d'édition (Levenshtein), abandonnée dès qu'elle dépasse `max`.
export function distance(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j)
  let cour = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    cour[0] = i
    let minimum = i
    for (let j = 1; j <= b.length; j++) {
      const cout = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1
      cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + cout)
      if (cour[j] < minimum) minimum = cour[j]
    }
    if (minimum > max) return max + 1
    const t = prec
    prec = cour
    cour = t
  }
  return prec[b.length]
}

// 1 si identique, un peu moins si mal reconnu (tolérance selon la longueur), 0 sinon.
// `enCours` : dernier mot d'un résultat provisoire, souvent coupé (« extra » pour « extraordinaire »).
export function ressemblance(entendu: string, ecrit: string, enCours = false): number {
  if (entendu === ecrit) return 1
  const court = Math.min(entendu.length, ecrit.length)
  const long = Math.max(entendu.length, ecrit.length)
  if (court >= 4) {
    const tolerance = long <= 5 ? 1 : long <= 8 ? 2 : 3
    const d = distance(entendu, ecrit, tolerance)
    if (d <= tolerance) return 1 - d / (long + 2)
  }
  if (enCours && entendu.length >= 3 && ecrit.startsWith(entendu)) return 0.7
  return 0
}

export interface OptionsAlignement {
  fenetre?: number // nombre de mots regardés devant la position courante
  seuil?: number // score minimal pour avancer
}

const PENALITE_SUBSTITUTION = 0.4 // un mot entendu à la place d'un mot écrit
const PENALITE_ENTENDU = 0.3 // un mot entendu en trop (« euh », improvisation)
const PENALITE_SAUTE = 0.3 // un mot écrit non prononcé
const PENALITE_SAUT_LONG = 0.15 // par mot non lu sauté, quand on saute plus d'un mot

// Renvoie la nouvelle position (indice du prochain mot à lire), jamais en arrière.
// `script` et `entendus` sont déjà découpés par `decouper`.
export function aligner(script: readonly string[], pos: number, entendus: readonly string[], options: OptionsAlignement = {}): number {
  const fenetre = options.fenetre ?? 25
  const seuil = options.seuil ?? 1
  const k = entendus.length
  if (k === 0 || pos >= script.length) return pos
  const debut = Math.max(0, pos - k - 4)
  const fin = Math.min(script.length, pos + fenetre)
  const largeur = fin - debut

  // Pour chaque case : score, preuves nouvelles (mots reconnus au-delà de pos), mots non lus sautés.
  let hP = new Float64Array(largeur + 1)
  let hC = new Float64Array(largeur + 1)
  let nP = new Float64Array(largeur + 1)
  let nC = new Float64Array(largeur + 1)
  let sP = new Int32Array(largeur + 1)
  let sC = new Int32Array(largeur + 1)

  interface Candidat { h: number; i: number; g: number; nouveau: number; saute: number }
  let meilleur: Candidat | null = null
  const candidats: Candidat[] = []

  for (let i = 1; i <= k; i++) {
    const mot = entendus[i - 1]
    const enCours = i === k
    const recent = i > k - 3 // l'un des trois derniers mots entendus
    hC[0] = 0
    nC[0] = 0
    sC[0] = 0
    for (let j = 1; j <= largeur; j++) {
      const g = debut + j - 1
      const neuf = g >= pos
      const sim = ressemblance(mot, script[g], enCours)
      let h = 0
      let nouveau = 0
      let saute = 0
      let correspondance = false
      if (sim > 0) {
        const gain = sim * poids(script[g])
        if (hP[j - 1] > 0) {
          h = hP[j - 1] + gain
          nouveau = nP[j - 1] + (neuf ? gain : 0)
          saute = sP[j - 1]
        } else {
          h = gain
          nouveau = neuf ? gain : 0
          saute = neuf ? g - pos : 0
        }
        correspondance = true
      } else if (hP[j - 1] > 0) {
        h = hP[j - 1] - PENALITE_SUBSTITUTION
        nouveau = nP[j - 1]
        saute = sP[j - 1] + (neuf ? 1 : 0)
      }
      const haut = hP[j] - PENALITE_ENTENDU
      if (haut > h) {
        h = haut
        nouveau = nP[j]
        saute = sP[j]
        correspondance = false
      }
      const gauche = hC[j - 1] - PENALITE_SAUTE
      if (gauche > h) {
        h = gauche
        nouveau = nC[j - 1]
        saute = sC[j - 1] + (neuf ? 1 : 0)
        correspondance = false
      }
      if (h <= 0) {
        h = 0
        nouveau = 0
        saute = 0
        correspondance = false
      }
      hC[j] = h
      nC[j] = nouveau
      sC[j] = saute
      if (correspondance && recent) {
        const c: Candidat = { h, i, g, nouveau, saute }
        if (!meilleur || h > meilleur.h + 1e-9 || (h > meilleur.h - 1e-9 && i > meilleur.i)) meilleur = c
        if (neuf) candidats.push(c)
      }
    }
    ;[hP, hC] = [hC, hP]
    ;[nP, nC] = [nC, nP]
    ;[sP, sC] = [sC, sP]
  }

  // Les mots les plus récents s'expliquent mieux par ce qui est déjà lu : on reste.
  if (!meilleur || meilleur.g < pos) return pos

  let retenu: Candidat | null = null
  for (const c of candidats) {
    const confiance = c.saute <= 1 ? c.h : c.nouveau - PENALITE_SAUT_LONG * (c.saute - 1)
    if (confiance < seuil) continue
    if (!retenu || c.h > retenu.h + 1e-9 || (c.h > retenu.h - 1e-9 && c.i > retenu.i)) retenu = c
  }
  return retenu ? Math.max(pos, retenu.g + 1) : pos
}

// ---------- Script préparé pour l'affichage et l'alignement ----------
export interface Jeton {
  texte: string // tel qu'écrit, ponctuation comprise
  premier: number // indice global du premier mot
  nb: number // nombre de mots alignables (0 pour un signe isolé)
}
export interface LigneScript {
  texte: string
  jetons: Jeton[]
  debut: number // indice global du premier mot
  fin: number // indice global après le dernier mot
}
export interface ScriptPrepare {
  lignes: LigneScript[]
  mots: string[]
  ligneDuMot: number[]
}

export function preparerScript(lignes: readonly string[]): ScriptPrepare {
  const mots: string[] = []
  const ligneDuMot: number[] = []
  const sortie = lignes.map((texte, l) => {
    const debut = mots.length
    const jetons = texte
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => {
        const sous = decouper(t)
        const premier = mots.length
        for (const m of sous) {
          mots.push(m)
          ligneDuMot.push(l)
        }
        return { texte: t, premier, nb: sous.length }
      })
    return { texte, jetons, debut, fin: mots.length }
  })
  return { lignes: sortie, mots, ligneDuMot }
}

// Ligne affichée pour une position : celle du prochain mot, ou la dernière à la fin du script.
export function ligneDe(script: ScriptPrepare, pos: number, ligneMin = 0): number {
  const derniere = Math.max(0, script.lignes.length - 1)
  const l = pos < script.mots.length ? script.ligneDuMot[pos] : derniere
  return Math.min(derniere, Math.max(l, ligneMin))
}
