// Bouton « Actualiser » de l'en-tête d'un réseau : un vrai relevé (ici une fausse veille), l'icône qui tourne, un message
// au lancement, le bouton occupé tant que ça tourne (même à l'ouverture de la page), puis le bilan et toute la page relue.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
// Jamais un vrai relevé réseau en test.
process.env.HERMES_VEILLE_SCRIPT = path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-veille.mjs')
const { creerApp } = await import('../../server/app.mjs')

let serveur, navigateur, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
  navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
})
after(async () => {
  // Un test qui échoue avant d'ouvrir sa porte laisserait la fausse veille attendre pour toujours : on les ouvre toutes.
  for (const ouvrir of portes) ouvrir()
  await navigateur?.close()
  serveur?.closeAllConnections?.()
  serveur?.close()
})

const bouton = '.entete-reseau button[aria-label="Actualiser"]'
const portes = []
function porte(nom) {
  const f = path.join(dossier, `porte-${nom}`)
  process.env.FAUX_VEILLE_PORTE = f
  const ouvrir = () => writeFileSync(f, '')
  portes.push(ouvrir)
  return ouvrir
}
// Les lectures que la page fait, par adresse sans paramètres.
function lectures(page) {
  const vues = []
  page.on('request', (r) => {
    if (r.method() === 'GET') vues.push(new URL(r.url()).pathname)
  })
  return (chemin) => vues.filter((v) => v === chemin).length
}

test('TikTok sans session : lancé, suivi, puis le message de connexion et la page relue', async () => {
  const ouvrir = porte('tiktok')
  process.env.FAUX_VEILLE = 'connexion'
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  const lues = lectures(page)
  await page.goto(`${base}/#/reseaux/moi/tiktok/inspirations`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.bloc-fouille')
  assert.deepEqual(await page.$eval(bouton, (b) => [b.title, b.disabled]), ['Lancer un relevé maintenant', false])
  const avant = { veille: lues('/api/reseaux/tiktok/veille'), fouille: lues('/api/reseaux/tiktok/fouille') }

  await page.click(bouton)
  await page.waitForSelector('.avis-releve.avis-en-cours')
  assert.match(await page.$eval('.toast', (t) => t.textContent), /^Relevé TikTok lancé pour Ma marque : ça prend quelques minutes/)
  assert.deepEqual(await page.$eval(bouton, (b) => [b.disabled, b.getAttribute('aria-busy'), !!b.querySelector('svg.tourne')]), [true, 'true', true])
  assert.equal(await page.$eval('.entete-droite .fraicheur', (s) => s.textContent), 'relevé en cours…')
  await page.waitForFunction(() => document.querySelector('.avis-releve.avis-en-cours small')?.textContent === '@astucesia.test : 12 vidéos lues')
  assert.match(await page.$eval('.avis-releve.avis-en-cours b', (b) => b.textContent), /^Relevé TikTok en cours, lancé /)

  ouvrir()
  await page.waitForSelector('.avis-releve.avis-connexion', { timeout: 15_000 })
  assert.equal(await page.$eval('.avis-releve.avis-connexion b', (b) => b.textContent), 'TikTok attend ta connexion')
  assert.equal(await page.$eval('.avis-releve.avis-connexion code', (c) => c.textContent), 'node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com')
  // Le message est court : l'avis sous l'en-tête porte le détail et la commande.
  assert.equal(await page.$eval('.toast', (t) => t.textContent), 'TikTok attend ta connexion : pas de nouvelles vidéos sans session. La commande à lancer une fois est en haut de la page.')
  assert.match(await page.$eval('.avis-releve.avis-connexion p', (p) => p.textContent), /^Sans session dans le Chrome de Hermes, le relevé n’a pu que remettre à jour les vidéos déjà connues \(0\/25 comptes listés, 24 remis à jour, 0 nouvelle\(s\), 1257 suivies\)\. Connecte-toi une fois/)
  assert.doesNotMatch(await page.$eval('.avis-releve', (a) => a.textContent), /[\u2013\u2014]/)
  assert.deepEqual(await page.$eval(bouton, (b) => [b.disabled, !!b.querySelector('svg.tourne')]), [false, false])
  // Pas un succès muet : la fraîcheur dit « partiel », le dernier relevé complet reste celui du fichier.
  assert.match(await page.$eval('.entete-droite .fraicheur', (s) => s.textContent), /^relevé partiel (à l’instant|il y a \d+ min)$/)
  // La veille et la fouille sont relues.
  await page.waitForNetworkIdle()
  assert.ok(lues('/api/reseaux/tiktok/veille') > avant.veille)
  assert.ok(lues('/api/reseaux/tiktok/fouille') > avant.fouille)

  // Fermer l'avis.
  await page.click('.avis-releve .avis-fermer')
  assert.equal(await page.$('.avis-releve'), null)
  await page.close()
  delete process.env.FAUX_VEILLE_PORTE
})

test('un relevé qui tourne déjà à l’ouverture est montré ; à la fin, les stats sont relues et le relevé daté de maintenant', async () => {
  const ouvrir = porte('tiktok-2')
  process.env.FAUX_VEILLE = 'ok'
  // Lancé d'ailleurs (un autre onglet) avant que la page ne s'ouvre.
  const r = await fetch(`${base}/api/reseaux/tiktok/releve`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ marque: 'moi' }) })
  assert.equal(r.status, 201)
  const page = await navigateur.newPage()
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const lues = lectures(page)
  await page.goto(`${base}/#/reseaux/moi/tiktok/stats`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.avis-releve.avis-en-cours')
  assert.deepEqual(await page.$eval(bouton, (b) => [b.disabled, !!b.querySelector('svg.tourne')]), [true, true])
  // Un second clic (par l'API) pendant qu'il tourne : le même relevé.
  const second = await fetch(`${base}/api/reseaux/tiktok/releve`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ marque: 'moi' }) })
  assert.deepEqual([second.status, (await second.json()).deja], [200, true])
  const stats = lues('/api/reseaux/tiktok/stats')

  ouvrir()
  await page.waitForFunction(() => !document.querySelector('.avis-releve'), { timeout: 15_000 })
  assert.match(await page.$eval('.toast', (t) => t.textContent), /^Relevé TikTok fini : 3 nouvelles vidéos/)
  await page.waitForFunction(() => document.querySelector('.entete-droite .fraicheur')?.textContent === 'relevé à l’instant')
  await page.waitForNetworkIdle()
  assert.ok(lues('/api/reseaux/tiktok/stats') > stats)
  // Aucun débordement sur téléphone.
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await page.close()
  delete process.env.FAUX_VEILLE_PORTE
  delete process.env.FAUX_VEILLE
})
