// Les moteurs (tâches planifiées) sur des données éphémères : jamais de réseau, jamais les vraies clés.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const executer = promisify(execFile)
const MOTEURS = path.resolve(import.meta.dirname, '..', '..', 'outils', 'moteurs')
const dossier = preparerDonnees()
const env = (extra = {}) => ({ ...process.env, HERMES_DONNEES: dossier, ...extra })
const lancer = (script, args = [], extra) => executer(process.execPath, [path.join(MOTEURS, script), ...args], { env: env(extra), timeout: 60_000 })
const lire = (...s) => JSON.parse(readFileSync(path.join(dossier, ...s), 'utf8'))

// Une clé Buffer et un hébergement de passage (Supabase) de test, et un canal Buffer pour Instagram de Ma marque : ce
// compte est « branché ». TikTok n'a pas de canal : il reste à poster à la main.
const brancherInstagram = () => {
  const cles = path.join(dossier, '.env-test')
  writeFileSync(cles, 'BUFFER_API_KEY=cle-buffer-de-test-123\nSUPABASE_URL=https://exemple.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=cle-de-test-123\n')
  const comptes = lire('comptes.json')
  const moi = comptes.marques.find((m) => m.id === 'moi')
  moi.comptes = moi.comptes.map((c) => (c.plateforme === 'instagram' ? { ...c, buffer: { canal: 'canal-de-test', nom: 'ma.marque' } } : c))
  writeFileSync(path.join(dossier, 'comptes.json'), JSON.stringify(comptes))
  return cles
}

test('publieur sans aucun compte branché : rien ne part, il se dit « à l’arrêt »', async () => {
  const avant = readFileSync(path.join(dossier, 'publications', 'p-pub3d.json'), 'utf8')
  const { stdout } = await lancer('publier.mjs')
  assert.match(stdout, /Rien à publier/)
  // Il dit une fois ce qui manque à chaque compte.
  assert.match(stdout, /Ma marque instagram : compte instagram de Ma marque non branché : BUFFER_API_KEY manquant/)
  const job = lire('automatisations', 'jobs', 'publieur.json')
  assert.equal(job.sante, 'inactif')
  assert.match(job.derniereErreur, /Aucun compte branché/)
  assert.equal(readFileSync(path.join(dossier, 'publications', 'p-pub3d.json'), 'utf8'), avant)
})

test('publieur avec un compte branché : une cible due sans vidéo passe en erreur, avant tout appel réseau', async () => {
  const comptesAvant = readFileSync(path.join(dossier, 'comptes.json'), 'utf8')
  try {
    const cles = brancherInstagram()
    const quand = new Date(Date.now() - 10 * 60e3).toISOString()
    writeFileSync(path.join(dossier, 'publications', 'due-test.json'), JSON.stringify({
      id: 'due-test', titre: 'Post dû', quand,
      cibles: [{ compte: 'moi:instagram', statut: 'a-publier', fichier: 'projets/absent/publication/instagram/video.mp4' }, { compte: 'moi:tiktok', statut: 'a-publier' }],
    }))
    const { stdout } = await lancer('publier.mjs', [], { HERMES_ENV: cles, HERMES_CONTENU: process.env.HERMES_CONTENU })
    assert.match(stdout, /Vidéo introuvable/)
    assert.doesNotMatch(stdout, /cle-buffer-de-test-123|cle-de-test-123/)
    const pub = lire('publications', 'due-test.json')
    assert.equal(pub.cibles[0].statut, 'erreur')
    // TikTok n'a pas de canal Buffer : la cible reste à poster à la main, intacte.
    assert.equal(pub.cibles[1].statut, 'a-publier')
    assert.equal(lire('automatisations', 'jobs', 'publieur.json').sante, 'erreur')
  } finally {
    writeFileSync(path.join(dossier, 'comptes.json'), comptesAvant)
  }
})

