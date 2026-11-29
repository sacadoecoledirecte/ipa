// Révisions assistées par IA.
//
// Trois moteurs au choix (Paramètres → IA de révision) :
//  - « local » (par défaut, gratuit) : un modèle open source qui tourne sur le PC via Ollama ;
//  - « gemini » (offre gratuite) : l'API de Google avec la clé de l'utilisateur, aussi sur téléphone ;
//  - « claude » (payant) : l'API d'Anthropic avec la clé de l'utilisateur.
//
// 1. prepare() rassemble les sources d'une matière : consigne du contrôle, contenu des séances
//    des 6 dernières semaines (cahier de textes), documents joints par les profs, et pour la
//    matière du site du prof (NSI) : ses séances et les PDF de cours/TP des chapitres concernés.
// 2. L'utilisateur peut ajouter ses propres fichiers (photos du cahier, PDF, notes).
// 3. generate() produit une fiche, un quiz, des flashcards ou démarre une discussion.
//
// Avec Claude ou Gemini, seules les sources cochées sont envoyées (à Anthropic, à Google).
// En local, rien ne sort du PC.

import Anthropic from '@anthropic-ai/sdk'
import {
  CacheKeys,
  type AiKeyProvider,
  type AiModel,
  type AiSource,
  type AiStatus,
  type AiStreamEvent,
  type Attachment,
  type ChatTurn,
  type DayEntry,
  type FileContent,
  type Flashcard,
  type GeminiModel,
  type PracticeKind,
  type PreparedContext,
  type QuizQuestion,
  type RevisionDoc,
  type RevisionKind,
  type RevisionTarget,
  type TeacherSiteData
} from '../shared/types'
import { FICHE_SCHEMA, ficheToMarkdown, fichePrompt, isEmptyFiche, normalizeFiche } from '../shared/fiche'
import { modelLabel } from '../shared/subjects'
import { data } from './data'
import { library } from './library'
import { canTryAnotherModel, geminiCheckKey, geminiGenerate, type GeminiContent, type GeminiPart } from './gemini'
import { hasModel, ollamaChat, ollamaStatus, supportsImages } from './ollama'
import { log, platform, type PickedFile } from './platform'
import { session } from './session'
import { aiKey, cache, GEMINI_MODELS, revisions, settings, type StoredRevision } from './store'
import { cachedSites } from './teacherDetect'
import { chaptersForTopic, hashText, siteMatchesSubject } from './teacherSite'
import { base64Size, base64ToBytes, bytesToBase64, extname, fromUtf8, htmlToText, truncate, uuid, ymd } from './util'

/** Prix en dollars par million de jetons (entrée, sortie). */
const PRICES: Record<AiModel, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5]
}

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const MAX_PDF = 25 * 1024 * 1024
const MAX_IMAGE = 4.5 * 1024 * 1024
/** Les petits modèles locaux ont une mémoire de travail limitée : on borne le texte des cours. */
const LOCAL_TEXT_BUDGET = 40_000
const LOCAL_MAX_IMAGES = 4
/**
 * Gemini reçoit les fichiers dans la requête elle-même, dont la taille est limitée : au-delà de ce
 * total (en base64), les PDF suivants sont envoyés sous forme de texte extrait.
 */
const GEMINI_INLINE_BUDGET = 18 * 1024 * 1024

interface ApiFile {
  data: string
  mime: string
  name: string
}

interface Source extends AiSource {
  text?: string
  attachment?: Attachment
  file?: ApiFile
  /** Texte extrait d'un PDF (pour l'IA locale, qui ne lit pas les PDF directement). */
  pdfText?: string
  /** Document en ligne (site du prof), téléchargé au moment de générer. */
  url?: string
  /** Fichier d'origine (déjà téléchargé pour l'aperçu, ou ajouté par l'élève). */
  raw?: { bytes: Uint8Array; mime: string }
}

/** Le document d'une source, téléchargé une seule fois (aperçu puis génération). */
async function rawOf(s: Source): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (s.raw) return s.raw
  if (s.attachment) {
    const f = await data.fetchFile(s.attachment)
    s.raw = { bytes: f.bytes, mime: f.mime || (extname(s.attachment.name) === '.pdf' ? 'application/pdf' : '') }
  } else if (s.url) {
    const res = await platform().http({ url: s.url, method: 'GET', binary: true, timeoutMs: 90_000 })
    if (res.status !== 200 || !res.bytes) throw new Error(`Document indisponible (HTTP ${res.status}).`)
    s.raw = { bytes: res.bytes, mime: (res.headers['content-type'] ?? '').split(';')[0]!.trim() }
  } else if (s.file) {
    s.raw = { bytes: base64ToBytes(s.file.data), mime: s.file.mime }
  }
  return s.raw ?? null
}

interface Context {
  id: string
  target: RevisionTarget
  sources: Source[]
  createdAt: number
}

const contexts = new Map<string, Context>()
const jobs = new Map<string, AbortController>()
let emit: (e: AiStreamEvent) => void = () => undefined

export function setAiEmitter(fn: (e: AiStreamEvent) => void): void {
  emit = fn
}

// ------------------------------------------------------------- Utilitaires

function frDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y!, m! - 1, d!))
}

function sameSubject(x: { subjectCode: string; subject: string }, t: RevisionTarget): boolean {
  if (x.subjectCode && t.subjectCode) return x.subjectCode === t.subjectCode
  return x.subject === t.subject
}

