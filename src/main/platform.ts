// Plateforme « appli Windows » pour le cœur (src/core) : fichiers dans %APPDATA%\Sacado,
// identifiants chiffrés par Windows (safeStorage), notifications Windows, Téléchargements.

import { app, nativeImage, Notification, safeStorage, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, parse } from 'node:path'
import type { HttpRequest, HttpResponse, Platform } from '../core/platform'
import { log, recordShape } from './debug'
import { nodeOllama } from './ollama'
import { pronoteEntLogin } from './pronoteEnt'

function dir(): string {
  const d = app.getPath('userData')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}

function writeAtomic(name: string, content: string | Buffer): void {
  const target = join(dir(), name)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, content)
  renameSync(tmp, target)
}

/** Les secrets gardent leurs noms de fichiers historiques (secrets.bin, ai-key.bin). */
const secretFile = (name: string): string => join(dir(), `${name}.bin`)

async function http(req: HttpRequest): Promise<HttpResponse> {
  const res = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    redirect: req.redirect ?? 'follow',
    signal: AbortSignal.timeout(req.timeoutMs ?? 20_000)
  })
  const headers: Record<string, string> = {}
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v
  })
  if (req.binary) {
    const bytes = new Uint8Array(await res.arrayBuffer())
    const text = (headers['content-type'] ?? '').includes('json') ? Buffer.from(bytes).toString('utf8') : ''
    return { status: res.status, headers, setCookies: res.headers.getSetCookie(), text, bytes }
  }
  return { status: res.status, headers, setCookies: res.headers.getSetCookie(), text: await res.text() }
}

function uniquePath(folder: string, name: string): string {
  let target = join(folder, name)
  const { name: base } = parse(name)
  const ext = extname(name)
  for (let i = 2; existsSync(target); i++) target = join(folder, `${base} (${i})${ext}`)
  return target
}

// Garder une référence aux notifications, sinon le ramasse-miettes casse le clic.
const live = new Set<Notification>()

export function electronPlatform(icon: string): Platform {
  return {
    kind: 'desktop',
    userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${
      process.versions.chrome ?? '140.0.0.0'
    } Safari/537.36`,
    http,
    persist: {
      async read(name) {
        try {
          return readFileSync(join(dir(), name), 'utf8')
        } catch {
          return null
        }
      },
      async write(name, content) {
        writeAtomic(name, content)
      },
      async remove(name) {
        rmSync(join(dir(), name), { force: true })
      },
      writeNow(name, content) {
        writeAtomic(name, content)
      }
    },
    secrets: {
      available: () => safeStorage.isEncryptionAvailable(),
      async read(name) {
        const file = secretFile(name)
        if (!existsSync(file) || !safeStorage.isEncryptionAvailable()) return null
        return safeStorage.decryptString(readFileSync(file))
      },
      async write(name, value) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Le chiffrement Windows est indisponible.')
        writeAtomic(`${name}.bin`, safeStorage.encryptString(value))
      },
      async remove(name) {
        rmSync(secretFile(name), { force: true })
      }
    },
    log,
    recordShape,
    notify(title, body, onClick) {
      if (!Notification.isSupported()) return
      const n = new Notification({ title, body, icon: icon || undefined })
      live.add(n)
      const release = (): void => {
        live.delete(n)
      }
      n.on('click', () => {
        onClick()
        release()
      })
      n.on('close', release)
      n.on('failed', release)
      n.show()
    },
    async saveFile(name, bytes) {
      const target = uniquePath(app.getPath('downloads'), name)
      writeFileSync(target, bytes)
      const err = await shell.openPath(target)
      if (err) shell.showItemInFolder(target)
      return target
    },
    async prepareImage(bytes) {
      const img = nativeImage.createFromBuffer(Buffer.from(bytes))
      if (img.isEmpty()) return null
      const { width, height } = img.getSize()
      const scale = Math.min(1, 1600 / Math.max(width, height))
      const out = scale < 1 ? img.resize({ width: Math.round(width * scale), quality: 'best' }) : img
      return { bytes: new Uint8Array(out.toJPEG(85)), mime: 'image/jpeg' }
    },
    async pdfToText(bytes) {
      // require (version CommonJS d'unpdf) plutôt qu'import() : fiable depuis l'archive de l'appli installée.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { extractText, getDocumentProxy } = require('unpdf') as typeof import('unpdf')
      const pdf = await getDocumentProxy(bytes)
      const { text } = await extractText(pdf, { mergePages: true })
      return Array.isArray(text) ? text.join('\n') : text
    },
    ollama: nodeOllama,
    // Serveur de partage de test (wrangler dev) : SACADO_CLOUD_URL=http://127.0.0.1:8787
    cloudUrl: process.env.SACADO_CLOUD_URL || undefined,
    pronoteEntLogin
  }
}
