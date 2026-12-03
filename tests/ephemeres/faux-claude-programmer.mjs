// Faux `claude -p` pour le travail programmer (/publication <slug> programmer) : lit la demande sur l'entrée standard,
// passe chaque étape avec outils/suivi.mjs comme le skill, puis conclut avec le JSON de `fini` décrit dans le skill.
// FAUX_DELAI=<ms> : attente entre deux étapes, pour voir l'avancement défiler.
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const attendre = (ms) => new Promise((r) => setTimeout(r, ms))
let demande = ''
process.stdin.on('data', (d) => (demande += d))
process.stdin.on('end', async () => {
  const suivi = demande.match(/node outils\/suivi\.mjs "([^"]+)"/)?.[1]
  const outil = path.resolve(import.meta.dirname, '..', '..', 'outils', 'suivi.mjs')
  const ligneEtapes = demande.split('\n').find((l) => l.startsWith('Étapes, dans l’ordre') || l.startsWith("Étapes, dans l'ordre")) ?? ''
  const etapes = [...ligneEtapes.matchAll(/([a-z-]+) \(/g)].map((m) => m[1])
  const commande = demande.split('\n')[0].trim()
  const delai = Number(process.env.FAUX_DELAI) || 0
  // Sous Windows, renommer l'état pendant que Hermes le lit peut échouer (EPERM) : on réessaie, comme le ferait le skill.
  const suivre = async (...args) => {
    for (let essai = 0; ; essai++) {
      try {
        return execFileSync(process.execPath, [outil, suivi, ...args], { stdio: 'pipe' })
      } catch (e) {
        if (essai >= 5) throw e
        await attendre(80 * (essai + 1))
      }
    }
  }
  for (const e of etapes) {
    await suivre('etape', e, `Je fais ${e}`)
    if (delai) await attendre(delai)
  }
  let resultat
  let m
  if ((m = commande.match(/^\/publication ([a-z0-9-]+) programmer reseaux=([a-z,-]+) quand=(\S+)$/))) {
    const quand = m[3] === 'auto' ? new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 10) + 'T18:07:00.000Z' : m[3]
    resultat = { slug: m[1], quand, reseaux: m[2].split(','), publications: [`${m[1]}-test`], mot: null, decales: [], message: 'Dossier prêt pour chaque réseau.' }
  } else {
    console.log(JSON.stringify({ type: 'result', is_error: true, result: `Commande inattendue : ${commande}` }))
    process.exit(1)
  }
  await suivre('fini', JSON.stringify(resultat))
  console.log(JSON.stringify({ type: 'result', is_error: false, result: 'Fait.' }))
})
