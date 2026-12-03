// Faux `claude -p` pour les tests des travaux : lit la demande sur l'entrée standard, suit les consignes
// de suivi comme le ferait le skill (chaque étape, puis fini), et écrit un journal stream-json.
// /remake écrit aussi un vrai projet « mon-remake » (projet.json + script.md) dans HERMES_CONTENU.
// FAUX_CLAUDE=erreur : s'arrête en échec sans rien conclure.
// FAUX_CLAUDE_PAUSE=<ms> : attend entre deux étapes, pour voir l'avancement défiler.
// FAUX_CLAUDE_PORTE=<fichier> : ne conclut qu'une fois ce fichier créé (un travail « en cours » tant qu'on veut).
// /remake marque aussi la vidéo dans scriptes.json de la veille, comme le vrai skill.
// /montage <slug> et /revue <slug> vN livrent une vraie version dans versions/ (FAUX_CLAUDE_VIDEO=<mp4> : copie
// cette vidéo, sinon quelques octets) ; /revue résout les retours ouverts de revues/vN.json.
import { execFileSync } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as attendre } from 'node:timers/promises'

const lireJSON = (f, defaut) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'))
  } catch {
    return defaut
  }
}

// Une version vN de plus dans versions/, et le projet passe en revue.
function livrer(slug) {
  const contenu = process.env.HERMES_CONTENU
  if (!contenu || !/^[a-z0-9-]+$/.test(slug ?? '')) return null
  const dossier = path.join(contenu, 'projets', slug)
  if (!existsSync(path.join(dossier, 'projet.json'))) return null
  const versions = path.join(dossier, 'versions')
  mkdirSync(versions, { recursive: true })
  const n = Math.max(0, ...readdirSync(versions).map((f) => Number(f.match(/^v(\d+)\.mp4$/)?.[1] ?? 0))) + 1
  const fichier = path.join(versions, `v${n}.mp4`)
  if (process.env.FAUX_CLAUDE_VIDEO) copyFileSync(process.env.FAUX_CLAUDE_VIDEO, fichier)
  else writeFileSync(fichier, Buffer.alloc(2048, n))
  const projet = lireJSON(path.join(dossier, 'projet.json'), {})
  writeFileSync(path.join(dossier, 'projet.json'), JSON.stringify({ ...projet, statut: 'revue' }, null, 2))
  return `v${n}`
}

// /revue : chaque retour ouvert de vN passe résolu, avec ce qui a changé.
function resoudre(slug, version) {
  const f = path.join(process.env.HERMES_CONTENU ?? '', 'projets', slug ?? '', 'revues', `${version}.json`)
  const revue = lireJSON(f, null)
  if (!revue) return
  revue.commentaires = (revue.commentaires ?? []).map((c) => (c.statut === 'ouvert' ? { ...c, statut: 'resolu', reponse: `Corrigé : ${c.texte}` } : c))
  writeFileSync(f, JSON.stringify(revue, null, 2))
}

const journal = (m) => console.log(JSON.stringify(m))
const action = (description) => journal({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { description } }] } })

