import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
const { creerApp } = await import('../../server/app.mjs')

let serveur, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
})
after(() => serveur.close())

const api = async (chemin, methode = 'GET', corps, entetes = {}) => {
  const r = await fetch(`${base}${chemin}`, { method: methode, headers: { ...(corps ? { 'content-type': 'application/json' } : {}), ...entetes }, body: corps ? JSON.stringify(corps) : undefined })
  return { status: r.status, corps: await r.json().catch(() => null) }
}

test('l’état de l’atelier lit le contenu de production, sans le planning de l’orchestrateur', async () => {
  const { status, corps } = await api('/api/etat')
  assert.equal(status, 200)
  assert.deepEqual(corps.projets.map((p) => p.slug), ['test-monteur-ia'])
  // Une idée de Ma marque ; celles des autres marques (tests/ephemeres/idees.mjs) ont leur page sous Réseaux.
  assert.equal(corps.idees.filter((i) => i.pole === 'moi').length, 1)
  assert.deepEqual(corps.calendrier, [])
  assert.ok(corps.poles.some((p) => p.id === 'moi'))
})

test('créer un projet puis écrire son script', async () => {
  const cree = await api('/api/projets', 'POST', { titre: 'Une vidéo de test', pole: 'moi' })
  assert.equal(cree.status, 200)
  const slug = cree.corps.slug
  assert.equal((await api(`/api/projets/${slug}/script`, 'PUT', { texte: '# T\n\n## Texte à dire\nBonjour.\n' })).status, 200)
  const p = (await api(`/api/projets/${slug}`)).corps
  assert.deepEqual(p.lignes, ['Bonjour.'])
  assert.equal(p.statut, 'script')
})

test('le dossier de publication part dans le Planning, une publication par créneau', async () => {
  const { status, corps } = await api('/api/publications/depuis-projet', 'POST', { slug: 'test-monteur-ia' })
  assert.equal(status, 201)
  // Facebook n'a pas de compte, et Ma marque n'en a pas sur YouTube : ces deux entrées sont ignorées.
  assert.deepEqual(corps, { publications: 1, ignores: 2 })
  const fichiers = readdirSync(path.join(dossier, 'publications')).filter((f) => f.startsWith('test-monteur-ia'))
  assert.equal(fichiers.length, 1)
  const creneau = JSON.parse(readFileSync(path.join(dossier, 'publications', 'test-monteur-ia-2030-01-08-0811.json'), 'utf8'))
  assert.equal(creneau.quand, '2030-01-08T07:11:00.000Z')
  assert.deepEqual(creneau.cibles.map((c) => c.compte), ['moi:instagram', 'moi:tiktok'])
  assert.equal(creneau.cibles[0].fichier, 'projets/test-monteur-ia/publication/instagram/video.mp4')
  // L'entrée YouTube Shorts du plan (sans date) aurait fini dans la banque : plus aucune cible moi:youtube*.
  const publications = readdirSync(path.join(dossier, 'publications')).map((f) => JSON.parse(readFileSync(path.join(dossier, 'publications', f), 'utf8')))
  assert.ok(!publications.some((p) => p.projet === 'test-monteur-ia' && p.cibles.some((c) => c.compte.startsWith('moi:youtube'))))
  // Renvoyer remplace sans doubler.
  await api('/api/publications/depuis-projet', 'POST', { slug: 'test-monteur-ia' })
  assert.equal(readdirSync(path.join(dossier, 'publications')).filter((f) => f.startsWith('test-monteur-ia')).length, 1)
  assert.equal((await api('/api/publications/depuis-projet', 'POST', { slug: '../x' })).status, 404)
})