function publicView(ctx: Context): PreparedContext {
  return {
    contextId: ctx.id,
    target: ctx.target,
    sources: ctx.sources.map(({ id, label, kind, detail, selected }) => ({ id, label, kind, detail, selected }))
  }
}

/** Convertit un fichier pour l'IA : PDF tel quel, images réduites (photos de téléphone) en JPEG. */
async function toApiFile(bytes: Uint8Array, mime: string, name: string): Promise<ApiFile | null> {
  const ext = extname(name)
  if (mime === 'application/pdf' || ext === '.pdf') {
    if (bytes.length > MAX_PDF) throw new Error(`« ${name} » est trop lourd (25 Mo max).`)
    return { data: bytesToBase64(bytes), mime: 'application/pdf', name }
  }
  if (mime.startsWith('image/') || IMAGE_EXT.has(ext)) {
    const small = await platform().prepareImage(bytes, mime).catch(() => null)
    if (small && small.bytes.length <= MAX_IMAGE) return { data: bytesToBase64(small.bytes), mime: small.mime, name }
    // Format que la plateforme ne lit pas (webp, gif) : on l'envoie tel quel s'il n'est pas trop gros.
    const m = ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : mime
    if (bytes.length > MAX_IMAGE) throw new Error(`L'image « ${name} » est trop lourde.`)
    return { data: bytesToBase64(bytes), mime: m, name }
  }
  return null
}

/** Texte d'un PDF (les PDF scannés, qui ne sont que des images, n'en ont pas). */
async function pdfToText(file: ApiFile): Promise<string> {
  const text = await platform().pdfToText(base64ToBytes(file.data))
  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
}

function anthropic(apiKey: string, maxRetries: number): Anthropic {
  // Dans un navigateur (site, appli mobile), l'appel part directement de l'appareil avec la clé de l'élève.
  return new Anthropic({ apiKey, maxRetries, dangerouslyAllowBrowser: platform().kind !== 'desktop' })
}

/** Les clés du compte connecté (chacun a les siennes), chargées au besoin. */
function keysReady(): Promise<void> {
  return aiKey.useAccount(session.account ? String(session.account.id) : null)
}

function claudeClient(): Anthropic {
  const key = aiKey.read('claude')
  if (!key) throw new Error('Ajoute ta clé API Anthropic dans les Paramètres, ou passe à une IA gratuite (Gemini, ou sur ton PC).')
  return anthropic(key, 2)
}

function friendlyError(e: unknown): Error {
  if (e instanceof Anthropic.APIUserAbortError) return new Error('Génération annulée.')
  if (e instanceof Anthropic.AuthenticationError) return new Error('Ta clé API Anthropic a été refusée. Vérifie-la dans les Paramètres.')
  if (e instanceof Anthropic.PermissionDeniedError) return new Error('Ta clé API n’a pas accès à ce modèle. Essaie un autre modèle dans les Paramètres.')
  if (e instanceof Anthropic.RateLimitError) return new Error('Trop de demandes d’un coup (ou crédit épuisé). Réessaie dans un moment.')
  if (e instanceof Anthropic.BadRequestError) {
    const msg = e.message.toLowerCase()
    if (msg.includes('credit') || msg.includes('billing')) return new Error('Ton crédit Anthropic est épuisé. Recharge-le sur console.anthropic.com.')
    return new Error(`Demande refusée par l’API : ${e.message}`)
  }
  if (e instanceof Anthropic.APIConnectionError) return new Error('Impossible de joindre Anthropic. Vérifie ta connexion internet.')
  if (e instanceof Anthropic.APIError) return new Error(`Erreur de l’API Anthropic (${e.status ?? '?'}).`)
  return e instanceof Error ? e : new Error(String(e))
}

// ------------------------------------------------------------- Prompts

function systemPrompt(target: RevisionTarget): string {
  const classe = session.account?.classe ? ` en ${session.account.classe}` : ''
  return [
    `Tu es un professeur particulier bienveillant et exigeant qui aide un élève français${classe} à réviser ${target.subject}.`,
    "Appuie-toi d'abord sur les documents fournis : consignes du professeur, contenu des séances, documents, photos du cahier. Ce sont eux qui définissent ce qui tombera au contrôle.",
    "Si les documents sont incomplets, complète avec le programme officiel français de ce niveau et signale-le brièvement (« Hors des documents fournis : … »).",
    "N'invente jamais de références précises (numéros de page, d'exercices, dates de cours) absentes des documents.",
    'Réponds toujours en français, avec des phrases courtes et un vocabulaire adapté au niveau.',
    'Écris les formules en texte lisible (x², √2, ≤, a/b, π, vecteur AB), jamais en LaTeX.'
  ].join('\n')
}

const TASKS: Record<Exclude<RevisionKind, 'chat'>, (t: RevisionTarget) => string> = {
  fiche: (t) => fichePrompt(t.topic),
  quiz: (t) =>
    `Crée un quiz de 10 questions à choix multiples pour réviser « ${t.topic} ».
Chaque question a 4 propositions, une seule correcte, et une explication courte (1 à 3 phrases) qui dit pourquoi.
« answer » est la position de la bonne réponse dans « choices » (0, 1, 2 ou 3).
Varie les difficultés : 3 faciles, 4 moyennes, 3 difficiles. Mélange la position de la bonne réponse.`,
  flashcards: (t) =>
    `Crée 16 flashcards pour mémoriser « ${t.topic} ».
Recto : une question, un terme ou une notion (court). Verso : la réponse, la définition ou l'explication (1 à 3 phrases, avec un exemple si utile).`
}

