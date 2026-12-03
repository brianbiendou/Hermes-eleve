#!/usr/bin/env node
// Veille des inspirations (tâche « veille », chaque jour à 8 h et 17 h, heure de Paris) : relève les dernières vidéos
// des comptes que tu suis pour chaque marque (donnees/veille/<réseau>/comptes.json, champ `marque` = l'id de la marque
// dans contenu/poles.json), gratuitement, les fusionne sans perte dans publications.json, puis fait classer les
// nouvelles (sujet de ta niche, intemporelle ou datée) par Claude Opus, effort medium, sur ton abonnement
// (classer_veille.mjs).
//
//   node outils/moteurs/veille.mjs                          YouTube, TikTok, Instagram, puis le classement
//   node outils/moteurs/veille.mjs --reseau youtube,tiktok  seulement ces réseaux
//   node outils/moteurs/veille.mjs --pole <marque> --compte <pseudo> --limit 10
//   --sans-classement   relève sans appeler Claude
//   --sans-stats        sans le relevé public des stats de tes propres comptes (stats_publiques.mjs, enchaîné sinon)
//   --sans-navigateur   TikTok sans Chrome : seulement la mise à jour des vidéos déjà connues, par yt-dlp
//   --sans-fouille      Instagram : relève les comptes suivis sans les recherches de ta niche
//   --recherches 3 --max-pages 40 --vues-min 50000   Instagram : recherches par marque, plafond de pages, seuil de la fouille
//   --force             relève même un réseau relevé il y a moins de 90 minutes (sinon il est sauté : pas de doublon
//                       avec une passe lancée à la main)
//   --essai             sans réseau, sans Claude, sans rien écrire : dit ce qui serait relevé
//
// Sources, toutes gratuites :
//   YouTube    yt-dlp sur les onglets /shorts et /videos de chaque chaîne (veille_youtube.mjs)
//   TikTok     Chrome et le profil persistant donnees/navigateur/ : ouvre le profil, défile, lit les réponses item_list
//              du site (veille_tiktok_navigateur.mjs). Sans session TikTok, les vidéos connues sont remises à jour par
//              yt-dlp et le job demande la connexion : node outils/visuels/capture_web.mjs --connexion https://www.tiktok.com
//   Instagram  Chrome et le même profil persistant (veille_instagram_navigateur.mjs) : l'onglet Reels de chaque compte
//              suivi, puis la fouille (recherches tirées de ta niche : fouille.json, suggestions.json). Sans session
//              Instagram, rien n'est ouvert et le job demande la connexion :
//              node outils/visuels/capture_web.mjs --connexion https://www.instagram.com
// Un compte qui échoue ne bloque pas les autres, un réseau qui échoue ne bloque pas les autres.
// Écrit le job donnees/automatisations/jobs/veille.json (santé dans Hermes) ; le journal est la sortie standard
// (donnees/taches/veille.log quand c'est la tâche planifiée).
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { classer } from './classer_veille.mjs'
import { relever as releverStats } from './stats_publiques.mjs'
import { dossierDonnees, ecrireJob, ecrireReleve, lireJSON, lireMarques, marqueDe, options } from './veille_commun.mjs'
import { CONNEXION as CONNEXION_INSTAGRAM, MESSAGE_SANS_NICHE, choisirRecherches, comptesInstagram, fouillePrevue, listeRecherches, passeInstagram, reglesDe } from './veille_instagram_navigateur.mjs'
import { comptesTiktok, releverTiktok, CONNEXION as CONNEXION_TIKTOK } from './veille_tiktok_navigateur.mjs'
import { comptesYoutube, releverYoutube, urlChaine } from './veille_youtube.mjs'

export const RESEAUX = ['youtube', 'tiktok', 'instagram']
const NOMS = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram' }
const RECENT = 90 * 60_000
const GRAVITE = { ok: 0, vide: 0, saute: 0, inactif: 1, alerte: 2, erreur: 3 }
const CONNEXIONS = { tiktok: CONNEXION_TIKTOK, instagram: CONNEXION_INSTAGRAM }

const heure = () => new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' })
const journal = (m) => console.log(m)

const comptesDe = { youtube: comptesYoutube, tiktok: comptesTiktok, instagram: comptesInstagram }
const AJOUTER = 'aucun compte suivi : ajoute des comptes à suivre dans Hermes (Réseaux)'

