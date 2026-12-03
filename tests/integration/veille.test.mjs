// La veille gratuite (tâche « veille », 8 h et 17 h) sur des données éphémères : faux yt-dlp, faux Claude, jamais le réseau.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const executer = promisify(execFile)
const RACINE = path.resolve(import.meta.dirname, '..', '..')
const MOTEURS = path.join(RACINE, 'outils', 'moteurs')
const EPHEMERES = path.join(RACINE, 'tests', 'ephemeres')
const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
const JOUR = 86400000
const ilYa = (jours) => new Date(Date.now() - jours * JOUR).toISOString()
const ecrire = (segments, valeur) => {
  const f = path.join(dossier, ...segments)
  mkdirSync(path.dirname(f), { recursive: true })
  writeFileSync(f, JSON.stringify(valeur, null, 2))
}
const lire = (...s) => JSON.parse(readFileSync(path.join(dossier, ...s), 'utf8'))
const journalClaude = path.join(dossier, 'faux-claude.log')
const env = (extra = {}) => ({
  ...process.env,
  HERMES_DONNEES: dossier,
  HERMES_YTDLP: path.join(EPHEMERES, 'faux-ytdlp.mjs'),
  HERMES_CLAUDE_CMD: `"${process.execPath}" "${path.join(EPHEMERES, 'faux-claude-classer.mjs')}"`,
  FAUX_CLAUDE_JOURNAL: journalClaude,
  HERMES_VEILLE_PAUSE: '0',
  ...extra,
})
const lancer = (script, args = [], extra) => executer(process.execPath, [path.join(MOTEURS, script), ...args], { env: env(extra), timeout: 60_000 })

// Trois chaînes YouTube : une complète, une sans onglet Shorts (suivie pour Cuisine de Léa), une qui ne répond pas.
ecrire(['veille', 'youtube', 'comptes.json'], {
  comptes: [
    { handle: 'chaine.test', marque: 'moi', niche: true },
    { handle: 'sans.shorts', marque: 'cuisine-lea', niche: true },
    { handle: 'cassee', marque: 'moi', niche: true },
  ],
})
ecrire(['veille', 'youtube', 'publications.json'], {
  dernierScan: ilYa(3),
  publications: [
    { id: 'ys-1aaaaaaa', compte: 'chaine.test', format: 'short', url: 'https://www.youtube.com/shorts/ys-1aaaaaaa', legende: 'Ancien titre', vues: 100, likes: 5, date: ilYa(2), miniature: 'miniatures/ys-1aaaaaaa.jpg' },
    // Sortie de la liste, publiée il y a 150 jours : elle doit rester (l'historique ne se perd pas sous 6 mois).
    { id: 'yv-vieille', compte: 'chaine.test', format: 'long', url: 'https://www.youtube.com/watch?v=yv-vieille', legende: 'Vieille vidéo', vues: 50, date: ilYa(150) },
    // Publiée il y a 200 jours : elle part (jamais plus de 6 mois, quelle que soit la marque).
    { id: 'yv-trop-vieille', compte: 'chaine.test', format: 'short', url: 'https://www.youtube.com/shorts/yv-trop-vieille', legende: 'Très vieille vidéo', vues: 50, date: ilYa(200) },
  ],
})
ecrire(['veille', 'youtube', 'analyses.json'], { videos: { 'ys-1aaaaaaa': { sujet: 'montage', intemporel: true, raison: null } } })

