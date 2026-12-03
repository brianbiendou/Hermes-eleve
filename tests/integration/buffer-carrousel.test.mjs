// Carrousels d'images : du dossier de publication au Planning, puis programmés dans Buffer par le publieur
// (faux Buffer, faux Supabase), images dans l'ordre, mises aux normes du réseau, retirées du bucket après la sortie.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'

const executer = promisify(execFile)
const ffmpeg = (args) => executer('ffmpeg', ['-v', 'error', '-y', ...args])
const PUBLIER = path.resolve(import.meta.dirname, '..', '..', 'outils', 'moteurs', 'publier.mjs')
const racine = mkdtempSync(path.join(os.tmpdir(), 'hermes-carrousel-'))
const donnees = path.join(racine, 'donnees')
const contenu = path.join(racine, 'contenu')
const projet = path.join(contenu, 'projets', 'essai-car')
const publication = path.join(projet, 'publication')
process.env.HERMES_DONNEES = donnees
process.env.HERMES_CONTENU = contenu
process.env.HERMES_ENV = path.join(racine, '.env')

const posts = new Map()
const appels = []
const stockage = { deposes: new Map(), types: new Map(), retires: [] }
let serveur
let base

// Le jour de Paris dans n jours (AAAA-MM-JJ).
const jourDans = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(Date.now() + n * 86400e3)
const JOUR = jourDans(2)
let ID // id de la publication créée par l'envoi au Planning

async function dimensions(octets) {
  const f = path.join(racine, `sonde-${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`)
  writeFileSync(f, octets)
  const { stdout } = await executer('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,codec_name', '-of', 'csv=p=0', f])
  return stdout.trim()
}

