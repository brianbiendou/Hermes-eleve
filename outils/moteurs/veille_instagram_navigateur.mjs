#!/usr/bin/env node
// Veille Instagram par le navigateur (Hermes), gratuite, sans clé : Chrome ouvre les pages comme tu le ferais, avec ta
// session, et lit les réponses JSON que le site charge lui-même (jamais le HTML affiché).
//   node outils/moteurs/veille_instagram_navigateur.mjs [--pole <marque>] [--compte <pseudo>] [--limit 24]
//        [--sans-fouille] [--sans-releve] [--recherches 3] [--max-pages 40] [--vues-min 50000] [--jours 365] [--visible] [--essai]
// En temps normal, c'est la tâche « veille » (outils/moteurs/veille.mjs, 8 h et 17 h) qui l'appelle, puis fait classer
// les nouvelles par Claude Opus, effort medium (classer_veille.mjs).
//
// 1. Relevé des comptes suivis (donnees/veille/instagram/comptes.json) : l'onglet Reels de chaque compte (vues, likes,
//    commentaires, miniature), complété par la grille du profil quand il manque la date ou la légende. Fusion sans perte
//    dans publications.json (même contrat que les autres relevés : veille_commun.mjs, ecrireReleve), miniatures dans
//    miniatures/<code>.jpg. L'id d'un reel est son code (celui de l'adresse instagram.com/reel/<code>/).
// 2. Fouille en français : quelques recherches par marque, en rotation d'un passage à l'autre. Elles viennent de
//    donnees/veille/instagram/recherches.json ({ "<marque>": ["…"] }) s'il existe, sinon de la niche de la marque
//    (contenu/poles.json : chaque sujet, ses mots-clés et son hashtag). Une marque sans sujet n'est pas fouillée. On ne
//    garde que les reels à légende française qui ont beaucoup de vues. Écrit, à part de publications.json :
//      fouille.json      { majLe, dernierePasse, rotation, regles, passe: { le, connexion, requetes, erreurs, nouvelles },
//                          videos: [{ id, url, compte, nom?, legende, vues, likes, commentaires, duree?, date, miniature,
//                                     profils: [..], requetes: [..], trouveLe, vuLe, nouveau? }] }
//      suggestions.json  { majLe, regle, comptes: [{ handle, nom?, profils, videos, requetes, vuesMax, vuesTotal, exemples, derniereFois }] }
//    Les comptes qui reviennent te sont proposés (bouton « Suivre » de la page), jamais ajoutés tout seuls à comptes.json.
//
// Lecture seule : aucun like, commentaire, abonnement ni message, aucun identifiant saisi. Le vrai Chrome, sans rien qui le
// déguise. Pauses de plusieurs secondes entre deux pages, plafond de pages par passage, arrêt net sur un captcha, une
// limite ou un mur de connexion. Sans session Instagram dans le profil donnees/navigateur/, rien n'est ouvert :
//   node outils/visuels/capture_web.mjs --connexion https://www.instagram.com   (une fois, puis tu fermes la fenêtre)
// HERMES_INSTAGRAM_ENREGISTRE=<dossier> remplace Chrome par des réponses enregistrées (tests) : session.json { connecte },
// pages.json { "<url>": { url?, texte?, corps: [réponse JSON ou texte], statuts?, deconnecte? } }, visites.log.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JOUR, PROFIL_CHROME, attendre, dossierDonnees, ecrireJSONSur, ecrireReleve, filtrerComptes, garderMiniature, lireJSON, lireMarques, nombre, options, ouvrirChrome, pause, recherchesDeNiche, sansAccents } from './veille_commun.mjs'

export const CONNEXION = 'node outils/visuels/capture_web.mjs --connexion https://www.instagram.com'
export const MESSAGE_CONNEXION = `pas de session ouverte dans le Chrome de Hermes. Connecte-toi une fois : ${CONNEXION}`
export const REGLES = { vuesMin: 50_000, jours: 365, recherches: 3, maxPages: 40, suggestionMin: 2, oubli: 180 }

const https = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null)
const CODE = /^[\w-]{5,40}$/
export const codeDe = (url) => String(url ?? '').match(/instagram\.com\/(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]+)/i)?.[1] ?? null

export function normaliserHandle(brut) {
  const h = String(brut ?? '')
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .toLowerCase()
  return /^[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/.test(h) && !h.includes('..') ? h : null
}

// ---------- Recherches ----------
// La liste d'une marque : celle de recherches.json, sinon celle de sa niche (veille_commun.mjs, recherchesDeNiche).
export function listeRecherches(marque, perso, niche = null) {
  if (Array.isArray(perso?.[marque])) return [...new Set(perso[marque].filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()))]
  return recherchesDeNiche(niche)
}

// n recherches à partir du curseur, en boucle ; rend aussi le curseur du passage suivant.
export function choisirRecherches(liste, curseur, n) {
  if (!liste.length || n <= 0) return { choisies: [], suivant: 0 }
  const debut = (Number(curseur) || 0) % liste.length
  const choisies = Array.from({ length: Math.min(n, liste.length) }, (_, i) => liste[(debut + i) % liste.length])
  return { choisies, suivant: (debut + choisies.length) % liste.length }
}

// Un hashtag ouvre sa page (Instagram la redirige vers sa recherche), des mots ouvrent la recherche par mots-clés.
export const urlRecherche = (q) => (q.startsWith('#')
  ? `https://www.instagram.com/explore/tags/${encodeURIComponent(q.slice(1).replace(/\s+/g, '').toLowerCase())}/`
  : `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(q)}`)

