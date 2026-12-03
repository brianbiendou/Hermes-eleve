// « Trouvé en fouillant » sur TikTok : la même lecture que pour Instagram (fouille.json, suggestions.json), avec la médiane
// du compte quand la fouille la connaît, le ratio refait comme pour les Inspirations et les mêmes seuils d'outlier.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
const { lireFouille, SEUIL_RATIO, SEUIL_VUES } = await import('../../server/reseaux.mjs')
const fichier = path.join(dossier, 'veille', 'tiktok', 'fouille.json')

test('TikTok : médiane et ratio quand ils sont connus, outlier aux seuils des Inspirations', async () => {
  const lu = await lireFouille('tiktok', 'moi')
  assert.equal(lu.plateforme, 'tiktok')
  assert.deepEqual(lu.seuils, { ratio: SEUIL_RATIO, vues: SEUIL_VUES })
  assert.equal(lu.connexion, 'ok')
  assert.deepEqual(lu.requetes.map((r) => [r.requete, r.gardees]), [['claude ia', 2], ['#developpeur', 1], ['montage ia', 1]])
  const par = new Map(lu.publications.map((p) => [p.id, p]))
  // Les plus vues d'abord ; la vidéo de Cuisine de Léa n'est pas là.
  assert.deepEqual(lu.publications.map((p) => p.id), ['7590000000000000101', '7590000000000000102', '7590000000000000201', '7590000000000000301'])
  assert.deepEqual(['mediane', 'ratio', 'outlier'].map((k) => par.get('7590000000000000101')[k]), [52000, 16.9, true])
  assert.deepEqual(['mediane', 'ratio', 'outlier'].map((k) => par.get('7590000000000000102')[k]), [52000, 4, true])
  // Battue par sa médiane de peu : un ratio, pas un outlier.
  assert.deepEqual(['mediane', 'ratio', 'outlier'].map((k) => par.get('7590000000000000201')[k]), [140000, 1.1, false])
  // Sans médiane : ni ratio ni outlier, comme avant.
  assert.deepEqual(['mediane', 'ratio', 'outlier'].map((k) => par.get('7590000000000000301')[k]), [null, null, false])
  assert.equal(par.get('7590000000000000101').url, 'https://www.tiktok.com/@ia.express.test/video/7590000000000000101')
  assert.equal(par.get('7590000000000000101').miniature, '/media/veille/tiktok/miniatures/m0.jpg')

  // Les comptes qui reviennent : médiane, abonnés et meilleur ratio quand la fouille les a, null sinon.
  assert.deepEqual(lu.suggestions.map((s) => [s.handle, s.videos, s.vuesMax, s.mediane, s.abonnes, s.ratioMax]), [
    ['ia.express.test', 2, 880000, 52000, 184000, 16.9],
    ['dev.minute.test', 2, 156000, null, null, null],
  ])
  const rc = await lireFouille('tiktok', 'cuisine-lea')
  assert.deepEqual(rc.publications.map((p) => [p.id, p.ratio, p.outlier]), [['7590000000000000401', 4, true]])
})

test('TikTok : une médiane ou un ratio invalides valent null ; le ratio suit les vues du moment', async () => {
  const brut = JSON.parse(readFileSync(fichier, 'utf8'))
  const base = brut.videos[0]
  const variante = (id, extra) => ({ ...base, id, url: `https://www.tiktok.com/@ia.express.test/video/${id}`, ...extra })
  brut.videos = [
    // Le ratio écrit est périmé (les vues ont monté) : refait depuis la médiane.
    variante('1', { vues: 520000, mediane: 26000, ratio: 3 }),
    // Ratio seul, sans médiane : gardé tel quel, et outlier s'il passe les deux seuils.
    variante('2', { vues: 90000, mediane: undefined, ratio: 5.04 }),
    // Assez de ratio mais trop peu de vues : pas un outlier.
    variante('3', { vues: 15000, mediane: 1000, ratio: 15 }),
    variante('4', { vues: 90000, mediane: 'beaucoup', ratio: 'x8' }),
    variante('5', { vues: 90000, mediane: 0, ratio: -2 }),
    variante('6', { vues: 90000, mediane: -40, ratio: null }),
  ]
  writeFileSync(fichier, JSON.stringify(brut))
  const par = new Map((await lireFouille('tiktok', 'moi')).publications.map((p) => [p.id, p]))
  const champs = (id) => ['mediane', 'ratio', 'outlier'].map((k) => par.get(id)[k])
  assert.deepEqual(champs('1'), [26000, 20, true])
  assert.deepEqual(champs('2'), [null, 5, true])
  assert.deepEqual(champs('3'), [1000, 15, false])
  for (const id of ['4', '5', '6']) assert.deepEqual(champs(id), [null, null, false], id)
})

test('YouTube n’a pas de fouille, et un profil inconnu est refusé', async () => {
  const yt = await lireFouille('youtube', 'moi')
  assert.deepEqual([yt.publications.length, yt.suggestions.length, yt.dernierePasse], [0, 0, null])
  await assert.rejects(lireFouille('tiktok', 'inconnu'), /Profil inconnu/)
})
