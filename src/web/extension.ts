// Extension « Sacado » pour navigateur (dossier extension/) : sur le site, les requêtes vers EcoleDirecte
// partent du navigateur de l'élève, comme sur le site officiel, au lieu de passer par le relais du
// serveur (qu'EcoleDirecte refuse depuis novembre 2026).
//
// Échange avec l'extension : son script de contenu (extension/content.js) marque la page
// (<html data-sacado-extension="1.0.0">) avant que nos scripts ne démarrent, puis relaie les messages
// window.postMessage ↔ l'extension, qui fait la requête (extension/background.js).

import type { HttpRequest, HttpResponse } from '../core/platform'
import { base64ToBytes, fromUtf8 } from '../core/util'

const CHANNEL = 'sacado-ext'

/** Adresses qui passent par l'extension (les mêmes que celles qu'elle accepte). */
export function viaExtension(url: string): boolean {
  return /^https:\/\/(api|doc\d*)\.ecoledirecte\.com\//i.test(url)
}

/** Version de l'extension installée, ou null. */
export function extensionVersion(): string | null {
  if (typeof document === 'undefined') return null
  return document.documentElement.dataset.sacadoExtension || null
}

interface ExtResponse {
  status?: number
  headers?: Record<string, string>
  setCookies?: string[]
  text?: string
  base64?: string
  error?: string
  timeout?: boolean
}

let seq = 0
const waiting = new Map<number, (r: ExtResponse) => void>()
let listening = false

function listen(): void {
  if (listening) return
  listening = true
  window.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== window || e.origin !== location.origin) return
    const d = e.data as { channel?: string; dir?: string; id?: number; res?: ExtResponse } | null
    if (d?.channel !== CHANNEL || d.dir !== 'from-ext' || typeof d.id !== 'number') return
    const done = waiting.get(d.id)
    waiting.delete(d.id)
    done?.(d.res ?? { error: 'Réponse vide de l’extension.' })
  })
}

export async function extensionHttp(req: HttpRequest): Promise<HttpResponse> {
  listen()
  const id = ++seq
  const timeoutMs = req.timeoutMs ?? 20_000
  const res = await new Promise<ExtResponse>((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      resolve({ error: 'timeout', timeout: true })
    }, timeoutMs + 5_000)
    waiting.set(id, (r) => {
      clearTimeout(timer)
      resolve(r)
    })
    window.postMessage({ channel: CHANNEL, dir: 'to-ext', id, req: { ...req, timeoutMs } }, location.origin)
  })
  if (res.error || typeof res.status !== 'number') {
    const err = new Error(res.error === 'timeout' || res.timeout ? 'timeout' : `Extension Sacado : ${res.error ?? 'réponse invalide'}`)
    if (res.timeout || res.error === 'timeout') err.name = 'TimeoutError'
    throw err
  }
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(res.headers ?? {})) headers[k.toLowerCase()] = v
  if (req.binary) {
    const bytes = res.base64 !== undefined ? base64ToBytes(res.base64) : new Uint8Array()
    const text = (headers['content-type'] ?? '').includes('json') ? fromUtf8(bytes) : ''
    return { status: res.status, headers, setCookies: res.setCookies ?? [], text, bytes }
  }
  return { status: res.status, headers, setCookies: res.setCookies ?? [], text: res.text ?? '' }
}
