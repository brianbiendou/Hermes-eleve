#!/usr/bin/env node
// Publieur de Hermes : poste à l'heure les publications du Planning (donnees/publications/<id>.json)
// sur les comptes branchés, puis écrit son état dans donnees/automatisations/jobs/publieur.json
// (pastille « Publieur OK » du Planning).
//   Une seule voie : Buffer (https://developers.buffer.com), sur Instagram (Reels), TikTok et YouTube Shorts.
//   Un compte de donnees/comptes.json part par Buffer quand il porte `buffer.canal` (node outils/buffer.mjs canaux
//   --ecrire). Les vidéos restent sur le PC (contenu/projets/<slug>/publication/) : Buffer n'accepte qu'une adresse
//   publique, alors la vidéo transite par Cloudflare R2 (sans limite de taille ; à défaut Supabase Storage, copie
//   réencodée sous 48 Mo) le temps que Buffer la télécharge, et elle en est retirée dès que le post est sorti (ou a échoué).
//   Une publication des 7 prochains jours est programmée tout de suite dans Buffer (statut « programme ») : elle se
//   voit dans le calendrier de Buffer et part à l'heure même PC éteint ; la déplacer dans le Planning la déplace dans
//   Buffer, la remettre en banque l'en retire.
//   Carrousels : une cible qui porte `fichiers` (liste ordonnée d'images, 10 au plus) au lieu de `fichier` part sur
//   Instagram ou TikTok : chaque image transite par le bucket (mise aux normes du réseau au besoin : JPEG, 4:5 à 1,91:1
//   pour Instagram, 1080x1920 au plus pour TikTok), dans l'ordre, et quitte le bucket une fois le post sorti.
//   Voir CARROUSELS.md.
//
//   node outils/moteurs/publier.mjs                                     passage normal (tâche planifiée toutes les 5 min)
//   node outils/moteurs/publier.mjs --essai                             montre ce qui partirait, sans appel réseau ni écriture
//   node outils/moteurs/publier.mjs --cible <id>:<marque>:<plateforme>  force une cible, même hors créneau
//
// Clés lues dans .env (jamais affichées) : BUFFER_API_KEY (ou BUFFER_<ID>_API_KEY pour une marque qui a son propre
// compte Buffer) et l'hébergement de passage (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
// R2_PUBLIC_URL, ou SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY). Un compte non branché reste à poster à la main : le
// publieur ne le touche pas. Une cible publiée ou en cours ne repart jamais.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { graphql as graphqlBuffer, nomCleBuffer as nomCleBufferDe } from '../buffer.mjs'
import { CLES_R2, deposerR2, r2Configure, retirerR2, urlR2 } from '../r2.mjs'

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DONNEES = process.env.HERMES_DONNEES || path.join(RACINE, 'donnees')
// path.resolve : un HERMES_CONTENU écrit avec des « / » sous Windows passe aussi le contrôle « chemin dans le contenu ».
const CONTENU = path.resolve(process.env.HERMES_CONTENU || path.join(RACINE, 'contenu'))
const JOBS = path.join(DONNEES, 'automatisations', 'jobs')
const PUBLICATIONS = path.join(DONNEES, 'publications')
const FENETRE_MS = 6 * 3600e3 // au-delà, un créneau raté n'est plus posté tout seul
const MAX_TENTATIVES = 3
const VERROU_PERIME_MS = 30 * 60e3
const EN_COURS_PERIME_MS = 60 * 60e3
const SUPABASE_BUCKET = 'publications'
// Supabase gratuit refuse les fichiers de plus de 50 Mo : au-delà, la copie de passage est réencodée pour tenir dessous.
const RELAIS_MAX_OCTETS = Number(process.env.HERMES_RELAIS_MAX_OCTETS) || 48 * 1024 * 1024
const SUIVI_BUFFER_MS = 3 * 86400e3 // au-delà, on arrête de demander à Buffer où en est un post
// Avant son heure, un post programmé n'est relu chez Buffer que toutes les 12 h (sortie anticipée ou suppression
// faite dans Buffer) : relire chaque post à chaque passage épuisait la limite de 600 requêtes par jour.
const VERIF_BUFFER_MS = (Number(process.env.HERMES_VERIF_BUFFER_H ?? 12) || 0) * 3600e3

// ---------- Options ----------
const args = process.argv.slice(2)
const ESSAI = args.includes('--essai')
const forcee = args.includes('--cible') ? args[args.indexOf('--cible') + 1] : null
if (args.includes('--cible') && !/^[a-z0-9][a-z0-9-]*:[a-z0-9-]+:[a-z-]+$/.test(forcee ?? '')) {
  console.error('Usage : node outils/moteurs/publier.mjs --cible <id de publication>:<marque>:<plateforme>')
  process.exit(1)
}

// ---------- .env (petit parseur, pas de dépendance) ----------
function lireEnv() {
  const env = {}
  let brut = ''
  try {
    brut = fs.readFileSync((process.env.HERMES_ENV || path.join(RACINE, '.env')), 'utf8')
  } catch {
    /* pas de .env : tous les comptes sont « non connectés » */
  }
  for (const l of brut.split(/\r?\n/)) {
    const m = l.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/)
    if (!m) continue
    let v = m[2]
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1)
    env[m[1]] = v
  }
  return { ...env, ...process.env }
}
const ENV = lireEnv()

// Toute valeur de clé, jeton ou secret est remplacée par *** avant d'être affichée ou écrite.
const SECRETS = Object.entries(ENV)
  .filter(([k, v]) => /TOKEN|KEY|SECRET|PASSWORD|_ID$/i.test(k) && typeof v === 'string' && v.length >= 6)
  .map(([, v]) => v)
  .sort((a, b) => b.length - a.length)
