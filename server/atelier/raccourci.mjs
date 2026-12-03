// Raccourci global Ctrl+Alt+M (Windows) pendant une prise d'atelier : tu travailles dans un logiciel
// sur l'écran principal, Hermes est sur le second ; le raccourci pose quand même le marqueur.
// Actif seulement quand le Recorder le demande, coupé automatiquement au bout de 3 heures.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { diffuserMessage } from './evenements.mjs'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'raccourci.ps1')
let processus = null
let minuteur = null
let etat = 'inactif' // inactif | demarrage | actif | occupe

function changer(nouvel) {
  etat = nouvel
  diffuserMessage({ type: 'raccourci-etat', etat })
}

export function activer() {
  clearTimeout(minuteur)
  minuteur = setTimeout(desactiver, 3 * 3600 * 1000)
  if (processus) return etat
  changer('demarrage')
  const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { windowsHide: true })
  processus = p
  let tampon = ''
  p.stdout.on('data', (d) => {
    tampon += d.toString()
    const lignes = tampon.split(/\r?\n/)
    tampon = lignes.pop()
    for (const l of lignes) {
      if (l === 'PRET') changer('actif')
      else if (l === 'OCCUPE') changer('occupe')
      else if (l === 'ETAPE') diffuserMessage({ type: 'raccourci', action: 'etape-suivante' })
    }
  })
  p.on('exit', () => {
    if (processus === p) {
      processus = null
      if (etat !== 'occupe') changer('inactif')
    }
  })
  return etat
}

export function desactiver() {
  clearTimeout(minuteur)
  if (processus) {
    processus.kill()
    processus = null
  }
  changer('inactif')
  return etat
}

export const etatRaccourci = () => etat
