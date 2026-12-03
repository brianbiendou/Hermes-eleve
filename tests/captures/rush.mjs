// Captures bureau et téléphone de « Voir le rush » (Studio), sur le vrai serveur et des données éphémères :
// la galerie, l'en-tête du Studio, le panneau (timeline, lecture, sélection et retraits, onglet Texte, demande à l'IA,
// aperçu prêt, rendu en cours) et une vidéo dont le montage n'est plus sur le PC.
// node tests/captures/rush.mjs <dossier de sortie>
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'
import { ecrireApercu, ecrireProjetRush, videoDeTest } from '../ephemeres/rush.mjs'

const sortie = path.resolve(process.argv[2] ?? 'captures/rush')
mkdirSync(sortie, { recursive: true })
const racine = path.resolve(import.meta.dirname, '..', '..')
const ephemeres = path.resolve(import.meta.dirname, '..', 'ephemeres')

process.env.HERMES_DONNEES = preparerDonnees()
process.env.HERMES_ATELIERS_VIDEO = '[]'
process.env.HERMES_ARCHIVES = path.join(process.env.HERMES_DONNEES, '_archives')
process.env.HERMES_TIMELINE_CMD = JSON.stringify([process.execPath, path.join(ephemeres, 'faux-timeline.mjs')])
process.env.HERMES_RERENDRE_CMD = JSON.stringify([process.execPath, path.join(ephemeres, 'faux-rerendre.mjs')])
// Le faux rendu attend cette porte : il reste « en cours » le temps de la capture.
const porte = path.join(process.env.HERMES_DONNEES, 'porte-rendu')
process.env.FAUX_RENDU_PORTE = porte

// La vraie vidéo de « Claude trouve le viral », réduite une fois pour toutes (sinon une mire).
const cache = path.join(os.tmpdir(), 'hermes-captures-rush')
const reelle = path.join(racine, 'contenu', 'projets', 'claude-trouve-le-viral', 'versions', 'v1.mp4')
const video = videoDeTest(path.join(cache, existsSync(reelle) ? 'viral-540.mp4' : 'mire.mp4'), { reelle })
const musiqueReelle = path.join(racine, 'contenu', 'projets', 'claude-trouve-le-viral', 'montage', 'v1', 'musique-boucle.wav')
const contenu = process.env.HERMES_CONTENU
const SLUG = 'claude-trouve-le-viral'
const dossier = ecrireProjetRush(contenu, SLUG, { video, musique: existsSync(musiqueReelle) ? musiqueReelle : null })
ecrireProjetRush(contenu, 'claude-a-sorti-les-mods', { video, titre: 'Claude a sorti les mods', montage: false })

const { creerApp } = await import('../../server/app.mjs')
const serveur = creerApp().listen(0, '127.0.0.1')
await new Promise((r) => serveur.once('listening', r))
const base = `http://127.0.0.1:${serveur.address().port}`

const formats = {
  bureau: { width: 1600, height: 1000, deviceScaleFactor: 1 },
  telephone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}
const navigateur = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
let debordements = 0
let n = 0

async function photo(page, nom, format) {
  const largeur = await page.evaluate(() => document.documentElement.scrollWidth)
  if (largeur > formats[format].width) {
    debordements++
    console.error(`DÉBORDEMENT ${nom} ${format} : ${largeur}px`)
  }
  const fichier = path.join(sortie, `${String(++n).padStart(2, '0')}-${nom}-${format}.png`)
  await page.screenshot({ path: fichier })
  console.log(fichier)
}
const cliquer = (page, selecteur, texte) =>
  page.evaluate((s, t) => {
    const b = [...document.querySelectorAll(s)].find((x) => !t || x.textContent.includes(t))
    if (!b) throw new Error(`Introuvable : ${s} ${t ?? ''}`)
    b.click()
  }, selecteur, texte ?? null)
