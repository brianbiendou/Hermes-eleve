// Relevé à la demande (bouton « Actualiser » de Réseaux > profil > réseau) : la veille gratuite d'un seul réseau pour un
// seul profil, lancée en arrière-plan, que l'interface suit du début à la fin.
//   node outils/moteurs/veille.mjs --reseau <réseau> --pole <profil> --force
// Jamais treg (l'option payante -Treg de l'installeur) : veille.mjs ne passe que par yt-dlp, le Chrome de Hermes et la
// Graph API. L'interface donne un réseau et un profil (une marque de contenu/poles.json), validés ici : la commande ne
// vient jamais d'elle.
// État : donnees/releves/<réseau>.json ; journal (la sortie de veille.mjs) : donnees/releves/<réseau>.log. Un dossier à
// part de donnees/travaux/, dont server/travaux.mjs lit et conclut tous les états (ceux de Claude).
// Un petit lanceur détaché (ce fichier, voir en bas) garde le relevé en vie si Hermes redémarre, puis conclut l'état avec
// un résumé lisible tiré du job donnees/automatisations/jobs/veille.json que veille.mjs écrit en finissant.
// Un seul relevé à la fois par réseau : une seconde demande pendant qu'il tourne rend celui qui tourne.
import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { mkdir, open, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { dossierDonnees, ecrireJSON, lireJSON } from './donnees.mjs'
import { ID_PROFIL, profilExiste } from './profils.mjs'

const RACINE = path.resolve(import.meta.dirname, '..')
export const RESEAUX_RELEVE = ['instagram', 'tiktok', 'youtube']
const NOMS = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube' }
// Le mot qui désigne une publication, comme dans l'interface (NOM_PUBLICATION).
const MOTS = { instagram: ['nouveau reel', 'nouveaux reels'], tiktok: ['nouvelle vidéo', 'nouvelles vidéos'], youtube: ['nouvelle vidéo', 'nouvelles vidéos'] }
// La connexion que veille.mjs demande quand le Chrome de Hermes n'a pas de session (YouTube n'en a pas besoin).
export const CONNEXIONS = {
  tiktok: 'node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com',
  instagram: 'node outils/visuels/capture_web.mjs --connexion https://www.instagram.com',
}
// Un lanceur qui n'a jamais noté son pid, et le plafond d'un relevé (un pid repris par un autre processus ne garde pas
// un relevé « en cours » pour toujours).
const DEMARRAGE = 60_000
const DUREE_MAX = 3 * 3600_000

const erreur = (message, status) => Object.assign(new Error(message), { status })
const script = () => process.env.HERMES_VEILLE_SCRIPT || path.join(RACINE, 'outils', 'moteurs', 'veille.mjs')
const fichierEtat = (p) => ['releves', `${p}.json`]
const fichierJournal = (p) => path.join(dossierDonnees(), 'releves', `${p}.log`)
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

function valider(plateforme) {
  if (!RESEAUX_RELEVE.includes(plateforme)) throw erreur('Réseau inconnu', 404)
}
// Un profil connu : son id passe tel quel dans les arguments de veille.mjs, il doit donc être propre et exister.
const profilValide = async (marque) => typeof marque === 'string' && ID_PROFIL.test(marque) && (await profilExiste(marque))

// La seule commande possible : ce réseau, ce profil, et --force (le bouton veut un relevé maintenant, même récent).
export const argumentsReleve = (plateforme, marque) => ['--reseau', plateforme, '--pole', marque, '--force']

function enVie(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

// Parti sans conclure : le lanceur et la veille sont morts (PC éteint, processus tué), le lanceur n'a jamais démarré,
// ou le relevé dépasse de loin ce qu'il dure d'habitude.
function perdu(e, maintenant = Date.now()) {
  if (e?.statut !== 'en-cours') return false
  const depuis = maintenant - Date.parse(e.debut)
  if (!(depuis <= DUREE_MAX)) return true
  if (!e.pid && !e.pidVeille) return depuis > DEMARRAGE
  return !enVie(e.pid) && !enVie(e.pidVeille)
}

// Ce qui part vers l'écran : jamais de tiret long, jamais un jeton ou une clé glissés dans un message.
export function propre(texte, max = 400) {
  const t = String(texte ?? '')
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/((?:access_)?token|key|secret|signature|sig|password|motdepasse)=([^&\s"']+)/gi, '$1=…')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '…')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

// Un verrou par réseau (un fichier créé en exclusif) : deux clics au même instant ne lancent jamais deux relevés.
async function avecVerrou(plateforme, f) {
  const dossier = path.join(dossierDonnees(), 'releves')
  await mkdir(dossier, { recursive: true })
  const verrou = path.join(dossier, `.verrou-${plateforme}`)
  for (let essai = 0; ; essai++) {
    try {
      await (await open(verrou, 'wx')).close()
      break
    } catch (e) {
      if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e
      const age = await stat(verrou).then((s) => Date.now() - s.mtimeMs, () => 0)
      if (age > 20_000) await rm(verrou, { force: true })
      else if (essai > 400) throw erreur('Le relevé est occupé : réessaie dans un instant', 503)
      else await pause(25)
    }
  }
  try {
    return await f()
  } finally {
    await rm(verrou, { force: true }).catch(() => {})
  }
}

// La fin du journal : les dernières lignes écrites par veille.mjs.
async function finDuJournal(plateforme, octets = 64_000) {
  try {
    const f = await open(fichierJournal(plateforme), 'r')
    try {
      const { size } = await f.stat()
      const longueur = Math.min(size, octets)
      const tampon = Buffer.alloc(longueur)
      await f.read(tampon, 0, longueur, size - longueur)
      return tampon.toString('utf8').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim())
    } finally {
      await f.close()
    }
  } catch {
    return []
  }
}

// Le premier nombre d'une métrique (« 3 », « 3, 2 » : nouvelles, classées).
const premierNombre = (v) => {
  const m = String(v ?? '').match(/\d+/)
  return m ? Number(m[0]) : null
}

// Le bilan d'un relevé fini, pour l'interface : une issue (ok, alerte, connexion, vide, erreur) et une phrase à afficher.
export async function resumer(plateforme, etat, code) {
  const nom = NOMS[plateforme]
  const lignes = await finDuJournal(plateforme)
  const lu = await lireJSON(['automatisations', 'jobs', 'veille.json'], null)
  // Seulement le job que ce relevé vient d'écrire (une seconde de marge pour les horloges arrondies).
  const job = lu && Date.parse(lu.dernierPassage) >= Date.parse(etat.debut) - 1000 && lu.bilans?.[plateforme] ? lu : null
  // Sans job (veille.mjs arrêté avant la fin), le bilan se lit dans le journal : « => alerte : 0/25 comptes listés… ».
  const ligneBilan = [...lignes].reverse().map((l) => l.match(/^\s*=>\s*([a-z]+)\s*:\s*(.+)$/)).find(Boolean)
  const bilan = job?.bilans?.[plateforme] ?? (ligneBilan ? { etat: ligneBilan[1], texte: ligneBilan[2] } : null)
  const commandeLue = [...lignes].reverse().map((l) => l.match(/connecte-toi une fois\s*:\s*(node outils\/visuels\/capture_web\.mjs --connexion https:\/\/www\.(?:tiktok|instagram)\.com)/)).find(Boolean)?.[1] ?? null
  const connexion = typeof bilan?.connexion === 'string' ? bilan.connexion : commandeLue ? 'requise' : null
  const commande = ['requise', 'captcha'].includes(connexion) ? (commandeLue ?? CONNEXIONS[plateforme] ?? null) : null
  const nouveaux = job ? premierNombre(job.metriques?.find((m) => /^Nouvelles/.test(String(m?.label)))?.valeur) : null
  // Les messages de ce réseau, sans le nom du réseau devant (« TikTok : … » devient « … »).
  const prefixe = new RegExp(`^${nom}(?:, [a-z]+)? : `)
  const erreurs = (Array.isArray(job?.messages) ? job.messages : job?.derniereErreur ? [job.derniereErreur] : [])
    .map(String).filter((m) => prefixe.test(m)).map((m) => propre(m.replace(prefixe, ''), 300)).slice(0, 5)
  const detail = bilan?.texte ? propre(bilan.texte, 200) : null
  const [un, des] = MOTS[plateforme]
  const aucun = plateforme === 'instagram' ? 'aucun nouveau reel' : 'aucune nouvelle vidéo'
  const neuf = nouveaux === null ? null : nouveaux > 0 ? `${nouveaux} ${nouveaux > 1 ? des : un}` : aucun

  let issue
  let texte
  if (!bilan) {
    issue = 'erreur'
    const derniere = [...lignes].reverse().find((l) => /^\[veille\]|erreur|error/i.test(l)) ?? lignes.at(-1)
    texte = code == null
      ? `Le relevé ${nom} s’est arrêté sans finir (Hermes ou le PC a coupé). Relance-le.`
      : `Le relevé ${nom} a échoué${derniere ? ` : ${propre(derniere.replace(/^\[veille\]\s*/, ''), 240)}` : ` (code ${code})`}.`
  } else if (connexion === 'captcha') {
    issue = 'connexion'
    texte = `${nom} a demandé une vérification : le relevé s’est arrêté net${detail ? ` (${detail})` : ''}. Ouvre-le une fois à la main avec ${commande}, puis relance.`
  } else if (connexion === 'requise' && commande) {
    issue = 'connexion'
    texte = `${nom} attend ta connexion : sans session dans le Chrome de Hermes, pas de ${plateforme === 'instagram' ? 'nouveaux reels' : 'nouvelles vidéos'}${detail ? ` (${detail})` : ''}. Connecte-toi une fois avec ${commande}, puis relance.`
  } else if (bilan.etat === 'vide') {
    issue = 'vide'
    texte = `Tu ne suis encore aucun compte ${nom} pour ce profil : ajoute-en dans Inspirations, puis relance.`
  } else if (bilan.etat === 'erreur' || bilan.etat === 'inactif') {
    issue = 'erreur'
    texte = `Le relevé ${nom} n’a rien pu lire${erreurs[0] ? ` : ${erreurs[0]}` : detail ? ` (${detail})` : ''}.`
  } else if (bilan.etat === 'alerte') {
    issue = 'alerte'
    texte = `Relevé ${nom} fini avec des trous${neuf ? ` : ${neuf}` : ''}${detail ? ` (${detail})` : ''}.${erreurs[0] ? ` ${erreurs[0]}` : ''}`
  } else {
    issue = 'ok'
    texte = `Relevé ${nom} fini${neuf ? ` : ${neuf}` : ''}${detail ? ` (${detail})` : ''}.`
  }
  return { issue, texte: propre(texte, 600), nouveaux, connexion, commande, bilan: detail, erreurs }
}

// Le relevé est fini (ou perdu) : l'état prend son bilan. Rien à faire s'il était déjà conclu.
async function conclure(plateforme, code) {
  const etat = await lireJSON(fichierEtat(plateforme), null)
  if (!etat || etat.statut !== 'en-cours') return
  const resume = await resumer(plateforme, etat, code)
  await ecrireJSON(fichierEtat(plateforme), {
    ...etat,
    statut: resume.issue === 'erreur' ? 'erreur' : 'fini',
    message: resume.texte,
    resume,
    code: code ?? null,
    fin: new Date().toISOString(),
  })
}

// Ce que l'interface reçoit : l'état sans les pid, et la dernière ligne du journal tant que ça tourne.
async function visible(etat, extra = {}) {
  const { pid: _pid, pidVeille: _pidVeille, ...reste } = etat
  const derniereLigne = etat.statut === 'en-cours' ? propre((await finDuJournal(etat.plateforme, 8_000)).at(-1) ?? '', 160) || null : null
  return { ...reste, derniereLigne, ...extra }
}

export async function lireReleve(plateforme) {
  valider(plateforme)
  let etat = await lireJSON(fichierEtat(plateforme), null)
  if (!etat || etat.plateforme !== plateforme) return { plateforme, statut: 'aucun', derniereLigne: null }
  if (perdu(etat)) {
    await avecVerrou(plateforme, () => conclure(plateforme, null)).catch(() => {})
    etat = (await lireJSON(fichierEtat(plateforme), null)) ?? etat
  }
  return visible(etat)
}

export async function lancerReleve(plateforme, marque) {
  valider(plateforme)
  if (!(await profilValide(marque))) throw erreur('Profil inconnu', 400)
  return avecVerrou(plateforme, async () => {
    const actuel = await lireJSON(fichierEtat(plateforme), null)
    if (actuel?.statut === 'en-cours' && !perdu(actuel)) return visible(actuel, { deja: true })
    if (actuel?.statut === 'en-cours') await conclure(plateforme, null)
    const maintenant = new Date().toISOString()
    const etat = {
      id: `releve-${plateforme}`, plateforme, marque, statut: 'en-cours',
      message: `Relevé ${NOMS[plateforme]} lancé`, resume: null, code: null,
      demandeLe: maintenant, debut: maintenant, fin: null, pid: null, pidVeille: null,
    }
    // Le journal du relevé d'avant part : la page ne montre jamais sa dernière ligne comme celle de celui-ci.
    await rm(fichierJournal(plateforme), { force: true }).catch(() => {})
    await ecrireJSON(fichierEtat(plateforme), etat)
    const lanceur = spawn(process.execPath, [import.meta.filename, plateforme], {
      cwd: RACINE, detached: true, windowsHide: true, stdio: 'ignore', env: process.env,
    })
    lanceur.on('error', () => {})
    lanceur.unref()
    return visible(etat, { deja: false })
  })
}

// Côté lanceur : relit l'état, revalide réseau et profil, lance veille.mjs (sans shell) et conclut à sa sortie.
async function executer(plateforme) {
  if (!RESEAUX_RELEVE.includes(plateforme)) return
  const etat = await lireJSON(fichierEtat(plateforme), null)
  if (etat?.statut !== 'en-cours' || etat.pid || !(await profilValide(etat.marque))) return
  const journal = openSync(fichierJournal(plateforme), 'w')
  const enfant = spawn(process.execPath, [script(), ...argumentsReleve(plateforme, etat.marque)], {
    cwd: RACINE, windowsHide: true, stdio: ['ignore', journal, journal], env: process.env,
  })
  closeSync(journal)
  // L'écoute part avant toute attente : une veille très courte ne finit jamais sans être vue.
  const sortie = new Promise((ok) => {
    enfant.on('exit', (c) => ok(typeof c === 'number' ? c : 1))
    enfant.on('error', () => ok(1))
  })
  await ecrireJSON(fichierEtat(plateforme), { ...etat, pid: process.pid, pidVeille: enfant.pid ?? null })
  const code = await sortie
  await avecVerrou(plateforme, () => conclure(plateforme, code))
}

// node server/releves.mjs <réseau> : le lanceur détaché d'un relevé.
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  executer(process.argv[2]).catch(() => process.exit(1))
}