// ---------- Lecture des réponses du site ----------
// Une réponse : un objet JSON, parfois précédé de « for (;;); », parfois plusieurs objets ligne par ligne (@defer).
export function lireObjets(texte) {
  const t = String(texte ?? '').replace(/^\s*for\s*\(;;\);/, '').trim()
  if (!/^[[{]/.test(t)) return []
  try {
    return [JSON.parse(t)]
  } catch {
    const objets = []
    for (const ligne of t.split(/\r?\n/)) {
      const x = ligne.trim()
      if (!x.startsWith('{')) continue
      try {
        objets.push(JSON.parse(x))
      } catch {
        /* morceau tronqué */
      }
    }
    return objets
  }
}

// Un média d'Instagram, quel que soit l'emballage : API v1 (pk, code, taken_at, play_count, caption.text…), GraphQL du
// site (XIGPolarisVideoMedia, xdt_api__v1__…) ou ancien GraphQL (shortcode, taken_at_timestamp, edge_…).
const CLES_MEDIA = ['taken_at', 'taken_at_timestamp', 'play_count', 'ig_play_count', 'view_count', 'video_view_count', 'like_count', 'comment_count', 'media_type', 'product_type', 'edge_liked_by', 'edge_media_preview_like', 'caption', 'display_uri', 'display_url', 'image_versions2', 'accessibility_caption']
function estMedia(o) {
  const code = o.code ?? o.shortcode
  if (typeof code !== 'string' || !CODE.test(code)) return false
  return CLES_MEDIA.some((k) => k in o) || /Media$/.test(String(o.__typename ?? ''))
}

// Tous les médias d'une réponse, à n'importe quelle profondeur (on ne descend pas dans un média : ses enfants de
// carrousel ou ses coauteurs ne sont pas des reels à part).
export function extraireMedias(racine) {
  const trouves = []
  const pile = [[racine, 0]]
  while (pile.length) {
    const [x, profondeur] = pile.pop()
    if (!x || typeof x !== 'object' || profondeur > 80) continue
    if (Array.isArray(x)) {
      for (let i = x.length - 1; i >= 0; i--) pile.push([x[i], profondeur + 1])
      continue
    }
    if (estMedia(x)) {
      trouves.push(x)
      continue
    }
    const valeurs = Object.values(x)
    for (let i = valeurs.length - 1; i >= 0; i--) if (valeurs[i] && typeof valeurs[i] === 'object') pile.push([valeurs[i], profondeur + 1])
  }
  return trouves
}

const MOIS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12, janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 }
// La grille du profil ne donne parfois que « Video by X on November 03, 2026 » (ou « … le 3 novembre 2026 ») : le jour, à midi UTC.
export function dateAccessibilite(texte) {
  const t = sansAccents(texte)
  const en = t.match(/\bon ([A-Za-z]+) (\d{1,2}), (\d{4})\b/)
  const fr = t.match(/\b(\d{1,2})(?:er)? ([a-z]+) (\d{4})\b/i)
  const [annee, mois, jour] = en && MOIS[en[1].toLowerCase()] ? [en[3], MOIS[en[1].toLowerCase()], en[2]] : fr && MOIS[fr[2].toLowerCase()] ? [fr[3], MOIS[fr[2].toLowerCase()], fr[1]] : []
  if (!annee) return null
  const d = new Date(Date.UTC(Number(annee), mois - 1, Number(jour), 12))
  return Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(jour) ? null : d.toISOString()
}

// La plus petite miniature d'au moins 400 px de large (sinon la première) : de quoi remplir une carte.
function miniatureDe(m) {
  const candidats = (Array.isArray(m.image_versions2?.candidates) ? m.image_versions2.candidates : []).filter((c) => https(c?.url))
  const assez = candidats.filter((c) => Number(c.width) >= 400).sort((a, b) => Number(a.width) - Number(b.width))
  return https(assez[0]?.url) ?? https(candidats[0]?.url) ?? https(m.display_uri) ?? https(m.thumbnail_src) ?? https(m.display_url) ?? https(m.thumbnail_url) ?? null
}

// Un média du site → une publication de la veille. Un compteur que le site cache vaut undefined, jamais 0.
export function depuisMedia(m) {
  const code = String(m.code ?? m.shortcode)
  const proprio = m.user ?? m.owner ?? null
  const type = String(m.__typename ?? '')
  const video = m.media_type === 2 || ['clips', 'igtv'].includes(m.product_type) || m.is_video === true || /Video/.test(type) || (Array.isArray(m.video_versions) && m.video_versions.length > 0)
    ? true
    : m.media_type === 1 || m.media_type === 8 || /Image|Sidecar|Carousel/.test(type) ? false : null
  const t = nombre(m.taken_at ?? m.taken_at_timestamp)
  const legende = typeof m.caption === 'string' ? m.caption : typeof m.caption?.text === 'string' ? m.caption.text : m.edge_media_to_caption?.edges?.[0]?.node?.text
  const positif = (v) => (Number.isFinite(v) && v >= 0 ? v : undefined)
  return {
    id: code,
    compte: typeof proprio?.username === 'string' ? proprio.username.toLowerCase() : null,
    nom: typeof proprio?.full_name === 'string' && proprio.full_name.trim() ? proprio.full_name.trim() : undefined,
    coauteurs: (Array.isArray(m.coauthor_producers) ? m.coauthor_producers : []).map((u) => String(u?.username ?? '').toLowerCase()).filter(Boolean),
    video,
    url: `https://www.instagram.com/${video === false ? 'p' : 'reel'}/${code}/`,
    legende: typeof legende === 'string' ? legende.slice(0, 600) : undefined,
    vues: positif(nombre(m.play_count ?? m.ig_play_count ?? m.view_count ?? m.video_play_count ?? m.video_view_count)),
    likes: positif(nombre(m.like_count ?? m.edge_liked_by?.count ?? m.edge_media_preview_like?.count)),
    commentaires: positif(nombre(m.comment_count ?? m.edge_media_to_comment?.count ?? m.edge_media_preview_comment?.count)),
    partages: positif(nombre(m.share_count ?? m.reshare_count)),
    duree: positif(nombre(m.video_duration)),
    date: t && t > 1e9 ? new Date(t * 1000).toISOString() : dateAccessibilite(m.accessibility_caption),
    miniatureDistante: miniatureDe(m),
  }
}

// Le même reel vu dans plusieurs réponses : les champs connus se complètent, le dernier connu l'emporte.
export function fusionnerMedias(liste) {
  const parCode = new Map()
  for (const m of liste) {
    const ancien = parCode.get(m.id)
    if (!ancien) {
      parCode.set(m.id, { ...m })
      continue
    }
    for (const [k, v] of Object.entries(m)) {
      if (v === undefined || v === null || (Array.isArray(v) && !v.length)) continue
      ancien[k] = Array.isArray(v) && Array.isArray(ancien[k]) ? [...new Set([...ancien[k], ...v])] : v
    }
  }
  return [...parCode.values()]
}

export const mediasDe = (objets) => fusionnerMedias(objets.flatMap(extraireMedias).map(depuisMedia))

// Abonnés et nom d'un compte, dans n'importe quelle réponse qui décrit son profil.
export function lireProfil(objets, handle) {
  let abonnes
  let nom
  const pile = [...objets]
  while (pile.length) {
    const x = pile.pop()
    if (!x || typeof x !== 'object') continue
    if (Array.isArray(x)) {
      pile.push(...x)
      continue
    }
    if (typeof x.username === 'string' && x.username.toLowerCase() === handle) {
      abonnes ??= nombre(x.follower_count ?? x.edge_followed_by?.count)
      if (!nom && typeof x.full_name === 'string' && x.full_name.trim()) nom = x.full_name.trim()
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') pile.push(v)
  }
  return { abonnes, nom }
}

// ---------- Français ----------
const MOTS_FR = new Set('le la les des du une est et pour pas que qui dans sur avec tu ton ta tes je mon mes vous nous cette ces sont mais ou comme tout tous toute fait faire etre ca sans aussi tres quand comment pourquoi voici voila toi moi leur au aux il elle ils ne jamais rien chez entre apres avant encore deja peut veux vais va ici trop beaucoup'.split(' '))
const MOTS_EN = new Set('the and you your is are to of for with this that how what my it we they was can will just from have not do at get here use using make these those why when who which im dont its i'.split(' '))
const MOTS_AUTRES = new Set('el los las es para con por una pero muy del lo mi su nao uma com voce per che della sono der die und ist nicht ein'.split(' '))
// Une légende en français : au moins deux mots outils français, deux fois plus que d'anglais ou d'une autre langue.
// Les hashtags, les mentions et les liens ne comptent pas (une légende faite que de hashtags n'est pas jugée française).
export function estFrancais(texte) {
  const brut = String(texte ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/[#@][\p{L}\p{N}_.]+/gu, ' ')
  const elisions = (brut.match(/\b(?:c|j|l|d|n|qu|s|t|m)['’]\p{L}/giu) ?? []).length
  const mots = sansAccents(brut).toLowerCase().replace(/['’]/g, ' ').split(/[^a-z]+/).filter(Boolean)
  const fr = mots.filter((m) => MOTS_FR.has(m)).length + elisions
  const en = mots.filter((m) => MOTS_EN.has(m)).length
  const autres = mots.filter((m) => MOTS_AUTRES.has(m)).length
  return fr >= 2 && fr >= 2 * en && fr >= 2 * autres
}

// ---------- Murs ----------
const CAPTCHA = /captcha|confirme[rz]? que (tu es|vous [êe]tes) (une personne|humain)|confirm (that )?you'?re (a )?human|help us confirm (that )?it'?s you|aide[sz]?-nous [àa] confirmer|activit[ée] suspecte|suspicious activity/i
const LIMITE = /veuillez patienter quelques minutes|patiente quelques minutes|please wait a few minutes|r[ée]essayez plus tard|try again later|nous limitons la fr[ée]quence|we limit how often/i
const CONNEXION_TEXTE = /^\s*(se connecter\s+s[’']inscrire|log in\s+sign up)\b|connecte[sz]?-(toi|vous) pour (voir|continuer)|log in to (see|continue)|sign up to see|inscri(vez|s)-(vous|toi) pour voir/i
const INTROUVABLE = /cette page n[’']est pas disponible|sorry, this page isn[’']t available|ce profil n[’']est pas disponible|profile isn[’']t available/i

// Ce qui arrête une visite : connexion (pas de session ou session expirée), captcha, blocage (limite, compte suspendu),
// introuvable (le compte n'existe pas ou plus). Le texte d'un mur de connexion ne compte que si rien n'a été lu.
export function murInstagram({ url, texte, statuts = [], deconnecte = false }, { medias = 0 } = {}) {
  const u = String(url ?? '')
  if (/\/accounts\/(login|emailsignup|signup)/i.test(u)) return 'connexion'
  if (/\/(challenge|checkpoint)\//i.test(u)) return 'captcha'
  if (/\/accounts\/(suspended|disabled)/i.test(u) || statuts.includes(429)) return 'blocage'
  const t = String(texte ?? '')
  if (CAPTCHA.test(t)) return 'captcha'
  if (LIMITE.test(t)) return 'blocage'
  if (deconnecte) return 'connexion'
  if (!medias && CONNEXION_TEXTE.test(t)) return 'connexion'
  if (!medias && INTROUVABLE.test(t)) return 'introuvable'
  return null
}

const MESSAGES_MUR = {
  connexion: `Instagram : ${MESSAGE_CONNEXION}`,
  captcha: `Instagram demande une vérification (captcha) : navigateur arrêté pour ce passage. Ouvre Instagram une fois à la main pour la passer : ${CONNEXION}`,
  blocage: 'Instagram limite les visites pour l’instant : navigateur arrêté pour ce passage, il réessaiera au prochain.',
}

// ---------- Sources de pages : le vrai Chrome, ou des réponses enregistrées (tests) ----------
const REPONSE_SITE = /^https:\/\/(www\.)?instagram\.com\/(graphql\/query|api\/graphql|api\/v1\/)/

async function sourceChrome({ visible }) {
  const navigateur = await ouvrirChrome({ visible })
  return {
    // Ta session : le cookie sessionid d'instagram.com dans le profil (sa valeur n'est jamais lue ni écrite).
    async session() {
      const cookies = await navigateur.cookies()
      return cookies.some((c) => c.name === 'sessionid' && /(^|\.)instagram\.com$/.test(c.domain) && c.value && (!(c.expires > 0) || c.expires * 1000 > Date.now()))
    },
    async visiter(url, { defilements = 0 } = {}) {
      const page = await navigateur.newPage()
      const reponses = []
      const statuts = []
      let deconnecte = false
      page.on('response', (r) => {
        const u = r.url()
        if (/PolarisLoggedOut/.test(u)) deconnecte = true
        if (!REPONSE_SITE.test(u)) return
        statuts.push(r.status())
        reponses.push(r.text().catch(() => ''))
      })
      try {
        await page.setViewport({ width: 1280, height: 900 })
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
        // Le site charge ses données juste après la page : quelques secondes, comme quelqu'un qui la regarde.
        await pause(3500, 5500)
        for (let i = 0; i < defilements; i++) {
          const avant = reponses.length
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)).catch(() => {})
          await pause(1800, 3200)
          for (let t = 0; t < 16 && reponses.length <= avant; t++) await attendre(500)
          if (reponses.length <= avant) break
        }
        // Les premières données sont dans la page (scripts JSON du site) ; les suivantes arrivent par ses requêtes.
        const scripts = await page.evaluate(() => [...document.querySelectorAll('script[type="application/json"]')].map((s) => s.textContent ?? '')).catch(() => [])
        if (scripts.some((s) => s.includes('PolarisLoggedOut'))) deconnecte = true
        const texte = await page.evaluate(() => document.body?.innerText?.slice(0, 6000) ?? '').catch(() => '')
        const textes = await Promise.all(reponses)
        if (textes.some((t) => t.includes('Unauthorized logged out query'))) deconnecte = true
        const utiles = [...scripts.filter((s) => /"(code|shortcode)":"|follower_count|edge_followed_by/.test(s)), ...textes]
        return { url: page.url(), texte, objets: utiles.flatMap(lireObjets), statuts, deconnecte }
      } finally {
        await page.close().catch(() => {})
      }
    },
    fermer: () => navigateur.close().catch(() => {}),
  }
}

function sourceEnregistree(dossier) {
  const lire = (nom, defaut) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dossier, nom), 'utf8'))
    } catch {
      return defaut
    }
  }
  const pages = lire('pages.json', {})
  return {
    session: async () => lire('session.json', {})?.connecte === true,
    async visiter(url) {
      fs.appendFileSync(path.join(dossier, 'visites.log'), `${url}\n`)
      const p = pages[url] ?? {}
      const objets = (Array.isArray(p.corps) ? p.corps : []).flatMap((c) => (typeof c === 'string' ? lireObjets(c) : [c]))
      return { url: p.url ?? url, texte: p.texte ?? '', objets, statuts: p.statuts ?? [], deconnecte: p.deconnecte === true }
    },
    fermer: async () => {},
  }
}

export async function ouvrirSource({ visible = false } = {}) {
  const enregistre = process.env.HERMES_INSTAGRAM_ENREGISTRE
  return enregistre ? sourceEnregistree(enregistre) : sourceChrome({ visible })
}

// ---------- Relevé d'un compte ----------
// L'onglet Reels (les vues), puis la grille du profil si des reels n'ont pas encore de date ou de légende.
async function releverCompte(source, handle, { limite, connues, budget }) {
  const defilements = Math.min(4, Math.max(0, Math.ceil(limite / 12) - 1))
  const garde = (m) => !m.compte || m.compte === handle || m.coauteurs.includes(handle)
  budget.pages++
  const reels = await source.visiter(`https://www.instagram.com/${handle}/reels/`, { defilements })
  const deReels = mediasDe(reels.objets).filter((m) => garde(m) && m.video !== false)
  const mur = murInstagram(reels, { medias: deReels.length })
  let objets = reels.objets
  if (mur) return { etat: mur, videos: [], profil: lireProfil(objets, handle) }
  const parCode = new Map(deReels.map((m) => [m.id, m]))
  const connue = (m) => connues.get(m.id)
  const incomplets = () => [...parCode.values()].filter((m) => !(m.date ?? connue(m)?.date) || (m.legende === undefined && connue(m)?.legende === undefined))
  if ((!parCode.size || incomplets().length) && budget.pages < budget.releve) {
    await pause(2500, 4500)
    budget.pages++
    const grille = await source.visiter(`https://www.instagram.com/${handle}/`, { defilements })
    const deGrille = mediasDe(grille.objets).filter(garde)
    const murGrille = murInstagram(grille, { medias: deGrille.length + parCode.size })
    if (murGrille && murGrille !== 'introuvable') return { etat: murGrille, videos: [], profil: lireProfil([...objets, ...grille.objets], handle) }
    objets = [...objets, ...grille.objets]
    for (const m of deGrille) {
      const deja = parCode.get(m.id)
      if (deja) parCode.set(m.id, fusionnerMedias([m, deja])[0])
      else if (m.video === true) parCode.set(m.id, m)
    }
  }
  const profil = lireProfil(objets, handle)
  let sansDate = 0
  const videos = []
  for (const m of parCode.values()) {
    const avant = connue(m)
    const date = m.date ?? avant?.date
    if (!date) {
      sansDate++
      continue
    }
    videos.push(Object.fromEntries(Object.entries({
      id: avant?.id ?? m.id, compte: handle, url: m.url, legende: m.legende, vues: m.vues, likes: m.likes, commentaires: m.commentaires,
      partages: m.partages, duree: m.duree, date, miniatureDistante: m.miniatureDistante, source: 'navigateur',
    }).filter(([, v]) => v !== undefined && v !== null)))
  }
  videos.sort((a, b) => String(b.date).localeCompare(String(a.date)))
  if (!videos.length) return { etat: parCode.size ? 'sans-date' : 'sans-reponse', videos: [], profil, sansDate }
  return { etat: 'ok', videos: videos.slice(0, Math.max(1, limite)), profil, sansDate }
}

// ---------- Fouille ----------
// Une recherche : les reels en français, avec leurs vues, au-dessus du seuil et pas trop vieux.
export function trierFouille(medias, { vuesMin = REGLES.vuesMin, jours = REGLES.jours, maintenant = Date.now() } = {}) {
  const reels = medias.filter((m) => m.video === true && m.compte)
  const avecVues = reels.filter((m) => Number.isFinite(m.vues))
  const francais = avecVues.filter((m) => estFrancais(m.legende))
  const gardes = francais.filter((m) => m.vues >= vuesMin && m.date && maintenant - Date.parse(m.date) <= jours * JOUR)
  return { reels: reels.length, avecVues: avecVues.length, francais: francais.length, gardes }
}

// ---------- Le passage complet : relevé puis fouille, dans un seul Chrome ----------
// Rend { releves, listes, abonnes, noms, erreurs, connexion: ok|requise|captcha|blocage|indisponible, pages,
//        fouille: { trouvees, requetes, rotation, erreurs } }.
export async function veilleInstagramNavigateur({
  comptes = [], profils = [], limit, recherches = REGLES.recherches, maxPages = REGLES.maxPages, vuesMin = REGLES.vuesMin, jours = REGLES.jours,
  connues = [], rotation = {}, perso = null, niches = {}, maintenant = Date.now(), visible = false, journal = console.log,
} = {}) {
  const r = { releves: [], listes: new Set(), abonnes: new Map(), noms: new Map(), erreurs: [], connexion: 'ok', pages: 0, fouille: { trouvees: [], requetes: [], rotation: {}, erreurs: [] } }
  const parCode = new Map()
  for (const p of connues) {
    const code = codeDe(p.url) ?? (CODE.test(String(p.id)) ? p.id : null)
    if (code) parCode.set(code, p)
  }
  let source
  try {
    source = await ouvrirSource({ visible })
  } catch (e) {
    r.connexion = 'indisponible'
    r.erreurs.push(`Chrome : ${e.message}`)
    return r
  }
  // Le plafond de pages du passage, dont une part gardée pour la fouille (au plus la moitié) : le relevé ne la mange pas.
  const max = Math.max(1, Number(maxPages) || REGLES.maxPages)
  const reserve = profils.length ? Math.min(profils.length * Math.max(0, Number(recherches) || 0), Math.floor(max / 2)) : 0
  const budget = { pages: 0, max, releve: max - reserve }
  // Les comptes relevés il y a le plus longtemps (ou jamais) d'abord : ceux qu'un plafond a laissés passent au suivant.
  const ordre = [...comptes].sort((a, b) => String(a.releveLe ?? '').localeCompare(String(b.releveLe ?? '')))
  const arreter = (etat) => {
    r.connexion = etat === 'connexion' ? 'requise' : etat
    r.erreurs.unshift(MESSAGES_MUR[etat])
  }
  try {
    if (!(await source.session())) {
      arreter('connexion')
      journal(`  instagram : ${MESSAGE_CONNEXION}`)
      return r
    }
    for (const [i, c] of ordre.entries()) {
      if (budget.pages >= budget.releve) {
        r.erreurs.push(`Plafond de ${budget.max} pages par passage atteint : ${ordre.length - i} compte(s) remis au prochain passage, ils passeront en premier`)
        break
      }
      const dejaVu = connues.some((p) => p.compte === c.handle)
      const limite = Math.max(1, Number(limit) || (dejaVu ? 24 : 36))
      let lu
      try {
        lu = await releverCompte(source, c.handle, { limite, connues: parCode, budget })
      } catch (e) {
        lu = { etat: 'erreur', videos: [], message: e.message }
      }
      if (lu.profil?.abonnes !== undefined) r.abonnes.set(c.handle, lu.profil.abonnes)
      if (lu.profil?.nom) r.noms.set(c.handle, lu.profil.nom)
      if (['connexion', 'captcha', 'blocage'].includes(lu.etat)) {
        arreter(lu.etat)
        journal(`  instagram @${c.handle} : ${lu.etat}, arrêt du navigateur`)
        break
      }
      if (lu.etat === 'ok') {
        r.listes.add(c.handle)
        r.releves.push(...lu.videos)
      } else {
        r.erreurs.push(`@${c.handle} : ${lu.etat === 'introuvable' ? 'page introuvable (pseudo à vérifier)' : lu.etat === 'sans-date' ? 'reels lus mais sans date, rien de gardé' : lu.etat === 'sans-reponse' ? 'aucun reel lu (compte privé, vide ou page changée)' : lu.message}`)
      }
      journal(`  instagram @${c.handle} : ${lu.etat === 'ok' ? `${lu.videos.length} reel(s)` : lu.etat}${lu.sansDate ? `, ${lu.sansDate} sans date ignoré(s)` : ''}`)
      if (i < ordre.length - 1) await pause(5000, 9000)
    }

    if (r.connexion === 'ok' && profils.length) {
      if (comptes.length) await pause(5000, 9000)
      fouille: for (const profil of profils) {
        const liste = listeRecherches(profil, perso, niches[profil])
        const { choisies, suivant } = choisirRecherches(liste, rotation[profil], Number(recherches) || 0)
        let faites = 0
        for (const q of choisies) {
          if (budget.pages >= budget.max) {
            r.fouille.erreurs.push(`Plafond de ${budget.max} pages atteint : recherches remises au prochain passage`)
            break fouille
          }
          if (r.fouille.requetes.length) await pause(6000, 12000)
          budget.pages++
          const url = urlRecherche(q)
          let visite
          try {
            visite = await source.visiter(url, { defilements: 2 })
          } catch (e) {
            r.fouille.requetes.push({ profil, requete: q, erreur: e.message.slice(0, 200) })
            continue
          }
          const medias = mediasDe(visite.objets)
          const mur = murInstagram(visite, { medias: medias.length })
          if (mur && mur !== 'introuvable') {
            arreter(mur)
            r.fouille.requetes.push({ profil, requete: q, erreur: mur })
            journal(`  instagram fouille « ${q} » : ${mur}, arrêt du navigateur`)
            break fouille
          }
          faites++
          const t = trierFouille(medias, { vuesMin, jours, maintenant })
          r.fouille.requetes.push({ profil, requete: q, reels: t.reels, avecVues: t.avecVues, francais: t.francais, gardees: t.gardes.length })
          if (t.reels && !t.avecVues) r.fouille.erreurs.push(`« ${q} » : ${t.reels} reels lus, Instagram n’y donne pas les vues`)
          for (const m of t.gardes) {
            const { coauteurs, video, ...v } = m
            r.fouille.trouvees.push({ ...v, profil, requete: q, source: 'fouille' })
          }
          journal(`  instagram fouille ${profil} « ${q} » : ${t.reels} reels vus, ${t.avecVues} avec les vues, ${t.francais} en français, ${t.gardes.length} gardé(s)`)
        }
        // La rotation n'avance que si les recherches ont vraiment tourné.
        if (faites) r.fouille.rotation[profil] = faites === choisies.length ? suivant : ((Number(rotation[profil]) || 0) + faites) % liste.length
      }
    }
  } finally {
    r.pages = budget.pages
    await source.fermer()
  }
  return r
}

// ---------- Écriture de la fouille ----------
// Fusion sans doublon : un reel retrouvé garde sa première découverte et cumule profils et recherches. Un reel qu'aucune
// recherche n'a revu depuis 180 jours s'en va, sauf s'il a été refait (scriptes.json) ou envoyé à la main (inspirations.json).
export function fusionnerFouille({ precedent, trouvees, maintenant = Date.now(), garder = new Set(), oubli = REGLES.oubli }) {
  const iso = new Date(maintenant).toISOString()
  const parId = new Map((Array.isArray(precedent?.videos) ? precedent.videos : []).filter((v) => typeof v?.id === 'string').map((v) => [v.id, { ...v }]))
  const nouvelles = new Set()
  const union = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...b])]
  for (const t of trouvees) {
    const { profil, requete, ...v } = t
    const ancien = parId.get(v.id)
    if (!ancien) nouvelles.add(v.id)
    const frais = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null))
    parId.set(v.id, { ...ancien, ...frais, profils: union(ancien?.profils, [profil]), requetes: union(ancien?.requetes, [requete]), trouveLe: ancien?.trouveLe ?? iso, vuLe: iso })
  }
  const limite = maintenant - oubli * JOUR
  const videos = [...parId.values()].filter((v) => garder.has(v.id) || !(Date.parse(v.vuLe) < limite))
  // « nouveau » : apparue à ce passage, s'il y en a eu un avant (le premier passage n'a rien de nouveau).
  for (const v of videos) {
    if (nouvelles.has(v.id) && precedent?.dernierePasse) v.nouveau = true
    else if (trouvees.length) delete v.nouveau
  }
  videos.sort((a, b) => (b.vues ?? 0) - (a.vues ?? 0))
  return { videos, nouvelles: precedent?.dernierePasse ? nouvelles.size : 0 }
}

// Les comptes qui reviennent (au moins `min` reels trouvés) ou qui ont percé (une vidéo trouvée à au moins RATIO_PERCEE fois
// la médiane de son compte, quand la médiane est connue), pas encore suivis : des suggestions, jamais ajoutées toutes seules.
export const RATIO_PERCEE = 3
export function suggererComptes({ videos, suivis = new Set(), min = REGLES.suggestionMin }) {
  const parCompte = new Map()
  for (const v of videos) {
    if (!v.compte || suivis.has(v.compte)) continue
    const s = parCompte.get(v.compte) ?? { handle: v.compte, profils: new Set(), requetes: new Set(), videos: [], derniereFois: v.vuLe }
    if (v.nom && !s.nom) s.nom = v.nom
    for (const p of v.profils ?? []) s.profils.add(p)
    for (const q of v.requetes ?? []) s.requetes.add(q)
    s.videos.push(v)
    if (String(v.vuLe) > String(s.derniereFois)) s.derniereFois = v.vuLe
    parCompte.set(v.compte, s)
  }
  const fini = (x) => (Number.isFinite(x) ? x : null)
  return [...parCompte.values()]
    .map((s) => {
      const vues = s.videos.map((v) => v.vues ?? 0).sort((a, b) => b - a)
      const ratios = s.videos.map((v) => fini(v.ratio)).filter((x) => x !== null)
      const mediane = s.videos.map((v) => fini(v.mediane)).find((x) => x !== null) ?? null
      const abonnes = s.videos.map((v) => fini(v.abonnes)).find((x) => x !== null) ?? null
      return {
        handle: s.handle, ...(s.nom ? { nom: s.nom } : {}), profils: [...s.profils], videos: s.videos.length, requetes: [...s.requetes],
        vuesMax: vues[0], vuesTotal: vues.reduce((a, b) => a + b, 0), exemples: [...s.videos].sort((a, b) => (b.vues ?? 0) - (a.vues ?? 0)).slice(0, 3).map((v) => v.id), derniereFois: s.derniereFois,
        ...(mediane !== null ? { mediane } : {}), ...(abonnes !== null ? { abonnes } : {}), ...(ratios.length ? { ratioMax: Math.round(Math.max(...ratios) * 10) / 10 } : {}),
      }
    })
    .filter((s) => s.videos >= min || (s.ratioMax ?? 0) >= RATIO_PERCEE)
    .sort((a, b) => (b.ratioMax ?? 0) - (a.ratioMax ?? 0) || b.videos - a.videos || b.vuesMax - a.vuesMax)
    .slice(0, 50)
}

export async function ecrireFouille({ cible = path.join(dossierDonnees(), 'veille', 'instagram'), fouille, connexion, regles, maintenant = Date.now() }) {
  const fichier = path.join(cible, 'fouille.json')
  const precedent = await lireJSON(fichier, null)
  const [scriptes, inspirations] = await Promise.all([lireJSON(path.join(cible, 'scriptes.json'), { ids: {} }), lireJSON(path.join(cible, 'inspirations.json'), { videos: [] })])
  const garder = new Set([...Object.keys(scriptes?.ids ?? {}), ...(Array.isArray(inspirations?.videos) ? inspirations.videos.map((v) => v?.id) : [])])
  const { videos, nouvelles } = fusionnerFouille({ precedent, trouvees: fouille.trouvees, maintenant, garder })
  const dossierMini = path.join(cible, 'miniatures')
  for (const v of videos) {
    if (v.miniatureDistante) v.miniature = await garderMiniature(v, dossierMini)
    delete v.miniatureDistante
  }
  const iso = new Date(maintenant).toISOString()
  const reussies = fouille.requetes.filter((q) => !q.erreur).length
  await ecrireJSONSur(fichier, {
    majLe: iso,
    dernierePasse: reussies ? iso : (precedent?.dernierePasse ?? null),
    rotation: { ...(precedent?.rotation ?? {}), ...fouille.rotation },
    regles,
    passe: { le: iso, connexion, requetes: fouille.requetes, erreurs: fouille.erreurs.slice(0, 30), nouvelles },
    videos,
  })
  const comptes = await lireJSON(path.join(cible, 'comptes.json'), { comptes: [] })
  const suivis = new Set((comptes?.comptes ?? []).map((c) => c?.handle).filter(Boolean))
  const suggestions = suggererComptes({ videos, suivis, min: regles?.suggestionMin ?? REGLES.suggestionMin })
  await ecrireJSONSur(path.join(cible, 'suggestions.json'), {
    majLe: iso,
    regle: `Comptes trouvés au moins ${regles?.suggestionMin ?? REGLES.suggestionMin} fois en fouillant, ou dont une vidéo trouvée fait au moins ${RATIO_PERCEE} fois la médiane du compte, pas encore suivis. Jamais ajoutés tout seuls : tu choisis « Suivre ».`,
    comptes: suggestions,
  })
  return { total: videos.length, nouvelles, suggestions: suggestions.length }
}

// ---------- Programme ----------
export async function comptesInstagram(o = {}) {
  const liste = (await lireJSON(path.join(dossierDonnees(), 'veille', 'instagram', 'comptes.json'), { comptes: [] }))?.comptes ?? []
  return filtrerComptes(liste, o, await lireMarques(), normaliserHandle)
}

// Les marques à fouiller : celle demandée (--pole), sinon toutes ; aucune pour une passe ciblée sur un compte ou avec
// --sans-fouille. Seulement celles qui ont des recherches (recherches.json ou les sujets de leur niche) ; `sansRecherche`
// donne le nom des autres, pour dire quoi remplir.
export async function fouillePrevue(o = {}) {
  const prevue = { profils: [], niches: {}, perso: null, sansRecherche: [] }
  if (o['sans-fouille'] || o.compte) return prevue
  const marques = (await lireMarques()).filter((m) => !o.pole || m.id === o.pole)
  prevue.perso = await lireJSON(path.join(dossierDonnees(), 'veille', 'instagram', 'recherches.json'), null).catch(() => null)
  for (const m of marques) {
    prevue.niches[m.id] = m.niche
    if (listeRecherches(m.id, prevue.perso, m.niche).length) prevue.profils.push(m.id)
    else prevue.sansRecherche.push(m.nom)
  }
  return prevue
}
export const MESSAGE_SANS_NICHE = 'pas de fouille : ta niche n’a pas encore de sujets (page Réglages, ou /niche), ni de donnees/veille/instagram/recherches.json'

export function reglesDe(o = {}) {
  return {
    vuesMin: Number(o['vues-min']) || REGLES.vuesMin,
    jours: Number(o.jours) || REGLES.jours,
    recherches: o.recherches !== undefined && o.recherches !== true && Number.isFinite(Number(o.recherches)) ? Number(o.recherches) : REGLES.recherches,
    maxPages: Number(o['max-pages']) || REGLES.maxPages,
    suggestionMin: REGLES.suggestionMin,
    langue: 'fr',
  }
}

// Relevé (comptes donnés) puis fouille (marques données, avec leur niche), et écriture de publications.json,
// fouille.json, suggestions.json.
export async function passeInstagram({ comptes, profils, niches = {}, o = {}, maintenant = Date.now(), journal = console.log }) {
  const cible = path.join(dossierDonnees(), 'veille', 'instagram')
  const precedent = await lireJSON(path.join(cible, 'publications.json'), null)
  const fouillePrecedente = await lireJSON(path.join(cible, 'fouille.json'), null)
  const perso = await lireJSON(path.join(cible, 'recherches.json'), null)
  const regles = reglesDe(o)
  const r = await veilleInstagramNavigateur({
    comptes, profils, limit: o.limit, recherches: regles.recherches, maxPages: regles.maxPages, vuesMin: regles.vuesMin, jours: regles.jours,
    connues: precedent?.publications ?? precedent?.reels ?? [], rotation: fouillePrecedente?.rotation ?? {}, perso, niches, maintenant, visible: Boolean(o.visible), journal,
  })
  const releve = r.listes.size
    ? await ecrireReleve({ reseau: 'instagram', cible, releves: r.releves, listes: r.listes, abonnes: r.abonnes, noms: r.noms, erreurs: r.erreurs, source: 'navigateur', comptes: comptes.length, maintenant })
    : null
  const fouille = profils.length ? await ecrireFouille({ cible, fouille: r.fouille, connexion: r.connexion, regles, maintenant }) : null
  return { ...r, releve, ecrite: fouille }
}

async function principal() {
  const o = options(process.argv.slice(2))
  const comptes = o['sans-releve'] ? [] : await comptesInstagram(o)
  const { profils, niches, perso, sansRecherche } = await fouillePrevue(o)
  if (sansRecherche.length) console.log(`  ${sansRecherche.join(', ')} : ${MESSAGE_SANS_NICHE}`)
  if (!comptes.length && !profils.length) return console.log('Rien à faire : aucun compte à relever (donnees/veille/instagram/comptes.json) et pas de fouille.')
  if (o.essai) {
    for (const c of comptes) console.log(`  @${c.handle} : https://www.instagram.com/${c.handle}/reels/`)
    const rotation = (await lireJSON(path.join(dossierDonnees(), 'veille', 'instagram', 'fouille.json'), null))?.rotation ?? {}
    const regles = reglesDe(o)
    for (const p of profils) console.log(`  fouille ${p} : ${choisirRecherches(listeRecherches(p, perso, niches[p]), rotation[p], regles.recherches).choisies.map((q) => `« ${q} »`).join(', ')}`)
    return console.log(`Essai : ${comptes.length} compte(s), ${profils.length} marque(s) à fouiller, Chrome sur ${PROFIL_CHROME}, rien n'est ouvert ni écrit.`)
  }
  const r = await passeInstagram({ comptes, profils, niches, o })
  const gardees = new Set(r.fouille.trouvees.map((v) => v.id)).size
  console.log(`Terminé : ${r.listes.size}/${comptes.length} comptes relevés${r.releve ? `, ${r.releve.nouveaux} nouveaux reels, ${r.releve.total} suivis` : ''} ; fouille : ${r.fouille.requetes.length} recherche(s), ${gardees} reel(s) gardé(s)${r.ecrite ? `, ${r.ecrite.nouvelles} nouveau(x), ${r.ecrite.suggestions} compte(s) suggéré(s)` : ''} ; ${r.pages} page(s) ouverte(s) (connexion : ${r.connexion}).`)
  const erreurs = [...r.erreurs, ...r.fouille.erreurs]
  if (erreurs.length) console.log(`${erreurs.length} message(s) :\n  ${erreurs.slice(0, 10).join('\n  ')}`)
  // Code 3 : session absente, captcha ou blocage (comme capture_web.mjs) ; 1 : rien n'a pu être lu.
  if (r.connexion !== 'ok') process.exitCode = 3
  else if (!r.listes.size && !r.fouille.requetes.some((q) => !q.erreur)) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((e) => {
    console.error(`[veille-instagram-navigateur] ${e.message}`)
    process.exitCode = 1
  })
}
