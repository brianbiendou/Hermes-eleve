// Parcours réels : filtres des outliers, masquer un reel, surveiller un compte, vidéos envoyées, vue Tableau, graphiques de mes stats.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  serveur?.close()
})

async function ouvrir(route) {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  await page.goto(`${base}/#${route}`, { waitUntil: 'networkidle0' })
  return page
}
const cartes = (page) => page.$$eval('.bloc-outliers .grille-reels .reel', (l) => l.length)

test('les filtres des outliers changent la grille, et « Pas pour moi » retire un reel', async () => {
  const page = await ouvrir('/reseaux/moi/instagram/inspirations')
  const niche = await cartes(page)
  assert.ok(niche > 0)
  await page.evaluate(() => [...document.querySelectorAll('.filtres button')].find((b) => b.textContent.startsWith('Tous'))?.click())
  assert.ok((await cartes(page)) >= niche)

  // Le reel mis de côté sort de la grille (un autre prend sa place) et va dans masques.json.
  const liens = () => page.$$eval('.bloc-outliers .grille-reels .reel .reel-lien', (l) => l.map((a) => a.href))
  const premier = (await liens())[0]
  await page.click('.bloc-outliers .grille-reels .reel .bouton.pas-pour-moi')
  await page.waitForNetworkIdle()
  const ids = JSON.parse(readFileSync(path.join(dossier, 'veille', 'instagram', 'masques.json'), 'utf8')).ids
  assert.equal(ids.length, 2)
  assert.ok(!(await liens()).includes(premier))
  // « Voir les vidéos mises de côté » les montre toutes (celui de la fixture et le nouveau), chacun avec « Remettre ».
  assert.match(await page.$eval('.lien-de-cote button', (b) => b.textContent), /Voir les vidéos mises de côté \(2\)/)
  await page.click('.lien-de-cote button')
  assert.equal(await page.$$eval('.bloc-de-cote .reel.masque .bouton.remettre', (l) => l.length), 2)
  await page.close()
})

test('surveiller un nouveau compte l’ajoute à la liste et au fichier', async () => {
  const page = await ouvrir('/reseaux/moi/instagram/inspirations')
  await page.locator('.ajout-compte input').fill('@createur.test')
  await page.click('.ajout-compte button')
  await page.waitForSelector('.toast')
  const present = await page.$$eval('.compte-surveille a', (l) => l.some((a) => a.textContent === '@createur.test'))
  assert.ok(present)
  const fichier = JSON.parse(readFileSync(path.join(dossier, 'veille', 'instagram', 'comptes.json'), 'utf8'))
  assert.ok(fichier.comptes.some((c) => c.handle === 'createur.test'))
  await page.close()
})

test('les vidéos envoyées à la main passent en tête, et la vue Tableau se trie et se retient', async () => {
  const page = await ouvrir('/reseaux/moi/instagram/inspirations')
  // Les envoyées : la nouvelle carte, triées par ratio décroissant.
  const envoyees = await page.$$eval('.bloc-envoyees .reel', (l) => l.map((c) => ({
    ratio: Number(c.querySelector('.reel-pastille')?.textContent.replace(/[^\d,]/g, '').replace(',', '.')),
    bas: c.querySelector('.reel-bas')?.textContent ?? '',
    meta: c.querySelector('.reel-meta')?.textContent ?? '',
  })))
  assert.equal(envoyees.length, 3)
  assert.ok(envoyees.every((e, i) => i === 0 || e.ratio <= envoyees[i - 1].ratio))
  assert.ok(envoyees.every((e) => /\/jour$/.test(e.bas)))
  assert.ok(envoyees.some((e) => /d’engagement/.test(e.meta)))
  assert.ok(!(await page.$('.lien-actus')))
  // Trois onglets : mes stats, les inspirations, et les dernières vidéos des comptes suivis.
  assert.deepEqual(await page.$$eval('.onglets-reseau a', (l) => l.map((a) => a.textContent)), ['Mes stats', 'Inspirations', 'Dernières vidéos'])

  await page.evaluate(() => [...document.querySelectorAll('.bascule-vue button')].find((b) => b.textContent === 'Tableau').click())
  await page.waitForSelector('.bloc-outliers .tableau-videos')
  const vues = () => page.$$eval('.bloc-outliers .tableau-videos tbody tr', (l) => l.map((tr) => tr.children[3].textContent))
  const avant = await vues()
  assert.ok(avant.length > 0)
  // Trier par vues : décroissant, puis croissant au second clic.
  const enNombre = (t) => { const v = Number(t.replace(/[^\d,]/g, '').replace(',', '.')); return /M/.test(t) ? v * 1e6 : /k/.test(t) ? v * 1e3 : v }
  await page.evaluate(() => [...document.querySelectorAll('.bloc-outliers .tableau-videos th button')].find((b) => b.textContent.startsWith('Vues') && !b.textContent.includes('/')).click())
  const desc = (await vues()).map(enNombre)
  assert.ok(desc.every((v, i) => i === 0 || v <= desc[i - 1]))
  await page.evaluate(() => [...document.querySelectorAll('.bloc-outliers .tableau-videos th button')].find((b) => b.textContent.startsWith('Vues') && !b.textContent.includes('/')).click())
  const asc = (await vues()).map(enNombre)
  assert.ok(asc.every((v, i) => i === 0 || v >= asc[i - 1]))
  // La bascule est retenue au rechargement.
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.bloc-outliers .tableau-videos')
  await page.evaluate(() => localStorage.clear())
  await page.close()
})

