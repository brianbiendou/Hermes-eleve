// Un projet avec son rush pour les tests du Studio (« Voir le rush ») : versions/v1.mp4 (une mire), sa transcription et
// montage/timeline.json au format de outils/montage/CONTRAT-RUSH.md, écrite après la vidéo pour que le serveur la
// trouve à jour (il ne relance timeline.py que si elle est plus vieille que la composition ou la version).
// Les mots et les temps sont ceux du vrai montage « Claude trouve le viral » (29,83 s) : 13 plans du rush, 9 animations,
// 10 textes, 5 bruitages, 1 musique non retirable, 14 actions.
// (Fichier reconstruit le 07/11/2026 : l'outil de montage l'avait écrasé par erreur ; même interface qu'avant :
// ecrireProjetRush(contenu, slug, { video, titre, montage }), videoDeTest(chemin) et ecrireApercu(dossier, video).)
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const DUREE_RUSH = 29.83

// [mot, début, fin] : transcription de versions/v1.mp4
export const MOTS_RUSH = [["Ta", 0.0, 0.32], ["prochaine", 0.32, 0.62], ["vidéo", 0.62, 1.04], ["virale,", 1.04, 1.44], ["Claude", 1.6, 1.8], ["peut", 1.8, 2.02], ["la", 2.02, 2.16], ["dénicher", 2.16, 2.52], ["dans", 2.52, 2.76], ["ta", 2.76, 2.94], ["niche,", 2.94, 3.14], ["là,", 3.14, 3.56], ["aujourd'hui.", 3.56, 3.96], ["Plus", 4.04, 4.18], ["besoin", 4.18, 4.42], ["de", 4.42, 4.58], ["passer", 4.58, 4.84], ["la", 4.84, 5.16], ["soirée", 5.16, 5.44], ["à", 5.44, 5.66], ["scroller", 5.66, 6.0], ["sur", 6.0, 6.14], ["Instagram", 6.14, 6.58], ["pour", 6.58, 6.8], ["trouver", 6.8, 7.1], ["une", 7.1, 7.32], ["idée.", 7.32, 7.48], ["Tout", 7.6, 7.72], ["ce", 7.72, 7.86], ["qu'il", 7.86, 8.02], ["lui", 8.02, 8.16], ["faut,", 8.16, 8.32], ["c'est", 8.36, 8.44], ["le", 8.44, 8.72], ["skill", 8.72, 8.94], ["et", 8.94, 9.12], ["ton", 9.12, 9.28], ["thème.", 9.28, 9.52], ["Genre", 9.68, 9.88], ["l'immobilier", 9.88, 10.54], ["ou", 10.54, 10.7], ["le", 10.7, 10.92], ["fitness.", 10.92, 11.24], ["Lui,", 11.52, 11.76], ["il", 11.92, 12.02], ["file", 12.02, 12.14], ["sur", 12.14, 12.32], ["Instagram,", 12.32, 12.74], ["il", 12.86, 12.96], ["fait", 12.96, 13.04], ["le", 13.04, 13.28], ["tour", 13.28, 13.36], ["de", 13.36, 13.54], ["tes", 13.54, 13.66], ["concurrents,", 13.66, 14.26], ["et", 14.26, 14.36], ["il", 14.36, 14.54], ["repère", 14.54, 14.82], ["les", 14.82, 15.06], ["reels", 15.06, 15.3], ["qui", 15.3, 15.42], ["ont", 15.42, 15.62], ["pris", 15.62, 15.82], ["trois", 15.82, 16.14], ["fois", 16.14, 16.34], ["leurs", 16.34, 16.52], ["vues", 16.52, 16.64], ["habituelles.", 16.64, 17.12], ["Là,", 17.2, 17.48], ["il", 17.56, 17.7], ["t'isole", 17.7, 18.04], ["le", 18.04, 18.3], ["hook", 18.3, 18.48], ["de", 18.48, 18.8], ["chacun,", 18.8, 19.02], ["il", 19.26, 19.44], ["t'écrit", 19.44, 19.7], ["son", 19.7, 19.9], ["script", 19.9, 20.12], ["à", 20.12, 20.36], ["toi,", 20.36, 20.52], ["prêt", 20.52, 20.76], ["à", 20.76, 20.96], ["être", 20.96, 21.18], ["tourné.", 21.18, 21.42], ["Si", 21.52, 21.66], ["t'as", 21.66, 21.8], ["envie", 21.8, 21.94], ["de", 21.94, 22.16], ["savoir", 22.16, 22.42], ["chaque", 22.42, 22.74], ["matin", 22.74, 23.06], ["quoi", 23.06, 23.32], ["tourner,", 23.32, 23.64], ["alors", 23.86, 24.02], ["commente", 24.009, 24.682], ["VIRAL,", 24.654, 25.047], ["je", 25.12, 25.24], ["t'envoie", 25.24, 25.64], ["directement", 25.64, 26.14], ["un", 26.14, 26.26], ["message", 26.26, 26.5], ["privé,", 26.5, 26.9], ["les", 26.9, 27.06], ["ressources,", 27.06, 27.42], ["ou", 27.42, 27.6], ["bien", 27.6, 27.78], ["tu", 27.78, 27.88], ["peux", 27.88, 28.02], ["le", 28.02, 28.22], ["retrouver", 28.22, 28.42], ["directement", 28.42, 28.94], ["dans", 28.94, 29.14], ["mon", 29.14, 29.28], ["lien", 29.28, 29.44], ["en", 29.44, 29.7], ["bio.", 29.7, 29.8]]

