#!/usr/bin/env node
// Capture d'une vraie page web pour le montage (Hermes) : image, ou vidéo d'un défilement (un fil qui défile).
//
//   node outils/visuels/capture_web.mjs <url> --sortie x.png|x.jpg|x.mp4 [--mobile] [--defiler 8]
//        [--largeur 1080 --hauteur 1920] [--masquer "<sélecteurs css>"] [--vitesse 0.5] [--saut 2]
//        [--attendre 2500] [--descendre 0] [--methode screencast|images] [--sans-profil] [--visible]
//   node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com
//
//   --sortie     .png/.jpg = une image ; .mp4 = une vidéo H.264 30 i/s, yuv420p, sans son
//   --mobile     navigateur de téléphone (Chrome Android) : la page mobile du site
//   --largeur/--hauteur  taille finale en pixels (défaut 1080x1920 en --mobile, 1920x1080 sinon)
//   --echelle    2 (ou plus) : même mise en page, deux fois plus de pixels (sortie 2160x3840 pour une capture 1080x1920)
//   --defiler    durée de la vidéo en secondes (défaut 6)
//   --vitesse    défilement continu en écrans par seconde (défaut 0.35)
//   --saut       au lieu d'un défilement continu, un « swipe » d'un écran toutes les N secondes (fil TikTok, Shorts)
//   --descendre  descend de N pixels (CSS) avant de capturer (une image plus bas dans la page)
//   --masquer    sélecteurs CSS cachés avant la capture (bandeau de connexion, nom du compte, messages…)
//   --attendre   ms d'attente après le chargement (défaut 2500)
//   --methode    screencast (défaut, temps réel : les vidéos de la page jouent) ou images (image par image, fluide garanti)
//   --sans-profil  profil Chrome jetable, jamais connecté (le plus sûr pour la vie privée)
//   --connexion  ouvre le profil dédié en fenêtre visible : tu t'y connectes une fois (TikTok, Instagram), puis ferme la fenêtre
//
// Code de sortie 3 : captcha ou mur de connexion détecté à l'écran (l'image n'est pas montable).
// Profil Chrome dédié et persistant : donnees/navigateur/ (hors git). Un seul Chrome à la fois sur ce profil.
// Les bandeaux de cookies sont fermés en refusant le non essentiel. Sans connexion, prends des pages publiques
// (page de hashtag, profil public, Shorts d'une chaîne). Avec un profil connecté, vérifie l'image : jamais de DM,
// d'e-mail, de nom de compte privé ni de notification à l'écran (--masquer, ou --sans-profil).
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const PROFIL = path.join(RACINE, 'donnees', 'navigateur')
const CHROMES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
].filter(Boolean)
// CHROME_PATH écrit dans .env (HERMES_ENV dans les tests), quand Chrome n'est pas à sa place habituelle.
function chromeDuEnv() {
  try {
    const m = fs.readFileSync(process.env.HERMES_ENV || path.join(RACINE, '.env'), 'utf8').match(/^\s*CHROME_PATH\s*=\s*(.*?)\s*$/m)
    return m ? m[1].replace(/^(["'])(.*)\1$/, '$2') : null
  } catch {
    return null
  }
}
const UA_MOBILE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
export const IPS = 30

export function options(argv) {
  const o = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) o._.push(a)
    else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) o[a.slice(2)] = true
    else o[a.slice(2)] = argv[++i]
  }
  return o
}

// Taille finale et viewport CSS : en mobile, densité 3 (1080 px = 360 px CSS, comme un vrai téléphone).
export function formatCapture(o) {
  const mobile = Boolean(o.mobile)
  const largeur = Number(o.largeur) || (mobile ? 1080 : 1920)
  const hauteur = Number(o.hauteur) || (mobile ? 1920 : 1080)
  const densite = mobile ? 3 : largeur > 2000 ? 2 : 1
  // --echelle N : même mise en page (même viewport CSS), N fois plus de pixels (captures nettes pour un rendu 4K)
  const echelle = Math.max(1, Number(o.echelle) || 1)
  return {
    largeur: Math.round(largeur * echelle), hauteur: Math.round(hauteur * echelle), densite: densite * echelle,
    viewport: { width: Math.round(largeur / densite), height: Math.round(hauteur / densite), deviceScaleFactor: densite * echelle, isMobile: mobile, hasTouch: mobile },
  }
}

