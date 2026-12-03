// Faux `python -X utf8 outils/rendu_seul.py -- python -X utf8 outils/montage/rerendre.py <slug> --qualite q --suivi <état>`
// pour les tests du rush (HERMES_RERENDRE_CMD). Annonce chaque étape par outils/suivi.mjs, attend FAUX_RENDU_PORTE
// (un fichier) si donnée, puis écrit montage/rendus/apercu.mp4 (apercu) ou versions/v(N+1).mp4 (final) et conclut par fini.
// FAUX_RENDU=erreur : écrit une ligne d'erreur et sort en code 1 sans conclure.
// FAUX_RENDU=muet : livre sans rien annoncer ni conclure (le serveur conclut d'après le code de sortie).
// Note ses arguments dans montage/.appels-rendu (une ligne JSON par appel).
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as attendre } from 'node:timers/promises'

const args = process.argv.slice(2)
const [slug] = args
const option = (nom) => args[args.indexOf(nom) + 1]
const qualite = option('--qualite')
const etat = option('--suivi')
const dossier = path.join(process.env.HERMES_CONTENU ?? '', 'projets', slug ?? '')
const montage = path.join(dossier, 'montage')
appendFileSync(path.join(montage, '.appels-rendu'), `${JSON.stringify(args)}\n`)
const outil = path.resolve(import.meta.dirname, '..', '..', 'outils', 'suivi.mjs')
const muet = process.env.FAUX_RENDU === 'muet'
const suivi = (...a) => muet || execFileSync(process.execPath, [outil, etat, ...a])

console.log('rendu_seul : je prends mon tour')
if (process.env.FAUX_RENDU === 'erreur') {
  console.log('HyperFrames : chargement de la composition')
  console.error('Le rendu a échoué : index.html introuvable')
  process.exit(1)
}
let retraits = {}
try {
  retraits = JSON.parse(readFileSync(path.join(montage, 'retraits.json'), 'utf8'))
} catch { /* aucun retrait : le rendu refait le montage tel quel */ }
// Les étapes de CONTRAT-RUSH.md (section 4) ; controle et livraison seulement en final.
suivi('etape', 'preparer', `${retraits.elements?.length ?? 0} éléments retirés`)
suivi('etape', 'rendu')
const porte = process.env.FAUX_RENDU_PORTE
if (porte) while (!existsSync(porte)) await attendre(50)
suivi('etape', 'son')
suivi('etape', 'assemblage')
let resultat
if (qualite === 'final') {
  suivi('etape', 'controle')
  suivi('etape', 'livraison')
  const versions = path.join(dossier, 'versions')
  mkdirSync(versions, { recursive: true })
  const n = Math.max(0, ...readdirSync(versions).map((f) => Number(f.match(/^v(\d+)\.mp4$/)?.[1] ?? 0))) + 1
  writeFileSync(path.join(versions, `v${n}.mp4`), Buffer.alloc(4096, n))
  // Les retraits appliqués : vidés, leurs indices de mots ne valent plus pour la nouvelle version.
  writeFileSync(path.join(montage, 'retraits.json'), JSON.stringify({ elements: [], mots: [], majLe: new Date().toISOString(), appliqueDans: `v${n}` }))
  resultat = { ok: true, slug, qualite, version: `v${n}`, fichier: `versions/v${n}.mp4` }
} else {
  mkdirSync(path.join(montage, 'rendus'), { recursive: true })
  writeFileSync(path.join(montage, 'rendus', 'apercu.mp4'), Buffer.alloc(3000, 7))
  resultat = { slug, qualite, apercu: `projets/${slug}/montage/rendus/apercu.mp4` }
}
suivi('fini', JSON.stringify(resultat))
console.log('Rendu terminé')