const QUIZ_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          choices: { type: 'array', items: { type: 'string' } },
          answer: { type: 'integer', description: 'Index (0 à 3) de la bonne réponse dans choices' },
          explanation: { type: 'string' }
        },
        required: ['question', 'choices', 'answer', 'explanation'],
        additionalProperties: false
      }
    }
  },
  required: ['questions'],
  additionalProperties: false
}

const FLASHCARDS_SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { front: { type: 'string' }, back: { type: 'string' } },
        required: ['front', 'back'],
        additionalProperties: false
      }
    }
  },
  required: ['cards'],
  additionalProperties: false
}

// ------------------------------------------------------- Appel au modèle

interface Turn {
  role: 'user' | 'assistant'
  text: string
}

interface RunOptions {
  system: string
  /** Conversation ; les fichiers sont joints au premier message de l'élève. */
  turns: Turn[]
  files: Array<{ label: string; file: ApiFile }>
  effort: 'low' | 'medium' | 'high'
  maxTokens: number
  schema?: Record<string, unknown>
  /** Réponse en JSON sans schéma (quand le fournisseur a refusé le schéma). */
  json?: boolean
  jobId: string
  streamText: boolean
}

/** Le fournisseur refuse le schéma JSON (trop gros ou trop complexe pour lui). */
function schemaRefused(e: unknown): boolean {
  return e instanceof Error && /schema|too many states|grammar|json_schema|constraint/i.test(e.message)
}

interface RunResult {
  text: string
  costUsd: number
  model: string
}

async function run(o: RunOptions): Promise<RunResult> {
  const controller = new AbortController()
  jobs.set(o.jobId, controller)
  try {
    await keysReady()
    const s = settings.get().ai
    const once = (opts: RunOptions): Promise<RunResult> =>
      s.provider === 'local'
        ? runLocal(opts, s.localModel, controller.signal)
        : s.provider === 'gemini'
          ? runGemini(opts, s.geminiModel, controller.signal)
          : runClaude(opts, s.model, controller.signal)
    try {
      return await once(o)
    } catch (e) {
      // Le schéma de la fiche (beaucoup de types de blocs) peut être jugé trop complexe : le prompt
      // décrit aussi le format, on redemande alors du JSON sans schéma.
      if (!o.schema || controller.signal.aborted || !schemaRefused(e)) throw e
      log(`IA : schéma refusé (${(e as Error).message.slice(0, 200)}), nouvel essai sans schéma`)
      return await once({ ...o, schema: undefined, json: true })
    }
  } finally {
    jobs.delete(o.jobId)
  }
}

async function runGemini(o: RunOptions, chosen: GeminiModel, signal: AbortSignal): Promise<RunResult> {
  const key = aiKey.read('gemini')
  if (!key) throw new Error('Ajoute ta clé API Gemini dans les Paramètres pour utiliser l’IA de Google.')
  const fileParts: GeminiPart[] = o.files.flatMap(({ label, file }) => [
    { text: `Document : ${label}` },
    { inlineData: { mimeType: file.mime, data: file.data } }
  ])
  const contents: GeminiContent[] = o.turns.map((t, i) => ({
    role: t.role === 'assistant' ? 'model' : 'user',
    parts: i === 0 && fileParts.length ? [...fileParts, { text: t.text }] : [{ text: t.text }]
  }))
  // Chaque modèle a ses propres limites gratuites : si le modèle choisi est saturé (ou absent),
  // on essaie les autres, tant que rien n'a encore été affiché.
  const models = [chosen, ...GEMINI_MODELS.filter((m) => m !== chosen)]
  const errors: unknown[] = []
  let streamed = false
  for (const [i, model] of models.entries()) {
    if (i > 0) {
      const why = /^quota/.test((errors[i - 1] as { kind?: string }).kind ?? '') ? 'a atteint sa limite gratuite' : 'est indisponible'
      emit({ jobId: o.jobId, stage: `${modelLabel(models[i - 1]!)} ${why}, je passe à ${modelLabel(model)}…` })
    }
    const started = Date.now()
    try {
      const r = await geminiGenerate({
        key,
        model,
        system: o.system,
        contents,
        maxTokens: o.maxTokens,
        effort: o.effort,
        schema: o.schema,
        json: o.json,
        signal,
        onDelta: o.streamText
          ? (delta) => {
              streamed = true
              emit({ jobId: o.jobId, delta })
            }
          : undefined
      })
      log(
        `IA ${model} → ${r.promptTokens} jetons lus, ${r.outputTokens} écrits (+${r.thoughtTokens} de réflexion) en ${Math.round((Date.now() - started) / 1000)} s`
      )
      return { text: r.text, costUsd: 0, model: r.model }
    } catch (e) {
      errors.push(e)
      log(`IA ${model} : ${(e as Error).message}`)
      if (streamed || !canTryAnotherModel(e)) break
    }
  }
  // Tous les modèles gratuits sont épuisés pour la journée : on le dit clairement.
  if (errors.length === models.length && errors.every((e) => (e as { kind?: string }).kind === 'quota-day')) {
    throw new Error('Tu as utilisé toute l’offre gratuite de Gemini pour aujourd’hui (tous les modèles). Elle repart à zéro vers 9 h (heure de Paris).')
  }
  throw errors.length > 1 && !canTryAnotherModel(errors.at(-1)) ? errors.at(-1) : errors[0]
}

