// Archiveur : une vidéo publiée est supprimée du PC (dossiers de travail compris), le reste ne bouge pas.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const HEURE = 3_600_000
const ecrire = (f, contenu) => {
  mkdirSync(path.dirname(f), { recursive: true })
  writeFileSync(f, contenu)
}

test('un projet publié supprime ses vidéos et ses dossiers de travail, un projet en attente ou en erreur ne bouge pas', async () => {
  const donnees = preparerDonnees()
  const contenu = process.env.HERMES_CONTENU
  const archives = mkdtempSync(path.join(os.tmpdir(), 'hermes-archives-'))
  const captures = mkdtempSync(path.join(os.tmpdir(), 'hermes-captures-'))
  const projet = (slug, statut = 'publication') => {
    const d = path.join(contenu, 'projets', slug)
    ecrire(path.join(d, 'projet.json'), JSON.stringify({ titre: slug, pole: 'moi', statut }))
    ecrire(path.join(d, 'script.md'), '# script')
    ecrire(path.join(d, 'versions', 'v1.mp4'), 'video')
    ecrire(path.join(d, 'versions', 'v1.mots.json'), '[]')
    ecrire(path.join(d, 'rushes', 'prise.webm'), 'rush')
    ecrire(path.join(d, 'montage', 'cadre.png'), 'png')
    ecrire(path.join(d, 'publication', 'video.mp4'), 'pub')
    ecrire(path.join(d, 'publication', 'couverture.jpg'), 'jpg')
    ecrire(path.join(d, 'publication', 'plan.json'), '{}')
    return d
  }
  const pub = (id, slug, quand, statuts) => ecrire(path.join(donnees, 'publications', `${id}.json`), JSON.stringify({
    id, titre: id, projet: slug, quand: new Date(quand).toISOString(), cibles: statuts.map((statut, i) => ({ compte: `moi:r${i}`, statut })),
  }))
  const sorti = projet('sorti')
  pub('p1', 'sorti', Date.now() - 3 * HEURE, ['publie', 'programme'])
  // Une ancienne copie rangée sur D avant la consigne part aussi.
  ecrire(path.join(archives, 'projets', 'sorti', 'versions', 'v0.mp4'), 'ancienne')
  const futur = projet('futur')
  pub('p2', 'futur', Date.now() + 3 * HEURE, ['programme'])
  const rate = projet('rate')
  pub('p3', 'rate', Date.now() - 3 * HEURE, ['publie', 'erreur'])
  const tout = projet('juste-sorti')
  pub('p4', 'juste-sorti', Date.now() - 10 * 60_000, ['publie'])
  // Une vieille capture d'écran de test part, une récente reste.
  ecrire(path.join(captures, '01-vieux', 'a.png'), 'png')
  utimesSync(path.join(captures, '01-vieux', 'a.png'), new Date('2026-01-01'), new Date('2026-01-01'))
  ecrire(path.join(captures, '02-recent', 'b.png'), 'png')

  const env = { ...process.env, HERMES_DONNEES: donnees, HERMES_CONTENU: contenu, HERMES_ARCHIVES: archives, HERMES_CAPTURES: captures }
  const sortie = execFileSync(process.execPath, ['outils/moteurs/archiver.mjs'], { env, encoding: 'utf8' })
  assert.match(sortie, /sorti : 6 fichiers/)

  for (const rel of ['versions', 'rushes', 'montage', 'publication/video.mp4']) {
    assert.ok(!existsSync(path.join(sorti, rel)), `${rel} est supprimé`)
  }
  assert.ok(!existsSync(path.join(archives, 'projets', 'sorti')), 'l’ancienne copie sur D est supprimée')
  for (const rel of ['projet.json', 'script.md', 'publication/couverture.jpg', 'publication/plan.json']) {
    assert.ok(existsSync(path.join(sorti, rel)), `${rel} reste sur C`)
  }
  const bilan = JSON.parse(readFileSync(path.join(sorti, 'archive.json'), 'utf8'))
  assert.equal(bilan.fichiers, 6)
  assert.equal(bilan.supprime, true)
  for (const d of [futur, rate, tout]) assert.ok(existsSync(path.join(d, 'versions', 'v1.mp4')), `${path.basename(d)} ne bouge pas`)
  assert.ok(existsSync(path.join(archives, 'captures', '01-vieux', 'a.png')))
  assert.ok(existsSync(path.join(captures, '02-recent', 'b.png')))
  assert.equal(JSON.parse(readFileSync(path.join(donnees, 'automatisations', 'jobs', 'archiveur.json'), 'utf8')).sante, 'ok')

  // Le Studio ne liste plus de vidéo pour un projet supprimé.
  process.env.HERMES_ARCHIVES = archives
  process.env.HERMES_ATELIERS_VIDEO = '[]'
  const { listerVideos } = await import(`../../server/videos.mjs?a=${Date.now()}`)
  assert.equal((await listerVideos()).videos.find((x) => x.projet === 'sorti'), undefined)

  // Un deuxième passage ne trouve plus rien à ranger pour ce projet.
  assert.doesNotMatch(execFileSync(process.execPath, ['outils/moteurs/archiver.mjs'], { env, encoding: 'utf8' }), /sorti :/)
})
