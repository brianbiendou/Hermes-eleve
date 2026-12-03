// « Voir le rush » du Studio : timeline par pistes, retraits validés, rendu sans IA (travail rendu-rush), demande à l'IA
// (travail revue). Un faux timeline.py et un faux rerendre.py : aucun vrai rendu ne part pendant les tests.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

process.env.HERMES_DONNEES = preparerDonnees()
const ephemeres = path.resolve(import.meta.dirname, '..', 'ephemeres')
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${path.join(ephemeres, 'faux-claude.mjs')}"`
process.env.HERMES_TIMELINE_CMD = JSON.stringify([process.execPath, path.join(ephemeres, 'faux-timeline.mjs')])
process.env.HERMES_RERENDRE_CMD = JSON.stringify([process.execPath, path.join(ephemeres, 'faux-rerendre.mjs')])
const { creerApp } = await import('../../server/app.mjs')

const SLUG = 'rush-test'
const projets = path.join(process.env.HERMES_CONTENU, 'projets')
const dossier = path.join(projets, SLUG)
const montage = path.join(dossier, 'montage')
const etatTravail = (id) => path.join(process.env.HERMES_DONNEES, 'travaux', `${id}.json`)
const appels = (nom) => (existsSync(path.join(montage, nom)) ? readFileSync(path.join(montage, nom), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

function projet(slug, { avecMontage = true, illisible = false } = {}) {
  const d = path.join(projets, slug)
  mkdirSync(path.join(d, 'versions'), { recursive: true })
  writeFileSync(path.join(d, 'projet.json'), JSON.stringify({ titre: `Projet ${slug}`, pole: 'moi', type: 'reseaux', format: 'vertical', statut: 'revue', creeLe: '2026-11-07' }))
  writeFileSync(path.join(d, 'versions', 'v1.mp4'), Buffer.alloc(5000, 1))
  if (avecMontage) {
    mkdirSync(path.join(d, 'montage', 'hyperframes'), { recursive: true })
    writeFileSync(path.join(d, 'montage', 'hyperframes', 'index.html'), '<html></html>')
    if (illisible) writeFileSync(path.join(d, 'montage', 'ILLISIBLE'), '')
  }
}
projet(SLUG)
projet('rush-sans-montage', { avecMontage: false })
projet('rush-illisible', { illisible: true })

let serveur
let base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
})
after(() => serveur.close())

const envoyer = (methode, chemin, corps, entetes = {}) =>
  fetch(base + chemin, { method: methode, headers: { 'content-type': 'application/json', origin: base, ...entetes }, body: corps ? JSON.stringify(corps) : undefined })
const lire = async (chemin) => (await envoyer('GET', chemin)).json()
const rush = () => lire(`/api/studio/${SLUG}/rush`)
async function attendre(id, fini = (t) => !['en-cours', 'en-file'].includes(t.statut)) {
  for (let i = 0; i < 150; i++) {
    const t = await lire(`/api/travaux/${id}`)
    if (fini(t)) return t
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`Le travail ${id} ne finit pas`)
}
function porte(nom, variable) {
  const f = path.join(process.env.HERMES_DONNEES, `porte-${nom}`)
  process.env[variable] = f
  return () => writeFileSync(f, '')
}
// Recule la date d'un fichier, pour qu'un fichier écrit ensuite soit vu comme plus récent.
const vieillir = (f, secondes = 60) => utimesSync(f, new Date(Date.now() - secondes * 1000), new Date(Date.now() - secondes * 1000))

