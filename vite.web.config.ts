// Version web de Sacado (site + appli mobile) : la même interface que l'appli Windows,
// avec le cœur (src/core) qui tourne dans la page (src/web).
//
//   npm run dev:web    → serveur de développement (http://localhost:5174, relais /proxy inclus)
//   npm run build:web  → dist-web/ (site à mettre en ligne, et contenu de l'appli Android)

import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// @ts-expect-error module JavaScript sans types
import { sendWebResponse, toWebRequest } from './server/node-adapter.mjs'
// @ts-expect-error module JavaScript sans types
import { handleProxy } from './server/proxy.mjs'
import { buildLibraryIndex } from './scripts/library/catalog'
import { buildExerciseIndex } from './scripts/library/exercices'

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string }

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // Google (IA Gemini) et Anthropic (IA Claude), avec la clé de l'élève, et Ollama sur le PC (IA gratuite).
  "connect-src 'self' https://generativelanguage.googleapis.com https://api.anthropic.com http://127.0.0.1:11434 http://localhost:11434",
  // Vidéos des fiches : lecteur YouTube sans cookies, chargé seulement quand l'élève clique sur une vidéo.
  'frame-src https://www.youtube-nocookie.com',
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'"
].join('; ')

/** Balises pour que le site s'installe comme une appli (écran d'accueil du téléphone, PC). */
function pwaHead(): Plugin {
  return {
    name: 'sacado-pwa-head',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const tags = [
          ctx.server ? '' : `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
          '<meta name="description" content="EcoleDirecte en plus clair : devoirs, emploi du temps, notes, messagerie et révisions." />',
          '<meta name="theme-color" content="#f3eee7" media="(prefers-color-scheme: light)" />',
          '<meta name="theme-color" content="#14120f" media="(prefers-color-scheme: dark)" />',
          '<meta name="mobile-web-app-capable" content="yes" />',
          '<meta name="apple-mobile-web-app-capable" content="yes" />',
          '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
          '<meta name="apple-mobile-web-app-title" content="Sacado" />',
          '<meta name="format-detection" content="telephone=no" />',
          // Adresses absolues : la page peut être ouverte à /notes/vie-scolaire.
          '<link rel="manifest" href="/manifest.webmanifest" />',
          '<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />',
          '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />'
        ]
          .filter(Boolean)
          .join('\n    ')
        return html
          .replace(
            '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />'
          )
          .replace('</head>', `    ${tags}\n  </head>`)
      }
    }
  }
}

/** Service worker : l'appli s'ouvre même sans réseau (avec les données en cache). */
function serviceWorker(): Plugin {
  return {
    name: 'sacado-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.values(bundle)
        .filter((f) => !f.fileName.endsWith('.map'))
        // Les gros morceaux chargés à la demande (lecture des PDF…) sont mis en cache au premier usage.
        .filter((f) => (f.type === 'chunk' ? f.code.length : String(f.source).length) < 1_500_000)
        .map((f) => `./${f.fileName}`)
      const precache = ['./', ...files, './manifest.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png']
      const version = `sacado-${pkg.version}-${Date.now().toString(36)}`
      // On remplace les deux valeurs du code (et pas un mot identique ailleurs, dans un commentaire par exemple).
      const source = readFileSync(resolve(__dirname, 'src/web/sw.js'), 'utf8')
        .replace("const VERSION = '__VERSION__'", `const VERSION = ${JSON.stringify(version)}`)
        .replace('const PRECACHE = __PRECACHE__', `const PRECACHE = ${JSON.stringify(precache)}`)
      if (source.includes('__VERSION__') || source.includes('__PRECACHE__')) {
        throw new Error('sw.js : les valeurs VERSION et PRECACHE n’ont pas été remplies.')
      }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    }
  }
}

/**
 * Index de la bibliothèque de fiches (/bibliotheque/index.json) : fabriqué à partir des fichiers de
 * web-public/bibliotheque/ au build, et à chaque demande en développement (les fiches changent souvent).
 */
function libraryIndex(): Plugin {
  const root = resolve(__dirname, 'web-public/bibliotheque')
  return {
    name: 'sacado-library-index',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]
        if (path !== '/bibliotheque/index.json' && path !== '/bibliotheque/exercices/index.json') return next()
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify(path === '/bibliotheque/index.json' ? buildLibraryIndex(root) : buildExerciseIndex(join(root, 'exercices'))))
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'bibliotheque/index.json', source: JSON.stringify(buildLibraryIndex(root)) })
      this.emitFile({ type: 'asset', fileName: 'bibliotheque/exercices/index.json', source: JSON.stringify(buildExerciseIndex(join(root, 'exercices'))) })
    }
  }
}

/**
 * En développement, les fiches ne sont servies qu'à un élève connecté, comme en ligne (server/worker.mjs) :
 * on demande à l'API (wrangler dev, port 8787) qui est connecté avec ce cookie.
 */
function devFicheGate(): Plugin {
  return {
    name: 'sacado-dev-fiche-gate',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!/^\/bibliotheque\/[^/]+\/[^/]+\/[^/_][^/]*\.json$/.test(req.url?.split('?')[0] ?? '')) return next()
        try {
          const r = await fetch('http://127.0.0.1:8787/api/auth/me', { headers: { cookie: req.headers.cookie ?? '' } })
          const { user } = (await r.json()) as { user: unknown }
          if (user) return next()
          res.statusCode = 401
        } catch {
          res.statusCode = 503
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify(res.statusCode === 401 ? { error: 'Connecte-toi à ton compte Sacado pour lire cette fiche.', reason: 'login' } : { error: 'lance l’API : npx wrangler@4 dev' }))
      })
    }
  }
}

/** En développement, le relais /proxy tourne dans le serveur de Vite. */
function devProxy(): Plugin {
  return {
    name: 'sacado-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/proxy')) return next()
        try {
          const request = await toWebRequest(req, `http://${req.headers.host ?? 'localhost'}`)
          await sendWebResponse(res, await handleProxy(request))
        } catch (e) {
          res.statusCode = 500
          res.end(String(e))
        }
      })
    }
  }
}

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  // Chemins absolus : chaque page a sa propre adresse (ed-sacado.com/notes/vie-scolaire), qui doit
  // retrouver les mêmes fichiers. L'appli Android sert le site à la racine (https://localhost/).
  base: '/',
  publicDir: resolve(__dirname, 'web-public'),
  resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
  plugins: [react(), pwaHead(), serviceWorker(), devProxy(), devFicheGate(), libraryIndex()],
  define: {
    __WEB__: 'true',
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  build: {
    outDir: resolve(__dirname, 'dist-web'),
    emptyOutDir: true,
    target: ['es2022', 'safari16', 'chrome110'],
    chunkSizeWarningLimit: 2500
  },
  // API de partage en développement : « npx wrangler@4 dev » (base D1 locale) sur le port 8787.
  server: { port: 5174, strictPort: true, host: true, proxy: { '/api': 'http://127.0.0.1:8787' } }
})
