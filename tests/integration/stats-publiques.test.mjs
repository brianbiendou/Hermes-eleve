import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const JOUR = 86400000
const ilYa = (j) => new Date(Date.now() - j * JOUR).toISOString()

test('stats publiques : sommes des vidéos du mois, évolution, vues par jour, rien d’inventé', async () => {
  const { calculerStats } = await import('../../outils/moteurs/stats_publiques.mjs')
  const s = calculerStats({
    handle: 'moi', abonnes: 1200,
    videos: [
      { id: 'a', url: 'https://www.tiktok.com/@moi/video/a', legende: 'La meilleure', date: ilYa(2), vues: 9000, likes: 100, commentaires: 5, partages: 3, enregistrements: 2 },
      { id: 'b', url: 'https://www.tiktok.com/@moi/video/b', legende: 'Une autre', date: ilYa(10), vues: 1000, likes: 10, commentaires: 1, partages: 0, enregistrements: 0 },
      { id: 'c', url: 'https://www.tiktok.com/@moi/video/c', legende: 'Le mois d’avant', date: ilYa(40), vues: 5000 },
      { id: 'd', url: 'https://www.tiktok.com/@moi/video/d', legende: 'Trop vieille', date: ilYa(90), vues: 99999 },
    ],
  })
  assert.deepEqual([s.source, s.abonnes, s.videos30j, s.vues30j, s.vues30jAvant, s.likes30j, s.interactions30j], ['public', 1200, 2, 10000, 5000, 110, 121])
  assert.equal(s.meilleure.legende, 'La meilleure')
  assert.equal(s.parJour.length, 30)
  assert.equal(s.parJour.reduce((a, j) => a + j.vues, 0), 10000)
  // Sans enregistrements connus (Instagram), le champ reste null.
  const ig = calculerStats({ handle: 'moi', abonnes: null, videos: [{ id: 'x', date: ilYa(1), vues: 10, likes: 1 }] })
  assert.deepEqual([ig.abonnes, ig.enregistrements30j, ig.vues30jAvant], [null, null, null])
})

test('lireStats : un relevé public garde ses inconnus à null au lieu de zéros', async () => {
  const dossier = preparerDonnees()
  mkdirSync(path.join(dossier, 'stats', 'moi'), { recursive: true })
  writeFileSync(path.join(dossier, 'stats', 'moi', 'tiktok.json'), JSON.stringify({ source: 'public', handle: 'moi', abonnes: 52100, vues30j: 700000, videos30j: 3, likes30j: 11000, parJour: [{ date: '2026-11-05', vues: 5 }] }))
  process.env.HERMES_DONNEES = dossier
  const { lireStats } = await import(`../../server/reseaux.mjs?pub=${Date.now()}`)
  const r = await lireStats('tiktok', 'moi')
  assert.equal(r.stats.source, 'public')
  assert.deepEqual([r.stats.abonnes, r.stats.vues30j, r.stats.videos30j, r.stats.gagnes30j, r.stats.atteints30j, r.stats.clicsLien30j, r.stats.enregistrements30j], [52100, 700000, 3, null, null, null, null])
})

test('stats publiques : un relevé garde les vidéos déjà connues, sans doublon, et note les abonnés du jour', async () => {
  const { calculerStats } = await import('../../outils/moteurs/stats_publiques.mjs')
  const maintenant = Date.parse('2026-11-05T18:00:00Z')
  const precedent = {
    // Ancien format : pas d'id, la vidéo est reconnue à son adresse.
    videos: [{ url: 'https://www.tiktok.com/@moi/video/1', legende: 'Ancienne', date: '2026-08-01T10:00:00Z', vues: 500 }, { url: 'https://www.tiktok.com/@moi/video/2', legende: 'Récente', date: '2026-11-01T10:00:00Z', vues: 10 }],
    historique: [{ date: '2026-11-04', abonnes: 100, vues: 510 }],
  }
  const s = calculerStats({ handle: 'moi', abonnes: 112, maintenant, precedent, videos: [{ id: '2', url: 'https://www.tiktok.com/@moi/video/2', legende: 'Récente', date: '2026-11-01T10:00:00Z', vues: 90, likes: 4 }] })
  assert.deepEqual(s.videos.map((v) => [v.legende, v.vues]), [['Récente', 90], ['Ancienne', 500]])
  assert.equal(s.videos[0].likes, 4)
  assert.deepEqual(s.historique.map((h) => [h.date, h.abonnes]), [['2026-11-04', 100], ['2026-11-05', 112]])
})

