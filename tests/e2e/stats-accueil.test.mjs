// Parcours réels : l'accueil mène aux bonnes pages, et Stats > Réseaux montre chaque compte de chaque marque.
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
  await page.goto(`${base}/#${route}`, { waitUntil: 'networkidle0' })
  return page
}

test('une tâche de l’accueil ouvre la page qui la règle, jamais une page retirée', async () => {
  const page = await ouvrir('/')
  const taches = await page.$$eval('a.tache', (l) => l.map((a) => a.getAttribute('href')))
  // Un post en erreur et deux vidéos sans date : le Planning.
  assert.deepEqual(taches, ['#/planning', '#/planning'])
  // Aucun lien vers une page qui n'existe pas dans cette version (messages, commentaires, ressources).
  assert.equal(await page.$$eval('a[href*="automatisations"], a[href*="ressources"]', (l) => l.length), 0)
  // Le robot à surveiller est dit, sans lien.
  const infos = await page.$$eval('.tache.info', (l) => l.map((t) => t.textContent))
  assert.ok(infos.some((t) => /1 robot à surveiller/.test(t)), infos.join(' | '))
  await page.click('.tache[href="#/planning"]')
  await page.waitForFunction(() => document.title.startsWith('Planning'))
  await page.close()
})

test('Stats > Réseaux : un compte par ligne, filtrable par marque, et un clic ouvre sa page', async () => {
  const page = await ouvrir('/stats/reseaux')
  const lignes = () => page.$$eval('.tableau-comptes tbody tr', (l) => l.map((tr) => tr.querySelector('.compte-stats')?.textContent ?? ''))
  const toutes = await lignes()
  assert.equal(toutes.length, 6)
  assert.match(toutes[0], /^Ma marque@ma\.marque$/)
  await page.select('select[aria-label="Marque"]', 'voyage-tom')
  // Pas encore relevé : le pseudo arrivera avec les premières stats.
  assert.deepEqual(await lignes(), ['Voyage de Tompas de pseudo'])
  await page.click('.tableau-comptes tbody tr')
  await page.waitForFunction(() => location.hash === '#/reseaux/voyage-tom/youtube/stats')
  await page.close()
})