test('veille YouTube : fusion sans perte, une chaîne en panne ne bloque pas les autres, les nouvelles classées par Claude', async () => {
  const { stdout } = await lancer('veille.mjs', ['--reseau', 'youtube', '--force'])
  assert.match(stdout, /Classement par Claude Opus \(effort medium\)/)
  const pubs = lire('veille', 'youtube', 'publications.json')
  const par = new Map(pubs.publications.map((p) => [p.id, p]))
  // Rien ne se perd, la connue est mise à jour par le détail (titre d'origine, pas le titre traduit de la liste).
  assert.ok(par.has('yv-vieille'))
  assert.ok(!par.has('yv-trop-vieille'))
  assert.equal(par.get('ys-1aaaaaaa').vues, 1600)
  assert.equal(par.get('ys-1aaaaaaa').legende, 'Claude monte mes vidéos tout seul')
  assert.equal(par.get('ys-1aaaaaaa').miniature, 'miniatures/ys-1aaaaaaa.jpg')
  assert.equal(par.get('ys-1aaaaaaa').nouveau, undefined)
  for (const id of ['ys-2aaaaaaa', 'ys-3aaaaaaa', 'yl-1aaaaaaa', 'yl-9aaaaaaa']) assert.equal(par.get(id)?.nouveau, true, id)
  assert.equal(par.get('ys-3aaaaaaa').format, 'short')
  assert.equal(par.get('ys-3aaaaaaa').url, 'https://www.youtube.com/shorts/ys-3aaaaaaa')
  assert.equal(par.get('yl-1aaaaaaa').format, 'long')
  assert.equal(par.get('yl-1aaaaaaa').duree, 640)
  assert.ok(pubs.publications.every((p, i, l) => i === 0 || String(p.date) <= String(l[i - 1].date)))
  assert.ok(Date.now() - Date.parse(pubs.dernierScan) < 60_000)
  assert.equal(pubs.scan.comptesOk, 2)

  const comptes = new Map(lire('veille', 'youtube', 'comptes.json').comptes.map((c) => [c.handle, c]))
  assert.equal(comptes.get('chaine.test').abonnes, 12000)
  assert.equal(comptes.get('chaine.test').nom, 'Chaîne Test')
  assert.ok(comptes.get('chaine.test').releveLe)
  assert.equal(comptes.get('chaine.test').medianes.short, 1600)
  assert.equal(comptes.get('cassee').releveLe, undefined)

  // Claude n'a vu que les vidéos inconnues ; ce qu'il avait déjà classé reste tel quel. Chaque vidéo se classe dans
  // les sujets de la niche de la marque de son compte : Ma marque (ia en premier), Cuisine de Léa (recettes en premier).
  const analyses = lire('veille', 'youtube', 'analyses.json').videos
  assert.deepEqual(analyses['ys-1aaaaaaa'], { sujet: 'montage', intemporel: true, raison: null })
  for (const id of ['ys-2aaaaaaa', 'ys-3aaaaaaa', 'yl-1aaaaaaa', 'yv-vieille']) assert.equal(analyses[id]?.sujet, 'ia', id)
  assert.equal(analyses['yl-9aaaaaaa']?.sujet, 'recettes')

  const job = lire('automatisations', 'jobs', 'veille.json')
  assert.equal(job.sante, 'alerte')
  assert.deepEqual(job.metriques.map((m) => [m.label, m.valeur]), [['YouTube', '2/3'], ['TikTok', 'non lancé'], ['Instagram', 'non lancé'], ['Nouvelles, classées', '4, 5']])
  assert.match(job.derniereErreur, /YouTube : @cassee/)

  // Hermes lit le fichier tel quel ; un Short se compare à la médiane des Shorts de sa chaîne.
  const { lireVeille } = await import('../../server/reseaux.mjs')
  const veille = await lireVeille('youtube')
  const short = veille.publications.find((p) => p.id === 'ys-3aaaaaaa')
  assert.equal(short.mediane, 1600)
  assert.equal(short.format, 'short')
  assert.equal(short.sujet, 'ia')
})

test('veille : un réseau relevé il y a moins de 90 min est sauté, sauf avec --force', async () => {
  const avant = readFileSync(path.join(dossier, 'veille', 'youtube', 'publications.json'), 'utf8')
  const { stdout } = await lancer('veille.mjs', ['--reseau', 'youtube', '--sans-classement'])
  assert.match(stdout, /saute : déjà relevé il y a \d+ min/)
  assert.equal(readFileSync(path.join(dossier, 'veille', 'youtube', 'publications.json'), 'utf8'), avant)
})