const cliquerElement = (page, id, maj = false) =>
  page.evaluate((i, m) => document.querySelector(`.rush-el[data-id="${i}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: m })), id, maj)
// Va à un instant par la timeline (comme un clic sur la règle) et attend l'image.
async function allerA(page, t) {
  await page.evaluate(async (s) => {
    const v = document.querySelector('.rush-ecran video')
    v.pause()
    v.currentTime = s
    await new Promise((r) => (v.readyState >= 2 && !v.seeking ? r() : v.addEventListener('seeked', r, { once: true })))
  }, t)
  await pause(250)
}
async function ouvrirDepuisStudio(page) {
  await page.goto(`${base}/#/contenu/studio/${SLUG}`, { waitUntil: 'networkidle2' })
  await page.waitForSelector('.st-entete')
  await cliquer(page, '.st-serre button', 'Rush')
  await page.waitForSelector('.rush .rush-timeline')
  // Les vignettes de la piste Vidéo sont toutes décodées.
  await page.waitForFunction(() => {
    const p = document.querySelector('.rush-pellicule')
    return p && p.children.length > 0 && [...p.children].every((c) => c.tagName === 'IMG')
  }, { timeout: 60000 })
}
async function scrollerCorps(page, versLeBas) {
  await page.evaluate((bas) => {
    const c = document.querySelector('.rush-corps')
    if (c) c.scrollTop = bas ? c.scrollHeight : 0
  }, versLeBas)
  await pause(200)
}

try {
  for (const [format, viewport] of Object.entries(formats)) {
    const tel = format === 'telephone'
    // Chaque format repart d'un montage sans retrait ni aperçu.
    for (const f of [['montage', 'retraits.json'], ['montage', 'rendus', 'apercu.mp4']]) rmSync(path.join(dossier, ...f), { force: true })
    const page = await navigateur.newPage()
    await page.setViewport(viewport)
    await page.evaluateOnNewDocument(() => localStorage.setItem('orch.rush.onglet', JSON.stringify('actions')))

    // 1. La galerie : chaque vidéo montée a son « Voir le rush ».
    await page.goto(`${base}/#/contenu/studio`, { waitUntil: 'networkidle2' })
    await page.waitForSelector('.tv-carte')
    await page.evaluate(() => document.querySelector('.tv').scrollIntoView({ block: 'start' }))
    await pause(800)
    await photo(page, 'galerie', format)

    // 2. L'en-tête du Studio, avec le bouton.
    await page.goto(`${base}/#/contenu/studio/${SLUG}`, { waitUntil: 'networkidle2' })
    await page.waitForSelector('.st-entete')
    await pause(600)
    await photo(page, 'studio-entete', format)

    // 3. Le panneau ouvert, à 0,7 s : l'action « VIRALE » surlignée, la tête de lecture sur la règle.
    await ouvrirDepuisStudio(page)
    await allerA(page, 0.7)
    await photo(page, 'panneau', format)
    if (tel) {
      await scrollerCorps(page, true)
      await photo(page, 'panneau-timeline', format)
      await scrollerCorps(page, false)
    }

    // 4. En lecture : la tête avance, l'action en cours suit (ici « Ding doux sur trois fois »).
    await allerA(page, 15.4)
    await cliquer(page, '.rush-commandes button')
    await pause(900)
    await cliquer(page, '.rush-commandes button')
    await pause(300)
    await photo(page, 'lecture', format)

    // 5. Deux éléments choisis (clic puis Maj+clic) et retirés : barrés, le compteur et le résumé suivent.
    await cliquerElement(page, 'motion-5')
    await cliquerElement(page, 'bruit-3', true)
    await cliquer(page, '.rush-selection button', 'Retirer')
    await cliquerElement(page, 'texte-5')
    await pause(700)
    if (tel) await scrollerCorps(page, true)
    await photo(page, 'retraits', format)
    if (tel) await scrollerCorps(page, false)

    // 6. L'onglet Texte : un passage choisi (clic puis Maj+clic) et retiré, barré.
    await cliquer(page, '.rush-onglets button', 'Texte')
    await page.waitForSelector('.rush-mot')
    await page.evaluate(() => {
      const mot = (k) => document.querySelector(`.rush-mot[data-k="${k}"]`)
      mot(13).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      mot(26).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, shiftKey: true }))
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    await cliquer(page, '.rush-selection button', 'Retirer')
    await page.evaluate(() => {
      const mot = document.querySelector('.rush-mot[data-k="42"]')
      mot.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    await pause(700)
    await photo(page, 'texte', format)

    // 7. Demander à l'IA, sur la sélection.
    await cliquerElement(page, 'motion-3')
    await cliquer(page, '.rush-rendus button', 'Demander')
    await page.waitForSelector('#rush-consigne')
    await page.type('#rush-consigne', 'Fais apparaître la commande /remake dès « qu’il lui faut », pas une seconde après.')
    if (tel) await scrollerCorps(page, true)
    await pause(300)
    await photo(page, 'demande-ia', format)
    await cliquer(page, '.rush-ia button', 'Annuler')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.waitForSelector('.rush', { hidden: true })

    // 8. Un aperçu rendu après ces retraits : la bascule Avant / Aperçu dans le lecteur.
    await pause(500)
    ecrireApercu(dossier, video)
    await ouvrirDepuisStudio(page)
    await cliquer(page, '.rush-bascule button', 'Aperçu')
    await page.waitForFunction(() => document.querySelector('.rush-ecran video')?.readyState >= 2)
    await allerA(page, 4.6)
    await photo(page, 'apercu', format)

    // 9. Aperçu rapide relancé : l'avancement du rendu (le faux rendu attend sa porte).
    await cliquer(page, '.rush-rendus button', 'Aperçu rapide')
    await page.waitForSelector('.rush-suivi .avancement-etape')
    await pause(1500)
    if (tel) await scrollerCorps(page, true)
    await photo(page, 'rendu-en-cours', format)
    writeFileSync(porte, '')
    await page.waitForFunction(() => /Fait en/.test(document.querySelector('.rush-suivi')?.textContent ?? ''), { timeout: 20000 })
    await page.keyboard.press('Escape')
    await page.waitForSelector('.rush', { hidden: true })
    // Pour le téléphone, un nouveau rendu attendra de nouveau.
    rmSync(porte, { force: true })

    // 10. Une vidéo programmée : son montage n'est plus sur le PC, le panneau l'explique.
    await page.goto(`${base}/#/contenu/studio`, { waitUntil: 'networkidle2' })
    await page.waitForSelector('.tv-carte')
    await page.evaluate(() => {
      const carte = [...document.querySelectorAll('.tv-carte')].find((c) => c.textContent.includes('Claude a sorti les mods'))
      carte.querySelector('.tv-rush').click()
    })
    await page.waitForSelector('.rush-indispo')
    await pause(300)
    await photo(page, 'montage-supprime', format)
    await page.close()
  }
} finally {
  writeFileSync(porte, '')
  await navigateur.close()
  serveur.closeAllConnections?.()
  serveur.close()
}
process.exit(debordements ? 1 : 0)