test('stats globales : chaque profil sur chaque réseau, avec ses vidéos', async () => {
  const dossier = preparerDonnees()
  mkdirSync(path.join(dossier, 'stats', 'moi'), { recursive: true })
  writeFileSync(path.join(dossier, 'stats', 'moi', 'tiktok.json'), JSON.stringify({ source: 'public', handle: 'moi', abonnes: 10, videos: [{ id: 'a', url: 'https://www.tiktok.com/@moi/video/a', legende: 'Une', date: ilYa(1), vues: 50, likes: 2 }] }))
  process.env.HERMES_DONNEES = dossier
  const { lireStatsGlobales } = await import(`../../server/reseaux.mjs?glob=${Date.now()}`)
  const { comptes } = await lireStatsGlobales()
  const tt = comptes.find((c) => c.marque === 'moi' && c.plateforme === 'tiktok')
  assert.equal(tt.abonnes, 10)
  assert.deepEqual(tt.videos.map((v) => [v.id, v.vues, v.likes, v.enregistrements]), [['a', 50, 2, null]])
})

test('relierPlanning : une cible publiée sans lien (ou programmée à la main) reçoit le lien du profil public, jamais une autre vidéo', async () => {
  const { relierPlanning } = await import('../../outils/moteurs/stats_publiques.mjs')
  const { mkdtempSync, readFileSync } = await import('node:fs')
  const os = await import('node:os')
  const dossier = mkdtempSync(path.join(os.tmpdir(), 'hermes-relier-'))
  const quand = '2026-11-05T18:41:00.000Z'
  writeFileSync(path.join(dossier, 'tele.json'), JSON.stringify({ id: 'tele', titre: 'Les gens hackent leur télé avec Claude Code', quand, cibles: [
    { compte: 'moi:tiktok', statut: 'publie' },
    { compte: 'moi:instagram', statut: 'programme' },
    { compte: 'moi:youtube-shorts', statut: 'programme', idPost: 'suivi-par-buffer' },
    { compte: 'cuisine-lea:tiktok', statut: 'publie' },
  ] }))
  writeFileSync(path.join(dossier, 'avenir.json'), JSON.stringify({ id: 'avenir', titre: 'Plus tard télé', quand: '2099-01-01T10:00:00.000Z', cibles: [{ compte: 'moi:tiktok', statut: 'programme' }] }))
  const videos = [
    { url: 'https://www.tiktok.com/@moi/video/1', date: '2026-11-05T18:43:00.000Z', legende: 'Les gens hackent leur télé' },
    { url: 'https://www.tiktok.com/@moi/video/2', date: '2026-11-05T18:40:00.000Z', legende: '#partenariat sans rapport' },
  ]
  const r = await relierPlanning({ marque: 'moi', reseau: 'tiktok', videos, dossier, maintenant: Date.parse('2026-11-05T21:00:00Z') })
  assert.deepEqual(r.map((x) => x.lien), ['https://www.tiktok.com/@moi/video/1'])
  const tele = JSON.parse(readFileSync(path.join(dossier, 'tele.json'), 'utf8'))
  assert.deepEqual(tele.cibles.map((c) => [c.statut, c.lien ?? null]), [['publie', 'https://www.tiktok.com/@moi/video/1'], ['programme', null], ['programme', null], ['publie', null]])
  const ig = await relierPlanning({ marque: 'moi', reseau: 'instagram', videos: [{ url: 'https://www.instagram.com/reel/X/', date: '2026-11-05T18:41:52.000Z', legende: 'Ta télé, hackée avec Claude' }], dossier, maintenant: Date.parse('2026-11-05T21:00:00Z') })
  assert.equal(ig.length, 1)
  assert.equal(JSON.parse(readFileSync(path.join(dossier, 'avenir.json'), 'utf8')).cibles[0].statut, 'programme')
})