// Un réseau : { etat, comptes, listes, rafraichis, nouveaux, texte, erreurs }.
async function releverReseau(reseau, o, maintenant, marques) {
  const comptes = await comptesDe[reseau](o)
  // Instagram fouille ta niche même sans compte suivi : c'est ce qui te propose des comptes à suivre.
  const fouille = reseau === 'instagram' ? await fouillePrevue(o) : null
  if (fouille?.sansRecherche.length) journal(`  ${fouille.sansRecherche.join(', ')} : ${MESSAGE_SANS_NICHE}`)
  if (!comptes.length && !fouille?.profils.length) return { etat: 'vide', comptes: 0, listes: 0, nouveaux: 0, texte: AJOUTER, erreurs: [] }
  const dossier = path.join(dossierDonnees(), 'veille', reseau)
  const precedent = await lireJSON(path.join(dossier, 'publications.json'), null)
  const depuis = precedent?.dernierScan ? maintenant - Date.parse(precedent.dernierScan) : Infinity
  // Un relevé complet récent (une passe à la main) : on ne refait pas le même travail.
  if (!o.force && !o.compte && !o.limit && depuis < RECENT) {
    return { etat: 'saute', comptes: comptes.length, listes: 0, nouveaux: 0, texte: `déjà relevé il y a ${Math.round(depuis / 60_000)} min`, erreurs: [] }
  }

  if (reseau === 'instagram') return releverInstagram(comptes, fouille, o, maintenant, marques)

  if (o.essai) {
    for (const c of comptes) {
      const ou = reseau === 'youtube' ? `${urlChaine(c.handle) ?? 'nom invalide'}/shorts et /videos` : `https://www.tiktok.com/@${c.handle}`
      journal(`  ${reseau} @${c.handle} (${marqueDe(c, marques)}) : ${ou}`)
    }
    return { etat: 'ok', comptes: comptes.length, listes: 0, nouveaux: 0, texte: `${comptes.length} compte(s) à relever (essai)`, erreurs: [] }
  }

  const connues = precedent?.publications ?? precedent?.reels ?? []
  const r = reseau === 'youtube'
    ? await releverYoutube({ comptes, limit: o.limit, connues, maintenant, journal })
    : await releverTiktok({ comptes, limit: o.limit, connues, maintenant, navigateur: !o['sans-navigateur'], journal })
  const rafraichis = r.rafraichis ?? new Set()
  if (!r.listes.size && !rafraichis.size) {
    return { etat: 'erreur', comptes: comptes.length, listes: 0, nouveaux: 0, texte: `0/${comptes.length} comptes`, erreurs: r.erreurs.map((e) => `${NOMS[reseau]} : ${e}`), connexion: r.connexion }
  }
  const fin = await ecrireReleve({
    reseau, releves: r.releves, listes: r.listes, rafraichis, abonnes: r.abonnes, noms: r.noms, erreurs: r.erreurs,
    source: reseau === 'youtube' ? 'yt-dlp' : 'navigateur (item_list) et yt-dlp', comptes: comptes.length, maintenant,
  })
  const complet = r.listes.size === comptes.length && !r.erreurs.length
  return {
    etat: complet ? 'ok' : 'alerte', comptes: comptes.length, listes: r.listes.size, rafraichis: rafraichis.size, nouveaux: fin.nouveaux,
    texte: `${r.listes.size}/${comptes.length} comptes listés${rafraichis.size ? `, ${rafraichis.size} remis à jour` : ''}, ${fin.nouveaux} nouvelle(s), ${fin.total} suivies`,
    erreurs: r.erreurs.map((e) => `${NOMS[reseau]} : ${e}`), connexion: r.connexion,
  }
}

