#!/usr/bin/env node
// Classe les vidéos de veille encore inconnues : sujet (un des sujets de ta niche, ou « autre ») et fraîcheur
// (intemporelle ou datée).
//   node outils/moteurs/classer_veille.mjs [--reseau tiktok|instagram|youtube] [--max 400] [--essai]
// Lit donnees/veille/<réseau>/publications.json (et fouille.json, les reels trouvés en fouillant), range chaque vidéo
// sous la marque du compte qui l'a publiée (champ `marque` de comptes.json), et demande le classement à Claude Opus
// effort medium (`claude -p --model opus --effort medium`, sur ton abonnement, jamais par une clé API) par paquets de
// 200 légendes, avec les sujets de la niche de cette marque (contenu/poles.json : niche.sujets, niche.motsCles,
// niche.description). Le résultat va dans analyses.json (`{ maj, videos: { id: { sujet, intemporel, raison } } }`), que
// les relevés ne réécrivent jamais. Une ligne de réponse illisible est ignorée : la vidéo sera reproposée au passage
// suivant. Une marque dont la niche n'a pas encore de sujets se classe dans les sujets génériques (SUJETS_GENERIQUES).
// La tâche « veille » (veille.mjs) l'appelle après chaque relevé. HERMES_CLAUDE_CMD remplace la commande (tests).
// --essai : montre ce qui serait envoyé, sans appeler Claude ni rien écrire.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { dossierDonnees, ecrireJSON, lireJSON, lireMarques, marqueDe, options } from './veille_commun.mjs'

const RACINE = path.resolve(import.meta.dirname, '..', '..')
export const RESEAUX = ['tiktok', 'instagram', 'youtube']
const PAQUET = 200
export const COMMANDE_CLAUDE = 'claude -p --model opus --effort medium'
const DELAI_CLAUDE = 15 * 60_000
export const AUTRE = 'autre'
// Un sujet est un id court sans accent (même règle que ID_SUJET de server/profils.mjs).
const SUJET_VALIDE = /^[a-z0-9][a-z0-9-]{0,29}$/
// Tant qu'une niche n'a pas de sujets, ses vidéos se classent dans ces sujets génériques (même liste que
// SUJETS_GENERIQUES de server/reseaux.mjs, qui sert aussi au classement de secours par mots-clés).
export const SUJETS_GENERIQUES = ['ia', 'tech', 'business', 'argent', 'productivite', 'sport', 'sante', 'cuisine', 'beaute', 'mode', 'voyage', 'psychologie', 'couple', 'education', 'divertissement', AUTRE]

// Les sujets d'une niche, plus « autre » ; sans sujet valide, les sujets génériques.
export function sujetsDe(niche) {
  const propres = [...new Set((niche?.sujets ?? []).filter((s) => typeof s === 'string' && SUJET_VALIDE.test(s) && s !== AUTRE))]
  return propres.length ? [...propres, AUTRE] : [...SUJETS_GENERIQUES]
}

// La consigne envoyée à Claude pour une marque : ses sujets (avec leurs mots-clés comme repères) et la règle de fraîcheur.
export function consignes(marque) {
  const niche = marque?.niche ?? {}
  const sujets = sujetsDe(niche).filter((s) => s !== AUTRE)
  const lignes = sujets.map((s) => {
    const mots = (niche.motsCles?.[s] ?? []).slice(0, 15)
    return `- ${s}${mots.length ? ` : par exemple ${mots.join(', ')}` : ''}`
  })
  return `Tu classes des vidéos d'inspiration pour un créateur de contenu francophone.
Sa marque : ${marque?.nom ?? 'sa marque'}.${niche.description ? `\nSa niche : ${niche.description.replace(/\s+/g, ' ').slice(0, 600)}` : ''}
Pour CHAQUE vidéo de la liste (aucune oubliée, aucun id modifié), réponds par une ligne, au format exact :
id<TAB>sujet<TAB>intemporel<TAB>raison
Rien d'autre : pas d'en-tête, pas de phrase, pas de bloc de code.

sujet, un seul parmi (écrit exactement comme ici) :
${lignes.join('\n')}
- ${AUTRE} : rien de ce qui précède ou impossible à dire
Choisis le sujet le plus proche de ce que la vidéo montre vraiment, pas de son décor.

intemporel : 1 si la vidéo peut être refaite aujourd'hui et marcherait encore dans 6 mois ; 0 si elle est datée (actualité, annonce ou sortie d'un produit, « vient de sortir », « nouveau », loi ou vote, événement, tendance de la semaine, date précise). Dans le doute, 1.
raison : vide si intemporel = 1, sinon 3 à 8 mots qui disent pourquoi elle est datée. Jamais de tiret cadratin ni demi-cadratin.`
}

