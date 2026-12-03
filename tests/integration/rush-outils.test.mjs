// « Voir le rush », côté outils de montage (outils/montage/CONTRAT-RUSH.md) : timeline.py lit un vrai montage au format
// du kit de montage, rerendre.py le refait sans IA (aperçu, puis deux rendus finals cumulés). Un faux HyperFrames
// (tests/ephemeres/faux-hyperframes.mjs) remplace le rendu de la composition ; ffmpeg, lui, tourne pour de vrai sur
// des vidéos de 4 s en 216x384 (quelques secondes en tout). Pas de Whisper, pas de verrou de rendu_seul.py.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { ecrireMontageRush } from '../ephemeres/montage-kit.mjs'

const RACINE = path.resolve(import.meta.dirname, '..', '..')
const dossier = mkdtempSync(path.join(os.tmpdir(), 'hermes-rush-'))
const contenu = path.join(dossier, 'contenu')
const livraison = path.join(dossier, 'livraison')
const journalHF = path.join(dossier, 'hyperframes.jsonl')
const projet = ecrireMontageRush(contenu, 'test-rush')
mkdirSync(path.join(contenu, 'projets', 'sans-montage', 'versions'), { recursive: true })
writeFileSync(path.join(contenu, 'projets', 'sans-montage', 'projet.json'), '{}')
const ENV = {
  ...process.env, HERMES_CONTENU: contenu, HERMES_LIVRAISON: livraison, RENDU_SEUL_ACTIF: '1', HERMES_WHISPER: '0',
  HERMES_HYPERFRAMES: JSON.stringify([process.execPath, path.join(RACINE, 'tests', 'ephemeres', 'faux-hyperframes.mjs')]),
  FAUX_HF_JOURNAL: journalHF, PYTHONIOENCODING: 'utf-8',
}
const outil = (nom, ...args) => spawnSync('python', ['-X', 'utf8', path.join(RACINE, 'outils', 'montage', nom), ...args], { env: ENV, encoding: 'utf8', cwd: RACINE })
const lire = (...p) => JSON.parse(readFileSync(path.join(projet, ...p), 'utf8'))
const empreinte = (f) => createHash('sha1').update(readFileSync(f)).digest('hex')
const duree = (f) => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout)
const dernierJSON = (sortie) => JSON.parse(sortie.trim().split(/\r?\n/).at(-1))
const retraits = (v) => writeFileSync(path.join(projet, 'montage', 'retraits.json'), JSON.stringify(v))
const tout = (tl) => Object.values(tl.pistes).flat()
const COMPO = path.join(projet, 'montage', 'v1', 'hyperframes', 'index.html')
const compoAvant = empreinte(COMPO)

