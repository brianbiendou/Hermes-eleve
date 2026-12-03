#!/usr/bin/env node
// Buffer (https://developers.buffer.com) : la voie de publication de Hermes.
//   node outils/buffer.mjs canaux [--marque <id>]                 liste les canaux connectés à ton compte Buffer
//   node outils/buffer.mjs canaux --ecrire [--marque <id>]        range leurs identifiants dans donnees/comptes.json
//   node outils/buffer.mjs canaux --ecrire --marque <id> --canal <id du canal>   choisit un canal précis
//   node outils/buffer.mjs post <id> [--marque <id>]              état d'un post envoyé (scheduled, sending, sent, error)
// La clé : BUFFER_API_KEY dans .env, pour toutes tes marques. Une marque qui a son propre compte Buffer prend
// BUFFER_<ID>_API_KEY (l'id de la marque en majuscules, tirets en « _ » : marque « ma-boutique » → BUFFER_MA_BOUTIQUE_API_KEY).
// Les clés sont lues dans .env, jamais affichées. Les identifiants de canal ne sont pas secrets.
// --ecrire associe chaque canal au compte de même réseau (Instagram, TikTok, YouTube Shorts) de ta marque. Quand il y a
// le choix (plusieurs canaux du même réseau, plusieurs marques sur la même clé), il ne devine pas : il dit quoi faire.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DONNEES = process.env.HERMES_DONNEES || path.join(RACINE, 'donnees')
// HERMES_BUFFER_API : un faux Buffer pour les tests.
const API = process.env.HERMES_BUFFER_API || 'https://api.buffer.com'
export const CLE_COMMUNE = 'BUFFER_API_KEY'
export const AIDE_CLE = `Crée ta clé dans Buffer (Réglages, onglet API), puis colle-la dans le fichier .env à la racine de Hermes :
  ${CLE_COMMUNE}=ta-cle
(copie .env.example en .env si tu ne l'as pas encore). Relance ensuite : node outils/buffer.mjs canaux --ecrire`

// .env de Hermes (HERMES_ENV pour les tests), complété par les variables d'environnement.
export function lireEnv() {
  const env = {}
  try {
    for (const ligne of fs.readFileSync(process.env.HERMES_ENV || path.join(RACINE, '.env'), 'utf8').split(/\r?\n/)) {
      const m = ligne.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/)
      if (m && !ligne.trim().startsWith('#')) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2')
    }
  } catch {
    /* pas de .env */
  }
  return { ...env, ...process.env }
}

const suffixe = (marque) => String(marque).toUpperCase().replace(/[^A-Z0-9]+/g, '_')
// Le nom de la clé d'une marque : la sienne si elle existe, sinon la clé commune.
export function nomCleBuffer(marque, env = lireEnv()) {
  const propre = marque ? `BUFFER_${suffixe(marque)}_API_KEY` : null
  return propre && propre !== CLE_COMMUNE && env[propre] ? propre : CLE_COMMUNE
}
export const cleBuffer = (marque, env = lireEnv()) => env[nomCleBuffer(marque, env)] || null

// Une requête GraphQL ; une erreur GraphQL ou HTTP devient une exception lisible, sans la clé.
// Limite d'API atteinte (HTTP 429, RATE_LIMIT_EXCEEDED ; offre gratuite : 150 requêtes par 15 min, 600 par 24 h) :
// l'erreur porte `limite: true` et l'heure de reprise (en-tête retry-after).
export async function graphql(requete, variables = {}, jeton) {
  if (!jeton) throw Object.assign(new Error(`Buffer : clé absente (${CLE_COMMUNE} dans .env)`), { code: 'SANS_CLE' })
  let r
  try {
    r = await fetch(API, { method: 'POST', headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: requete, variables }) })
  } catch (e) {
    throw new Error(`Buffer : réseau injoignable (${e.cause?.code ?? e.message})`)
  }
  const texte = await r.text()
  let corps
  try {
    corps = JSON.parse(texte)
  } catch {
    throw new Error(`Buffer : HTTP ${r.status} ${texte.slice(0, 200)}`)
  }
  const premiere = corps.errors?.[0]
  if (r.status === 429 || premiere?.extensions?.code === 'RATE_LIMIT_EXCEEDED') {
    const attente = Number(r.headers.get('retry-after')) || 900
    const reprise = new Date(Date.now() + attente * 1000)
    const heure = reprise.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
    const e = new Error(`Buffer : limite d’API atteinte (fenêtre ${premiere?.extensions?.window ?? '15m'}), reprise vers ${heure}`)
    e.limite = true
    e.reprise = reprise.toISOString()
    throw e
  }
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error(`Buffer refuse la clé (HTTP ${r.status}) : vérifie-la dans .env`), { code: 'CLE_REFUSEE' })
  if (!r.ok || corps.errors?.length) {
    // `code` : NOT_FOUND pour un post supprimé dans Buffer.
    throw Object.assign(new Error(`Buffer : ${premiere?.message ?? `HTTP ${r.status}`}`), { code: premiere?.extensions?.code ?? null })
  }
  return corps.data
}

