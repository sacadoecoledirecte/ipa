// IA Gemini (Google) avec la clé API de l'élève, par l'API REST « generateContent » de Google.
//
// L'appel part directement de l'appareil (PC, site, téléphone) : l'API de Google accepte les
// requêtes venant d'une page web (CORS), le relais n'est donc pas nécessaire. Les réponses
// arrivent toujours en flux (SSE) : la fiche s'affiche au fil de l'eau, et la connexion reste
// active pendant les longues générations (quiz, flashcards).
//
// Offre gratuite (doc Google, novembre 2026) : Gemini 3.8 Flash, 3.6 Flash et 3.5 Flash-Lite, avec
// des limites par minute et par jour, propres à chaque modèle. Le quota du jour repart à zéro à
// minuit heure du Pacifique (vers 9 h à Paris).

import type { GeminiModel } from '../shared/types'
import { modelLabel } from '../shared/subjects'

const API = 'https://generativelanguage.googleapis.com/v1beta'
/** Page de Google AI Studio où l'on crée une clé API. */
export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey'

export interface GeminiPart {
  text?: string
  inlineData?: { mimeType: string; data: string }
}

export interface GeminiContent {
  role: 'user' | 'model'
  parts: GeminiPart[]
}

export interface GeminiRequest {
  key: string
  model: GeminiModel
  system: string
  contents: GeminiContent[]
  /** Jetons de réponse, réflexion comprise. */
  maxTokens: number
  effort: 'low' | 'medium' | 'high'
  /** Schéma JSON de la réponse (fiche, quiz, flashcards). */
  schema?: Record<string, unknown>
  /** Réponse en JSON, sans schéma. */
  json?: boolean
  signal: AbortSignal
  onDelta?: (text: string) => void
}

export interface GeminiResult {
  text: string
  model: string
  promptTokens: number
  outputTokens: number
  thoughtTokens: number
}

/**
 * Ce qui a coincé, pour décider de la suite : avec `quota-day`, `quota-minute`, `model` ou `busy`,
 * un autre modèle Gemini peut encore répondre (chaque modèle a ses propres limites gratuites).
 */
export type GeminiErrorKind = 'key' | 'quota-day' | 'quota-minute' | 'model' | 'busy' | 'blocked' | 'too-long' | 'network' | 'cancelled' | 'other'

/** Erreur de l'API Gemini, avec un message en français pour l'élève. */
export class GeminiError extends Error {
  readonly kind: GeminiErrorKind
  readonly status: number
  constructor(message: string, kind: GeminiErrorKind, status = 0) {
    super(message)
    this.name = 'GeminiError'
    this.kind = kind
    this.status = status
  }
}

/** Erreurs après lesquelles on peut essayer un autre modèle Gemini. */
export function canTryAnotherModel(e: unknown): boolean {
  return e instanceof GeminiError && ['quota-day', 'quota-minute', 'model', 'busy'].includes(e.kind)
}

// ----------------------------------------------------------------- Erreurs

interface ErrorDetail {
  '@type'?: string
  reason?: string
  retryDelay?: string
  violations?: Array<{ quotaId?: string; quotaMetric?: string }>
}

interface ErrorBody {
  error?: { code?: number | string; message?: string; status?: string; details?: ErrorDetail[] }
}

