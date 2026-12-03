// Données éphémères : une copie des fixtures dans un dossier temporaire, et un planning
// généré autour de la date du jour (une fixture aux dates figées vieillirait en une semaine).
// Trois marques d'exemple, toutes fictives : « Ma marque » (moi, la marque par défaut, Instagram et TikTok, niche IA et
// automatisation), « Cuisine de Léa » (cuisine-lea, Instagram, TikTok et YouTube Shorts, niche cuisine) et « Voyage de
// Tom » (voyage-tom, YouTube seulement, niche encore vide). Aucun vrai compte, aucune vraie clé.
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { ecrireFouille, ecrireFouilleTiktok } from './fouille.mjs'
import { ecrireIdeesMarques } from './idees.mjs'

const FUSEAU = 'Europe/Paris'

function jourParis(t) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU }).format(t)
}

// Jour à Paris + heure locale → ISO, en corrigeant le décalage (été ou hiver).
function aParis(jour, heure, minute) {
  const [a, m, j] = jour.split('-').map(Number)
  const naif = Date.UTC(a, m - 1, j, heure, minute)
  const local = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: FUSEAU, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(t).map((x) => [x.type, x.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute)
  }
  let t = naif - (local(naif) - naif)
  t = naif - (local(t) - t)
  return new Date(t).toISOString()
}

