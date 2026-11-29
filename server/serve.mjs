// Serveur local du site Sacado : sert dist-web et le relais /proxy.
// Pratique pour l'ouvrir depuis ton téléphone sur le même Wi-Fi : npm run web:serve
//
//   node server/serve.mjs [--port 8787]

import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sendWebResponse, toWebRequest } from './node-adapter.mjs'
import { handleProxy } from './proxy.mjs'

const root = resolve(fileURLToPath(new URL('../dist-web', import.meta.url)))
const portArg = process.argv.indexOf('--port')
const port = Number(portArg > 0 ? process.argv[portArg + 1] : process.env.PORT) || 8787

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8'
}

async function serveStatic(pathname, res) {
  let file = normalize(join(root, decodeURIComponent(pathname)))
  if (file !== root && !file.startsWith(root + sep)) {
    res.statusCode = 403
    return res.end()
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html')
  } catch {
    file = join(root, 'index.html')
  }
  try {
    const body = await readFile(file)
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
    res.setHeader('cache-control', /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache')
    res.end(body)
  } catch {
    res.statusCode = 404
    res.end('Introuvable. As-tu lancé « npm run build:web » ?')
  }
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname === '/proxy') {
      const request = await toWebRequest(req, `http://${req.headers.host ?? 'localhost'}`)
      await sendWebResponse(res, await handleProxy(request))
      return
    }
    await serveStatic(url.pathname, res)
  } catch (e) {
    res.statusCode = 500
    res.end(String(e))
  }
}).listen(port, '0.0.0.0', () => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${port}`)
  console.log(`Sacado (site) : http://localhost:${port}`)
  for (const u of lan) console.log(`  depuis le téléphone (même Wi-Fi) : ${u}`)
})
