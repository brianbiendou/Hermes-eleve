#!/usr/bin/env node
// Veille YouTube (Hermes), gratuite : les derniers Shorts et vidéos des chaînes d'inspiration, par yt-dlp.
//   node outils/moteurs/veille_youtube.mjs [--pole <marque>] [--compte <chaine>] [--limit 15] [--essai]
// En temps normal, c'est la tâche « veille » (outils/moteurs/veille.mjs) qui l'appelle, puis fait classer les nouvelles.
//
// Pour chaque chaîne de donnees/veille/youtube/comptes.json (handle = le @ de la chaîne, ou son id UC…) :
//  1. liste rapide des onglets /shorts et /videos (yt-dlp --flat-playlist) : id, vues, durée, miniature, abonnés ;
//  2. détail (yt-dlp -O) des vidéos nouvelles et de celles de moins de 21 jours : date, titre d'origine, likes,
//     commentaires (la liste rapide donne des titres traduits par YouTube et pas de date).
// Les vidéos plus anciennes déjà connues ne gardent que leurs vues à jour. Partages : YouTube ne les donne pas.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JOUR, dossierDonnees, ecrireReleve, erreurYtDlp, filtrerComptes, lignesJSON, lireJSON, lireMarques, nombre, options, pause, ytDlp } from './veille_commun.mjs'

const CHAMPS = '%(.{id,title,timestamp,release_timestamp,upload_date,duration,view_count,like_count,comment_count,thumbnail,live_status,availability,channel,channel_follower_count})j'
const DETAIL_JOURS = 21
const DETAIL_MAX = 30

export function normaliserChaine(brut) {
  const h = String(brut ?? '').trim().replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0]
  return /^[\w.-]{1,100}$/.test(h) ? h : null
}

// Un id de chaîne (UC + 22 caractères) ou un @handle.
export function urlChaine(handle) {
  const h = normaliserChaine(handle)
  if (!h) return null
  return /^UC[\w-]{22}$/.test(h) ? `https://www.youtube.com/channel/${h}` : `https://www.youtube.com/@${h}`
}