test('rush : un projet inconnu, un slug douteux ou un montage absent ne donnent rien', async () => {
  assert.equal((await envoyer('GET', '/api/studio/projet-inconnu/rush')).status, 404)
  assert.equal((await envoyer('GET', '/api/studio/..%2F..%2Fdonnees/rush')).status, 404)
  assert.equal((await envoyer('GET', '/api/studio/Rush-Test/rush')).status, 404)
  const sans = await lire('/api/studio/rush-sans-montage/rush')
  assert.equal(sans.disponible, false)
  assert.match(sans.raison, /montage/)
  assert.equal((await envoyer('PUT', '/api/studio/rush-sans-montage/rush/retraits', { elements: [] })).status, 409)
  assert.equal((await envoyer('POST', '/api/studio/rush-sans-montage/rush/rendu', { qualite: 'apercu' })).status, 409)
  assert.equal((await envoyer('POST', '/api/studio/rush-sans-montage/rush/ia', { consigne: 'Plus court' })).status, 409)
  // timeline.py rend le code 2 (montage illisible) : pas de rush, et sa raison.
  const illisible = await lire('/api/studio/rush-illisible/rush')
  assert.deepEqual([illisible.disponible, illisible.raison], [false, 'La composition de ce montage est illisible.'])
  // Le Studio sait sans tout charger quelles vidéos ont encore leur rush.
  const { videos } = await lire('/api/videos')
  assert.deepEqual([videos.find((v) => v.projet === SLUG)?.rush, videos.find((v) => v.projet === 'rush-sans-montage')?.rush], [true, false])
})

test('rush : la timeline est construite une fois, puis seulement quand la composition ou la version change', async () => {
  const r = await rush()
  assert.equal(r.disponible, true)
  assert.deepEqual(Object.keys(r.timeline.pistes), ['video', 'motion', 'texte', 'bruits', 'musique'])
  assert.equal(r.version, 'v1')
  assert.deepEqual(r.retraits, { elements: [], mots: [], majLe: null })
  assert.equal(r.apercu, null)
  assert.equal(r.travail, null)
  assert.deepEqual(appels('.appels-timeline'), [['--forcer']])
  // La vidéo décrite se lit comme les autres médias du Studio, par plages.
  assert.match(r.videoUrl, /^\/media\/pc\/projets~[\w-]+\?v=\d+$/)
  const plage = await fetch(base + r.videoUrl, { headers: { range: 'bytes=0-9' } })
  assert.equal(plage.status, 206)
  assert.equal((await plage.arrayBuffer()).byteLength, 10)
  // À jour : rien n'est relancé.
  await rush()
  assert.equal(appels('.appels-timeline').length, 1)
  // La composition change (timeline plus vieille qu'elle) : reconstruite, une seule fois pour deux lectures simultanées.
  vieillir(path.join(montage, 'timeline.json'))
  process.env.FAUX_TIMELINE_PAUSE = '300'
  try {
    const [a, b] = await Promise.all([rush(), rush()])
    assert.deepEqual([a.disponible, b.disponible], [true, true])
  } finally {
    delete process.env.FAUX_TIMELINE_PAUSE
  }
  assert.equal(appels('.appels-timeline').length, 2)
  // timeline.py échoue : la précédente reste affichée, avec un avertissement.
  vieillir(path.join(montage, 'timeline.json'))
  process.env.FAUX_TIMELINE = 'erreur'
  try {
    const r2 = await rush()
    assert.equal(r2.disponible, true)
    assert.match(r2.avertissement, /composition inattendue/)
  } finally {
    delete process.env.FAUX_TIMELINE
  }
  // Tout est plus vieux que la timeline : rien n'est relancé. Puis une composition de version (montage/v1/hyperframes/,
  // que timeline.py lit en priorité) change : reconstruite.
  for (const [f, s] of [['montage/timeline.json', 60], ['montage/hyperframes/index.html', 120], ['versions/v1.mp4', 120]]) vieillir(path.join(dossier, f), s)
  const n = appels('.appels-timeline').length
  await rush()
  assert.equal(appels('.appels-timeline').length, n)
  mkdirSync(path.join(montage, 'v1', 'hyperframes'), { recursive: true })
  writeFileSync(path.join(montage, 'v1', 'hyperframes', 'index.html'), '<html></html>')
  vieillir(path.join(montage, 'v1', 'hyperframes', 'index.html'), 30)
  await rush()
  assert.equal(appels('.appels-timeline').length, n + 1)
})

