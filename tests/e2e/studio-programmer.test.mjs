// Parcours réels dans le Studio, avec un faux Claude : programmer une version (réseaux, jour, heure proposée,
// avancement, résultat), et une heure de nuit refusée.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-claude-programmer.mjs')}"`
process.env.FAUX_DELAI = '150'
const { creerApp } = await import('../../server/app.mjs')

// Une vraie petite vidéo v1 pour le projet de test, comme si Claude l'avait livrée.
const versions = path.join(process.env.HERMES_CONTENU, 'projets', 'test-monteur-ia', 'versions')
mkdirSync(versions, { recursive: true })
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:d=2:r=30', '-pix_fmt', 'yuv420p', path.join(versions, 'v1.mp4')])

let serveur, navigateur, page, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
  navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
  page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  await page.goto(`${base}/#/contenu/studio/test-monteur-ia`, { waitUntil: 'networkidle0' })
})
after(async () => {
  await navigateur?.close()
  serveur?.close()
})

const cliquerTexte = (selecteur, texte) =>
  page.evaluate((s, t) => {
    const b = [...document.querySelectorAll(s)].find((x) => x.textContent.includes(t))
    if (!b) throw new Error(`Introuvable : ${t}`)
    b.click()
  }, selecteur, texte)
const texteFenetre = () => page.$eval('[role=dialog]', (d) => d.textContent)

test('Programmer : réseaux cochés, « Je choisis », une heure proposée, puis le résultat', async () => {
  await page.waitForSelector('.st-entete')
  await cliquerTexte('.st-serre button', 'Programmer')
  await page.waitForSelector('[role=dialog][aria-modal=true] .fp-reseau')
  // Ma marque : Instagram et TikTok seulement, pas de YouTube Shorts.
  const coches = await page.$$eval('.fp-reseau input', (l) => l.map((i) => i.checked))
  assert.deepEqual(coches, [true, true])
  assert.ok(!(await texteFenetre()).includes('YouTube'))
  assert.match(await texteFenetre(), /Part tout seul/)
  // Instagram décoché.
  await page.evaluate(() => [...document.querySelectorAll('.fp-reseau')].find((l) => l.textContent.includes('Instagram')).querySelector('input').click())
  await cliquerTexte('.fp-mode', 'Je choisis')
  // Un mardi de 2030 : des heures libres à coup sûr.
  await page.$eval('.fp-jour', (i) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '2030-01-08')
    i.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForFunction(() => document.querySelectorAll('.fp-heure').length > 0)
  const heures = await page.$$eval('.fp-heure', (l) => l.map((b) => b.textContent))
  assert.ok(heures.every((h) => /^1[2-3]h|^(18|19|20)h/.test(h)), heures.join(' '))
  await page.click('.fp-heure')
  assert.match(await texteFenetre(), /Sortie le mardi 8 janvier à/)
  await cliquerTexte('.fs-pied button', 'Programmer')
  await page.waitForFunction(() => /Programmé le mardi 8 janvier à \d+h\d{2} sur TikTok\./.test(document.querySelector('[role=dialog]')?.textContent ?? ''), { timeout: 15000 })
  assert.match(await texteFenetre(), /Voir le Planning/)
  await page.keyboard.press('Escape')
  await page.waitForSelector('[role=dialog]', { hidden: true })
})

test('Programmer : une heure de nuit tapée à la main est refusée', async () => {
  await cliquerTexte('.st-serre button', 'Programmer')
  await page.waitForSelector('[role=dialog] .fp-mode')
  await cliquerTexte('.fp-mode', 'Je choisis')
  await page.$eval('.fp-libre input', (i) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '23:12')
    i.dispatchEvent(new Event('input', { bubbles: true }))
  })
  assert.match(await texteFenetre(), /Pas entre 22h30 et 7h30/)
  assert.equal(await page.$eval('.fs-pied .principal', (b) => b.disabled), true)
  await page.keyboard.press('Escape')
  await page.waitForSelector('[role=dialog]', { hidden: true })
})
