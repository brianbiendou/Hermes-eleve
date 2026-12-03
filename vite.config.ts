import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Le serveur Hermes que le mode dev relaie : 4900 par défaut, ou le port donné par PORT (le même que server/index.mjs).
const port = process.env.PORT ?? '4900'
const serveur = `http://127.0.0.1:${port}`
// Fichiers partagés avec Claude (formes de caméra…) : seul ce dossier de contenu est lisible par Vite.
const stylesPartages = path.resolve(import.meta.dirname, 'contenu/styles')

export default defineConfig({
  root: 'web',
  plugins: [react()],
  resolve: { alias: { '@contenu/styles': stylesPartages } },
  server: {
    host: '127.0.0.1',
    port: 4901,
    strictPort: true,
    fs: { allow: [path.resolve(import.meta.dirname, 'web'), path.resolve(import.meta.dirname, 'node_modules'), stylesPartages] },
    proxy: {
      '/api': serveur,
      '/media': serveur,
      '/ws': { target: `ws://127.0.0.1:${port}`, ws: true, changeOrigin: false },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
})
