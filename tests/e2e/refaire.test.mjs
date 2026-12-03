// Parcours Refaire avec le faux Claude : la fenêtre lance le remake, se ferme et se rouvre sur le même travail ;
// plusieurs Refaire d'affilée passent en file ; une vidéo faite n'est plus jamais réanalysée (« Voir le script ») ;
// puis toute la vie de la vidéo dans la fenêtre : importer, choisir le style, le montage, corriger (revue), publier.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-claude.mjs')}"`
// Le faux Claude avance d'une étape toutes les 250 ms, et ne conclut qu'une fois la « porte » ouverte.
process.env.FAUX_CLAUDE_PAUSE = '250'
const porte = path.join(dossier, 'porte-ouverte')
process.env.FAUX_CLAUDE_PORTE = porte
// Une vraie petite vidéo pour les versions livrées (le lecteur a un temps courant) ; sans ffmpeg, quelques octets.
try {
  const video = path.join(dossier, 'version.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=270x480:rate=30', '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', video], { stdio: 'ignore' })
  process.env.FAUX_CLAUDE_VIDEO = video
} catch {
  // Le test du temps courant se contente alors de 0.
}
const { creerApp } = await import('../../server/app.mjs')
const projet = path.join(process.env.HERMES_CONTENU, 'projets', 'mon-remake')

let serveur, navigateur, base, page
const envois = []
before(async () => {
  // Sans WebSocket (comme les autres e2e) : la surveillance des fichiers garderait le test en vie.
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
  navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
  await navigateur.defaultBrowserContext().overridePermissions(base, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'])
  page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  // Ce que la page demande au serveur : un travail ne part que sur un vrai Refaire.
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/travaux') envois.push(JSON.parse(r.postData()))
  })
})
after(async () => {
  // Les faux Claude encore en attente concluent : aucun ne reste en vie après le test, même s'il a échoué.
  writeFileSync(porte, '')
  await navigateur?.close()
  serveur?.closeAllConnections?.()
  serveur?.close()
})

const fenetre = '[role="dialog"][aria-modal="true"].fenetre-refaire'
const cartes = '.bloc-a-refaire .reel'
const api = (chemin) => page.evaluate((c) => fetch(c).then((r) => r.json()), chemin)
const bouton = (zone, texte) => page.waitForFunction((z, t) => [...document.querySelectorAll(`${z} button, ${z} a`)].find((b) => b.textContent.includes(t)), {}, zone, texte)
async function fermer() {
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.fenetre-refaire'))
}