test('rush : les retraits sont validés contre la timeline, et un envoi identique ne réécrit rien', async () => {
  const mettre = (corps) => envoyer('PUT', `/api/studio/${SLUG}/rush/retraits`, corps)
  assert.equal((await mettre({ elements: ['inexistant'] })).status, 400)
  const refus = await mettre({ elements: ['video-1'] })
  assert.equal(refus.status, 400)
  assert.match((await refus.json()).erreur, /ne peut pas être retiré : La caméra porte la voix/)
  assert.equal((await mettre({ elements: ['motion-1'], mots: [99] })).status, 400)
  assert.equal((await mettre({ elements: 'motion-1' })).status, 400)
  assert.equal((await mettre({ elements: [{ id: 'motion-1' }] })).status, 400)
  const ok = await mettre({ elements: ['motion-1', 'bruit-1', 'motion-1'], mots: [2, 1] })
  assert.equal(ok.status, 200)
  const ecrits = await ok.json()
  assert.deepEqual([ecrits.elements, ecrits.mots], [['motion-1', 'bruit-1'], [1, 2]])
  assert.deepEqual(JSON.parse(readFileSync(path.join(montage, 'retraits.json'), 'utf8')), ecrits)
  const encore = await (await mettre({ elements: ['bruit-1', 'motion-1'], mots: [1, 2] })).json()
  assert.equal(encore.majLe, ecrits.majLe)
  assert.deepEqual((await rush()).retraits, ecrits)
})

test('rendu : un seul par rush, sans Claude, et l’aperçu n’est montré que s’il suit les derniers retraits', async () => {
  // Ni qualité inconnue, ni lancement direct par la route générique des travaux.
  assert.equal((await envoyer('POST', `/api/studio/${SLUG}/rush/rendu`, { qualite: '4k' })).status, 400)
  assert.equal((await envoyer('POST', '/api/travaux', { type: 'rendu-rush', slug: SLUG, qualite: 'apercu' })).status, 400)
  vieillir(path.join(montage, 'retraits.json'))
  const ouvrir = porte('rendu-apercu', 'FAUX_RENDU_PORTE')
  try {
    const r = await envoyer('POST', `/api/studio/${SLUG}/rush/rendu`, { qualite: 'apercu' })
    assert.equal(r.status, 201)
    const lance = await r.json()
    assert.deepEqual([lance.id, lance.type, lance.statut], [`rendu-rush-${SLUG}`, 'rendu-rush', 'en-cours'])
    // Les étapes de rerendre.py (CONTRAT-RUSH.md) : controle et livraison seulement pour un rendu final.
    assert.deepEqual(lance.etapes.map((e) => e.id), ['preparer', 'rendu', 'son', 'assemblage'])
    assert.equal(lance.programme, undefined)
    // L'état garde la commande exacte, jamais une demande à Claude.
    const brut = JSON.parse(readFileSync(etatTravail(lance.id), 'utf8'))
    assert.equal(brut.demande, undefined)
    assert.deepEqual(brut.programme.slice(-5), [SLUG, '--qualite', 'apercu', '--suivi', etatTravail(lance.id)])
    // Déjà un rendu : refusé, avec le travail à suivre. Les retraits ne bougent plus pendant le rendu.
    const double = await envoyer('POST', `/api/studio/${SLUG}/rush/rendu`, { qualite: 'final' })
    assert.equal(double.status, 409)
    assert.equal((await double.json()).travail.id, lance.id)
    await attendre(lance.id, (t) => t.etape === 'rendu')
    assert.equal((await envoyer('PUT', `/api/studio/${SLUG}/rush/retraits`, { elements: ['texte-1'] })).status, 409)
    assert.equal((await envoyer('POST', `/api/studio/${SLUG}/rush/ia`, { consigne: 'Plus court' })).status, 409)
    assert.equal((await rush()).travail.id, lance.id)
    ouvrir()
    const fini = await attendre(lance.id)
    assert.equal(fini.statut, 'fini')
    assert.equal(fini.resultat.apercu, `projets/${SLUG}/montage/rendus/apercu.mp4`)
  } finally {
    ouvrir()
    delete process.env.FAUX_RENDU_PORTE
  }
  const apres = await rush()
  assert.equal(apres.travail, null)
  assert.match(apres.apercu, /^\/media\/pc\/projets~[\w-]+\?v=\d+$/)
  const video = await fetch(base + apres.apercu, { headers: { range: 'bytes=100-199' } })
  assert.equal(video.status, 206)
  assert.equal((await video.arrayBuffer()).byteLength, 100)
  // Les mêmes retraits renvoyés : l'aperçu reste valable ; d'autres retraits : il ne l'est plus.
  await envoyer('PUT', `/api/studio/${SLUG}/rush/retraits`, { elements: ['motion-1', 'bruit-1'], mots: [1, 2] })
  assert.ok((await rush()).apercu)
  await envoyer('PUT', `/api/studio/${SLUG}/rush/retraits`, { elements: ['motion-1'], mots: [] })
  assert.equal((await rush()).apercu, null)
})

