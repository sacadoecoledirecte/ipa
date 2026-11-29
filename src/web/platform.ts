// Plateforme « navigateur » pour le cœur (src/core) : le site web (PC, téléphone, iPhone) et
// l'appli Android (Capacitor), qui affiche le même site dans une WebView.
//
// - Requêtes : sur Android, en natif (pas de restriction CORS) ; dans un navigateur, via le
//   petit relais du serveur (server/proxy.mjs), car EcoleDirecte n'autorise pas les autres sites.
// - Stockage : IndexedDB ; identifiants chiffrés (AES-GCM) avec une clé non exportable.

import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { classifyOllama, ollamaOffline } from '../core/ollama'
import type { HttpRequest, HttpResponse, OllamaRequest, OllamaTransport, PickedFile, Platform, PlatformKind } from '../core/platform'
import { base64ToBytes, bytesToBase64, fromUtf8, utf8, uuid } from '../core/util'
import { extensionHttp, extensionVersion, viaExtension } from './extension'
import { idb } from './idb'

const native = Capacitor.isNativePlatform()
const kind: PlatformKind = native ? (Capacitor.getPlatform() === 'ios' ? 'ios' : 'android') : 'web'

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

function timeoutSignal(ms: number): AbortSignal {
  if ('timeout' in AbortSignal) return AbortSignal.timeout(ms)
  const c = new AbortController()
  setTimeout(() => c.abort(new DOMException('timeout', 'TimeoutError')), ms)
  return c.signal
}

// ------------------------------------------------------------------- HTTP

/** Plusieurs Set-Cookie arrivent collés par « , » sur Android (attention aux dates « Thu, 01 Jan »). */
function splitSetCookie(v: string | undefined): string[] {
  if (!v) return []
  return v.split(/,\s*(?=[^;,=\s]+=[^;,]*)/).map((s) => s.trim()).filter(Boolean)
}

async function nativeHttp(req: HttpRequest): Promise<HttpResponse> {
  const timeout = req.timeoutMs ?? 20_000
  let r
  try {
    r = await CapacitorHttp.request({
      url: req.url,
      method: req.method,
      headers: req.headers ?? {},
      data: req.body,
      responseType: req.binary ? 'arraybuffer' : 'text',
      connectTimeout: timeout,
      readTimeout: timeout,
      disableRedirects: req.redirect === 'manual'
    })
  } catch (e) {
    const msg = String((e as Error)?.message ?? e)
    const err = new Error(msg)
    if (/timed? ?out/i.test(msg)) err.name = 'TimeoutError'
    throw err
  }
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(r.headers ?? {})) headers[k.toLowerCase()] = String(v)
  const isJson = (headers['content-type'] ?? '').includes('json')
  // Les réponses JSON arrivent déjà décodées ; les autres en texte, ou en base64 si binaire.
  const text = typeof r.data === 'string' ? (req.binary && !isJson && r.status < 400 ? '' : r.data) : JSON.stringify(r.data ?? null)
  let bytes: Uint8Array | undefined
  if (req.binary) bytes = text || isJson || r.status >= 400 ? utf8(text) : base64ToBytes(String(r.data ?? ''))
  return { status: r.status, headers, setCookies: splitSetCookie(headers['set-cookie']), text, bytes }
}

// À la racine du site, quelle que soit la page ouverte (/notes/vie-scolaire…).
const PROXY = (import.meta.env.VITE_PROXY_URL as string | undefined) || new URL(`${import.meta.env.BASE_URL}proxy`, location.origin).toString()

