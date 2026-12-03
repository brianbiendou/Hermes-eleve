// Un petit montage au format du kit de montage (contenu/styles/moi/kit-montage/) pour tester « Voir le rush » :
// composition HyperFrames de 4 s (2 scènes, sous-titres, caméra, effets du kit), coupes du rush, voix recoupée,
// sons.json et mixer.py, transcription de v1, vidéos et sons fabriqués par ffmpeg (quelques dixièmes de seconde).
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, utimesSync } from 'node:fs'
import path from 'node:path'

export const MOTS_RUSH = [
  ['Bonjour', 0.1, 0.5], ['Camille', 0.55, 0.95], ['Claude', 1.0, 1.4], ['Code', 1.45, 1.85], ['est', 2.0, 2.2],
  ['gratuit', 2.3, 2.8], ['lien', 2.9, 3.2], ['en', 3.25, 3.4], ['bio.', 3.45, 3.9],
]

export const COMPOSITION_RUSH = `<!doctype html>
<html lang="fr"><head><meta charset="UTF-8" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>#papier { background: #fff; }</style></head>
<body>
<div id="root" data-composition-id="essai" data-start="0" data-width="216" data-height="384" data-duration="4.000" data-fps="30">
 <div id="stage">
  <div id="papier"></div>
  <div id="cam"><div id="whip"><div id="punch">
<section id="s1" class="clip scene" data-start="0.000" data-duration="2.000" data-track-index="3" data-piste="motion" data-id="scene-1" data-label="Intro choc">
  <div class="hrow"><span id="hw0" class="hw">BONJOUR</span></div>
  <div id="gh" class="rond"><img src="assets/logos/github.svg"></div>
  <div id="carte1" class="card" data-label="Carte du dépôt"><b>freellmapi</b><span>48k étoiles</span><i></i><i></i><i></i><i></i><i></i></div>
</section>
<section id="s2" class="clip scene" data-start="2.000" data-duration="2.000" data-track-index="3">
  <div id="grat" class="gratuit">GRATUIT</div>
  <div class="url"><span id="urlt"></span></div>
</section>
  </div></div></div>
  <div id="formew"><video id="cam1" class="clip" src="assets/forme-v1.webm" muted playsinline data-start="0" data-duration="4.000" data-track-index="10" data-piste="video" data-id="camera" data-label="Caméra (forme détourée)"></video></div>
  <div id="caps"><div id="cap0" class="clip cap" data-start="0.100" data-duration="0.900" data-track-index="20"><div class="pill"><span id="w0_0" class="g">BONJOUR</span> <span id="w0_1" class="g">CAMILLE</span></div></div><div id="cap1" class="clip cap" data-start="1.000" data-duration="1.000" data-track-index="20"><div class="pill"><span id="w1_0" class="k">CLAUDE</span> <span id="w1_1" class="k">CODE</span></div></div><div id="cap2" class="clip cap" data-start="2.000" data-duration="2.000" data-track-index="20"><div class="pill"><span id="w2_0" class="g">GRATUIT</span></div></div></div>
  <div id="flash"></div>
 </div>
</div>
<script>
(function () {
  gsap.defaults({ lazy: false });
  const tl = gsap.timeline({ paused: true });
  const taper = (id, texte, t, d) => { const o = {n: 0}; const el = document.getElementById(id);
    tl.fromTo(o, {n: 0}, {n: texte.length, duration: d, ease: "none", onUpdate: () => { el.textContent = texte.slice(0, Math.round(o.n)); }}, t); };
  tl.fromTo("#hw0",{opacity:0,scale:2.4,y:-30},{opacity:1,scale:1,y:0,duration:0.2,ease:"back.out(2.2)"},0.100);
  tl.fromTo("#gh",{opacity:0,scale:0.3,rotation:-40},{opacity:1,scale:1,rotation:-6,duration:0.3,ease:"back.out(2.4)"},0.950);
  tl.fromTo("#carte1",{opacity:0,y:120},{opacity:1,y:0,duration:0.3},1.450);
  tl.fromTo("#grat",{opacity:0,scale:2.6,rotation:-14},{opacity:1,scale:1,rotation:-4,duration:0.24,ease:"back.out(2)"},2.300);
  taper("urlt","monsite.fr/ressources",2.900,0.6);
  tl.fromTo("#punch",{scale:1.075},{scale:1,duration:0.32,ease:"power3.out",immediateRender:false},2.300);
  tl.to("#whip",{x:-170,filter:"blur(14px)",duration:0.12,ease:"power2.in"},1.880);
  tl.fromTo("#whip",{x:190,filter:"blur(14px)"},{x:0,filter:"blur(0px)",duration:0.2,ease:"power3.out",immediateRender:false},2.000);
  tl.fromTo("#flash",{opacity:0.55},{opacity:0,duration:0.14,ease:"power1.out",immediateRender:false},2.000);
  tl.set("#w0_0",{color:"#FDFBF9"},0.100);tl.set("#w0_0",{color:"#8A8A8A"},0.549);
  window.__timelines["essai"] = tl;
})();
</script>
</body></html>
`