test('veille TikTok sans navigateur : les vidéos connues récentes sont remises à jour par yt-dlp, sans rien perdre', async () => {
  const pubs = lire('veille', 'tiktok', 'publications.json')
  const nb = pubs.publications.length
  pubs.publications.push({ id: '7000000000000000001', compte: 'astucesia.test', url: 'https://www.tiktok.com/@astucesia.test/video/7000000000000000001', legende: 'Récente', vues: 100, likes: 1, date: ilYa(3), nouveau: true })
  ecrire(['veille', 'tiktok', 'publications.json'], pubs)
  const { stdout } = await lancer('veille.mjs', ['--reseau', 'tiktok', '--sans-navigateur', '--force', '--sans-classement'])
  assert.match(stdout, /tiktok @astucesia\.test : 1 vidéo\(s\) connue\(s\) remise\(s\) à jour/)
  const apres = lire('veille', 'tiktok', 'publications.json')
  // Rien ne se perd, sauf les vidéos de plus de 6 mois (JOURS_MAX), quelle que soit la marque du compte.
  const { JOURS_MAX } = await import('../../outils/moteurs/veille_commun.mjs')
  assert.equal(JOURS_MAX, 180)
  // Une vidéo refaite (scriptes.json) ou envoyée à la main (inspirations.json) reste, même vieille.
  const lireSi = (f, defaut) => (existsSync(path.join(dossier, 'veille', 'tiktok', f)) ? lire('veille', 'tiktok', f) : defaut)
  const gardees = new Set([...Object.keys(lireSi('scriptes.json', {}).ids ?? {}), ...(lireSi('inspirations.json', {}).videos ?? []).map((v) => v.id)])
  const tropVieilles = pubs.publications.filter((p) => !gardees.has(p.id) && Date.parse(p.date) < Date.now() - JOURS_MAX * JOUR)
  assert.ok(tropVieilles.length > 0)
  assert.equal(apres.publications.length, nb + 1 - tropVieilles.length)
  assert.ok(!apres.publications.some((p) => tropVieilles.some((v) => v.id === p.id)))
  const r = apres.publications.find((p) => p.id === '7000000000000000001')
  assert.deepEqual([r.vues, r.likes, r.partages, r.enregistrements, r.duree], [5000, 400, 7, 30, 33])
  // Pas de liste relevée : « nouveau » et dernierScan ne bougent pas.
  assert.equal(r.nouveau, true)
  assert.equal(apres.dernierScan, pubs.dernierScan)
  const astucesia = lire('veille', 'tiktok', 'comptes.json').comptes.find((c) => c.handle === 'astucesia.test')
  assert.ok(astucesia.majLe && !astucesia.releveLe)
  const job = lire('automatisations', 'jobs', 'veille.json')
  assert.equal(job.metriques[1].valeur, '0/3')
  assert.equal(job.sante, 'alerte')
})

test('veille --essai : dit ce qui serait relevé, n’écrit rien et n’appelle personne', async () => {
  const fichiers = ['veille/youtube/publications.json', 'veille/tiktok/publications.json', 'automatisations/jobs/veille.json']
  const avant = fichiers.map((f) => readFileSync(path.join(dossier, f), 'utf8'))
  const appels = existsSync(journalClaude) ? readFileSync(journalClaude, 'utf8') : ''
  const { stdout } = await lancer('veille.mjs', ['--essai', '--force'], { HERMES_YTDLP: path.join(dossier, 'absent.mjs') })
  assert.match(stdout, /ESSAI/)
  assert.match(stdout, /youtube @chaine\.test \(moi\) : https:\/\/www\.youtube\.com\/@chaine\.test\/shorts et \/videos/)
  assert.match(stdout, /tiktok @astucesia\.test \(moi\) : https:\/\/www\.tiktok\.com\/@astucesia\.test/)
  assert.deepEqual(fichiers.map((f) => readFileSync(path.join(dossier, f), 'utf8')), avant)
  assert.equal(existsSync(journalClaude) ? readFileSync(journalClaude, 'utf8') : '', appels)
})