// Position du défilement (px CSS) à l'instant t : continue, ou par « swipes » d'un écran avec une courbe douce.
export function positionDefilement(t, { hauteurEcran, vitesse = 0.35, saut } = {}) {
  if (saut) {
    const duree = Math.min(0.45, saut * 0.6)
    const n = Math.floor(t / saut)
    const reste = t - n * saut
    const avance = reste < saut - duree ? 0 : (reste - (saut - duree)) / duree
    const doux = avance < 0.5 ? 4 * avance ** 3 : 1 - (-2 * avance + 2) ** 3 / 2
    return Math.round((n + doux) * hauteurEcran)
  }
  return Math.round(t * vitesse * hauteurEcran)
}

// Textes des boutons qui refusent les cookies non essentiels (FR et EN), du plus précis au plus large.
export const REFUS_COOKIES = [
  /^tout refuser$/i, /^refuser tout$/i, /^reject all$/i, /^decline all$/i,
  /(refuser|d[ée]cliner) les cookies (non essentiels|optionnels|facultatifs)/i, /decline optional cookies/i,
  /only allow essential cookies/i, /n'autoriser que les cookies essentiels/i, /autoriser uniquement les cookies essentiels/i,
  /^refuser$/i, /^d[ée]cliner$/i, /^decline$/i, /^reject$/i, /^continuer sans accepter$/i, /^continue without accepting$/i,
]

// Exécuté dans la page : cherche (y compris dans les shadow DOM, ex. le bandeau de TikTok) un bouton de refus.
function cliquerRefus(motifs) {
  const regex = motifs.map(([src, fl]) => new RegExp(src, fl))
  const boutons = []
  const parcourir = (racine) => {
    for (const el of racine.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]')) boutons.push(el)
    for (const el of racine.querySelectorAll('*')) if (el.shadowRoot) parcourir(el.shadowRoot)
  }
  parcourir(document)
  for (const r of regex) {
    const b = boutons.find((el) => r.test((el.innerText || el.value || el.getAttribute('aria-label') || '').trim()))
    if (b) {
      b.click()
      return (b.innerText || b.value || '').trim()
    }
  }
  return null
}

