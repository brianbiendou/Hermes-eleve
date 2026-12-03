// Status line de la session Claude Code lancée par l'orchestrateur.
// Claude Code nous passe son état en JSON sur stdin (modèle, effort, limites d'usage) ; on n'en
// garde que ce que le panneau affiche, dans donnees/statut-claude.json que le serveur surveille.
// Rien n'est imprimé : la ligne de statut du terminal reste vide, l'info est dans le panneau.
import fs from 'node:fs'
import path from 'node:path'
import { DONNEES } from './config.mjs'

let brut = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => (brut += d))
process.stdin.on('end', () => {
  let e
  try {
    e = JSON.parse(brut)
  } catch {
    return
  }
  const limite = (l) => (l && typeof l.used_percentage === 'number' ? { pourcentage: l.used_percentage, reinitialise: l.resets_at ?? null } : null)
  const statut = {
    modele: e.model?.display_name ?? e.model?.id ?? null,
    modeleId: e.model?.id ?? null,
    effort: e.effort?.level ?? null,
    session: limite(e.rate_limits?.five_hour),
    semaine: limite(e.rate_limits?.seven_day),
    contexte: typeof e.context_window?.used_percentage === 'number' ? e.context_window.used_percentage : null,
    majLe: Date.now(),
  }
  fs.mkdirSync(DONNEES, { recursive: true })
  const cible = path.join(DONNEES, 'statut-claude.json')
  const tmp = `${cible}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(statut))
  fs.renameSync(tmp, cible)
})