test('classement en lot : 250 vidéos partent en deux paquets à Claude, une réponse parasite est ignorée, le tiret long effacé', async () => {
  const autre = mkdtempSync(path.join(os.tmpdir(), 'hermes-classer-'))
  const publications = Array.from({ length: 250 }, (_, i) => ({ id: `c-${i}`, compte: 'createur.test', legende: i === 7 ? 'Claude Design vient de sortir' : `Vidéo ${i}`, date: ilYa(i % 30), duree: 20 }))
  mkdirSync(path.join(autre, 'veille', 'instagram'), { recursive: true })
  writeFileSync(path.join(autre, 'veille', 'instagram', 'publications.json'), JSON.stringify({ publications }))
  writeFileSync(path.join(autre, 'veille', 'instagram', 'comptes.json'), JSON.stringify({ comptes: [{ handle: 'createur.test', note: 'IA en français' }] }))
  const journal = path.join(autre, 'appels.log')
  const { stdout } = await lancer('classer_veille.mjs', ['--reseau', 'instagram'], { HERMES_DONNEES: autre, FAUX_CLAUDE_JOURNAL: journal })
  assert.match(stdout, /200 sur 200 vidéos classées/)
  assert.match(stdout, /50 sur 50 vidéos classées/)
  assert.deepEqual(readFileSync(journal, 'utf8').trim().split('\n'), ['200', '50'])
  const analyses = JSON.parse(readFileSync(path.join(autre, 'veille', 'instagram', 'analyses.json'), 'utf8'))
  assert.equal(Object.keys(analyses.videos).length, 250)
  assert.deepEqual(analyses.videos['c-7'], { sujet: 'ia', intemporel: false, raison: 'annonce d’un produit , récent' })
  assert.ok(analyses.maj)
  // Second passage : plus rien à classer, Claude n'est pas rappelé.
  const second = await lancer('classer_veille.mjs', ['--reseau', 'instagram'], { HERMES_DONNEES: autre, FAUX_CLAUDE_JOURNAL: journal })
  assert.match(second.stdout, /rien de nouveau à classer/)
  assert.equal(readFileSync(journal, 'utf8').trim().split('\n').length, 2)
})

test('classement : la commande par défaut est Claude Opus, effort medium, sur l’abonnement', async () => {
  const { COMMANDE_CLAUDE } = await import('../../outils/moteurs/classer_veille.mjs')
  assert.equal(COMMANDE_CLAUDE, 'claude -p --model opus --effort medium')
})

test('TikTok : lecture des réponses item_list du site et de la page du profil', async () => {
  const { depuisItemList, lireProfilPage, depuisDetail } = await import('../../outils/moteurs/veille_tiktok_navigateur.mjs')
  const corps = {
    hasMore: true,
    itemList: [
      { id: '7700000000000000001', desc: 'Claude a codé mon site', createTime: 1793461131, video: { duration: 31, originCover: 'https://p16.tiktokcdn.com/a.jpg', cover: 'https://p16.tiktokcdn.com/b.jpg' }, stats: { playCount: 2147483647, diggCount: 10, commentCount: 2, shareCount: 1, collectCount: 4 }, statsV2: { playCount: '3100000000', diggCount: '10400', commentCount: '138', shareCount: '1101', collectCount: '1984' }, author: { uniqueId: 'Createur.Test' }, authorStats: { followerCount: 1539 } },
      { id: '7700000000000000002', desc: 'Carrousel', createTime: 1793000000, imagePost: { cover: { imageURL: { urlList: ['https://p16.tiktokcdn.com/c.jpg'] } } }, stats: { playCount: 50 }, author: { uniqueId: 'createur.test' } },
      { id: '7700000000000000003', desc: 'Repost d’un autre', createTime: 1793000000, stats: { playCount: 9 }, author: { uniqueId: 'quelquun' } },
      { id: 'pas-un-id', desc: 'x', createTime: 1793000000 },
    ],
  }
  const lu = depuisItemList(corps, 'createur.test')
  assert.equal(lu.hasMore, true)
  assert.equal(lu.abonnes, 1539)
  assert.deepEqual(lu.videos.map((v) => v.id), ['7700000000000000001', '7700000000000000002'])
  const [v, photo] = lu.videos
  assert.deepEqual([v.vues, v.likes, v.commentaires, v.partages, v.enregistrements, v.duree], [3100000000, 10400, 138, 1101, 1984, 31])
  assert.equal(v.url, 'https://www.tiktok.com/@createur.test/video/7700000000000000001')
  assert.equal(v.miniatureDistante, 'https://p16.tiktokcdn.com/a.jpg')
  assert.equal(v.date, new Date(1793461131 * 1000).toISOString())
  assert.equal(photo.url, 'https://www.tiktok.com/@createur.test/photo/7700000000000000002')
  assert.equal(photo.duree, undefined)
  assert.equal(photo.miniatureDistante, 'https://p16.tiktokcdn.com/c.jpg')
  assert.deepEqual(depuisItemList({ statusCode: 0 }, 'x').videos, [])

  const page = JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.user-detail': { userInfo: { user: { nickname: 'Createur Test' }, stats: { followerCount: 1539, videoCount: 57 }, statsV2: { followerCount: '1540' } } } } })
  assert.deepEqual(lireProfilPage(page), { abonnes: 1540, nbVideos: 57, nom: 'Createur Test' })
  assert.equal(lireProfilPage('pas du json'), null)
  assert.equal(depuisDetail({ id: '77', view_count: 5 }, 'a'), null)
  assert.equal(depuisDetail({ id: '7700000000000000009', view_count: 5, timestamp: 1793000000 }, 'a').vues, 5)
})

