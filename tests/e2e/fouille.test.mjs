// « Trouvé en fouillant » (Inspirations Instagram) : les reels en français de la fouille, la niche, Refaire comme sur les
// autres cartes, « Pas pour moi », et « Suivre » un compte qui revient (ajouté seulement sur ton clic).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
// « Refaire » lance un travail en arrière-plan : jamais le vrai Claude en test.
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-claude.mjs')}"`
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
  serveur?.closeAllConnections?.()
  serveur?.close()
})

async function ouvrir(route) {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  await page.goto(`${base}/#${route}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.bloc-fouille')
  return page
}
const lire = (...s) => JSON.parse(readFileSync(path.join(dossier, 'veille', 'instagram', ...s), 'utf8'))
const liens = (page) => page.$$eval('.bloc-fouille .grille-reels .reel .reel-lien', (l) => l.map((a) => a.getAttribute('href')))
const reel = (code) => `https://www.instagram.com/reel/${code}/`

test('Trouvé en fouillant : les reels de la niche, les plus vus d’abord, avec Refaire', async () => {
  const page = await ouvrir('/reseaux/moi/instagram/inspirations')
  assert.equal(await page.$eval('.bloc-fouille h2', (h) => h.textContent), 'Trouvé en fouillant')
  // Ma niche : le reel sans sujet de la niche (un conseil de hook en général) n'y est pas ; « Tous » le montre.
  assert.deepEqual(await liens(page), ['FouIA00001', 'FouIA00002', 'FouCODE001', 'FouMOTION1', 'FouIA00003', 'FouCODE002'].map(reel))
  await page.evaluate(() => [...document.querySelectorAll('.bloc-fouille .filtres-fouille button')].find((b) => b.textContent.startsWith('Tous')).click())
  const tous = await liens(page)
  assert.equal(tous.length, 7)
  assert.equal(tous[0], reel('FouSUIVI01'))
  // Le reel de Cuisine de Léa n'est pas sur la page de Ma marque.
  assert.ok(!tous.includes(reel('FouCUIS001')))
  // Une recherche précise, puis toutes.
  await page.select('.bloc-fouille .choix-requete', '#developpeur')
  assert.deepEqual(await liens(page), ['FouCODE001', 'FouCODE002'].map(reel))
  await page.select('.bloc-fouille .choix-requete', 'toutes')
  assert.match(await page.$eval('.bloc-fouille .ligne-fouille', (p) => p.textContent), /Dernière fouille il y a .*« claude ia » \(3 gardés\)/)

  // Refaire : la même fenêtre et le même travail que les autres cartes.
  const envois = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/travaux') envois.push(JSON.parse(r.postData()))
  })
  await page.click('.bloc-fouille .grille-reels .reel:nth-child(2) .bouton.refaire')
  await page.waitForSelector('[role="dialog"].fenetre-refaire')
  await new Promise((r) => setTimeout(r, 400))
  assert.deepEqual(envois.map((e) => [e.type, e.url, e.video, e.profil]), [['remake', reel('FouIA00001'), 'FouIA00001', 'moi']])
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.fenetre-refaire'))
  await page.close()
})

test('« Pas pour moi » range un reel trouvé à part ; « Suivre » ajoute un compte qui revient, et seulement là', async () => {
  const page = await ouvrir('/reseaux/moi/instagram/inspirations')
  assert.deepEqual(await page.$$eval('.suggestions-comptes .suggestion a', (l) => l.map((a) => a.textContent)), ['@ia.facile.test', '@code.express.test'])
  assert.ok(!lire('comptes.json').comptes.some((c) => c.handle === 'ia.facile.test'))

  // (FouIA00001 a été refait au test précédent : sa carte n'a plus « Pas pour moi ».)
  await page.evaluate(() => [...document.querySelectorAll('.bloc-fouille .grille-reels .reel')].find((c) => c.querySelector('.reel-lien')?.getAttribute('href').includes('FouCODE002')).querySelector('.bouton.pas-pour-moi').click())
  await page.waitForNetworkIdle()
  assert.ok(lire('masques.json').ids.includes('FouCODE002'))
  assert.ok(!(await liens(page)).includes(reel('FouCODE002')))

  await page.evaluate(() => [...document.querySelectorAll('.suggestions-comptes .suggestion')].find((li) => li.textContent.includes('@ia.facile.test')).querySelector('button').click())
  await page.waitForFunction(() => ![...document.querySelectorAll('.suggestions-comptes .suggestion a')].some((a) => a.textContent === '@ia.facile.test'))
  assert.match(await page.$eval('.toast', (t) => t.textContent), /@ia\.facile\.test rejoint tes inspirations/)
  const ajoute = lire('comptes.json').comptes.find((c) => c.handle === 'ia.facile.test')
  assert.deepEqual([ajoute.marque, ajoute.niche], ['moi', true])
  assert.match(ajoute.note, /^Trouvé en fouillant/)
  assert.deepEqual(await page.$$eval('.suggestions-comptes .suggestion a', (l) => l.map((a) => a.textContent)), ['@code.express.test'])
  assert.ok(await page.$$eval('.compte-surveille a', (l) => l.some((a) => a.textContent === '@ia.facile.test')))
  // Aucun autre compte n'a été ajouté.
  assert.ok(!lire('comptes.json').comptes.some((c) => c.handle === 'code.express.test'))
  await page.close()
})

