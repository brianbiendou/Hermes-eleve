// « Voir le rush » dans le Studio, sur le vrai serveur : pistes et actions, saut dans la vidéo et lecture qui surligne
// l'action en cours, sélection (clic, Maj+clic) et retraits rangés sur le disque, onglet Texte, aperçu rapide avec son
// avancement puis la bascule Avant / Aperçu, demande à l'IA, et une vidéo dont le montage n'est plus sur le PC.
// Faux timeline.py, faux rendu et faux Claude : rien de lourd ne part.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'
import { ecrireProjetRush, videoDeTest } from '../ephemeres/rush.mjs'

const ephemeres = path.resolve(import.meta.dirname, '..', 'ephemeres')
process.env.HERMES_DONNEES = preparerDonnees()
process.env.HERMES_ATELIERS_VIDEO = '[]'
process.env.HERMES_ARCHIVES = path.join(process.env.HERMES_DONNEES, '_archives')
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${path.join(ephemeres, 'faux-claude.mjs')}"`
process.env.HERMES_TIMELINE_CMD = JSON.stringify([process.execPath, path.join(ephemeres, 'faux-timeline.mjs')])
process.env.HERMES_RERENDRE_CMD = JSON.stringify([process.execPath, path.join(ephemeres, 'faux-rerendre.mjs')])
const porte = path.join(process.env.HERMES_DONNEES, 'porte-rendu')
process.env.FAUX_RENDU_PORTE = porte
const { creerApp } = await import('../../server/app.mjs')

const SLUG = 'rush-e2e'
const contenu = process.env.HERMES_CONTENU
const video = videoDeTest(path.join(process.env.HERMES_DONNEES, 'mire.mp4'))
const dossier = ecrireProjetRush(contenu, SLUG, { video })
ecrireProjetRush(contenu, 'rush-programme', { video, titre: 'Vidéo déjà programmée', montage: false })
const retraitsDisque = () => {
  const f = path.join(dossier, 'montage', 'retraits.json')
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { elements: [], mots: [] }
}

let serveur, navigateur, page, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
  navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
  page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
})
after(async () => {
  writeFileSync(porte, '')
  await navigateur?.close()
  serveur?.close()
})

const cliquer = (selecteur, texte) =>
  page.evaluate((s, t) => {
    const b = [...document.querySelectorAll(s)].find((x) => !t || x.textContent.includes(t))
    if (!b) throw new Error(`Introuvable : ${s} ${t ?? ''}`)
    b.click()
  }, selecteur, texte ?? null)
const cliquerElement = (id, maj = false) =>
  page.evaluate((i, m) => document.querySelector(`.rush-el[data-id="${i}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: m })), id, maj)
const choisirMot = (k, maj = false) =>
  page.evaluate((i, m) => {
    document.querySelector(`.rush-mot[data-k="${i}"]`).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, shiftKey: m }))
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  }, k, maj)
const temps = () => page.$eval('.rush-ecran video', (v) => v.currentTime)
const attendreDisque = async (f, message) => {
  for (let i = 0; i < 60; i++) {
    if (f(retraitsDisque())) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail(`${message} : ${JSON.stringify(retraitsDisque())}`)
}
const memes = (a, b) => assert.deepEqual([...a].sort(), [...b].sort())

test('Studio > Voir le rush : les cinq pistes, les actions, un clic fait sauter la vidéo, la lecture surligne l’action en cours', async () => {
  await page.goto(`${base}/#/contenu/studio/${SLUG}`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.st-entete')
  await cliquer('.st-serre button', 'Rush')
  await page.waitForSelector('.rush[role=dialog][aria-modal=true] .rush-timeline')
  assert.deepEqual(await page.$$eval('.rush-tl-nom', (l) => l.map((x) => x.textContent.trim())), ['Vidéo', 'Motion', 'Texte', 'Bruits', 'Musique'])
  assert.equal(await page.$$eval('.rush-action', (l) => l.length), 14)
  assert.equal(await page.$$eval('.rush-el', (l) => l.length), 13 + 9 + 10 + 5 + 1)
  assert.match(await page.$eval('.rush-pied', (p) => p.textContent), /13 plans, 9 animations, 10 textes, 5 bruits, 1 musique, 14 actions\. Toi, tu n’as touché à rien\./)
  await page.waitForFunction(() => document.querySelector('.rush-ecran video')?.readyState >= 1)

  // Une action : la vidéo y saute, l'action est surlignée, son élément est choisi et allumé dans la timeline.
  await cliquer('.rush-action', '/remake')
  await page.waitForFunction(() => Math.abs(document.querySelector('.rush-ecran video').currentTime - 7.6) < 0.05)
  await page.waitForFunction(() => document.querySelector('.rush-action.active')?.textContent.includes('/remake'))
  assert.equal(await page.$eval('.rush-el[data-id="motion-3"]', (b) => b.getAttribute('aria-pressed') === 'true' && b.classList.contains('actif')), true)
  const gauche = await page.$eval('.rush-tete-lecture', (t) => parseFloat(t.style.left))
  assert.ok(Math.abs(gauche - (7.6 / 29.83) * 100) < 0.5, `tête de lecture à ${gauche} %`)

  // Un élément de la timeline : même chose.
  await cliquerElement('bruit-3')
  await page.waitForFunction(() => Math.abs(document.querySelector('.rush-ecran video').currentTime - 15.82) < 0.05)
  await page.waitForFunction(() => document.querySelector('.rush-action.active')?.textContent.includes('Ding doux'))

  // Lecture : le temps avance, l'action en cours suit (« Aligne les inspirations » à 17,2 s).
  await cliquerElement('motion-5')
  await page.waitForFunction(() => Math.abs(document.querySelector('.rush-ecran video').currentTime - 14.26) < 0.05)
  await page.evaluate(() => (document.querySelector('.rush-ecran video').currentTime = 16.9))
  await cliquer('.rush-commandes button')
  await page.waitForFunction(() => document.querySelector('.rush-action.active')?.textContent.includes('Aligne les inspirations'), { timeout: 5000 })
  assert.ok((await temps()) > 17.2)
  await cliquer('.rush-commandes button')
  assert.equal(await page.$eval('.rush-ecran video', (v) => v.paused), true)
})

