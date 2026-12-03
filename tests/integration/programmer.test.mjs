// Programmer depuis le Studio : créneaux proposés (règles du skill /planifier), travail « programmer » validé avant de
// lancer Claude, réseaux limités aux comptes de la marque du projet. Jamais de vrai Claude : un faux.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

process.env.HERMES_DONNEES = preparerDonnees()
const faux = path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-claude-programmer.mjs')
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${faux}"`
const { creerApp } = await import('../../server/app.mjs')
const { creneauxDuJour, nuitParis, parisVersIso, prochainCreneau, lirePlanning } = await import('../../server/planning.mjs')

let serveur
let base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
})
after(() => serveur.close())

const appel = (chemin, corps, methode) =>
  fetch(base + chemin, {
    method: methode ?? (corps ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', origin: base },
    body: corps ? JSON.stringify(corps) : undefined,
  })
async function attendre(id) {
  for (let i = 0; i < 150; i++) {
    const t = await (await appel(`/api/travaux/${id}`)).json()
    if (t.statut !== 'en-cours') return t
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Le travail ne finit pas')
}

// Un mardi et un samedi de janvier 2030 (heure d'hiver), vus depuis le lundi 7 à midi.
const MARDI = '2030-01-08'
const SAMEDI = '2030-01-12'
const LUNDI_MIDI = Date.parse(parisVersIso('2030-01-07', '12:00'))
const compte = (cle, cap = 3) => ({ cle, cap })
const IG = compte('moi:instagram')
const TT = compte('moi:tiktok')
const minutes = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3))
const pub = (id, jour, heure, comptes, projet) => ({ id, titre: id, quand: parisVersIso(jour, heure), projet, cibles: comptes.map((c) => ({ compte: c, statut: 'a-publier' })) })

test('créneaux en semaine : midi 12:00 à 13:29 et soir 18:00 à 20:59, minutes non rondes, le soir conseillé', () => {
  const heures = creneauxDuJour({ jour: MARDI, comptes: [IG, TT], publications: [], maintenant: LUNDI_MIDI })
  assert.ok(heures.length >= 4)
  for (const h of heures) {
    const m = minutes(h.heure)
    assert.ok((m >= 12 * 60 && m <= 13 * 60 + 29) || (m >= 18 * 60 && m <= 20 * 60 + 59), `${h.heure} hors des plages`)
    assert.notEqual(m % 5, 0, `${h.heure} est une minute ronde`)
    assert.equal(h.quand, parisVersIso(MARDI, h.heure))
  }
  const conseille = heures.filter((h) => h.conseille)
  assert.equal(conseille.length, 1)
  assert.equal(conseille[0].plage, 'soir')
})

test('créneaux le week-end : matinée 10:00 à 12:59 puis soir 17:00 à 20:59', () => {
  const heures = creneauxDuJour({ jour: SAMEDI, comptes: [IG], publications: [], maintenant: LUNDI_MIDI })
  assert.ok(heures.some((h) => h.plage === 'matinee') && heures.some((h) => h.plage === 'soir'))
  for (const h of heures) {
    const m = minutes(h.heure)
    assert.ok((m >= 10 * 60 && m <= 12 * 60 + 59) || (m >= 17 * 60 && m <= 20 * 60 + 59), `${h.heure} hors des plages`)
  }
  assert.equal(heures.find((h) => h.conseille).plage, 'matinee')
})

test('créneaux : jamais la nuit ni dans le passé, ni à moins de 10 min', () => {
  assert.equal(nuitParis(parisVersIso(MARDI, '22:31')), true)
  assert.equal(nuitParis(parisVersIso(MARDI, '07:29')), true)
  assert.equal(nuitParis(parisVersIso(MARDI, '07:30')), false)
  const soir = Date.parse(parisVersIso(MARDI, '19:30'))
  const heures = creneauxDuJour({ jour: MARDI, comptes: [IG], publications: [], maintenant: soir })
  assert.ok(heures.every((h) => Date.parse(h.quand) > soir + 10 * 60e3))
  assert.ok(heures.every((h) => minutes(h.heure) >= 19 * 60 + 40 && minutes(h.heure) < 22 * 60 + 30))
  assert.deepEqual(creneauxDuJour({ jour: MARDI, comptes: [IG], publications: [], maintenant: Date.parse(parisVersIso(MARDI, '23:00')) }), [])
})

