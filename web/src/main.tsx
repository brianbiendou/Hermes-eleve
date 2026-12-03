import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { chargerProfils } from './profils'
import './styles.css'
import './controles.css'

// Les marques d'abord (le menu se construit avec elles), puis le premier rendu. Sans réponse du serveur, l'interface
// s'affiche quand même et le menu se remplit dès que Hermes répond.
chargerProfils().finally(() => {
  createRoot(document.getElementById('racine')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