async function runClaude(o: RunOptions, model: AiModel, signal: AbortSignal): Promise<RunResult> {
  // Repli automatique côté serveur si le modèle refuse (Opus et Sonnet ; pas de repli pour Haiku).
  const fallback = model !== 'claude-haiku-5-5'
  const fileBlocks: Anthropic.Beta.Messages.BetaContentBlockParam[] = []
  for (const { label, file } of o.files) {
    fileBlocks.push({ type: 'text', text: `Document : ${label}` })
    if (file.mime === 'application/pdf') {
      fileBlocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.data } })
    } else {
      fileBlocks.push({
        type: 'image',
        source: { type: 'base64', media_type: file.mime as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp', data: file.data }
      })
    }
  }
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = o.turns.map((t, i) =>
    i === 0 && fileBlocks.length ? { role: 'user', content: [...fileBlocks, { type: 'text', text: t.text }] } : { role: t.role, content: t.text }
  )
  try {
    const stream = claudeClient().beta.messages.stream(
      {
        model,
        max_tokens: o.maxTokens,
        system: o.system,
        messages,
        cache_control: { type: 'ephemeral' },
        output_config: {
          effort: o.effort,
          ...(o.schema ? { format: { type: 'json_schema', schema: o.schema } } : {})
        },
        ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {})
      },
      { signal }
    )
    if (o.streamText) stream.on('text', (delta) => emit({ jobId: o.jobId, delta }))
    const final = await stream.finalMessage()
    if (final.stop_reason === 'refusal') {
      throw new Error("L'IA a refusé cette demande. Essaie de reformuler ou de retirer certains documents.")
    }
    const text = final.content
      .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
    if (final.stop_reason === 'max_tokens' && (o.schema || o.json)) {
      throw new Error('La réponse était trop longue. Réessaie avec moins de documents.')
    }
    const [pin, pout] = PRICES[model]
    const u = final.usage
    const costUsd =
      ((u.input_tokens ?? 0) * pin +
        (u.output_tokens ?? 0) * pout +
        (u.cache_creation_input_tokens ?? 0) * pin * 1.25 +
        (u.cache_read_input_tokens ?? 0) * pin * 0.1) /
      1_000_000
    log(`IA ${model} → ${u.input_tokens} jetons en entrée, ${u.output_tokens} en sortie (${costUsd.toFixed(4)} $)`)
    return { text, costUsd, model: final.model }
  } catch (e) {
    throw friendlyError(e)
  }
}

async function runLocal(o: RunOptions, model: string, signal: AbortSignal): Promise<RunResult> {
  const images = (await supportsImages(model)) ? o.files.filter((f) => f.file.mime.startsWith('image/')).slice(0, LOCAL_MAX_IMAGES) : []
  const chars = o.system.length + o.turns.reduce((n, t) => n + t.text.length, 0)
  // Mémoire de travail : le texte (~3 caractères par jeton en français), les images, la réponse.
  const contextTokens = Math.min(32_768, Math.max(8_192, Math.ceil(chars / 3) + images.length * 800 + o.maxTokens + 1_024))
  const started = Date.now()
  const r = await ollamaChat({
    model,
    signal,
    schema: o.schema,
    json: o.json,
    maxTokens: o.maxTokens,
    contextTokens,
    messages: [
      { role: 'system', content: o.system },
      ...o.turns.map((t, i) =>
        i === 0 && images.length ? { role: t.role, content: t.text, images: images.map((f) => f.file.data) } : { role: t.role, content: t.text }
      )
    ],
    onDelta: o.streamText ? (delta) => emit({ jobId: o.jobId, delta }) : undefined
  })
  log(`IA locale ${model} → ${r.promptTokens} jetons lus, ${r.outputTokens} écrits en ${Math.round((Date.now() - started) / 1000)} s`)
  return { text: r.text, costUsd: 0, model }
}

/** Texte des cours envoyé au modèle, borné pour les modèles locaux. */
function buildContextText(target: RevisionTarget, parts: Array<{ label: string; text: string }>, notes: string, budget: number): string {
  const kept: string[] = []
  let used = 0
  let dropped = 0
  for (const p of parts) {
    const block = `<source titre="${p.label}">\n${p.text}\n</source>`
    if (used + block.length > budget) {
      // On garde au moins le début d'une source trop longue si rien n'a encore été gardé.
      if (kept.length === 0) kept.push(block.slice(0, budget))
      dropped++
      continue
    }
    kept.push(block)
    used += block.length
  }
  if (notes.trim()) kept.push(`<notes_de_l_eleve>\n${notes.trim()}\n</notes_de_l_eleve>`)
  return [
    `Matière : ${target.subject}`,
    `Sujet à réviser : ${target.topic}`,
    target.testDate ? `Date du contrôle : ${frDate(target.testDate)}` : '',
    kept.length
      ? `\n<cours>\n${kept.join('\n\n')}\n</cours>${dropped ? `\n(${dropped} source(s) plus ancienne(s) non incluse(s) faute de place.)` : ''}`
      : '\n(Aucun texte de cours fourni : appuie-toi sur les documents joints et le programme.)'
  ]
    .filter(Boolean)
    .join('\n')
}

// ----------------------------------------------------------------- API

