import http from 'node:http'
import { creerApp } from './app.mjs'
import { arreterAtelier, brancherSockets } from './atelier/routes.mjs'

const port = Number(process.env.PORT ?? 4900)
const serveur = http.createServer(creerApp())
brancherSockets(serveur)
// Écoute seulement en local : personne d'autre que ce PC ne peut parler à Hermes par ce port.
serveur.listen(port, '127.0.0.1', () => console.log(`Hermes : http://127.0.0.1:${port}`))

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    arreterAtelier()
    process.exit(0)
  })
}