test('une ancienne adresse actus ou idées ouvre les inspirations', async () => {
  const page = await ouvrir('/reseaux/moi/instagram/actus')
  await page.waitForSelector('.tete-inspirations')
  assert.equal(await page.$eval('.onglets-reseau a[aria-current="page"]', (a) => a.textContent), 'Inspirations')
  await page.evaluate(() => { window.location.hash = '/reseaux/moi/instagram/idees' })
  await page.waitForSelector('.tete-inspirations')
  assert.ok(await page.$eval('.tete-inspirations h2', (h) => h.textContent === 'Inspirations Instagram'))
  await page.close()
})

test('mes stats dessinent 30 barres par graphique avec une infobulle au survol', async () => {
  const page = await ouvrir('/reseaux/moi/instagram/stats')
  const barres = await page.$$eval('.histogramme', (l) => l.map((f) => f.querySelectorAll('.barre-donnee').length))
  assert.deepEqual(barres, [30, 30])
  const cible = await page.$('.histogramme .barre-donnee')
  const boite = await cible.boundingBox()
  await page.mouse.move(boite.x + boite.width / 2, boite.y + boite.height - 2)
  await page.waitForSelector('.infobulle')
  // La marque vient de l'adresse : Cuisine de Léa n'a pas encore de stats.
  await page.evaluate(() => { window.location.hash = '/reseaux/cuisine-lea/instagram/stats' })
  await page.waitForSelector('.vide')
  await page.close()
})

test('chaque marque déroule ses réseaux actifs, avec ses inspirations', async () => {
  const page = await ouvrir('/reseaux/cuisine-lea/tiktok/inspirations')
  const groupes = await page.$$eval('.titre-groupe', (l) => l.map((x) => x.textContent))
  assert.deepEqual(groupes, ['Réseaux'])
  const liensDe = (marque) => page.$$eval(`.barre a[href^="#/reseaux/${marque}/"]`, (l) => l.map((a) => a.textContent.trim()))
  const deplier = (nom) => page.$$eval('button.lien-section', (l, n) => l.find((b) => b.textContent.includes(n)).click(), nom)
  // Les marques sont repliées par défaut, sauf celle où l'on est : tu les déplies toi-même.
  assert.deepEqual(await liensDe('cuisine-lea'), ['Instagram', 'TikTok', 'YouTube'])
  assert.deepEqual(await liensDe('voyage-tom'), [])
  assert.deepEqual(await liensDe('moi'), [])
  // Chaque marque n'a que les réseaux cochés dans ses Réglages.
  await deplier('Voyage de Tom')
  assert.deepEqual(await liensDe('voyage-tom'), ['YouTube'])
  await deplier('Ma marque')
  assert.deepEqual(await liensDe('moi'), ['Instagram', 'TikTok'])
  await page.waitForSelector('.bloc-comptes')
  // Cuisine de Léa n'a aucune vidéo envoyée dans les données de test.
  assert.equal(await page.$$eval('.bloc-envoyees .reel', (l) => l.length), 0)
  await page.evaluate(() => { window.location.hash = '/reseaux/cuisine-lea/instagram/inspirations' })
  await page.waitForSelector('.bloc-comptes')
  // Les inspirations ne montrent que les comptes de cette marque.
  const marques = await page.$$eval('.compte-surveille select', (l) => l.map((s) => s.value))
  assert.ok(marques.every((m) => m === 'cuisine-lea'))
  await page.close()
})