const decaler = (jour, n) => {
  const d = new Date(`${jour}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Les marques d'exemple (contenu/poles.json) : nom, couleur, niche. L'ordre compte : la première est celle par défaut.
export const POLES = {
  poles: [
    {
      id: 'moi', nom: 'Ma marque', plan: 'moi', couleur: '#7c5cff', style: 'styles/moi',
      description: 'Des vidéos qui montrent ce que l’IA et l’automatisation font gagner au quotidien.',
      niche: {
        description: 'L’IA, le code et l’automatisation expliqués simplement, pour gagner des heures chaque semaine.',
        sujets: ['ia', 'code', 'automatisation', 'montage', 'tech'],
        motsCles: {
          code: ['code', 'coder', 'dev', 'developpeur', 'programmation'],
          automatisation: ['automatisation', 'automatiser', 'automatise', 'n8n', 'zapier', 'agent', 'agents'],
          montage: ['montage', 'monte', 'monter', 'video', 'videos', 'capcut', 'motion design'],
        },
      },
      comptes: [{ plateforme: 'instagram', nom: 'Ma marque' }, { plateforme: 'tiktok', nom: 'Ma marque' }],
    },
    {
      id: 'cuisine-lea', nom: 'Cuisine de Léa', plan: 'cuisine-lea', couleur: '#e0603a', style: 'styles/cuisine-lea',
      description: 'Des recettes rapides et des astuces de cuisine pour tous les jours.',
      niche: {
        description: 'Cuisine du quotidien : recettes en moins de 20 minutes, astuces anti-gaspillage.',
        sujets: ['recettes', 'astuces'],
        motsCles: { recettes: ['recette', 'recettes', 'gateau', 'repas', 'cuisine'], astuces: ['astuce', 'astuces', 'frigo', 'gaspillage'] },
      },
      comptes: [{ plateforme: 'instagram', nom: 'Cuisine de Léa' }, { plateforme: 'tiktok', nom: 'Cuisine de Léa' }, { plateforme: 'youtube-shorts', nom: 'Cuisine de Léa' }],
    },
    {
      id: 'voyage-tom', nom: 'Voyage de Tom', plan: 'voyage-tom', couleur: '#2a9d8f', style: 'styles/voyage-tom',
      description: 'À remplir : en une phrase, ce que ta marque montre et à qui elle parle.',
      niche: { description: 'À remplir : ta niche en deux ou trois phrases.', sujets: [], motsCles: {} },
      comptes: [{ plateforme: 'youtube-shorts', nom: 'Voyage de Tom' }, { plateforme: 'youtube', nom: 'Voyage de Tom' }],
    },
  ],
}

// Les comptes du Planning (donnees/comptes.json) : pseudos fictifs, aucun canal Buffer (les tests choisissent eux-mêmes
// la voie de publication). Ma marque est « connectée » (connecte: true) pour les cartes du Planning.
export const COMPTES = {
  marques: [
    { id: 'moi', nom: 'Ma marque', couleur: '#7c5cff', comptes: [
      { plateforme: 'instagram', handle: 'ma.marque', cap: 3, connecte: true },
      { plateforme: 'tiktok', handle: 'ma.marque', cap: 3, connecte: true },
    ] },
    { id: 'cuisine-lea', nom: 'Cuisine de Léa', couleur: '#e0603a', comptes: [
      { plateforme: 'instagram', handle: 'cuisine.lea', cap: 4 },
      { plateforme: 'tiktok', handle: 'cuisine.lea', cap: 4 },
      { plateforme: 'youtube-shorts', handle: '@cuisinelea', cap: 4 },
    ] },
    { id: 'voyage-tom', nom: 'Voyage de Tom', couleur: '#2a9d8f', comptes: [
      { plateforme: 'youtube-shorts', handle: '@voyagetom', cap: 2 },
      { plateforme: 'youtube', handle: '@voyagetom', cap: 1 },
    ] },
  ],
}

// Un faux hôte du terminal sur un port à part : le serveur de test le croit déjà lancé (il répond à /etat), donc il ne
// démarre jamais le vrai (terminal-hote.mjs, qui ouvrirait Claude Code), même si un test clique « Envoyer à Claude ».
let leurre = null
function leurreTerminal() {
  const port = 20000 + (process.pid % 20000)
  process.env.HERMES_PORT_TERMINAL = String(port)
  if (leurre) return
  leurre = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', connection: 'close' }).end(JSON.stringify({ actif: false, ok: true }))
  })
  leurre.on('upgrade', (_req, socket) => socket.destroy())
  // Port déjà pris : l'hôte que le serveur tenterait de lancer ne pourrait pas l'ouvrir non plus, il s'arrêterait aussitôt.
  leurre.on('error', () => {})
  leurre.listen(port, '127.0.0.1')
  leurre.unref()
}

export function preparerDonnees() {
  const dossier = mkdtempSync(path.join(os.tmpdir(), 'hermes-'))
  cpSync(path.resolve(import.meta.dirname, 'donnees'), dossier, { recursive: true })
  rajeunirTiktok(dossier)
  // L'atelier (contenu de production, base SQLite, clé du terminal) travaille lui aussi à côté, jamais dans le vrai dossier.
  const contenu = path.join(dossier, '_contenu')
  for (const d of ['projets', 'idees', 'veille', 'styles']) mkdirSync(path.join(contenu, d), { recursive: true })
  writeFileSync(path.join(contenu, 'poles.json'), JSON.stringify(POLES, null, 2))
  cpSync(path.resolve(import.meta.dirname, '..', '..', 'contenu', 'styles', 'formes-camera.json'), path.join(contenu, 'styles', 'formes-camera.json'))
  process.env.HERMES_CONTENU = contenu
  // Un projet monté, avec son dossier de publication : de quoi tester l'atelier et l'envoi au Planning.
  const projet = path.join(contenu, 'projets', 'test-monteur-ia')
  mkdirSync(path.join(projet, 'publication'), { recursive: true })
  writeFileSync(path.join(projet, 'projet.json'), JSON.stringify({ titre: 'Mon monteur vidéo IA', pole: 'moi', type: 'reseaux', format: 'vertical', statut: 'publication', hook: 'Claude a monté cette vidéo.', creeLe: '2026-11-03' }, null, 2))
  writeFileSync(path.join(projet, 'script.md'), ['# Mon monteur vidéo IA', '', '## Hook', 'Claude a monté cette vidéo.', '', '## Texte à dire', 'Claude a monté cette vidéo tout seul.', 'Regarde le résultat.', ''].join(String.fromCharCode(10)))
  writeFileSync(path.join(projet, 'publication', 'legende-instagram.txt'), 'Commente MONTAGE')
  writeFileSync(path.join(projet, 'publication', 'plan.json'), JSON.stringify({ entrees: [
    { id: 'ig', plateforme: 'instagram', compte: 'moi', fichier: 'instagram/video.mp4', legende: 'legende-instagram.txt', date: '2030-01-08', heure: '08:11', statut: 'a-publier' },
    { id: 'tt', plateforme: 'tiktok', compte: 'moi', fichier: 'tiktok/video.mp4', date: '2030-01-08', heure: '08:11', statut: 'a-publier' },
    { id: 'fb', plateforme: 'facebook', compte: 'moi', date: '2030-01-08', heure: '08:11', statut: 'a-publier' },
    { id: 'yt', plateforme: 'youtube-shorts', compte: 'moi', statut: 'a-publier' },
  ] }, null, 2))
  writeFileSync(path.join(contenu, 'idees', 'claude-pilote-blender.json'), JSON.stringify({ titre: 'Claude pilote Blender en direct', pole: 'moi', format: 'vertical', hook: 'Je n’ai pas touché Blender.', angle: 'montrer le résultat', pourquoi: 'les coulisses IA performent', structure: ['hook', 'démo', 'CTA'], sources: [], statut: 'nouvelle', creeLe: '2026-11-03' }, null, 2))
  // Les idées d'exemple de Cuisine de Léa et de Voyage de Tom (Réseaux > marque > Idées), datées du jour.
  ecrireIdeesMarques(contenu, jourParis(new Date()))
  process.env.HERMES_ATELIER = path.join(dossier, '_atelier')
  // Le terminal intégré ne parle jamais à l'hôte du vrai Hermes (port 4902) et ne lance jamais de vraie session Claude.
  leurreTerminal()
  // Jamais les vraies clés en test : un .env vide à côté.
  process.env.HERMES_ENV = path.join(dossier, '.env-vide')
  writeFileSync(process.env.HERMES_ENV, '')
  // Les archives de l'archiveur, à côté elles aussi (jamais le dossier archives/ de la copie de travail).
  process.env.HERMES_ARCHIVES = path.join(dossier, '_archives')

  writeFileSync(path.join(dossier, 'comptes.json'), JSON.stringify(COMPTES, null, 2))

  const auj = jourParis(new Date())
  const pubs = []
  const ajouter = (id, titre, decalage, h, min, comptesCibles, statut = 'a-publier') => {
    pubs.push({
      id, titre,
      quand: decalage === null ? null : aParis(decaler(auj, decalage), h, min),
      cibles: comptesCibles.map((compte) => ({ compte, statut })),
    })
  }
  const duo = ['moi:instagram', 'moi:tiktok']
  ajouter('p-monteur', 'Ton monteur vidéo IA avec Claude Code', 0, 8, 11, duo, 'publie')
  ajouter('p-pub3d', 'Claude a fait la pub 3D de mon appli', 0, 12, 4, duo)
  ajouter('p-cuisine-pates', 'Les pâtes en 10 minutes chrono', 0, 19, 7, ['cuisine-lea:instagram', 'cuisine-lea:tiktok'])
  ajouter('p-moi-bonus', 'Mon setup de tournage en 30 secondes', 0, 21, 30, ['moi:instagram'])
  ajouter('p-cuisine-frigo', 'Vide ton frigo : 3 recettes avec les restes', 1, 8, 11, ['cuisine-lea:instagram', 'cuisine-lea:tiktok', 'cuisine-lea:youtube-shorts'])
  ajouter('p-blender', 'Claude pilote Blender en direct', 1, 12, 4, duo)
  ajouter('p-erreur', 'Opus 5.5 : ce qui change vraiment', 1, 19, 7, ['moi:tiktok'], 'erreur')
  ajouter('p-long', 'Une semaine à Lisbonne (vidéo longue)', 2, 18, 0, ['voyage-tom:youtube'])
  ajouter('p-cuisine-gateau', 'Le gâteau au yaourt sans balance', 2, 12, 30, ['cuisine-lea:instagram', 'cuisine-lea:tiktok', 'cuisine-lea:youtube-shorts'])
  ajouter('p-kit', 'Mon kit de tournage : la vidéo d’introduction', 3, 8, 11, duo)
  ajouter('p-hier', 'Mes skills de montage, gratuits en DM', -1, 12, 4, duo, 'publie')
  ajouter('p-banque-1', 'Même vidéo, 5 hooks', null, 0, 0, duo)
  ajouter('p-banque-2', 'Le croque-monsieur à la poêle', null, 0, 0, ['cuisine-lea:tiktok'])
  // Quatrième post Instagram du jour sur Ma marque : dépasse son maximum de 3.
  ajouter('p-cap', 'Réaction à la sortie du nouveau modèle', 0, 17, 45, ['moi:instagram'])

  mkdirSync(path.join(dossier, 'publications'), { recursive: true })
  for (const p of pubs) writeFileSync(path.join(dossier, 'publications', `${p.id}.json`), JSON.stringify(p, null, 2))
  writeFileSync(path.join(dossier, 'automatisations', 'jobs', 'publieur.json'), JSON.stringify({
    id: 'publieur', nom: 'Publieur', compte: 'tous', plateforme: 'instagram, tiktok, youtube-shorts', declencheur: 'toutes les 5 min', sante: 'ok',
    dernierPassage: new Date(Date.now() - 120_000).toISOString(), metriques: [{ label: 'Publiés', valeur: 6 }],
  }))
  ecrireReseaux(dossier, auj)
  return dossier
}

// Les vidéos TikTok de la fixture ont été relevées autour du 6 novembre 2026 : leurs dates de 2026 avancent d'autant que
// le temps passé depuis, pour rester dans les fenêtres de 7, 30 et 60 jours des pages (les vidéos de 2025, elles, restent
// vieilles exprès). L'ordre et les écarts entre vidéos ne changent pas.
const RELEVE_TIKTOK = Date.parse('2026-11-06T12:00:00Z')
function rajeunirTiktok(dossier) {
  const decalage = Date.now() - RELEVE_TIKTOK
  if (decalage <= 0) return
  const fichier = path.join(dossier, 'veille', 'tiktok', 'publications.json')
  const lu = JSON.parse(readFileSync(fichier, 'utf8'))
  for (const p of lu.publications ?? []) {
    if (typeof p.date === 'string' && p.date.startsWith('2026-')) p.date = new Date(Date.parse(p.date) + decalage).toISOString()
  }
  writeFileSync(fichier, JSON.stringify(lu, null, 2))
}

// Un tirage pseudo-aléatoire fixe : mêmes chiffres à chaque préparation, donc des tests stables.
function tirage(graine) {
  let x = graine
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648)
}

// Les comptes Instagram suivis par Ma marque (tous fictifs), leurs reels, et les statistiques de Ma marque.
export const COMPTES_INSTAGRAM = [
  ['createur.ia.test', true, 41000], ['dessin.anime.ia.test', true, 41000], ['explique.vite.test', true, 13700], ['hook.maitre.test', true, 219500],
  ['actu.ia.daily.test', true, 26600], ['code.hors.niche.test', false, 88000], ['appli.sans.code.test', true, 60600], ['code.facile.test', true, 8700],
]

function ecrireReseaux(dossier, auj) {
  const ecrire = (segments, valeur) => {
    const f = path.join(dossier, ...segments)
    mkdirSync(path.dirname(f), { recursive: true })
    writeFileSync(f, JSON.stringify(valeur, null, 2))
  }
  const comptes = COMPTES_INSTAGRAM
  ecrire(['veille', 'instagram', 'comptes.json'], {
    comptes: [
      ...comptes.map(([handle, niche, mediane90j], i) => ({ handle, marque: 'moi', niche, mediane90j, publications90j: 24, ...(i % 3 === 0 ? {} : { abonnes: mediane90j * 8 + 1250 }) })),
      { handle: 'nouveau.compte.test', marque: 'moi', niche: true, note: 'Pas encore scanné' },
    ],
  })
  const legendes = [
    '« Our own AI » isn’t a model. Here is what it really is',
    'Claude Code peut pirater ta TV : retire les pubs en 3 minutes',
    '3 skills Claude qui rendent ton site pro. Commente SITE',
    'De 0 à 31 000 abonnés avec Claude, sans montrer mon visage',
    'J’ai laissé 5 agents Claude construire dans Minecraft',
    'Opus 5.5 : ce qui change vraiment pour les développeurs',
    'Ma pub 3D faite par Claude et Blender en une soirée',
    'Monte tes vidéos avec Claude Code. Commente MONTAGE',
  ]
  const hasard = tirage(42)
  const publications = []
  let n = 0
  for (const [handle, niche, mediane] of comptes) {
    for (let i = 0; i < 9; i++) {
      const ageHeures = Math.floor(hasard() * 24 * 28) + (i === 0 ? 0 : 3)
      const facteur = i % 3 === 0 ? 2.2 + hasard() * 60 : 0.1 + hasard() * 1.8
      const vues = Math.round(mediane * facteur)
      const k = n % 8
      publications.push({
        id: `ig-${handle}-${i}`, url: `https://www.instagram.com/reel/test${n}/`, compte: handle, legende: legendes[k],
        miniature: `miniatures/m${k}.jpg`, vues, likes: Math.round(vues * 0.04), commentaires: Math.round(vues * 0.002), partages: Math.round(vues * 0.003),
        // Enregistrements et durée : le réseau ne les donne pas toujours.
        ...(n % 4 === 3 ? {} : { enregistrements: Math.round(vues * 0.006), duree: 9 + ((n * 7) % 55) }),
        date: new Date(Date.now() - ageHeures * 3600e3).toISOString(), nouveau: ageHeures < 12, niche,
        ...(i === 0 && handle === 'createur.ia.test' ? { scripte: 'remake-monteur' } : {}),
      })
      n++
    }
  }
  ecrire(['veille', 'instagram', 'publications.json'], { dernierScan: new Date(Date.now() - 7 * 3600e3).toISOString(), publications })
  ecrire(['veille', 'instagram', 'masques.json'], { ids: ['ig-code.hors.niche.test-3'] })
  // Les vidéos envoyées à la main comme inspiration.
  ecrire(['veille', 'instagram', 'inspirations.json'], { videos: [{ id: 'ig-hook.maitre.test-0' }, { id: 'ig-actu.ia.daily.test-3' }, { id: 'ig-code.facile.test-1' }] })
  // Trouvé en fouillant : les reels en français des recherches de la veille, et les comptes qui reviennent.
  ecrireFouille(dossier)
  ecrireFouilleTiktok(dossier)

  const parJour = []
  for (let i = 29; i >= 0; i--) parJour.push({ date: decaler(auj, -i), reach: Math.round(4000 + 3000 * Math.sin(i / 3) + 400 * (30 - i)), nouveauxAbonnes: Math.round(40 + 30 * Math.cos(i / 4) + (30 - i) * 3) })
  ecrire(['stats', 'moi', 'instagram.json'], {
    majLe: new Date(Date.now() - 2 * 3600e3).toISOString(), handle: 'ma.marque', followers: 10412, follows30j: 3180, unfollows30j: 240,
    vues30j: 1019748, vues30jAvant: 312000, atteints30j: 410322, interactions30j: 48211, likes30j: 39876, commentaires30j: 5312,
    saves30j: 1844, partages30j: 1179, clicsLien30j: 2207, parJour,
  })
}