async function fermerCookies(page) {
  const motifs = REFUS_COOKIES.map((r) => [r.source, r.flags])
  for (let essai = 0; essai < 3; essai++) {
    for (const frame of page.frames()) {
      try {
        const clic = await frame.evaluate(cliquerRefus, motifs)
        if (clic) {
          console.error(`  cookies : « ${clic} »`)
          await new Promise((r) => setTimeout(r, 1200))
          return true
        }
      } catch { /* cadre détaché ou interdit */ }
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  return false
}

// Ce qui empêche d'avoir une vraie image : captcha, mur de connexion. Rend le motif trouvé ou null.
export const MURS = [
  [/fais glisser le curseur pour compl[ée]ter le puzzle|drag the slider to fit the puzzle|v[ée]rifi(e|ez|cation) que (tu es|vous [êe]tes) humain|verify (you are|you're) human|captcha/i, 'captcha'],
  [/connecte-toi (à|a) tiktok|log in to tiktok|inscris-toi sur tiktok|connectez-vous (pour|à instagram)|log in to (see|continue|instagram)|se connecter pour (voir|continuer)/i, 'mur de connexion'],
  [/before you continue to youtube|avant d'acc[ée]der [àa] youtube/i, 'consentement YouTube'],
]
export function detecterMur(texte) {
  for (const [r, nom] of MURS) if (r.test(String(texte || ''))) return nom
  return null
}

async function masquer(page, selecteurs) {
  if (!selecteurs) return
  await page.addStyleTag({ content: `${selecteurs} { visibility: hidden !important; }` }).catch(() => {})
}

// Exécuté dans la page : l'élément qui défile vraiment (la fenêtre, ou le conteneur du fil sur les applis web).
function preparerDefilement() {
  const doc = document.scrollingElement || document.documentElement
  let cible = null
  if (doc.scrollHeight - innerHeight < 200) {
    let mieux = 0
    for (const el of document.querySelectorAll('*')) {
      const s = getComputedStyle(el)
      if (!/(auto|scroll)/.test(s.overflowY)) continue
      const marge = el.scrollHeight - el.clientHeight
      if (marge > mieux && el.clientHeight > innerHeight * 0.5) { mieux = marge; cible = el }
    }
  }
  window.__hermesDefiler = (y) => (cible ? (cible.scrollTop = y) : window.scrollTo(0, y))
  window.__hermesPosition = () => (cible ? cible.scrollTop : window.scrollY)
  // Pas de défilement « smooth » du site qui lisserait nos positions image par image.
  document.documentElement.style.scrollBehavior = 'auto'
  if (cible) cible.style.scrollBehavior = 'auto'
  return cible ? 'conteneur' : 'fenetre'
}

function lancerFfmpeg(args) {
  return new Promise((ok, ko) => execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 1 << 26 }, (e, _o, err) => (e ? ko(new Error(err || e.message)) : ok())))
}

const filtreEchelle = (f) => `scale=${f.largeur}:${f.hauteur}:force_original_aspect_ratio=increase,crop=${f.largeur}:${f.hauteur},setsar=1,fps=${IPS},format=yuv420p`
const sortieH264 = (duree, fichier) => ['-t', String(duree), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', fichier]

// Exécuté dans la page : anime le défilement (requestAnimationFrame, calé sur l'horloge).
// saut : un swipe d'un écran de la position actuelle, sur `duree` secondes ; sinon défilement continu.
function animerDefilement(p) {
  return new Promise((fini) => {
    const t0 = performance.now()
    const depart = window.__hermesPosition()
    const pas = () => {
      const t = (performance.now() - t0) / 1000
      if (p.saut) {
        const a = Math.min(1, t / p.duree)
        window.__hermesDefiler(depart + (a < 0.5 ? 4 * a ** 3 : 1 - (-2 * a + 2) ** 3 / 2) * p.h)
      } else window.__hermesDefiler(p.base + Math.min(t, p.duree) * p.vitesse * p.h)
      if (t >= p.duree) fini(window.__hermesPosition())
      else requestAnimationFrame(pas)
    }
    requestAnimationFrame(pas)
  })
}

// Un « swipe » : d'abord le défilement de la page ; si rien ne bouge (lecteur Shorts, fil TikTok « Pour toi »),
// un vrai geste : glissé du doigt en mobile, flèche bas au clavier sinon.
async function swipe(page, f, o, duree) {
  const avant = await page.evaluate(() => window.__hermesPosition())
  const apres = await page.evaluate(animerDefilement, { saut: true, duree, h: f.viewport.height })
  if (Math.abs(apres - avant) > 20) return 'defilement'
  const { width: l, height: h } = f.viewport
  if (o.mobile) {
    await page.touchscreen.touchStart(l / 2, h * 0.78)
    for (let i = 1; i <= 10; i++) {
      await page.touchscreen.touchMove(l / 2, h * (0.78 - (0.56 * i) / 10))
      await new Promise((r) => setTimeout(r, 16))
    }
    await page.touchscreen.touchEnd()
    return 'geste'
  }
  await page.keyboard.press('ArrowDown')
  return 'clavier'
}

async function filmerScreencast(page, f, o, sortie, tmp) {
  if (typeof page.screencast !== 'function') throw new Error('screencast indisponible')
  const brut = path.join(tmp, 'screencast.webm')
  const enreg = await page.screencast({ path: brut, fps: IPS, quality: 12 })
  const debut = Date.now()
  const attendreJusque = (s) => new Promise((r) => setTimeout(r, Math.max(0, debut + s * 1000 - Date.now())))
  if (o.saut) {
    const dureeSwipe = Math.min(0.45, o.saut * 0.6)
    const modes = new Set()
    for (let k = 1; k * o.saut < o.duree + 0.2; k++) {
      await attendreJusque(k * o.saut - dureeSwipe)
      modes.add(await swipe(page, f, o, dureeSwipe))
    }
    console.error(`  swipes : ${[...modes].join(', ')}`)
    await attendreJusque(o.duree + 0.6)
  } else {
    await page.evaluate(animerDefilement, { duree: o.duree + 0.6, vitesse: o.vitesse, h: f.viewport.height, base: Number(o.descendre) || 0 })
    await attendreJusque(o.duree + 0.6)
  }
  await enreg.stop()
  if (!fs.existsSync(brut) || fs.statSync(brut).size < 10000) throw new Error('screencast vide')
  await lancerFfmpeg(['-ss', '0.15', '-i', brut, '-vf', filtreEchelle(f), ...sortieH264(o.duree, sortie)])
}

async function filmerImages(page, f, o, sortie, tmp) {
  const total = Math.round(o.duree * IPS)
  const base = Number(o.descendre) || 0
  for (let i = 0; i < total; i++) {
    const y = base + positionDefilement(i / IPS, { hauteurEcran: f.viewport.height, vitesse: o.vitesse, saut: o.saut })
    await page.evaluate((v) => window.__hermesDefiler(v), y)
    await new Promise((r) => setTimeout(r, 25))
    await page.screenshot({ path: path.join(tmp, `i${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 })
  }
  await lancerFfmpeg(['-framerate', String(IPS), '-i', path.join(tmp, 'i%05d.jpg'), '-vf', filtreEchelle(f), ...sortieH264(o.duree, sortie)])
}

async function lancerNavigateur(puppeteer, o, { visible = false } = {}) {
  const executablePath = [chromeDuEnv(), ...CHROMES].filter(Boolean).find((c) => fs.existsSync(c))
  if (!executablePath) throw new Error('Chrome introuvable : installe Google Chrome, ou mets son chemin dans .env (CHROME_PATH=…)')
  const userDataDir = o['sans-profil'] ? await fsp.mkdtemp(path.join(os.tmpdir(), 'hermes-nav-')) : PROFIL
  await fsp.mkdir(userDataDir, { recursive: true })
  const navigateur = await puppeteer.launch({
    executablePath, userDataDir, headless: !visible, defaultViewport: visible ? null : undefined,
    args: ['--lang=fr-FR', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--mute-audio', '--disable-blink-features=AutomationControlled', '--no-first-run', '--no-default-browser-check'],
    ignoreDefaultArgs: ['--enable-automation'],
  })
  return { navigateur, jetable: o['sans-profil'] ? userDataDir : null }
}

async function connexion(puppeteer, url, o) {
  const { navigateur } = await lancerNavigateur(puppeteer, o, { visible: true })
  const [page] = await navigateur.pages()
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {})
  console.log(`Profil ${PROFIL} ouvert sur ${url}.`)
  console.log('Connecte-toi (accepte ou refuse les cookies), puis ferme la fenêtre : la session reste dans ce profil.')
  await new Promise((r) => navigateur.once('disconnected', r))
  console.log('Fenêtre fermée : connexion enregistrée.')
}

export async function capturer(url, o) {
  const { default: puppeteer } = await import('puppeteer-core')
  if (o.connexion) return connexion(puppeteer, typeof o.connexion === 'string' ? o.connexion : url, o)
  const sortie = path.resolve(o.sortie)
  const video = /\.(mp4|mov)$/i.test(sortie)
  o.duree = Number(o.defiler) || 6
  o.vitesse = Number(o.vitesse) || 0.35
  o.saut = o.saut ? Number(o.saut) || 2 : null
  const f = formatCapture(o)
  await fsp.mkdir(path.dirname(sortie), { recursive: true })
  const { navigateur, jetable } = await lancerNavigateur(puppeteer, o, { visible: Boolean(o.visible) })
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermes-capture-'))
  try {
    const page = await navigateur.newPage()
    if (o.mobile) await page.setUserAgent(UA_MOBILE)
    await page.setViewport(f.viewport)
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8' })
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 }).catch((e) => console.error(`  chargement incomplet : ${e.message}`))
    await fermerCookies(page)
    await new Promise((r) => setTimeout(r, Number(o.attendre) || 2500))
    await masquer(page, typeof o.masquer === 'string' ? o.masquer : '')
    const cible = await page.evaluate(preparerDefilement)
    const titre = await page.title()
    console.error(`  page : « ${titre} » (${page.url()}), défile : ${cible}`)
    // Le texte visible seulement (un mot « captcha » caché dans un script ne compte pas).
    const mur = detecterMur(await page.evaluate(() => document.body?.innerText?.slice(0, 20000) || ''))
    if (mur) console.error(`  ALERTE : ${mur} à l'écran. La capture est faite quand même, mais ne la monte pas : ${mur === 'mur de connexion' ? 'connecte le profil (--connexion) ou ' : ''}prends une autre page publique.`)
    o.mur = mur
    if (!video) {
      if (o.descendre) {
        await page.evaluate((v) => window.__hermesDefiler(v), Number(o.descendre))
        await new Promise((r) => setTimeout(r, 1200))
      }
      const brut = path.join(tmp, 'capture.png')
      await page.screenshot({ path: brut })
      const ext = path.extname(sortie).toLowerCase()
      await lancerFfmpeg(['-i', brut, '-vf', `scale=${f.largeur}:${f.hauteur}:force_original_aspect_ratio=increase,crop=${f.largeur}:${f.hauteur}`, ...(ext === '.jpg' || ext === '.jpeg' ? ['-q:v', '2'] : []), '-frames:v', '1', sortie])
    } else {
      const methode = o.methode === 'images' ? 'images' : 'screencast'
      try {
        if (methode === 'screencast') await filmerScreencast(page, f, o, sortie, tmp)
        else await filmerImages(page, f, o, sortie, tmp)
      } catch (e) {
        if (methode !== 'screencast') throw e
        console.error(`  screencast impossible (${e.message}) : image par image`)
        await page.evaluate((v) => window.__hermesDefiler(v), Number(o.descendre) || 0)
        await filmerImages(page, f, o, sortie, tmp)
      }
    }
    console.log(`${sortie}  ${f.largeur}x${f.hauteur}${video ? `  ${o.duree} s  ${IPS} i/s` : ''}`)
    if (o.mur) process.exitCode = 3
    return { sortie, titre, mur: o.mur }
  } finally {
    await navigateur.close().catch(() => {})
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {})
    if (jetable) await fsp.rm(jetable, { recursive: true, force: true }).catch(() => {})
  }
}

async function principal() {
  const o = options(process.argv.slice(2))
  const url = o._[0] || (typeof o.connexion === 'string' ? o.connexion : null)
  if (!url || (!o.sortie && !o.connexion)) {
    console.error('Usage : node outils/visuels/capture_web.mjs <url> --sortie x.png|x.mp4 [--mobile] [--defiler 8] [--masquer "<css>"]')
    console.error('        node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com')
    process.exit(2)
  }
  await capturer(url, o)
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  principal().catch((e) => {
    console.error(`Erreur : ${e.message}`)
    process.exit(1)
  })
}
