#!/usr/bin/env node
// Veille TikTok (Hermes), gratuite : Chrome ouvre le profil de chaque compte d'inspiration, défile et lit les réponses
// JSON de l'API du site (item_list : vues, likes, commentaires, partages, enregistrements, durée, date, miniature).
//   node outils/moteurs/veille_tiktok_navigateur.mjs [--pole <marque>] [--compte <pseudo>] [--limit 30] [--sans-navigateur] [--essai]
// En temps normal, c'est la tâche « veille » (outils/moteurs/veille.mjs) qui l'appelle, puis fait classer les nouvelles.
//
// Profil Chrome persistant de Hermes : donnees/navigateur/ (celui de outils/visuels/capture_web.mjs). Sans session
// TikTok, le site renvoie des listes vides : connecte-toi une fois avec
//   node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com
// Tant que ce n'est pas fait, les vidéos déjà connues de chaque compte (30 derniers jours) sont seulement remises à
// jour par yt-dlp, vidéo par vidéo (gratuit, sans connexion) ; les nouvelles n'arrivent pas.
// Prudence : un seul Chrome, un compte à la fois, une pause de plusieurs secondes entre deux comptes ; un captcha
// arrête le navigateur pour tout le relevé.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { JOUR, PROFIL_CHROME, attendre, dossierDonnees, ecrireReleve, erreurYtDlp, filtrerComptes, lignesJSON, lireJSON, lireMarques, nombre, options, ouvrirChrome, pause, ytDlp } from './veille_commun.mjs'

export { PROFIL_CHROME }
export const CONNEXION = 'node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com'
const CHAMPS = '%(.{id,description,timestamp,duration,view_count,like_count,comment_count,repost_count,save_count,thumbnail})j'
const RAFRAICHIR_JOURS = 30
const RAFRAICHIR_MAX = 8

export function normaliserHandle(brut) {
  const h = String(brut ?? '').trim().replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0].toLowerCase()
  return /^[a-z0-9._-]{1,40}$/.test(h) ? h : null
}

const https = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null)

// Une réponse de /api/post/item_list/ : { itemList: [{ id, desc, createTime, video, stats, statsV2, author }], hasMore, cursor }.
// statsV2 (des chaînes exactes) d'abord, stats (arrondies au-delà de 2^31) sinon. Un post d'un autre auteur est ignoré.
export function depuisItemList(corps, handle) {
  const liste = Array.isArray(corps?.itemList) ? corps.itemList : []
  const videos = liste
    .filter((x) => x && typeof x === 'object' && /^\d{6,25}$/.test(String(x.id ?? '')) && (!x.author?.uniqueId || String(x.author.uniqueId).toLowerCase() === handle))
    .map((x) => {
      const s = { ...(x.stats ?? {}), ...Object.fromEntries(Object.entries(x.statsV2 ?? {}).filter(([, v]) => v !== '' && v !== null && v !== undefined)) }
      const t = nombre(x.createTime)
      const photo = Boolean(x.imagePost)
      return {
        id: String(x.id),
        compte: handle,
        url: `https://www.tiktok.com/@${handle}/${photo ? 'photo' : 'video'}/${x.id}`,
        legende: String(x.desc ?? '').slice(0, 600),
        vues: nombre(s.playCount),
        likes: nombre(s.diggCount),
        commentaires: nombre(s.commentCount),
        partages: nombre(s.shareCount),
        enregistrements: nombre(s.collectCount),
        duree: photo ? undefined : nombre(x.video?.duration),
        date: t ? new Date(t * 1000).toISOString() : null,
        miniatureDistante: https(x.video?.originCover) ?? https(x.video?.cover) ?? https(x.imagePost?.cover?.imageURL?.urlList?.[0]),
      }
    })
    .filter((v) => v.date)
  return { videos, hasMore: Boolean(corps?.hasMore), abonnes: nombre(liste.find((x) => x?.authorStats)?.authorStats?.followerCount) }
}