test('publieur --essai : il dit ce qu’il ferait et n’écrit rien', async () => {
  const avant = readFileSync(path.join(dossier, 'automatisations', 'jobs', 'publieur.json'), 'utf8')
  const { stdout } = await lancer('publier.mjs', ['--essai'])
  assert.match(stdout, /\[essai\]/)
  assert.equal(readFileSync(path.join(dossier, 'automatisations', 'jobs', 'publieur.json'), 'utf8'), avant)
})

test('obstacle : dans l’ordre, la clé Buffer, le canal, puis l’hébergement ; les réseaux sans Buffer restent à la main', async () => {
  const { obstacle, voie } = await import('../../outils/moteurs/publier.mjs')
  const marques = [{ id: 'moi', nom: 'Ma marque', comptes: [{ plateforme: 'instagram', buffer: { canal: 'canal-test' } }, { plateforme: 'tiktok' }, { plateforme: 'youtube' }] }]
  const supabase = { SUPABASE_URL: 'https://e.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'y' }
  const r2 = { R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd', R2_PUBLIC_URL: 'https://pub.r2.dev' }
  assert.equal(voie(marques, 'moi', 'instagram'), 'buffer')
  assert.equal(voie(marques, 'moi', 'tiktok'), 'main')
  assert.match(obstacle(marques, 'moi', 'instagram', {}), /BUFFER_API_KEY manquant/)
  assert.match(obstacle(marques, 'moi', 'tiktok', { BUFFER_API_KEY: 'x', ...supabase }), /sans canal Buffer : lance node outils\/buffer\.mjs canaux --ecrire/)
  assert.match(obstacle(marques, 'moi', 'instagram', { BUFFER_API_KEY: 'x' }), /R2_ACCOUNT_ID.*SUPABASE_URL/)
  assert.equal(obstacle(marques, 'moi', 'instagram', { BUFFER_API_KEY: 'x', ...supabase }), null)
  assert.equal(obstacle(marques, 'moi', 'instagram', { BUFFER_API_KEY: 'x', ...r2 }), null)
  // Buffer publie Instagram, TikTok et YouTube Shorts : une vidéo longue YouTube ou LinkedIn partent à la main.
  assert.match(obstacle(marques, 'moi', 'youtube', { BUFFER_API_KEY: 'x', ...supabase }), /à poster à la main/)
  assert.match(obstacle(marques, 'moi', 'linkedin', {}), /à poster à la main/)
  assert.match(obstacle(marques, 'cuisine-lea', 'tiktok', {}), /pas de compte tiktok pour cuisine-lea/)
})

test('voie Buffer : une marque peut avoir son propre compte Buffer, sinon elle prend la clé commune', async () => {
  const { obstacle } = await import('../../outils/moteurs/publier.mjs')
  const marques = [{ id: 'cuisine-lea', nom: 'Cuisine de Léa', comptes: [{ plateforme: 'tiktok', buffer: { canal: 'canal-cl' } }] }]
  const hebergement = { R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd', R2_PUBLIC_URL: 'https://pub.r2.dev' }
  assert.equal(obstacle(marques, 'cuisine-lea', 'tiktok', { BUFFER_API_KEY: 'cle-commune', ...hebergement }), null)
  assert.equal(obstacle(marques, 'cuisine-lea', 'tiktok', { BUFFER_CUISINE_LEA_API_KEY: 'x', ...hebergement }), null)
  assert.match(obstacle(marques, 'cuisine-lea', 'tiktok', hebergement), /BUFFER_API_KEY manquant/)
})

test('relais : une vidéo trop lourde pour Supabase part en copie réencodée sous la limite, l’original intact', async () => {
  const video = path.join(dossier, 'lourde.mp4')
  await executer('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:d=8:r=30', '-f', 'lavfi', '-i', 'sine=d=8', '-shortest', '-c:v', 'libx264', '-b:v', '6M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video])
  const avant = readFileSync(video).length
  const limite = 2 * 1024 * 1024
  assert.ok(avant > limite)
  const { stdout } = await executer(process.execPath, ['--input-type=module', '-e', `
    const { copieRelais } = await import(${JSON.stringify(new URL('../../outils/moteurs/publier.mjs', import.meta.url).href)})
    const c = await copieRelais(${JSON.stringify(video)}, 'essai')
    const { statSync } = await import('node:fs')
    console.log(JSON.stringify({ temporaire: c.temporaire, taille: statSync(c.fichier).size }))
  `], { env: env({ HERMES_RELAIS_MAX_OCTETS: String(limite) }), timeout: 120_000 })
  const r = JSON.parse(stdout.trim().split('\n').pop())
  assert.equal(r.temporaire, true)
  assert.ok(r.taille <= limite && r.taille > limite * 0.5, `copie de ${r.taille} octets`)
  assert.equal(readFileSync(video).length, avant)
})

test('classement de la veille : seules les vidéos inconnues partent, une réponse hors de la niche ou mal formée est ignorée', async () => {
  const { aClasser, lireReponse, sujetsDe, SUJETS_GENERIQUES } = await import('../../outils/moteurs/classer_veille.mjs')
  const pubs = [{ id: '1', compte: 'a' }, { id: '2', compte: 'a' }, { id: '3', compte: 'b' }]
  assert.deepEqual(aClasser(pubs, { videos: { 2: { sujet: 'ia', intemporel: true, raison: null } } }).map((p) => p.id), ['1', '3'])
  // Les sujets permis : ceux de la niche, plus « autre » ; une niche vide prend les sujets génériques.
  const sujets = sujetsDe({ sujets: ['ia', 'code', 'Pas Valide'] })
  assert.deepEqual(sujets, ['ia', 'code', 'autre'])
  assert.deepEqual(sujetsDe({ sujets: [] }), SUJETS_GENERIQUES)
  const reponse = ['1\tia\t1\t', '3\tcode\t0\tsortie de Claude Motion', '9\tia\t1\t', '1\tcuisine\t1\t', 'Voici le classement :'].join('\n')
  assert.deepEqual(lireReponse(reponse, ['1', '3'], sujets), {
    1: { sujet: 'ia', intemporel: true, raison: null },
    3: { sujet: 'code', intemporel: false, raison: 'sortie de Claude Motion' },
  })
  // Sans liste, tout sujet bien formé passe, jamais un sujet mal écrit.
  assert.equal(lireReponse('1\tcuisine\t1\t', ['1'])[1].sujet, 'cuisine')
  assert.deepEqual(lireReponse('1\tPas Un Sujet\t1\t', ['1']), {})
})

test('classement de la veille : la consigne envoyée à Claude décrit la niche de la marque', async () => {
  const { consignes } = await import('../../outils/moteurs/classer_veille.mjs')
  const { POLES } = await import('../ephemeres/preparer.mjs')
  const cuisine = consignes(POLES.poles.find((p) => p.id === 'cuisine-lea'))
  assert.match(cuisine, /Sa marque : Cuisine de Léa\./)
  assert.match(cuisine, /Sa niche : Cuisine du quotidien/)
  assert.match(cuisine, /- recettes : par exemple recette, recettes/)
  assert.match(cuisine, /- autre : rien de ce qui précède/)
  assert.doesNotMatch(cuisine, /[–—]/)
  // Niche encore vide : les sujets génériques, et pas de ligne sur la niche.
  const vide = consignes({ nom: 'Voyage de Tom', niche: { description: '', sujets: [], motsCles: {} } })
  assert.match(vide, /\n- voyage\n/)
  assert.doesNotMatch(vide, /Sa niche/)
})

test('classement de la veille en essai : rien n’est envoyé à Claude ni écrit', async () => {
  const fichier = path.join(dossier, 'veille', 'tiktok', 'analyses.json')
  const avant = (() => { try { return readFileSync(fichier, 'utf8') } catch { return null } })()
  const { stdout } = await lancer('classer_veille.mjs', ['--reseau', 'tiktok', '--essai'])
  assert.match(stdout, /rien de nouveau à classer|paquet de \d+ vidéos, sujets .+, \d+ caractères \(essai/)
  assert.equal((() => { try { return readFileSync(fichier, 'utf8') } catch { return null } })(), avant)
})

