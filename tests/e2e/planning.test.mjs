// Parcours réels dans le navigateur : créer un post, le glisser à une autre heure, le remettre en banque.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
const { creerApp } = await import('../../server/app.mjs')

let serveur, navigateur, page
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
  page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  await page.evaluateOnNewDocument(() => localStorage.setItem('hermes.planning.vue', '"semaine"'))
  await page.goto(`http://127.0.0.1:${serveur.address().port}/#/planning`, { waitUntil: 'networkidle0' })
})
after(async () => {
  await navigateur?.close()
  serveur?.close()
})

const lire = (id) => JSON.parse(readFileSync(path.join(dossier, 'publications', `${id}.json`), 'utf8'))

// Glisser-déposer HTML5 simulé : Chrome headless ne le fait pas à la souris.
async function glisser(selecteurSource, selecteurCible) {
  await page.evaluate((s, c) => {
    const source = document.querySelector(s)
    const cible = document.querySelector(c)
    const dt = new DataTransfer()
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
    cible.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
    cible.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  }, selecteurSource, selecteurCible)
  await page.waitForNetworkIdle()
}

test('créer un post depuis « Nouveau post » écrit son fichier', async () => {
  const avant = new Set(readdirSync(path.join(dossier, 'publications')))
  await page.locator('button.principal').click()
  await page.locator('.modale input.champ').fill('Post créé par le test')
  await page.locator('.choix-comptes .puce').click()
  await page.locator('.modale button[type=submit]').click()
  await page.waitForSelector('.modale', { hidden: true })
  const nouveaux = readdirSync(path.join(dossier, 'publications')).filter((f) => !avant.has(f))
  assert.equal(nouveaux.length, 1)
  const p = lire(nouveaux[0].replace('.json', ''))
  assert.equal(p.titre, 'Post créé par le test')
  assert.deepEqual(p.cibles.map((c) => c.compte), ['moi:instagram'])
  assert.ok(p.quand)
})

test('glisser un post sur une autre heure garde ses minutes', async () => {
  const avant = lire('p-pub3d')
  await page.evaluate(() => {
    document.querySelectorAll('.post').forEach((el) => { if (el.textContent.includes('pub 3D')) el.id = 'source-test' })
    // Rangée de 15 h, colonne d'aujourd'hui (le post est à 12 h 04 aujourd'hui) : marche quel que soit le jour.
    const cases = [...document.querySelectorAll('.case-heure')]
    const ici = cases.findIndex((c) => c.classList.contains('aujourdhui'))
    cases[ici + 15 * 7].id = 'cible-test'
  })
  await glisser('#source-test', '#cible-test')
  const apres = lire('p-pub3d')
  assert.notEqual(apres.quand, avant.quand)
  const h = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date(apres.quand))
  assert.equal(h, '15:04')
})

test('un post déjà publié ne se glisse pas', async () => {
  const deplacable = await page.evaluate(() => [...document.querySelectorAll('.post')].find((el) => el.textContent.includes('monteur vidéo IA'))?.getAttribute('draggable'))
  assert.equal(deplacable, 'false')
})

test('déposer un post sur « Banque » le retire du calendrier', async () => {
  await page.evaluate(() => {
    document.querySelectorAll('.post').forEach((el) => { if (el.textContent.includes('Blender')) el.id = 'source-banque' })
  })
  await glisser('#source-banque', '.bloc-banque')
  assert.equal(lire('p-blender').quand, null)
  const dansLaBanque = await page.evaluate(() => document.querySelector('.bloc-banque').textContent.includes('Blender'))
  assert.ok(dansLaBanque)
})