test('timeline.py : les pistes du montage, avec les attributs data-* en priorité, des noms en français et des actions', () => {
  const r = outil('timeline.py', 'test-rush')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /timeline\.json écrit/)
  const tl = lire('montage', 'timeline.json')
  assert.deepEqual([tl.version, tl.slug, tl.video, tl.duree, tl.fps, tl.son], [1, 'test-rush', 'versions/v1.mp4', 4, 30, 'stems'])
  assert.deepEqual(Object.keys(tl.pistes), ['video', 'motion', 'texte', 'bruits', 'musique'])
  assert.deepEqual(tl.avertissements, [])
  const par = Object.fromEntries(tout(tl).map((e) => [e.id, e]))
  // Vidéo : les deux morceaux du rush gardés (x1,07), et la caméra, jamais retirable.
  assert.deepEqual([par['rush-500'].debut, par['rush-500'].fin, par['rush-500'].source], [0, 2, { fichier: 'montage/source.mp4', debut: 0.5, fin: 2.64 }])
  assert.equal(par['rush-500'].label, '« Bonjour Camille Claude Code »')
  assert.deepEqual([par.camera.retirable, par.camera.genre], [false, 'camera'])
  assert.match(par.camera.raison, /caméra/)
  // data-id et data-label priment ; sinon un nom deviné.
  assert.deepEqual([par['scene-1'].label, par['scene-1'].genre], ['Intro choc', 'scene'])
  assert.match(par.s2.label, /^Scène 2 : « est gratuit/)
  assert.equal(par.carte1.label, 'Carte du dépôt')
  assert.deepEqual([par.gh.label, par.gh.parent], ['Logo GitHub', 'scene-1'])
  assert.deepEqual([par.grat.label, tl.pistes.texte.includes(par.grat)], ['« GRATUIT »', true])
  assert.equal(par.urlt.label, 'Texte tapé « monsite.fr/ressources »')
  assert.deepEqual([par.cap1.label, par.cap1.genre], ['Sous-titre « CLAUDE CODE »', 'sous-titre'])
  // Les effets du kit, regroupés : un punch-in, une transition fouettée (whip + flash).
  assert.deepEqual([par['effet-punch-2300'].label, par['effet-transition-1880'].label], ['Punch-in', 'Transition fouettée'])
  // Le son du kit : bruitages de sons.json (étiquette donnée ou devinée) et musique de fond, retirables.
  assert.deepEqual(tl.pistes.bruits.map((e) => [e.id, e.label, e.retirable]), [['bruit-intro', "Whoosh de l'intro", true], ['bruit-1-pop', 'Bruitage pop', true]])
  assert.deepEqual(tl.pistes.musique.map((e) => [e.id, e.retirable]), [['musique', true]])
  // Les actions marquantes, calées sur les mots dits.
  assert.ok(tl.actions.some((a) => a.element === 'grat' && a.texte === 'Fait claquer « GRATUIT » pile sur « gratuit »' && a.t === 2.3))
  assert.ok(tl.actions.some((a) => a.element === 'gh' && /^Fait tourbillonner le logo GitHub/.test(a.texte)))
  assert.deepEqual(tl.actions.map((a) => a.t), [...tl.actions.map((a) => a.t)].sort((a, b) => a - b))
  assert.deepEqual(tl.mots.slice(0, 2), [{ i: 0, mot: 'Bonjour', debut: 0.1, fin: 0.5 }, { i: 1, mot: 'Camille', debut: 0.55, fin: 0.95 }])
  assert.doesNotMatch(JSON.stringify(tl), /[—–]/)
  for (const e of tout(tl)) assert.ok(e.retirable || e.raison, `${e.id} sans raison`)
  // Rien n'a changé : pas réécrit, sauf avec --forcer.
  assert.match(outil('timeline.py', 'test-rush').stdout, /déjà à jour/)
  assert.match(outil('timeline.py', 'test-rush', '--forcer').stdout, /timeline\.json écrit/)
})