// Canal Buffer -> plateforme de Hermes. Buffer publie sur YouTube en Shorts.
export const PLATEFORME_DE = { instagram: 'instagram', tiktok: 'tiktok', youtube: 'youtube-shorts' }
const NOMS_RESEAUX = { instagram: 'Instagram', tiktok: 'TikTok', 'youtube-shorts': 'YouTube Shorts' }

export async function canaux(jeton) {
  const { account } = await graphql('query { account { organizations { id name } } }', {}, jeton)
  const out = []
  for (const o of account.organizations) {
    const { channels } = await graphql('query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name displayName service isDisconnected } }', { o: o.id }, jeton)
    for (const c of channels) out.push({ organisation: o.name, id: c.id, nom: c.displayName || c.name, service: c.service, deconnecte: c.isDisconnected })
  }
  return out
}

const simple = (t) => String(t ?? '').trim().replace(/^@/, '').toLowerCase()

// Le plan d'association, sans rien écrire : pour chaque compte des marques visées, le canal choisi ou ce qui manque.
//   marques   donnees/comptes.json `marques`
//   liste     canaux de la clé (canaux()), pour les marques qui partagent cette clé
//   visees    ids des marques à remplir (--marque, sinon toutes celles de la clé)
//   canal     id forcé (--canal) : le compte de son réseau dans la marque visée le prend
// Rend { choix: [{ marque, compte, canal }], messages: [texte] }.
export function associer({ marques, liste, visees, canal = null }) {
  const choix = []
  const messages = []
  const actifs = liste.filter((c) => PLATEFORME_DE[c.service] && !c.deconnecte)
  if (canal) {
    const c = liste.find((x) => x.id === canal)
    if (!c) return { choix, messages: [`Canal ${canal} introuvable dans ce compte Buffer (lance node outils/buffer.mjs canaux pour voir la liste).`] }
    const plateforme = PLATEFORME_DE[c.service]
    if (!plateforme) return { choix, messages: [`Le canal ${c.nom} est un canal ${c.service} : Hermes publie seulement sur Instagram, TikTok et YouTube Shorts.`] }
    if (visees.length !== 1) return { choix, messages: ['Avec --canal, précise aussi la marque : --marque <id>.'] }
    const m = marques.find((x) => x.id === visees[0])
    const compte = m?.comptes?.find((x) => x.plateforme === plateforme)
    if (!compte) return { choix, messages: [`La marque ${m?.nom ?? visees[0]} n'a pas de compte ${NOMS_RESEAUX[plateforme]} : ajoute-le dans Hermes, puis relance.`] }
    choix.push({ marque: m, compte, canal: c })
    return { choix, messages }
  }
  for (const plateforme of Object.values(PLATEFORME_DE)) {
    const candidats = actifs.filter((c) => PLATEFORME_DE[c.service] === plateforme)
    const demandeurs = visees.map((id) => marques.find((m) => m.id === id)).filter(Boolean)
      .map((m) => ({ marque: m, compte: m.comptes?.find((x) => x.plateforme === plateforme) })).filter((d) => d.compte)
    if (!demandeurs.length) {
      if (candidats.length) messages.push(`${NOMS_RESEAUX[plateforme]} : ${candidats.map((c) => c.nom).join(', ')} dans Buffer, mais aucune marque n'a de compte ${NOMS_RESEAUX[plateforme]} dans Hermes.`)
      continue
    }
    if (!candidats.length) {
      for (const d of demandeurs) if (!d.compte.buffer?.canal) messages.push(`${d.marque.nom} ${NOMS_RESEAUX[plateforme]} : aucun canal ${NOMS_RESEAUX[plateforme]} connecté dans ce compte Buffer (connecte-le dans Buffer, puis relance).`)
      continue
    }
    const pris = new Set()
    const restants = []
    for (const d of demandeurs) {
      // Déjà rangé et toujours là, ou un canal du même nom que le pseudo du compte : pas d'hésitation.
      const deja = candidats.find((c) => c.id === d.compte.buffer?.canal && !pris.has(c.id))
      const parNom = candidats.find((c) => !pris.has(c.id) && [d.compte.handle, d.compte.buffer?.nom].some((n) => n && simple(n) === simple(c.nom)))
      const c = deja ?? parNom
      if (c) {
        pris.add(c.id)
        choix.push({ marque: d.marque, compte: d.compte, canal: c })
      } else restants.push(d)
    }
    const libres = candidats.filter((c) => !pris.has(c.id))
    if (restants.length === 1 && libres.length === 1) {
      choix.push({ marque: restants[0].marque, compte: restants[0].compte, canal: libres[0] })
    } else if (restants.length && libres.length) {
      const qui = restants.map((d) => d.marque.id).join(', ')
      const options = libres.map((c) => `    ${c.nom.padEnd(28)} --canal ${c.id}`).join('\n')
      messages.push(`${NOMS_RESEAUX[plateforme]} : ${libres.length} canal(aux) possible(s) pour ${restants.length} marque(s) (${qui}), je ne choisis pas à ta place. Pour chaque marque, lance :\n  node outils/buffer.mjs canaux --ecrire --marque <id de la marque> --canal <id du canal>\n${options}\n  (ou mets le @ du compte dans le champ handle de la marque : le canal du même nom est pris tout seul)`)
    } else if (restants.length) {
      messages.push(`${NOMS_RESEAUX[plateforme]} : plus de canal libre pour ${restants.map((d) => d.marque.nom).join(', ')} (chaque canal ne sert qu'à une marque ; une marque avec son propre compte Buffer prend sa clé BUFFER_<ID>_API_KEY).`)
    }
  }
  return { choix, messages }
}

