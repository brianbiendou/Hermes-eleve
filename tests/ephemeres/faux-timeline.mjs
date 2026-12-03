// Faux `python -X utf8 outils/montage/timeline.py <slug> [--forcer]` pour les tests du rush (HERMES_TIMELINE_CMD).
// Écrit contenu/projets/<slug>/montage/timeline.json au format du contrat (pistes video, motion, texte, bruits, musique ;
// actions ; mots) et note chaque passage dans montage/.appels-timeline.
// Code 2 (et un message) si montage/ manque ou contient un fichier ILLISIBLE, comme le vrai outil.
// FAUX_TIMELINE=erreur : échoue en code 1 sans rien écrire. FAUX_TIMELINE_PAUSE=<ms> : attend avant d'écrire.
import { appendFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as attendre } from 'node:timers/promises'

const [slug, ...drapeaux] = process.argv.slice(2)
const dossier = path.join(process.env.HERMES_CONTENU ?? '', 'projets', slug ?? '')
const montage = path.join(dossier, 'montage')
if (!/^[a-z0-9-]+$/.test(slug ?? '') || !existsSync(montage)) {
  console.error('Pas de montage pour ce projet.')
  process.exit(2)
}
if (existsSync(path.join(montage, 'ILLISIBLE'))) {
  console.error('La composition de ce montage est illisible.')
  process.exit(2)
}
appendFileSync(path.join(montage, '.appels-timeline'), `${JSON.stringify(drapeaux)}\n`)
if (process.env.FAUX_TIMELINE === 'erreur') {
  console.error('Traceback (most recent call last):')
  console.error('ValueError: composition inattendue')
  process.exit(1)
}
const pause = Number(process.env.FAUX_TIMELINE_PAUSE) || 0
if (pause) await attendre(pause)

const versions = existsSync(path.join(dossier, 'versions')) ? readdirSync(path.join(dossier, 'versions')) : []
const n = Math.max(0, ...versions.map((f) => Number(f.match(/^v(\d+)\.mp4$/)?.[1] ?? 0)))
writeFileSync(path.join(montage, 'timeline.json'), JSON.stringify({
  version: 1,
  slug,
  video: n ? `versions/v${n}.mp4` : null,
  duree: 12,
  fps: 30,
  pistes: {
    video: [
      { id: 'video-1', debut: 0, fin: 6, label: 'Caméra, plan 1', genre: 'camera', source: { fichier: 'montage/source.mp4', debut: 2.1, fin: 8.1 }, retirable: false, raison: 'La caméra porte la voix' },
      { id: 'video-2', debut: 6, fin: 12, label: 'Morceau du rush 2', genre: 'rush', source: { fichier: 'montage/source.mp4', debut: 9, fin: 15 }, retirable: true },
    ],
    motion: [{ id: 'motion-1', debut: 1.5, fin: 3.25, label: 'Titre 3D chromé', genre: 'element', source: 'montage/blender/titre.mp4', retirable: true }],
    texte: [{ id: 'texte-1', debut: 0, fin: 2, label: 'Sous-titres : Claude a monté', genre: 'sous-titre', retirable: true }],
    bruits: [{ id: 'bruit-1', debut: 1.5, fin: 1.9, label: 'Whoosh', genre: 'bruitage', retirable: true }],
    musique: [{ id: 'musique-1', debut: 0, fin: 12, label: 'musique-fond.wav', genre: 'musique', retirable: true }],
  },
  actions: [
    { t: 1.5, texte: 'Le titre 3D entre en glissant', element: 'motion-1' },
    { t: 6, texte: 'Coupe vers la capture du site', element: 'video-2' },
  ],
  mots: [
    { i: 0, mot: 'Claude', debut: 0.1, fin: 0.4 },
    { i: 1, mot: 'a', debut: 0.4, fin: 0.5 },
    { i: 2, mot: 'monté', debut: 0.5, fin: 0.9 },
  ],
  genereLe: new Date().toISOString(),
}, null, 2))
console.log(`timeline.json écrite (${slug})`)
