import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
const { creerApp } = await import('../../server/app.mjs')

let serveur, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
})
after(() => serveur.close())

const api = async (chemin, methode = 'GET', corps) => {
  const r = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: corps ? { 'content-type': 'application/json' } : undefined,
    body: corps ? JSON.stringify(corps) : undefined,
  })
  return { status: r.status, corps: await r.json().catch(() => null) }
}
const lire = (...s) => JSON.parse(readFileSync(path.join(dossier, 'veille', 'instagram', ...s), 'utf8'))

test('la veille recalcule ratio et outlier depuis la médiane du compte', async () => {
  const { corps } = await api('/api/reseaux/instagram/veille')
  assert.equal(corps.comptes.length, 9)
  assert.equal(corps.comptes.find((c) => c.handle === 'nouveau.compte.test').scanne, false)
  for (const p of corps.publications) {
    assert.equal(p.ratio, Math.round((p.vues / p.mediane) * 10) / 10)
    assert.equal(p.outlier, p.ratio >= 2 && p.vues >= 20000)
  }
  assert.ok(corps.publications.some((p) => p.outlier))
  assert.ok(corps.publications[0].miniature.startsWith('/media/veille/instagram/miniatures/'))
  const dates = corps.publications.map((p) => p.date)
  assert.deepEqual(dates, [...dates].sort().reverse())
  assert.equal(corps.publications.find((p) => p.id === 'ig-code.hors.niche.test-3').masque, true)
  assert.equal((await api('/api/reseaux/facebook/veille')).status, 404)
})

test('masquer une publication s’écrit à part, sans toucher au fichier du scan', async () => {
  const avant = readFileSync(path.join(dossier, 'veille', 'instagram', 'publications.json'), 'utf8')
  assert.equal((await api('/api/reseaux/instagram/publications/ig-hook.maitre.test-0', 'PATCH', { masque: true })).status, 200)
  assert.ok(lire('masques.json').ids.includes('ig-hook.maitre.test-0'))
  await api('/api/reseaux/instagram/publications/ig-code.hors.niche.test-3', 'PATCH', { masque: false })
  assert.ok(!lire('masques.json').ids.includes('ig-code.hors.niche.test-3'))
  assert.equal(readFileSync(path.join(dossier, 'veille', 'instagram', 'publications.json'), 'utf8'), avant)
  assert.equal((await api('/api/reseaux/instagram/publications/x', 'PATCH', { masque: 'oui' })).status, 400)
})

test('valider une vidéo pour une marque : par profil, à part du scan, et annulable', async () => {
  assert.equal((await api('/api/reseaux/instagram/publications/ig-hook.maitre.test-0', 'PATCH', { valide: true, marque: 'cuisine-lea' })).status, 200)
  assert.ok(lire('valides.json').videos['cuisine-lea:ig-hook.maitre.test-0'])
  const veille = (await api('/api/reseaux/instagram/veille')).corps
  assert.deepEqual(veille.publications.find((p) => p.id === 'ig-hook.maitre.test-0').validePour, ['cuisine-lea'])
  await api('/api/reseaux/instagram/publications/ig-hook.maitre.test-0', 'PATCH', { valide: false, marque: 'cuisine-lea' })
  assert.equal(lire('valides.json').videos['cuisine-lea:ig-hook.maitre.test-0'], undefined)
  assert.equal((await api('/api/reseaux/instagram/publications/ig-hook.maitre.test-0', 'PATCH', { valide: true, marque: 'inconnu' })).status, 400)
})

test('ajouter, classer et retirer un compte surveillé', async () => {
  const ajout = await api('/api/reseaux/instagram/comptes', 'POST', { handle: 'https://www.instagram.com/Nouveau_Createur/' })
  assert.equal(ajout.status, 201)
  assert.equal(ajout.corps.handle, 'nouveau_createur')
  assert.equal((await api('/api/reseaux/instagram/comptes', 'POST', { handle: '@nouveau_createur' })).status, 409)
  assert.equal((await api('/api/reseaux/instagram/comptes', 'POST', { handle: 'pas valide !' })).status, 400)
  await api('/api/reseaux/instagram/comptes/nouveau_createur', 'PATCH', { niche: false })
  assert.equal(lire('comptes.json').comptes.find((c) => c.handle === 'nouveau_createur').niche, false)
  // Le pôle d'une inspiration se change ; un pôle inconnu est refusé, et la veille le reporte sur ses publications.
  await api('/api/reseaux/instagram/comptes/nouveau_createur', 'PATCH', { marque: 'cuisine-lea' })
  assert.equal(lire('comptes.json').comptes.find((c) => c.handle === 'nouveau_createur').marque, 'cuisine-lea')
  assert.equal((await api('/api/reseaux/instagram/comptes/nouveau_createur', 'PATCH', { marque: 'inconnue' })).status, 400)
  const veille = (await api('/api/reseaux/instagram/veille')).corps
  assert.ok(veille.marques.some((m) => m.id === 'cuisine-lea'))
  assert.ok(veille.publications.every((p) => typeof p.marque === 'string'))
  await api('/api/reseaux/instagram/comptes/nouveau_createur', 'PATCH', { retirer: true })
  assert.ok(!lire('comptes.json').comptes.some((c) => c.handle === 'nouveau_createur'))
  assert.equal((await api('/api/reseaux/instagram/comptes/inconnu', 'PATCH', { retirer: true })).status, 404)
})