// Le JSON de la page (#__UNIVERSAL_DATA_FOR_REHYDRATION__) : abonnés, nombre de vidéos et nom, même sans connexion.
export function lireProfilPage(texte) {
  try {
    const u = JSON.parse(texte)?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo
    if (!u) return null
    const s = { ...(u.stats ?? {}), ...(u.statsV2 ?? {}) }
    return { abonnes: nombre(s.followerCount), nbVideos: nombre(s.videoCount), nom: typeof u.user?.nickname === 'string' ? u.user.nickname : null }
  } catch {
    return null
  }
}

// Une ligne yt-dlp sur une vidéo TikTok (page publique, sans connexion).
export function depuisDetail(d, handle) {
  if (!d || !/^\d{6,25}$/.test(String(d.id ?? ''))) return null
  const t = nombre(d.timestamp)
  return {
    id: String(d.id),
    compte: handle,
    legende: typeof d.description === 'string' ? d.description.slice(0, 600) : undefined,
    vues: nombre(d.view_count),
    likes: nombre(d.like_count),
    commentaires: nombre(d.comment_count),
    partages: nombre(d.repost_count),
    enregistrements: nombre(d.save_count),
    duree: nombre(d.duration),
    date: t ? new Date(t * 1000).toISOString() : undefined,
  }
}