test('Retraits : clic puis Maj+clic, Retirer barre les éléments, Remettre les rend, un élément fixe dit pourquoi ; tout est rangé sur le disque', async () => {
  await cliquerElement('motion-5')
  await cliquerElement('bruit-3', true)
  assert.deepEqual(await page.$$eval('.rush-el[aria-pressed=true]', (l) => l.map((b) => b.dataset.id)), ['motion-5', 'bruit-3'])
  assert.match(await page.$eval('.rush-choix', (s) => s.textContent), /2 éléments choisis/)
  await cliquer('.rush-selection button', 'Retirer')
  assert.deepEqual(await page.$$eval('.rush-el.retire', (l) => l.map((b) => b.dataset.id)), ['motion-5', 'bruit-3'])
  assert.match(await page.$eval('.rush-compteur', (s) => s.textContent), /2 éléments retirés/)
  // L'action de l'élément retiré est barrée aussi.
  assert.equal(await page.$eval('.rush-action.retire', (b) => b.textContent.includes('Trace les barres')), true)
  await attendreDisque((r) => r.elements.length === 2, 'Les retraits ne sont pas sur le disque')
  memes(retraitsDisque().elements, ['motion-5', 'bruit-3'])
  assert.match(await page.$eval('.rush-pied', (p) => p.textContent), /Tu retires 2 éléments : lance l’aperçu/)

  // Remettre le bruitage seulement.
  await cliquerElement('bruit-3')
  await cliquer('.rush-selection button', 'Remettre')
  await attendreDisque((r) => r.elements.length === 1, 'Le bruitage n’a pas été remis')
  assert.deepEqual(retraitsDisque().elements, ['motion-5'])
  assert.equal(await page.$eval('.rush-el[data-id="bruit-3"]', (b) => b.classList.contains('retire')), false)

  // La musique ne se retire pas : sa raison au survol, et Retirer le dit sans rien changer.
  assert.match(await page.$eval('.rush-el[data-id="musique-1"]', (b) => b.title), /Ne peut pas être retiré : Ta musique de fond/)
  await cliquerElement('musique-1')
  assert.match(await page.$eval('.rush-choix', (s) => s.textContent), /1 ne se retire pas/)
  await cliquer('.rush-selection button', 'Retirer')
  await page.waitForFunction(() => /ne peut pas être retiré/.test(document.querySelector('.toast')?.textContent ?? ''))
  assert.equal(await page.$eval('.rush-el[data-id="musique-1"]', (b) => b.classList.contains('retire')), false)

  // Échap vide d'abord la sélection, le panneau reste ouvert.
  await page.keyboard.press('Escape')
  assert.equal(await page.$$eval('.rush-el[aria-pressed=true]', (l) => l.length), 0)
  assert.ok(await page.$('.rush'))
})

test('Onglet Texte : clic puis Maj+clic choisit un passage, Retirer le barre, un mot se remet', async () => {
  await cliquer('.rush-onglets button', 'Texte')
  await page.waitForSelector('.rush-mot')
  await choisirMot(13)
  await choisirMot(26, true)
  assert.equal(await page.$$eval('.rush-mot.choisi', (l) => l.length), 14)
  assert.match(await page.$eval('.rush-choix', (s) => s.textContent), /14 mots choisis/)
  await cliquer('.rush-selection button', 'Retirer')
  assert.equal(await page.$$eval('.rush-mot.retire', (l) => l.length), 14)
  await attendreDisque((r) => r.mots.length === 14, 'Les mots retirés ne sont pas sur le disque')
  assert.deepEqual(retraitsDisque().mots, Array.from({ length: 14 }, (_, k) => 13 + k))
  // Un clic sur un mot va à son instant.
  await choisirMot(20)
  await page.waitForFunction(() => Math.abs(document.querySelector('.rush-ecran video').currentTime - 5.66) < 0.05)
  await cliquer('.rush-selection button', 'Remettre')
  await attendreDisque((r) => r.mots.length === 13, 'Le mot n’a pas été remis')
  assert.equal(retraitsDisque().mots.includes(20), false)
  assert.match(await page.$eval('.rush-compteur', (s) => s.textContent), /1 élément et 13 mots retirés/)
  await cliquer('.rush-onglets button', 'Actions')
})