function masquer(texte) {
  let s = String(texte ?? '')
  for (const v of SECRETS) s = s.split(v).join('***')
  return s.replace(/(access_token|refresh_token|client_secret)=[^&\s"]+/gi, '$1=***')
}
const dire = (...m) => console.log(masquer(m.join(' ')))

// ---------- Fichiers ----------
async function lireJSON(p, defaut = null) {
  try {
    return JSON.parse((await fsp.readFile(p, 'utf8')).replace(/^\uFEFF/, ''))
  } catch (e) {
    if (e.code === 'ENOENT') return defaut
    throw new Error(`JSON illisible : ${path.relative(RACINE, p)}`)
  }
}
async function ecrireJSON(p, donnees) {
  await fsp.mkdir(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(donnees, null, 2) + '\n')
  for (let essai = 0; ; essai++) {
    try {
      await fsp.rename(tmp, p)
      return
    } catch (e) {
      if (essai >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        await fsp.rm(tmp, { force: true })
        throw e
      }
      await attendre(40 * (essai + 1))
    }
  }
}
const attendre = (ms) => new Promise((r) => setTimeout(r, ms))

// Relit la publication juste avant d'écrire : l'interface a pu la déplacer ou toucher une autre cible.
async function majCible(id, compte, patch) {
  const p = path.join(PUBLICATIONS, `${id}.json`)
  const pub = await lireJSON(p, null)
  const c = pub?.cibles?.find((x) => x.compte === compte)
  if (!c) throw new Error(`Cible ${id}:${compte} disparue du Planning`)
  for (const [k, v] of Object.entries(patch)) {
    if (v == null) delete c[k]
    else c[k] = v
  }
  await ecrireJSON(p, { ...pub, majLe: new Date().toISOString() })
  // Toutes les cibles sorties : le projet lié passe à « publié ».
  if (pub.projet && /^[a-z0-9][a-z0-9-]*$/.test(pub.projet) && pub.cibles.every((x) => x.statut === 'publie')) {
    const pj = path.join(CONTENU, 'projets', pub.projet, 'projet.json')
    const projet = await lireJSON(pj, null).catch(() => null)
    if (projet && projet.statut !== 'publie') await ecrireJSON(pj, { ...projet, statut: 'publie' })
  }
  return c
}

// ---------- Comptes ----------
// Les réseaux que Buffer publie pour Hermes (une vidéo ou un carrousel).
export const PLATEFORMES_BUFFER = new Set(['instagram', 'tiktok', 'youtube-shorts'])
const CLES_SUPABASE = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
// La clé Buffer d'une marque : BUFFER_<ID>_API_KEY si elle existe, sinon BUFFER_API_KEY (toutes les marques).
const nomCleBuffer = (marque, env = ENV) => nomCleBufferDe(marque, env)
const cleBufferDe = (marque, env = ENV) => env[nomCleBuffer(marque, env)]
// Hébergement de passage : R2 quand ses clés sont là, sinon Supabase. Il manque la liste la plus courte des deux.
const manqueHebergement = (env) => (r2Configure(env) || CLES_SUPABASE.every((k) => env[k]) ? [] : CLES_R2.filter((k) => !env[k]))
const compteDe = (marques, compte, plateforme) => marques.find((m) => m.id === compte)?.comptes?.find((x) => x.plateforme === plateforme) ?? null
// Voie d'un compte : Buffer quand son canal est rangé dans comptes.json (node outils/buffer.mjs canaux --ecrire), sinon
// aucune (à poster à la main).
export const voie = (marques, compte, plateforme) => (compteDe(marques, compte, plateforme)?.buffer?.canal ? 'buffer' : 'main')

// Pourquoi une cible ne peut pas partir toute seule (null = elle peut). Un compte est branché quand il a son canal
// Buffer, que la clé Buffer et l'hébergement de passage sont dans .env.
export function obstacle(marques, compte, plateforme, env = ENV) {
  if (!PLATEFORMES_BUFFER.has(plateforme)) return `pas de publication automatique sur ${plateforme} (Buffer publie Instagram, TikTok et YouTube Shorts) : à poster à la main`
  const marque = marques.find((m) => m.id === compte)
  const nom = marque?.nom ?? compte
  if (!compteDe(marques, compte, plateforme)) return `pas de compte ${plateforme} pour ${nom} dans donnees/comptes.json`
  // Dans l'ordre où tu les branches : la clé Buffer, puis le canal (que la clé permet de trouver), puis l'hébergement.
  if (!cleBufferDe(compte, env)) return `compte ${plateforme} de ${nom} non branché : ${nomCleBuffer(compte, env)} manquant dans .env (clé créée dans Buffer, réglages, onglet API)`
  if (voie(marques, compte, plateforme) !== 'buffer') return `compte ${plateforme} de ${nom} sans canal Buffer : lance node outils/buffer.mjs canaux --ecrire`
  const manque = manqueHebergement(env)
  if (manque.length) return `compte ${plateforme} de ${nom} non branché : ${manque.join(', ')} manquant dans .env, ou à la place SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (hébergement des vidéos le temps que Buffer les prenne)`
  return null
}

// ---------- Réseau ----------
function resumeErreur(corps) {
  if (typeof corps === 'string') return corps.slice(0, 200)
  const e = corps?.error
  return String(e?.message ?? e?.error_user_msg ?? (typeof e === 'string' ? e : null) ?? corps?.message ?? JSON.stringify(corps ?? '')).slice(0, 200)
}
async function requete(url, init, quoi) {
  let r
  try {
    r = await fetch(url, init)
  } catch (e) {
    throw new Error(`${quoi} : réseau injoignable (${e.cause?.code ?? e.message})`)
  }
  const texte = await r.text()
  let corps
  try {
    corps = texte ? JSON.parse(texte) : {}
  } catch {
    corps = texte
  }
  if (!r.ok) throw new Error(`${quoi} : HTTP ${r.status} ${resumeErreur(corps)}`)
  return { r, corps }
}
const typeVideo = (f) => ({ '.mov': 'video/quicktime', '.webm': 'video/webm' })[path.extname(f).toLowerCase()] ?? 'video/mp4'
const typeImage = (f) => (/\.png$/i.test(f) ? 'image/png' : 'image/jpeg')

// Copie de passage : la vidéo du PC telle quelle si elle tient sous la limite, sinon réencodée en deux passes
// (H.264, même image, débit calculé sur la durée) dans un dossier temporaire. L'original n'est jamais touché.
const executer = promisify(execFile)
export function debitPourTenir(octetsMax, dureeS, audioKbps = 128) {
  // 4 % de marge pour le conteneur MP4.
  return Math.floor(((octetsMax * 8 * 0.96) / dureeS) / 1000 - audioKbps)
}
export async function copieRelais(video, nom) {
  const taille = (await fsp.stat(video)).size
  if (taille <= RELAIS_MAX_OCTETS) return { fichier: video, temporaire: false }
  const { stdout } = await executer('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', video])
  const duree = Number(stdout.trim())
  if (!duree) throw new Error('Vidéo trop lourde pour le relais et durée illisible (ffprobe)')
  const kbps = debitPourTenir(RELAIS_MAX_OCTETS, duree)
  if (kbps < 1200) throw new Error(`Vidéo trop longue pour le relais (${Math.round(duree)} s) : il faudrait descendre sous 1,2 Mb/s`)
  const dossier = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermes-relais-'))
  const sortie = path.join(dossier, `${nom}.mp4`)
  const journal = path.join(dossier, 'passe')
  dire(`  vidéo de ${(taille / 1048576).toFixed(0)} Mo : copie de passage réencodée à ${kbps} kb/s pour tenir sous ${(RELAIS_MAX_OCTETS / 1048576).toFixed(0)} Mo`)
  const commun = ['-y', '-i', video, '-c:v', 'libx264', '-preset', 'slow', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.5)}k`, '-bufsize', `${kbps * 2}k`, '-pix_fmt', 'yuv420p', '-passlogfile', journal]
  await executer('ffmpeg', [...commun, '-pass', '1', '-an', '-f', 'mp4', os.platform() === 'win32' ? 'NUL' : '/dev/null'], { maxBuffer: 1 << 26 })
  await executer('ffmpeg', [...commun, '-pass', '2', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', sortie], { maxBuffer: 1 << 26 })
  if ((await fsp.stat(sortie)).size > RELAIS_MAX_OCTETS) throw new Error('La copie réencodée dépasse encore la limite du relais')
  return { fichier: sortie, temporaire: true, dossier }
}
// Dépôt de passage : R2 garde la vidéo telle quelle ; Supabase reçoit au besoin une copie réencodée.
const PAR_R2 = r2Configure(ENV)
async function deposerPassage(fichier, cle, type) {
  return PAR_R2 ? deposerR2(ENV, cle, await fsp.readFile(fichier), type) : deposerSupabase(fichier, cle, type)
}
const retirerPassage = (cle) => (PAR_R2 ? retirerR2(ENV, cle) : retirerSupabase(cle))
async function deposerVideo(video, cle) {
  if (PAR_R2) return deposerR2(ENV, cle, await fsp.readFile(video), typeVideo(video))
  const copie = await copieRelais(video, path.basename(cle, path.extname(cle)))
  try {
    return await deposerSupabase(copie.fichier, cle.replace(/\.[^./]+$/, '.mp4'), copie.temporaire ? 'video/mp4' : typeVideo(video))
  } finally {
    if (copie.temporaire) await fsp.rm(copie.dossier, { recursive: true, force: true })
  }
}

// Supabase Storage (bucket public « publications ») : la vidéo doit être en HTTPS public le temps que Buffer la télécharge.
async function deposerSupabase(fichier, cle, type) {
  const base = ENV.SUPABASE_URL.replace(/\/+$/, '')
  await requete(
    `${base}/storage/v1/object/${SUPABASE_BUCKET}/${cle}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}`, apikey: ENV.SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': type, 'x-upsert': 'true' },
      body: await fsp.readFile(fichier),
    },
    'Supabase (dépôt)',
  )
  return `${base}/storage/v1/object/public/${SUPABASE_BUCKET}/${cle}`
}
async function retirerSupabase(cle) {
  const base = ENV.SUPABASE_URL.replace(/\/+$/, '')
  await requete(`${base}/storage/v1/object/${SUPABASE_BUCKET}/${cle}`, { method: 'DELETE', headers: { Authorization: `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}`, apikey: ENV.SUPABASE_SERVICE_ROLE_KEY } }, 'Supabase (suppression)')
}

// ---------- Buffer ----------
// Limite d'API atteinte sur un compte Buffer : plus aucun appel à ce compte jusqu'à l'heure de reprise donnée par
// Buffer (notée dans jobs/buffer-limites.json, pour que les passages suivants ne redéposent pas la vidéo à chaque
// fois), et la tentative ne compte pas : la cible reste « à publier » et repart quand la limite se lève.
const FICHIER_LIMITES = path.join(JOBS, 'buffer-limites.json')
const limitesBuffer = new Map() // jeton -> erreur
let marquesBuffer = []
const limiteBuffer = (marque) => limitesBuffer.get(cleBufferDe(marque)) ?? null
async function chargerLimitesBuffer(marques) {
  marquesBuffer = marques.map((m) => m.id)
  const notees = await lireJSON(FICHIER_LIMITES, {})
  for (const [marque, l] of Object.entries(notees ?? {})) {
    const jeton = cleBufferDe(marque)
    if (!jeton || !(Date.parse(l?.reprise ?? '') > Date.now())) continue
    limitesBuffer.set(jeton, Object.assign(new Error(String(l.message ?? 'Buffer : limite d’API atteinte')), { limite: true, reprise: l.reprise }))
  }
}
async function bufferGraphql(requete, variables, jeton) {
  if (limitesBuffer.has(jeton)) throw limitesBuffer.get(jeton)
  try {
    return await graphqlBuffer(requete, variables, jeton)
  } catch (e) {
    if (e.limite) {
      limitesBuffer.set(jeton, e)
      const marque = marquesBuffer.find((m) => cleBufferDe(m) === jeton)
      if (marque && !ESSAI) {
        const notees = (await lireJSON(FICHIER_LIMITES, {})) ?? {}
        await ecrireJSON(FICHIER_LIMITES, { ...notees, [marque]: { reprise: e.reprise, message: e.message, le: new Date().toISOString() } }).catch(() => {})
      }
    }
    throw e
  }
}

// Buffer télécharge la vidéo au moment d'envoyer : copie de passage dans le bucket, retirée une fois le post sorti.
async function publierBuffer(ctx) {
  if (ctx.images) return publierCarrouselBuffer(ctx)
  const { fichier, offset } = await videoPourBuffer(ctx)
  const cleFichier = `${ctx.projet ?? 'sans-projet'}/${ctx.id}/${ctx.plateforme}.mp4`
  const url = await deposerVideo(fichier, cleFichier)
  const retirer = () => retirerPassage(cleFichier).catch(() => {})
  let data
  try {
    data = await bufferGraphql(
      `mutation($input: CreatePostInput!) { createPost(input: $input) {
        ... on PostActionSuccess { post { id status } }
        ... on MutationError { message }
      } }`,
      { input: { text: ctx.legende.slice(0, 2200), channelId: ctx.canalBuffer, schedulingType: 'automatic', mode: 'shareNow', assets: [actifVideo(url, offset)], ...metadataBuffer(ctx) } },
      cleBufferDe(ctx.compte),
    )
  } catch (e) {
    // Réseau coupé pendant l'appel : Buffer a peut-être créé le post, on ne retente pas seul.
    ctx.envoiFinal = /injoignable|fetch failed|ECONN|timeout/i.test(e.message)
    if (!ctx.envoiFinal) await retirer()
    throw e
  }
  const post = data?.createPost?.post
  if (!post) {
    await retirer()
    throw new Error(`Buffer refuse le post : ${data?.createPost?.message ?? 'réponse vide'}`)
  }
  return { idPost: post.id, lien: null, via: 'buffer', hebergement: cleFichier, hebergeur: PAR_R2 ? 'r2' : 'supabase' }
}

// Programmée à l'avance : le post est créé dans Buffer à la date du Planning (il apparaît dans le calendrier de
// Buffer et part à l'heure même PC éteint). Une seule copie de passage par vidéo, partagée par les réseaux de la
// publication ; elle reste dans le bucket jusqu'à ce que le dernier réseau qui s'en sert soit sorti.
const AVANCE_BUFFER_MS = (Number(ENV.HERMES_AVANCE_BUFFER_H) || 7 * 24) * 3600e3
const MARGE_BUFFER_MS = 15 * 60e3 // plus près que ça de l'heure, le passage de l'heure dite la partage tout de suite
const MAX_PROGRAMMATIONS = Number(ENV.HERMES_MAX_PROGRAMMATIONS) || 6 // publications envoyées à Buffer par passage (chaque vidéo transite par le bucket)

const clePassage = (ctx, fichier) => `${ctx.projet ?? 'sans-projet'}/${ctx.id}/${path.basename(fichier).replace(/[^\w.-]+/g, '-')}`
const urlPassage = (cle) => (PAR_R2 ? urlR2(ENV, cle) : `${ENV.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/${SUPABASE_BUCKET}/${cle}`)
async function deposerUneFois(depots, fichier, cle, deposer = deposerVideo) {
  if (!depots.has(cle)) depots.set(cle, await deposer(fichier, cle))
  return depots.get(cle)
}

async function programmerBuffer(ctx, quand, depots) {
  if (ctx.images) return programmerCarrouselBuffer(ctx, quand, depots)
  const { fichier, offset } = await videoPourBuffer(ctx)
  const cleFichier = clePassage(ctx, fichier)
  const url = await deposerUneFois(depots, fichier, cleFichier)
  let data
  try {
    data = await bufferGraphql(
      `mutation($input: CreatePostInput!) { createPost(input: $input) {
        ... on PostActionSuccess { post { id status dueAt } }
        ... on MutationError { message }
      } }`,
      { input: { text: ctx.legende.slice(0, 2200), channelId: ctx.canalBuffer, schedulingType: 'automatic', mode: 'customScheduled', dueAt: quand, assets: [actifVideo(url, offset)], ...metadataBuffer(ctx) } },
      cleBufferDe(ctx.compte),
    )
  } catch (e) {
    ctx.envoiFinal = /injoignable|fetch failed|ECONN|timeout/i.test(e.message)
    throw e
  }
  const post = data?.createPost?.post
  if (!post) throw new Error(`Buffer refuse le post : ${data?.createPost?.message ?? 'réponse vide'}`)
  return { idPost: post.id, hebergement: PAR_R2 ? cleFichier : cleFichier.replace(/\.[^./]+$/, '.mp4'), hebergeur: PAR_R2 ? 'r2' : 'supabase' }
}

// La miniature. Buffer refuse une image de miniature (les réseaux n'en acceptent pas par son API) et ne laisse
// choisir qu'une image de la vidéo, sur Instagram et TikTok. Alors la couverture du dossier de publication
// (couverture.jpg à côté de la vidéo) devient la toute première image (une image, 1/30 s) d'une copie,
// video-miniature.mp4, et thumbnailOffset 0 la choisit. L'original n'est jamais touché ; YouTube Shorts, qui choisit
// lui-même sa miniature, garde la vidéo telle quelle.
const AVEC_MINIATURE = new Set(['instagram', 'tiktok'])
const dateDe = (f) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0
export async function videoAvecCouverture(video, couverture) {
  const sortie = path.join(path.dirname(video), `${path.basename(video, path.extname(video))}-miniature.mp4`)
  if (dateDe(sortie) >= Math.max(dateDe(video), dateDe(couverture))) return sortie
  const { stdout } = await executer('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'json', video])
  const flux = JSON.parse(stdout).streams?.[0]
  if (!flux?.width) throw new Error('vidéo illisible (ffprobe)')
  const [n, d] = String(flux.r_frame_rate || '30/1').split('/').map(Number)
  const ips = n && d ? n / d : 30
  const { stdout: audio } = await executer('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', video])
  const avecSon = Boolean(audio.trim())
  const tmp = `${sortie}.${process.pid}.tmp.mp4`
  const filtre = `[0:v]scale=${flux.width}:${flux.height}:force_original_aspect_ratio=increase,crop=${flux.width}:${flux.height},setsar=1,fps=${ips},format=yuv420p,trim=end_frame=1[c];` +
    `[1:v]setsar=1,fps=${ips},format=yuv420p[v];[c][v]concat=n=2:v=1:a=0[sv]` + (avecSon ? `;[1:a]adelay=${Math.round(1000 / ips)}:all=1[sa]` : '')
  try {
    await executer('ffmpeg', ['-y', '-loop', '1', '-t', String(2 / ips), '-i', couverture, '-i', video, '-filter_complex', filtre, '-map', '[sv]',
      ...(avecSon ? ['-map', '[sa]', '-c:a', 'aac', '-b:a', '192k'] : []),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmp], { maxBuffer: 1 << 26 })
    await fsp.rename(tmp, sortie)
  } finally {
    await fsp.rm(tmp, { force: true })
  }
  return sortie
}
async function videoPourBuffer(ctx) {
  if (!ctx.couverture || !AVEC_MINIATURE.has(ctx.plateforme)) return { fichier: ctx.video, offset: 1000 }
  try {
    return { fichier: await videoAvecCouverture(ctx.video, ctx.couverture), offset: 0 }
  } catch (e) {
    dire(`  avertissement : miniature non posée (${e.message.split('\n')[0].slice(0, 160)}), Buffer prendra une image de la vidéo`)
    return { fichier: ctx.video, offset: 1000 }
  }
}
const actifVideo = (url, offset) => ({ video: { url, metadata: { thumbnailOffset: offset } } })

function metadataBuffer(ctx) {
  // Catégorie YouTube : YOUTUBE_CATEGORIE dans .env (22 « Personnes et blogs » par défaut ; 27 Éducation, 28 Science et
  // technologie, 24 Divertissement, 26 Vie pratique et style…).
  const categorie = String(ENV.YOUTUBE_CATEGORIE || '22')
  const metadata = {
    instagram: { instagram: { type: 'reel', shouldShareToFeed: true } },
    tiktok: { tiktok: { isAiGenerated: false } },
    'youtube-shorts': { youtube: { title: String(ctx.titre).replace(/[<>]/g, '').slice(0, 100), categoryId: categorie, privacy: 'public', madeForKids: false } },
  }[ctx.plateforme]
  return metadata ? { metadata } : {}
}

// ---------- Carrousels d'images (Instagram, TikTok) ----------
// L'API Buffer (schéma GraphQL relu le 01/12/2026) : `assets` est une liste ordonnée, une entrée { image: { url } } par
// image, dans l'ordre d'affichage ; l'URL doit rester publique jusqu'à la sortie du post (Buffer la télécharge à
// l'heure dite). Instagram : metadata.instagram.type « post » (un post de plusieurs images est un carrousel ; Buffer
// refuse « carousel », qu'aucun post ne porte). TikTok : post photo, metadata.tiktok.title (facultatif) ; aucun réglage
// de musique ni de son dans l'API (pas d'auto_add_music) : les photos partent sans musique.
export const MAX_IMAGES = 10 // Buffer : 10 images par post TikTok ; Instagram : 10 par carrousel (API de Meta)
export const EXT_IMAGES = /\.(jpe?g|png|webp)$/i
export const RESEAUX_CARROUSEL = new Set(['instagram', 'tiktok'])
const TEXTE_MAX_PHOTOS = { instagram: 2196, tiktok: 4000 } // limites de Buffer pour un post sans vidéo
const TITRE_MAX_TIKTOK = 90 // titre d'un post photo TikTok
const OCTETS_MAX_IMAGE = { instagram: 8 * 1024 * 1024, tiktok: 20 * 1024 * 1024 }

// Ce qu'il faut changer à une image pour qu'un réseau l'accepte (rien = elle part telle quelle).
// Instagram : JPEG, proportions entre 4:5 et 1,91:1 (une image 9:16 est posée sur un fond flou 1080x1350, jamais
// recadrée), 8 Mo au plus. TikTok : JPEG (Buffer convertit aussi le PNG, on le fait nous-mêmes), 1080x1920 au plus.
export function regleImage(plateforme, { largeur, hauteur, codec, octets = 0, alpha = false }) {
  const raisons = []
  let cadre = null // { l, h, fond: true } : l'image entière posée sur un fond flou de cette taille
  let reduire = null // { l, h } : réduite pour tenir dans cette boîte
  if (plateforme === 'instagram') {
    const r = largeur / hauteur
    if (r < 0.8 - 0.005) cadre = { l: 1080, h: 1350 }
    else if (r > 1.91 + 0.005) cadre = { l: 1080, h: 566 }
    if (cadre) raisons.push(`${largeur}x${hauteur} hors des proportions d’Instagram (4:5 à 1,91:1) : posée entière sur un fond flou ${cadre.l}x${cadre.h}`)
  } else if (plateforme === 'tiktok') {
    const [l, h] = largeur <= hauteur ? [1080, 1920] : [1920, 1080]
    if (largeur > l || hauteur > h) {
      reduire = { l, h }
      raisons.push(`${largeur}x${hauteur} plus grande que ${l}x${h} : réduite`)
    }
  }
  if (codec !== 'mjpeg') raisons.push(`${String(codec || 'image').toUpperCase()} converti en JPEG`)
  if (alpha) raisons.push('transparence posée sur du blanc')
  if (octets > (OCTETS_MAX_IMAGE[plateforme] ?? Infinity)) raisons.push(`plus de ${OCTETS_MAX_IMAGE[plateforme] / 1048576} Mo : réencodée`)
  return { reencoder: raisons.length > 0, cadre, reduire, raisons }
}

async function sonderImage(fichier) {
  const { stdout } = await executer('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,codec_name,pix_fmt', '-of', 'json', fichier])
  const s = JSON.parse(stdout).streams?.[0]
  if (!s?.width) throw new Error(`image illisible (ffprobe) : ${path.basename(fichier)}`)
  return { largeur: s.width, hauteur: s.height, codec: s.codec_name, alpha: /^(rgba|bgra|argb|abgr|ya|yuva|gbrap|pal8)/.test(s.pix_fmt ?? ''), octets: (await fsp.stat(fichier)).size }
}
export async function regleDe(fichier, plateforme) {
  return regleImage(plateforme, await sonderImage(fichier))
}

// La copie aux normes du réseau, dans un dossier temporaire (l'original n'est jamais touché).
export async function imagePourReseau(fichier, plateforme) {
  const infos = await sonderImage(fichier)
  const regle = regleImage(plateforme, infos)
  if (!regle.reencoder) return { fichier, temporaire: false, raisons: [] }
  const dossier = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermes-image-'))
  const sortie = path.join(dossier, `${path.basename(fichier, path.extname(fichier))}.jpg`)
  const graphe = []
  let src = '[0:v]'
  if (infos.alpha) {
    graphe.push(`color=c=white:s=${infos.largeur}x${infos.hauteur}[blanc];[blanc][0:v]overlay=shortest=1[plat]`)
    src = '[plat]'
  }
  if (regle.cadre) {
    const { l, h } = regle.cadre
    graphe.push(`${src}split=2[a][b];[a]scale=${l}:${h}:force_original_aspect_ratio=increase,crop=${l}:${h},boxblur=30:3[fond];[b]scale=${l}:${h}:force_original_aspect_ratio=decrease[img];[fond][img]overlay=(main_w-overlay_w)/2:(main_h-overlay_h)/2,format=yuvj420p[out]`)
  } else if (regle.reduire) {
    graphe.push(`${src}scale=${regle.reduire.l}:${regle.reduire.h}:force_original_aspect_ratio=decrease,format=yuvj420p[out]`)
  } else graphe.push(`${src}format=yuvj420p[out]`)
  try {
    await executer('ffmpeg', ['-v', 'error', '-y', '-i', fichier, '-filter_complex', graphe.join(';'), '-map', '[out]', '-frames:v', '1', '-update', '1', '-q:v', '2', sortie], { maxBuffer: 1 << 26 })
  } catch (e) {
    await fsp.rm(dossier, { recursive: true, force: true })
    throw new Error(`image ${path.basename(fichier)} : mise aux normes impossible (${String(e.message).split('\n')[0].slice(0, 160)})`)
  }
  return { fichier: sortie, temporaire: true, dossier, raisons: regle.raisons }
}

// Les images d'une cible et leur clé dans le bucket : réseau, rang et empreinte du contenu. Une image changée sur le
// disque change de clé, ce qui suffit au recalage pour savoir qu'il faut la renvoyer à Buffer.
export async function imagesPourBuffer(ctx) {
  const out = []
  for (const [i, fichier] of ctx.images.entries()) {
    const empreinte = createHash('sha1').update(await fsp.readFile(fichier)).digest('hex').slice(0, 12)
    out.push({ fichier, cle: `${ctx.projet ?? 'sans-projet'}/${ctx.id}/${ctx.plateforme}/${String(i + 1).padStart(2, '0')}-${empreinte}.jpg` })
  }
  return out
}
async function deposerImage(fichier, cle, plateforme) {
  const copie = await imagePourReseau(fichier, plateforme)
  if (copie.raisons.length) dire(`  image ${path.basename(fichier)} : ${copie.raisons.join(', ')}`)
  try {
    return await deposerPassage(copie.fichier, cle, 'image/jpeg')
  } finally {
    if (copie.temporaire) await fsp.rm(copie.dossier, { recursive: true, force: true })
  }
}

// Le contenu d'un post carrousel : légende, images dans l'ordre, réglages du réseau.
export function contenuCarrousel(ctx, urls) {
  const titre = String(ctx.titrePhoto ?? '').replace(/\s+/g, ' ').trim().slice(0, TITRE_MAX_TIKTOK)
  const metadata = ctx.plateforme === 'instagram'
    ? { instagram: { type: 'post', shouldShareToFeed: true } }
    : titre ? { tiktok: { title: titre } } : null
  return { text: ctx.legende.slice(0, TEXTE_MAX_PHOTOS[ctx.plateforme] ?? 2200), assets: urls.map((url) => ({ image: { url } })), ...(metadata ? { metadata } : {}) }
}
// L'entrée complète de createPost (quand = null : partager maintenant).
export function entreeCarrousel(ctx, urls, quand) {
  return { channelId: ctx.canalBuffer, schedulingType: 'automatic', mode: quand ? 'customScheduled' : 'shareNow', ...(quand ? { dueAt: quand } : {}), ...contenuCarrousel(ctx, urls) }
}
const MUTATION_CREER = `mutation($input: CreatePostInput!) { createPost(input: $input) {
        ... on PostActionSuccess { post { id status dueAt } }
        ... on MutationError { message }
      } }`
const erreurReseau = (e) => /injoignable|fetch failed|ECONN|timeout/i.test(e.message)

// Partager maintenant (créneau arrivé sans programmation préalable) : les images passent par le bucket.
async function publierCarrouselBuffer(ctx) {
  const images = await imagesPourBuffer(ctx)
  const deposees = []
  const retirer = () => Promise.all(deposees.map((c) => retirerPassage(c).catch(() => {})))
  const urls = []
  try {
    for (const im of images) {
      urls.push(await deposerImage(im.fichier, im.cle, ctx.plateforme))
      deposees.push(im.cle)
    }
  } catch (e) {
    await retirer()
    throw e
  }
  let data
  try {
    data = await bufferGraphql(MUTATION_CREER, { input: entreeCarrousel(ctx, urls, null) }, cleBufferDe(ctx.compte))
  } catch (e) {
    ctx.envoiFinal = erreurReseau(e)
    if (!ctx.envoiFinal) await retirer()
    throw e
  }
  const post = data?.createPost?.post
  if (!post) {
    await retirer()
    throw new Error(`Buffer refuse le carrousel : ${data?.createPost?.message ?? 'réponse vide'}`)
  }
  return { idPost: post.id, lien: null, via: 'buffer', hebergements: images.map((i) => i.cle), hebergeur: PAR_R2 ? 'r2' : 'supabase' }
}

async function programmerCarrouselBuffer(ctx, quand, depots) {
  const images = await imagesPourBuffer(ctx)
  const urls = []
  for (const im of images) urls.push(await deposerUneFois(depots, im.fichier, im.cle, (f, c) => deposerImage(f, c, ctx.plateforme)))
  let data
  try {
    data = await bufferGraphql(MUTATION_CREER, { input: entreeCarrousel(ctx, urls, quand) }, cleBufferDe(ctx.compte))
  } catch (e) {
    ctx.envoiFinal = erreurReseau(e)
    throw e
  }
  const post = data?.createPost?.post
  if (!post) throw new Error(`Buffer refuse le carrousel : ${data?.createPost?.message ?? 'réponse vide'}`)
  return { idPost: post.id, hebergements: images.map((i) => i.cle), hebergeur: PAR_R2 ? 'r2' : 'supabase' }
}

// Programmé, puis déplacé dans le Planning ou images changées sur le disque : le post suit dans Buffer. Seules les
// images nouvelles repassent par le bucket ; celles qui ne servent plus en sortent.
async function recalerCarrousel(entrees, x, post, depots, ctx) {
  const anciennes = Array.isArray(x.c.hebergements) ? x.c.hebergements : []
  const images = ctx?.images ? await imagesPourBuffer(ctx) : null
  const voulues = images?.map((i) => i.cle) ?? null
  const changerImages = Boolean(voulues) && voulues.join('|') !== anciennes.join('|')
  const changerHeure = Date.parse(x.pub.quand) !== Date.parse(x.c.dueAt ?? post?.dueAt ?? '')
  if (!changerHeure && !changerImages) return
  if (!images) throw new Error('impossible de relire les images du carrousel pour mettre le post à jour dans Buffer')
  const urls = []
  for (const im of images) urls.push(anciennes.includes(im.cle) ? urlPassage(im.cle) : await deposerUneFois(depots, im.fichier, im.cle, (f, c) => deposerImage(f, c, ctx.plateforme)))
  const i = { id: x.c.idPost, dueAt: x.pub.quand, mode: 'customScheduled', schedulingType: 'automatic', ...contenuCarrousel(ctx, urls) }
  const data = await bufferGraphql(
    `mutation($i: EditPostInput!) { editPost(input: $i) { ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }`,
    { i },
    cleBufferDe(x.compte),
  )
  if (!data?.editPost?.post) throw new Error(`Buffer refuse la modification du carrousel : ${data?.editPost?.message ?? 'réponse vide'}`)
  const ancien = { ...x.c }
  await majEntree(x, { dueAt: x.pub.quand, erreur: null, ...(changerImages ? { hebergements: voulues } : {}) })
  if (changerImages) await libererPassage(entrees, { ...x, c: ancien })
  const nouvelles = voulues.filter((c) => !anciennes.includes(c)).length
  dire(`${x.pub.titre} (${x.plateforme}) mise à jour dans Buffer : ${[changerHeure ? x.pub.quand : null, changerImages ? `carrousel de ${voulues.length} images (${nouvelles} nouvelle${nouvelles > 1 ? 's' : ''})` : null].filter(Boolean).join(', ')}`)
}

// Essai à blanc : la requête qui partirait, avec les adresses que les images auraient dans le bucket (rien n'y est déposé).
const urlEssai = (cle) => (PAR_R2 || ENV.SUPABASE_URL ? urlPassage(cle) : `<passage>/${cle}`)
async function apercuCarrousel(ctx, quand, nom) {
  const images = await imagesPourBuffer(ctx)
  dire(`[essai] ${quand ? 'Programmerait dans Buffer' : 'Publierait par Buffer'} ${nom} : carrousel de ${images.length} image${images.length > 1 ? 's' : ''}, légende ${ctx.legende.length} caractères`)
  for (const [n, im] of images.entries()) {
    const regle = await regleDe(im.fichier, ctx.plateforme).catch((e) => ({ raisons: [`illisible : ${e.message}`] }))
    dire(`[essai]   ${n + 1}. ${path.relative(RACINE, im.fichier)}${regle.raisons.length ? ` (${regle.raisons.join(', ')})` : ''}`)
  }
  dire(`[essai]   createPost ${JSON.stringify(entreeCarrousel(ctx, images.map((i) => urlEssai(i.cle)), quand))}`)
}

// Une copie de passage ne part du bucket que quand plus aucun réseau ne l'attend. Une vidéo a une copie
// (`hebergement`), un carrousel une par image (`hebergements`).
const clesDe = (c) => (Array.isArray(c.hebergements) ? c.hebergements : c.hebergement ? [c.hebergement] : [])
const enAttenteDe = (y) => ['programme', 'en-cours'].includes(y.c.statut) || (y.c.statut === 'publie' && y.c.via === 'buffer' && !y.c.suiviFini)
async function libererPassage(entrees, x) {
  const retirer = x.c.hebergeur === 'supabase' ? retirerSupabase : (c) => retirerR2(ENV, c)
  for (const cle of clesDe(x.c)) {
    if (entrees.some((y) => y !== x && clesDe(y.c).includes(cle) && enAttenteDe(y))) continue
    await retirer(cle).catch((e) => dire('  avertissement :', e.message))
  }
}
async function majEntree(x, patch) {
  await majCible(x.pub.id, x.c.compte, patch)
  for (const [k, v] of Object.entries(patch)) {
    if (v == null) delete x.c[k]
    else x.c[k] = v
  }
}

// Une publication programmée que tu déplaces dans le Planning suit dans Buffer ; remise en banque, elle en sort.
// Une vidéo ou une couverture changée après la programmation part aussi dans Buffer.
async function recalerBuffer(entrees, x, post, depots) {
  const cle = cleBufferDe(x.compte)
  if (!x.pub.quand) {
    await bufferGraphql('mutation($i: DeletePostInput!) { deletePost(input: $i) { __typename } }', { i: { id: x.c.idPost } }, cle)
    const ancien = { ...x.c }
    await majEntree(x, { statut: 'a-publier', idPost: null, via: null, dueAt: null, programmeLe: null, hebergement: null, hebergements: null, hebergeur: null })
    await libererPassage(entrees, { ...x, c: ancien })
    dire(`${x.pub.titre} (${x.plateforme}) remise en banque : retirée de Buffer`)
    return
  }
  const ctx = await preparer(x).catch(() => null)
  if (ctx?.images || Array.isArray(x.c.hebergements)) return recalerCarrousel(entrees, x, post, depots, ctx?.images ? ctx : null)
  const video = ctx && x.c.hebergement ? await videoPourBuffer(ctx) : null
  const cleVoulue = video ? clePassage(ctx, video.fichier) : null
  const changerVideo = Boolean(cleVoulue) && cleVoulue !== x.c.hebergement
  const changerHeure = Date.parse(x.pub.quand) !== Date.parse(x.c.dueAt ?? post?.dueAt ?? '')
  if (!changerHeure && !changerVideo) return
  // Buffer valide le post entier à chaque modification (YouTube exige vidéo, titre et catégorie) : on renvoie tout.
  if (!ctx) throw new Error('impossible de relire le dossier de publication pour mettre le post à jour dans Buffer')
  const url = changerVideo ? await deposerUneFois(depots, video.fichier, cleVoulue) : urlPassage(x.c.hebergement)
  const i = {
    id: x.c.idPost, dueAt: x.pub.quand, mode: 'customScheduled', schedulingType: 'automatic', text: ctx.legende.slice(0, 2200),
    assets: [actifVideo(url, video?.offset ?? 1000)], ...metadataBuffer(ctx),
  }
  const data = await bufferGraphql(
    `mutation($i: EditPostInput!) { editPost(input: $i) { ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }`,
    { i },
    cle,
  )
  if (!data?.editPost?.post) throw new Error(`Buffer refuse la modification : ${data?.editPost?.message ?? 'réponse vide'}`)
  const ancien = { ...x.c }
  await majEntree(x, { dueAt: x.pub.quand, erreur: null, ...(changerVideo ? { hebergement: cleVoulue } : {}) })
  if (changerVideo) await libererPassage(entrees, { ...x, c: ancien })
  dire(`${x.pub.titre} (${x.plateforme}) mise à jour dans Buffer : ${[changerHeure ? x.pub.quand : null, changerVideo ? (video.offset === 0 ? 'vidéo avec sa miniature' : 'vidéo') : null].filter(Boolean).join(', ')}`)
}

// Posts confiés à Buffer : on relève le lien une fois envoyés, ou l'erreur, puis on retire la copie de passage.
async function suivreBuffer(entrees, maintenant) {
  const depots = new Map()
  const suivis = entrees.filter((x) => x.c.via === 'buffer' && ['publie', 'programme'].includes(x.c.statut) && !x.c.suiviFini && x.c.idPost)
  const erreurs = []
  for (const x of suivis) {
    if (limiteBuffer(x.compte)) continue
    const depuis = Math.max(Date.parse(x.c.publieLe ?? '') || 0, Date.parse(x.c.dueAt ?? '') || 0)
    let post = null
    if (maintenant - depuis <= SUIVI_BUFFER_MS) {
      try {
        // Pas encore son heure : le Planning suffit pour savoir s'il faut recaler (heure, banque, vidéo) ; on ne
        // relit le post chez Buffer que toutes les VERIF_BUFFER_MS.
        const avantHeure = x.c.statut === 'programme' && maintenant < depuis
        const verifie = Date.parse(x.c.verifieLe ?? x.c.programmeLe ?? '') || 0
        if (avantHeure && maintenant - verifie < VERIF_BUFFER_MS) {
          await recalerBuffer(entrees, x, null, depots)
          continue
        }
        // Passé son heure : à chaque passage la première heure, puis toutes les 30 minutes.
        if (!avantHeure && maintenant - depuis > 3600e3 && Math.floor(maintenant / 300e3) % 6 !== 0) continue
        post = (await bufferGraphql('query($id: PostId!) { post(input: { id: $id }) { status dueAt sentAt externalLink error { message } } }', { id: x.c.idPost }, cleBufferDe(x.compte))).post
        if (avantHeure) await majEntree(x, { verifieLe: new Date(maintenant).toISOString() })
        if (x.c.statut === 'programme' && ['scheduled', 'needs_approval', 'draft'].includes(post?.status)) await recalerBuffer(entrees, x, post, depots)
      } catch (e) {
        if (e.code === 'NOT_FOUND') {
          // Supprimé dans Buffer (à la main) : rien n'est parti par Hermes, on ne le reprogramme pas tout seul.
          const ancien = { ...x.c }
          const msg = 'Introuvable dans Buffer (supprimé dans Buffer ?) : rien n’est parti. Remets-la « à publier » pour la reprogrammer.'
          await majEntree(x, { statut: 'erreur', erreur: msg, idPost: null, via: null, hebergement: null, hebergements: null, hebergeur: null, suiviFini: true })
          await libererPassage(entrees, { ...x, c: ancien })
          dire(`${x.pub.titre} (${x.plateforme}) : ${msg}`)
          continue
        }
        dire('  avertissement suivi Buffer :', e.message)
        continue
      }
      if (!['sent', 'error'].includes(post?.status)) continue
    }
    const sortie = { hebergement: null, hebergements: null, hebergeur: null, suiviFini: true }
    const ancien = { ...x.c }
    if (post?.status === 'error') {
      const msg = masquer(`Buffer n'a pas pu publier : ${post.error?.message ?? 'erreur inconnue'}`).slice(0, 300)
      erreurs.push(`${x.pub.titre} (${x.plateforme}) : ${msg}`)
      await majEntree(x, { statut: 'erreur', erreur: msg, ...sortie })
    } else {
      await majEntree(x, { statut: 'publie', lien: post?.externalLink ?? null, ...(ancien.statut === 'programme' ? { publieLe: post?.sentAt ?? ancien.dueAt } : {}), ...sortie })
      if (post?.externalLink) dire(`Buffer a publié ${x.pub.titre} (${x.plateforme}) : ${post.externalLink}`)
    }
    await libererPassage(entrees, { ...x, c: ancien })
  }
  return erreurs
}