const ligne = (p) => [p.id, `@${p.compte}`, `${p.duree ?? '?'}s`, String(p.date ?? '').slice(0, 10), String(p.legende ?? '').replace(/\s+/g, ' ').slice(0, 220)].join('\t')

export function aClasser(publications, analyses) {
  const connues = analyses?.videos ?? {}
  return publications.filter((p) => p.id && !connues[p.id])
}

// Ne garde que les lignes valides dont l'id a bien été demandé et dont le sujet est permis (`sujets` ; sans liste,
// tout sujet bien formé).
export function lireReponse(texte, ids, sujets = null) {
  const attendus = new Set(ids)
  const permis = sujets ? new Set(sujets) : null
  const videos = {}
  for (const brute of String(texte).split(/\r?\n/)) {
    const [id, sujetBrut = '', intemporel, raison = ''] = brute.trim().split('\t')
    const sujet = sujetBrut.trim()
    if (!attendus.has(id) || !(permis ? permis.has(sujet) : SUJET_VALIDE.test(sujet)) || !['0', '1'].includes(intemporel)) continue
    videos[id] = { sujet, intemporel: intemporel === '1', raison: intemporel === '0' ? raison.replace(/[–—]/g, ',').trim() || null : null }
  }
  return videos
}

function demanderAClaude(texte) {
  return new Promise((ok, ko) => {
    // Tout le texte passe par l'entrée standard : la ligne de commande reste fixe, sans rien à échapper.
    const enfant = spawn(process.env.HERMES_CLAUDE_CMD || COMMANDE_CLAUDE, { cwd: RACINE, shell: true, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let sortie = ''
    let erreurs = ''
    // Une session qui ne rend jamais la main ne bloque pas la tâche planifiée.
    const delai = setTimeout(() => enfant.kill(), DELAI_CLAUDE)
    enfant.stdout.on('data', (d) => (sortie += d))
    enfant.stderr.on('data', (d) => (erreurs += d))
    enfant.on('error', (e) => {
      clearTimeout(delai)
      ko(e)
    })
    enfant.on('close', (code) => {
      clearTimeout(delai)
      code === 0 ? ok(sortie) : ko(new Error(`claude -p a échoué (${code ?? 'arrêté'}) : ${erreurs.slice(0, 300)}`))
    })
    enfant.stdin.end(texte)
  })
}

async function classerReseau(reseau, o, journal = console.log) {
  const dossier = path.join(dossierDonnees(), 'veille', reseau)
  const suivies = (await lireJSON(path.join(dossier, 'publications.json'), null))?.publications ?? []
  // Les reels trouvés en fouillant (veille_instagram_navigateur.mjs) se classent de la même façon.
  const ids = new Set(suivies.map((p) => p?.id))
  const fouille = ((await lireJSON(path.join(dossier, 'fouille.json'), null))?.videos ?? []).filter((v) => v?.id && !ids.has(v.id))
  const pubs = [...suivies, ...fouille]
  if (!pubs.length) return 0
  const fichier = path.join(dossier, 'analyses.json')
  const analyses = (await lireJSON(fichier, null)) ?? { videos: {} }
  // Les plus récentes d'abord : ce sont elles que tu regardes.
  const restantes = aClasser(pubs, analyses).sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''))).slice(0, Number(o.max) || 400)
  if (!restantes.length) {
    journal(`${reseau} : rien de nouveau à classer`)
    return 0
  }
  const marques = await lireMarques()
  if (!marques.length) throw new Error('aucune marque lisible dans contenu/poles.json')
  const comptes = (await lireJSON(path.join(dossier, 'comptes.json'), null))?.comptes ?? []
  const marqueDuCompte = new Map(comptes.filter((c) => typeof c?.handle === 'string').map((c) => [c.handle, marqueDe(c, marques)]))
  // Une vidéo suivie prend la marque de son compte ; une vidéo de la fouille, la première marque qui l'a trouvée.
  const marqueDeVideo = (p) => (Array.isArray(p.profils) && p.profils.length && !marqueDuCompte.has(p.compte) ? p.profils[0] : marqueDuCompte.get(p.compte)) ?? marques[0].id
  const parMarque = new Map()
  for (const p of restantes) {
    const id = marqueDeVideo(p)
    if (!parMarque.has(id)) parMarque.set(id, [])
    parMarque.get(id).push(p)
  }
  let ajoutees = 0
  for (const [id, videos] of parMarque) {
    const marque = marques.find((m) => m.id === id) ?? { id, nom: id, niche: { sujets: [], motsCles: {}, description: '' } }
    const sujets = sujetsDe(marque.niche)
    if (!(marque.niche?.sujets ?? []).some((s) => s !== AUTRE && sujets.includes(s))) {
      journal(`${reseau}, ${marque.nom} : ta niche n'a pas encore de sujets (page Réglages ou /niche), classement dans les sujets génériques`)
    }
    const notes = comptes.filter((c) => videos.some((p) => p.compte === c.handle)).map((c) => `@${c.handle} : ${String(c.note ?? '').replace(/\s+/g, ' ').slice(0, 140)}`)
    for (let i = 0; i < videos.length; i += PAQUET) {
      const paquet = videos.slice(i, i + PAQUET)
      const texte = `${consignes(marque)}\n\nLes comptes (contexte quand la légende n'est que des hashtags) :\n${notes.join('\n') || '(aucune note)'}\n\nLes vidéos (id, compte, durée, date, légende) :\n${paquet.map(ligne).join('\n')}\n`
      if (o.essai) {
        journal(`${reseau}, ${marque.nom} : paquet de ${paquet.length} vidéos, sujets ${sujets.join(', ')}, ${texte.length} caractères (essai, rien n'est envoyé)`)
        continue
      }
      const lues = lireReponse(await demanderAClaude(texte), paquet.map((p) => p.id), sujets)
      // Relu juste avant d'écrire : un autre classement a pu passer entre-temps.
      const actuel = (await lireJSON(fichier, null)) ?? { videos: {} }
      await ecrireJSON(fichier, { ...actuel, maj: new Date().toISOString(), videos: { ...actuel.videos, ...lues } })
      ajoutees += Object.keys(lues).length
      journal(`${reseau}, ${marque.nom} : ${Object.keys(lues).length} sur ${paquet.length} vidéos classées`)
    }
  }
  return ajoutees
}

// Classe les réseaux demandés l'un après l'autre ; un réseau en échec n'empêche pas les autres.
// Rend { classees: { réseau: n }, erreurs: [message] }.
export async function classer({ reseaux = RESEAUX, max, essai = false, journal = console.log } = {}) {
  if (reseaux.some((r) => !RESEAUX.includes(r))) throw new Error(`Réseau inconnu : ${reseaux.join(', ')}`)
  const classees = {}
  const erreurs = []
  for (const r of reseaux) {
    try {
      classees[r] = await classerReseau(r, { max, essai }, journal)
    } catch (e) {
      classees[r] = 0
      erreurs.push(`${r} : ${e.message}`)
      journal(`${r} : classement impossible, ${e.message}`)
    }
  }
  return { classees, erreurs }
}

async function principal() {
  const o = options(process.argv.slice(2))
  const reseaux = o.reseau && o.reseau !== true ? [o.reseau] : RESEAUX
  const { erreurs } = await classer({ reseaux, max: o.max, essai: !!o.essai })
  if (erreurs.length) throw new Error(erreurs.join(' ; '))
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