function ffmpeg(...args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-y', '-v', 'error', ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg : ${r.stderr}`)
}

const json = (f, v) => {
  mkdirSync(path.dirname(f), { recursive: true })
  writeFileSync(f, JSON.stringify(v, null, 1))
}

// Écrit le projet <slug> dans <contenu>/projets et la banque de sons du style dans <contenu>/styles/moi.
export function ecrireMontageRush(contenu, slug = 'test-rush') {
  const projet = path.join(contenu, 'projets', slug)
  const atelier = path.join(projet, 'montage', 'v1')
  const hf = path.join(atelier, 'hyperframes')
  const sons = path.join(contenu, 'styles', 'moi', 'assets', 'sons')
  for (const d of [path.join(projet, 'versions'), path.join(hf, 'assets', 'logos'), path.join(projet, 'montage', 'rendus'),
    path.join(sons, 'musiques'), path.join(sons, 'bruitages'), path.join(projet, 'publication')]) mkdirSync(d, { recursive: true })
  json(path.join(projet, 'projet.json'), { titre: 'Essai du rush', pole: 'moi', type: 'reseaux', format: 'vertical', statut: 'revue', creeLe: '2026-11-07' })
  writeFileSync(path.join(hf, 'index.html'), COMPOSITION_RUSH)
  writeFileSync(path.join(hf, 'assets', 'logos', 'github.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  writeFileSync(path.join(hf, 'assets', 'forme-v1.webm'), 'forme')
  writeFileSync(path.join(projet, 'montage', 'source.mp4'), 'rush')
  writeFileSync(path.join(projet, 'publication', 'plan.json'), JSON.stringify({ entrees: [] }))
  // Deux morceaux du rush gardés, parole x1,07 : 2 x 2,14 s / 1,07 = 4 s.
  json(path.join(atelier, 'coupes-v1.json'), { source: 'timeline du rush (source.mp4)', vitesse: 1.07, segments: [[0.5, 2.64], [3.0, 5.14]], duree: 4.0 })
  json(path.join(atelier, 'sons.json'), {
    duree: 4.0, fin_voix: 3.9, bruitages: [[0.0, 'whoosh.wav'], [2.3, 'pop.wav']],
    etiquettes: [{ id: 'bruit-intro', label: "Whoosh de l'intro" }],
  })
  writeFileSync(path.join(atelier, 'mixer.py'), '# kit : voix-v1.wav + musique-fond.wav + sons.json\n')
  json(path.join(projet, 'versions', 'v1.mots.json'), MOTS_RUSH.map(([mot, debut, fin]) => ({ mot, debut, fin })))
  writeFileSync(path.join(projet, 'versions', 'v1.txt'), MOTS_RUSH.map((m) => m[0]).join(' ') + '\n')
  // La voix : une syllabe par mot (sinus 220 Hz), du silence entre les mots.
  const voix = MOTS_RUSH.map(([, d, f]) => `between(t,${d},${f})`).join('+')
  ffmpeg('-f', 'lavfi', '-i', `aevalsrc='0.3*sin(2*PI*220*t)*(${voix})':s=48000:d=4`, '-c:a', 'pcm_s16le', path.join(atelier, 'voix-v1.wav'))
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3', '-af', 'volume=0.2', path.join(sons, 'musiques', 'musique-fond.wav'))
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=0.4', path.join(sons, 'bruitages', 'whoosh.wav'))
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=0.2', path.join(sons, 'bruitages', 'pop.wav'))
  // v1 livrée (mire + voix), et le rendu image d'origine (sans son), plus récent que la composition.
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=216x384:rate=30:duration=4', '-i', path.join(atelier, 'voix-v1.wav'),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(projet, 'versions', 'v1.mp4'))
  const image = path.join(projet, 'montage', 'rendus', 'v1-image.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=216x384:rate=30:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', image)
  const passe = new Date(Date.now() - 3600e3)
  utimesSync(path.join(hf, 'index.html'), passe, passe)
  return projet
}
