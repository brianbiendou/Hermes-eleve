// Contrat entre l'interface et le serveur local. Les contenus sont des fichiers dans contenu/,
// servis sous /media/<chemin relatif à contenu/>.

export type Plateforme = 'youtube' | 'youtube-shorts' | 'tiktok' | 'instagram' | 'facebook' | 'linkedin' | 'x'
// reseaux = vidéo pour tes réseaux (le seul type de projet de cette version de Hermes).
export type TypeProjet = 'reseaux'
export type Statut = 'idee' | 'script' | 'tournage' | 'montage' | 'revue' | 'publication' | 'publie'

export interface Compte {
  plateforme: Plateforme
  nom: string
  lien?: string
}
// Une de tes marques (contenu/poles.json) : « moi » au départ, renommable dans les Réglages.
export interface Pole {
  id: string
  nom: string
  couleur: string
  description?: string
  comptes: Compte[]
  niche?: { description?: string; sujets?: string[]; motsCles?: Record<string, string[]> }
}

export interface SourceBuzz {
  url: string
  plateforme?: string
  compte?: string
  vues?: number
  likes?: number
  commentaires?: number
  date?: string
  note?: string
}
export interface Idee {
  slug: string
  titre: string
  pole: string
  format?: 'vertical' | 'long' | 'post'
  hook?: string
  angle?: string
  pourquoi?: string
  structure?: string[]
  conseils?: string[] // comment tourner, quoi montrer en première seconde, quand poster
  sources?: SourceBuzz[]
  statut: 'nouvelle' | 'retenue' | 'ecartee' | 'projet'
  projet?: string
  creeLe?: string
  _erreur?: string
}

export interface Fichier {
  nom: string
  fichier: string
  taille?: number
  date?: string
}
export interface Version {
  nom: string // v1, v2…
  numero: number
  fichier: string
  mots: string | null // chemin de vN.mots.json s'il existe
  taille?: number
  date?: string
}
export interface Mot {
  mot: string
  debut: number
  fin: number
}
export interface Commentaire {
  id: string
  t: number
  fin?: number
  mots?: string
  texte: string
  dessin?: string
  filtre?: string
  statut: 'ouvert' | 'resolu'
  reponse?: string // ce que Claude a changé en traitant le retour
  creeLe: string
}
export interface Revue {
  version: string
  commentaires: Commentaire[]
}
export interface EntreePublication {
  id: string
  plateforme: Plateforme
  compte?: string
  fichier?: string // relatif à publication/
  fichiers?: string[] // carrousel : les images dans l'ordre, relatives à publication/ (à la place de fichier)
  legende?: string // fichier texte relatif à publication/
  titre?: string
  date?: string // AAAA-MM-JJ
  heure?: string // HH:MM, heure de Paris
  statut: 'a-publier' | 'publie'
  lien?: string
  publieLe?: string
  // Son tendance à ajouter dans l'appli au moment de poster (la vidéo sans musique est fournie à côté).
  son?: { titre: string; lien?: string; usage?: string; note?: string }
}
export interface EntreeCalendrier extends EntreePublication {
  projet: string
  titreProjet: string
  pole: string
}

export interface ProjetResume {
  slug: string
  titre: string
  pole: string
  type?: TypeProjet | string
  // Caméra choisie dans le Recorder (formes : contenu/styles/formes-camera.json), reprise au montage.
  camera?: { forme: string; contour: string; position: string; fondVert?: boolean }
  // Remake : la vidéo d'origine, et sa grammaire de montage relevée dans reference.md.
  remake?: { url?: string; reseau?: string; compte?: string; vues?: number | null; ratio?: number | null; style?: string } | null
  // Le style que suit /montage : celui de la vidéo d'origine (reference.md) ou ton style par défaut (contenu/styles/<marque>/).
  styleMontage?: 'reference' | 'defaut'
  // carrousel : un post d'images (Instagram, TikTok), images dans publication/, sans vidéo ni montage.
  format: 'vertical' | 'long' | 'post' | 'carrousel'
  statut: Statut
  hook?: string
  creeLe?: string
  notes?: string
  dossier: string
  aScript: boolean
  nbLignes: number
  nbEtapes: number
  nbRushes: number
  versions: string[]
  commentairesOuverts: number
  publication: { total: number; publies: number }
  // Script rejeté depuis le Recorder (poubelle) : masqué des listes, réversible.
  rejete?: boolean
  rejeteLe?: string
}
export interface Projet extends ProjetResume {
  script: string | null
  lignes: string[] // section « ## Texte à dire » de script.md
  etapes: { titre: string; points: string[] }[] // section « ## Conducteur » (tournage écran + caméra)
  rushes: Fichier[]
  versionsDetail: Version[]
  revues: Record<string, Revue>
  plans3d: Fichier[]
  variantes: Fichier[] // montage/rendus/vN-sans-musique.mp4, vN-apercu-son-tendance.mp4… // plans Blender rendus par Claude pour ce projet (montage/blender/)
  publicationDetail: {
    plan: { entrees: EntreePublication[] }
    dossiers: { plateforme: string; fichiers: string[] }[]
    dossier: string
  }
}