export const ai = {
  async status(): Promise<AiStatus> {
    await keysReady()
    const s = settings.get().ai
    const keys = { claude: !!aiKey.read('claude'), gemini: !!aiKey.read('gemini') }
    const keysShared = session.account ? (await library.status().catch(() => null))?.enabled === true : false
    const base = { provider: s.provider, model: s.model, geminiModel: s.geminiModel, localModel: s.localModel, keys, keysShared }
    if (s.provider !== 'local') return { ...base, configured: keys[s.provider] }
    const local = await ollamaStatus()
    return { ...base, configured: local.running && hasModel(local, s.localModel), local }
  },

  async setKey(provider: AiKeyProvider, raw: string): Promise<AiStatus> {
    // Les clés collées depuis un mail ou un document gardent parfois des espaces ou des retours à la ligne.
    const key = raw.replace(/\s+/g, '')
    if (provider === 'gemini') {
      if (key.startsWith('sk-ant-')) throw new Error('C’est une clé Anthropic (Claude), pas une clé Gemini : choisis « Claude » pour l’utiliser.')
      // Google a plusieurs formats de clé (« AIza… », et les nouvelles clés d'autorisation) : on vérifie surtout auprès de Google.
      if (!/^[\x21-\x7e]{30,400}$/.test(key)) {
        throw new Error('Ça ne ressemble pas à une clé API Gemini. Copie-la en entier depuis aistudio.google.com (bouton « Copier »).')
      }
      await geminiCheckKey(key, settings.get().ai.geminiModel)
    } else {
      if (key.startsWith('AIza')) throw new Error('C’est une clé Google (Gemini), pas une clé Anthropic : choisis « Gemini » pour l’utiliser.')
      if (!/^sk-ant-[\w-]{20,}$/.test(key)) {
        throw new Error('Ça ne ressemble pas à une clé API Anthropic (elle commence par « sk-ant- »).')
      }
      try {
        await anthropic(key, 1).models.retrieve(settings.get().ai.model)
      } catch (e) {
        throw friendlyError(e)
      }
    }
    await keysReady()
    await aiKey.write(provider, key)
    return ai.status()
  },

  async clearKey(provider: AiKeyProvider): Promise<AiStatus> {
    await keysReady()
    await aiKey.clear(provider)
    return ai.status()
  },

  async prepare(target: RevisionTarget): Promise<PreparedContext> {
    const sources: Source[] = []
    const seenDocs = new Set<number>()
    const pushDoc = (att: Attachment, from: string): void => {
      if (seenDocs.has(att.id)) return
      const ext = extname(att.name).toLowerCase()
      if (ext !== '.pdf' && !IMAGE_EXT.has(ext)) return // Word, PowerPoint… : non lus par l'IA
      seenDocs.add(att.id)
      const tooBig = (att.size ?? 0) > (ext === '.pdf' ? MAX_PDF : 15 * 1024 * 1024)
      sources.push({ id: `doc-${att.id}`, kind: 'document', label: att.name, detail: from, attachment: att, selected: !tooBig })
    }

    // 1. Consigne du contrôle.
    if (target.testId && target.testDate) {
      try {
        const day = await dayCachedFirst(target.testDate)
        const entry = day.find((e) => e.homework?.id === target.testId)
        if (entry?.homework) {
          const text = htmlToText(entry.homework.html)
          if (text) {
            sources.push({ id: 'consigne', kind: 'consigne', label: `Consigne du contrôle (${frDate(target.testDate)})`, detail: truncate(text, 160), text, selected: true })
          }
          entry.homework.attachments.forEach((a) => pushDoc(a, 'Joint à la consigne'))
        }
      } catch {
        /* on continue avec les autres sources */
      }
    }

    // 2. Séances des 6 dernières semaines dans cette matière (les plus récentes d'abord).
    const today = new Date()
    let dates: string[] = []
    try {
      const from = ymd(new Date(today.getTime() - 42 * 86_400_000))
      const edt = await data.timetable(from, ymd(today))
      dates = [...new Set(edt.data.filter((l) => !l.cancelled && sameSubject(l, target)).map((l) => l.start.slice(0, 10)))]
        .filter((d) => d <= ymd(today))
        .sort()
        .reverse()
        .slice(0, 12)
    } catch {
      /* sans emploi du temps, on n'a que la consigne et les fichiers ajoutés */
    }
    for (const date of dates) {
      try {
        const day = await dayCachedFirst(date)
        for (const e of day.filter((x) => sameSubject(x, target))) {
          const parts: string[] = []
          const seance = e.session ? htmlToText(e.session.html) : ''
          const travail = e.homework ? htmlToText(e.homework.html) : ''
          if (seance) parts.push(`Contenu de la séance :\n${seance}`)
          if (travail) parts.push(`Travail demandé pour ce jour :\n${travail}`)
          if (parts.length) {
            const text = parts.join('\n\n')
            sources.push({ id: `seance-${date}`, kind: 'seance', label: `Cours du ${frDate(date)}`, detail: truncate(text, 160), text, selected: true })
          }
          for (const a of [...(e.session?.attachments ?? []), ...(e.homework?.attachments ?? [])]) pushDoc(a, `Cours du ${frDate(date)}`)
        }
      } catch {
        /* jour indisponible */
      }
    }

    // 3. Site du prof (didrit.fr) : ses séances récentes et les PDF des chapitres concernés.
    const site = await teacherSiteFor(target)
    if (site) {
      const from = ymd(new Date(today.getTime() - 42 * 86_400_000))
      for (const sess of site.sessions.filter((x) => x.date >= from && x.date <= ymd(today)).slice(0, 12)) {
        const text = sess.lines.map((l) => `- ${l.text}`).join('\n')
        sources.push({
          id: `site-${sess.date}`,
          kind: 'seance',
          label: `Séance du ${frDate(sess.date)} (site de ${site.teacher})`,
          detail: truncate(text, 160),
          text,
          selected: true
        })
      }
      const matched = new Set(chaptersForTopic(site, target.topic).map((c) => c.number))
      // Chapitres cités dans les séances récentes (« Ch.5 TP Ex. … »).
      const recent = new Set<number>()
      for (const sess of site.sessions.slice(0, 6)) {
        for (const l of sess.lines) for (const m of l.text.matchAll(/\bch\.?\s*(\d+)/gi)) recent.add(Number(m[1]))
      }
      for (const c of site.chapters) {
        if (!matched.has(c.number) && !recent.has(c.number)) continue
        for (const link of c.links) {
          if (!/\.pdf$/i.test(new URL(link.url).pathname)) continue
          sources.push({
            id: `site-doc-${hashText(link.url)}`,
            kind: 'document',
            label: `Ch.${c.number} ${c.title} — ${link.label}`,
            detail: `Site de ${site.teacher}`,
            url: link.url,
            selected: matched.has(c.number)
          })
        }
      }
    }

    const ctx: Context = { id: uuid(), target, sources, createdAt: Date.now() }
    contexts.set(ctx.id, ctx)
    // Ne garder que les 8 préparations les plus récentes en mémoire.
    for (const old of [...contexts.values()].sort((a, b) => b.createdAt - a.createdAt).slice(8)) contexts.delete(old.id)
    return publicView(ctx)
  },

  /** Ajoute des fichiers choisis par l'élève (photos du cahier, PDF, notes en texte). */
  async addFiles(contextId: string, files: PickedFile[]): Promise<PreparedContext> {
    const ctx = contexts.get(contextId)
    if (!ctx) throw new Error('Préparation expirée : relance la révision.')
    const problems: string[] = []
    for (const f of files.slice(0, 12)) {
      const name = f.name
      try {
        const ext = extname(name)
        if (f.bytes.length > 40 * 1024 * 1024) throw new Error(`« ${name} » est trop lourd.`)
        if (ext === '.txt' || ext === '.md' || f.mime.startsWith('text/')) {
          const text = fromUtf8(f.bytes).slice(0, 60_000)
          ctx.sources.push({ id: `file-${uuid()}`, kind: 'fichier', label: name, detail: truncate(text, 120), text, selected: true })
          continue
        }
        const mime = ext === '.pdf' ? 'application/pdf' : f.mime || `image/${ext.slice(1)}`
        const file = await toApiFile(f.bytes, mime, name)
        if (!file) throw new Error(`Format non pris en charge : ${name}`)
        const kb = Math.round(base64Size(file.data) / 1024)
        ctx.sources.push({
          id: `file-${uuid()}`,
          kind: 'fichier',
          label: name,
          detail: `${file.mime === 'application/pdf' ? 'PDF' : 'Image'} · ${kb} Ko`,
          file,
          raw: { bytes: f.bytes, mime },
          selected: true
        })
      } catch (e) {
        problems.push(e instanceof Error ? e.message : String(e))
      }
    }
    if (problems.length) throw new Error(problems.join(' '))
    return publicView(ctx)
  },

  /** Contenu d'une source (document, texte du cours) : l'élève vérifie que c'est le bon avant de générer. */
  async source(contextId: string, sourceId: string): Promise<FileContent> {
    const ctx = contexts.get(contextId)
    if (!ctx) throw new Error('Préparation expirée : relance la révision.')
    const s = ctx.sources.find((x) => x.id === sourceId)
    if (!s) throw new Error('Document introuvable.')
    const raw = await rawOf(s)
    if (raw) return { name: s.attachment?.name ?? s.label, mime: raw.mime || 'application/octet-stream', bytes: raw.bytes }
    return { name: s.label, mime: 'text/plain', text: s.text ?? '' }
  },

  async generate(req: {
    contextId: string
    kind: RevisionKind
    selected: string[]
    notes: string
    topic?: string
    jobId: string
  }): Promise<RevisionDoc> {
    const ctx = contexts.get(req.contextId)
    if (!ctx) throw new Error('Préparation expirée : relance la révision.')
    if (req.topic?.trim()) ctx.target = { ...ctx.target, topic: req.topic.trim().slice(0, 300) }
    const chosen = ctx.sources.filter((s) => req.selected.includes(s.id))
    if (chosen.length === 0 && !req.notes.trim()) {
      throw new Error('Coche au moins une source, ajoute un fichier ou écris quelques notes.')
    }
    const aiSettings = settings.get().ai
    const local = aiSettings.provider === 'local'

    // Télécharger les documents cochés (une seule fois par préparation) : EcoleDirecte ou site du prof.
    const docs = chosen.filter((s) => (s.attachment || s.url) && !s.file)
    if (docs.length) emit({ jobId: req.jobId, stage: `Lecture de ${docs.length} document${docs.length > 1 ? 's' : ''}…` })
    for (const s of docs) {
      try {
        const raw = await rawOf(s)
        const name = s.attachment?.name ?? (s.url ? decodeURIComponent(new URL(s.url).pathname.split('/').pop() ?? 'document.pdf') : s.label)
        if (raw) s.file = (await toApiFile(raw.bytes, raw.mime, name)) ?? undefined
      } catch (e) {
        log(`IA : document ignoré (${(e as Error).message})`)
      }
    }

    // Fichiers lus en texte plutôt que joints : tous les PDF pour l'IA locale (elle ne lit pas les PDF),
    // et pour Gemini ceux qui ne tiennent plus dans la taille maximale d'une requête.
    const asText = new Set<Source>()
    if (local) {
      for (const s of chosen) if (s.file?.mime === 'application/pdf') asText.add(s)
    } else if (aiSettings.provider === 'gemini') {
      let left = GEMINI_INLINE_BUDGET
      for (const s of chosen) {
        if (!s.file) continue
        if (s.file.data.length <= left) left -= s.file.data.length
        else asText.add(s)
      }
    }
    for (const s of asText) {
      if (s.file?.mime !== 'application/pdf' || s.pdfText !== undefined) continue
      try {
        s.pdfText = await pdfToText(s.file)
      } catch (e) {
        s.pdfText = ''
        log(`IA : PDF illisible (${(e as Error).message})`)
      }
    }

    const texts: Array<{ label: string; text: string }> = []
    const files: Array<{ label: string; file: ApiFile }> = []
    for (const s of chosen) {
      if (s.text) texts.push({ label: s.label, text: s.text })
      if (!s.file) continue
      if (!asText.has(s)) files.push({ label: s.label, file: s.file })
      else if (s.pdfText) texts.push({ label: s.label, text: s.pdfText })
      else if (s.file.mime !== 'application/pdf') log(`IA : image trop lourde pour la requête, ignorée (${s.label})`)
    }
    const contextText = buildContextText(ctx.target, texts, req.notes, local ? LOCAL_TEXT_BUDGET : 400_000)

    const t = ctx.target
    const base = {
      id: uuid(),
      kind: req.kind,
      subject: t.subject,
      subjectCode: t.subjectCode,
      topic: t.topic,
      testId: t.testId,
      testDate: t.testDate,
      createdAt: Date.now(),
      sources: [...chosen.map((s) => s.label), ...(req.notes.trim() ? ['Tes notes'] : [])]
    }
    const system = systemPrompt(t)
    const model = local ? aiSettings.localModel : aiSettings.provider === 'gemini' ? aiSettings.geminiModel : aiSettings.model

    if (req.kind === 'chat') {
      const doc: StoredRevision = { ...base, title: `Questions : ${t.topic}`, model, chat: [], contextText, costUsd: 0 }
      revisions.save(doc)
      return publicDoc(doc)
    }

    emit({ jobId: req.jobId, stage: local ? 'L’IA lit tes cours sur ton PC…' : 'L’IA rédige…' })
    const kind = req.kind
    const r = await run({
      system,
      turns: [{ role: 'user', text: `${contextText}\n\n${TASKS[kind](t)}` }],
      files,
      effort: kind === 'flashcards' ? 'low' : 'medium',
      // Une fiche complète est longue : de la place pour écrire tout le cours.
      maxTokens: local ? (kind === 'fiche' ? 8_192 : 3_072) : kind === 'fiche' ? 48_000 : 16_000,
      schema: kind === 'quiz' ? QUIZ_SCHEMA : kind === 'flashcards' ? FLASHCARDS_SCHEMA : FICHE_SCHEMA,
      jobId: req.jobId,
      streamText: kind === 'fiche'
    })

    const doc: StoredRevision = { ...base, title: '', model: r.model, costUsd: r.costUsd }
    if (kind === 'fiche') {
      doc.title = `Fiche : ${t.topic}`
      doc.fiche = normalizeFiche(parseJson(r.text))
      if (isEmptyFiche(doc.fiche)) throw new Error('L’IA n’a rien écrit. Réessaie, ou choisis un autre modèle.')
    } else if (kind === 'quiz') {
      doc.title = `Quiz : ${t.topic}`
      doc.quiz = parseQuiz(r.text)
    } else {
      doc.title = `Flashcards : ${t.topic}`
      doc.flashcards = parseCards(r.text)
    }
    revisions.save(doc)
    return publicDoc(doc)
  },

  /** Discussion : question de l'élève sur le cours, réponse en direct. */
  async chat(req: { docId: string; message: string; jobId: string }): Promise<RevisionDoc> {
    const doc = revisions.get(req.docId)
    if (!doc || doc.kind !== 'chat') throw new Error('Discussion introuvable.')
    const message = req.message.trim()
    if (!message) throw new Error('Écris ta question.')
    const history: ChatTurn[] = [...(doc.chat ?? []), { role: 'user', text: message }]
    // Le premier message porte le cours (mis en cache avec Claude), puis l'historique, en ajout seulement.
    const turns: Turn[] = history.map((turn, i) => ({
      role: turn.role,
      text: i === 0 ? `${doc.contextText ?? ''}\n\nQuestion : ${turn.text}` : turn.text
    }))
    const system = `${systemPrompt(doc)}\nTu réponds aux questions de l'élève sur ce cours. Explique pas à pas, vérifie sa compréhension, et propose un petit exercice quand c'est utile. Si l'élève demande simplement les réponses d'un devoir à rendre, aide-le à les trouver lui-même au lieu de les donner.`
    const r = await run({ system, turns, files: [], effort: 'low', maxTokens: settings.get().ai.provider === 'local' ? 2_048 : 8_000, jobId: req.jobId, streamText: true })
    const updated: StoredRevision = {
      ...doc,
      chat: [...history, { role: 'assistant', text: r.text.trim() }],
      costUsd: (doc.costUsd ?? 0) + r.costUsd,
      model: r.model
    }
    revisions.save(updated)
    return publicDoc(updated)
  },

  /**
   * S'entraîner sur une fiche : un quiz ou des flashcards tirés uniquement de son contenu (pas besoin de
   * remettre les cours). Chaque appel fait une nouvelle série, différente des précédentes.
   */
  async practice(req: { docId: string; kind: PracticeKind; jobId: string }): Promise<RevisionDoc> {
    const fiche = revisions.get(req.docId)
    if (!fiche || fiche.kind !== 'fiche' || !(fiche.fiche || fiche.markdown)) throw new Error('Fiche introuvable.')
    const kind = req.kind
    const before = revisions.list().filter((d) => d.parentId === fiche.id && d.kind === kind)
    // Ce qui a déjà été demandé : la nouvelle série porte sur autre chose (ou le demande autrement).
    const done = kind === 'quiz' ? before.flatMap((d) => (d.quiz ?? []).map((q) => q.question)) : before.flatMap((d) => (d.flashcards ?? []).map((c) => c.front))
    const t: RevisionTarget = { subject: fiche.subject, subjectCode: fiche.subjectCode, topic: fiche.topic, testId: fiche.testId, testDate: fiche.testDate }
    const local = settings.get().ai.provider === 'local'
    emit({ jobId: req.jobId, stage: kind === 'quiz' ? 'L’IA prépare les questions à partir de ta fiche…' : 'L’IA prépare les cartes à partir de ta fiche…' })
    const avoid = done.length
      ? `\n\nC’est une nouvelle série : ne reprends pas ${kind === 'quiz' ? 'ces questions' : 'ces cartes'}, déjà faites. Interroge sur d’autres points de la fiche, ou autrement :\n${done
          .slice(-60)
          .map((x) => `- ${x}`)
          .join('\n')}`
      : ''
    const r = await run({
      system: `${systemPrompt(t)}\nTu t’appuies uniquement sur la fiche de révision fournie : c’est elle que l’élève doit maîtriser.`,
      turns: [{ role: 'user', text: `<fiche>\n${ficheToMarkdown(fiche)}\n</fiche>\n\n${TASKS[kind](t)}${avoid}` }],
      files: [],
      effort: kind === 'flashcards' ? 'low' : 'medium',
      maxTokens: local ? 3_072 : 16_000,
      schema: kind === 'quiz' ? QUIZ_SCHEMA : FLASHCARDS_SCHEMA,
      jobId: req.jobId,
      streamText: false
    })
    const n = before.length + 1
    const now = Date.now()
    const doc: StoredRevision = {
      id: uuid(),
      kind,
      parentId: fiche.id,
      title: `${kind === 'quiz' ? 'Quiz' : 'Flashcards'}${n > 1 ? ` n° ${n}` : ''} : ${fiche.topic}`,
      subject: fiche.subject,
      subjectCode: fiche.subjectCode,
      topic: fiche.topic,
      testId: fiche.testId,
      testDate: fiche.testDate,
      createdAt: now,
      updatedAt: now,
      model: r.model,
      costUsd: r.costUsd,
      sources: [`Ta fiche « ${fiche.topic} »`],
      ...(kind === 'quiz' ? { quiz: parseQuiz(r.text) } : { flashcards: parseCards(r.text) })
    }
    revisions.save(doc)
    return publicDoc(doc)
  },

  cancel(jobId: string): void {
    jobs.get(jobId)?.abort()
  },

  list(): RevisionDoc[] {
    return revisions.list().map(publicDoc)
  },

  remove(id: string): RevisionDoc[] {
    revisions.remove(id)
    return ai.list()
  }
}