before(async () => {
  serveur = createServer(async (req, res) => {
    const morceaux = []
    for await (const m of req) morceaux.push(m)
    const corps = Buffer.concat(morceaux)
    if (req.url.startsWith('/storage/')) {
      const cle = decodeURIComponent(req.url.split('/publications/')[1])
      if (req.method === 'DELETE') stockage.retires.push(cle)
      else {
        stockage.deposes.set(cle, corps)
        stockage.types.set(cle, req.headers['content-type'])
      }
      res.end('{}')
      return
    }
    const { query, variables } = JSON.parse(corps.toString('utf8'))
    const repondre = (data) => res.end(JSON.stringify({ data }))
    if (query.includes('createPost')) {
      const id = `post-${posts.size + 1}`
      posts.set(id, { id, status: 'scheduled', dueAt: variables.input.dueAt, input: variables.input })
      appels.push({ type: 'create', id, input: variables.input })
      return repondre({ createPost: { post: { id, status: 'scheduled', dueAt: variables.input.dueAt } } })
    }
    if (query.includes('editPost')) {
      const p = posts.get(variables.i.id)
      p.dueAt = variables.i.dueAt
      if (variables.i.assets) p.input.assets = variables.i.assets
      appels.push({ type: 'edit', id: p.id, input: variables.i })
      return repondre({ editPost: { post: { id: p.id, dueAt: p.dueAt } } })
    }
    if (query.includes('deletePost')) {
      posts.delete(variables.i.id)
      appels.push({ type: 'delete', id: variables.i.id })
      return repondre({ deletePost: { __typename: 'DeletePostSuccess' } })
    }
    if (query.includes('post(input')) {
      appels.push({ type: 'lecture', id: variables.id })
      if (!posts.has(variables.id)) return res.end(JSON.stringify({ errors: [{ message: 'Post not found', extensions: { code: 'NOT_FOUND' } }], data: null }))
      return repondre({ post: posts.get(variables.id) })
    }
    res.statusCode = 400
    res.end('{"errors":[{"message":"requête inconnue"}]}')
  })
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${serveur.address().port}`
  mkdirSync(path.join(donnees, 'publications'), { recursive: true })
  writeFileSync(path.join(donnees, 'comptes.json'), JSON.stringify({ marques: [{ id: 'cuisine-lea', nom: 'Cuisine de Léa', comptes: [
    { plateforme: 'instagram', cap: 4, buffer: { canal: 'canal-ig-rc' } },
    { plateforme: 'tiktok', cap: 4, buffer: { canal: 'canal-tt-rc' } },
    { plateforme: 'youtube-shorts', cap: 4, buffer: { canal: 'canal-yt-rc' } },
  ] }] }))
  writeFileSync(path.join(racine, '.env'), `BUFFER_CUISINE_LEA_API_KEY=cle-buffer-rc-de-test-123\nSUPABASE_URL=${base}\nSUPABASE_SERVICE_ROLE_KEY=cle-supabase-de-test-123\n`)
  // Trois images communes aux deux réseaux : un JPEG 4:5, un PNG transparent, un JPEG 9:16.
  for (const d of ['slides', 'instagram', 'tiktok']) mkdirSync(path.join(publication, d), { recursive: true })
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=1080x1350', '-frames:v', '1', '-update', '1', path.join(publication, 'slides', '01.jpg')])
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=red@0.0:size=600x750,format=rgba', '-f', 'lavfi', '-i', 'testsrc=size=300x300', '-filter_complex', '[0:v][1:v]overlay=150:200,format=rgba', '-frames:v', '1', '-update', '1', path.join(publication, 'slides', '02.png')])
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=1080x1920', '-frames:v', '1', '-update', '1', path.join(publication, 'slides', '03.jpg')])
  writeFileSync(path.join(publication, 'instagram', 'legende.txt'), 'Trois signes qu’il ment. Lien en bio.\n#couple')
  writeFileSync(path.join(publication, 'tiktok', 'legende.txt'), 'Trois signes qu’il ment #couple')
  writeFileSync(path.join(projet, 'projet.json'), JSON.stringify({ titre: 'Trois signes qu’il ment', pole: 'cuisine-lea', type: 'pub', format: 'carrousel', statut: 'publication', creeLe: '2026-12-01' }))
  const slides = ['slides/01.jpg', 'slides/02.png', 'slides/03.jpg']
  writeFileSync(path.join(publication, 'plan.json'), JSON.stringify({ entrees: [
    { id: 'ig', plateforme: 'instagram', compte: 'cuisine-lea', fichiers: slides, legende: 'instagram/legende.txt', date: JOUR, heure: '19:07', statut: 'a-publier' },
    { id: 'tt', plateforme: 'tiktok', compte: 'cuisine-lea', fichiers: slides, legende: 'tiktok/legende.txt', titre: 'Trois signes qu’il ment', date: JOUR, heure: '19:07', statut: 'a-publier' },
  ] }))
})
after(() => serveur?.close())

const lirePub = (id) => JSON.parse(readFileSync(path.join(donnees, 'publications', `${id}.json`), 'utf8'))
const passage = (args = [], env = {}) => executer(process.execPath, [PUBLIER, ...args], {
  env: { ...process.env, HERMES_BUFFER_API: base, ...env },
  timeout: 60_000,
})

test('envoi au Planning : la liste ordonnée des images suit, la carte prend la première image', async () => {
  const { importerProjet, lirePlanning } = await import('../../server/planning.mjs')
  const { lireProjetBrut } = await import('../../server/atelier/contenu-planning.mjs')
  assert.deepEqual(await importerProjet('essai-car', lireProjetBrut), { publications: 1, ignores: 0 })
  ID = readdirSync(path.join(donnees, 'publications'))[0].replace(/\.json$/, '')
  const p = lirePub(ID)
  assert.deepEqual(p.cibles.map((c) => c.compte), ['cuisine-lea:instagram', 'cuisine-lea:tiktok'])
  for (const c of p.cibles) {
    assert.deepEqual(c.fichiers, ['projets/essai-car/publication/slides/01.jpg', 'projets/essai-car/publication/slides/02.png', 'projets/essai-car/publication/slides/03.jpg'])
    assert.equal(c.fichier, undefined)
  }
  assert.equal(p.cibles[1].titre, 'Trois signes qu’il ment')
  const vue = (await lirePlanning()).publications.find((x) => x.id === ID)
  assert.equal(vue.carrousel, 3)
  assert.match(vue.miniature, /^\/media\/contenu\/projets\/essai-car\/publication\/slides\/01\.jpg\?v=\d+$/)
})

test('essai à blanc : la requête Buffer du carrousel est montrée, rien n’est envoyé ni écrit', async () => {
  const avant = readFileSync(path.join(donnees, 'publications', `${ID}.json`), 'utf8')
  const { stdout } = await passage(['--essai'])
  assert.doesNotMatch(stdout, /cle-buffer-rc-de-test-123|cle-supabase-de-test-123/)
  assert.match(stdout, /Programmerait dans Buffer .*carrousel de 3 images/)
  assert.match(stdout, /03\.jpg \(1080x1920 hors des proportions d’Instagram/)
  assert.match(stdout, /02\.png \(PNG converti en JPEG, transparence posée sur du blanc\)/)
  const requetes = stdout.split('\n').filter((l) => l.includes('createPost {')).map((l) => JSON.parse(l.slice(l.indexOf('{'))))
  assert.equal(requetes.length, 2)
  const [ig, tt] = requetes
  assert.equal(ig.channelId, 'canal-ig-rc')
  assert.equal(ig.mode, 'customScheduled')
  assert.deepEqual(ig.metadata, { instagram: { type: 'post', shouldShareToFeed: true } })
  assert.deepEqual(tt.metadata, { tiktok: { title: 'Trois signes qu’il ment' } })
  assert.equal(ig.assets.length, 3)
  assert.ok(ig.assets.every((a, i) => Object.keys(a).join() === 'image' && a.image.url.includes(`/instagram/0${i + 1}-`)))
  assert.equal(appels.length, 0)
  assert.equal(stockage.deposes.size, 0)
  assert.equal(readFileSync(path.join(donnees, 'publications', `${ID}.json`), 'utf8'), avant)
})

test('programmé dans Buffer : les images dans l’ordre, aux normes de chaque réseau, un post par réseau', async () => {
  const { stdout } = await passage()
  assert.doesNotMatch(stdout, /cle-buffer-rc-de-test-123|cle-supabase-de-test-123/)
  const p = lirePub(ID)
  assert.deepEqual(p.cibles.map((c) => c.statut), ['programme', 'programme'], JSON.stringify(p.cibles))
  const crees = appels.filter((a) => a.type === 'create')
  assert.equal(crees.length, 2)
  for (const [i, c] of p.cibles.entries()) {
    const plateforme = c.compte.split(':')[1]
    assert.equal(c.hebergements.length, 3)
    assert.ok(c.hebergements.every((k, n) => k.startsWith(`essai-car/${ID}/${plateforme}/0${n + 1}-`) && k.endsWith('.jpg')))
    assert.equal(c.hebergement, undefined)
    const input = posts.get(c.idPost).input
    assert.equal(input.dueAt, p.quand)
    assert.equal(input.schedulingType, 'automatic')
    assert.deepEqual(input.assets.map((a) => a.image.url), c.hebergements.map((k) => `${base}/storage/v1/object/public/publications/${k}`))
    assert.ok(!input.assets.some((a) => a.video), 'aucune vidéo dans un carrousel')
    assert.equal(input.text, readFileSync(path.join(publication, plateforme, 'legende.txt'), 'utf8').trim())
    assert.equal(crees[i].input.channelId, plateforme === 'instagram' ? 'canal-ig-rc' : 'canal-tt-rc')
  }
  const [ig, tt] = p.cibles.map((c) => c.hebergements)
  assert.ok([...ig, ...tt].every((k) => stockage.types.get(k) === 'image/jpeg'))
  // Instagram : la 9:16 est posée entière sur un fond 4:5 ; TikTok la garde telle quelle.
  assert.equal(await dimensions(stockage.deposes.get(ig[2])), 'mjpeg,1080,1350')
  assert.deepEqual(stockage.deposes.get(tt[2]), readFileSync(path.join(publication, 'slides', '03.jpg')))
  assert.deepEqual(stockage.deposes.get(tt[0]), readFileSync(path.join(publication, 'slides', '01.jpg')))
  // Le PNG part en JPEG, à sa taille.
  assert.equal(await dimensions(stockage.deposes.get(tt[1])), 'mjpeg,600,750')
})

test('déplacée et une image refaite : le post suit dans Buffer, seule la nouvelle image repasse par le bucket', async () => {
  const anciens = lirePub(ID).cibles.map((c) => [...c.hebergements])
  const nouveau = new Date(Date.parse(lirePub(ID).quand) + 86400e3).toISOString()
  writeFileSync(path.join(donnees, 'publications', `${ID}.json`), JSON.stringify({ ...lirePub(ID), quand: nouveau }))
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:size=1080x1350', '-frames:v', '1', '-update', '1', path.join(publication, 'slides', '01.jpg')])
  const deposesAvant = stockage.deposes.size
  await passage()
  const p = lirePub(ID)
  const edits = appels.filter((a) => a.type === 'edit')
  assert.equal(edits.length, 2)
  for (const [i, c] of p.cibles.entries()) {
    assert.equal(c.statut, 'programme')
    assert.equal(c.dueAt, nouveau)
    assert.notEqual(c.hebergements[0], anciens[i][0], 'la 1re image a changé de clé')
    assert.deepEqual(c.hebergements.slice(1), anciens[i].slice(1), 'les deux autres n’ont pas bougé')
    assert.ok(stockage.retires.includes(anciens[i][0]), 'l’ancienne 1re image quitte le bucket')
    assert.ok(!stockage.retires.includes(anciens[i][1]))
    const edit = edits.find((e) => e.id === c.idPost).input
    assert.equal(edit.dueAt, nouveau)
    assert.equal(edit.mode, 'customScheduled')
    assert.deepEqual(edit.assets.map((a) => a.image.url.split('/publications/')[1]), c.hebergements)
  }
  assert.equal(stockage.deposes.size, deposesAvant + 2, 'une nouvelle image par réseau, rien d’autre')
})

test('sortie dans Buffer : publié avec le lien, toutes les images quittent le bucket', async () => {
  const cibles = lirePub(ID).cibles
  for (const c of cibles) Object.assign(posts.get(c.idPost), { status: 'sent', sentAt: new Date().toISOString(), externalLink: `https://exemple.test/${c.compte}` })
  await passage([], { HERMES_VERIF_BUFFER_H: '0' })
  const p = lirePub(ID)
  assert.deepEqual(p.cibles.map((c) => c.statut), ['publie', 'publie'])
  assert.ok(p.cibles.every((c) => c.lien && c.suiviFini && !c.hebergements))
  for (const k of cibles.flatMap((c) => c.hebergements)) assert.ok(stockage.retires.includes(k), `${k} retirée`)
})