const plusGrande = (vignettes, cle) => [...(Array.isArray(vignettes) ? vignettes : [])].filter((v) => typeof v?.url === 'string' && /^https:\/\//.test(v.url)).sort((a, b) => (b[cle] ?? 0) - (a[cle] ?? 0))[0]?.url ?? null

// Réponse de « yt-dlp --flat-playlist -J <chaîne>/shorts|videos ».
export function depuisListe(corps, onglet) {
  const format = onglet === 'shorts' ? 'short' : 'long'
  const entrees = (Array.isArray(corps?.entries) ? corps.entries : [])
    .filter((e) => e && typeof e.id === 'string' && /^[\w-]{6,20}$/.test(e.id) && !['is_upcoming', 'is_live'].includes(e.live_status))
    .map((e) => ({
      id: e.id,
      format,
      vues: nombre(e.view_count),
      duree: nombre(e.duration),
      url: format === 'short' ? `https://www.youtube.com/shorts/${e.id}` : `https://www.youtube.com/watch?v=${e.id}`,
      // Shorts : la vignette 9:16 (la plus haute) ; vidéos : la 16:9 la plus large.
      miniatureDistante: plusGrande(e.thumbnails, format === 'short' ? 'height' : 'width'),
    }))
  return { entrees, abonnes: nombre(corps?.channel_follower_count), nom: typeof corps?.channel === 'string' ? corps.channel : null }
}

function dateDe(d) {
  const t = nombre(d.timestamp) ?? nombre(d.release_timestamp)
  if (t) return new Date(t * 1000).toISOString()
  const m = String(d.upload_date ?? '').match(/^(\d{4})(\d{2})(\d{2})$/)
  return m ? `${m[1]}-${m[2]}-${m[3]}T12:00:00.000Z` : null
}

// Une ligne de « yt-dlp -O "%(.{…})j" » sur une vidéo, complétée par ce que la liste savait (format, vignette 9:16).
export function depuisDetail(d, handle, entree) {
  if (!d || typeof d.id !== 'string' || ['is_upcoming', 'is_live'].includes(d.live_status) || /subscriber_only|premium_only|needs_auth/.test(d.availability ?? '')) return null
  const date = dateDe(d)
  if (!date) return null
  return {
    id: d.id,
    compte: handle,
    format: entree?.format ?? 'long',
    url: entree?.url ?? `https://www.youtube.com/watch?v=${d.id}`,
    legende: String(d.title ?? '').slice(0, 600),
    vues: nombre(d.view_count) ?? entree?.vues,
    likes: nombre(d.like_count),
    commentaires: nombre(d.comment_count),
    duree: nombre(d.duration) ?? entree?.duree,
    date,
    miniatureDistante: entree?.miniatureDistante ?? (typeof d.thumbnail === 'string' && /^https:\/\//.test(d.thumbnail) ? d.thumbnail : null),
  }
}

// Une chaîne : liste rapide des deux onglets, puis détail des vidéos qui en ont besoin.
export async function releverChaine(compte, { limit, connus = new Map(), maintenant = Date.now() } = {}) {
  const base = urlChaine(compte.handle)
  if (!base) return { videos: [], erreurs: [`@${compte.handle} : nom de chaîne invalide`], liste: false }
  const lim = Math.max(1, Number(limit) || (connus.size ? 15 : 40))
  const erreurs = []
  const entrees = []
  let abonnes
  let nom = null
  let ongletsLus = 0
  for (const onglet of ['shorts', 'videos']) {
    const r = await ytDlp(['--flat-playlist', '-J', '--playlist-end', String(lim), `${base}/${onglet}`], { timeout: 120000 })
    if (r.code !== 0) {
      // Une chaîne sans Shorts (ou sans vidéos longues) n'a pas l'onglet : ce n'est pas une erreur.
      if (/does not have an? \w+ tab|this channel does not have/i.test(r.stderr)) ongletsLus++
      else erreurs.push(`@${compte.handle} (${onglet}) : ${erreurYtDlp(r)}`)
      continue
    }
    let corps
    try {
      corps = JSON.parse(r.stdout)
    } catch {
      erreurs.push(`@${compte.handle} (${onglet}) : réponse illisible`)
      continue
    }
    ongletsLus++
    const lu = depuisListe(corps, onglet)
    entrees.push(...lu.entrees.filter((e) => !entrees.some((x) => x.id === e.id)))
    abonnes ??= lu.abonnes
    nom ??= lu.nom
    await pause(600, 1400)
  }
  if (!ongletsLus) return { videos: [], erreurs, liste: false }

  // Détail : les nouvelles, celles sans date, et les récentes dont les compteurs bougent encore.
  const aDetailler = entrees.filter((e) => {
    const c = connus.get(e.id)
    return !c || !c.date || maintenant - Date.parse(c.date) < DETAIL_JOURS * JOUR
  }).slice(0, DETAIL_MAX)
  const details = new Map()
  if (aDetailler.length) {
    const r = await ytDlp(['--skip-download', '--ignore-errors', '--sleep-requests', '0.5', '-O', CHAMPS, ...aDetailler.map((e) => e.url)], { timeout: 60000 + 20000 * aDetailler.length })
    for (const d of lignesJSON(r.stdout)) if (typeof d.id === 'string') details.set(d.id, d)
    if (!details.size) erreurs.push(`@${compte.handle} (détail) : ${erreurYtDlp(r)}`)
    if (abonnes === undefined) abonnes = nombre([...details.values()].find((d) => d.channel_follower_count)?.channel_follower_count)
  }
  const videos = []
  for (const e of entrees) {
    const d = details.get(e.id)
    const complet = d ? depuisDetail(d, compte.handle, e) : null
    if (complet) videos.push(complet)
    // Déjà connue et pas détaillée : seules les vues (et la durée) sont remises à jour, le reste est gardé.
    else if (connus.has(e.id)) videos.push({ id: e.id, compte: compte.handle, format: e.format, vues: e.vues, duree: e.duree, miniatureDistante: e.miniatureDistante })
  }
  return { videos, erreurs, liste: true, abonnes, nom }
}

// Toutes les chaînes demandées, l'une après l'autre ; une chaîne qui échoue ne bloque pas les autres.
export async function releverYoutube({ comptes, limit, connues = [], maintenant = Date.now(), journal = console.log }) {
  const releves = []
  const listes = new Set()
  const abonnes = new Map()
  const noms = new Map()
  const erreurs = []
  for (const [i, c] of comptes.entries()) {
    const connus = new Map(connues.filter((p) => p.compte === c.handle).map((p) => [p.id, p]))
    try {
      const r = await releverChaine(c, { limit, connus, maintenant })
      erreurs.push(...r.erreurs)
      if (r.liste) {
        listes.add(c.handle)
        releves.push(...r.videos)
        if (r.abonnes !== undefined) abonnes.set(c.handle, r.abonnes)
        if (r.nom) noms.set(c.handle, r.nom)
      }
      journal(`  youtube @${c.handle} : ${r.liste ? `${r.videos.length} vidéo(s)` : 'échec'}`)
    } catch (e) {
      erreurs.push(`@${c.handle} : ${e.message}`)
    }
    if (i < comptes.length - 1) await pause(1500, 3500)
  }
  return { releves, listes, abonnes, noms, erreurs }
}

export async function comptesYoutube(o = {}) {
  const liste = (await lireJSON(path.join(dossierDonnees(), 'veille', 'youtube', 'comptes.json'), { comptes: [] }))?.comptes ?? []
  return filtrerComptes(liste, o, await lireMarques(), normaliserChaine)
}

async function principal() {
  const o = options(process.argv.slice(2))
  const comptes = await comptesYoutube(o)
  if (!comptes.length) return console.log('Aucune chaîne à relever (donnees/veille/youtube/comptes.json).')
  if (o.essai) {
    for (const c of comptes) console.log(`  @${c.handle} : ${urlChaine(c.handle) ?? 'nom invalide'}/shorts et /videos`)
    return console.log(`Essai : ${comptes.length} chaîne(s), rien n'est relevé ni écrit.`)
  }
  const maintenant = Date.now()
  const connues = (await lireJSON(path.join(dossierDonnees(), 'veille', 'youtube', 'publications.json'), null))?.publications ?? []
  const r = await releverYoutube({ comptes, limit: o.limit, connues, maintenant })
  const fin = await ecrireReleve({ reseau: 'youtube', ...r, source: 'yt-dlp', comptes: comptes.length, maintenant })
  console.log(`Terminé : ${r.listes.size}/${comptes.length} chaînes, ${fin.total} vidéos suivies, ${fin.nouveaux} nouvelles.`)
  if (r.erreurs.length) console.log(`${r.erreurs.length} erreur(s) :\n  ${r.erreurs.slice(0, 10).join('\n  ')}`)
  if (!r.listes.size) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((e) => {
    console.error(`[veille-youtube] ${e.message}`)
    process.exitCode = 1
  })
}