async function proxyHttp(req: HttpRequest): Promise<HttpResponse> {
  const res = await fetch(`${PROXY}?url=${encodeURIComponent(req.url)}`, {
    method: req.method,
    headers: {
      'X-Sacado-Headers': encodeURIComponent(JSON.stringify(req.headers ?? {})),
      ...(req.redirect === 'manual' ? { 'X-Sacado-Redirect': 'manual' } : {}),
      ...(req.body !== undefined ? { 'Content-Type': 'text/plain;charset=UTF-8' } : {})
    },
    body: req.body,
    cache: 'no-store',
    signal: timeoutSignal(req.timeoutMs ?? 20_000)
  })
  if (res.status === 502 && res.headers.get('x-sacado-proxy') === 'error') {
    throw new Error(await res.text())
  }
  const headers: Record<string, string> = {}
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v
  })
  let setCookies: string[] = []
  try {
    setCookies = JSON.parse(decodeURIComponent(headers['x-sacado-set-cookie'] ?? '%5B%5D')) as string[]
  } catch {
    /* en-tête absent ou abîmé */
  }
  if (req.binary) {
    const bytes = new Uint8Array(await res.arrayBuffer())
    const text = (headers['content-type'] ?? '').includes('json') ? fromUtf8(bytes) : ''
    return { status: res.status, headers, setCookies, text, bytes }
  }
  return { status: res.status, headers, setCookies, text: await res.text() }
}

/** Requêtes vers le site lui-même (API de partage) : directes, sans passer par le relais. */
async function sameOriginHttp(req: HttpRequest): Promise<HttpResponse> {
  const res = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body,
    cache: 'no-store',
    signal: timeoutSignal(req.timeoutMs ?? 20_000)
  })
  const headers: Record<string, string> = {}
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v
  })
  if (req.binary) {
    const bytes = new Uint8Array(await res.arrayBuffer())
    const text = (headers['content-type'] ?? '').includes('json') ? fromUtf8(bytes) : ''
    return { status: res.status, headers, setCookies: [], text, bytes }
  }
  return { status: res.status, headers, setCookies: [], text: await res.text() }
}

function webHttp(req: HttpRequest): Promise<HttpResponse> {
  try {
    if (new URL(req.url).origin === location.origin) return sameOriginHttp(req)
  } catch {
    /* adresse invalide : le relais répondra */
  }
  // EcoleDirecte refuse le relais du serveur : avec l'extension Sacado, la requête part du navigateur.
  if (viaExtension(req.url) && extensionVersion()) return extensionHttp(req)
  return proxyHttp(req)
}

/** Serveur de partage : le site lui-même dans un navigateur, le site en ligne dans l'appli Android. */
const CLOUD_URL = (import.meta.env.VITE_CLOUD_URL as string | undefined) || (native ? undefined : location.origin)

// ---------------------------------------------------------------- Secrets

const subtle: SubtleCrypto | undefined = globalThis.crypto?.subtle

async function secretKey(): Promise<CryptoKey> {
  let key = await idb.get<CryptoKey>('keys', 'main')
  if (!key) {
    key = await subtle!.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await idb.set('keys', 'main', key)
  }
  return key
}

interface SealedSecret {
  iv?: Uint8Array
  data?: ArrayBuffer
  /** Sans HTTPS (site ouvert en http:// sur le réseau local), le navigateur ne chiffre pas. */
  plain?: string
}

// ------------------------------------------------------------ Notifications

const clickHandlers = new Map<string, () => void>()

export function handleNotificationClick(tag: string): void {
  clickHandlers.get(tag)?.()
  clickHandlers.delete(tag)
}

let nativeListener = false
async function nativeNotify(title: string, body: string, onClick: () => void): Promise<void> {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  if (!nativeListener) {
    nativeListener = true
    await LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
      handleNotificationClick(String(e.notification.extra?.tag ?? ''))
    })
  }
  const perm = await LocalNotifications.checkPermissions()
  if (perm.display !== 'granted') return
  const tag = uuid()
  clickHandlers.set(tag, onClick)
  await LocalNotifications.schedule({
    notifications: [{ id: Math.floor(Math.random() * 2_000_000_000), title, body, extra: { tag }, smallIcon: 'ic_stat_sacado' }]
  })
}

