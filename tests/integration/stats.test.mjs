import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

const appeler = async (chemin, options = {}) => {
  const r = await fetch(`${base}${chemin}`, options.corps === undefined ? {} : {
    method: options.methode ?? 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(options.corps),
  })
  return { status: r.status, corps: await r.json() }
}
const get = (chemin) => appeler(chemin)
const put = (chemin, corps) => appeler(chemin, { corps })

test('l’accueil rassemble ce qui demande ton attention', async () => {
  const { corps } = await get('/api/accueil')
  assert.equal('dm' in corps, false)
  assert.deepEqual(corps.marque, { id: 'moi', nom: 'Ma marque' })
  assert.equal(corps.enErreur, 1)
  assert.equal(corps.banque, 2)
  assert.equal(corps.robots.aSurveiller, 1)
  assert.deepEqual(corps.robots.enErreur, [])
  assert.ok(corps.aVenir.length > 0 && corps.aVenir.length <= 6)
  assert.ok(corps.outliers.every((o) => o.outlier && !o.scripte && !o.masque))
  // Mes chiffres : les réseaux de la marque par défaut (Instagram et TikTok), relevés ou pas encore.
  assert.deepEqual(corps.abonnes.map((a) => a.plateforme), ['instagram', 'tiktok'])
  assert.deepEqual(corps.abonnes.map((a) => a.abonnes), [10412, null])
})

test('Stats > Réseaux : chaque marque sur chacun de ses réseaux, rien ailleurs', async () => {
  const { corps } = await get('/api/stats/reseaux')
  assert.deepEqual(corps.comptes.map((c) => `${c.marque}:${c.plateforme}`), [
    'moi:instagram', 'moi:tiktok', 'cuisine-lea:instagram', 'cuisine-lea:tiktok', 'cuisine-lea:youtube', 'voyage-tom:youtube',
  ])
  const moi = corps.comptes[0]
  assert.equal(moi.nom, 'Ma marque')
  assert.equal(moi.handle, 'ma.marque')
  assert.equal(moi.abonnes, 10412)
  assert.ok(corps.comptes.slice(1).every((c) => c.abonnes === null && Array.isArray(c.videos)))
})

test('profils et marque : la première de poles.json par défaut, ses réseaux et sa niche', async () => {
  const { corps } = await get('/api/profils')
  assert.deepEqual(corps.profils.map((p) => p.id), ['moi', 'cuisine-lea', 'voyage-tom'])
  assert.deepEqual(corps.profils.map((p) => p.reseaux), [['instagram', 'tiktok'], ['instagram', 'tiktok', 'youtube'], ['youtube']])
  assert.deepEqual(corps.profils[0].niche.sujets, ['ia', 'code', 'automatisation', 'montage', 'tech'])
  assert.deepEqual(corps.profils[2].niche.sujets, [])

  const moi = (await get('/api/marque')).corps
  assert.equal(moi.id, 'moi')
  assert.deepEqual(moi.comptes.map((c) => [c.plateforme, c.handle, c.canalBuffer]), [['instagram', 'ma.marque', false], ['tiktok', 'ma.marque', false]])
  assert.equal((await get('/api/marque?id=voyage-tom')).corps.nom, 'Voyage de Tom')
  assert.equal((await get('/api/marque?id=inconnue')).status, 404)
  assert.equal((await get('/api/marque?id=..%2F..')).status, 404)
})

test('changer sa niche et ses réseaux : validé, écrit dans poles.json et comptes.json, le reste ne bouge pas', async () => {
  // Corps refusés : champ inconnu, tiret long dans le nom, sujet invalide, mots-clés d'un sujet hors niche.
  assert.equal((await put('/api/marque', { id: 'voyage-tom', pseudo: 'x' })).status, 400)
  assert.equal((await put('/api/marque', { id: 'voyage-tom', nom: 'Voyage — Tom' })).status, 400)
  assert.equal((await put('/api/marque', { id: 'voyage-tom', niche: { sujets: ['Pas Valide'] } })).status, 400)
  assert.equal((await put('/api/marque', { id: 'voyage-tom', niche: { sujets: ['valise'], motsCles: { budget: ['euros'] } } })).status, 400)
  assert.equal((await put('/api/marque', { id: 'inconnue', nom: 'Rien' })).status, 404)

  const r = await put('/api/marque', {
    id: 'voyage-tom',
    niche: { description: 'Voyager léger et pas cher.', sujets: ['valise', 'budget'], motsCles: { valise: ['valise', 'bagage'], budget: ['pas cher', 'euros'] } },
    reseaux: ['youtube', 'instagram'],
  })
  assert.equal(r.status, 200)
  const profil = (await get('/api/profils')).corps.profils.find((p) => p.id === 'voyage-tom')
  assert.deepEqual(profil.niche, { description: 'Voyager léger et pas cher.', sujets: ['valise', 'budget'], motsCles: { valise: ['valise', 'bagage'], budget: ['pas cher', 'euros'] } })
  assert.deepEqual(profil.reseaux, ['instagram', 'youtube'])

  const poles = JSON.parse(readFileSync(path.join(process.env.HERMES_CONTENU, 'poles.json'), 'utf8'))
  const pole = poles.poles.find((p) => p.id === 'voyage-tom')
  assert.equal(pole.style, 'styles/voyage-tom')
  assert.equal(poles.poles.find((p) => p.id === 'moi').niche.sujets.length, 5)
  const comptes = JSON.parse(readFileSync(path.join(dossier, 'comptes.json'), 'utf8'))
  const marque = comptes.marques.find((m) => m.id === 'voyage-tom')
  // YouTube garde ses deux comptes (Shorts et vidéos longues) ; Instagram arrive sans pseudo ni canal Buffer.
  assert.deepEqual(marque.comptes.map((c) => c.plateforme), ['youtube-shorts', 'youtube', 'instagram'])
  assert.deepEqual(marque.comptes[2], { plateforme: 'instagram', handle: null, cap: 3, buffer: { canal: null, nom: null } })
  assert.deepEqual(comptes.marques.find((m) => m.id === 'moi').comptes.map((c) => c.handle), ['ma.marque', 'ma.marque'])
})
