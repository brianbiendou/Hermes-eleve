// Bouton « Actualiser » d'un réseau : un relevé gratuit de ce réseau pour ce profil, lancé en arrière-plan par une liste
// blanche (jamais une commande de l'interface, jamais treg), un seul à la fois, conclu avec un résumé lisible.
// Jamais un vrai relevé réseau ici : HERMES_VEILLE_SCRIPT pointe sur une fausse veille.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
process.env.HERMES_VEILLE_SCRIPT = path.resolve(import.meta.dirname, '..', 'ephemeres', 'faux-veille.mjs')
const { creerApp } = await import('../../server/app.mjs')

let serveur, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
})
after(() => serveur.close())

const appel = async (chemin, corps) => {
  const r = await fetch(base + chemin, {
    method: corps === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  })
  return { status: r.status, corps: await r.json().catch(() => null) }
}
async function attendreFin(plateforme) {
  for (let i = 0; i < 150; i++) {
    const { corps } = await appel(`/api/reseaux/${plateforme}/releve`)
    if (corps.statut !== 'en-cours') return corps
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Le relevé ne finit pas')
}
const etatBrut = (p) => JSON.parse(readFileSync(path.join(dossier, 'releves', `${p}.json`), 'utf8'))
const journal = (p) => readFileSync(path.join(dossier, 'releves', `${p}.log`), 'utf8')
const sansTiretLong = (t) => assert.doesNotMatch(t, /[\u2013\u2014]/)

test('refuse un réseau ou un profil inconnus, et rien n’est lancé', async () => {
  assert.equal((await appel('/api/reseaux/facebook/releve', { marque: 'moi' })).status, 404)
  assert.equal((await appel('/api/reseaux/facebook/releve')).status, 404)
  for (const corps of [{ marque: 'inconnu' }, {}, { marque: ['moi'] }, { marque: 'moi; calc' }, { marque: '../moi' }]) {
    const r = await appel('/api/reseaux/tiktok/releve', corps)
    assert.equal(r.status, 400, JSON.stringify(corps))
    assert.equal(r.corps.erreur, 'Profil inconnu')
  }
  assert.ok(!existsSync(path.join(dossier, 'releves', 'tiktok.log')))
  assert.deepEqual(await (await fetch(`${base}/api/reseaux/tiktok/releve`)).json(), { plateforme: 'tiktok', statut: 'aucun', derniereLigne: null })
})

test('TikTok sans session : lancé une fois, un second clic rend le même, l’état fini dit de se connecter', async () => {
  const porte = path.join(dossier, 'porte-tiktok')
  process.env.FAUX_VEILLE_PORTE = porte
  process.env.FAUX_VEILLE = 'connexion'
  const lance = await appel('/api/reseaux/tiktok/releve', { marque: 'moi' })
  assert.equal(lance.status, 201)
  assert.equal(lance.corps.statut, 'en-cours')
  assert.equal(lance.corps.deja, false)
  assert.equal(lance.corps.marque, 'moi')
  assert.ok(!('pid' in lance.corps) && !('pidVeille' in lance.corps))

  // Le lanceur démarre la veille et note les deux pid ; la page lit la dernière ligne du journal.
  for (let i = 0; i < 100 && !(existsSync(path.join(dossier, 'releves', 'tiktok.log')) && journal('tiktok').includes('@astucesia.test')); i++) await new Promise((r) => setTimeout(r, 50))
  for (let i = 0; i < 100 && !etatBrut('tiktok').pidVeille; i++) await new Promise((r) => setTimeout(r, 50))
  assert.ok(Number.isInteger(etatBrut('tiktok').pid) && Number.isInteger(etatBrut('tiktok').pidVeille))
  const enCours = await appel('/api/reseaux/tiktok/releve')
  assert.equal(enCours.corps.statut, 'en-cours')
  assert.equal(enCours.corps.derniereLigne, '@astucesia.test : 12 vidéos lues')

  // Un second clic (même d'un autre profil) pendant qu'il tourne : le même relevé, pas un deuxième.
  const second = await appel('/api/reseaux/tiktok/releve', { marque: 'cuisine-lea' })
  assert.equal(second.status, 200)
  assert.equal(second.corps.deja, true)
  assert.equal(second.corps.debut, lance.corps.debut)
  assert.equal(second.corps.marque, 'moi')
  const lancements = journal('tiktok').match(/^ARGS /gm)
  assert.equal(lancements.length, 1)

  writeFileSync(porte, '')
  const fin = await attendreFin('tiktok')
  delete process.env.FAUX_VEILLE_PORTE
  assert.equal(fin.statut, 'fini')
  assert.equal(fin.code, 0)
  assert.ok(fin.fin)
  assert.equal(fin.derniereLigne, null)
  assert.equal(fin.resume.issue, 'connexion')
  assert.equal(fin.resume.connexion, 'requise')
  assert.equal(fin.resume.commande, 'node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com')
  assert.equal(fin.resume.nouveaux, 0)
  assert.equal(fin.resume.bilan, '0/25 comptes listés, 24 remis à jour, 0 nouvelle(s), 1257 suivies')
  assert.equal(fin.message, fin.resume.texte)
  assert.match(fin.message, /^TikTok attend ta connexion : .*Connecte-toi une fois avec node outils\/visuels\/capture_web\.mjs --connexion https:\/\/www\.tiktok\.com, puis relance\.$/)
  sansTiretLong(fin.message)

  // La commande lancée : exactement ce réseau, ce profil et --force, rien d'autre (ni treg, ni option libre).
  const args = JSON.parse(journal('tiktok').match(/^ARGS (.+)$/m)[1])
  assert.deepEqual(args, ['--reseau', 'tiktok', '--pole', 'moi', '--force'])
  assert.doesNotMatch(journal('tiktok'), /treg/i)

  // Fini : un nouveau clic relance bien un relevé.
  const encore = await appel('/api/reseaux/tiktok/releve', { marque: 'cuisine-lea' })
  assert.equal(encore.status, 201)
  const fin2 = await attendreFin('tiktok')
  assert.equal(fin2.marque, 'cuisine-lea')
  assert.deepEqual(JSON.parse(journal('tiktok').match(/^ARGS (.+)$/m)[1]), ['--reseau', 'tiktok', '--pole', 'cuisine-lea', '--force'])
})

test('Instagram sans session, YouTube avec des nouvelles vidéos, une veille qui plante : chacun son résumé', async () => {
  process.env.FAUX_VEILLE = 'connexion'
  assert.equal((await appel('/api/reseaux/instagram/releve', { marque: 'voyage-tom' })).status, 201)
  const insta = await attendreFin('instagram')
  assert.equal(insta.resume.issue, 'connexion')
  assert.equal(insta.resume.commande, 'node outils/visuels/capture_web.mjs --connexion https://www.instagram.com')
  assert.match(insta.message, /^Instagram attend ta connexion : sans session dans le Chrome de Hermes, pas de nouveaux reels/)

  process.env.FAUX_VEILLE = 'ok'
  assert.equal((await appel('/api/reseaux/youtube/releve', { marque: 'moi' })).status, 201)
  const yt = await attendreFin('youtube')
  assert.equal(yt.statut, 'fini')
  assert.equal(yt.resume.issue, 'ok')
  assert.equal(yt.resume.nouveaux, 3)
  assert.equal(yt.resume.commande, null)
  assert.equal(yt.message, 'Relevé YouTube fini : 3 nouvelles vidéos (3/3 comptes listés, 3 nouvelle(s), 120 suivies).')

  process.env.FAUX_VEILLE = 'vide'
  await appel('/api/reseaux/youtube/releve', { marque: 'cuisine-lea' })
  const vide = await attendreFin('youtube')
  assert.equal(vide.resume.issue, 'vide')
  assert.match(vide.message, /^Tu ne suis encore aucun compte YouTube pour ce profil/)

  process.env.FAUX_VEILLE = 'plante'
  await appel('/api/reseaux/tiktok/releve', { marque: 'moi' })
  const plante = await attendreFin('tiktok')
  assert.equal(plante.statut, 'erreur')
  assert.equal(plante.code, 1)
  assert.equal(plante.resume.issue, 'erreur')
  assert.equal(plante.message, 'Le relevé TikTok a échoué : Chrome introuvable sur ce PC.')
  delete process.env.FAUX_VEILLE
})

test('un relevé perdu (processus mort) n’est pas « en cours » pour toujours, et se relance', async () => {
  // Un pid qui a existé puis s'est terminé.
  const mort = spawn(process.execPath, ['-e', ''], { windowsHide: true })
  await new Promise((r) => mort.once('exit', r))
  const il = new Date(Date.now() - 5 * 60_000).toISOString()
  mkdirSync(path.join(dossier, 'releves'), { recursive: true })
  writeFileSync(path.join(dossier, 'releves', 'tiktok.json'), JSON.stringify({
    id: 'releve-tiktok', plateforme: 'tiktok', marque: 'moi', statut: 'en-cours', message: 'Relevé TikTok lancé', resume: null, code: null,
    demandeLe: il, debut: il, fin: null, pid: mort.pid, pidVeille: mort.pid,
  }))
  // La veille est morte en route : un journal coupé, et aucun job écrit par elle.
  writeFileSync(path.join(dossier, 'releves', 'tiktok.log'), 'Veille 10:00:00 : TikTok\nTikTok :\n')
  rmSync(path.join(dossier, 'automatisations', 'jobs', 'veille.json'), { force: true })
  const lu = (await appel('/api/reseaux/tiktok/releve')).corps
  assert.equal(lu.statut, 'erreur')
  assert.equal(lu.code, null)
  assert.equal(lu.message, 'Le relevé TikTok s’est arrêté sans finir (Hermes ou le PC a coupé). Relance-le.')

  // Un lanceur qui n'a jamais démarré (aucun pid) depuis plus d'une minute : perdu aussi, et un clic relance.
  writeFileSync(path.join(dossier, 'releves', 'tiktok.json'), JSON.stringify({ ...etatBrut('tiktok'), statut: 'en-cours', pid: null, pidVeille: null, debut: il, fin: null }))
  process.env.FAUX_VEILLE = 'connexion'
  const relance = await appel('/api/reseaux/tiktok/releve', { marque: 'moi' })
  assert.equal(relance.status, 201)
  assert.equal(relance.corps.deja, false)
  assert.notEqual(relance.corps.debut, il)
  const fin = await attendreFin('tiktok')
  assert.equal(fin.resume.issue, 'connexion')
  delete process.env.FAUX_VEILLE
})

test('ce qui part vers l’écran : ni tiret long, ni jeton', async () => {
  const { propre } = await import('../../server/releves.mjs')
  assert.equal(propre('TikTok \u2014 erreur'), 'TikTok, erreur')
  assert.equal(propre('GET https://graph.instagram.com/me?fields=id&access_token=IGQVJ123abc'), 'GET https://graph.instagram.com/me?fields=id&access_token=…')
  assert.equal(propre(`clé ${'a'.repeat(48)} fin`), 'clé … fin')
})