function webNotify(title: string, body: string, onClick: () => void): void {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const tag = uuid()
  clickHandlers.set(tag, onClick)
  const options: NotificationOptions = { body, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag, data: { tag } }
  try {
    const n = new Notification(title, options)
    n.onclick = () => {
      window.focus()
      handleNotificationClick(tag)
      n.close()
    }
  } catch {
    // Android et iPhone : seules les notifications passant par le service worker sont permises.
    void navigator.serviceWorker?.ready.then((r) => r.showNotification(title, options)).catch(() => undefined)
  }
}

/** Demande l'autorisation d'afficher des notifications (à appeler après un clic). */
export async function requestNotifications(): Promise<boolean> {
  if (native) {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const p = await LocalNotifications.requestPermissions()
    return p.display === 'granted'
  }
  if (!('Notification' in window)) return false
  if (Notification.permission === 'granted') return true
  return (await Notification.requestPermission()) === 'granted'
}

// ----------------------------------------------------------------- Fichiers

async function saveFile(name: string, bytes: Uint8Array, mime: string): Promise<string> {
  if (native) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const path = `telechargements/${name}`
    await Filesystem.writeFile({ path, data: bytesToBase64(bytes), directory: Directory.Cache, recursive: true })
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
    const { FileOpener } = await import('@capacitor-community/file-opener')
    try {
      await FileOpener.open({ filePath: uri, contentType: mime || 'application/octet-stream', openWithDefault: true })
    } catch {
      // Aucune appli pour ce type de fichier : on propose de le partager / l'enregistrer.
      const { Share } = await import('@capacitor/share')
      await Share.share({ title: name, files: [uri] })
    }
    return name
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime || 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return name
}

/**
 * Fenêtre de choix de fichiers (par défaut : photos, PDF, notes ; « *\/* » : tous les fichiers, pour le Cloud).
 * Un fichier trop lourd n'est pas lu : il arrive vide, avec sa taille (`size`).
 */
export function pickFiles(accept = 'image/*,.pdf,application/pdf,.txt,.md,text/plain', max = 12): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    if (accept !== '*/*') input.accept = accept
    let done = false
    const finish = async (): Promise<void> => {
      if (done) return
      done = true
      const files = [...(input.files ?? [])].slice(0, max)
      resolve(
        await Promise.all(
          files.map(async (f) => ({
            name: f.name,
            mime: f.type,
            size: f.size,
            bytes: f.size > MAX_PICKED ? new Uint8Array(0) : new Uint8Array(await f.arrayBuffer())
          }))
        )
      )
    }
    input.addEventListener('change', () => void finish())
    input.addEventListener('cancel', () => void finish())
    input.click()
  })
}

/** Au-delà, un fichier choisi n'est pas lu (refusé ensuite avec un message clair). */
const MAX_PICKED = 40 * 1024 * 1024

async function prepareImage(bytes: Uint8Array, mime: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }))
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
  return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg' } : null
}

async function pdfToText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(bytes)
  const { text } = await extractText(pdf, { mergePages: true })
  return Array.isArray(text) ? text.join('\n') : text
}

// ------------------------------------------------------------------ Ollama

/** Ollama sur ce même ordinateur (site ouvert sur le PC, avec OLLAMA_ORIGINS autorisant le site). */
const OLLAMA = 'http://127.0.0.1:11434'

/** Sur le site, on ne contacte Ollama que si l'élève l'a demandé (sinon Chrome réclame l'accès au réseau local). */
export const OLLAMA_OPT_IN = 'sacado:ollama-web'

function ollamaAllowed(): boolean {
  try {
    return localStorage.getItem(OLLAMA_OPT_IN) === '1'
  } catch {
    return false
  }
}

async function ollamaFetch(o: OllamaRequest): Promise<Response> {
  if (native || !ollamaAllowed()) throw ollamaOffline()
  let res: Response
  try {
    res = await fetch(`${OLLAMA}${o.path}`, {
      method: o.method,
      headers: o.body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: o.signal ?? (o.timeoutMs ? timeoutSignal(o.timeoutMs) : undefined)
    })
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' && o.signal?.aborted) throw new Error('Génération annulée.')
    throw ollamaOffline()
  }
  if (res.status >= 400) {
    let msg = `HTTP ${res.status}`
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg
    } catch {
      /* corps non JSON */
    }
    throw classifyOllama(msg)
  }
  return res
}