test('à refaire maintenant : seulement la niche de Ma marque, et « Refaire » lance /remake en arrière-plan', async () => {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  // On note ce que la page demande au serveur : un travail, plus rien dans le terminal.
  const envois = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/(travaux|terminal\/envoyer)$/.test(r.url())) envois.push({ url: new URL(r.url()).pathname, corps: JSON.parse(r.postData()) })
  })
  await page.goto(`${base}/#/reseaux/moi/tiktok/inspirations`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('.bloc-a-refaire .reel')
  const veille = await page.evaluate(() => fetch('/api/reseaux/tiktok/veille').then((r) => r.json()))
  const parLien = new Map(veille.publications.map((p) => [p.url, p]))
  const cartes = await page.$$eval('.bloc-a-refaire .reel', (l) => l.map((c) => ({ lien: c.querySelector('.reel-lien')?.href, vues: c.querySelector('.reel-vues')?.textContent })))
  // 8 cartes, puis « Voir plus » pour les deux autres.
  assert.equal(cartes.length, 8)
  const pubs = cartes.map((c) => parLien.get(c.lien))
  assert.ok(pubs.every((p) => ['ia', 'code', 'automatisation', 'montage', 'tech'].includes(p.sujet) && p.intemporel === true && !p.scripte && !p.masque))
  assert.ok(pubs.every((p, i) => i === 0 || p.vues <= pubs[i - 1].vues))
  assert.ok(!pubs.some((p) => p.compte === 'psy.test'))
  await page.evaluate(() => [...document.querySelectorAll('.bloc-a-refaire .plus-reels')].find((b) => b.textContent.startsWith('Voir plus')).click())
  assert.equal(await page.$$eval('.bloc-a-refaire .reel', (l) => l.length), 10)

  // Refaire : la fenêtre s'ouvre et lance le remake de cette vidéo pour ce profil, en arrière-plan.
  const premier = pubs[0]
  await page.click('.bloc-a-refaire .reel .bouton.refaire')
  await page.waitForSelector('[role="dialog"].fenetre-refaire')
  await page.waitForFunction(() => document.querySelector('.fenetre-refaire .avancement, .fenetre-refaire .refaire-script'))
  assert.deepEqual(envois, [{ url: '/api/travaux', corps: { type: 'remake', url: premier.url, profil: 'moi', video: premier.id } }])
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.fenetre-refaire'))

  // Dans les vidéos envoyées (sans filtre de date) : une scriptée propose « Voir le script » avec l'étape de son projet
  // (jamais plus Refaire) ; une datée porte son badge avec la raison en infobulle.
  const etape = await page.$eval('.bloc-envoyees .bouton.voir-script', (b) => ({ texte: b.textContent, etape: b.querySelector('.etape-mini')?.textContent }))
  assert.deepEqual(etape, { texte: 'Voir le scriptProgrammé', etape: 'Programmé' })
  const datees = await page.$$eval('.bloc-envoyees .jeton-date', (l) => l.map((j) => j.title))
  assert.deepEqual(datees, ['Parle de la sortie d’Opus 5.5'])
  assert.equal(await page.$$eval('.bloc-envoyees .bouton.refaire:not(.voir-script)', (l) => l.length), 2)
  await page.close()
})