// Les 13 morceaux du rush gardés : [début, fin] dans la vidéo, [début, fin] dans montage/source.mp4.
const PLANS = [
  [0.0, 3.956, 0.5, 4.733], [3.956, 7.539, 5.7, 9.533], [7.539, 9.533, 10.2, 12.333], [9.533, 11.402, 13.1, 15.1],
  [11.402, 14.206, 15.8, 18.8], [14.206, 17.134, 19.267, 22.4], [17.134, 18.224, 23.0, 24.167], [18.224, 18.505, 24.2, 24.5],
  [18.505, 19.097, 24.533, 25.167], [19.097, 21.464, 25.9, 28.433], [21.464, 23.676, 69.733, 72.1], [23.676, 27.446, 72.833, 76.867],
  [27.446, 29.813, 77.067, 79.6],
]

function timeline(slug) {
  const mots = MOTS_RUSH.map(([mot, debut, fin], i) => ({ i, mot, debut, fin }))
  const dits = (a, b) => {
    const l = mots.filter((m) => m.debut >= a - 0.02 && m.debut < b - 0.02).map((m) => m.mot)
    return `« ${l.slice(0, 6).join(' ')}${l.length > 6 ? '…' : ''} »`
  }
  const el = (id, debut, fin, label, genre, extra = {}) => ({ id, debut, fin, label, retirable: true, genre, ...extra })
  return {
    version: 1, slug, video: 'versions/v1.mp4', duree: DUREE_RUSH, fps: 30,
    pistes: {
      video: PLANS.map(([d, f, sd, sf], k) => el(`video-${k + 1}`, d, f, dits(d, f), 'rush', { source: { fichier: 'montage/source.mp4', debut: sd, fin: sf } })),
      motion: [
        el('motion-1', 0, 4.04, 'Scène 1 : intro choc VIRALE', 'scene'),
        el('motion-2', 4.04, 7.6, 'Téléphone qui défile la nuit', 'element', { parent: 'motion-1' }),
        el('motion-3', 7.6, 11.52, 'Terminal Claude Code et /remake', 'element'),
        el('motion-4', 11.52, 14.26, 'Veille de 26 comptes', 'element'),
        el('motion-5', 14.26, 17.2, "Barres d'un vrai compte", 'element'),
        el('motion-6', 17.2, 19.26, 'Inspirations à refaire', 'element'),
        el('motion-7', 19.26, 21.52, 'script.md tapé', 'element'),
        el('motion-8', 21.52, 23.86, 'Chaque matin 08:00', 'element'),
        el('motion-9', 23.86, DUREE_RUSH, 'Carte de fin Commente VIRAL', 'scene'),
      ],
      texte: [
        el('texte-1', 1.01, 4.04, '« VIRALE »', 'texte'),
        el('texte-2', 3.53, 4.04, "Tampon « AUJOURD'HUI »", 'texte'),
        el('texte-3', 7.86, 11.52, 'Texte tapé « /remake »', 'texte'),
        el('texte-4', 9.88, 11.52, '« IMMOBILIER »', 'texte'),
        el('texte-5', 10.87, 11.52, '« FITNESS »', 'texte'),
        el('texte-6', 15.77, 17.2, 'Ligne x3', 'texte'),
        el('texte-7', 0, 0.62, 'Sous-titre « TA PROCHAINE »', 'sous-titre'),
        el('texte-8', 0.62, 1.6, 'Sous-titre « VIDÉO VIRALE »', 'sous-titre'),
        el('texte-9', 24.654, DUREE_RUSH, 'Texte tapé « VIRAL »', 'texte'),
        el('texte-10', 28.22, DUREE_RUSH, 'Texte tapé « VIRAL » sur la page', 'texte'),
      ],
      bruits: [
        el('bruit-1', 0, 0.44, 'Whoosh doux', 'bruitage'),
        el('bruit-2', 1.04, 1.17, 'Pop grave', 'bruitage'),
        el('bruit-3', 15.82, 16.74, 'Ding doux', 'bruitage'),
        el('bruit-4', 24.654, 25.274, 'Frappe rafale', 'bruitage'),
        el('bruit-5', 25.24, 25.86, 'Notif', 'bruitage'),
      ],
      musique: [{ id: 'musique-1', debut: 0, fin: DUREE_RUSH, label: 'Musique de fond (musique-fond)', retirable: false, raison: 'Ta musique de fond est déjà mélangée à la voix dans cette version', genre: 'musique' }],
    },
    actions: [
      { t: 0, texte: 'Éclats de verre pile sur « Ta »', element: 'motion-1' },
      { t: 1.04, texte: 'Pop grave pile sur « virale »', element: 'bruit-2' },
      { t: 3.53, texte: "Fait claquer le tampon « AUJOURD'HUI » pile sur « aujourd'hui »", element: 'texte-2' },
      { t: 4.04, texte: 'Fait monter le téléphone qui défile pile sur « Plus »', element: 'motion-2' },
      { t: 7.6, texte: 'Ouvre Claude Code et tape /remake pile sur « Tout »', element: 'motion-3' },
      { t: 11.52, texte: 'Fait apparaître la veille de 26 comptes pile sur « Lui »', element: 'motion-4' },
      { t: 14.49, texte: "Trace les barres d'un vrai compte pendant « il »", element: 'motion-5' },
      { t: 15.82, texte: 'Ding doux pile sur « trois »', element: 'bruit-3' },
      { t: 17.2, texte: 'Aligne les inspirations à refaire pile sur « Là »', element: 'motion-6' },
      { t: 19.75, texte: 'Tape le script dans script.md pendant « t’écrit »', element: 'motion-7' },
      { t: 21.52, texte: 'Fait apparaître « Chaque matin 08:00 » pile sur « Si »', element: 'motion-8' },
      { t: 24.654, texte: 'Frappe rafale pile sur « VIRAL »', element: 'bruit-4' },
      { t: 25.24, texte: 'Notif du message privé pile sur « t’envoie »', element: 'bruit-5' },
      { t: 27.77, texte: 'Fait apparaître le profil TikTok pendant « tu »', element: 'motion-9' },
    ],
    mots,
    genereLe: new Date().toISOString(),
  }
}