test('timeline.py : code 2 et un message quand le montage manque ou que le projet est inconnu', () => {
  const sans = outil('timeline.py', 'sans-montage')
  assert.equal(sans.status, 2)
  assert.match(sans.stderr, /montage\//)
  assert.equal(outil('timeline.py', 'inconnu').status, 2)
  assert.equal(outil('timeline.py', '..').status, 2)
})

test('rerendre.py apercu : masque, retire un effet, un bruitage et un mot, sans toucher aux originaux', () => {
  retraits({ elements: ['grat', 'effet-punch-2300', 'bruit-1-pop'], mots: [2], majLe: null })
  const r = outil('rerendre.py', 'test-rush', '--qualite', 'apercu')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  const res = dernierJSON(r.stdout)
  assert.deepEqual([res.ok, res.slug, res.qualite, res.apercu, res.coupes, res.masques, res.bruits], [true, 'test-rush', 'apercu', 'projets/test-rush/montage/rendus/apercu.mp4', 1, 2, 1])
  const apercu = path.join(projet, 'montage', 'rendus', 'apercu.mp4')
  // « Claude » (1,0 à 1,4 s) coupé, tout ce qui suit avance : environ 3,55 s.
  assert.ok(Math.abs(duree(apercu) - 3.55) < 0.06, `durée ${duree(apercu)}`)
  // La copie de travail porte le masque et n'a plus le punch-in ; le rendu est un brouillon.
  const appel = JSON.parse(readFileSync(journalHF, 'utf8').trim().split('\n').at(-1))
  assert.match(appel.retraits, /#grat\{opacity:0!important/)
  assert.doesNotMatch(appel.html, /tl\.fromTo\("#punch"/)
  assert.equal(appel.args[appel.args.indexOf('--quality') + 1], 'draft')
  // Les originaux sont intacts.
  assert.equal(empreinte(COMPO), compoAvant)
  assert.match(readFileSync(COMPO, 'utf8'), /tl\.fromTo\("#punch"/)
  assert.ok(existsSync(path.join(projet, 'versions', 'v1.mp4')))
  assert.ok(!existsSync(path.join(projet, 'versions', 'v2.mp4')))
  assert.ok(!existsSync(path.join(projet, 'montage', 'retouches.json')))
})

test('rerendre.py : refuse un élément inconnu, un élément non retirable et un rendu final sans retrait', () => {
  for (const [corps, motif] of [[{ elements: ['inconnu'] }, /inconnu/], [{ elements: ['camera'] }, /ne se retire pas/], [{ mots: [99] }, /Mot inconnu/]]) {
    retraits(corps)
    const r = outil('rerendre.py', 'test-rush', '--qualite', 'apercu')
    assert.equal(r.status, 2)
    assert.match(dernierJSON(r.stdout).erreur, motif)
  }
  retraits({ elements: [], mots: [] })
  assert.equal(outil('rerendre.py', 'test-rush', '--qualite', 'final').status, 2)
})

test('rerendre.py final : nouvelle version contrôlée, livrée, mots recalés, retouches cumulées, ancienne supprimée', () => {
  retraits({ elements: ['grat', 'effet-punch-2300', 'bruit-1-pop'], mots: [2] })
  const r = outil('rerendre.py', 'test-rush', '--qualite', 'final')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.deepEqual(dernierJSON(r.stdout).version, 'v2')
  const v2 = path.join(projet, 'versions', 'v2.mp4')
  assert.ok(Math.abs(duree(v2) - 3.55) < 0.06)
  assert.ok(!existsSync(path.join(projet, 'versions', 'v1.mp4')))
  assert.ok(!existsSync(path.join(projet, 'versions', 'v1.mots.json')))
  // Le lien de livraison pointe sur le même fichier (lien physique, aucune copie).
  assert.equal(statSync(path.join(livraison, 'test-rush-v2.mp4')).size, statSync(v2).size)
  assert.ok(existsSync(path.join(projet, 'montage', 'rendus', 'v2-sans-musique.mp4')))
  assert.deepEqual(lire('versions', 'v2.mots.json').map((w) => w.mot), ['Bonjour', 'Camille', 'Code', 'est', 'gratuit', 'lien', 'en', 'bio.'])
  const ret = lire('montage', 'retouches.json')
  assert.deepEqual([ret.video, ret.elements, ret.bruits, ret.base.video, ret.coupes.length], ['versions/v2.mp4', ['grat', 'effet-punch-2300'], ['bruit-1-pop'], 'versions/v1.mp4', 1])
  assert.deepEqual([lire('montage', 'retraits.json').elements, lire('montage', 'retraits.json').appliqueDans], [[], 'v2'])
  // La timeline suit v2 : les éléments retirés n'y sont plus, les temps ont avancé.
  const tl = lire('montage', 'timeline.json')
  const ids = tout(tl).map((e) => e.id)
  assert.equal(tl.video, 'versions/v2.mp4')
  assert.ok(!ids.includes('grat') && !ids.includes('effet-punch-2300') && !ids.includes('bruit-1-pop'))
  assert.ok(tout(tl).find((e) => e.id === 's2').debut < 2)
  assert.equal(tl.mots.length, 8)
  assert.equal(empreinte(COMPO), compoAvant)
  assert.equal(readFileSync(path.join(projet, 'publication', 'plan.json'), 'utf8'), JSON.stringify({ entrees: [] }))
})

test('rerendre.py final cumulé : un bruitage et le premier mot de plus, la composition retouchée deux fois', () => {
  retraits({ elements: ['bruit-intro', 'gh'], mots: [0] })
  const r = outil('rerendre.py', 'test-rush', '--qualite', 'final')
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.equal(dernierJSON(r.stdout).version, 'v3')
  const ret = lire('montage', 'retouches.json')
  assert.deepEqual([ret.elements, ret.bruits.sort(), ret.coupes.length, ret.historique.length], [['grat', 'effet-punch-2300', 'gh'], ['bruit-1-pop', 'bruit-intro'], 2, 2])
  // Le dernier rendu de la composition porte les deux masques.
  const appel = JSON.parse(readFileSync(journalHF, 'utf8').trim().split('\n').at(-1))
  assert.match(appel.retraits, /#gh,#grat\{/)
  assert.deepEqual(lire('versions', 'v3.mots.json').map((w) => w.mot)[0], 'Camille')
  assert.ok(!existsSync(path.join(projet, 'versions', 'v2.mp4')))
  assert.ok(!existsSync(path.join(livraison, 'test-rush-v2.mp4')))
  assert.ok(existsSync(path.join(livraison, 'test-rush-v3.mp4')))
  assert.equal(lire('montage', 'timeline.json').video, 'versions/v3.mp4')
})