const webOllama: OllamaTransport = {
  async request<T>(o: OllamaRequest): Promise<T> {
    const res = await ollamaFetch(o)
    const text = await res.text()
    return (text ? JSON.parse(text) : {}) as T
  },
  async stream(o, onEvent) {
    const res = await ollamaFetch(o)
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line) continue
        let e: Record<string, unknown>
        try {
          e = JSON.parse(line) as Record<string, unknown>
        } catch {
          continue
        }
        if (typeof e.error === 'string') {
          void reader.cancel()
          throw classifyOllama(e.error)
        }
        onEvent(e)
      }
    }
  }
}

// --------------------------------------------------------------- Plateforme

const journal: string[] = []

export function webLog(): string[] {
  return journal
}

export function createWebPlatform(): Platform {
  return {
    kind,
    userAgent: DESKTOP_UA,
    nativeCookies: native,
    http: native ? nativeHttp : webHttp,
    // Android : les cookies d'EcoleDirecte sont gardés par le téléphone, pas par le cœur.
    cookieHeader: native
      ? async (url) => {
          const { CapacitorCookies } = await import('@capacitor/core')
          const map = await CapacitorCookies.getCookies({ url }).catch(() => ({}) as Record<string, string>)
          const pairs = Object.entries(map).filter(([k, v]) => k && v)
          return pairs.length ? pairs.map(([k, v]) => `${k}=${v}`).join('; ') : undefined
        }
      : undefined,
    // Android : Pronote veut exactement ses cookies (« appliMobile=1 » pour la reconnexion par jeton).
    setCookies: native
      ? async (origin, header) => {
          const { CapacitorCookies } = await import('@capacitor/core')
          await CapacitorCookies.clearCookies({ url: origin }).catch(() => undefined)
          for (const pair of (header ?? '').split(';')) {
            const eq = pair.indexOf('=')
            if (eq <= 0) continue
            await CapacitorCookies.setCookie({ url: origin, key: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() })
          }
        }
      : undefined,
    cloudUrl: CLOUD_URL,
    persist: {
      async read(name) {
        return (await idb.get<string>('files', name)) ?? null
      },
      write: (name, content) => idb.set('files', name, content),
      remove: (name) => idb.delete('files', name)
    },
    secrets: {
      available: () => true,
      async read(name) {
        const s = await idb.get<SealedSecret>('files', `secret:${name}`)
        if (!s) return null
        if (s.plain !== undefined) return s.plain
        if (!subtle || !s.iv || !s.data) return null
        const clear = await subtle.decrypt({ name: 'AES-GCM', iv: s.iv as BufferSource }, await secretKey(), s.data)
        return fromUtf8(new Uint8Array(clear))
      },
      async write(name, value) {
        if (!subtle) {
          await idb.set('files', `secret:${name}`, { plain: value } satisfies SealedSecret)
          return
        }
        const iv = crypto.getRandomValues(new Uint8Array(12))
        const data = await subtle.encrypt({ name: 'AES-GCM', iv }, await secretKey(), utf8(value) as BufferSource)
        await idb.set('files', `secret:${name}`, { iv, data } satisfies SealedSecret)
      },
      remove: (name) => idb.delete('files', `secret:${name}`)
    },
    log(line) {
      journal.push(`${new Date().toISOString()} ${line}`)
      if (journal.length > 400) journal.splice(0, journal.length - 400)
      if (import.meta.env.DEV) console.debug('[sacado]', line)
    },
    notify(title, body, onClick) {
      if (native) void nativeNotify(title, body, onClick).catch(() => undefined)
      else webNotify(title, body, onClick)
    },
    saveFile,
    prepareImage,
    pdfToText,
    ollama: webOllama
  }
}
