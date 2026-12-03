// Parcours réel de l'onglet Dernières vidéos : le fil de la plus récente à la plus ancienne, flops compris,
// le filtre par compte, la date du dernier relevé, et les mêmes actions Masquer et Refaire que les Inspirations.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
// « Refaire » lance un travail en arrière-plan : jamais le vrai Claude en test.
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-claude.mjs')}"`

// Un flop tout frais (bien sous la médiane de son compte) et la date du dernier relevé de chaque compte.
const fichierPubs = path.join(dossier, 'veille', 'tiktok', 'publications.json')
const pubs = JSON.parse(readFileSync(fichierPubs, 'utf8'))
pubs.publications.push({ id: 'tt-flop', compte: 'astucesia.test', url: 'https://www.tiktok.com/@astucesia.test/video/77', legende: 'Celle-ci n’a pas pris', vues: 3000, likes: 40, commentaires: 2, partages: 1, duree: 25, date: new Date(Date.now() - 5 * 3600e3).toISOString() })
writeFileSync(fichierPubs, JSON.stringify(pubs))
const fichierComptes = path.join(dossier, 'veille', 'tiktok', 'comptes.json')
const comptes = JSON.parse(readFileSync(fichierComptes, 'utf8'))
const releve = new Date(Date.now() - 2 * 3600e3).toISOString()
comptes.comptes = comptes.comptes.map((c) => ({ ...c, releveLe: releve }))
writeFileSync(fichierComptes, JSON.stringify(comptes))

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

const liens = (page) => page.$$eval('.bloc-dernieres .grille-reels .reel', (l) => l.map((c) => c.querySelector('.reel-lien')?.href ?? null))

test('le fil des dernières vidéos : la plus récente d’abord, flops compris, avec la date du relevé', async () => {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  await page.goto(`${base}/#/reseaux/moi/tiktok/dernieres`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.bloc-dernieres .reel')
  assert.equal(await page.$eval('.onglets-reseau a[aria-current="page"]', (a) => a.textContent), 'Dernières vidéos')
  assert.equal(await page.$eval('.tete-inspirations h2', (h) => h.textContent), 'Dernières vidéos TikTok')

  const api = await page.evaluate(() => fetch('/api/reseaux/tiktok/dernieres?marque=moi').then((r) => r.json()))
  // Toutes les vidéos de Ma marque (pas celles de Cuisine de Léa), la plus récente d'abord.
  const attendu = api.publications.filter((p) => !p.masque).map((p) => p.url)
  assert.ok(api.publications.every((p) => p.compte !== 'tendances.test'))
  assert.deepEqual(await liens(page), attendu.slice(0, 24))
  // Le flop du jour est en tête, avec sa pastille sous 1× la médiane.
  const premiere = await page.$eval('.bloc-dernieres .reel', (c) => ({ lien: c.querySelector('.reel-lien')?.href, pastille: c.querySelector('.reel-pastille')?.textContent ?? '' }))
  assert.equal(premiere.lien, 'https://www.tiktok.com/@astucesia.test/video/77')
  const ratio = Number(premiere.pastille.replace(/[^\d,]/g, '').replace(',', '.'))
  assert.ok(ratio < 1, premiere.pastille)
  // Le dernier relevé : il y a 2 h, et le prochain passage.
  const kpi = await page.$$eval('.kpi', (l) => l.map((k) => k.textContent))
  assert.ok(kpi.some((t) => /Dernier relevé2 h.*prochain (aujourd’hui|demain) à (8|17) h/.test(t)), kpi.join(' | '))
  await page.close()
})

test('filtrer par compte, masquer, puis Refaire comme dans les Inspirations', async () => {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  const envois = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/travaux$/.test(r.url())) envois.push(JSON.parse(r.postData()))
  })
  await page.goto(`${base}/#/reseaux/moi/tiktok/dernieres`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.bloc-dernieres .reel')

  await page.select('.bloc-dernieres select.choix-compte', 'psy.test')
  await page.waitForFunction(() => document.querySelectorAll('.bloc-dernieres .reel').length === 2)
  const qui = await page.$$eval('.bloc-dernieres .reel .reel-qui', (l) => l.map((x) => x.textContent))
  assert.ok(qui.every((t) => t.startsWith('@psy.test')))
  assert.match(await page.$eval('.ligne-compte', (p) => p.textContent), /@psy\.test.*relevé il y a 2 h/)

  // Mettre de côté (« Pas pour moi », ou l'ancien bouton Masquer) : le même appel que les Inspirations, écrit à part dans masques.json.
  await page.click('.bloc-dernieres .reel .pas-pour-moi:not(.remettre), .bloc-dernieres .reel .outil[aria-label="Masquer"]')
  await page.waitForFunction(() => document.querySelectorAll('.bloc-dernieres .reel').length === 1)
  const masques = JSON.parse(readFileSync(path.join(dossier, 'veille', 'tiktok', 'masques.json'), 'utf8')).ids
  assert.deepEqual(masques, ['tt-p1'])
  await page.evaluate(() => [...document.querySelectorAll('.bloc-dernieres .filtres button')].find((b) => b.textContent.startsWith('Mises de côté'))?.click())
  await page.waitForSelector('.bloc-dernieres .reel.masque')

  // Refaire : la fenêtre s'ouvre et lance /remake de cette vidéo pour ce profil.
  await page.evaluate(() => [...document.querySelectorAll('.bloc-dernieres .filtres button')].find((b) => b.textContent.startsWith('Affichées'))?.click())
  await page.waitForFunction(() => document.querySelectorAll('.bloc-dernieres .reel:not(.masque)').length === 1)
  await page.click('.bloc-dernieres .reel .bouton.refaire')
  await page.waitForSelector('[role="dialog"].fenetre-refaire')
  await page.waitForFunction(() => document.querySelector('.fenetre-refaire .avancement, .fenetre-refaire .refaire-script'))
  assert.deepEqual(envois, [{ type: 'remake', url: 'https://www.tiktok.com/@psy.test/video/2', profil: 'moi', video: 'tt-p2' }])
  await page.keyboard.press('Escape')
  await page.close()
})

test('une marque sans compte suivi sur ce réseau le dit, sans erreur', async () => {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  // Voyage de Tom ne suit encore aucune chaîne YouTube dans ces données.
  await page.goto(`${base}/#/reseaux/voyage-tom/youtube/dernieres`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.bloc-dernieres .vide')
  assert.match(await page.$eval('.bloc-dernieres .vide', (v) => v.textContent), /Tu ne suis encore aucun compte YouTube pour cette marque/)
  assert.equal(await page.$eval('.bloc-dernieres .vide a', (a) => a.getAttribute('href')), '#/reseaux/voyage-tom/youtube/inspirations')
  // Rien ne déborde à l'horizontale sur téléphone.
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await page.close()
})