test('Cuisine de Léa a sa propre fouille, filtrée sur sa niche à elle ; YouTube n’a pas de bloc', async () => {
  const page = await ouvrir('/reseaux/cuisine-lea/instagram/inspirations')
  assert.deepEqual(await liens(page), [reel('FouCUIS001')])
  assert.deepEqual(await page.$$eval('.bloc-fouille .filtres-fouille .bascule button', (l) => l.map((b) => b.textContent)), ['Ma niche 1', 'Tous 1'])
  // Instagram, sans médiane : le texte d'aide le dit, et le tri par ratio n'est pas proposé.
  assert.match(await page.$eval('.bloc-fouille .bloc-tete .aide', (p) => p.textContent), /Pas de médiane ici/)
  assert.ok(!(await page.$$eval('.bloc-fouille .tri-fouille option', (l) => l.map((o) => o.value))).includes('ratio'))
  await page.evaluate(() => { window.location.hash = '/reseaux/voyage-tom/youtube/inspirations' })
  await page.waitForFunction(() => document.querySelector('.tete-inspirations h2')?.textContent === 'Inspirations YouTube')
  assert.equal(await page.$$eval('.bloc-fouille', (l) => l.length), 0)
  await page.close()
})

test('TikTok a aussi sa fouille : des vidéos, la pastille du ratio quand la médiane est connue, des comptes avec leur médiane', async () => {
  const page = await ouvrir('/reseaux/moi/tiktok/inspirations')
  const video = (id, compte) => `https://www.tiktok.com/@${compte}/video/${id}`
  assert.deepEqual(await liens(page), [
    video('7590000000000000101', 'ia.express.test'), video('7590000000000000102', 'ia.express.test'),
    video('7590000000000000201', 'dev.minute.test'), video('7590000000000000301', 'motion.lab.test'),
  ])
  const pastilles = await page.$$eval('.bloc-fouille .grille-reels .reel', (l) => l.map((c) => c.querySelector('.reel-pastille')?.textContent ?? null))
  assert.deepEqual(pastilles, ['16,9× la médiane', '4× la médiane', '1,1× la médiane', null])
  const aide = await page.$eval('.bloc-fouille .bloc-tete .aide', (p) => p.textContent)
  assert.match(aide, /^Des vidéos en français .* trouvées par les recherches/)
  assert.match(aide, /la pastille dit combien de fois la médiane de son compte la vidéo fait/i)
  assert.doesNotMatch(aide, /reels|Pas de médiane ici/)
  assert.match(await page.$eval('.bloc-fouille .ligne-fouille', (p) => p.textContent), /« claude ia » \(2 gardées\)/)
  // Meilleur ratio : la vidéo sans médiane passe en dernier.
  await page.select('.bloc-fouille .tri-fouille', 'ratio')
  assert.equal((await liens(page)).at(-1), video('7590000000000000301', 'motion.lab.test'))
  // Les comptes qui reviennent, sobrement : vidéos trouvées et meilleur ratio, puis abonnés, médiane et recherches.
  const comptes = await page.$$eval('.suggestions-comptes .suggestion', (l) => l.map((li) => [li.querySelector('a').textContent, li.querySelector('.suggestion-qui small')?.textContent ?? null, ...[...li.querySelectorAll('.suggestion-chiffres small')].map((s) => s.textContent)]))
  assert.deepEqual(comptes, [
    ['@ia.express.test', 'IA Express', '2 vidéos trouvées, jusqu’à 880 k vues, ×16,9 sa médiane', '184 k abonnés · médiane 52 k · « claude ia », « #ia »'],
    ['@dev.minute.test', 'Dev Minute', '2 vidéos trouvées, jusqu’à 156 k vues', '« #developpeur »'],
  ])
  // Aucun message de connexion Instagram sur TikTok.
  assert.doesNotMatch(await page.$eval('.bloc-fouille', (s) => s.textContent), /instagram/i)
  await page.close()
})