test('YouTube : liste rapide et détail yt-dlp, un direct à venir est ignoré', async () => {
  const { depuisListe, depuisDetail, urlChaine } = await import('../../outils/moteurs/veille_youtube.mjs')
  assert.equal(urlChaine('@chaine.demo'), 'https://www.youtube.com/@chaine.demo')
  assert.equal(urlChaine('https://www.youtube.com/@chaine.demo/shorts'), 'https://www.youtube.com/@chaine.demo')
  assert.equal(urlChaine('UCaaaabbbbccccddddeeeeff'), 'https://www.youtube.com/channel/UCaaaabbbbccccddddeeeeff')
  assert.equal(urlChaine('a b'), null)
  const liste = depuisListe({ channel: 'Chaîne Démo', channel_follower_count: 67400, entries: [
    { id: '-xYzAbC1234', view_count: 801, thumbnails: [{ url: 'https://i.ytimg.com/a.jpg', height: 608 }, { url: 'https://i.ytimg.com/b.jpg', height: 720 }] },
    { id: 'zzzzzzzzzzz', live_status: 'is_upcoming' },
  ] }, 'shorts')
  assert.deepEqual([liste.nom, liste.abonnes, liste.entrees.length], ['Chaîne Démo', 67400, 1])
  assert.deepEqual(liste.entrees[0], { id: '-xYzAbC1234', format: 'short', vues: 801, duree: undefined, url: 'https://www.youtube.com/shorts/-xYzAbC1234', miniatureDistante: 'https://i.ytimg.com/b.jpg' })
  const d = depuisDetail({ id: '-xYzAbC1234', title: '6 commandes Claude Code', upload_date: '20261103', view_count: 820, like_count: 12, comment_count: null, duration: 27 }, 'chaine.demo', liste.entrees[0])
  assert.deepEqual([d.date, d.vues, d.likes, d.commentaires, d.duree, d.legende], ['2026-11-03T12:00:00.000Z', 820, 12, undefined, 27, '6 commandes Claude Code'])
  assert.equal(depuisDetail({ id: 'x', title: 'Direct', live_status: 'is_live', timestamp: 1 }, 'm'), null)
})

test('Dernières vidéos : tout le profil, flops compris, la plus récente d’abord ; un compte secondaire compte aussi', async () => {
  ecrire(['veille', 'tiktok', 'comptes.json'], {
    comptes: lire('veille', 'tiktok', 'comptes.json').comptes.map((c) => (c.handle === 'psy.test' ? { ...c, releveLe: ilYa(0.1) } : c)),
  })
  const { lireDernieres } = await import('../../server/dernieres.mjs')
  const d = await lireDernieres('tiktok', 'moi')
  assert.deepEqual(d.comptes.map((c) => c.handle), ['astucesia.test', 'psy.test'])
  assert.ok(d.publications.length > 0 && d.publications.every((p) => ['astucesia.test', 'psy.test'].includes(p.compte)))
  assert.ok(d.publications.every((p, i, l) => i === 0 || p.date <= l[i - 1].date))
  // Les flops restent : une vidéo sous la médiane de son compte est bien là.
  assert.ok(d.publications.some((p) => p.ratio !== null && p.ratio < 1))
  const psy = d.comptes.find((c) => c.handle === 'psy.test')
  assert.equal(psy.videos, 2)
  assert.ok(psy.releveLe)
  assert.equal(psy.derniereVideo, d.publications.find((p) => p.compte === 'psy.test').date)
  // Tendances sert Cuisine de Léa et, en second, Voyage de Tom.
  assert.deepEqual((await lireDernieres('tiktok', 'voyage-tom')).comptes.map((c) => c.handle), ['tendances.test'])
  await assert.rejects(lireDernieres('tiktok', 'inconnu'), /Profil inconnu/)
  await assert.rejects(lireDernieres('vine', 'moi'), /Réseau inconnu/)
})