test('créneaux : cap atteint, 30 min autour d’un post, 4 h pour une deuxième vidéo, et le matin s’ouvre', () => {
  const plein = [pub('a', MARDI, '12:04', ['moi:instagram'])]
  assert.deepEqual(creneauxDuJour({ jour: MARDI, comptes: [compte('moi:instagram', 1)], publications: plein, maintenant: LUNDI_MIDI }), [])
  const unSoir = [pub('b', MARDI, '19:07', ['moi:instagram'])]
  const heures = creneauxDuJour({ jour: MARDI, comptes: [IG], publications: unSoir, maintenant: LUNDI_MIDI })
  const t = Date.parse(parisVersIso(MARDI, '19:07'))
  assert.ok(heures.every((h) => Math.abs(Date.parse(h.quand) - t) >= 4 * 3600e3))
  assert.ok(heures.some((h) => h.plage === 'matin'), 'le matin sert à la deuxième vidéo du jour')
  assert.ok(heures.some((h) => h.plage === 'midi'))
  // Sans post ce jour-là, pas de matin.
  assert.ok(creneauxDuJour({ jour: MARDI, comptes: [IG], publications: [], maintenant: LUNDI_MIDI }).every((h) => h.plage !== 'matin'))
})

test('créneaux : libres sur tous les comptes cochés, et le projet qu’on reprogramme ne se gêne pas lui-même', () => {
  const tiktokMidi = [pub('c', MARDI, '12:04', ['moi:tiktok'])]
  const deux = creneauxDuJour({ jour: MARDI, comptes: [IG, TT], publications: tiktokMidi, maintenant: LUNDI_MIDI })
  assert.ok(deux.every((h) => h.plage !== 'midi'), 'TikTok a déjà sa vidéo à midi : le midi n’est plus libre sur les deux')
  const seul = creneauxDuJour({ jour: MARDI, comptes: [IG], publications: tiktokMidi, maintenant: LUNDI_MIDI })
  assert.ok(seul.some((h) => h.plage === 'midi'), 'Instagram seul reste libre à midi')
  const memeProjet = [pub('d', MARDI, '19:07', ['moi:instagram'], 'mon-projet')]
  assert.ok(creneauxDuJour({ jour: MARDI, comptes: [IG], publications: memeProjet, slug: 'mon-projet', maintenant: LUNDI_MIDI }).some((h) => h.plage === 'soir'))
  const p = prochainCreneau({ comptes: [IG, TT], publications: [], maintenant: LUNDI_MIDI })
  assert.equal(p.jour, '2030-01-07')
  assert.equal(creneauxDuJour({ jour: p.jour, comptes: [IG, TT], publications: [], maintenant: LUNDI_MIDI }).find((h) => h.conseille).quand, p.quand)
})