// Instagram : le navigateur pour les comptes suivis, puis la fouille de ta niche. Sans session Instagram, le navigateur
// ne va pas sur le site : le bilan le dit.
async function releverInstagram(comptes, fouille, o, maintenant, marques) {
  const { profils, niches, perso } = fouille

  if (o.essai) {
    for (const c of comptes) journal(`  instagram @${c.handle} (${marqueDe(c, marques)}) : https://www.instagram.com/${c.handle}/reels/ (navigateur)`)
    const regles = reglesDe(o)
    const rotation = (await lireJSON(path.join(dossierDonnees(), 'veille', 'instagram', 'fouille.json'), null))?.rotation ?? {}
    for (const p of profils) journal(`  instagram fouille ${p} : ${choisirRecherches(listeRecherches(p, perso, niches[p]), rotation[p], regles.recherches).choisies.map((q) => `« ${q} »`).join(', ')}`)
    return { etat: 'ok', comptes: comptes.length, listes: 0, nouveaux: 0, texte: `${comptes.length} compte(s) à relever, ${profils.length} marque(s) à fouiller (essai)`, erreurs: [], fouille: profils.length > 0 }
  }

  const textes = []
  const r = await passeInstagram({ comptes, profils, niches, o, maintenant, journal })
  const connexion = r.connexion
  const listes = r.listes.size
  const nouveaux = (r.releve?.nouveaux ?? 0) + (r.ecrite?.nouvelles ?? 0)
  const erreurs = [...r.erreurs.map((e) => (e.startsWith('Instagram') ? e : `Instagram : ${e}`)), ...r.fouille.erreurs.map((e) => `Instagram, fouille : ${e}`)]
  if (comptes.length) textes.push(`${listes}/${comptes.length} comptes listés${r.releve ? `, ${r.releve.nouveaux} nouveau(x), ${r.releve.total} suivis` : ''}`)
  if (profils.length && connexion === 'ok') {
    // Un reel trouvé par deux recherches compte une fois.
    const gardees = new Set(r.fouille.trouvees.map((v) => v.id)).size
    textes.push(`fouille : ${r.fouille.requetes.length} recherche(s), ${gardees} reel(s) en français gardé(s)${r.ecrite ? `, ${r.ecrite.nouvelles} nouveau(x), ${r.ecrite.suggestions} compte(s) à proposer` : ''}`)
  }
  if (connexion === 'requise') textes.push('connexion Instagram requise')
  else if (connexion !== 'ok') textes.push(`navigateur arrêté (${connexion})`)
  const fouilleFaite = profils.length > 0 && connexion === 'ok'
  // Pas de session : en attente d'une connexion, pas une panne.
  const etat = !listes && !fouilleFaite
    ? (connexion === 'requise' ? 'inactif' : 'erreur')
    : listes < comptes.length || erreurs.length ? 'alerte' : 'ok'
  return { etat, comptes: comptes.length, listes, nouveaux, texte: textes.join(' ; ') || 'rien à relever', erreurs, fouille: fouilleFaite, ...(connexion ? { connexion } : {}) }
}

// Le job affiché dans Hermes : quatre chiffres (un par réseau, puis les nouvelles) et la première chose à régler.
export function jobVeille(bilans, classement, maintenant = Date.now()) {
  const etats = Object.values(bilans).map((b) => b.etat)
  const pire = etats.reduce((a, e) => (GRAVITE[e] > GRAVITE[a] ? e : a), 'ok')
  // Rien n'a pu tourner (pas de compte, pas de session). Un réseau sauté parce qu'il vient d'être relevé, lui, va bien.
  const toutInactif = etats.length && etats.every((e) => ['inactif', 'vide'].includes(e))
  const erreurs = [...Object.values(bilans).flatMap((b) => b.erreurs), ...(classement?.erreurs ?? []).map((e) => `Classement : ${e}`)]
  const valeur = (b) => (!b ? 'non lancé'
    : b.connexion === 'requise' && !b.listes ? 'à connecter'
      : b.etat === 'inactif' ? 'inactif'
        : b.etat === 'vide' ? 'aucun compte'
          : b.etat === 'saute' ? 'déjà relevé'
            : !b.comptes && b.fouille ? 'fouille' : `${b.listes}/${b.comptes}`)
  const nouveaux = Object.values(bilans).reduce((s, b) => s + (b.nouveaux || 0), 0)
  const classees = Object.values(classement?.classees ?? {}).reduce((s, n) => s + n, 0)
  const sante = toutInactif ? 'inactif' : classement?.erreurs?.length && pire === 'ok' ? 'alerte' : pire === 'inactif' ? 'alerte' : pire
  // Rien à relever nulle part : le job dit quoi faire plutôt que de rester muet.
  const conseil = etats.length && etats.every((e) => e === 'vide') ? `Aucun compte suivi : ${AJOUTER.replace(/^aucun compte suivi : /, '')}, et remplis ta niche (page Réglages ou /niche) pour la fouille Instagram.` : null
  return {
    id: 'veille',
    nom: 'Veille des inspirations',
    plateforme: 'hermes',
    declencheur: 'chaque jour à 8 h et 17 h',
    sante,
    dernierPassage: new Date(maintenant).toISOString(),
    metriques: [
      { label: 'YouTube', valeur: valeur(bilans.youtube) },
      { label: 'TikTok', valeur: valeur(bilans.tiktok) },
      { label: 'Instagram', valeur: valeur(bilans.instagram) },
      { label: classement ? 'Nouvelles, classées' : 'Nouvelles', valeur: classement ? `${nouveaux}, ${classees}` : nouveaux },
    ],
    ...(erreurs.length ? { derniereErreur: erreurs[0].slice(0, 300), messages: erreurs.slice(0, 20).map((e) => e.slice(0, 300)) } : conseil ? { derniereErreur: conseil } : {}),
    bilans: Object.fromEntries(Object.entries(bilans).map(([r, b]) => [r, { etat: b.etat, texte: b.texte, ...(b.connexion ? { connexion: b.connexion } : {}) }])),
  }
}

