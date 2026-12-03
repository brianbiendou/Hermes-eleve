// Studio : toutes les vidéos montées, lues sur le PC (projets de Hermes et livraisons des ateliers), sans copie.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const dossier = preparerDonnees()
process.env.HERMES_DONNEES = dossier
const contenu = process.env.HERMES_CONTENU
const livraison = path.join(dossier, '_atelier-mp', 'livraison')
mkdirSync(path.join(livraison, 'planches'), { recursive: true })
writeFileSync(path.join(livraison, 'tm10-seule.mp4'), 'video-tm10')
writeFileSync(path.join(livraison, 'tm10-seule.png'), 'png-tm10')
writeFileSync(path.join(livraison, 'tm11-onglets.mp4'), 'video-tm11')
writeFileSync(path.join(livraison, 'notes.txt'), 'pas une vidéo')
writeFileSync(path.join(livraison, 'planches', 'cache.mp4'), 'sous-dossier ignoré')
process.env.HERMES_ATELIERS_VIDEO = JSON.stringify([{ id: 'voyage-tom', nom: 'Atelier Voyage de Tom', pole: 'voyage-tom', dossier: livraison }])
// tm10 est rangée dans un projet de Hermes : elle n'apparaît qu'une fois, avec son projet.
const projet = path.join(contenu, 'projets', 'tm10-seule')
mkdirSync(path.join(projet, 'versions'), { recursive: true })
writeFileSync(path.join(projet, 'projet.json'), JSON.stringify({ titre: 'La seule à y penser', pole: 'voyage-tom', type: 'pub', statut: 'revue', source: path.join(livraison, 'tm10-seule.mp4') }))
writeFileSync(path.join(projet, 'versions', 'v1.mp4'), 'v1')

const { creerApp } = await import('../../server/app.mjs')
let serveur, base
before(async () => {
  serveur = creerApp().listen(0, '127.0.0.1')
  await new Promise((r) => serveur.once('listening', r))
  base = `http://127.0.0.1:${serveur.address().port}`
})
after(() => serveur.close())

test('les vidéos montées des projets et des ateliers, une seule fois chacune, servies depuis le PC', async () => {
  const r = await fetch(`${base}/api/videos`)
  assert.equal(r.status, 200)
  const { videos } = await r.json()
  const tm10 = videos.filter((v) => v.titre === 'La seule à y penser' || v.nomFichier === 'tm10-seule.mp4')
  assert.equal(tm10.length, 1)
  assert.deepEqual([tm10[0].projet, tm10[0].version, tm10[0].nomOrigine, tm10[0].statut], ['tm10-seule', 'v1', 'Atelier Voyage de Tom', 'revue'])
  assert.ok(tm10[0].miniature, 'la miniature de l’atelier sert au projet')
  const tm11 = videos.find((v) => v.nomFichier === 'tm11-onglets.mp4')
  assert.deepEqual([tm11.titre, tm11.pole, tm11.projet], ['tm11 onglets', 'voyage-tom', null])
  assert.ok(!videos.some((v) => v.nomFichier === 'cache.mp4' || v.nomFichier === 'notes.txt'))
  // Le fichier est lu où il est.
  const f = await fetch(`${base}/media/pc/${encodeURIComponent(tm11.id)}`)
  assert.equal(f.status, 200)
  assert.equal(await f.text(), 'video-tm11')
  assert.equal(await (await fetch(`${base}/media/pc/${encodeURIComponent(tm10[0].miniature)}`)).text(), 'png-tm10')
  // Aucun chemin forgé ne sort des dossiers connus.
  const forge = (racine, rel) => `${racine}~${Buffer.from(rel).toString('base64url')}`
  for (const id of [forge('voyage-tom', '../secret.mp4'), forge('voyage-tom', 'notes.txt'), forge('inconnu', 'tm11-onglets.mp4'), 'nimporte']) {
    assert.equal((await fetch(`${base}/media/pc/${encodeURIComponent(id)}`)).status, 404, id)
  }
})

test('une vidéo publiée, rangée par l’archiveur, se lit dans le dossier d’archives du .env (le même que l’archiveur)', async () => {
  // Un projet publié : il ne garde que projet.json et archive.json, sa vidéo est dans <archives>/projets/<slug>/versions.
  const slug = 'publiee-rangee'
  mkdirSync(path.join(contenu, 'projets', slug), { recursive: true })
  writeFileSync(path.join(contenu, 'projets', slug, 'projet.json'), JSON.stringify({ titre: 'Publiée et rangée', pole: 'moi', type: 'reseaux', statut: 'publie' }))
  writeFileSync(path.join(contenu, 'projets', slug, 'archive.json'), JSON.stringify({ le: '2026-11-20T10:00:00.000Z' }))
  const archives = path.join(dossier, '_archives-du-env')
  mkdirSync(path.join(archives, 'projets', slug, 'versions'), { recursive: true })
  writeFileSync(path.join(archives, 'projets', slug, 'versions', 'v2.mp4'), 'video-rangee')
  const avant = process.env.HERMES_ARCHIVES
  delete process.env.HERMES_ARCHIVES
  try {
    const trouver = async () => (await (await fetch(`${base}/api/videos`)).json()).videos.find((v) => v.projet === slug)
    // Sans réglage, le dossier archives/ de Hermes : la vidéo n'y est pas.
    assert.equal(await trouver(), undefined)
    // HERMES_ARCHIVES dans le .env (entre guillemets, comme l'écrit souvent un éditeur) : la vidéo est retrouvée et servie.
    writeFileSync(process.env.HERMES_ENV, `# Archives\nHERMES_ARCHIVES="${archives}"\n`)
    const v = await trouver()
    assert.deepEqual([v.archive, v.version], [true, 'v2'])
    assert.equal(await (await fetch(`${base}/media/pc/${encodeURIComponent(v.id)}`)).text(), 'video-rangee')
  } finally {
    writeFileSync(process.env.HERMES_ENV, '')
    if (avant === undefined) delete process.env.HERMES_ARCHIVES
    else process.env.HERMES_ARCHIVES = avant
  }
})
