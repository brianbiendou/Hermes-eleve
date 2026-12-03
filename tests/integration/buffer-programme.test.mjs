// Publieur : une publication à venir sur un compte Buffer y est programmée à l'avance (faux Buffer, faux Supabase).
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'

const executer = promisify(execFile)
const ffmpeg = (args) => executer('ffmpeg', ['-v', 'error', '-y', ...args])
// Couleur moyenne de la première image d'une vidéo : rouge = la couverture.
async function premiereImageRouge(video) {
  const { stdout } = await executer('ffmpeg', ['-v', 'error', '-i', video, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' })
  return stdout[0] > 180 && stdout[1] < 80 && stdout[2] < 80
}
const PUBLIER = path.resolve(import.meta.dirname, '..', '..', 'outils', 'moteurs', 'publier.mjs')
const racine = mkdtempSync(path.join(os.tmpdir(), 'hermes-buffer-'))
const donnees = path.join(racine, 'donnees')
const contenu = path.join(racine, 'contenu')

// Le faux Buffer garde ses posts ; le faux Supabase note les dépôts et les retraits.
const posts = new Map()
const appels = []
const stockage = { deposes: [], retires: [] }
let limite = false // le faux Buffer répond 429 RATE_LIMIT_EXCEEDED à tout
let serveur
let base

before(async () => {
  serveur = createServer(async (req, res) => {
    let corps = ''
    for await (const morceau of req) corps += morceau
    if (req.url.startsWith('/storage/')) {
      ;(req.method === 'DELETE' ? stockage.retires : stockage.deposes).push(decodeURIComponent(req.url.split('/publications/')[1]))
      res.end('{}')
      return
    }
    const { query, variables } = JSON.parse(corps)
    const repondre = (data) => res.end(JSON.stringify({ data }))
    if (limite) {
      appels.push({ type: 'refus' })
      res.statusCode = 429
      res.setHeader('retry-after', '600')
      res.end(JSON.stringify({ errors: [{ message: 'Too many requests from this client.', extensions: { code: 'RATE_LIMIT_EXCEEDED', window: '24h' } }] }))
      return
    }
    if (query.includes('createPost')) {
      const id = `post-${posts.size + 1}`
      posts.set(id, { id, status: 'scheduled', dueAt: variables.input.dueAt, input: variables.input })
      appels.push({ type: 'create', id, mode: variables.input.mode, dueAt: variables.input.dueAt })
      return repondre({ createPost: { post: { id, status: 'scheduled', dueAt: variables.input.dueAt } } })
    }
    if (query.includes('editPost')) {
      const p = posts.get(variables.i.id)
      p.dueAt = variables.i.dueAt
      if (variables.i.assets) p.input.assets = variables.i.assets
      appels.push({ type: 'edit', id: p.id, dueAt: p.dueAt, video: variables.i.assets?.[0]?.video ?? null })
      return repondre({ editPost: { post: { id: p.id, dueAt: p.dueAt } } })
    }
    if (query.includes('deletePost')) {
      posts.delete(variables.i.id)
      appels.push({ type: 'delete', id: variables.i.id })
      return repondre({ deletePost: { __typename: 'DeletePostSuccess' } })
    }
    if (query.includes('post(input')) {
      appels.push({ type: 'lecture', id: variables.id })
      if (!posts.has(variables.id)) return res.end(JSON.stringify({ errors: [{ message: `Post not found for id: ${variables.id}`, extensions: { code: 'NOT_FOUND' } }], data: null }))
      return repondre({ post: posts.get(variables.id) })
    }
    res.statusCode = 400
    res.end('{"errors":[{"message":"requête inconnue"}]}')
  })
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${serveur.address().port}`
  mkdirSync(path.join(donnees, 'publications'), { recursive: true })
  writeFileSync(path.join(donnees, 'comptes.json'), JSON.stringify({ marques: [{ id: 'moi', nom: 'Ma marque', comptes: [
    { plateforme: 'tiktok', cap: 4, buffer: { canal: 'canal-tiktok' } },
    { plateforme: 'instagram', cap: 4, buffer: { canal: 'canal-instagram' } },
  ] }] }))
  for (const slug of ['essai-a', 'essai-b', 'essai-c']) {
    mkdirSync(path.join(contenu, 'projets', slug, 'publication'), { recursive: true })
    writeFileSync(path.join(contenu, 'projets', slug, 'publication', 'legende.txt'), `Légende de ${slug}\n#test`)
  }
  // De vraies petites vidéos (une seconde, avec du son) : la couverture devient leur première image.
  for (const slug of ['essai-a', 'essai-c']) await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=180x320:rate=30:duration=1', '-f', 'lavfi', '-i', 'sine=duration=1', '-shortest', '-pix_fmt', 'yuv420p', path.join(contenu, 'projets', slug, 'publication', 'video.mp4')])
  writeFileSync(path.join(contenu, 'projets', 'essai-b', 'publication', 'video.mp4'), 'fausse vidéo')
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:size=360x640', '-frames:v', '1', path.join(contenu, 'projets', 'essai-a', 'publication', 'couverture.jpg')])
  writeFileSync(path.join(racine, '.env'), `BUFFER_API_KEY=cle-buffer-de-test-123\nSUPABASE_URL=${base}\nSUPABASE_SERVICE_ROLE_KEY=cle-supabase-de-test-123\n`)
})
after(() => serveur?.close())

const cibles = (slug) => ['tiktok', 'instagram'].map((p) => ({ compte: `moi:${p}`, statut: 'a-publier', fichier: `projets/${slug}/publication/video.mp4`, legende: `projets/${slug}/publication/legende.txt` }))
const ecrirePub = (id, slug, quand) => writeFileSync(path.join(donnees, 'publications', `${id}.json`), JSON.stringify({ id, titre: `Vidéo ${slug}`, quand, projet: slug, cibles: cibles(slug) }))
const lirePub = (id) => JSON.parse(readFileSync(path.join(donnees, 'publications', `${id}.json`), 'utf8'))
const passage = (env = {}) => executer(process.execPath, [PUBLIER], {
  env: { ...process.env, HERMES_DONNEES: donnees, HERMES_CONTENU: contenu, HERMES_ENV: path.join(racine, '.env'), HERMES_BUFFER_API: base, ...env },
  timeout: 60_000,
})

test('programmée à l’avance : un post Buffer par réseau à la date du Planning, une seule copie de la vidéo', async () => {
  const quand = new Date(Date.now() + 2 * 86400e3).toISOString()
  ecrirePub('pub-a', 'essai-a', quand)
  ecrirePub('pub-b', 'essai-b', new Date(Date.now() + 3 * 86400e3).toISOString())
  ecrirePub('pub-c', 'essai-c', new Date(Date.now() + 5 * 86400e3).toISOString())
  // Hors fenêtre (plus de 7 jours) : elle attend.
  writeFileSync(path.join(donnees, 'publications', 'pub-loin.json'), JSON.stringify({ id: 'pub-loin', titre: 'Loin', quand: new Date(Date.now() + 9 * 86400e3).toISOString(), projet: 'essai-a', cibles: cibles('essai-a') }))
  const { stdout } = await passage()
  assert.doesNotMatch(stdout, /cle-buffer-de-test-123|cle-supabase-de-test-123/)
  const a = lirePub('pub-a')
  assert.deepEqual(a.cibles.map((c) => c.statut), ['programme', 'programme'])
  assert.ok(a.cibles.every((c) => c.dueAt === quand && c.idPost && c.via === 'buffer'))
  assert.equal(new Set(a.cibles.map((c) => c.hebergement)).size, 1, 'les deux réseaux partagent la même copie')
  // La couverture devient la première image d'une copie (l'original ne bouge pas), choisie comme miniature.
  assert.deepEqual(stockage.deposes.filter((k) => k.startsWith('essai-a/pub-a/')), ['essai-a/pub-a/video-miniature.mp4'])
  assert.ok(a.cibles.every((c) => posts.get(c.idPost).input.assets[0].video.metadata.thumbnailOffset === 0 && !('thumbnailUrl' in posts.get(c.idPost).input.assets[0].video)))
  const dossierA = path.join(contenu, 'projets', 'essai-a', 'publication')
  assert.ok(await premiereImageRouge(path.join(dossierA, 'video-miniature.mp4')))
  assert.ok(!(await premiereImageRouge(path.join(dossierA, 'video.mp4'))))
  // Sans couverture, Buffer prend une image de la vidéo.
  assert.ok(lirePub('pub-c').cibles.every((c) => posts.get(c.idPost).input.assets[0].video.metadata.thumbnailOffset === 1000))
  assert.ok(appels.filter((x) => x.type === 'create').every((x) => x.mode === 'customScheduled'))
  assert.deepEqual(lirePub('pub-loin').cibles.map((c) => c.statut), ['a-publier', 'a-publier'])
  const job = JSON.parse(readFileSync(path.join(donnees, 'automatisations', 'jobs', 'publieur.json'), 'utf8'))
  assert.equal(job.metriques.find((m) => m.label === 'Programmés dans Buffer').valeur, 6)
})

test('déplacée dans le Planning : le post suit dans Buffer ; remise en banque : il en sort', async () => {
  const nouveau = new Date(Date.now() + 4 * 86400e3).toISOString()
  writeFileSync(path.join(donnees, 'publications', 'pub-a.json'), JSON.stringify({ ...lirePub('pub-a'), quand: nouveau }))
  writeFileSync(path.join(donnees, 'publications', 'pub-b.json'), JSON.stringify({ ...lirePub('pub-b'), quand: null }))
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:size=360x640', '-frames:v', '1', path.join(contenu, 'projets', 'essai-c', 'publication', 'couverture.png')])
  await passage()
  const a = lirePub('pub-a')
  assert.ok(a.cibles.every((c) => c.statut === 'programme' && c.dueAt === nouveau))
  // Couverture ajoutée après la programmation : le post Buffer reçoit la vidéo qui la porte, à la même heure.
  const c = lirePub('pub-c')
  assert.ok(c.cibles.every((x) => x.hebergement === 'essai-c/pub-c/video-miniature.mp4'))
  assert.equal(appels.filter((x) => x.type === 'edit' && x.video?.url.endsWith('/essai-c/pub-c/video-miniature.mp4') && x.video.metadata.thumbnailOffset === 0).length, 2)
  assert.equal(stockage.deposes.filter((k) => k === 'essai-c/pub-c/video-miniature.mp4').length, 1)
  assert.ok(stockage.retires.includes('essai-c/pub-c/video.mp4'), 'l’ancienne copie sans miniature quitte le bucket')
  assert.equal(appels.filter((x) => x.type === 'edit' && x.dueAt === nouveau).length, 2)
  const b = lirePub('pub-b')
  assert.deepEqual(b.cibles.map((c) => c.statut), ['a-publier', 'a-publier'])
  assert.ok(b.cibles.every((c) => !c.idPost && !c.hebergement))
  assert.equal(appels.filter((x) => x.type === 'delete').length, 2)
  assert.ok(stockage.retires.some((k) => k.startsWith('essai-b/pub-b/')), 'la copie de la publication remise en banque est retirée')
})

test('avant leur heure, les posts programmés ne sont pas relus chez Buffer à chaque passage', async () => {
  const lus = () => appels.filter((x) => x.type === 'lecture').length
  const avant = lus()
  await passage()
  assert.equal(lus(), avant, 'aucune lecture : la dernière vérification a moins de 12 h')
  await passage({ HERMES_VERIF_BUFFER_H: '0' })
  assert.ok(lus() > avant, 'sans délai, chaque post programmé est relu')
})

test('sortie dans Buffer : le Planning passe à publié avec le lien, la copie part quand le dernier réseau est sorti', async () => {
  const [tiktok, instagram] = lirePub('pub-a').cibles
  Object.assign(posts.get(tiktok.idPost), { status: 'sent', sentAt: new Date().toISOString(), externalLink: 'https://www.tiktok.com/@essai/video/1' })
  // Sortie avant l'heure prévue (« partager maintenant » dans Buffer) : vue à la vérification suivante.
  await passage({ HERMES_VERIF_BUFFER_H: '0' })
  let a = lirePub('pub-a')
  assert.equal(a.cibles[0].statut, 'publie')
  assert.equal(a.cibles[0].lien, 'https://www.tiktok.com/@essai/video/1')
  assert.equal(a.cibles[1].statut, 'programme')
  assert.ok(!stockage.retires.some((k) => k.startsWith('essai-a/pub-a/')), 'Instagram attend encore la copie')
  Object.assign(posts.get(instagram.idPost), { status: 'sent', sentAt: new Date().toISOString(), externalLink: 'https://www.instagram.com/reel/1/' })
  await passage({ HERMES_VERIF_BUFFER_H: '0' })
  a = lirePub('pub-a')
  assert.deepEqual(a.cibles.map((c) => c.statut), ['publie', 'publie'])
  assert.deepEqual(stockage.retires.filter((k) => k.startsWith('essai-a/pub-a/')), ['essai-a/pub-a/video-miniature.mp4'])
})

test('supprimé à la main dans Buffer : la cible passe en erreur, sans être reprogrammée', async () => {
  const c = lirePub('pub-c')
  posts.delete(c.cibles[0].idPost)
  const crees = appels.filter((x) => x.type === 'create').length
  await passage({ HERMES_VERIF_BUFFER_H: '0' })
  const apres = lirePub('pub-c')
  assert.equal(apres.cibles[0].statut, 'erreur')
  assert.match(apres.cibles[0].erreur, /Introuvable dans Buffer/)
  assert.equal(apres.cibles[0].idPost, undefined)
  assert.equal(apres.cibles[1].statut, 'programme')
  assert.equal(appels.filter((x) => x.type === 'create').length, crees, 'rien n’est recréé')
})

test('limite d’API Buffer atteinte : la programmation attend sans perdre de tentative, puis repart', async () => {
  limite = true
  ecrirePub('pub-d', 'essai-c', new Date(Date.now() + 2 * 86400e3).toISOString())
  const creesAvant = appels.filter((x) => x.type === 'create').length
  const { stdout } = await passage()
  let d = lirePub('pub-d')
  assert.deepEqual(d.cibles.map((c) => c.statut), ['a-publier', 'a-publier'])
  assert.ok(d.cibles.every((c) => !c.tentatives && /limite d’API atteinte/.test(c.erreur)), JSON.stringify(d.cibles))
  assert.equal(appels.filter((x) => x.type === 'refus').length, 1, 'un seul appel refusé : le compte n’est plus appelé de tout le passage')
  assert.doesNotMatch(stdout, /cle-buffer-de-test-123/)
  // Le passage suivant, avant l'heure de reprise : ni appel à Buffer, ni nouveau dépôt de la vidéo.
  const deposes = stockage.deposes.length
  await passage()
  assert.equal(appels.filter((x) => x.type === 'refus').length, 1)
  assert.equal(stockage.deposes.length, deposes)
  const limites = path.join(donnees, 'automatisations', 'jobs', 'buffer-limites.json')
  assert.doesNotMatch(readFileSync(limites, 'utf8'), /cle-buffer-de-test-123/)
  // La limite levée (heure de reprise passée) : la programmation repart.
  writeFileSync(limites, JSON.stringify({ moi: { reprise: new Date(Date.now() - 1000).toISOString(), message: 'levée' } }))
  limite = false
  await passage()
  d = lirePub('pub-d')
  assert.deepEqual(d.cibles.map((c) => c.statut), ['programme', 'programme'])
  assert.ok(d.cibles.every((c) => c.tentatives === 1 && !c.erreur))
  assert.equal(appels.filter((x) => x.type === 'create').length, creesAvant + 2)
})