test('route des créneaux : comptes de la marque du projet, heures du jour, prochain créneau', async () => {
  const r = await appel(`/api/planning/creneaux?slug=test-monteur-ia&jour=${MARDI}`)
  assert.equal(r.status, 200)
  const d = await r.json()
  assert.deepEqual(d.marque, { id: 'moi', nom: 'Ma marque' })
  // Ma marque publie sur Instagram et TikTok : pas de YouTube Shorts proposé.
  assert.deepEqual(d.comptes.map((c) => c.plateforme), ['tiktok', 'instagram'])
  assert.ok(d.comptes.every((c) => typeof c.connecte === 'boolean'))
  assert.deepEqual(d.reseaux, ['tiktok', 'instagram'])
  assert.ok(d.heures.length > 0)
  assert.ok(d.prochain?.quand)
  const un = await (await appel(`/api/planning/creneaux?slug=test-monteur-ia&jour=${MARDI}&reseaux=tiktok`)).json()
  assert.deepEqual(un.reseaux, ['tiktok'])
  assert.equal((await appel('/api/planning/creneaux?slug=..%2Fsecret')).status, 404)
  assert.equal((await appel('/api/planning/creneaux?slug=absent')).status, 404)
  assert.equal((await appel('/api/planning/creneaux?slug=test-monteur-ia&jour=demain')).status, 400)
  // Un projet d'une autre marque prend ses comptes à elle.
  const dossier = path.join(process.env.HERMES_CONTENU, 'projets', 'test-cuisine')
  mkdirSync(dossier, { recursive: true })
  writeFileSync(path.join(dossier, 'projet.json'), JSON.stringify({ titre: 'Recette', pole: 'cuisine-lea', type: 'reseaux', format: 'vertical', statut: 'revue' }))
  const cuisine = await (await appel(`/api/planning/creneaux?slug=test-cuisine&jour=${MARDI}`)).json()
  assert.deepEqual(cuisine.comptes.map((c) => c.cle), ['cuisine-lea:tiktok', 'cuisine-lea:instagram', 'cuisine-lea:youtube-shorts'])
})

test('travail programmer : paramètres validés, jamais de commande libre', async () => {
  const futur = parisVersIso('2030-01-08', '19:07')
  const refus = [
    { type: 'programmer', slug: '../x', reseaux: ['tiktok'] },
    { type: 'programmer', slug: 'test-monteur-ia', reseaux: [] },
    { type: 'programmer', slug: 'test-monteur-ia', reseaux: ['tiktok', 'facebook'] },
    { type: 'programmer', slug: 'test-monteur-ia', reseaux: ['tiktok'], quand: 'demain; rm -rf /' },
    { type: 'programmer', slug: 'test-monteur-ia', reseaux: ['tiktok'], quand: parisVersIso('2030-01-08', '23:11') },
    { type: 'programmer', slug: 'test-monteur-ia', reseaux: ['tiktok'], quand: '2020-01-01T18:07:00.000Z' },
    // Les anciens travaux de ressource n'existent plus.
    { type: 'ressource-avis', slug: 'test-monteur-ia' },
    { type: 'ressource', slug: 'test-monteur-ia', mot: 'MONTEUR', mode: 'gratuite' },
  ]
  for (const corps of refus) assert.equal((await appel('/api/travaux', corps)).status, 400, JSON.stringify(corps))
  const { TYPES } = await import('../../server/travaux.mjs')
  assert.equal(TYPES.programmer.preparer({ slug: 'x', reseaux: ['youtube-shorts', 'tiktok'], quand: futur }).commande, `/publication x programmer reseaux=tiktok,youtube-shorts quand=${futur}`)
  assert.equal(TYPES.programmer.preparer({ slug: 'x', reseaux: ['instagram'] }).commande, '/publication x programmer reseaux=instagram quand=auto')
})

test('travail programmer : les étapes défilent et le résultat donne le créneau et les réseaux', async () => {
  const quand = parisVersIso('2030-01-08', '19:07')
  // Ma marque n'a pas de YouTube Shorts : la demande est refusée avant de lancer Claude.
  const refus = await appel('/api/travaux', { type: 'programmer', slug: 'test-monteur-ia', reseaux: ['tiktok', 'youtube-shorts'], quand })
  assert.equal(refus.status, 400)
  assert.match((await refus.json()).erreur ?? '', /Ma marque n’a pas de compte YouTube Shorts/)
  const r = await appel('/api/travaux', { type: 'programmer', slug: 'test-monteur-ia', reseaux: ['tiktok', 'instagram'], quand })
  assert.equal(r.status, 201)
  const lance = await r.json()
  assert.equal(lance.id, 'programmer-test-monteur-ia')
  assert.deepEqual(lance.etapes.map((e) => e.id), ['video', 'textes', 'dossier', 'planning'])
  const t = await attendre(lance.id)
  assert.equal(t.statut, 'fini', t.message)
  assert.equal(t.resultat.quand, quand)
  assert.deepEqual(t.resultat.reseaux, ['tiktok', 'instagram'])
})