function apiError(status: number, body: ErrorBody | null, model: string): GeminiError {
  const err = body?.error ?? {}
  const message = err.message ?? ''
  const low = message.toLowerCase()
  const details = err.details ?? []
  const reasons = details.map((d) => d.reason ?? '')
  // L'API renvoie soit les codes Google classiques (« INVALID_ARGUMENT »), soit des codes courts (« quota_exceeded »).
  const code = String(err.status ?? (typeof err.code === 'string' ? err.code : '')).toUpperCase()
  const label = modelLabel(model)

  if (low.includes('leaked')) {
    return new GeminiError(
      'Google a bloqué cette clé car elle a été signalée comme divulguée. Crée une nouvelle clé sur aistudio.google.com et colle-la dans les Paramètres.',
      'key',
      status
    )
  }
  if (
    reasons.includes('API_KEY_INVALID') ||
    status === 401 ||
    code === 'UNAUTHENTICATED' ||
    code === 'AUTHENTICATION' ||
    low.includes('api key not valid') ||
    low.includes('api key expired')
  ) {
    return new GeminiError(
      'Ta clé API Gemini a été refusée par Google. Vérifie qu’elle est copiée en entier, ou crées-en une nouvelle sur aistudio.google.com.',
      'key',
      status
    )
  }
  if (status === 429 || code === 'RESOURCE_EXHAUSTED' || code === 'QUOTA_EXCEEDED' || code === 'RATE_LIMIT_EXCEEDED' || code === 'TOO_MANY_REQUESTS') {
    const quotaIds = details.flatMap((d) => d.violations ?? []).map((v) => `${v.quotaId ?? ''} ${v.quotaMetric ?? ''}`)
    const daily = code === 'QUOTA_EXCEEDED' || quotaIds.some((q) => /per ?day|daily/i.test(q)) || /per day|daily/i.test(message)
    if (daily) {
      return new GeminiError(
        `Tu as utilisé toute l’offre gratuite du jour pour ${label}. Elle repart à zéro vers 9 h (heure de Paris). En attendant, choisis un autre modèle Gemini dans les Paramètres.`,
        'quota-day',
        status
      )
    }
    const delay = details.find((d) => d.retryDelay)?.retryDelay
    const seconds = delay ? Math.ceil(parseFloat(delay)) : 0
    return new GeminiError(
      `Trop de demandes en peu de temps pour l’offre gratuite de Gemini. ${seconds > 0 && seconds < 600 ? `Réessaie dans ${seconds} s.` : 'Attends une minute et réessaie.'}`,
      'quota-minute',
      status
    )
  }
  if (status === 402 || code === 'PAYMENT_REQUIRED') {
    return new GeminiError('Ton crédit Google prépayé est épuisé. Recharge-le sur aistudio.google.com.', 'other', status)
  }
  if (status === 404 || code === 'NOT_FOUND' || code === 'MODEL_NOT_FOUND') {
    return new GeminiError(`${label} n’est pas disponible avec ta clé. Choisis un autre modèle Gemini dans les Paramètres.`, 'model', status)
  }
  if (code === 'FAILED_PRECONDITION') {
    if (/location|region|country/.test(low)) {
      return new GeminiError('Google n’autorise pas Gemini depuis ton pays avec cette clé.', 'key', status)
    }
    return new GeminiError(
      'L’offre gratuite de Gemini n’est pas ouverte pour ce compte Google (Google demande parfois de vérifier le projet). Ouvre aistudio.google.com pour voir ce qui manque.',
      'key',
      status
    )
  }
  if (status === 403 || code === 'PERMISSION_DENIED') {
    return new GeminiError(
      'Ta clé n’a pas accès à Gemini (projet Google restreint ou à vérifier). Ouvre aistudio.google.com pour régler ça, ou crée une nouvelle clé.',
      'key',
      status
    )
  }
  if (status === 413 || /payload size|request too large|too large|exceeds the maximum number of tokens/.test(low)) {
    return new GeminiError('Trop de documents d’un coup pour Gemini : décoche-en quelques-uns et réessaie.', 'too-long', status)
  }
  if (status >= 500) {
    return new GeminiError(`Gemini est surchargé ou en panne en ce moment (erreur ${status}). Réessaie dans quelques minutes.`, 'busy', status)
  }
  if (status === 400) {
    return new GeminiError(`Demande refusée par Gemini : ${message || 'requête invalide'}`, 'other', status)
  }
  return new GeminiError(`Erreur de l’API Gemini (${status || '?'}).`, 'other', status)
}

function networkError(e: unknown, signal?: AbortSignal): GeminiError {
  if (e instanceof GeminiError) return e
  if (signal?.aborted) return new GeminiError('Génération annulée.', 'cancelled')
  return new GeminiError('Impossible de joindre Google (Gemini). Vérifie ta connexion internet.', 'network')
}

// ----------------------------------------------------------------- Réponse

interface Chunk extends ErrorBody {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }
  modelVersion?: string
}

const BLOCKED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'IMAGE_SAFETY', 'LANGUAGE'])

/** Assemble les morceaux reçus en flux. */
class Answer {
  text = ''
  finishReason = ''
  blockReason = ''
  modelVersion = ''
  usage: NonNullable<Chunk['usageMetadata']> = {}