test('mes stats : la marque demandée, sinon la première ; rien tant que le compte n’est pas connecté', async () => {
  const moi = (await api('/api/reseaux/instagram/stats')).corps
  assert.equal(moi.marque, 'moi')
  assert.equal(moi.stats.abonnes, 10412)
  assert.equal(moi.stats.enregistrements30j, 1844)
  assert.equal(moi.stats.parJour.length, 30)
  assert.equal(moi.lien, 'https://www.instagram.com/ma.marque/')
  const cuisine = (await api('/api/reseaux/instagram/stats?marque=cuisine-lea')).corps
  assert.equal(cuisine.marque, 'cuisine-lea')
  assert.equal(cuisine.stats, null)
  assert.deepEqual((await api('/api/reseaux/youtube/stats')).corps.marques.map((m) => m.id), ['cuisine-lea', 'voyage-tom'])
  // Ma marque n'a pas de compte YouTube : pas de stats YouTube, jamais celles d'une autre marque à sa place.
  const moiYoutube = (await api('/api/reseaux/youtube/stats?marque=moi')).corps
  assert.equal(moiYoutube.marque, null)
  assert.equal(moiYoutube.stats, null)
  assert.equal(moiYoutube.lien, null)
  assert.equal((await api('/api/reseaux/youtube/stats?marque=voyage-tom')).corps.lien, 'https://www.youtube.com/@voyagetom')
})

test('les médias de la veille sont servis, rien d’autre', async () => {
  const image = await fetch(`${base}/media/veille/instagram/miniatures/m0.jpg`)
  assert.equal(image.status, 200)
  assert.match(image.headers.get('content-type'), /image\/jpeg/)
  assert.equal((await fetch(`${base}/media/veille/instagram/comptes.json`)).status, 404)
  assert.equal((await fetch(`${base}/media/veille/instagram/..%2F..%2Fcomptes.json`)).status, 404)
  assert.equal((await fetch(`${base}/media/veille/instagram/miniatures/absente.jpg`)).status, 404)
})

test('veille TikTok : inspiration, enregistrements, durée, vues par jour et engagement', async () => {
  const maintenant = Date.parse('2025-11-04T10:00:00Z')
  const { lireVeille } = await import('../../server/reseaux.mjs')
  const v = await lireVeille('tiktok', maintenant)
  const p = (id) => v.publications.find((x) => x.id === id)
  assert.equal(p('tt-1').inspiration, true)
  assert.equal(p('tt-2').inspiration, false)
  assert.equal(p('tt-1').enregistrements, 500)
  assert.equal(p('tt-2').enregistrements, null)
  assert.equal(p('tt-1').duree, 42)
  assert.equal(p('tt-2').duree, null)
  // 34 jours : 100 000 / 34 ; engagement = (5000 + 200 + 300 + 500) / 100 000.
  assert.equal(p('tt-1').vuesParJour, Math.round(100000 / ((maintenant - Date.parse('2025-10-01T10:00:00Z')) / 86400000)))
  assert.equal(p('tt-1').engagement, 6)
  assert.equal(p('tt-2').engagement, 5.1)
  assert.equal(p('tt-3').engagement, null)
  // Publiée il y a moins d'un jour : on divise par 1.
  assert.equal(p('tt-4').vuesParJour, 756)
  assert.equal(p('tt-4').secondaire, 'voyage-tom')
  assert.equal(p('tt-4').marque, 'cuisine-lea')
  const compte = v.comptes.find((c) => c.handle === 'astucesia.test')
  assert.equal(compte.abonnes, 39900)
  assert.equal(compte.nom, 'Astuces IA')
})