test('une marque qui ne publie que sur YouTube : ses Shorts partent dans le Planning, une entrée sans date va en banque', async () => {
  const projet = path.join(process.env.HERMES_CONTENU, 'projets', 'test-voyage-tom')
  mkdirSync(path.join(projet, 'publication'), { recursive: true })
  writeFileSync(path.join(projet, 'projet.json'), JSON.stringify({ titre: 'Lisbonne en 30 secondes', pole: 'voyage-tom', type: 'reseaux', format: 'vertical', statut: 'publication', creeLe: '2026-11-28' }))
  writeFileSync(path.join(projet, 'publication', 'plan.json'), JSON.stringify({ entrees: [
    { id: 'youtube-shorts', plateforme: 'youtube-shorts', compte: 'voyage-tom', fichier: 'youtube-shorts/video.mp4', statut: 'a-publier' },
    { id: 'tiktok', plateforme: 'tiktok', compte: 'voyage-tom', statut: 'a-publier' },
  ] }))
  try {
    const { status, corps } = await api('/api/publications/depuis-projet', 'POST', { slug: 'test-voyage-tom' })
    assert.equal(status, 201)
    // Voyage de Tom n'a pas de TikTok : l'entrée est ignorée.
    assert.deepEqual(corps, { publications: 1, ignores: 1 })
    const banque = JSON.parse(readFileSync(path.join(dossier, 'publications', 'test-voyage-tom-banque.json'), 'utf8'))
    assert.equal(banque.quand, null)
    assert.deepEqual(banque.cibles.map((c) => c.compte), ['voyage-tom:youtube-shorts'])
  } finally {
    rmSync(projet, { recursive: true, force: true })
    rmSync(path.join(dossier, 'publications', 'test-voyage-tom-banque.json'), { force: true })
  }
})

test('les médias du contenu sont servis sous /media/contenu, ceux de la veille restent à part', async () => {
  const r = await fetch(`${base}/media/contenu/projets/test-monteur-ia/publication/legende-instagram.txt`)
  assert.equal(r.status, 200)
  assert.equal(await r.text(), 'Commente MONTAGE')
  assert.equal((await fetch(`${base}/media/veille/instagram/miniatures/m0.jpg`)).status, 200)
})

test('le garde refuse un autre hôte et une origine étrangère', async () => {
  // fetch ne laisse pas changer l'en-tête Host : on passe par http.request, comme le ferait un « DNS rebinding ».
  const statut = await new Promise((ok, ko) => {
    const r = http.request(`${base}/api/etat`, { headers: { host: 'attaquant.example' } }, (res) => { res.resume(); ok(res.statusCode) })
    r.on('error', ko)
    r.end()
  })
  assert.equal(statut, 403)
  const origine = await api('/api/projets', 'POST', { titre: 'x' }, { origin: 'https://site-malveillant.example' })
  assert.equal(origine.status, 403)
})

test('renvoyer un dossier ne recrée ni une publication passée ni une cible déjà dans le Planning sous un autre id', async () => {
  const pub = path.join(dossier, 'publications')
  const avant = readdirSync(pub).filter((f) => f.startsWith('test-monteur-ia'))
  // La cible Instagram du 08/01/2030 est déjà dans le Planning sous un id arrondi à l'heure, et déjà programmée.
  const creneau = JSON.parse(readFileSync(path.join(pub, 'test-monteur-ia-2030-01-08-0811.json'), 'utf8'))
  rmSync(path.join(pub, 'test-monteur-ia-2030-01-08-0811.json'))
  writeFileSync(path.join(pub, 'test-monteur-ia-2030-01-08-0800.json'), JSON.stringify({ ...creneau, id: 'test-monteur-ia-2030-01-08-0800', cibles: creneau.cibles.map((c) => ({ ...c, statut: 'programme' })) }))
  await api('/api/publications/depuis-projet', 'POST', { slug: 'test-monteur-ia' })
  const apres = readdirSync(pub).filter((f) => f.startsWith('test-monteur-ia'))
  assert.equal(apres.includes('test-monteur-ia-2030-01-08-0811.json'), false)
  assert.equal(apres.length, avant.length)
})