  /** Ajoute un morceau et renvoie le texte nouveau (sans la réflexion du modèle). */
  add(chunk: Chunk): string {
    if (chunk.promptFeedback?.blockReason) this.blockReason = chunk.promptFeedback.blockReason
    if (chunk.usageMetadata) this.usage = chunk.usageMetadata
    if (chunk.modelVersion) this.modelVersion = chunk.modelVersion
    const candidate = chunk.candidates?.[0]
    if (candidate?.finishReason) this.finishReason = candidate.finishReason
    const delta = (candidate?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
    this.text += delta
    return delta
  }

  result(r: GeminiRequest): GeminiResult {
    if (this.blockReason) {
      throw new GeminiError('Gemini a refusé cette demande (filtre de Google). Essaie de reformuler le sujet ou de retirer certains documents.', 'blocked')
    }
    if (BLOCKED.has(this.finishReason)) {
      throw new GeminiError('Gemini a arrêté sa réponse (filtre de Google). Essaie de reformuler le sujet ou de retirer certains documents.', 'blocked')
    }
    if (this.finishReason === 'RECITATION') {
      throw new GeminiError('Gemini a arrêté sa réponse car elle recopiait un texte protégé. Réessaie, ou reformule le sujet.', 'blocked')
    }
    if (this.finishReason === 'MAX_TOKENS' && (r.schema || r.json || !this.text.trim())) {
      throw new GeminiError('La réponse était trop longue. Réessaie avec moins de documents.', 'too-long')
    }
    return {
      text: this.text,
      model: r.model,
      promptTokens: this.usage.promptTokenCount ?? 0,
      outputTokens: this.usage.candidatesTokenCount ?? 0,
      thoughtTokens: this.usage.thoughtsTokenCount ?? 0
    }
  }
}

/** Lit un flux SSE (« data: {…} » séparés par une ligne vide) et appelle `onData` pour chaque événement. */
async function readSse(body: ReadableStream<Uint8Array>, onData: (data: string) => void): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let data: string[] = []
  const line = (raw: string): void => {
    const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (l === '') {
      if (data.length) onData(data.join('\n'))
      data = []
    } else if (l.startsWith('data:')) {
      data.push(l.slice(5).trimStart())
    }
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let i: number
    while ((i = buffer.indexOf('\n')) >= 0) {
      line(buffer.slice(0, i))
      buffer = buffer.slice(i + 1)
    }
  }
  buffer += decoder.decode()
  if (buffer) line(buffer)
  line('')
}

// -------------------------------------------------------------------- API

export async function geminiGenerate(r: GeminiRequest): Promise<GeminiResult> {
  const body = {
    systemInstruction: { parts: [{ text: r.system }] },
    contents: r.contents,
    generationConfig: {
      maxOutputTokens: r.maxTokens,
      thinkingConfig: { thinkingLevel: r.effort.toUpperCase() },
      ...(r.schema ? { responseMimeType: 'application/json', responseJsonSchema: r.schema } : r.json ? { responseMimeType: 'application/json' } : {})
    }
  }
  const answer = new Answer()
  try {
    const res = await fetch(`${API}/models/${encodeURIComponent(r.model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': r.key },
      body: JSON.stringify(body),
      signal: r.signal
    })
    if (!res.ok || !res.body) throw apiError(res.status, (await res.json().catch(() => null)) as ErrorBody | null, r.model)
    await readSse(res.body, (data) => {
      let chunk: Chunk
      try {
        chunk = JSON.parse(data) as Chunk
      } catch {
        return
      }
      // Une erreur peut aussi arriver au milieu du flux.
      if (chunk.error) throw apiError(Number(chunk.error.code) || 500, chunk, r.model)
      const delta = answer.add(chunk)
      if (delta) r.onDelta?.(delta)
    })
  } catch (e) {
    throw networkError(e, r.signal)
  }
  return answer.result(r)
}

/** Vérifie une clé auprès de Google (lecture des infos d'un modèle : ne consomme pas de quota de génération). */
export async function geminiCheckKey(key: string, model: GeminiModel): Promise<void> {
  const signal = AbortSignal.timeout(20_000)
  let res: Response
  try {
    res = await fetch(`${API}/models/${encodeURIComponent(model)}`, { headers: { 'x-goog-api-key': key }, signal })
  } catch {
    throw new GeminiError('Impossible de joindre Google (Gemini). Vérifie ta connexion internet.', 'network')
  }
  // 404 : la clé est bonne, c'est le modèle qui manque (on pourra en choisir un autre).
  if (res.ok || res.status === 404) return
  throw apiError(res.status, (await res.json().catch(() => null)) as ErrorBody | null, model)
}