function publicDoc(d: StoredRevision): RevisionDoc {
  const { contextText: _ctx, ...rest } = d
  return rest
}

/** Les petits modèles entourent parfois le JSON de texte : on isole l'objet. */
function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1)) as T
    throw new Error('La réponse de l’IA est illisible. Réessaie (ou choisis un autre modèle).')
  }
}

function parseQuiz(text: string): QuizQuestion[] {
  const json = parseJson<{ questions?: QuizQuestion[] }>(text)
  const list = (json.questions ?? [])
    .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.choices) && q.choices.length >= 2)
    .map((q) => ({ ...q, answer: Math.min(q.choices.length - 1, Math.max(0, Math.round(Number(q.answer) || 0))) }))
  if (list.length === 0) throw new Error('L’IA n’a pas produit de questions. Réessaie.')
  return list
}

function parseCards(text: string): Flashcard[] {
  const json = parseJson<{ cards?: Flashcard[] }>(text)
  const list = (json.cards ?? []).filter((c) => c && typeof c.front === 'string' && typeof c.back === 'string')
  if (list.length === 0) throw new Error('L’IA n’a pas produit de cartes. Réessaie.')
  return list
}

/** Cahier de textes d'un jour passé : le cache suffit (le contenu ne change plus). */
async function dayCachedFirst(date: string): Promise<DayEntry[]> {
  const hit = cache.get<DayEntry[]>(`day:${date}`)
  if (hit && (date < ymd(new Date()) || Date.now() - hit.updatedAt < 3600_000)) return hit.data
  return (await data.homeworkDay(date)).data
}

/** Cahier de texte du site du prof pour la matière révisée (cache récent, sinon téléchargement). */
async function teacherSiteFor(target: RevisionTarget): Promise<TeacherSiteData | null> {
  if (!settings.get().teacherSite.enabled) return null
  let sites = cachedSites()
  const age = cache.get<unknown>(CacheKeys.teacherSite)?.updatedAt ?? 0
  if (sites.length === 0 || Date.now() - age > 3600_000) {
    try {
      sites = (await data.teacherSites()).data
    } catch {
      /* hors-ligne : on garde le cache s'il existe */
    }
  }
  return sites.find((site) => siteMatchesSubject(site, target.subject)) ?? null
}
