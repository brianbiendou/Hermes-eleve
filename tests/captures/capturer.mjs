// Captures bureau et téléphone des pages, servies avec les données éphémères.
// node tests/captures/capturer.mjs <dossier de sortie> <route>[|cle=valeur…][|plein][|carrousel]...
// Exemple : npm run captures -- captures/01-accueil / /planning /reseaux/moi/instagram /contenu/projets /stats/reseaux /reglages
// Les « cle=valeur » remplissent les préférences du planning (localStorage) avant le chargement ; une clé complète
// « hermes.… » (hermes.reseaux.transcrit=oui) est écrite telle quelle, valeur comprise.
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'
import { preparerDonnees } from '../ephemeres/preparer.mjs'

const [sortie, ...routes] = process.argv.slice(2)
process.env.HERMES_DONNEES = preparerDonnees()
mkdirSync(sortie, { recursive: true })
// « |carrousel » : un carrousel d'images de Cuisine de Léa (projet, dossier de publication, publication dans le Planning demain).
if (routes.some((r) => r.split('|').includes('carrousel'))) {
  const { ecrireCarrousel } = await import('../ephemeres/carrousel.mjs')
  ecrireCarrousel(process.env.HERMES_CONTENU, process.env.HERMES_DONNEES, new Date(Date.now() + 86400e3).toISOString())
}
const { creerApp } = await import('../../server/app.mjs')
const { brancherSockets } = await import('../../server/atelier/routes.mjs')
const http = await import('node:http')

// Avec les WebSocket, comme le vrai serveur : l'atelier écoute les changements de fichiers. Jamais celle du terminal :
// elle lancerait une vraie session Claude Code (le panneau Chat s'y branche dès qu'il s'ouvre).
const serveur = http.createServer(creerApp())
const emettre = serveur.emit.bind(serveur)
serveur.emit = (evenement, req, socket, ...reste) => {
  if (evenement === 'upgrade' && new URL(req.url, 'http://127.0.0.1').pathname === '/ws/terminal') {
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    return true
  }
  return emettre(evenement, req, socket, ...reste)
}
brancherSockets(serveur)
serveur.listen(0, '127.0.0.1')
await new Promise((r) => serveur.once('listening', r))
const base = `http://127.0.0.1:${serveur.address().port}`
const formats = {
  bureau: { width: 1600, height: 1000, deviceScaleFactor: 1 },
  telephone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}

const navigateur = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
let debordements = 0
try {
  for (const entree of routes) {
    // « |plein » : toute la hauteur de la page, pas seulement le premier écran.
    const plein = entree.split('|').includes('plein')
    const [route, ...prefs] = entree.split('|').filter((p) => !['plein', 'carrousel'].includes(p))
    for (const [nom, viewport] of Object.entries(formats)) {
      const page = await navigateur.newPage()
      await page.setViewport(viewport)
      // Les appels au terminal (envoyer un message, relancer Claude) ne partent jamais pour de vrai.
      await page.setRequestInterception(true)
      page.on('request', (r) => (new URL(r.url()).pathname.startsWith('/api/terminal/') ? r.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' }) : r.continue()))
      await page.evaluateOnNewDocument((paires) => {
        for (const p of paires) {
          const [cle, valeur] = p.split('=')
          if (cle.startsWith('hermes.')) localStorage.setItem(cle, valeur)
          else localStorage.setItem(`hermes.planning.${cle}`, JSON.stringify(valeur === 'true' ? true : valeur === 'false' ? false : valeur))
        }
      }, prefs)
      await page.goto(`${base}/#${route}`, { waitUntil: 'networkidle2' })
      await new Promise((r) => setTimeout(r, 600))
      // Aucune page ne doit défiler à l'horizontale.
      const largeur = await page.evaluate(() => document.documentElement.scrollWidth)
      if (largeur > viewport.width) {
        debordements++
        console.error(`DÉBORDEMENT ${route} ${nom} : ${largeur}px pour ${viewport.width}px`)
      }
      const fichier = path.resolve(sortie, `${entree.replace(/\W+/g, '-').replace(/^-|-$/g, '') || 'accueil'}-${nom}.png`)
      await page.screenshot({ path: fichier, fullPage: plein })
      console.log(fichier)
      await page.close()
    }
  }
} finally {
  await navigateur.close()
  serveur.closeAllConnections?.()
  serveur.close()
  process.exit(debordements ? 1 : 0)
}
process.exitCode = debordements ? 1 : 0
