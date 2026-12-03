import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ajouterJours, ajouterMois, decalageLibelle, instant, lundi, parties } from '../../web/src/temps.ts'

test('instant et parties font l’aller-retour à Paris, été comme hiver', () => {
  assert.equal(instant('2026-11-03', 8, 11, 'Europe/Paris'), '2026-11-03T07:11:00.000Z')
  assert.equal(instant('2026-07-14', 8, 11, 'Europe/Paris'), '2026-07-14T06:11:00.000Z')
  assert.deepEqual(parties('2026-11-03T07:11:00.000Z', 'Europe/Paris'), { jour: '2026-11-03', heure: 8, minute: 11 })
})

test('le jour du changement d’heure garde la bonne heure locale', () => {
  // 25/10/2026 : on recule d'une heure à 3 h. 12 h 04 locales = 11 h 04 UTC.
  assert.equal(instant('2026-10-25', 12, 4, 'Europe/Paris'), '2026-10-25T11:04:00.000Z')
  // 29/03/2026 : on avance d'une heure à 2 h. 12 h 04 locales = 10 h 04 UTC.
  assert.equal(instant('2026-03-29', 12, 4, 'Europe/Paris'), '2026-03-29T10:04:00.000Z')
})

test('un même instant tombe sur des jours différents selon le fuseau', () => {
  const t = '2026-11-03T23:30:00.000Z'
  assert.equal(parties(t, 'Europe/Paris').jour, '2026-11-04')
  assert.equal(parties(t, 'America/New_York').jour, '2026-11-03')
})

test('calendrier : jours, mois, lundi, décalage', () => {
  assert.equal(ajouterJours('2026-12-31', 1), '2027-01-01')
  assert.equal(ajouterMois('2026-01-31', 1), '2026-02-01')
  assert.equal(lundi('2026-11-08'), '2026-11-02')
  assert.equal(lundi('2026-11-02'), '2026-11-02')
  assert.equal(decalageLibelle('UTC'), 'UTC+00:00')
  assert.equal(decalageLibelle('Asia/Tokyo'), 'UTC+09:00')
})