test('Refaire ouvre la fenêtre, lance le remake, et la fenêtre se rouvre sur le travail en cours', async () => {
  await page.goto(`${base}/#/reseaux/moi/tiktok/inspirations`, { waitUntil: 'networkidle0' })
  await page.click(`${cartes}:nth-child(1) .bouton.refaire`)
  await page.waitForSelector(fenetre)
  // Le focus est dans la fenêtre (Échap la ferme), les étapes se cochent, le temps passé s'affiche.
  assert.ok(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
  await page.waitForFunction((f) => document.querySelectorAll(`${f} .avancement-etape.fait`).length >= 2, {}, fenetre)
  assert.match(await page.$eval(`${fenetre} .avancement-temps`, (e) => e.textContent), /Claude travaille depuis/)
  assert.ok(await page.$(`${fenetre} .avancement-maintenant`))

  await fermer()
  // Fermée, le travail continue : la carte dit « En cours… » et la rouvre au clic.
  await page.waitForSelector(`${cartes}:nth-child(1) .bouton.refaire.en-cours`)
  assert.equal((await api('/api/travaux?type=remake')).travaux.length, 1)
  await page.click(`${cartes}:nth-child(1) .bouton.refaire.en-cours`)
  await page.waitForSelector(`${fenetre} .avancement`)
  // Le même travail, pas un deuxième.
  assert.equal((await api('/api/travaux?type=remake')).travaux.length, 1)
  await fermer()
})

test('plusieurs Refaire d’affilée : trois tournent, le quatrième attend sa place dans la file', async () => {
  for (const n of [2, 3, 4]) {
    await page.click(`${cartes}:nth-child(${n}) .bouton.refaire`)
    await page.waitForSelector(`${fenetre} .avancement`)
    await fermer()
  }
  await page.waitForSelector(`${cartes}:nth-child(4) .bouton.refaire.en-file`)
  assert.equal(await page.$eval(`${cartes}:nth-child(4) .bouton.refaire.en-file`, (b) => b.textContent.trim()), 'En attente, 1re dans la file')
  assert.equal(await page.$$eval(`${cartes} .bouton.refaire.en-cours`, (l) => l.length), 3)
  // La fenêtre de la vidéo en file dit sa place et permet de la retirer.
  await page.click(`${cartes}:nth-child(4) .bouton.refaire.en-file`)
  await page.waitForSelector(`${fenetre} .avancement-file`)
  assert.match(await page.$eval(`${fenetre} .avancement-file`, (e) => e.textContent), /En attente, 1re dans la file/)
  assert.ok(await bouton(fenetre, 'Retirer de la file'))
  await fermer()
  // On peut naviguer ailleurs : les remakes continuent en arrière-plan.
  await page.goto(`${base}/#/planning`, { waitUntil: 'networkidle0' })
  writeFileSync(porte, '')
  const fini = () => api('/api/travaux?type=remake').then((r) => r.travaux.every((t) => t.statut === 'fini'))
  for (let i = 0; i < 80 && !(await fini()); i++) await new Promise((r) => setTimeout(r, 250))
  assert.ok(await fini(), 'les quatre remakes, file comprise, finissent tout seuls')
})

test('une vidéo faite n’est jamais réanalysée : « Voir le script » ouvre le script tout de suite', async () => {
  await page.goto(`${base}/#/reseaux/moi/tiktok/inspirations`, { waitUntil: 'networkidle0' })
  // Les vidéos refaites quittent « À refaire maintenant » ; dans les vidéos envoyées, une vidéo refaite au terminal
  // (test-monteur-ia, dans scriptes.json) porte « Voir le script » et l'étape de son projet.
  const envoyee = await page.waitForSelector('.bloc-envoyees .bouton.voir-script')
  assert.match(await envoyee.evaluate((b) => b.textContent), /Voir le script\s*Programmé/)
  const avant = envois.length
  await envoyee.click()
  await page.waitForSelector(`${fenetre} .refaire-lignes li`)
  assert.deepEqual(await page.$$eval(`${fenetre} .refaire-lignes li`, (l) => l.map((x) => x.textContent)), ['Claude a monté cette vidéo tout seul.', 'Regarde le résultat.'])
  assert.equal(envois.length, avant, 'aucun travail relancé')
  await fermer()

  // Un remake fini par Hermes : sa carte (ailleurs dans la page, ou dans Outliers) ne propose plus Refaire.
  const remakes = (await api('/api/travaux?type=remake')).travaux
  const veille = await api('/api/reseaux/tiktok/veille')
  for (const t of remakes) assert.equal(veille.publications.find((p) => p.id === t.contexte.video).scripte, 'mon-remake')
  // Le serveur non plus ne relance pas : il rend le projet existant.
  const premier = veille.publications.find((p) => p.id === remakes[0].contexte.video)
  const encore = await page.evaluate((p) => fetch('/api/travaux', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'remake', url: p.url, profil: 'moi', video: p.id }) }).then((r) => r.json()), premier)
  assert.deepEqual([encore.statut, encore.resultat.slug], ['fini', 'mon-remake'])
})