test('Aperçu rapide : l’avancement du rendu, les retraits figés pendant ce temps, puis la bascule Avant / Aperçu', async () => {
  await cliquer('.rush-rendus button', 'Aperçu rapide')
  // Les étapes annoncées par le rendu se cochent (la deuxième attend la porte du faux rendu).
  await page.waitForFunction(() => document.querySelectorAll('.rush-suivi .avancement-etape.fait').length >= 1, { timeout: 10000 })
  assert.match(await page.$eval('.rush-suivi h3', (h) => h.textContent), /Aperçu sans tes retraits/)
  assert.match(await page.$eval('.rush-suivi', (s) => s.textContent), /travaille depuis/)
  assert.equal(await page.$eval('.rush-rendus button:not(.fantome)', (b) => b.disabled), true)
  await cliquerElement('texte-3')
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.rush-selection button')].find((b) => b.textContent.includes('Retirer')).disabled), true)
  writeFileSync(porte, '')
  // Fini : l'aperçu s'affiche tout seul, la timeline s'efface (ses temps sont ceux d'avant).
  await page.waitForSelector('.rush-bascule', { timeout: 15000 })
  await page.waitForFunction(() => document.querySelector('.rush-bascule button[aria-pressed=true]')?.textContent === 'Aperçu')
  assert.equal(await page.$eval('.rush-timeline', (t) => t.classList.contains('apercu')), true)
  assert.match(await page.$eval('.rush-pied', (p) => p.textContent), /Tu regardes l’aperçu sans tes retraits/)
  // Une action de la timeline ramène sur « Avant », à son instant.
  await cliquer('.rush-action', 'téléphone')
  await page.waitForFunction(() => document.querySelector('.rush-bascule button[aria-pressed=true]')?.textContent === 'Avant')
  await page.waitForFunction(() => Math.abs(document.querySelector('.rush-ecran video').currentTime - 4.04) < 0.05, { timeout: 5000 })
})

test('Demander à l’IA : la consigne et la sélection partent à Claude, le retour est écrit dans revues/v1.json', async () => {
  await cliquerElement('motion-3')
  await cliquer('.rush-rendus button', 'Demander')
  await page.waitForSelector('#rush-consigne')
  assert.match(await page.$eval('.rush-ia-tete', (l) => l.textContent), /sur ta sélection \(1 élément\)/)
  await page.type('#rush-consigne', 'Fais apparaître la commande dès « qu’il lui faut ».')
  await cliquer('.rush-ia button[type=submit]')
  await page.waitForFunction(() => /Ta demande sur le rush/.test(document.querySelector('.rush-suivi')?.textContent ?? ''), { timeout: 10000 })
  const revue = JSON.parse(readFileSync(path.join(dossier, 'revues', 'v1.json'), 'utf8'))
  const c = revue.commentaires.at(-1)
  assert.equal(c.texte, 'Fais apparaître la commande dès « qu’il lui faut ».')
  assert.deepEqual(c.rush.elements.map((e) => e.id), ['motion-3'])
  await page.waitForFunction(() => /Claude a fini ta demande/.test(document.querySelector('.toast')?.textContent ?? ''), { timeout: 15000 })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.rush', { hidden: true })
})

test('Galerie : « Voir le rush » d’une vidéo dont le montage n’est plus sur le PC explique pourquoi, sans erreur', async () => {
  await page.goto(`${base}/#/contenu/studio`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.tv-carte')
  await page.evaluate(() => [...document.querySelectorAll('.tv-carte')].find((c) => c.textContent.includes('Vidéo déjà programmée')).querySelector('.tv-rush').click())
  await page.waitForSelector('.rush-indispo')
  assert.match(await page.$eval('.rush-indispo', (d) => d.textContent), /Le montage de cette vidéo n’est plus sur le PC/)
  assert.equal(await page.$('.rush [role=alert]'), null)
  await cliquer('.rush-indispo button', 'Fermer')
  await page.waitForSelector('.rush', { hidden: true })
  // La carte d'un montage encore là ouvre sa timeline.
  await page.evaluate(() => [...document.querySelectorAll('.tv-carte')].find((c) => c.textContent.includes('Claude trouve le viral')).querySelector('.tv-rush').click())
  await page.waitForSelector('.rush .rush-timeline')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.rush', { hidden: true })
})
