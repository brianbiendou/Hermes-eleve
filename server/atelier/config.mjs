import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ici = path.dirname(fileURLToPath(import.meta.url))

// Racine de l'espace de travail partagé avec Claude Code (le dossier de Hermes).
export const RACINE = path.resolve(ici, '..', '..')
// La production (projets, idées, styles) : des fichiers que Claude et l'interface lisent et écrivent.
export const CONTENU = process.env.HERMES_CONTENU || path.join(RACINE, 'contenu')
export const WEB_DIST = path.join(RACINE, 'web', 'dist')
// Données internes de l'atelier : réglages, journal, clé du terminal, statut de Claude.
export const DONNEES = process.env.HERMES_ATELIER || path.join(RACINE, 'donnees', 'atelier')

export const HOTE = '127.0.0.1'
export const PORT = Number(process.env.PORT || 4900)
export const PORT_DEV = 4901
export const PORT_TERMINAL = Number(process.env.HERMES_PORT_TERMINAL || 4902)

// Seules ces origines peuvent appeler l'API ou ouvrir le terminal.
// Le terminal exécute des commandes : une page web quelconque ne doit jamais pouvoir s'y connecter.
export const ORIGINES = new Set(
  [PORT, PORT_DEV].flatMap((p) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`]),
)
export const HOTES = new Set([PORT, PORT_DEV].flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`]))
