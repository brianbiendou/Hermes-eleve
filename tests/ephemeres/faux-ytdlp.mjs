// Faux yt-dlp pour les tests de la veille (HERMES_YTDLP) : jamais de réseau, des chaînes et des vidéos inventées.
//   --flat-playlist -J <chaîne>/shorts|videos   la liste d'un onglet (chaine.test : 3 Shorts et 1 vidéo ;
//                                               sans.shorts : pas d'onglet Shorts ; cassee : échec)
//   -O <gabarit> <url>…                          une ligne JSON par vidéo (YouTube ou TikTok)
// FAUX_YTDLP_JOURNAL=<fichier> : chaque appel y est noté (une ligne JSON d'arguments).
import { appendFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (process.env.FAUX_YTDLP_JOURNAL) appendFileSync(process.env.FAUX_YTDLP_JOURNAL, JSON.stringify(args) + '\n')
const maintenant = Math.floor(Date.now() / 1000)
const jour = 86400
// Vignettes sur un port fermé de la machine : le téléchargement échoue tout de suite, sans sortir sur Internet.
const vignette = (id, l, h) => ({ url: `https://127.0.0.1:9/vi/${id}/oar2.jpg?h=${h}`, width: l, height: h })

const CHAINES = {
  'chaine.test': {
    nom: 'Chaîne Test', abonnes: 12000,
    shorts: [['ys-3aaaaaaa', 9000], ['ys-2aaaaaaa', 300], ['ys-1aaaaaaa', 1500]],
    videos: [['yl-1aaaaaaa', 4000, 640]],
  },
  'sans.shorts': { nom: 'Sans Shorts', abonnes: 800, videos: [['yl-9aaaaaaa', 700, 900]] },
}
// Détail : âge en jours, vues, likes, commentaires, durée, titre.
const DETAILS = {
  'ys-1aaaaaaa': [2, 1600, 80, 4, 31, 'Claude monte mes vidéos tout seul'],
  'ys-2aaaaaaa': [1, 320, 9, 0, 22, 'Mon agent IA trie mes mails'],
  'ys-3aaaaaaa': [0.2, 9100, 700, 41, 45, 'Ce site a été codé en une soirée'],
  'yl-1aaaaaaa': [5, 4100, 210, 18, 640, 'Je construis une appli avec Claude Code'],
  'yl-9aaaaaaa': [3, 720, 30, 2, 900, 'Le couple et les messages'],
}

const sortir = (code, texte = '') => {
  if (texte) process.stderr.write(texte + '\n')
  process.exit(code)
}

if (args.includes('--flat-playlist')) {
  const url = args.at(-1)
  const m = url.match(/youtube\.com\/@([\w.-]+)\/(shorts|videos)$/)
  if (!m) sortir(1, `ERROR: Unsupported URL: ${url}`)
  const [, handle, onglet] = m
  const c = CHAINES[handle]
  if (!c) sortir(1, `ERROR: [youtube:tab] ${handle}: Unable to download API page: HTTP Error 404`)
  if (!c[onglet]) sortir(1, `ERROR: [youtube:tab] @${handle}: This channel does not have a ${onglet} tab`)
  const entries = c[onglet].map(([id, vues, duree]) => ({
    id, _type: 'url', title: `Titre traduit ${id}`, view_count: vues, ...(duree ? { duration: duree } : {}),
    url: onglet === 'shorts' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
    thumbnails: onglet === 'shorts' ? [vignette(id, 405, 720), vignette(id, 405, 608)] : [],
  }))
  process.stdout.write(JSON.stringify({ id: `UC${handle}`, channel: c.nom, channel_follower_count: c.abonnes, entries }))
  process.exit(0)
}

const i = args.indexOf('-O')
if (i >= 0) {
  const urls = args.slice(i + 2)
  let ok = 0
  for (const url of urls) {
    const yt = url.match(/youtube\.com\/(?:shorts\/|watch\?v=)([\w-]+)/)
    const tt = url.match(/tiktok\.com\/@([\w.-]+)\/video\/(\d+)/)
    if (yt && DETAILS[yt[1]]) {
      const [age, vues, likes, comm, duree, titre] = DETAILS[yt[1]]
      console.log(JSON.stringify({ id: yt[1], title: titre, timestamp: Math.round(maintenant - age * jour), duration: duree, view_count: vues, like_count: likes, comment_count: comm, thumbnail: null, live_status: 'not_live', availability: 'public', channel_follower_count: 12000 }))
      ok++
    } else if (tt) {
      // TikTok : les vues d'une vidéo connue ont grimpé.
      console.log(JSON.stringify({ id: tt[2], description: `Légende à jour ${tt[2]}`, timestamp: maintenant - 3 * jour, duration: 33, view_count: 5000, like_count: 400, comment_count: 12, repost_count: 7, save_count: 30, thumbnail: null }))
      ok++
    } else {
      process.stderr.write(`ERROR: [generic] ${url}: Video unavailable\n`)
    }
  }
  process.exit(ok === urls.length ? 0 : 1)
}

sortir(2, 'ERROR: arguments non prévus par le faux yt-dlp')