// Une mire de 29,83 s (30 i/s, petite définition) avec un son, fabriquée une fois par ffmpeg.
export function videoDeTest(chemin) {
  if (existsSync(chemin)) return chemin
  mkdirSync(path.dirname(chemin), { recursive: true })
  const r = spawnSync('ffmpeg', ['-hide_banner', '-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=180x320:rate=30:duration=${DUREE_RUSH}`,
    '-f', 'lavfi', '-i', `sine=frequency=220:sample_rate=48000:duration=${DUREE_RUSH}`, '-c:v', 'libx264', '-preset', 'ultrafast',
    '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', chemin], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffmpeg : ${r.stderr}`)
  return chemin
}

// Écrit contenu/projets/<slug> : projet.json, versions/v1.mp4 (+ mots), et montage/timeline.json sauf si montage: false
// (une vidéo déjà programmée, dont le montage n'est plus sur le PC). Rend le dossier du projet.
export function ecrireProjetRush(contenu, slug, { video, titre = 'Claude trouve le viral', montage = true } = {}) {
  const dossier = path.join(contenu, 'projets', slug)
  mkdirSync(path.join(dossier, 'versions'), { recursive: true })
  writeFileSync(path.join(dossier, 'projet.json'), JSON.stringify({ titre, pole: 'moi', type: 'reseaux', format: 'vertical', statut: montage ? 'revue' : 'publication', hook: 'Ta prochaine vidéo virale, Claude peut la dénicher.', creeLe: '2026-11-07' }, null, 2))
  copyFileSync(video ?? videoDeTest(path.join(contenu, '_mire.mp4')), path.join(dossier, 'versions', 'v1.mp4'))
  writeFileSync(path.join(dossier, 'versions', 'v1.mots.json'), JSON.stringify(MOTS_RUSH.map(([mot, debut, fin]) => ({ mot, debut, fin }))))
  if (montage) {
    mkdirSync(path.join(dossier, 'montage'), { recursive: true })
    writeFileSync(path.join(dossier, 'montage', 'timeline.json'), JSON.stringify(timeline(slug), null, 1))
  }
  return dossier
}

// Un aperçu rendu après les retraits (montage/rendus/apercu.mp4, plus récent que retraits.json) : le Studio propose
// alors la bascule Avant / Aperçu. La copie est datée de maintenant (Windows garde la date du fichier copié).
export function ecrireApercu(dossier, video) {
  const rendus = path.join(dossier, 'montage', 'rendus')
  mkdirSync(rendus, { recursive: true })
  const apercu = path.join(rendus, 'apercu.mp4')
  copyFileSync(video, apercu)
  const maintenant = new Date()
  utimesSync(apercu, maintenant, maintenant)
}
