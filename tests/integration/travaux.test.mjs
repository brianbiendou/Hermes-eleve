// Travaux de Claude en arrière-plan : lancés par type (jamais par commande libre), suivis par étapes, conclus.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

process.env.HERMES_DONNEES = preparerDonnees()
const faux = path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-claude.mjs')
process.env.HERMES_CLAUDE_CMD = `"${process.execPath}" "${faux}"`
const { creerApp } = await import('../../server/app.mjs')
const { appliquer } = await import('../../outils/suivi.mjs')

let serveur
let base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
})
after(() => serveur.close())

const appel = (chemin, corps) =>
  fetch(base + chemin, {
    method: corps ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', origin: base },
    body: corps ? JSON.stringify(corps) : undefined,
  })
async function attendre(id, fini = (t) => t.statut !== 'en-cours') {
  for (let i = 0; i < 100; i++) {
    const t = await (await appel(`/api/travaux/${id}`)).json()
    if (fini(t)) return t
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Le travail ne finit pas')
}

test('suivi : une étape passe les précédentes à fait, fini garde le résultat', () => {
  const etat = { statut: 'en-cours', etapes: [{ id: 'a', titre: 'A', statut: 'a-faire' }, { id: 'b', titre: 'B', statut: 'a-faire' }] }
  const b = appliquer(etat, 'etape', 'b', 'Je fais B')
  assert.deepEqual(b.etapes.map((e) => e.statut), ['fait', 'en-cours'])
  assert.equal(b.message, 'Je fais B')
  assert.throws(() => appliquer(etat, 'etape', 'z'), /Étape inconnue/)
  const f = appliquer(b, 'fini', '{"slug":"x"}')
  assert.equal(f.statut, 'fini')
  assert.deepEqual(f.resultat, { slug: 'x' })
})

test('remake : la vidéo est validée, le skill rend compte et le résultat arrive', async () => {
  const r = await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@createur.demo.test/video/7569', profil: 'moi', video: '7569' })
  assert.equal(r.status, 201)
  const lance = await r.json()
  assert.equal(lance.id, 'remake-7569')
  assert.equal(lance.etapes.length, 5)
  const t = await attendre('remake-7569')
  assert.equal(t.statut, 'fini')
  assert.equal(t.resultat.slug, 'mon-remake')
  assert.equal(t.resultat.demande, '/remake https://www.tiktok.com/@createur.demo.test/video/7569 moi')
  assert.ok(t.etapes.every((e) => e.statut === 'fait'))
})

test('remake sans profil : la vidéo est refaite pour la marque par défaut, la première de poles.json', async () => {
  const lance = await (await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@createur.demo.test/video/7570', video: '7570' })).json()
  assert.equal(lance.commande, '/remake https://www.tiktok.com/@createur.demo.test/video/7570 moi')
  assert.equal(lance.contexte.profil, 'moi')
  await attendre(lance.id)
  // Une autre marque se demande par son id.
  const cuisine = await (await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@createur.demo.test/video/7571', profil: 'cuisine-lea', video: '7571' })).json()
  assert.equal(cuisine.commande, '/remake https://www.tiktok.com/@createur.demo.test/video/7571 cuisine-lea')
  await attendre(cuisine.id)
})

test('travaux : ni commande libre, ni adresse douteuse, ni identifiant hors du dossier', async () => {
  assert.equal((await appel('/api/travaux', { type: 'shell', commande: 'rm -rf /' })).status, 400)
  assert.equal((await appel('/api/travaux', { type: 'remake', url: 'https://exemple.com/x; calc', profil: 'moi' })).status, 400)
  assert.equal((await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@a/video/1', profil: 'inconnu' })).status, 400)
  assert.equal((await appel('/api/travaux', { type: 'montage', slug: '../secret' })).status, 400)
  assert.equal((await appel('/api/travaux/..%2F..%2Fenv')).status, 404)
})

// Un faux Claude qui ne conclut qu'une fois la porte ouverte : un travail « en cours » tant qu'on veut.
function porte(nom) {
  const f = path.join(process.env.HERMES_DONNEES, `porte-${nom}`)
  process.env.FAUX_CLAUDE_PORTE = f
  return () => writeFileSync(f, '')
}
const envoyer = (methode, chemin, corps) =>
  fetch(base + chemin, { method: methode, headers: { 'content-type': 'application/json', origin: base }, body: corps ? JSON.stringify(corps) : undefined })
const remake = (n) => appel('/api/travaux', { type: 'remake', url: `https://www.tiktok.com/@file.test/video/${n}`, profil: 'moi', video: String(n) }).then((r) => r.json())

test('file : au-delà de trois remakes, les suivants attendent leur tour et partent tout seuls', async () => {
  const ouvrir = porte('file')
  try {
    const lances = []
    for (const n of [101, 102, 103, 104, 105]) lances.push(await remake(n))
    assert.deepEqual(lances.map((t) => t.statut), ['en-cours', 'en-cours', 'en-cours', 'en-file', 'en-file'])
    assert.deepEqual(lances.map((t) => t.rang), [null, null, null, 1, 2])
    // La liste porte le rang, pour « En attente, 2e dans la file » sur la carte.
    const liste = (await (await appel('/api/travaux?type=remake')).json()).travaux
    assert.equal(liste.find((t) => t.id === 'remake-105').rang, 2)
    // Redemander un travail en file le rend tel quel, sans le doubler.
    assert.equal((await remake(105)).rang, 2)
    // Annuler un travail en file le retire : le suivant avance d'une place.
    const retire = await (await appel('/api/travaux/remake-104/annuler', {})).json()
    assert.equal(retire.statut, 'annule')
    assert.equal(retire.message, 'Retiré de la file')
    assert.equal((await (await appel('/api/travaux/remake-105')).json()).rang, 1)
    ouvrir()
    // Une place se libère : le cinquième démarre tout seul et finit. On lit le fichier, jamais l'API (qui rattraperait
    // elle aussi la file) : c'est le lanceur qui finit qui démarre le suivant.
    const brut = () => {
      try {
        return JSON.parse(readFileSync(path.join(process.env.HERMES_DONNEES, 'travaux', 'remake-105.json'), 'utf8')).statut
      } catch {
        return null
      }
    }
    for (let i = 0; i < 150 && brut() !== 'fini'; i++) await new Promise((r) => setTimeout(r, 100))
    assert.equal(brut(), 'fini')
    const cinq = await attendre('remake-105', (t) => t.statut === 'fini')
    assert.equal(cinq.resultat.slug, 'mon-remake')
    for (const n of [101, 102, 103]) assert.equal((await attendre(`remake-${n}`)).statut, 'fini')
    assert.equal((await (await appel('/api/travaux/remake-104')).json()).statut, 'annule')
  } finally {
    ouvrir()
    delete process.env.FAUX_CLAUDE_PORTE
  }
})

test('file : un seul rendu à la fois, la revue attend la fin du montage', async () => {
  const ouvrir = porte('rendu')
  try {
    const montage = await (await appel('/api/travaux', { type: 'montage', slug: 'test-monteur-ia' })).json()
    const revue = await (await appel('/api/travaux', { type: 'revue', slug: 'mon-remake', version: 'v1' })).json()
    assert.equal(montage.statut, 'en-cours')
    assert.deepEqual([revue.statut, revue.rang], ['en-file', 1])
    // Un remake n'est pas un rendu : il part tout de suite.
    const r = await remake(106)
    assert.equal(r.statut, 'en-cours')
    ouvrir()
    assert.equal((await attendre(montage.id)).statut, 'fini')
    assert.equal((await attendre(revue.id, (t) => t.statut === 'fini')).statut, 'fini')
    await attendre(r.id)
  } finally {
    ouvrir()
    delete process.env.FAUX_CLAUDE_PORTE
  }
})

test('remake : une vidéo déjà scriptée rend son projet, Claude ne repart jamais', async () => {
  // Déjà dans scriptes.json de la veille, et son projet existe : le résultat, sans lancer Claude.
  const veille = await (await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@astucesia.test/video/9', profil: 'moi', video: 'tt-9' })).json()
  assert.equal(veille.statut, 'fini')
  assert.deepEqual(veille.resultat, { slug: 'test-monteur-ia', deja: true })
  assert.ok(!existsSync(path.join(process.env.HERMES_DONNEES, 'travaux', 'remake-tt-9.log')))
  // Un remake fait par le terminal, hors des travaux : son projet porte remake.url, ça suffit.
  const projet = path.join(process.env.HERMES_CONTENU, 'projets', 'remake-du-terminal')
  mkdirSync(projet, { recursive: true })
  writeFileSync(path.join(projet, 'projet.json'), JSON.stringify({ titre: 'Fait au terminal', pole: 'moi', statut: 'tournage', remake: { url: 'https://www.tiktok.com/@createur.demo.test/video/7701372382652517665?lang=fr' } }))
  const terminal = await (await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@createur.demo.test/video/7701372382652517665', profil: 'moi', video: '7701372382652517665' })).json()
  assert.deepEqual([terminal.statut, terminal.resultat.slug], ['fini', 'remake-du-terminal'])
  // Un remake déjà fini par Hermes : le même travail revient, pas une deuxième analyse.
  const avant = await (await appel('/api/travaux/remake-7569')).json()
  const encore = await (await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@createur.demo.test/video/7569', profil: 'moi', video: '7569' })).json()
  assert.deepEqual([encore.statut, encore.debut, encore.resultat.slug], ['fini', avant.debut, 'mon-remake'])
  // scriptes.json qui pointe vers un projet disparu : la vidéo peut être refaite.
  const absent = await (await appel('/api/travaux', { type: 'remake', url: 'https://www.tiktok.com/@astucesia.test/video/12', profil: 'moi', video: 'tt-12' })).json()
  assert.notEqual(absent.statut, 'fini')
  await attendre(absent.id)
})

test('montage : le style choisi (vidéo d’origine ou par défaut) part dans la commande et dans projet.json', async () => {
  assert.equal((await envoyer('PATCH', '/api/projets/test-monteur-ia', { styleMontage: 'reference' })).status, 200)
  const meta = JSON.parse(readFileSync(path.join(process.env.HERMES_CONTENU, 'projets', 'test-monteur-ia', 'projet.json'), 'utf8'))
  assert.equal(meta.styleMontage, 'reference')
  assert.equal((await envoyer('PATCH', '/api/projets/test-monteur-ia', { styleMontage: 'n-importe' })).status, 400)
  const lance = await (await appel('/api/travaux', { type: 'montage', slug: 'test-monteur-ia', styleMontage: 'reference' })).json()
  assert.equal(lance.commande, '/montage test-monteur-ia style=reference')
  assert.equal(lance.contexte.styleMontage, 'reference')
  const t = await attendre(lance.id)
  assert.equal(t.resultat.demande, '/montage test-monteur-ia style=reference')
  assert.equal((await appel('/api/travaux', { type: 'montage', slug: 'test-monteur-ia', styleMontage: 'autre' })).status, 400)
})

test('revue : le retour écrit dans revues/vN.json part à /revue, et v(N+1) arrive', async () => {
  const slug = 'test-monteur-ia'
  const versions = path.join(process.env.HERMES_CONTENU, 'projets', slug, 'versions')
  const derniere = `v${Math.max(...readdirSync(versions).map((f) => Number(f.match(/^v(\d+)\.mp4$/)?.[1] ?? 0)))}`
  const c = await (await envoyer('POST', `/api/projets/${slug}/revues/${derniere}/commentaires`, { t: 3.2, texte: 'Des sous-titres plus gros' })).json()
  assert.equal(c.statut, 'ouvert')
  const lance = await (await appel('/api/travaux', { type: 'revue', slug, version: derniere })).json()
  assert.equal(lance.id, `revue-${slug}`)
  assert.equal(lance.commande, `/revue ${slug} ${derniere}`)
  assert.deepEqual(lance.etapes.map((e) => e.id), ['retours', 'corrections', 'rendu', 'controle'])
  const t = await attendre(lance.id)
  assert.equal(t.statut, 'fini')
  assert.equal(t.resultat.version, `v${Number(derniere.slice(1)) + 1}`)
  const revue = JSON.parse(readFileSync(path.join(process.env.HERMES_CONTENU, 'projets', slug, 'revues', `${derniere}.json`), 'utf8'))
  assert.equal(revue.commentaires.find((x) => x.id === c.id).statut, 'resolu')
  assert.equal((await appel('/api/travaux', { type: 'revue', slug, version: 'derniere' })).status, 400)
})

test('chaque type de travail tourne en Opus, effort medium', async () => {
  const { TYPES } = await import('../../server/travaux.mjs')
  const params = { remake: { url: 'https://www.tiktok.com/@a/video/1', profil: 'moi', video: '1' }, montage: { slug: 'x' }, revue: { slug: 'x', version: 'v1' }, programmer: { slug: 'x', reseaux: ['tiktok'] } }
  assert.deepEqual(Object.keys(TYPES), ['remake', 'montage', 'revue', 'programmer', 'rendu-rush'])
  for (const [type, t] of Object.entries(TYPES)) {
    const p = t.preparer(params[type] ?? { slug: 'x' })
    // Le rendu d'un rush (Studio) lance un programme fixe, sans Claude.
    if (p.programme) {
      assert.deepEqual([type, p.modele, p.demande], ['rendu-rush', undefined, undefined])
      continue
    }
    assert.deepEqual([type, p.modele, p.effort], [type, 'opus', 'medium'])
  }
})

test('travaux : un Claude qui échoue sans conclure laisse un message lisible', async () => {
  process.env.FAUX_CLAUDE = 'erreur'
  try {
    await appel('/api/travaux', { type: 'montage', slug: 'projet-rate' })
    const t = await attendre('montage-projet-rate')
    assert.equal(t.statut, 'erreur')
    assert.match(t.message, /yt-dlp a échoué/)
  } finally {
    delete process.env.FAUX_CLAUDE
  }
})
