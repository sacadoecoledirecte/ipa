// Transport vers Ollama pour l'appli Windows.
//
// On passe par node:http plutôt que fetch : sur un processeur sans carte graphique compatible,
// le modèle peut mettre plus d'une minute à lire les cours avant d'écrire le premier mot, et
// fetch coupe les connexions silencieuses au bout de 5 minutes.

import http from 'node:http'
import { classifyOllama, ollamaOffline } from '../core/ollama'
import type { OllamaRequest, OllamaTransport } from '../core/platform'

const HOST = '127.0.0.1'
const PORT = 11434

function networkError(e: Error): Error {
  if (e.name === 'AbortError') return new Error('Génération annulée.')
  const code = (e as NodeJS.ErrnoException).code
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || e.message === 'timeout') return ollamaOffline()
  return e
}

/** Requête simple : renvoie le JSON de la réponse. */
function request<T>(o: OllamaRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const payload = o.body === undefined ? undefined : JSON.stringify(o.body)
    const req = http.request(
      {
        host: HOST,
        port: PORT,
        method: o.method,
        path: o.path,
        headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {},
        signal: o.signal,
        timeout: o.timeoutMs
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let json: unknown = {}
          try {
            json = text ? JSON.parse(text) : {}
          } catch {
            /* réponse vide ou non JSON */
          }
          if ((res.statusCode ?? 500) >= 400) {
            const msg = (json as { error?: string }).error ?? `HTTP ${res.statusCode}`
            reject(classifyOllama(msg))
          } else resolve(json as T)
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', (e) => reject(networkError(e)))
    if (payload) req.write(payload)
    req.end()
  })
}

/** Requête en flux NDJSON (une ligne JSON par événement). */
function stream(o: OllamaRequest, onEvent: (e: Record<string, unknown>) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(o.body ?? {})
    const req = http.request(
      {
        host: HOST,
        port: PORT,
        method: o.method,
        path: o.path,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        signal: o.signal
      },
      (res) => {
        let buffer = ''
        let failed = false
        const status = res.statusCode ?? 500
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          buffer += chunk
          let nl: number
          while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim()
            buffer = buffer.slice(nl + 1)
            if (!line || failed) continue
            try {
              const e = JSON.parse(line) as Record<string, unknown>
              if (typeof e.error === 'string') {
                failed = true
                reject(classifyOllama(e.error))
                req.destroy()
                return
              }
              onEvent(e)
            } catch {
              /* ligne incomplète ou invalide : ignorée */
            }
          }
        })
        res.on('end', () => {
          if (failed) return
          if (status >= 400) {
            let msg = `HTTP ${status}`
            try {
              msg = (JSON.parse(buffer) as { error?: string }).error ?? msg
            } catch {
              /* corps non JSON */
            }
            reject(classifyOllama(msg))
          } else resolve()
        })
        res.on('error', (e) => !failed && reject(networkError(e)))
      }
    )
    req.on('error', (e) => reject(networkError(e)))
    req.write(payload)
    req.end()
  })
}

export const nodeOllama: OllamaTransport = { request, stream }
