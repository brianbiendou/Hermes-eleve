// Le chat : un bouton flottant sur toutes les pages, qui ouvre le panneau Claude Code ;
// Ctrl+K le bascule, et un bouton « … avec Claude » l'ouvre. Sans WebSocket ici : aucune vraie session n'est lancée.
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
  navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
})
after(async () => {
  await navigateur?.close()
  serveur?.close()
})

async function ouvrir(route) {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  // Les appels au terminal ne doivent pas partir pour de vrai.
  await page.setRequestInterception(true)
  page.on('request', (r) => (r.url().includes('/api/terminal/') ? r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' }) : r.continue()))
  await page.goto(`${base}/#${route}`, { waitUntil: 'networkidle2' })
  return page
}

test('le bouton Chat est sur chaque page, et ouvre puis replie le panneau', async () => {
  for (const route of ['/', '/planning', '/reglages', '/stats/reseaux', '/reseaux/moi/instagram/inspirations', '/contenu/projets']) {
    const page = await ouvrir(route)
    assert.ok(await page.$('.chat-flottant'), `pas de bouton Chat sur ${route}`)
    await page.close()
  }
  const page = await ouvrir('/')
  await page.click('.chat-flottant')
  await page.waitForSelector('.panneau-claude:not(.replie) textarea')
  assert.equal(await page.$('.chat-flottant'), null)
  await page.click('.panneau-claude [aria-label="Replier le panneau"]')
  await page.waitForSelector('.chat-flottant')
  await page.close()
})

test('Ctrl+K bascule le chat', async () => {
  const page = await ouvrir('/planning')
  await page.keyboard.down('Control')
  await page.keyboard.press('k')
  await page.keyboard.up('Control')
  await page.waitForSelector('.panneau-claude:not(.replie)')
  await page.keyboard.down('Control')
  await page.keyboard.press('k')
  await page.keyboard.up('Control')
  await page.waitForSelector('.chat-flottant')
  await page.close()
})