// Le projet que /remake aurait créé : le script suit le format de contenu/projets/<slug>/script.md.
function ecrireRemake(slug, url = null) {
  const contenu = process.env.HERMES_CONTENU
  if (!contenu) return
  const dossier = path.join(contenu, 'projets', slug)
  mkdirSync(path.join(dossier, 'rushes'), { recursive: true })
  const hook = 'J’ai demandé à Claude de monter ma vidéo, regarde le résultat.'
  const compte = url?.match(/\/(@[\w.]+)\//)?.[1] ?? null
  writeFileSync(path.join(dossier, 'projet.json'), JSON.stringify({ titre: 'Claude monte ma vidéo', pole: 'moi', type: 'reseaux', format: 'vertical', statut: 'script', hook, creeLe: '2026-11-03', ...(url ? { remake: { url, reseau: 'tiktok', compte, style: 'reference.md' } } : {}) }, null, 2))
  // La grammaire de montage de la vidéo d'origine, que /montage refait quand l'élève choisit son style.
  if (url) writeFileSync(path.join(dossier, 'reference.md'), ['# Référence', '', '## Seconde par seconde', '- 0,0 s : zoom avant sec sur le visage.', ''].join('\n'))
  writeFileSync(path.join(dossier, 'script.md'), [
    '# Claude monte ma vidéo',
    '',
    '## Hook',
    hook,
    '',
    '## Texte à dire',
    hook,
    'Je lui ai donné mes prises brutes, rien d’autre.',
    'Il a coupé les **silences**, ajouté les sous-titres et la musique.',
    'Le résultat est sorti en dix minutes.',
    'C’est grâce à mes skills, ils sont dans le lien en bio si tu veux faire pareil.',
    '',
    '## Pourquoi l’original a marché',
    '- Le résultat est montré dès la **première seconde**.',
    '- Une promesse simple que tout créateur comprend.',
    '- Un rythme rapide : une coupe toutes les deux secondes.',
    '- La fin renvoie vers le lien en bio ([la vidéo](https://www.tiktok.com/@createur.demo.test/video/7569), dossier `montage/`).',
    '',
    '## Visuels',
    '- Plan caméra, puis le montage fini en plein écran.',
    '',
  ].join('\n'))
}

let demande = ''
process.stdin.on('data', (d) => (demande += d))
process.stdin.on('end', async () => {
  const suivi = demande.match(/node outils\/suivi\.mjs "([^"]+)"/)?.[1]
  const outil = path.resolve(import.meta.dirname, '..', '..', 'outils', 'suivi.mjs')
  const ligneEtapes = demande.split('\n').find((l) => l.startsWith('Étapes, dans l\'ordre : ')) ?? ''
  const etapes = [...ligneEtapes.matchAll(/(?:: |, )([a-z-]+) \(/g)].map((m) => m[1])
  const commande = demande.split('\n')[0]
  const pause = Number(process.env.FAUX_CLAUDE_PAUSE) || 0
  action('yt-dlp de la vidéo')
  if (process.env.FAUX_CLAUDE === 'erreur') {
    journal({ type: 'result', is_error: true, result: 'yt-dlp a échoué' })
    process.exit(1)
  }
  for (const [i, e] of etapes.entries()) {
    execFileSync(process.execPath, [outil, suivi, 'etape', e, `Étape ${i + 1} sur ${etapes.length}`])
    action(`Étape ${e}`)
    if (pause) await attendre(pause)
  }
  const porte = process.env.FAUX_CLAUDE_PORTE
  if (porte) while (!existsSync(porte)) await attendre(50)
  let resultat
  const [nom, slug, version] = commande.split(' ')
  if (nom === '/remake') {
    ecrireRemake('mon-remake', slug)
    // La vidéo de la veille passe « scriptée », comme le fait le vrai skill (étape 6).
    const video = lireJSON(suivi, {})?.contexte?.video
    const reseau = commande.match(/tiktok|instagram|youtu/)?.[0]?.replace('youtu', 'youtube')
    if (video && reseau && process.env.HERMES_DONNEES) {
      const f = path.join(process.env.HERMES_DONNEES, 'veille', reseau, 'scriptes.json')
      mkdirSync(path.dirname(f), { recursive: true })
      // Plusieurs faux remakes finissent ensemble : un verrou, pour qu'aucun n'efface l'ajout d'un autre.
      const verrou = `${f}.verrou`
      for (let i = 0; i < 200; i++) {
        try {
          closeSync(openSync(verrou, 'wx'))
          break
        } catch {
          await attendre(10)
        }
      }
      try {
        const scriptes = lireJSON(f, { ids: {} })
        writeFileSync(f, JSON.stringify({ ids: { ...scriptes.ids, [video]: 'mon-remake' } }, null, 2))
      } finally {
        rmSync(verrou, { force: true })
      }
    }
    resultat = { slug: 'mon-remake', hook: 'J’ai demandé à Claude de monter ma vidéo, regarde le résultat.', duree: 24, phrases: 5, mot: null, demande: commande }
  } else if (nom === '/montage' || nom === '/revue') {
    if (nom === '/revue') resoudre(slug, version)
    resultat = { slug, version: livrer(slug) ?? 'v1', demande: commande }
  } else {
    resultat = { slug: slug ?? null, version: 'v1', demande: commande }
  }
  execFileSync(process.execPath, [outil, suivi, 'fini', JSON.stringify(resultat)])
  journal({ type: 'result', is_error: false, result: 'Terminé.' })
})