// ---------- Collecte ----------
// Une ligne par cible : la publication, le compte « marque:plateforme », et l'instant prévu.
async function collecter() {
  const marques = (await lireJSON(path.join(DONNEES, 'comptes.json'), { marques: [] })).marques ?? []
  const out = []
  let noms = []
  try {
    noms = (await fsp.readdir(PUBLICATIONS)).filter((n) => /^[a-z0-9][a-z0-9-]*\.json$/.test(n))
  } catch {
    /* pas encore de publications */
  }
  for (const n of noms) {
    const pub = await lireJSON(path.join(PUBLICATIONS, n), null).catch((e) => (dire('avertissement :', e.message), null))
    if (!pub?.id || !Array.isArray(pub.cibles)) continue
    for (const c of pub.cibles) {
      const [marque, plateforme] = String(c?.compte ?? '').split(':')
      if (!marque || !plateforme) continue
      out.push({ pub, c, compte: marque, plateforme, t: pub.quand ? Date.parse(pub.quand) : null })
    }
  }
  return { marques, entrees: out }
}

// Fichiers d'une cible (chemins relatifs à contenu/) : vidéo (ou images d'un carrousel), légende, titre, couverture.
async function preparer(x) {
  const dans = (rel) => {
    const p = path.resolve(CONTENU, String(rel))
    if (!p.startsWith(CONTENU + path.sep)) throw new Error(`Chemin hors du contenu : ${rel}`)
    return p
  }
  // Carrousel : `fichiers`, la liste ordonnée des images (relatives à contenu/), à la place de `fichier`.
  if (Array.isArray(x.c.fichiers) && x.c.fichiers.length) {
    const rels = x.c.fichiers.map(String)
    if (!RESEAUX_CARROUSEL.has(x.plateforme)) throw new Error(`Carrousel : seulement Instagram et TikTok, pas ${x.plateforme}`)
    if (rels.length > MAX_IMAGES) throw new Error(`Carrousel de ${rels.length} images : Buffer en accepte ${MAX_IMAGES} au plus par post`)
    const images = rels.map((rel, i) => {
      if (!EXT_IMAGES.test(rel)) throw new Error(`Image ${i + 1} du carrousel : ${rel} n’est ni un JPEG, ni un PNG, ni un WebP`)
      const p = dans(rel)
      if (!fs.existsSync(p)) throw new Error(`Image introuvable : ${rel}`)
      return p
    })
    const legende = x.c.legende ? (await fsp.readFile(dans(x.c.legende), 'utf8').catch(() => '')).trim() : ''
    // Titre d'un post photo TikTok : celui du plan, sinon titre.txt à côté de la légende (jamais le titre interne du projet).
    const pres = x.c.legende ? path.dirname(dans(x.c.legende)) : path.dirname(images[0])
    const titreTxt = (await fsp.readFile(path.join(pres, 'titre.txt'), 'utf8').catch(() => '')).trim()
    return {
      id: x.pub.id, compte: x.compte, plateforme: x.plateforme, video: null, images, legende, titre: x.c.titre || titreTxt || x.pub.titre || x.pub.id,
      titrePhoto: x.c.titre || titreTxt || null, couverture: null, canalBuffer: x.canalBuffer ?? null, projet: /^[a-z0-9][a-z0-9-]*$/.test(x.pub.projet ?? '') ? x.pub.projet : null,
    }
  }
  if (!x.c.fichier) throw new Error('Pas de fichier vidéo pour ce compte : envoie le dossier de publication du projet au Planning')
  const video = dans(x.c.fichier)
  if (!fs.existsSync(video)) throw new Error(`Vidéo introuvable : ${x.c.fichier}`)
  const legende = x.c.legende ? (await fsp.readFile(dans(x.c.legende), 'utf8').catch(() => '')).trim() : ''
  const titreTxt = (await fsp.readFile(path.join(path.dirname(video), 'titre.txt'), 'utf8').catch(() => '')).trim()
  const couverture = ['couverture.jpg', 'couverture.png', 'miniature.jpg', 'miniature.png'].map((n) => path.join(path.dirname(video), n)).find((p) => fs.existsSync(p)) ?? null
  return { id: x.pub.id, compte: x.compte, plateforme: x.plateforme, video, legende, titre: x.c.titre || titreTxt || x.pub.titre || x.pub.id, couverture, canalBuffer: x.canalBuffer ?? null, projet: /^[a-z0-9][a-z0-9-]*$/.test(x.pub.projet ?? '') ? x.pub.projet : null }
}