test('le script : Copier le script, Lancer le Recorder ou Importer ma vidéo', async () => {
  // Une vidéo refaite par Hermes (projet mon-remake), retrouvée dans les outliers avec « Tous » au lieu de « Pas scriptés ».
  const video = (await api('/api/travaux?type=remake')).travaux[0].contexte.video
  const url = (await api('/api/reseaux/tiktok/veille')).publications.find((p) => p.id === video).url
  await page.evaluate(() => [...document.querySelectorAll('.bloc-outliers .filtres .bascule')[1].querySelectorAll('button')].find((b) => b.textContent.startsWith('Tous')).click())
  const carte = await page.waitForFunction((u) => [...document.querySelectorAll('.bloc-outliers .reel')].find((r) => r.querySelector('.reel-lien')?.href === u)?.querySelector('.bouton.voir-script'), {}, url)
  await carte.click()
  await page.waitForSelector(`${fenetre} .refaire-hook`)
  assert.match(await page.$eval(`${fenetre} .refaire-hook`, (e) => e.textContent), /monter ma vidéo/)
  const lignes = await page.$$eval(`${fenetre} .refaire-lignes li`, (l) => l.map((x) => x.textContent))
  assert.equal(lignes.length, 5)
  assert.ok(lignes.at(-1).includes('lien en bio'))
  // Le Markdown du script est rendu (gras), jamais affiché brut.
  assert.equal(lignes[2], 'Il a coupé les silences, ajouté les sous-titres et la musique.')
  assert.equal(await page.$eval(`${fenetre} .refaire-lignes li:nth-child(3) strong`, (s) => s.textContent), 'silences')
  // « Pourquoi l'original a marché » est replié ; l'en-tête (bouton, aria-expanded) le déroule.
  const pourquoi = `${fenetre} .refaire-repli-tete[aria-controls]`
  assert.equal(await page.$eval(pourquoi, (b) => [b.textContent, b.getAttribute('aria-expanded')].join('|')), 'Pourquoi l’original a marché|false')
  assert.ok(await page.$eval(`${fenetre} .refaire-pourquoi:not(.refaire-visuels)`, (u) => u.closest('[hidden]') !== null))
  await page.click(pourquoi)
  assert.equal(await page.$eval(pourquoi, (b) => b.getAttribute('aria-expanded')), 'true')
  const raisons = await page.$$eval(`${fenetre} .refaire-pourquoi:not(.refaire-visuels) li`, (l) => l.map((x) => x.textContent))
  assert.equal(raisons.length, 4)
  assert.ok(raisons.every((r) => !/\*\*|\]\(|`/.test(r)), raisons.join(' / '))
  assert.equal(await page.$eval(`${fenetre} .refaire-pourquoi:not(.refaire-visuels) strong`, (s) => s.textContent), 'première seconde')
  assert.deepEqual(await page.$eval(`${fenetre} .refaire-pourquoi:not(.refaire-visuels) a`, (a) => [a.textContent, a.getAttribute('href'), a.target, a.rel]), ['la vidéo', 'https://www.tiktok.com/@createur.demo.test/video/7569', '_blank', 'noreferrer noopener'])
  assert.equal(await page.$eval(`${fenetre} .refaire-pourquoi:not(.refaire-visuels) code`, (c) => c.textContent), 'montage/')
  assert.equal(await page.$eval(`${fenetre} .refaire-etape.actuelle`, (e) => e.textContent), '2Ta vidéo')
  // Les boutons de l'étape sont dans le pied, collé au bas de la fenêtre ; seul le corps défile.
  assert.deepEqual(await page.$$eval(`${fenetre} .refaire-pied > *`, (l) => l.map((b) => b.textContent.trim())), ['Lancer le Recorder', 'Importer ma vidéo'])
  const bas = () => page.$eval(fenetre, (f) => [f.getBoundingClientRect().bottom, f.querySelector('.refaire-pied').getBoundingClientRect().bottom, getComputedStyle(f.querySelector('.refaire-corps')).overflowY])
  const [fin, finPied, defile] = await bas()
  assert.ok(Math.abs(fin - finPied) <= 1.5, `pied à ${finPied}, fenêtre à ${fin}`)
  assert.equal(defile, 'auto')
  await page.$eval(`${fenetre} .refaire-corps`, (c) => c.scrollTo(0, c.scrollHeight))
  assert.equal((await bas())[1], finPied)

  const copier = await bouton(fenetre, 'Copier le script')
  await copier.click()
  await bouton(fenetre, 'Script copié')
  // Le presse-papiers de Windows rend des fins de ligne CRLF.
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), lignes.join('\n'))
  const recorder = await page.$$eval(`${fenetre} a`, (l) => l.filter((a) => a.textContent.includes('Lancer le Recorder')).map((a) => a.getAttribute('href')))
  assert.deepEqual(recorder, ['#/contenu/recorder/mon-remake'])
  assert.ok(await bouton(fenetre, 'Importer ma vidéo'))
})

test('importer ma vidéo, puis choisir le style : il part dans projet.json et dans le montage', async () => {
  const video = path.join(dossier, 'ma-prise.mp4')
  writeFileSync(video, Buffer.alloc(256 * 1024, 7))
  const champ = await page.$(`${fenetre} input[type="file"]`)
  await champ.uploadFile(video)
  // L'import range la vidéo dans rushes/, puis la fenêtre demande le style avant de monter.
  await page.waitForSelector(`${fenetre} .choix-style`, { timeout: 15000 })
  assert.ok(readdirSync(path.join(projet, 'rushes')).some((n) => /^prise-\d{8}-\d{6}\.mp4$/.test(n)))
  const options = await page.$$eval(`${fenetre} .choix-style-option`, (l) => l.map((o) => ({ titre: o.querySelector('b').textContent, coche: o.getAttribute('aria-checked'), off: o.disabled })))
  // reference.md existe (écrit par /remake) : la vidéo d'origine est proposée, et choisie d'office.
  assert.deepEqual(options, [
    { titre: 'Le style de la vidéo d’origine', coche: 'true', off: false },
    { titre: 'Mon style par défaut', coche: 'false', off: false },
  ])
  await page.click(`${fenetre} .choix-style-option:nth-child(2)`)
  const avant = envois.length
  await (await bouton(fenetre, 'Lancer le montage')).click()
  await page.waitForSelector(`${fenetre} .refaire-montage .avancement`)
  assert.deepEqual(envois.slice(avant), [{ type: 'montage', slug: 'mon-remake', styleMontage: 'defaut' }])
  assert.equal(JSON.parse(readFileSync(path.join(projet, 'projet.json'), 'utf8')).styleMontage, 'defaut')
  assert.equal((await api('/api/travaux/montage-mon-remake')).commande, '/montage mon-remake style=defaut')
})

test('la version prête : la vidéo, « Ce que tu veux changer » au temps du lecteur, puis la nouvelle version', async () => {
  await page.waitForSelector(`${fenetre} video.refaire-video`, { timeout: 20000 })
  assert.match(await page.$eval(`${fenetre} .refaire-version h3`, (e) => e.textContent), /prête : v1/)
  assert.equal(await page.$eval(`${fenetre} .refaire-lien`, (a) => a.getAttribute('href')), '#/contenu/studio/mon-remake/v1')
  // Le lecteur sur 1,5 s, en pause : le retour est ancré là.
  const reelle = Boolean(process.env.FAUX_CLAUDE_VIDEO)
  if (reelle) {
    await page.waitForFunction((f) => document.querySelector(`${f} video`).readyState >= 1, { timeout: 10000 }, fenetre)
    await page.$eval(`${fenetre} video`, (v) => {
      v.currentTime = 1.5
      v.dispatchEvent(new Event('timeupdate'))
    })
  }
  await page.type(`${fenetre} .refaire-champ textarea`, 'Les sous-titres plus gros')
  const avant = envois.length
  await (await bouton(fenetre, 'Envoyer à Claude')).click()
  // Le clic écrit d'abord le retour, puis lance la revue : on attend que la demande de travail soit partie.
  for (let i = 0; i < 100 && !envois.slice(avant).length; i++) await new Promise((r) => setTimeout(r, 100))
  const revue = JSON.parse(readFileSync(path.join(projet, 'revues', 'v1.json'), 'utf8'))
  assert.equal(revue.commentaires.length, 1)
  assert.equal(revue.commentaires[0].texte, 'Les sous-titres plus gros')
  assert.equal(revue.commentaires[0].t, reelle ? 1.5 : 0)
  assert.deepEqual(envois.slice(avant), [{ type: 'revue', slug: 'mon-remake', version: 'v1' }])
  // Claude applique le retour : la v2 arrive dans la fenêtre, avec ce qui a changé.
  await page.waitForFunction((f) => /prête : v2/.test(document.querySelector(`${f} .refaire-version h3`)?.textContent ?? ''), { timeout: 20000 }, fenetre)
  assert.match(await page.$eval(`${fenetre} .refaire-changes`, (e) => e.textContent), /Corrigé : Les sous-titres plus gros/)
  assert.equal((await api('/api/travaux/revue-mon-remake')).commande, '/revue mon-remake v1')
  assert.ok(existsSync(path.join(projet, 'versions', 'v2.mp4')))
})

test('Publier : Programmer s’ouvre sur la dernière version', async () => {
  await (await bouton(fenetre, 'Publier')).click()
  // La fenêtre Programmer du Studio, dans la zone de l'atelier, par-dessus la fenêtre Refaire, sur la dernière version.
  await page.waitForFunction(() => /Programmer la v2/.test(document.querySelector('.zone-atelier [role="dialog"] h2')?.textContent ?? ''))
  await page.click('.zone-atelier [role="dialog"] [aria-label="Fermer"]')
  await page.waitForFunction(() => !document.querySelector('.zone-atelier [role="dialog"]'))
  // La fenêtre Refaire est toujours là, sur la version.
  assert.ok(await page.$(`${fenetre} .refaire-version`))
  await fermer()
})

test('« Pas pour moi » retire une vidéo pour toujours, « Voir les vidéos mises de côté » la remet', async () => {
  const id = await page.$eval(`${cartes}:nth-child(1) .reel-lien`, (a) => a.href)
  const avant = await page.$$eval(cartes, (l) => l.length)
  const pasPourMoi = await page.$(`${cartes}:nth-child(1) .bouton.pas-pour-moi`)
  // Toujours visible (pas seulement au survol), avec son texte.
  assert.equal(await pasPourMoi.evaluate((b) => [getComputedStyle(b).opacity, b.textContent.trim()].join('|')), '1|Pas pour moi')
  await pasPourMoi.click()
  await page.waitForFunction((c, n) => document.querySelectorAll(c).length === n - 1 || document.querySelectorAll(c).length === 8, {}, cartes, avant)
  assert.ok(!(await page.$$eval(`${cartes} .reel-lien`, (l) => l.map((a) => a.href))).includes(id))
  const masques = JSON.parse(readFileSync(path.join(dossier, 'veille', 'tiktok', 'masques.json'), 'utf8')).ids
  assert.equal(masques.length, 1)
  // Le lien discret ouvre les vidéos mises de côté ; « Remettre » la fait revenir.
  const lien = await page.$eval('.lien-de-cote button', (b) => b.textContent)
  assert.match(lien, /(Voir|Cacher) les vidéos mises de côté/)
  if (/Voir/.test(lien)) await page.click('.lien-de-cote button')
  await page.waitForSelector('.bloc-de-cote .reel.masque')
  await page.click('.bloc-de-cote .reel.masque .bouton.pas-pour-moi.remettre')
  await page.waitForFunction(() => !document.querySelector('.bloc-de-cote .reel.masque'))
  assert.deepEqual(JSON.parse(readFileSync(path.join(dossier, 'veille', 'tiktok', 'masques.json'), 'utf8')).ids, [])
  assert.ok((await page.$$eval(`${cartes} .reel-lien`, (l) => l.map((a) => a.href))).includes(id))
})

test('la page projet lance toujours le montage en arrière-plan et montre son avancement', async () => {
  await page.goto(`${base}/#/contenu/projets/mon-remake`, { waitUntil: 'networkidle0' })
  const lancer = await page.waitForFunction(() => [...document.querySelectorAll('button')].find((b) => /^\s*(Lancer|Refaire) le montage/.test(b.textContent)))
  await lancer.click()
  await page.waitForSelector('section[aria-label="Avancement du montage"] .avancement')
  await page.waitForFunction(() => [...document.querySelectorAll('section[aria-label="Avancement du montage"] button')].some((b) => b.textContent.includes('Revoir dans le Studio')), { timeout: 15000 })
})