export interface Rendu3d {
  nom: string
  fichier: string
  gabarit: string
  params: Record<string, unknown> | null
  planche: string | null
  taille?: number
  date?: string
}

export interface EntreeJournal {
  id: number
  quand: string
  type: string
  texte: string
  projet: string | null
}
export interface Etat {
  poles: Pole[]
  idees: Idee[]
  veille: { fichier: string; titre: string; date: string }[]
  projets: ProjetResume[]
  calendrier: EntreeCalendrier[]
  journal: EntreeJournal[]
  terminal: { actif: boolean; mode?: string }
  racine: string
}

async function appel<T>(methode: string, url: string, corps?: unknown): Promise<T> {
  const init: RequestInit = { method: methode, headers: {} }
  if (corps !== undefined) {
    init.headers = { 'content-type': 'application/json' }
    init.body = JSON.stringify(corps)
  }
  const r = await fetch(url, init)
  const donnees = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(donnees.erreur || `Erreur ${r.status}`)
  return donnees as T
}

// fetch ne dit pas où en est l'envoi d'un corps : XMLHttpRequest, si (upload.onprogress).
function envoyerAvecProgression<T>(url: string, corps: Blob, type: string, progression: (envoye: number, total: number) => void): Promise<T> {
  return new Promise<T>((resoudre, rejeter) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.setRequestHeader('content-type', type)
    xhr.upload.onprogress = (e) => progression(e.loaded, e.lengthComputable ? e.total : corps.size)
    xhr.onload = () => {
      let d: { erreur?: string } = {}
      try {
        d = JSON.parse(xhr.responseText || '{}')
      } catch {
        /* réponse illisible */
      }
      if (xhr.status >= 200 && xhr.status < 300) resoudre(d as T)
      else rejeter(new Error(d.erreur || `Erreur ${xhr.status}`))
    }
    xhr.onerror = () => rejeter(new Error('Serveur local injoignable'))
    xhr.onabort = () => rejeter(new Error('Envoi interrompu'))
    xhr.send(corps)
  })
}

export const media = (chemin: string) =>
  '/media/contenu/' + chemin.split('/').map(encodeURIComponent).join('/')

