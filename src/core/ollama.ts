// IA gratuite qui tourne sur le PC grâce à Ollama (https://ollama.com).
// Ollama expose une API HTTP locale sur le port 11434 ; rien ne sort de l'ordinateur.
// Le transport (node:http dans l'appli Windows, fetch ailleurs) est fourni par la plateforme.

import type { LocalAiStatus, PullProgress } from '../shared/types'
import { platform } from './platform'

export class OllamaError extends Error {
  constructor(
    message: string,
    public readonly kind: 'offline' | 'missing-model' | 'other'
  ) {
    super(message)
    this.name = 'OllamaError'
  }
}

export function isValidModelName(name: string): boolean {
  return /^[\w.-]+(\/[\w.-]+)?(:[\w.-]+)?$/.test(name) && name.length <= 100
}

/** Ollama injoignable. */
export function ollamaOffline(): OllamaError {
  return new OllamaError('Ollama n’est pas lancé sur ce PC. Ouvre-le (ou installe-le depuis ollama.com), puis réessaie.', 'offline')
}

/** Convertit un message d'erreur d'Ollama en erreur compréhensible. */
export function classifyOllama(msg: string): Error {
  if (/not found|pull/i.test(msg) && /model/i.test(msg)) {
    return new OllamaError('Ce modèle n’est pas encore téléchargé : va dans Paramètres → IA de révision.', 'missing-model')
  }
  if (/memory|ram/i.test(msg)) {
    return new OllamaError('Pas assez de mémoire pour ce modèle. Choisis-en un plus petit dans les Paramètres.', 'other')
  }
  return new OllamaError(`Ollama : ${msg}`, 'other')
}

// ------------------------------------------------------------------ API

export async function ollamaStatus(): Promise<LocalAiStatus> {
  try {
    const v = await platform().ollama.request<{ version?: string }>({ method: 'GET', path: '/api/version', timeoutMs: 1500 })
    const tags = await platform().ollama.request<{ models?: Array<{ name: string; size: number }> }>({ method: 'GET', path: '/api/tags', timeoutMs: 3000 })
    return {
      running: true,
      version: v.version,
      models: (tags.models ?? []).map((m) => ({ name: m.name, size: m.size })).sort((a, b) => a.name.localeCompare(b.name))
    }
  } catch {
    return { running: false, models: [] }
  }
}

/** « gemma4:e4b » est installé si Ollama le liste (avec ou sans « :latest »). */
export function hasModel(status: LocalAiStatus, model: string): boolean {
  const want = model.includes(':') ? model : `${model}:latest`
  return status.models.some((m) => m.name === want || m.name === model)
}

const capabilities = new Map<string, string[]>()

export async function modelCapabilities(model: string): Promise<string[]> {
  const hit = capabilities.get(model)
  if (hit) return hit
  const info = await platform().ollama.request<{ capabilities?: string[] }>({ method: 'POST', path: '/api/show', body: { model }, timeoutMs: 10_000 })
  const caps = info.capabilities ?? []
  capabilities.set(model, caps)
  return caps
}

const pulls = new Map<string, AbortController>()

export async function ollamaPull(model: string, onProgress: (p: PullProgress) => void): Promise<void> {
  if (!isValidModelName(model)) throw new Error('Nom de modèle invalide.')
  if (pulls.has(model)) return
  const controller = new AbortController()
  pulls.set(model, controller)
  try {
    await platform().ollama.stream({ method: 'POST', path: '/api/pull', body: { model, stream: true }, signal: controller.signal }, (e) => {
      onProgress({
        model,
        status: String(e.status ?? ''),
        completed: typeof e.completed === 'number' ? e.completed : undefined,
        total: typeof e.total === 'number' ? e.total : undefined
      })
    })
    capabilities.delete(model)
    onProgress({ model, status: 'success', done: true })
  } catch (e) {
    const msg = controller.signal.aborted ? 'Téléchargement annulé.' : e instanceof Error ? e.message : String(e)
    onProgress({ model, status: 'error', done: true, error: msg })
    throw new Error(msg)
  } finally {
    pulls.delete(model)
  }
}

export function cancelPull(model: string): void {
  pulls.get(model)?.abort()
}

export async function ollamaDelete(model: string): Promise<void> {
  if (!isValidModelName(model)) throw new Error('Nom de modèle invalide.')
  await platform().ollama.request({ method: 'DELETE', path: '/api/delete', body: { model }, timeoutMs: 30_000 })
  capabilities.delete(model)
}

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
  images?: string[]
}

export interface OllamaChatOptions {
  model: string
  messages: OllamaMessage[]
  schema?: Record<string, unknown>
  /** Réponse en JSON, sans schéma. */
  json?: boolean
  maxTokens: number
  contextTokens: number
  signal: AbortSignal
  onDelta?: (text: string) => void
}

/** Discussion en flux ; renvoie le texte complet et le nombre de jetons. */
export async function ollamaChat(o: OllamaChatOptions): Promise<{ text: string; promptTokens: number; outputTokens: number }> {
  let caps: string[] = []
  try {
    caps = await modelCapabilities(o.model)
  } catch (e) {
    if (e instanceof OllamaError) throw e
  }
  let text = ''
  let promptTokens = 0
  let outputTokens = 0
  await platform().ollama.stream(
    {
      method: 'POST',
      path: '/api/chat',
      signal: o.signal,
      body: {
        model: o.model,
        messages: o.messages,
        stream: true,
        // Pas de « réflexion » visible : plus rapide sur un PC, et la réponse arrive directement.
        ...(caps.includes('thinking') ? { think: false } : {}),
        ...(o.schema ? { format: o.schema } : o.json ? { format: 'json' } : {}),
        keep_alive: '10m',
        options: { num_ctx: o.contextTokens, num_predict: o.maxTokens, temperature: o.schema || o.json ? 0.3 : 0.5 }
      }
    },
    (e) => {
      const msg = e.message as { content?: string } | undefined
      if (msg?.content) {
        text += msg.content
        o.onDelta?.(msg.content)
      }
      if (e.done) {
        promptTokens = Number(e.prompt_eval_count ?? 0)
        outputTokens = Number(e.eval_count ?? 0)
      }
    }
  )
  return { text, promptTokens, outputTokens }
}

export async function supportsImages(model: string): Promise<boolean> {
  try {
    return (await modelCapabilities(model)).includes('vision')
  } catch {
    return false
  }
}