// ---------- Passage ----------
async function prendreVerrou() {
  const p = path.join(JOBS, 'publieur.lock')
  await fsp.mkdir(JOBS, { recursive: true })
  for (let essai = 0; essai < 2; essai++) {
    try {
      const fd = fs.openSync(p, 'wx')
      fs.writeSync(fd, `${process.pid} ${new Date().toISOString()}\n`)
      fs.closeSync(fd)
      const liberer = () => fs.rmSync(p, { force: true })
      process.on('exit', liberer)
      for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130))
      return liberer
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const age = Date.now() - fs.statSync(p).mtimeMs
      if (age < VERROU_PERIME_MS) return null
      fs.rmSync(p, { force: true }) // verrou laissé par un passage planté
    }
  }
  return null
}
// Un long passage (plusieurs vidéos envoyées au bucket) rafraîchit son verrou pour qu'on ne le croie pas planté.
function rafraichirVerrou() {
  const maintenant = new Date()
  try {
    fs.utimesSync(path.join(JOBS, 'publieur.lock'), maintenant, maintenant)
  } catch {
    /* pas de verrou en mode essai */
  }
}


async function principal() {
  const liberer = ESSAI ? () => {} : await prendreVerrou()
  if (!liberer) {
    dire('Un autre passage du publieur est en cours : rien à faire.')
    return
  }
  const maintenant = Date.now()
  const { marques, entrees } = await collecter()
  await chargerLimitesBuffer(marques)
  const alertes = []
  const erreurs = ESSAI ? [] : await suivreBuffer(entrees, maintenant)
  let publies = 0
  const nomDe = (x) => `${x.pub.titre} (${x.plateforme}, ${x.compte}${x.pub.quand ? `, prévu ${x.pub.quand}` : ', en banque'})`

  // Ce qui manque pour que chaque compte parte tout seul, dit une fois au début (en essai, ou quand rien n'est branché).
  const etatsComptes = marques.flatMap((m) => (m.comptes ?? []).map((c) => ({ nom: `${m.nom ?? m.id} ${c.plateforme}`, raison: obstacle(marques, m.id, c.plateforme) })))
  if (ESSAI || (etatsComptes.length && etatsComptes.every((e) => e.raison))) {
    if (!etatsComptes.length) dire(`${ESSAI ? '[essai] ' : ''}Aucun compte dans donnees/comptes.json : ajoute ta marque et ses réseaux dans Hermes.`)
    for (const e of etatsComptes) dire(`${ESSAI ? '[essai] ' : ''}${e.nom} : ${e.raison ?? 'branché, part tout seul par Buffer'}`)
  }

  // Cible restée « en-cours » (passage coupé) : on ne la reposte jamais sans que tu vérifies.
  for (const x of entrees.filter((x) => x.c.statut === 'en-cours' && maintenant - Date.parse(x.c.enCoursDepuis ?? 0) > EN_COURS_PERIME_MS)) {
    const msg = 'Publication interrompue : vérifie sur le réseau, puis remets « à publier » si rien n’est sorti.'
    erreurs.push(`${nomDe(x)} : ${msg}`)
    if (!ESSAI) await majCible(x.pub.id, x.c.compte, { statut: 'erreur', erreur: msg, enCoursDepuis: null })
    x.c.statut = 'erreur'
  }

  let aPoster
  if (forcee) {
    const [id, marque, plateforme] = forcee.split(':')
    const x = entrees.find((y) => y.pub.id === id && y.c.compte === `${marque}:${plateforme}`)
    if (!x) throw new Error(`Cible introuvable : ${forcee}`)
    if (['publie', 'en-cours'].includes(x.c.statut)) {
      dire(`${forcee} est déjà ${x.c.statut === 'publie' ? 'publiée' : 'en cours'} : jamais de doublon.`)
      aPoster = []
    } else aPoster = [x]
  } else {
    // Seuls les comptes branchés partent seuls ; les autres restent à poster à la main.
    const dues = entrees.filter((x) => x.c.statut === 'a-publier' && x.t != null && x.t <= maintenant && !obstacle(marques, x.compte, x.plateforme))
    for (const x of dues.filter((x) => maintenant - x.t > FENETRE_MS)) alertes.push(`${nomDe(x)} a raté son créneau de plus de 6 h : replanifie-la`)
    aPoster = dues.filter((x) => maintenant - x.t <= FENETRE_MS).sort((a, b) => a.t - b.t)
  }

  if (!aPoster.length) dire(ESSAI ? '[essai] Rien à publier maintenant.' : 'Rien à publier maintenant.')
  for (const x of aPoster) {
    const nom = nomDe(x)
    const raison = obstacle(marques, x.compte, x.plateforme)
    if (raison) {
      alertes.push(`${nom} ignorée : ${raison}`)
      dire(`${ESSAI ? '[essai] ' : ''}Ignorée ${nom} : ${raison}`)
      continue
    }
    let ctx
    const parBuffer = voie(marques, x.compte, x.plateforme) === 'buffer'
    if (parBuffer && limiteBuffer(x.compte)) {
      alertes.push(`${nom} attend : ${limiteBuffer(x.compte).message}`)
      dire(`${ESSAI ? '[essai] ' : ''}Attend ${nom} : ${limiteBuffer(x.compte).message}`)
      continue
    }
    if (parBuffer) x.canalBuffer = compteDe(marques, x.compte, x.plateforme).buffer.canal
    try {
      ctx = await preparer(x)
      if (ctx.images && !parBuffer) throw new Error('Carrousel : il ne part que par Buffer, et ce compte n’a pas de canal Buffer')
    } catch (e) {
      erreurs.push(`${nom} : ${e.message}`)
      dire(`${ESSAI ? '[essai] ' : ''}Impossible ${nom} : ${e.message}`)
      if (!ESSAI) await majCible(x.pub.id, x.c.compte, { statut: 'erreur', erreur: masquer(e.message).slice(0, 300) })
      continue
    }
    if (ESSAI) {
      if (ctx.images) await apercuCarrousel(ctx, null, nom)
      else dire(`[essai] Publierait${parBuffer ? ' par Buffer' : ''} ${nom} : ${path.relative(RACINE, ctx.video)}, légende ${ctx.legende.length} caractères${ctx.couverture ? ', avec couverture' : ''}`)
      continue
    }
    const tentatives = (x.c.tentatives ?? 0) + 1
    await majCible(x.pub.id, x.c.compte, { statut: 'en-cours', enCoursDepuis: new Date().toISOString(), tentatives, erreur: null })
    dire(`Publication ${nom}, tentative ${tentatives}…`)
    try {
      const r = await publierBuffer(ctx)
      await majCible(x.pub.id, x.c.compte, { statut: 'publie', idPost: r.idPost ?? null, lien: r.lien ?? null, publieLe: new Date().toISOString(), enCoursDepuis: null, erreur: null, via: r.via ?? null, hebergement: r.hebergement ?? null, hebergements: r.hebergements ?? null, hebergeur: r.hebergeur ?? null })
      publies++
      dire(`  ${r.via === 'buffer' ? 'confiée à Buffer' : 'publiée'}${r.lien ? ` : ${r.lien}` : ''}`)
    } catch (e) {
      const msg = masquer(e.message).slice(0, 300)
      if (e.limite) {
        // Limite d'API : rien n'est parti, la tentative ne compte pas.
        await majCible(x.pub.id, x.c.compte, { statut: 'a-publier', tentatives: tentatives - 1, erreur: msg, enCoursDepuis: null })
        alertes.push(`${nom} attend : ${msg}`)
        dire(`  ${msg} : nouvel essai quand la limite se lève`)
        continue
      }
      // Échec après l'envoi final : le post est peut-être sorti, on ne retente pas tout seul.
      const definitif = ctx.envoiFinal || tentatives >= MAX_TENTATIVES
      const texte = ctx.envoiFinal ? `${msg} (état incertain : vérifie sur le réseau avant de remettre à publier)` : msg
      await majCible(x.pub.id, x.c.compte, { statut: definitif ? 'erreur' : 'a-publier', erreur: texte, enCoursDepuis: null })
      erreurs.push(`${nom} : ${texte}`)
      dire(`  échec : ${texte}${definitif ? '' : ` (nouvel essai au prochain passage, ${tentatives}/${MAX_TENTATIVES})`}`)
    }
  }

  // Les publications des 7 prochains jours sur un compte Buffer y sont programmées tout de suite : elles se voient
  // dans le calendrier de Buffer et partent à l'heure même si le PC est éteint. Le suivi relève ensuite le lien.
  const aProgrammer = forcee ? [] : entrees
    .filter((x) => x.c.statut === 'a-publier' && x.t != null && x.t - maintenant > MARGE_BUFFER_MS && x.t - maintenant <= AVANCE_BUFFER_MS
      && voie(marques, x.compte, x.plateforme) === 'buffer' && !obstacle(marques, x.compte, x.plateforme))
    .sort((a, b) => a.t - b.t)
  const depots = new Map()
  const traitees = new Set()
  let programmes = 0
  for (const x of aProgrammer) {
    if (!traitees.has(x.pub.id) && traitees.size >= MAX_PROGRAMMATIONS) break
    const nom = nomDe(x)
    // Limite d'API atteinte sur ce compte : on ne dépose même pas la vidéo, la programmation attend.
    if (limiteBuffer(x.compte)) {
      dire(`${ESSAI ? '[essai] ' : ''}Programmation reportée ${nom} : ${limiteBuffer(x.compte).message}`)
      if (!ESSAI && x.c.erreur !== limiteBuffer(x.compte).message) await majEntree(x, { erreur: limiteBuffer(x.compte).message })
      continue
    }
    traitees.add(x.pub.id)
    x.canalBuffer = compteDe(marques, x.compte, x.plateforme).buffer.canal
    let ctx
    try {
      ctx = await preparer(x)
    } catch (e) {
      erreurs.push(`${nom} : ${e.message}`)
      dire(`${ESSAI ? '[essai] ' : ''}Impossible ${nom} : ${e.message}`)
      if (!ESSAI) await majCible(x.pub.id, x.c.compte, { statut: 'erreur', erreur: masquer(e.message).slice(0, 300) })
      continue
    }
    if (ESSAI) {
      if (ctx.images) await apercuCarrousel(ctx, x.pub.quand, nom)
      else dire(`[essai] Programmerait dans Buffer ${nom} : ${path.relative(RACINE, ctx.video)}, légende ${ctx.legende.length} caractères`)
      continue
    }
    const tentatives = (x.c.tentatives ?? 0) + 1
    await majEntree(x, { statut: 'en-cours', enCoursDepuis: new Date().toISOString(), tentatives, erreur: null })
    dire(`Programmation dans Buffer ${nom}, tentative ${tentatives}…`)
    try {
      const r = await programmerBuffer(ctx, x.pub.quand, depots)
      await majEntree(x, { statut: 'programme', idPost: r.idPost, via: 'buffer', hebergement: r.hebergement ?? null, hebergements: r.hebergements ?? null, hebergeur: r.hebergeur, dueAt: x.pub.quand, programmeLe: new Date().toISOString(), enCoursDepuis: null, erreur: null })
      programmes++
      dire(r.hebergements ? `  carrousel de ${r.hebergements.length} images programmé dans Buffer` : '  programmée dans Buffer')
      rafraichirVerrou()
    } catch (e) {
      const msg = masquer(e.message).slice(0, 300)
      // Limite d'API, ou file de Buffer pleine (« Scheduled posts limit reached » : 10 posts programmés par canal
      // sur l'offre gratuite) : rien n'est parti, la tentative ne compte pas, la place se libère à la sortie d'un post.
      if (e.limite || /scheduled posts limit reached/i.test(msg)) {
        await majEntree(x, { statut: 'a-publier', tentatives: tentatives - 1, erreur: msg, enCoursDepuis: null })
        dire(`  ${msg} : nouvel essai quand la limite se lève`)
        continue
      }
      const definitif = ctx.envoiFinal || tentatives >= MAX_TENTATIVES
      const texte = ctx.envoiFinal ? `${msg} (état incertain : regarde dans Buffer avant de remettre à publier)` : msg
      await majEntree(x, { statut: definitif ? 'erreur' : 'a-publier', erreur: texte, enCoursDepuis: null })
      erreurs.push(`${nom} : ${texte}`)
      dire(`  échec : ${texte}${definitif ? '' : ` (nouvel essai au prochain passage, ${tentatives}/${MAX_TENTATIVES})`}`)
    }
  }
  // Une copie déposée pour une programmation qui a échoué partout ne reste pas dans le bucket.
  if (!ESSAI && depots.size) {
    const toutes = (await collecter()).entrees
    for (const cle of depots.keys()) {
      if (toutes.some((y) => clesDe(y.c).includes(cle) && enAttenteDe(y))) continue
      await retirerPassage(cle).catch((e) => dire('  avertissement :', e.message))
    }
  }

  // État pour le Planning et « Automatisations ».
  const apres = ESSAI ? entrees : (await collecter()).entrees
  const automatiques = apres.filter((x) => !obstacle(marques, x.compte, x.plateforme))
  const enAttente = automatiques.filter((x) => x.c.statut === 'a-publier' && x.t != null && x.t > maintenant - FENETRE_MS)
  const prochaine = enAttente.filter((x) => x.t > maintenant).sort((a, b) => a.t - b.t)[0]
  const branches = new Set(marques.flatMap((m) => (m.comptes ?? []).filter((c) => !obstacle(marques, m.id, c.plateforme)).map((c) => `${m.id}:${c.plateforme}`))).size
  const job = {
    id: 'publieur',
    nom: 'Publieur',
    compte: 'tous',
    plateforme: 'instagram, tiktok, youtube-shorts',
    declencheur: 'toutes les 5 min',
    // Aucun compte branché : rien ne peut partir seul, le publieur est « à l'arrêt » plutôt qu'« OK ».
    sante: erreurs.length ? 'erreur' : alertes.length ? 'alerte' : branches ? 'ok' : 'inactif',
    dernierPassage: new Date().toISOString(),
    metriques: [
      { label: 'Publiés', valeur: apres.filter((x) => x.c.statut === 'publie' && x.c.idPost).length },
      { label: 'Programmés dans Buffer', valeur: apres.filter((x) => x.c.statut === 'programme').length },
      { label: 'En attente', valeur: enAttente.length },
      { label: 'Erreurs', valeur: apres.filter((x) => x.c.statut === 'erreur').length },
      { label: 'Comptes branchés', valeur: branches },
    ],
    ...(erreurs[0] || alertes[0] ? { derniereErreur: masquer(erreurs[0] ?? alertes[0]).slice(0, 400) } : {}),
    ...(!branches && !erreurs.length && !alertes.length ? { derniereErreur: 'Aucun compte branché : mets BUFFER_API_KEY et l’hébergement (R2 ou Supabase) dans .env, puis lance node outils/buffer.mjs canaux --ecrire.' } : {}),
    ...(alertes.length + erreurs.length > 1 ? { messages: [...erreurs, ...alertes].map((m) => masquer(m).slice(0, 300)).slice(0, 20) } : {}),
    ...(prochaine ? { prochaine: { publication: prochaine.pub.id, compte: prochaine.c.compte, quand: prochaine.pub.quand } } : {}),
    ...(publies ? { publiesCePassage: publies } : {}),
    ...(programmes ? { programmesCePassage: programmes } : {}),
  }
  if (ESSAI) {
    dire(`[essai] Santé : ${job.sante}${job.derniereErreur ? ` (${job.derniereErreur})` : ''}. Rien n’a été écrit.`)
  } else {
    await ecrireJSON(path.join(JOBS, 'publieur.json'), job)
    dire(`Santé : ${job.sante}. ${job.metriques.map((m) => `${m.label} ${m.valeur}`).join(', ')}.`)
  }
  liberer()
}

// Lancé directement (pas importé par un test) : on publie.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch(async (e) => {
    const msg = masquer(e.message)
    console.error(`Publieur : ${msg}`)
    if (!ESSAI) {
      await ecrireJSON(path.join(JOBS, 'publieur.json'), {
        id: 'publieur', nom: 'Publieur', compte: 'tous', plateforme: 'instagram, tiktok, youtube-shorts', declencheur: 'toutes les 5 min',
        sante: 'erreur', dernierPassage: new Date().toISOString(), metriques: [], derniereErreur: msg.slice(0, 400),
      }).catch(() => {})
    }
    process.exit(1)
  })
}