export const api = {
  etat: () => appel<Etat>('GET', '/api/etat'),
  rendus3d: () => appel<Rendu3d[]>('GET', '/api/rendus3d'),
  projet: (slug: string) => appel<Projet>('GET', `/api/projets/${slug}`),
  creerProjet: (p: { titre: string; pole: string; type?: TypeProjet; format?: string; hook?: string; idee?: string; script?: string }) =>
    appel<{ slug: string }>('POST', '/api/projets', p),
  majProjet: (slug: string, patch: Partial<ProjetResume>) => appel('PATCH', `/api/projets/${slug}`, patch),
  ecrireScript: (slug: string, texte: string) => appel('PUT', `/api/projets/${slug}/script`, { texte }),
  // Réécrit seulement la section « Texte à dire » ; `avant` = lignes affichées, refus (409) si le fichier a changé entre-temps.
  ecrireTexte: (slug: string, lignes: string[], avant: string[]) => appel<{ lignes: string[] }>('PUT', `/api/projets/${slug}/texte`, { lignes, avant }),
  // `piste` et `prise` servent au mode atelier : écran et caméra d'une même prise (prise = AAAAMMJJ-HHMMSS).
  // `progression` (facultatif) suit l'envoi octet par octet ; sans lui, rien ne change.
  async envoyerPrise(
    slug: string,
    video: Blob,
    ext: 'webm' | 'mp4',
    duree: number,
    options: { prise?: string; piste?: 'ecran' | 'camera'; progression?: (envoye: number, total: number) => void } = {},
  ) {
    const extra = (options.prise ? `&prise=${options.prise}` : '') + (options.piste ? `&piste=${options.piste}` : '')
    const url = `/api/projets/${slug}/rushes?ext=${ext}&duree=${Math.round(duree)}${extra}`
    const type = video.type || 'application/octet-stream'
    if (options.progression) return envoyerAvecProgression<{ nom: string; fichier: string }>(url, video, type, options.progression)
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': type },
      body: video,
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.erreur || `Erreur ${r.status}`)
    return d as { nom: string; fichier: string }
  },
  envoyerMarqueurs: (slug: string, prise: string, marqueurs: { t: number; etape: number; titre: string }[]) =>
    appel('POST', `/api/projets/${slug}/rushes/marqueurs?prise=${prise}`, { marqueurs }),
  supprimerPrise: (slug: string, nom: string) => appel('DELETE', `/api/projets/${slug}/rushes/${encodeURIComponent(nom)}`),
  ajouterCommentaire: (slug: string, version: string, c: { t: number; fin?: number; mots?: string; texte: string; dessin?: string; filtre?: string }) =>
    appel<Commentaire>('POST', `/api/projets/${slug}/revues/${version}/commentaires`, c),
  majCommentaire: (slug: string, version: string, id: string, patch: { statut?: 'ouvert' | 'resolu'; texte?: string }) =>
    appel<Commentaire>('PATCH', `/api/projets/${slug}/revues/${version}/commentaires/${id}`, patch),
  supprimerCommentaire: (slug: string, version: string, id: string) =>
    appel('DELETE', `/api/projets/${slug}/revues/${version}/commentaires/${id}`),
  majPublication: (slug: string, id: string, patch: Partial<EntreePublication>) =>
    appel('PATCH', `/api/projets/${slug}/publication/${id}`, patch),
  majIdee: (slug: string, patch: Partial<Idee>) => appel('PATCH', `/api/idees/${slug}`, patch),
  ouvrir: (chemin: string, selectionner = false) => appel('POST', '/api/ouvrir', { chemin, selectionner }),
  // Raccourci global Ctrl+Alt+M (Windows) pendant une prise d'atelier.
  raccourci: (actif: boolean) => appel<{ etat: string }>('POST', '/api/raccourci', { actif }),
  reglages: () => appel<Record<string, unknown>>('GET', '/api/reglages'),
  ecrireReglages: (patch: Record<string, unknown>) => appel('PUT', '/api/reglages', patch),
  // Tape un message dans le terminal Claude intégré, puis Entrée.
  envoyerAClaude: (texte: string, entree = true) => {
    window.dispatchEvent(new Event('hermes:ouvrir-chat'))
    return appel('POST', '/api/terminal/envoyer', { texte, entree })
  },
  // Message composé (images jointes + texte), envoyé à Claude Code puis Entrée.
  envoyerMessage: (images: string[], texte: string) => appel('POST', '/api/terminal/message', { images, texte }),
  statutClaude: () =>
    appel<{ modele: string | null; effort: string | null; cinqHeures: { used_percentage: number; resets_at: number } | null; septJours: { used_percentage: number; resets_at: number } | null; maj: string | null }>('GET', '/api/claude/statut'),
  relancerTerminal: (mode: 'claude' | 'reprendre' | 'shell') => appel('POST', '/api/terminal/relancer', { mode }),
  // Le serveur lit lui-même l'image du presse-papiers de Windows.
  capturePressePapiers: () => appel<{ chemin: string }>('POST', '/api/captures/presse-papiers'),
  historiquePressePapiers: () =>
    appel<{ etat: 'ok' | 'desactive' | 'erreur'; message?: string; images: { n: number; url: string }[] }>('GET', '/api/presse-papiers/historique'),
  collerDepuisHistorique: (n: number) => appel<{ chemin: string }>('POST', '/api/presse-papiers/coller', { n }),
  async envoyerCapture(image: Blob) {
    const r = await fetch('/api/captures', { method: 'POST', headers: { 'content-type': image.type }, body: image })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.erreur || `Erreur ${r.status}`)
    return d as { chemin: string }
  },
  texte: async (chemin: string) => {
    const r = await fetch(media(chemin))
    return r.ok ? r.text() : null
  },
  json: async <T,>(chemin: string): Promise<T | null> => {
    const r = await fetch(media(chemin))
    return r.ok ? ((await r.json()) as T) : null
  },
}

export const LIBELLES_STATUT: Record<Statut, string> = {
  idee: 'Idée',
  script: 'Script',
  tournage: 'Tournage',
  montage: 'Montage',
  revue: 'Revue',
  publication: 'Publication',
  publie: 'Publié',
}

export const LIBELLES_TYPE: Record<string, string> = {
  reseaux: 'Vidéo réseaux',
}

export const LIBELLES_PLATEFORME: Record<Plateforme, string> = {
  youtube: 'YouTube',
  'youtube-shorts': 'YouTube Shorts',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  x: 'X',
}

export function formatDuree(s: number) {
  if (!Number.isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const r = Math.floor(s % 60)
  return `${m}:${String(r).padStart(2, '0')}`
}
