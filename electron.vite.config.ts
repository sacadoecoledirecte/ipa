import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

// Politique de sécurité du contenu, appliquée uniquement au build (le serveur de dev
// de Vite a besoin de scripts inline pour le rechargement à chaud).
// Sur PC, les appels aux IA (Gemini, Claude, Ollama) partent du processus principal, pas de la page :
// connect-src reste donc limité à 'self'.
// worker-src blob: : le PDF des fiches (pdfmake) est compressé dans un worker créé à partir d'un blob ;
// sans cette ligne, le worker est bloqué et le PDF ne se termine jamais (même règle que sur le site).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  // Vidéos des fiches de révision (lecteur YouTube sans cookies, chargé seulement au clic).
  "frame-src https://www.youtube-nocookie.com",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string }

function contentSecurityPolicy(): Plugin {
  return {
    name: 'sacado-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (ctx.server) return html
        return html.replace(
          '<head>',
          `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`
        )
      }
    }
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: {
      alias: { '@': resolve('src/renderer/src') }
    },
    plugins: [react(), contentSecurityPolicy()],
    define: { __WEB__: 'false', __APP_VERSION__: JSON.stringify(pkg.version) },
    build: { minify: true }
  }
})