test('marquer et démarquer une vidéo comme inspiration, à part du relevé', async () => {
  const lireTt = (f) => JSON.parse(readFileSync(path.join(dossier, 'veille', 'tiktok', f), 'utf8'))
  const avant = readFileSync(path.join(dossier, 'veille', 'tiktok', 'publications.json'), 'utf8')
  const ajout = await api('/api/reseaux/tiktok/publications/tt-2', 'PATCH', { inspiration: true })
  assert.equal(ajout.status, 200)
  assert.deepEqual(ajout.corps, { id: 'tt-2', inspiration: true })
  assert.equal(lireTt('inspirations.json').videos.find((x) => x.id === 'tt-2').compte, 'astucesia.test')
  await api('/api/reseaux/tiktok/publications/tt-2', 'PATCH', { inspiration: true })
  assert.equal(lireTt('inspirations.json').videos.filter((x) => x.id === 'tt-2').length, 1)
  await api('/api/reseaux/tiktok/publications/tt-1', 'PATCH', { inspiration: false })
  assert.ok(!lireTt('inspirations.json').videos.some((x) => x.id === 'tt-1'))
  assert.equal((await api('/api/reseaux/tiktok/veille')).corps.publications.find((x) => x.id === 'tt-2').inspiration, true)
  assert.equal(readFileSync(path.join(dossier, 'veille', 'tiktok', 'publications.json'), 'utf8'), avant)
  assert.equal((await api('/api/reseaux/tiktok/publications/tt-2', 'PATCH', { inspiration: 'oui' })).status, 400)
  assert.equal((await api('/api/reseaux/tiktok/publications/tt-2', 'PATCH', {})).status, 400)
  assert.equal((await api('/api/reseaux/tiktok/publications/inconnue', 'PATCH', { inspiration: true })).status, 404)
})

test('classement par mots-clés : les sujets génériques, ceux de la niche d’abord, et ce qui date la légende', async () => {
  const { classerParMotsCles, tableMotsDe } = await import('../../server/reseaux.mjs')
  const { POLES } = await import('../ephemeres/preparer.mjs')
  const niche = (id) => tableMotsDe(POLES.poles.find((p) => p.id === id).niche)
  // Sans niche : les sujets génériques ; à égalité, l'ordre de la liste tranche.
  assert.deepEqual(classerParMotsCles('Claude Code monte mes vidéos tout seul #claude #montage'), { sujet: 'ia', intemporel: true, raisonDatee: null, classePar: 'mots-cles' })
  assert.equal(classerParMotsCles('3 prompts ChatGPT pour ton site').sujet, 'ia')
  assert.equal(classerParMotsCles('5 raccourcis Windows #tech').sujet, 'tech')
  assert.equal(classerParMotsCles('Pourquoi ton cerveau te ment #psychologie').sujet, 'psychologie')
  assert.equal(classerParMotsCles('Ma recette de crêpes du dimanche').sujet, 'cuisine')
  // Avec la niche de Ma marque : ses sujets à elle passent devant les sujets génériques.
  const moi = niche('moi')
  assert.deepEqual(classerParMotsCles('Claude Code monte mes vidéos tout seul #claude #montage', moi), { sujet: 'montage', intemporel: true, raisonDatee: null, classePar: 'mots-cles' })
  assert.equal(classerParMotsCles('Mon agent n8n répond à mes clients #automatisation', moi).sujet, 'automatisation')
  assert.equal(classerParMotsCles('Cette appli code à ta place #dev', moi).sujet, 'code')
  assert.equal(classerParMotsCles('5 raccourcis Windows #tech', moi).sujet, 'tech')
  // Hors de la niche, les sujets génériques servent encore.
  assert.equal(classerParMotsCles('Pourquoi ton cerveau te ment #psychologie', moi).sujet, 'psychologie')
  // La niche de Cuisine de Léa a ses propres sujets et mots-clés (accents ignorés).
  const cuisine = niche('cuisine-lea')
  assert.equal(classerParMotsCles('Le gâteau au yaourt de ma grand-mère', cuisine).sujet, 'recettes')
  assert.equal(classerParMotsCles('L’astuce anti-gaspillage pour ton frigo', cuisine).sujet, 'astuces')
  assert.equal(classerParMotsCles('Ma recette de crêpes du dimanche', cuisine).sujet, 'recettes')
  // « j'ai » ne fait pas de l'IA ; « AI » en capitales, si.
  assert.equal(classerParMotsCles('J’ai mangé une crêpe').sujet, null)
  assert.equal(classerParMotsCles('Our own AI isn’t a model').sujet, 'ia')
  // Une sortie, une année ou une date : la vidéo est datée, avec sa raison.
  const sortie = classerParMotsCles('Claude vient de sortir une fonction')
  assert.equal(sortie.intemporel, false)
  assert.match(sortie.raisonDatee, /vient de sortir/)
  assert.match(classerParMotsCles('Mon setup IA en 2026').raisonDatee, /2026/)
  assert.match(classerParMotsCles('Claude Code le 3 novembre').raisonDatee, /3 novembre/)
  assert.equal(classerParMotsCles('La nouvelle mise à jour de ChatGPT').intemporel, false)
  // Sans mot-clé reconnu : rien n'est tranché.
  assert.deepEqual(classerParMotsCles('Regarde jusqu’à la fin'), { sujet: null, intemporel: null, raisonDatee: null, classePar: null })
})