test('rendu final : une nouvelle version, conclue par le serveur quand le script ne dit rien', async () => {
  process.env.FAUX_RENDU = 'muet'
  try {
    const lance = await (await envoyer('POST', `/api/studio/${SLUG}/rush/rendu`, { qualite: 'final' })).json()
    assert.deepEqual(lance.etapes.map((e) => e.id), ['preparer', 'rendu', 'son', 'assemblage', 'controle', 'livraison'])
    const fini = await attendre(lance.id)
    assert.equal(fini.statut, 'fini')
    assert.deepEqual(fini.resultat, { slug: SLUG, qualite: 'final', version: 'v2' })
  } finally {
    delete process.env.FAUX_RENDU
  }
  assert.ok(existsSync(path.join(dossier, 'versions', 'v2.mp4')))
  // La version a changé : la timeline est reconstruite sur v2 ; les retraits, vidés par le rendu, disent où ils sont passés.
  const avant = appels('.appels-timeline').length
  const r = await rush()
  assert.equal(appels('.appels-timeline').length, avant + 1)
  assert.deepEqual([r.version, r.timeline.video], ['v2', 'versions/v2.mp4'])
  assert.deepEqual([r.retraits.elements, r.retraits.mots, r.retraits.appliqueDans], [[], [], 'v2'])
  assert.match(r.videoUrl, /\?v=\d+$/)
  // Le script échoue : le travail le dit avec sa dernière ligne.
  process.env.FAUX_RENDU = 'erreur'
  try {
    const lance = await (await envoyer('POST', `/api/studio/${SLUG}/rush/rendu`, { qualite: 'apercu' })).json()
    const rate = await attendre(lance.id)
    assert.equal(rate.statut, 'erreur')
    assert.match(rate.message, /index\.html introuvable/)
  } finally {
    delete process.env.FAUX_RENDU
  }
})

