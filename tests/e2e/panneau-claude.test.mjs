// Le panneau Claude de droite ne se recharge jamais quand tu navigues : le même nœud DOM (et le même terminal xterm)
// reste en place d'une page à l'autre, y compris en entrant et sortant du Recorder et du Studio en plein écran.
// Sans WebSocket ici : aucune vraie session n'est lancée, les appels au terminal sont interceptés.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

process.env.HERMES_DONNEES = preparerDonnees()
const { creerApp } = await import('../../server/app.mjs')

let serveur, navigateur, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
  navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
})
after(async () => {
  await navigateur?.close()
  serveur?.closeAllConnections?.()
  serveur?.close()
})

async function ouvrir(route, { ouvert }) {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  await page.setRequestInterception(true)
  page.on('request', (r) => (r.url().includes('/api/terminal/') ? r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' }) : r.continue()))
  await page.evaluateOnNewDocument((o) => localStorage.setItem('orch.terminal.ouvert', JSON.stringify(o)), ouvert)
  await page.goto(`${base}/#${route}`, { waitUntil: 'networkidle2' })
  return page
}

// Les pages qu'on traverse : Hermes, l'atelier, le Recorder et le Studio en plein écran, puis retour.
const PARCOURS = [
  '/planning',
  '/contenu/projets',
  '/contenu/recorder/test-monteur-ia',
  '/reseaux/moi/tiktok/inspirations',
  '/contenu/studio/test-monteur-ia',
  '/reglages',
  '/contenu/recorder/test-monteur-ia',
  '/',
]

async function naviguer(page, route) {
  await page.evaluate((r) => {
    location.hash = `#${r}`
  }, route)
  await page.waitForFunction((r) => location.hash === `#${r}`, {}, route)
  // Le temps que la page se monte (et qu'un éventuel remontage du panneau se voie).
  await new Promise((r) => setTimeout(r, 450))
}

test('panneau ouvert : le même panneau et le même terminal sur toutes les pages, plein écran compris', async () => {
  const page = await ouvrir('/reseaux/moi/tiktok/inspirations', { ouvert: true })
  await page.waitForSelector('.panneau-claude:not(.replie) .xterm')
  await page.evaluate(() => {
    window.__panneau = document.querySelector('.panneau-claude')
    window.__xterm = document.querySelector('.panneau-claude .xterm')
    window.__saisie = document.querySelector('#message-claude')
    window.__saisie.value = ''
  })
  // Un brouillon tapé à Claude survit lui aussi à la navigation.
  await page.type('#message-claude', 'brouillon pour Claude')
  for (const route of PARCOURS) {
    await naviguer(page, route)
    const meme = await page.evaluate(() => ({
      panneau: document.querySelector('.panneau-claude') === window.__panneau,
      xterm: document.querySelector('.panneau-claude .xterm') === window.__xterm && document.contains(window.__xterm),
      saisie: document.querySelector('#message-claude') === window.__saisie,
      plein: document.querySelector('.coquille')?.classList.contains('plein') ?? false,
    }))
    assert.deepEqual({ ...meme, plein: undefined }, { panneau: true, xterm: true, saisie: true, plein: undefined }, `panneau remonté sur ${route}`)
    if (/recorder|studio/.test(route)) assert.ok(meme.plein, `${route} devrait être en plein écran`)
  }
  assert.equal(await page.$eval('#message-claude', (t) => t.value), 'brouillon pour Claude')
  await page.close()
})

test('panneau replié puis rouvert : le terminal est toujours là, jamais un panneau vide', async () => {
  const page = await ouvrir('/planning', { ouvert: false })
  await page.waitForSelector('.chat-flottant')
  await page.click('.chat-flottant')
  await page.waitForSelector('.panneau-claude:not(.replie) .xterm')
  await page.evaluate(() => {
    window.__xterm = document.querySelector('.panneau-claude .xterm')
  })
  await page.click('.panneau-claude [aria-label="Replier le panneau"]')
  await page.waitForSelector('.chat-flottant')
  await naviguer(page, '/contenu/recorder/test-monteur-ia')
  await naviguer(page, '/reseaux/moi/tiktok/inspirations')
  await page.click('.chat-flottant')
  await page.waitForSelector('.panneau-claude:not(.replie) .xterm')
  assert.ok(await page.evaluate(() => document.querySelector('.panneau-claude .xterm') === window.__xterm), 'le terminal a été recréé')
  await page.close()
})
