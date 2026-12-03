import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { POLES } from '../ephemeres/preparer.mjs'

// Les tests écrivent dans un dossier temporaire, jamais dans le vrai contenu/.
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'hermes-atelier-'))
process.env.HERMES_CONTENU = path.join(tmp, 'contenu')
process.env.HERMES_ATELIER = path.join(tmp, 'atelier')
// Les marques d'exemple : un projet appartient toujours à une marque de contenu/poles.json.
await fs.mkdir(path.join(tmp, 'contenu'), { recursive: true })
await fs.writeFile(path.join(tmp, 'contenu', 'poles.json'), JSON.stringify(POLES))
const { cheminSur, slugifier, slugValide } = await import('../../server/atelier/fichiers.mjs')
const c = await import('../../server/atelier/contenu.mjs')
after(() => fs.rm(tmp, { recursive: true, force: true }))

test('lignesDuScript lit seulement la section « Texte à dire »', () => {
  const script = '# Titre\n\n## Hook\n- pas ça\n\n## Texte à dire\nPremière phrase.\n\n- Deuxième phrase.\n<!-- commentaire -->\n2. Troisième.\n\n## Visuels\n1. pas ça non plus'
  assert.deepEqual(c.lignesDuScript(script), ['Première phrase.', 'Deuxième phrase.', 'Troisième.'])
  // Commentaire sur plusieurs lignes : rien ne passe au téléprompteur.
  assert.deepEqual(c.lignesDuScript('## Texte à dire\nUn.\n<!-- repère\n  suite -->\nDeux.'), ['Un.', 'Deux.'])
})

test('lignesDuScript : sans section, tout le texte hors titres ; section vide, rien', () => {
  assert.deepEqual(c.lignesDuScript('# T\nA\nB'), ['A', 'B'])
  assert.deepEqual(c.lignesDuScript(null), [])
  assert.deepEqual(c.lignesDuScript('## Texte à dire\n<!-- pas de voix -->\n\n## Visuels\n1. plan'), [])
})

test('etapesDuScript lit le conducteur des vidéos d’atelier', () => {
  const s = `## Texte à dire
Bonjour.

## Conducteur
1. Installer Blender
   - télécharger le zip
   - vérifier la version
2. Lancer Claude
- taper claude

## Visuels
1. pas une étape`
  assert.deepEqual(c.etapesDuScript(s), [
    { titre: 'Installer Blender', points: ['télécharger le zip', 'vérifier la version'] },
    { titre: 'Lancer Claude', points: ['taper claude'] },
  ])
  assert.deepEqual(c.etapesDuScript('# rien'), [])
})

test('cheminSur refuse de sortir de la base', () => {
  const base = path.join(tmp, 'contenu')
  assert.equal(cheminSur(base, 'projets/a/b.mp4'), path.join(base, 'projets', 'a', 'b.mp4'))
  assert.throws(() => cheminSur(base, '../secret.txt'))
  assert.throws(() => cheminSur(base, 'projets/../../.env'))
  assert.throws(() => cheminSur(base, 'C:\\Windows\\win.ini'))
})

test('slugs : validation et fabrication', () => {
  assert.equal(slugValide('pub-3d-cuisine-lea'), true)
  assert.equal(slugValide('../x'), false)
  assert.equal(slugValide('A'), false)
  assert.equal(slugifier('Claude a fait la pub 3D de mon appli !'), 'claude-a-fait-la-pub-3d-de-mon-appli')
  assert.equal(slugifier('Été à Paris'), 'ete-a-paris')
  assert.throws(() => c.chemins.projet('../../etc'), /introuvable/)
})

test('cycle complet : projet, retour avec dessin, publication', async () => {
  const slug = await c.creerProjet({ titre: 'Test vidéo', pole: 'cuisine-lea' })
  assert.equal(slug, 'test-video')
  assert.equal(await c.creerProjet({ titre: 'Test vidéo' }), 'test-video-2')
  // Sans marque, la première de poles.json ; une marque inconnue est refusée.
  assert.equal((await c.lireProjet('test-video-2')).pole, 'moi')
  await assert.rejects(() => c.creerProjet({ titre: 'x', pole: 'inconnue' }), /Marque inconnue/)

  let p = await c.lireProjet(slug)
  assert.equal(p.type, 'reseaux')
  assert.equal(p.statut, 'script')

  // Une version livrée par Claude, puis un retour avec dessin.
  await fs.writeFile(path.join(tmp, 'contenu', 'projets', slug, 'versions', 'v1.mp4'), 'x')
  const png = 'data:image/png;base64,' + Buffer.from('png').toString('base64')
  const com = await c.ajouterCommentaire(slug, 'v1', { t: 8.54, texte: 'Plus de 3D ici', dessin: png })
  assert.match(com.dessin, /^projets\/test-video\/revues\/v1-c.+\.png$/)
  p = await c.lireProjet(slug)
  assert.equal(p.commentairesOuverts, 1)
  await c.majCommentaire(slug, 'v1', com.id, { statut: 'resolu' })
  assert.equal((await c.lireProjet(slug)).commentairesOuverts, 0)
  await assert.rejects(() => c.ajouterCommentaire(slug, 'v1', { texte: '   ' }), /vide/)
  await assert.rejects(() => c.ajouterCommentaire(slug, '../x', { texte: 'a' }), /Version invalide/)

  // Plan de publication écrit par Claude, coché par l’élève.
  const plan = {
    entrees: [
      { id: 'tiktok', plateforme: 'tiktok', date: '2026-10-16', heure: '19:00', statut: 'a-publier' },
      { id: 'instagram', plateforme: 'instagram', date: '2026-10-16', heure: '19:00', statut: 'a-publier' },
    ],
  }
  await fs.writeFile(path.join(tmp, 'contenu', 'projets', slug, 'publication', 'plan.json'), JSON.stringify(plan))
  await c.majEntreePublication(slug, 'tiktok', { statut: 'publie', lien: 'https://tiktok.com/x' })
  assert.notEqual((await c.lireProjet(slug)).statut, 'publie')
  await c.majEntreePublication(slug, 'instagram', { statut: 'publie' })
  assert.equal((await c.lireProjet(slug)).statut, 'publie')

  const cal = await c.calendrier(await c.listerProjets())
  assert.equal(cal.filter((e) => e.projet === slug).length, 2)
  assert.equal(cal[0].pole, 'cuisine-lea')
})