export async function veille(o = {}) {
  const maintenant = Date.now()
  const demandes = o.reseau && o.reseau !== true ? String(o.reseau).split(',').map((r) => r.trim()).filter(Boolean) : RESEAUX
  const inconnus = demandes.filter((r) => !RESEAUX.includes(r))
  if (inconnus.length) throw new Error(`Réseau inconnu : ${inconnus.join(', ')} (youtube, tiktok, instagram)`)
  const marques = await lireMarques()
  if (o.pole && o.pole !== true && !marques.some((m) => m.id === o.pole)) throw new Error(`Marque inconnue : ${o.pole} (contenu/poles.json : ${marques.map((m) => m.id).join(', ') || 'aucune'})`)
  journal(`Veille ${heure()} : ${demandes.map((r) => NOMS[r]).join(', ')}${o.essai ? ' (ESSAI : sans réseau, sans Claude, rien n’est écrit)' : ''}`)

  const bilans = {}
  for (const r of demandes) {
    journal(`${NOMS[r]} :`)
    try {
      bilans[r] = await releverReseau(r, o, maintenant, marques)
    } catch (e) {
      bilans[r] = { etat: 'erreur', comptes: 0, listes: 0, nouveaux: 0, texte: e.message, erreurs: [`${NOMS[r]} : ${e.message}`] }
    }
    journal(`  => ${bilans[r].etat} : ${bilans[r].texte}`)
    for (const e of bilans[r].erreurs.slice(0, 8)) journal(`     ${e}`)
  }

  // Classement des nouvelles par Claude Opus (effort medium) : seulement les réseaux qui ont des vidéos.
  let classement = null
  if (!o['sans-classement'] && !o.essai) {
    const aClasser = demandes.filter((r) => ['ok', 'alerte', 'saute'].includes(bilans[r].etat))
    if (aClasser.length) {
      journal('Classement par Claude Opus (effort medium) :')
      classement = await classer({ reseaux: aClasser, max: 400, journal: (m) => journal(`  ${m}`) })
    }
  }

  // Les stats publiques de tes propres comptes (Mes stats), dans le même passage : pas de tâche planifiée de plus.
  // Seulement sur les vraies données (jamais dans les tests, qui posent HERMES_DONNEES) et pas pour un seul compte.
  if (!o.essai && !o.compte && !o['sans-stats'] && !process.env.HERMES_DONNEES) {
    journal('Mes stats (relevé public) :')
    try {
      await releverStats({ pole: o.pole, reseau: demandes.join(','), 'sans-navigateur': o['sans-navigateur'] }, (m) => journal(`  ${m}`))
    } catch (e) {
      journal(`  stats : ${e.message}`)
    }
  }

  const job = jobVeille(bilans, classement, maintenant)
  if (!o.essai) await ecrireJob(dossierDonnees(), job)
  journal(`Fini ${heure()} : santé ${job.sante}${job.derniereErreur ? `, ${job.derniereErreur}` : ''}`)
  for (const [r, b] of Object.entries(bilans)) if (['requise', 'captcha'].includes(b.connexion) && CONNEXIONS[r]) journal(`Pour les nouvelles vidéos ${NOMS[r]}, connecte-toi une fois : ${CONNEXIONS[r]}`)
  return { bilans, classement, job }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  veille(options(process.argv.slice(2)))
    .then(({ bilans }) => {
      // Échec seulement si aucun réseau n'a rien donné alors qu'il avait des comptes.
      const lances = Object.values(bilans).filter((b) => !['vide', 'saute', 'inactif'].includes(b.etat))
      if (lances.length && lances.every((b) => b.etat === 'erreur')) process.exitCode = 1
    })
    .catch((e) => {
      console.error(`[veille] ${e.message}`)
      process.exitCode = 1
    })
}
