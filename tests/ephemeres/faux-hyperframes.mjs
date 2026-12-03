// Faux HyperFrames pour les tests de « Voir le rush » (HERMES_HYPERFRAMES) : `render <dossier> -o <sortie> …` lit la
// durée et la taille de <dossier>/index.html et écrit une mire ffmpeg de cette durée (sans son), en quelques dixièmes
// de seconde. FAUX_HF_JOURNAL=<fichier> : chaque appel y est noté (arguments, et si la copie porte les retraits).
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const [commande, dossier] = args
const option = (nom) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : null)
if (commande !== 'render' || !dossier) {
  process.stderr.write('faux-hyperframes : seulement « render <dossier> -o <sortie> »\n')
  process.exit(1)
}
const html = readFileSync(path.join(dossier, 'index.html'), 'utf8')
const attribut = (nom) => Number((html.match(new RegExp(`data-composition-id="[^"]*"[^>]*\\b${nom}="([\\d.]+)"`)) ?? html.match(new RegExp(`\\b${nom}="([\\d.]+)"`)))[1])
const duree = attribut('data-duration')
const largeur = attribut('data-width')
const hauteur = attribut('data-height')
const sortie = option('-o')
const fps = option('--fps') ?? '30'
if (process.env.FAUX_HF_JOURNAL) {
  appendFileSync(process.env.FAUX_HF_JOURNAL, JSON.stringify({ args, retraits: (html.match(/<style id="hermes-retraits">([^<]*)<\/style>/) ?? [])[1] ?? null, html }) + '\n')
}
console.log('@hf-progress {"code":"capture","pct":50}')
const r = spawnSync('ffmpeg', ['-hide_banner', '-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${largeur}x${hauteur}:rate=${fps}:duration=${duree}`,
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', sortie], { encoding: 'utf8' })
if (r.status !== 0) {
  process.stderr.write(r.stderr)
  process.exit(1)
}
console.log('@hf-progress {"code":"assemble","pct":100}')