const argument = (nom) => (process.argv.includes(nom) ? process.argv[process.argv.indexOf(nom) + 1] : null)

async function principal() {
  const [commande, arg] = process.argv.slice(2)
  const env = lireEnv()
  const marqueDemandee = argument('--marque')
  if (commande === 'canaux') {
    const p = path.join(DONNEES, 'comptes.json')
    let comptes = { marques: [] }
    try {
      comptes = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
    } catch (e) {
      if (process.argv.includes('--ecrire')) throw new Error(`donnees/comptes.json illisible (${e.message})`)
    }
    const marques = Array.isArray(comptes.marques) ? comptes.marques : []
    if (marqueDemandee && !marques.some((m) => m.id === marqueDemandee)) throw new Error(`Marque inconnue : ${marqueDemandee} (marques : ${marques.map((m) => m.id).join(', ') || 'aucune'})`)
    const visees = marqueDemandee ? [marqueDemandee] : marques.map((m) => m.id)
    // Une liste de canaux par clé : les marques sans clé propre partagent BUFFER_API_KEY.
    const parCle = new Map()
    for (const id of visees.length ? visees : [null]) {
      const nom = nomCleBuffer(id, env)
      if (!parCle.has(nom)) parCle.set(nom, [])
      if (id) parCle.get(nom).push(id)
    }
    let aEcrire = false
    let manque = false
    for (const [nom, ids] of parCle) {
      const jeton = env[nom]
      if (!jeton) {
        manque = true
        console.log(`Pas de clé Buffer (${nom} absent de .env)${ids.length ? ` pour ${ids.join(', ')}` : ''}.\n${AIDE_CLE}`)
        continue
      }
      const liste = await canaux(jeton)
      console.log(`Compte Buffer de la clé ${nom}${ids.length ? ` (marque${ids.length > 1 ? 's' : ''} ${ids.join(', ')})` : ''} :`)
      if (!liste.length) console.log('  aucun canal : connecte Instagram, TikTok ou YouTube dans Buffer, puis relance.')
      for (const c of liste) console.log(`  ${c.service.padEnd(10)} ${c.nom.padEnd(28)} ${c.id}${c.deconnecte ? '  (déconnecté dans Buffer)' : ''}${PLATEFORME_DE[c.service] ? '' : '  (réseau que Hermes ne publie pas)'}`)
      if (!process.argv.includes('--ecrire')) continue
      if (!marques.length) {
        console.log('Aucune marque dans donnees/comptes.json : rien à ranger.')
        continue
      }
      const { choix, messages } = associer({ marques, liste, visees: ids, canal: argument('--canal') })
      for (const { marque, compte, canal } of choix) {
        const avant = compte.buffer?.canal
        compte.buffer = { ...(compte.buffer ?? {}), canal: canal.id, nom: canal.nom }
        aEcrire = true
        console.log(`→ ${marque.nom} ${NOMS_RESEAUX[compte.plateforme] ?? compte.plateforme} publiera par Buffer (${canal.nom})${avant === canal.id ? ', déjà rangé' : ''}`)
      }
      for (const m of messages) console.log(`! ${m}`)
    }
    if (aEcrire) {
      fs.writeFileSync(`${p}.tmp`, JSON.stringify(comptes, null, 2) + '\n')
      fs.renameSync(`${p}.tmp`, p)
      console.log('donnees/comptes.json mis à jour. Il faut aussi un hébergement de passage pour les vidéos (R2 ou Supabase, voir .env.example).')
    } else if (process.argv.includes('--ecrire') && !manque) console.log('Rien n’a changé dans donnees/comptes.json.')
    if (manque) process.exitCode = 1
    return
  }
  if (commande === 'post' && arg) {
    const jeton = cleBuffer(marqueDemandee, env)
    if (!jeton) {
      console.log(`Pas de clé Buffer.\n${AIDE_CLE}`)
      process.exitCode = 1
      return
    }
    const { post } = await graphql('query($id: PostId!) { post(input: { id: $id }) { id status dueAt sentAt externalLink error { message } } }', { id: arg }, jeton)
    console.log(JSON.stringify(post, null, 2))
    return
  }
  console.log('Usage : node outils/buffer.mjs canaux [--ecrire] [--marque <id>] [--canal <id>] | post <id> [--marque <id>]')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