test('refus clairs : plus de 10 images, ou un carrousel vers YouTube', async () => {
  const quand = new Date(Date.now() + 3 * 86400e3).toISOString()
  const onze = Array.from({ length: 11 }, () => 'projets/essai-car/publication/slides/03.jpg')
  writeFileSync(path.join(donnees, 'publications', 'pub-trop.json'), JSON.stringify({ id: 'pub-trop', titre: 'Trop', quand, projet: 'essai-car', cibles: [{ compte: 'cuisine-lea:tiktok', statut: 'a-publier', fichiers: onze, legende: 'projets/essai-car/publication/tiktok/legende.txt' }] }))
  writeFileSync(path.join(donnees, 'publications', 'pub-yt.json'), JSON.stringify({ id: 'pub-yt', titre: 'YT', quand, projet: 'essai-car', cibles: [{ compte: 'cuisine-lea:youtube-shorts', statut: 'a-publier', fichiers: onze.slice(0, 2) }] }))
  const crees = appels.filter((a) => a.type === 'create').length
  await passage()
  assert.match(lirePub('pub-trop').cibles[0].erreur, /11 images : Buffer en accepte 10 au plus/)
  assert.match(lirePub('pub-yt').cibles[0].erreur, /seulement Instagram et TikTok/)
  assert.equal(appels.filter((a) => a.type === 'create').length, crees)
})