const MURS = [
  [/fais glisser le curseur pour compl[ée]ter le puzzle|drag the slider to fit the puzzle|v[ée]rifi(e|ez|cation) que (tu es|vous [êe]tes) humain|verify (you are|you're) human|captcha/i, 'captcha'],
]
const murDe = (texte) => MURS.find(([r]) => r.test(String(texte ?? '')))?.[1] ?? null

// Un profil : ouvre la page, attend les réponses item_list, défile jusqu'à `limite` vidéos ou la fin de la liste.
async function listerProfil(navigateur, handle, limite) {
  const page = await navigateur.newPage()
  const reponses = []
  page.on('response', (r) => {
    if (/\/api\/post\/item_list\//.test(r.url())) reponses.push(r.text().catch(() => ''))
  })
  try {
    await page.setViewport({ width: 1280, height: 900 })
    await page.goto(`https://www.tiktok.com/@${handle}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
    const profil = lireProfilPage(await page.evaluate(() => document.querySelector('#__UNIVERSAL_DATA_FOR_REHYDRATION__')?.textContent ?? '').catch(() => ''))
    const mur = murDe(await page.evaluate(() => document.body?.innerText?.slice(0, 5000) ?? '').catch(() => ''))
    if (mur) return { etat: mur, videos: [], profil }
    const parId = new Map()
    let lues = 0
    let vides = 0
    let fin = false
    let abonnes
    for (let defilement = 0; defilement <= Math.ceil(limite / 30) + 1; defilement++) {
      // Jusqu'à 12 s pour qu'une nouvelle réponse arrive.
      for (let t = 0; t < 24 && reponses.length <= lues; t++) await attendre(500)
      if (reponses.length <= lues) break
      const textes = await Promise.all(reponses.slice(lues))
      lues += textes.length
      for (const texte of textes) {
        if (!texte.trim()) {
          vides++
          continue
        }
        let corps
        try {
          corps = JSON.parse(texte)
        } catch {
          vides++
          continue
        }
        const lu = depuisItemList(corps, handle)
        for (const v of lu.videos) parId.set(v.id, v)
        abonnes ??= lu.abonnes
        if (!lu.hasMore) fin = true
      }
      if (fin || parId.size >= limite) break
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)).catch(() => {})
      await pause(1800, 3200)
    }
    const videos = [...parId.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, Math.max(limite, 1))
    if (videos.length || (profil?.nbVideos === 0)) return { etat: 'ok', videos, profil, abonnes: abonnes ?? profil?.abonnes }
    // Des réponses vides : TikTok refuse la liste sans session. Aucune réponse : compte privé, vide ou page changée.
    return { etat: vides ? 'vide' : 'sans-reponse', videos: [], profil }
  } finally {
    await page.close().catch(() => {})
  }
}

// La liste publique d'un compte par yt-dlp (--flat-playlist) : vues, likes, date, légende de chaque vidéo.
async function listerYtDlp(handle, limite) {
  const r = await ytDlp(['--flat-playlist', '--ignore-errors', '--playlist-end', String(Math.max(limite, 1)), '-O', CHAMPS,
    `https://www.tiktok.com/@${handle}`], { timeout: 180000 }).catch(() => ({ stdout: '' }))
  return lignesJSON(r.stdout ?? '').map((d) => depuisDetail(d, handle)).filter(Boolean)
}

// Sans liste : les vidéos connues des 30 derniers jours sont remises à jour par yt-dlp (une page publique par vidéo).
async function rafraichir(handle, connues, maintenant) {
  const recentes = connues
    .filter((p) => p.compte === handle && p.url && Date.parse(p.date) >= maintenant - RAFRAICHIR_JOURS * JOUR)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, RAFRAICHIR_MAX)
  if (!recentes.length) return { videos: [], erreur: null }
  const r = await ytDlp(['--skip-download', '--ignore-errors', '--sleep-requests', '0.8', '-O', CHAMPS, ...recentes.map((p) => p.url)], { timeout: 60000 + 20000 * recentes.length })
  const ids = new Set(recentes.map((p) => p.id))
  const videos = lignesJSON(r.stdout).map((d) => depuisDetail(d, handle)).filter((v) => v && ids.has(v.id))
  return { videos, erreur: videos.length ? null : erreurYtDlp(r) }
}

// Tous les comptes demandés. Rend aussi `connexion` : ok | requise (listes vides) | captcha | indisponible | sans-navigateur.
export async function releverTiktok({ comptes, limit, connues = [], maintenant = Date.now(), navigateur: avecNavigateur = true, journal = console.log }) {
  const releves = []
  const listes = new Set()
  const rafraichis = new Set()
  const abonnes = new Map()
  const noms = new Map()
  const erreurs = []
  let connexion = avecNavigateur ? 'ok' : 'sans-navigateur'
  let chrome = null
  if (avecNavigateur) {
    try {
      chrome = await ouvrirChrome()
    } catch (e) {
      connexion = 'indisponible'
      erreurs.push(`Chrome : ${e.message}`)
    }
  }
  let videsDeSuite = 0
  try {
    for (const [i, c] of comptes.entries()) {
      const handle = c.handle
      const dejaVu = connues.some((p) => p.compte === handle)
      const limite = Math.max(1, Number(limit) || (dejaVu ? 30 : 60))
      let liste = null
      if (chrome && connexion === 'ok') {
        try {
          liste = await listerProfil(chrome, handle, limite)
        } catch (e) {
          liste = { etat: 'erreur', videos: [], message: e.message }
        }
        if (liste.profil?.abonnes !== undefined) abonnes.set(handle, liste.profil.abonnes)
        if (liste.profil?.nom) noms.set(handle, liste.profil.nom)
        if (liste.etat === 'ok') {
          videsDeSuite = 0
          listes.add(handle)
          releves.push(...liste.videos)
          if (liste.abonnes !== undefined) abonnes.set(handle, liste.abonnes)
        } else if (liste.etat === 'captcha') {
          connexion = 'captcha'
          erreurs.unshift(`TikTok demande un captcha : navigateur arrêté pour ce relevé. Connecte-toi une fois : ${CONNEXION}`)
        } else if (liste.etat === 'vide') {
          // Deux listes vides de suite : TikTok veut une session, inutile d'insister sur les autres comptes.
          if (++videsDeSuite >= 2) {
            connexion = 'requise'
            erreurs.unshift(`TikTok renvoie des listes vides sans session : connecte-toi une fois avec ${CONNEXION}`)
          }
        } else {
          erreurs.push(`@${handle} : ${liste.etat === 'sans-reponse' ? 'aucune liste reçue (compte privé, vide ou page changée)' : liste.message}`)
        }
      }
      let detail = liste?.etat === 'ok' ? `${liste.videos.length} vidéo(s) listée(s)` : null
      // Liste refusée au navigateur (TikTok répond « Une erreur est survenue » même avec une session) : yt-dlp lit
      // souvent la liste publique du compte. Secours ajouté le 19/11/2026.
      if (!listes.has(handle)) {
        const lu = await listerYtDlp(handle, limite)
        if (lu.length) {
          listes.add(handle)
          releves.push(...lu)
          detail = `${liste ? `liste ${liste.etat}, ` : ''}${lu.length} vidéo(s) listée(s) par yt-dlp`
        }
      }
      if (!listes.has(handle)) {
        const r = await rafraichir(handle, connues, maintenant)
        if (r.videos.length) {
          rafraichis.add(handle)
          releves.push(...r.videos)
        } else if (r.erreur) erreurs.push(`@${handle} (yt-dlp) : ${r.erreur}`)
        detail = `${liste ? `liste ${liste.etat}, ` : ''}${r.videos.length} vidéo(s) connue(s) remise(s) à jour`
      }
      journal(`  tiktok @${handle} : ${detail}`)
      if (i < comptes.length - 1) await pause(chrome && connexion === 'ok' ? 5000 : 2000, chrome && connexion === 'ok' ? 9000 : 4000)
    }
  } finally {
    await chrome?.close().catch(() => {})
  }
  if (connexion === 'ok' && avecNavigateur && comptes.length && !listes.size && videsDeSuite) {
    connexion = 'requise'
    erreurs.unshift(`TikTok renvoie des listes vides sans session : connecte-toi une fois avec ${CONNEXION}`)
  }
  return { releves, listes, rafraichis, abonnes, noms, erreurs, connexion }
}

export async function comptesTiktok(o = {}) {
  const liste = (await lireJSON(path.join(dossierDonnees(), 'veille', 'tiktok', 'comptes.json'), { comptes: [] }))?.comptes ?? []
  return filtrerComptes(liste, o, await lireMarques(), normaliserHandle)
}

async function principal() {
  const o = options(process.argv.slice(2))
  const comptes = await comptesTiktok(o)
  if (!comptes.length) return console.log('Aucun compte à relever (donnees/veille/tiktok/comptes.json).')
  if (o.essai) {
    for (const c of comptes) console.log(`  @${c.handle} : https://www.tiktok.com/@${c.handle}`)
    return console.log(`Essai : ${comptes.length} compte(s), ${o['sans-navigateur'] ? 'rafraîchissement yt-dlp seulement' : `Chrome sur ${PROFIL_CHROME}`}, rien n'est relevé ni écrit.`)
  }
  const maintenant = Date.now()
  const connues = (await lireJSON(path.join(dossierDonnees(), 'veille', 'tiktok', 'publications.json'), null))?.publications ?? []
  const r = await releverTiktok({ comptes, limit: o.limit, connues, maintenant, navigateur: !o['sans-navigateur'] })
  const fin = await ecrireReleve({ reseau: 'tiktok', ...r, source: 'navigateur (item_list) et yt-dlp', comptes: comptes.length, maintenant })
  console.log(`Terminé : ${r.listes.size}/${comptes.length} comptes listés, ${r.rafraichis.size} rafraîchis, ${fin.total} vidéos suivies, ${fin.nouveaux} nouvelles (connexion : ${r.connexion}).`)
  if (r.erreurs.length) console.log(`${r.erreurs.length} erreur(s) :\n  ${r.erreurs.slice(0, 10).join('\n  ')}`)
  if (!r.listes.size && !r.rafraichis.size) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((e) => {
    console.error(`[veille-tiktok-navigateur] ${e.message}`)
    process.exitCode = 1
  })
}