test('demander à l’IA : la consigne et chaque élément choisi partent à /revue, qui livre la version suivante', async () => {
  const demander = (corps) => envoyer('POST', `/api/studio/${SLUG}/rush/ia`, corps)
  assert.equal((await demander({ consigne: 42 })).status, 400)
  assert.equal((await demander({ consigne: '   ' })).status, 400)
  assert.equal((await demander({ consigne: 'Plus gros', elements: ['inconnu'] })).status, 400)
  assert.equal((await demander({ consigne: 'x'.repeat(4001) })).status, 400)
  // Des « Rendu » finals déjà appliqués : la revue doit les reprendre dans sa nouvelle composition.
  writeFileSync(path.join(montage, 'retouches.json'), JSON.stringify({ version: 1, elements: ['bruit-1'], coupes: [] }))
  const ouvrir = porte('ia', 'FAUX_CLAUDE_PORTE')
  let lance
  try {
    // Un élément non retirable se confie quand même à l'IA : elle peut le modifier.
    const r = await demander({ consigne: 'Rends le titre plus gros et coupe ces deux mots', elements: ['motion-1', 'video-1'], mots: [1, 2] })
    assert.equal(r.status, 201)
    lance = await r.json()
    assert.deepEqual([lance.id, lance.type, lance.commande], [`revue-${SLUG}`, 'revue', `/revue ${SLUG} v2`])
    assert.deepEqual(lance.contexte.rush.elements, ['motion-1', 'video-1'])
    // La demande à Claude : la commande d'abord, puis la consigne et le détail exact de la sélection.
    const demande = JSON.parse(readFileSync(etatTravail(lance.id), 'utf8')).demande
    assert.equal(demande.split('\n')[0], `/revue ${SLUG} v2`)
    assert.match(demande, /Rends le titre plus gros et coupe ces deux mots/)
    assert.match(demande, /Piste Motion \(element\), « Titre 3D chromé » \(id motion-1\), de 1,50 s à 3,25 s, source montage\/blender\/titre\.mp4\n/)
    assert.match(demande, /Piste Vidéo \(camera\), « Caméra, plan 1 » \(id video-1\), de 0,00 s à 6,00 s, source montage\/source\.mp4 \(de 2,10 s à 8,10 s du rush\), non retirable/)
    assert.match(demande, /retouches\.json existe/)
    assert.match(demande, /n° 1 « a », de 0,40 s à 0,50 s/)
    assert.match(demande, /n° 2 « monté »/)
    assert.match(demande, /Livre ensuite v3/)
    assert.match(demande, /node outils\/suivi\.mjs/)
    assert.doesNotMatch(demande, /[—–]/)
    // Le retour est aussi écrit dans revues/v2.json, visible dans le Studio et traité par /revue comme les autres.
    const revue = JSON.parse(readFileSync(path.join(dossier, 'revues', 'v2.json'), 'utf8'))
    const c = revue.commentaires.at(-1)
    assert.deepEqual([c.origine, c.statut, c.t, c.fin, c.mots, c.texte], ['rush', 'ouvert', 0, 6, 'a monté', 'Rends le titre plus gros et coupe ces deux mots'])
    assert.deepEqual(c.rush.elements.map((e) => [e.id, e.piste]), [['video-1', 'video'], ['motion-1', 'motion']])
    assert.equal(lance.contexte.rush.commentaire, c.id)
    // Pendant la revue : ni rendu sans IA, ni deuxième demande.
    const rendu = await envoyer('POST', `/api/studio/${SLUG}/rush/rendu`, { qualite: 'apercu' })
    assert.equal(rendu.status, 409)
    assert.equal((await rendu.json()).travail.id, lance.id)
    assert.equal((await demander({ consigne: 'Encore' })).status, 409)
    assert.equal((await rush()).autreTravail.id, lance.id)
    ouvrir()
    const fini = await attendre(lance.id)
    assert.deepEqual([fini.statut, fini.resultat.version], ['fini', 'v3'])
  } finally {
    ouvrir()
    delete process.env.FAUX_CLAUDE_PORTE
  }
  const revue = JSON.parse(readFileSync(path.join(dossier, 'revues', 'v2.json'), 'utf8'))
  assert.equal(revue.commentaires.at(-1).statut, 'resolu')
  // Sans consigne mais avec une sélection : l'IA retire exactement ces éléments.
  const seul = await (await demander({ elements: ['texte-1'] })).json()
  assert.match(JSON.parse(readFileSync(etatTravail(seul.id), 'utf8')).demande, /Retire du montage exactement les éléments choisis/)
  await attendre(seul.id)
})

test('rush : le dossier montage/ supprimé (vidéo programmée), plus de rush', async () => {
  assert.ok(statSync(montage).isDirectory())
  rmSync(montage, { recursive: true, force: true })
  const r = await rush()
  assert.equal(r.disponible, false)
  assert.match(r.raison, /supprimé une fois la vidéo programmée/)
  assert.equal((await envoyer('PUT', `/api/studio/${SLUG}/rush/retraits`, { elements: [] })).status, 409)
})