test('la veille fusionne analyses.json, les mots-clés et l’étape des projets scriptés', async () => {
  const { lireVeille } = await import('../../server/reseaux.mjs')
  const v = await lireVeille('tiktok')
  const p = (id) => v.publications.find((x) => x.id === id)
  // Les sujets de la niche de chaque marque (contenu/poles.json) ; null tant que la niche est vide.
  assert.deepEqual(v.niches, { moi: ['ia', 'code', 'automatisation', 'montage', 'tech'], 'cuisine-lea': ['recettes', 'astuces'], 'voyage-tom': null })
  assert.equal(v.classementMaj, '2026-11-03T12:00:00.000Z')
  // Claude a classé : son avis prime sur les mots-clés (« raccourci » seul ne disait rien de l'intemporalité).
  assert.deepEqual([p('tt-10').sujet, p('tt-10').intemporel, p('tt-10').classePar], ['tech', true, 'claude'])
  assert.deepEqual([p('tt-11').sujet, p('tt-11').intemporel, p('tt-11').raisonDatee], ['ia', false, 'Parle de la sortie d’Opus 5.5'])
  assert.equal(p('tt-p1').sujet, 'psychologie')
  // Pas encore vue par Claude : les mots-clés.
  assert.deepEqual([p('tt-5').sujet, p('tt-5').intemporel, p('tt-5').classePar], ['montage', true, 'mots-cles'])
  assert.equal(p('tt-7').intemporel, false)
  assert.match(p('tt-7').raisonDatee, /vient de sortir/)
  assert.deepEqual([p('tt-19').sujet, p('tt-19').intemporel, p('tt-19').classePar], [null, null, null])
  // Scriptée : le projet et son statut ; un dossier absent donne une étape nulle.
  assert.deepEqual([p('tt-9').scripte, p('tt-9').projet, p('tt-9').etape], ['test-monteur-ia', 'test-monteur-ia', 'publication'])
  assert.deepEqual([p('tt-12').projet, p('tt-12').etape], ['remake-absent', null])
  assert.equal(p('tt-5').projet, undefined)
})

test('un remake fait au terminal (projet.json remake.url) compte comme scripté, avec la date du remake', async () => {
  const { lireVeille } = await import('../../server/reseaux.mjs')
  const projets = path.join(process.env.HERMES_CONTENU, 'projets')
  const ecrire = (slug, projet) => {
    mkdirSync(path.join(projets, slug), { recursive: true })
    writeFileSync(path.join(projets, slug, 'projet.json'), JSON.stringify(projet))
  }
  const aujourdhui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
  // Né aujourd'hui, comme son creeLe : la date du remake est la naissance du dossier, à la minute près.
  ecrire('remake-du-terminal', { titre: 'Fait au terminal', pole: 'moi', statut: 'tournage', creeLe: aujourdhui, remake: { url: 'https://www.tiktok.com/@astucesia.test/video/15?lang=fr' } })
  // Recopié bien après son creeLe : la naissance ne dit plus rien, creeLe à midi la remplace.
  ecrire('remake-ancien', { titre: 'Ancien', pole: 'moi', statut: 'montage', creeLe: '2020-01-02', source: { url: 'https://www.tiktok.com/@astucesia.test/video/16' } })
  const avant = Date.now()
  const v = await lireVeille('tiktok')
  const p = (id) => v.publications.find((x) => x.id === id)
  assert.deepEqual([p('tt-15').scripte, p('tt-15').projet, p('tt-15').etape], ['remake-du-terminal', 'remake-du-terminal', 'tournage'])
  assert.ok(Math.abs(Date.parse(p('tt-15').refaitLe) - avant) < 120_000, p('tt-15').refaitLe)
  assert.deepEqual([p('tt-16').scripte, p('tt-16').etape, p('tt-16').refaitLe], ['remake-ancien', 'montage', '2020-01-02T12:00:00.000Z'])
  // scriptes.json passe avant remake.url ; une vidéo que rien ne refait reste à faire.
  assert.equal(p('tt-9').scripte, 'test-monteur-ia')
  assert.equal(typeof p('tt-9').refaitLe, 'string')
  assert.deepEqual([p('tt-17').scripte, p('tt-17').refaitLe], [null, undefined])
  // Un projet disparu (scriptes.json pointe dans le vide) : ni étape, ni date.
  assert.deepEqual([p('tt-12').scripte, p('tt-12').etape, p('tt-12').refaitLe], ['remake-absent', null, null])
})
