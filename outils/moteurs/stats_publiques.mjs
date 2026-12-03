#!/usr/bin/env node
// Statistiques publiques de tes propres comptes (Réseaux > <marque> > <réseau> > Mes stats). On lit ce que montrent les
// vidéos du compte : abonnés, vues, j'aime, commentaires, partages et enregistrements des vidéos publiées ces 30
// derniers jours (et des 30 jours d'avant pour l'évolution), et les vues par jour de publication. Rien n'est inventé :
// ce que le relevé public ne sait pas (abonnés gagnés, portée, clics) n'est pas écrit.
//
//   node outils/moteurs/stats_publiques.mjs                       toutes les marques, TikTok, Instagram et YouTube
// La veille (8 h et 17 h, et le bouton Actualiser d'un réseau) l'enchaîne : pas de tâche planifiée de plus.
//   node outils/moteurs/stats_publiques.mjs --pole <marque> --reseau tiktok
//   node outils/moteurs/stats_publiques.mjs --essai               dit ce qui serait relevé, sans appel ni écriture
//   --sans-navigateur                                             TikTok par yt-dlp seulement, Instagram sauté
//
// Tout est gratuit, avec les mêmes outils que la veille :
//   YouTube    yt-dlp (pseudo @chaine dans donnees/comptes.json, champ handle de youtube ou youtube-shorts)
//   TikTok     Chrome et le profil donnees/navigateur/, sinon yt-dlp (veille_tiktok_navigateur.mjs)
//   Instagram  Chrome et le profil donnees/navigateur/, avec ta session Instagram (veille_instagram_navigateur.mjs)
// Le pseudo vient de donnees/comptes.json (handle, sinon le nom du canal Buffer).
// Écrit donnees/stats/<marque>/<réseau>.json avec source: "public" ; ne remplace jamais un fichier écrit par une API.
import fsp from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { dossierDonnees, ecrireJSON, JOUR, lignesJSON, lireJSON, options, ytDlp } from './veille_commun.mjs'
import { veilleInstagramNavigateur } from './veille_instagram_navigateur.mjs'
import { releverTiktok } from './veille_tiktok_navigateur.mjs'

export const RESEAUX = ['tiktok', 'instagram', 'youtube']
const HANDLE = /^@?[\w.-]{1,60}$/

// Les vidéos du compte : { id, url, legende, vues, likes, commentaires, partages, enregistrements, date } et les abonnés.
async function videosTiktok(handle, connues, o = {}) {
  const h = handle.replace(/^@/, '').toLowerCase()
  const dejaVues = [...connues.values()].map((v) => ({ ...v, compte: h }))
  const r = await releverTiktok({ comptes: [{ handle: h }], limit: 60, connues: dejaVues, navigateur: !o['sans-navigateur'], journal: () => {} })
  return {
    abonnes: r.abonnes.get(h) ?? null,
    videos: r.releves.map((v) => ({ ...v, miniature: v.miniatureDistante ?? undefined })),
    ...(r.erreurs.length && !r.releves.length ? { erreur: r.erreurs[0] } : {}),
  }
}
async function videosInstagram(handle, o = {}) {
  const h = handle.replace(/^@/, '').toLowerCase()
  if (o['sans-navigateur']) return { abonnes: null, videos: [], erreur: 'Instagram se relève par le navigateur (sans --sans-navigateur)' }
  const r = await veilleInstagramNavigateur({ comptes: [{ handle: h }], profils: [], limit: 36, journal: () => {} })
  return {
    abonnes: r.abonnes.get(h) ?? null,
    videos: r.releves.map((v) => ({ ...v, miniature: v.miniatureDistante ?? undefined })),
    ...(r.connexion !== 'ok' || (r.erreurs.length && !r.releves.length) ? { erreur: r.erreurs[0] ?? `navigateur : ${r.connexion}` } : {}),
  }
}

