// Aperçu de l'interface seule dans un navigateur, avec les données de démonstration (src/renderer/src/mock.ts).
// Contrairement à `electron-vite dev`, ne lance pas Electron.
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
  plugins: [react()],
  define: { __WEB__: 'false', __APP_VERSION__: JSON.stringify('démo') },
  server: { port: 5173, strictPort: true }
})
