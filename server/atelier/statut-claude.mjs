#!/usr/bin/env node
// Barre d'état de Claude Code (réglage statusLine du projet). Claude Code lui envoie en JSON
// le modèle, l'effort et l'usage des limites (5 h, 7 jours) ; on le garde pour l'orchestrateur,
// qui l'affiche sous la zone de message, et on renvoie une ligne courte pour le terminal.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DONNEES = process.env.HERMES_ATELIER || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'donnees', 'atelier')
let brut = ''
process.stdin.on('data', (d) => (brut += d))
process.stdin.on('end', () => {
  let s = {}
  try {
    s = JSON.parse(brut)
  } catch {
    /* entrée vide */
  }
  const statut = {
    maj: new Date().toISOString(),
    modele: s.model?.display_name ?? null,
    effort: s.effort?.level ?? null,
    contexte: s.context_window?.used_percentage ?? null,
    cinqHeures: s.rate_limits?.five_hour ?? null,
    septJours: s.rate_limits?.seven_day ?? null,
  }
  try {
    fs.mkdirSync(DONNEES, { recursive: true })
    const cible = path.join(DONNEES, 'statut-claude.json')
    fs.writeFileSync(`${cible}.tmp`, JSON.stringify(statut))
    fs.renameSync(`${cible}.tmp`, cible)
  } catch {
    /* la barre d'état ne doit jamais bloquer Claude */
  }
  const morceaux = [statut.modele, statut.effort]
  if (statut.cinqHeures?.used_percentage != null) morceaux.push(`session ${Math.round(statut.cinqHeures.used_percentage)} %`)
  process.stdout.write(morceaux.filter(Boolean).join(' · '))
})