test('JSON cassé : signalé sans faire tomber la liste', async () => {
  const d = path.join(tmp, 'contenu', 'idees')
  await fs.mkdir(d, { recursive: true })
  await fs.writeFile(path.join(d, 'cassee.json'), '{ "titre": ')
  const idees = await c.listerIdees()
  assert.match(idees.find((i) => i.slug === 'cassee')._erreur, /JSON invalide/)
})

test('remplacerTexteADire : seule la section change, les commentaires suivent leurs phrases', () => {
  const s = '# T\n\n## Hook\n- garde\n\n## Texte à dire\n<!-- Chapitre 1 -->\nUn.\n- Deux.\n<!-- Chapitre 2\n   sur deux lignes -->\nTrois.\nQuatre.\n\n## Visuels\n1. plan\n'
  // Rien de modifié : fichier identique, octet pour octet.
  assert.equal(c.remplacerTexteADire(s, c.lignesDuScript(s)).replace('- Deux.', 'Deux.'), s.replace('- Deux.', 'Deux.'))
  // « Trois. » corrigée, « Deux. » supprimée, une phrase ajoutée en tête, puce et cadratin nettoyés.
  const r = c.remplacerTexteADire(s, ['- Zéro — avant.', 'Un.', 'Trois, corrigée.', 'Quatre.'])
  assert.equal(r, '# T\n\n## Hook\n- garde\n\n## Texte à dire\nZéro, avant.\n<!-- Chapitre 1 -->\nUn.\n<!-- Chapitre 2\n   sur deux lignes -->\nTrois, corrigée.\nQuatre.\n\n## Visuels\n1. plan\n')
  assert.deepEqual(c.lignesDuScript(r), ['Zéro, avant.', 'Un.', 'Trois, corrigée.', 'Quatre.'])
  // Réordonné : le chapitre reste devant la phrase qu'il annonçait.
  const o = c.remplacerTexteADire(s, ['Trois.', 'Un.', 'Deux.', 'Quatre.'])
  assert.ok(o.includes('sur deux lignes -->\nTrois.'))
  assert.deepEqual(c.lignesDuScript(o), ['Trois.', 'Un.', 'Deux.', 'Quatre.'])
  // Fins de ligne Windows conservées, lignes vides et marques Markdown écartées.
  const w = c.remplacerTexteADire('## Texte à dire\r\nA.\r\n\r\n## Visuels\r\nx', ['A.', '', '## B.'])
  assert.equal(w, '## Texte à dire\r\nA.\r\nB.\r\n\r\n## Visuels\r\nx')
  // Sans section : elle est créée sous le titre, le reste ne bouge pas.
  assert.equal(c.remplacerTexteADire('# T\nnotes', ['A.']), '# T\n\n## Texte à dire\nA.\n\nnotes')
})

test('ecrireTexteADire : écrit le script et refuse si le fichier a changé entre-temps', async () => {
  const slug = await c.creerProjet({ titre: 'Texte prompteur', script: '# T\n\n## Texte à dire\nUn.\nDeux.\n\n## Légende\nx\n' })
  const r = await c.ecrireTexteADire(slug, ['Un.', 'Deux bis.'], ['Un.', 'Deux.'])
  assert.deepEqual(r.lignes, ['Un.', 'Deux bis.'])
  assert.match((await c.lireProjet(slug)).script, /## Légende\nx\n$/)
  await assert.rejects(c.ecrireTexteADire(slug, ['Autre.'], ['Un.', 'Deux.']), { status: 409 })
  await assert.rejects(c.ecrireTexteADire(slug, 'pas une liste'), { status: 400 })
})
