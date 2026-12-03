import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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

const api = async (chemin, options = {}) => {
  const r = await fetch(`${base}${chemin}`, {
    ...options,
    headers: { 'content-type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  return { status: r.status, corps: await r.json() }
}

test('/api/jobs lit les robots, ignore le fichier à moitié écrit et trie par nom', async () => {
  const { corps } = await api('/api/jobs')
  assert.deepEqual(corps.jobs.map((j) => j.id), ['archiveur', 'publieur', 'stats-publiques'])
  assert.equal(corps.jobs.find((j) => j.id === 'stats-publiques').sante, 'alerte')
})

test('une route d’API inconnue répond 404 en JSON', async () => {
  const { status, corps } = await api('/api/rien')
  assert.equal(status, 404)
  assert.equal(corps.erreur, 'introuvable')
})

test('un dossier de données absent donne une liste vide, pas une erreur', async () => {
  const { lireDossier } = await import('../../server/donnees.mjs')
  assert.deepEqual(await lireDossier('nexiste', 'pas'), [])
})

test('/api/planning renvoie les marques, les comptes et les publications triées, banque en dernier', async () => {
  const { corps } = await api('/api/planning')
  assert.deepEqual(corps.marques.map((m) => m.id), ['moi', 'cuisine-lea', 'voyage-tom'])
  // Chaque marque n'a que ses comptes : Ma marque publie sur Instagram et TikTok, Voyage de Tom seulement sur YouTube.
  assert.deepEqual(corps.marques.find((m) => m.id === 'moi').comptes.map((c) => c.plateforme), ['instagram', 'tiktok'])
  assert.deepEqual(corps.marques.find((m) => m.id === 'voyage-tom').comptes.map((c) => c.plateforme), ['youtube-shorts', 'youtube'])
  assert.equal(corps.marques[0].comptes[0].cle, 'moi:instagram')
  const quand = corps.publications.map((p) => p.quand)
  const dates = quand.filter(Boolean)
  assert.deepEqual(dates, [...dates].sort())
  assert.equal(quand.at(-1), null)
  assert.equal(corps.publieur.sante, 'ok')
})

test('créer un post : programmé ou en banque, avec contrôle des champs', async () => {
  const programme = await api('/api/publications', { method: 'POST', body: { titre: '  Test  ', comptes: ['moi:tiktok'], quand: '2030-01-02T08:11:00.000Z' } })
  assert.equal(programme.status, 201)
  assert.equal(programme.corps.titre, 'Test')
  assert.deepEqual(programme.corps.cibles, [{ compte: 'moi:tiktok', statut: 'a-publier' }])
  assert.ok(existsSync(path.join(dossier, 'publications', `${programme.corps.id}.json`)))

  const banque = await api('/api/publications', { method: 'POST', body: { titre: 'Sans date', comptes: ['cuisine-lea:instagram'] } })
  assert.equal(banque.corps.quand, null)

  assert.equal((await api('/api/publications', { method: 'POST', body: { titre: '', comptes: ['moi:tiktok'] } })).status, 400)
  assert.equal((await api('/api/publications', { method: 'POST', body: { titre: 'x', comptes: [] } })).status, 400)
  assert.equal((await api('/api/publications', { method: 'POST', body: { titre: 'x', comptes: ['inconnu:tiktok'] } })).status, 400)
  assert.equal((await api('/api/publications', { method: 'POST', body: { titre: 'x', comptes: ['moi:tiktok'], quand: 'demain' } })).status, 400)
})

test('déplacer un post, le remettre en banque, et refuser ce qui est déjà sorti', async () => {
  const deplace = await api('/api/publications/p-pub3d', { method: 'PATCH', body: { quand: '2030-05-06T10:00:00.000Z' } })
  assert.equal(deplace.status, 200)
  const surDisque = JSON.parse(readFileSync(path.join(dossier, 'publications', 'p-pub3d.json'), 'utf8'))
  assert.equal(surDisque.quand, '2030-05-06T10:00:00.000Z')

  assert.equal((await api('/api/publications/p-pub3d', { method: 'PATCH', body: { quand: null } })).corps.quand, null)
  assert.equal((await api('/api/publications/p-monteur', { method: 'PATCH', body: { quand: null } })).status, 409)
  assert.equal((await api('/api/publications/nexiste', { method: 'PATCH', body: { quand: null } })).status, 404)
  assert.equal((await api('/api/publications/..%2Fcomptes', { method: 'PATCH', body: { quand: null } })).status, 404)
  assert.equal((await api('/api/publications/p-blender', { method: 'PATCH', body: {} })).status, 400)
})

test('un corps JSON invalide répond 400, pas 500', async () => {
  const r = await fetch(`${base}/api/publications`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{pas du json' })
  assert.equal(r.status, 400)
})