// YouTube, gratuit (yt-dlp) : les 50 dernières de l'onglet Shorts et de l'onglet Vidéos (vues à jour), puis le détail
// (date, j'aime, commentaires) des nouvelles et de celles de moins de 60 jours ; les plus anciennes gardent leur détail.
async function videosYoutube(handle, connues = new Map(), maintenant = Date.now()) {
  const base = `https://www.youtube.com/${handle.startsWith('@') ? handle : `@${handle.replace(/^@/, '')}`}`
  const entrees = []
  let abonnes = null
  for (const [onglet, format] of [['shorts', 'short'], ['videos', 'long']]) {
    const r = await ytDlp(['--flat-playlist', '--playlist-items', '1:50', '-J', `${base}/${onglet}`])
    try {
      const j = JSON.parse(r.stdout)
      if (Number.isFinite(j.channel_follower_count)) abonnes = j.channel_follower_count
      for (const e of j.entries ?? []) {
        if (!e?.id || entrees.some((x) => x.id === e.id)) continue
        entrees.push({ id: e.id, format, url: format === 'short' ? `https://www.youtube.com/shorts/${e.id}` : `https://www.youtube.com/watch?v=${e.id}`, legende: e.title, vues: e.view_count, duree: e.duration })
      }
    } catch { /* onglet absent */ }
  }
  if (!entrees.length) return { abonnes, videos: [] }
  const aDetailler = entrees.filter((e) => { const c = connues.get(e.id); return !c?.date || maintenant - Date.parse(c.date) < 60 * JOUR })
  const r = aDetailler.length ? await ytDlp(['--skip-download', '-j', ...aDetailler.map((e) => e.url)], { timeout: 900000 }) : { stdout: '' }
  const details = new Map(lignesJSON(r.stdout).filter((d) => d?.id).map((d) => [d.id, d]))
  const date = (d) => (d.timestamp ? new Date(d.timestamp * 1000).toISOString() : /^\d{8}$/.test(d.upload_date ?? '') ? `${d.upload_date.slice(0, 4)}-${d.upload_date.slice(4, 6)}-${d.upload_date.slice(6, 8)}T12:00:00.000Z` : null)
  const ou = (...v) => v.find((x) => Number.isFinite(x))
  // Sans le détail (YouTube demande parfois de prouver qu'on n'est pas un robot), les vues de la liste sont arrondies
  // (« 26 M ») : elles n'écrasent jamais un compte plus précis déjà connu, des vues ne se perdent pas.
  const vuesSansDetail = (liste, connues) => { const v = [liste, connues].filter((x) => Number.isFinite(x)); return v.length ? Math.max(...v) : undefined }
  return {
    abonnes: abonnes ?? [...details.values()].find((d) => Number.isFinite(d.channel_follower_count))?.channel_follower_count ?? null,
    videos: entrees.map((e) => {
      const d = details.get(e.id)
      const c = connues.get(e.id)
      const quand = d ? date(d) : c?.date
      if (!quand) return null
      return {
        id: e.id, url: e.url, format: e.format, legende: String(d?.title ?? e.legende ?? c?.legende ?? ''), date: quand,
        vues: ou(d?.view_count, vuesSansDetail(e.vues, c?.vues)), likes: ou(d?.like_count, c?.likes), commentaires: ou(d?.comment_count, c?.commentaires),
        duree: ou(d?.duration, e.duree, c?.duree), miniature: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`,
      }
    }).filter(Boolean),
  }
}

const somme = (l, cle) => (l.some((v) => Number.isFinite(v[cle])) ? l.reduce((a, v) => a + (Number.isFinite(v[cle]) ? v[cle] : 0), 0) : null)

const chiffre = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Number(v))
// L'adresse identifie une vidéo d'un relevé à l'autre (les premiers relevés n'avaient pas d'id).
// Une vidéo YouTube a deux adresses (shorts/ID et watch?v=ID) : on la reconnaît à son identifiant.
const cle = (v) => {
  const u = String(v.url ?? '')
  const id = u.match(/youtube\.com\/shorts\/([\w-]{6,})/)?.[1] ?? u.match(/[?&]v=([\w-]{6,})/)?.[1] ?? u.match(/tiktok\.com\/@[\w.-]+\/video\/(\d+)/)?.[1] ?? u.match(/instagram\.com\/(?:[\w.]+\/)?(?:reels?|p)\/([\w-]+)/)?.[1]
  return id ?? String(v.url ?? v.id ?? '').replace(/[?#].*$/, '').replace(/\/$/, '')
}
const jourParis = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })

// Une vidéo telle qu'on la garde : chaque relevé remet ses chiffres à jour, une vidéo sortie de la liste du relevé
// (trop ancienne pour l'API) garde ses derniers chiffres connus.
function fiche(v) {
  return {
    id: String(v.id ?? v.url ?? ''), url: /^https:\/\//.test(v.url ?? '') ? v.url : null, legende: String(v.legende ?? '').slice(0, 300), date: new Date(v.date).toISOString(),
    vues: chiffre(v.vues), likes: chiffre(v.likes), commentaires: chiffre(v.commentaires), partages: chiffre(v.partages), enregistrements: chiffre(v.enregistrements),
    ...(v.format === 'short' || v.format === 'long' ? { format: v.format } : {}), ...(chiffre(v.duree) !== null ? { duree: chiffre(v.duree) } : {}),
    ...(/^https:\/\//.test(v.miniature ?? '') ? { miniature: v.miniature } : {}), majLe: v.majLe ?? null,
  }
}

export function calculerStats({ handle, abonnes, videos: lues, maintenant = Date.now(), precedent = null }) {
  const parCle = new Map()
  for (const v of Array.isArray(precedent?.videos) ? precedent.videos : []) {
    if (!v || Number.isNaN(Date.parse(v.date)) || !cle(v)) continue
    const deja = parCle.get(cle(v))
    if (!deja || String(v.majLe ?? '') > String(deja.majLe ?? '')) parCle.set(cle(v), fiche(v))
  }
  for (const v of lues) if (v && !Number.isNaN(Date.parse(v.date)) && cle(v)) parCle.set(cle(v), fiche({ ...parCle.get(cle(v)), ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null)), majLe: new Date(maintenant).toISOString() }))
  const videos = [...parCle.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 400)
  // Un point par jour : les abonnés et le total des vues connues, pour voir la courbe et les abonnés gagnés.
  const aujourdhui = jourParis(maintenant)
  const historique = (Array.isArray(precedent?.historique) ? precedent.historique : []).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h?.date ?? '') && h.date !== aujourdhui)
  historique.push({ date: aujourdhui, abonnes: chiffre(abonnes), vues: somme(videos, 'vues') ?? 0, videos: videos.length })
  const du30 = videos.filter((v) => maintenant - Date.parse(v.date) <= 30 * JOUR)
  const avant = videos.filter((v) => { const age = maintenant - Date.parse(v.date); return age > 30 * JOUR && age <= 60 * JOUR })
  const parDate = new Map()
  for (const v of du30) {
    const d = new Date(v.date).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
    parDate.set(d, (parDate.get(d) ?? 0) + (Number.isFinite(v.vues) ? v.vues : 0))
  }
  const parJour = []
  for (let t = maintenant - 29 * JOUR; t <= maintenant; t += JOUR) {
    const d = new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
    parJour.push({ date: d, vues: parDate.get(d) ?? 0 })
  }
  const interactions = ['likes', 'commentaires', 'partages', 'enregistrements'].map((k) => somme(du30, k)).filter((x) => x !== null)
  const meilleure = [...du30].sort((a, b) => (b.vues ?? 0) - (a.vues ?? 0))[0]
  return {
    source: 'public', majLe: new Date(maintenant).toISOString(), handle, abonnes,
    videos30j: du30.length, vues30j: somme(du30, 'vues') ?? 0, vues30jAvant: avant.length ? somme(avant, 'vues') : null,
    likes30j: somme(du30, 'likes'), commentaires30j: somme(du30, 'commentaires'), partages30j: somme(du30, 'partages'), enregistrements30j: somme(du30, 'enregistrements'),
    interactions30j: interactions.length ? interactions.reduce((a, b) => a + b, 0) : null,
    videos,
    historique: historique.sort((a, b) => a.date.localeCompare(b.date)).slice(-365),
    meilleure: meilleure ? { url: meilleure.url, vues: meilleure.vues ?? null, legende: String(meilleure.legende ?? '').slice(0, 200), date: meilleure.date } : null,
    parJour,
  }
}

// Un relevé : toutes les marques de donnees/comptes.json (ou une seule), pour les réseaux demandés.
export async function relever(o = {}, journal = (m) => process.stdout.write(`${m}\n`)) {
  const console = { log: journal }
  const reseaux = o.reseau ? String(o.reseau).split(',').filter((r) => RESEAUX.includes(r)) : RESEAUX
  const marques = (await lireJSON(path.join(dossierDonnees(), 'comptes.json'), { marques: [] }))?.marques ?? []
  for (const m of marques.filter((x) => !o.pole || x.id === o.pole)) {
    for (const reseau of reseaux) {
      const c = (m.comptes ?? []).find((x) => x.plateforme === reseau && (reseau !== 'youtube' || x.handle)) ?? (reseau === 'youtube' ? (m.comptes ?? []).find((x) => x.plateforme === 'youtube-shorts' && x.handle) : null)
      // YouTube : seulement un vrai pseudo (@chaine) ; le nom du canal Buffer est un nom affiché, pas une adresse.
      const handle = reseau === 'youtube' ? String(c?.handle ?? '') : String(c?.handle ?? c?.buffer?.nom ?? '').replace(/^@/, '')
      if (!HANDLE.test(handle)) { console.log(`${m.id} ${reseau} : pas de pseudo (champ handle de donnees/comptes.json) : ajoute ton @ dans Hermes pour suivre tes stats`); continue }
      const fichier = path.join(dossierDonnees(), 'stats', m.id, `${reseau}.json`)
      const actuel = await lireJSON(fichier, null)
      if (actuel && actuel.source !== 'public') { console.log(`${m.id} ${reseau} : stats de l'API déjà là, rien à faire`); continue }
      if (o.essai) { console.log(`${m.id} ${reseau} : @${handle.replace(/^@/, '')} serait relevé`); continue }
      const connues = new Map((Array.isArray(actuel?.videos) ? actuel.videos : []).filter((v) => v?.id).map((v) => [String(v.id), v]))
      const lu = reseau === 'tiktok' ? await videosTiktok(handle, connues, o) : reseau === 'youtube' ? await videosYoutube(handle, connues) : await videosInstagram(handle, o)
      if (!lu.videos.length && lu.abonnes === null) { console.log(`${m.id} ${reseau} : @${handle.replace(/^@/, '')} ${lu.erreur ? `pas relevé (${lu.erreur})` : 'introuvable ou vide'}, fichier gardé`); continue }
      const stats = calculerStats({ handle: handle.replace(/^@/, ''), ...lu, precedent: actuel })
      await fsp.mkdir(path.dirname(fichier), { recursive: true })
      await ecrireJSON(fichier, stats)
      console.log(`${m.id} ${reseau} : @${handle.replace(/^@/, '')}, ${stats.abonnes ?? '?'} abonnés, ${lu.videos.length} vidéos relevées (${stats.videos.length} connues), ${stats.vues30j} vues sur 30 j`)
      const relies = await relierPlanning({ marque: m.id, reseau, videos: lu.videos })
      for (const r of relies) console.log(`  Planning : « ${r.titre} » (${r.compte}) publiée, lien ${r.lien}`)
    }
  }
}

// Le lien « Voir la vidéo » du Planning, rattrapé depuis le profil public. Le publieur ne le connaît que pour un post
// qu'il suit dans Buffer (idPost) et que Buffer a fini de traiter : un post programmé à la main, ou dont Buffer ne
// rend pas le lien, restait « programmé » ou « publié » sans lien. Ici, une cible de ce compte dont l'heure est passée
// (programme, ou publie sans lien) est reliée à la vidéo du profil publiée dans les 20 minutes autour de son heure.
// On ne touche jamais une cible à publier, en erreur ou déjà reliée ; une vidéo ne sert qu'à une cible.
const mots = (t) => new Set(String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4))
const PLATEFORMES_CIBLE = { tiktok: ['tiktok'], instagram: ['instagram'], youtube: ['youtube-shorts', 'youtube'] }
export async function relierPlanning({ marque, reseau, videos, maintenant = Date.now(), dossier = path.join(dossierDonnees(), 'publications') }) {
  const relies = []
  let fichiers = []
  try { fichiers = (await fsp.readdir(dossier)).filter((f) => f.endsWith('.json')) } catch { return relies }
  const prises = new Set()
  const candidates = videos.filter((v) => v?.url && Number.isFinite(Date.parse(v.date)))
  for (const f of fichiers) {
    const chemin = path.join(dossier, f)
    let brut
    let pub
    try { brut = await fsp.readFile(chemin, 'utf8'); pub = JSON.parse(brut) } catch { continue }
    if (!pub?.quand || !Array.isArray(pub.cibles)) continue
    const heure = Date.parse(pub.quand)
    if (!(heure < maintenant - 5 * 60e3)) continue
    let change = false
    for (const c of pub.cibles) {
      const [m, plateforme] = String(c.compte ?? '').split(':')
      if (m !== marque || !PLATEFORMES_CIBLE[reseau]?.includes(plateforme) || c.lien) continue
      if (!(c.statut === 'publie' || (c.statut === 'programme' && !c.idPost))) continue
      // Même moment ET au moins un mot du titre dans la légende : une autre vidéo postée à la main à la même heure
      // (un partenariat, un repost) n'est pas prise pour la nôtre.
      const motsTitre = mots(pub.titre)
      const v = candidates
        .filter((x) => !prises.has(x.url) && Math.abs(Date.parse(x.date) - heure) <= 20 * 60e3)
        .filter((x) => !motsTitre.size || [...mots(x.legende)].some((w) => motsTitre.has(w)))
        .sort((a, b) => Math.abs(Date.parse(a.date) - heure) - Math.abs(Date.parse(b.date) - heure))[0]
      if (!v) continue
      prises.add(v.url)
      c.statut = 'publie'
      c.lien = v.url
      c.publieLe ??= new Date(v.date).toISOString()
      c.suiviFini = true
      c.lienRattrape = 'profil public'
      change = true
      relies.push({ titre: pub.titre ?? f, compte: c.compte, lien: v.url })
    }
    if (change) {
      pub.majLe = new Date(maintenant).toISOString()
      await fsp.writeFile(`${chemin}.tmp`, JSON.stringify(pub, null, 2) + (brut.endsWith('\n') ? '\n' : ''))
      await fsp.rename(`${chemin}.tmp`, chemin)
    }
  }
  return relies
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) relever(options(process.argv.slice(2)))