test('Transcrit : seulement les vidéos refaites, avec leur nombre, et « Voir le script » ouvre la fenêtre', async () => {
  const page = await navigateur.newPage()
  await page.setViewport({ width: 1600, height: 1000 })
  const envois = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/travaux') envois.push(JSON.parse(r.postData()))
  })
  // Le remake lancé par le test d'avant finit d'abord : sa date de fin compte dans l'ordre des cartes.
  const actif = async () => (await (await fetch(`${base}/api/travaux?type=remake`)).json()).travaux.some((t) => ['en-cours', 'en-file'].includes(t.statut))
  for (let i = 0; i < 100 && (await actif()); i++) await new Promise((r) => setTimeout(r, 200))
  assert.ok(!(await actif()))
  const veilleAvant = await (await fetch(`${base}/api/reseaux/tiktok/veille`)).json()
  const pub = (id) => veilleAvant.publications.find((p) => p.id === id)
  assert.ok(!pub('tt-16').scripte && !pub('tt-19').scripte, 'tt-16 et tt-19 ne sont pas encore refaites')
  // Un remake fait au terminal : son projet porte remake.url (pas de scriptes.json), et un script à lire.
  const projet = path.join(process.env.HERMES_CONTENU, 'projets', 'remake-au-terminal')
  mkdirSync(projet, { recursive: true })
  const aujourdhui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
  writeFileSync(path.join(projet, 'projet.json'), JSON.stringify({ titre: 'Fait au terminal', pole: 'moi', type: 'reseaux', format: 'vertical', statut: 'tournage', hook: 'Regarde ça.', creeLe: aujourdhui, remake: { url: pub('tt-16').url } }, null, 2))
  writeFileSync(path.join(projet, 'script.md'), ['# Fait au terminal', '', '## Hook', 'Regarde ça.', '', '## Texte à dire', 'Regarde ça.', 'Claude l’a fait tout seul.', ''].join('\n'))
  // Un remake qui tourne encore (Claude vivant : le pid de ce test) : sa carte dit « En cours… ».
  const travail = path.join(dossier, 'travaux', 'remake-tt-19.json')
  mkdirSync(path.dirname(travail), { recursive: true })
  const maintenant = new Date().toISOString()
  writeFileSync(travail, JSON.stringify({
    id: 'remake-tt-19', type: 'remake', titre: 'Ta version de cette vidéo', commande: `/remake ${pub('tt-19').url} moi`,
    contexte: { url: pub('tt-19').url, profil: 'moi', video: 'tt-19' }, statut: 'en-cours',
    etapes: [{ id: 'video', titre: 'Récupérer la vidéo et ses chiffres', statut: 'en-cours' }], etape: 'video', message: 'Claude démarre…',
    resultat: null, demandeLe: maintenant, debut: maintenant, fin: null, pid: process.pid,
  }, null, 2))
  try {
    await page.goto(`${base}/#/reseaux/moi/tiktok/inspirations`, { waitUntil: 'networkidle0' })
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle0' })
    await page.waitForSelector('.bloc-outliers')
    // Les vidéos refaites de ce profil : scriptes.json, un projet qui les refait, un remake fini ou qui tourne.
    const veille = await page.evaluate(() => fetch('/api/reseaux/tiktok/veille').then((r) => r.json()))
    const remakes = (await page.evaluate(() => fetch('/api/travaux?type=remake').then((r) => r.json()))).travaux
    const duProfil = new Set(veille.comptes.filter((c) => c.marque === 'moi' || c.secondaire === 'moi').map((c) => c.handle))
    const actifs = new Set(remakes.filter((t) => ['en-cours', 'en-file'].includes(t.statut) || (t.statut === 'fini' && t.resultat?.slug)).map((t) => t.contexte.video))
    const attendues = veille.publications.filter((p) => duProfil.has(p.compte) && (p.scripte || actifs.has(p.id)))
    assert.equal(veille.publications.find((p) => p.id === 'tt-16').scripte, 'remake-au-terminal')
    assert.ok(attendues.length >= 4 && attendues.length < veille.publications.filter((p) => duProfil.has(p.compte)).length)

    // Le troisième bouton de la bascule, avec le nombre de vidéos transcrites.
    const boutons = await page.$$eval('.bascule-vue button', (l) => l.map((b) => b.textContent.trim().replace(/\s+/g, ' ')))
    assert.deepEqual(boutons, ['Visuel', 'Tableau', `Transcrit ${attendues.length}`])
    assert.equal(await page.$eval('.bascule-vue .compteur-transcrit', (s) => s.textContent), String(attendues.length))
    await page.click('.bascule-vue .bouton-transcrit')
    await page.waitForSelector('.bloc-transcrites .reel')
    assert.equal(await page.$eval('.bascule-vue .bouton-transcrit', (b) => b.getAttribute('aria-pressed')), 'true')
    assert.equal(await page.$eval('.bloc-transcrites h2', (h) => h.textContent), 'Vidéos transcrites')
    // Seulement elles, en cartes : plus d'outliers, de vidéos envoyées ni de comptes.
    assert.equal(await page.$$eval('.bloc-a-refaire, .bloc-envoyees, .bloc-outliers, .bloc-comptes, .tableau-videos', (l) => l.length), 0)
    const cartes = await page.$$eval('.bloc-transcrites .reel', (l) => l.map((c) => ({
      lien: c.querySelector('.reel-lien')?.href,
      bouton: c.querySelector('.bouton.refaire')?.className,
      texte: c.querySelector('.bouton.refaire')?.textContent,
    })))
    assert.deepEqual(new Set(cartes.map((c) => c.lien)), new Set(attendues.map((p) => p.url)))
    assert.equal(cartes.length, attendues.length)
    // Ce qui tourne d'abord, puis le plus récemment refait ; le projet disparu (sans date) en dernier.
    assert.equal(cartes[0].lien, pub('tt-19').url)
    assert.match(cartes[0].bouton, /en-cours/)
    assert.equal(cartes[0].texte, 'En cours…')
    assert.equal(cartes[1].lien, pub('tt-16').url)
    assert.equal(cartes.at(-1).lien, pub('tt-12').url)
    assert.ok(cartes.slice(1).every((c) => /voir-script/.test(c.bouton) && c.texte.startsWith('Voir le script')), JSON.stringify(cartes))

    // « Voir le script » ouvre la fenêtre sur le script, sans relancer Claude.
    await page.click('.bloc-transcrites .reel:nth-child(2) .bouton.voir-script')
    await page.waitForSelector('[role="dialog"].fenetre-refaire .refaire-lignes li')
    assert.deepEqual(await page.$$eval('.fenetre-refaire .refaire-lignes li', (l) => l.map((x) => x.textContent)), ['Regarde ça.', 'Claude l’a fait tout seul.'])
    assert.deepEqual(envois, [])
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('.fenetre-refaire'))

    // Le choix est retenu au rechargement, et à part de Visuel | Tableau (les Dernières vidéos gardent le leur).
    await page.reload({ waitUntil: 'networkidle0' })
    await page.waitForSelector('.bloc-transcrites .reel')
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('hermes.reseaux.transcrit'), localStorage.getItem('hermes.reseaux.vue')]), ['oui', null])
    // Une marque sans vidéo refaite : un message clair (Voyage de Tom ne suit encore aucune chaîne YouTube).
    await page.evaluate(() => { window.location.hash = '/reseaux/voyage-tom/youtube/inspirations' })
    await page.waitForSelector('.bloc-transcrites .vide')
    assert.equal(await page.$eval('.bloc-transcrites .vide b', (b) => b.textContent), 'Aucune vidéo transcrite pour cette marque')
    assert.equal(await page.$eval('.bascule-vue .compteur-transcrit', (s) => s.textContent), '0')
    // Visuel ramène toute la page.
    await page.evaluate(() => [...document.querySelectorAll('.bascule-vue button')].find((b) => b.textContent === 'Visuel').click())
    await page.waitForSelector('.bloc-outliers')
    assert.ok(!(await page.$('.bloc-transcrites')))
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('hermes.reseaux.transcrit'), localStorage.getItem('hermes.reseaux.vue')]), [null, 'visuel'])
    await page.evaluate(() => localStorage.clear())
  } finally {
    rmSync(travail, { force: true })
    await page.close()
  }
})
