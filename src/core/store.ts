// Données locales de l'appli, gardées en mémoire et enregistrées par la plateforme :
// - settings.json  : réglages
// - cache.json     : dernières données reçues (affichage instantané + hors-ligne)
// - state.json     : ce que l'appli a déjà vu (pour ne notifier que les nouveautés)
// - tasks.json     : tâches perso
// - revisions.json : fiches, quiz, flashcards et discussions générés
// - secrets / ai-key : identifiants et clé API, chiffrés par la plateforme
//
// initStore() charge tout au démarrage ; ensuite lectures et écritures sont instantanées,
// l'enregistrement se fait en arrière-plan.

import type { AiKeyProvider, Fetched, PersonalTask, ProviderKind, RevisionDoc, Settings } from '../shared/types'
import type { FaPair } from './ed/client'
import type { PronoteSaved } from './pronote/connect'
import { log, platform } from './platform'

function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function save(name: string, content: string): void {
  platform()
    .persist.write(name, content)
    .catch((e) => log(`Écriture de ${name} impossible : ${(e as Error).message}`))
}

function drop(name: string): void {
  platform()
    .persist.remove(name)
    .catch(() => undefined)
}

// ------------------------------------------------------------------ Réglages

export const DEFAULT_SETTINGS: Settings = {
  syncMinutes: 20,
  notify: {
    homework: true,
    tests: true,
    grades: true,
    showGradeValue: true,
    messages: true,
    timetable: true,
    eveningReminder: true,
    teacherSite: true,
    sharedExpiry: true
  },
  reminderHour: 18,
  revision: { enabled: true, days: [3, 1] },
  launchAtStartup: false,
  closeToTray: true,
  theme: 'system',
  subjectHues: {},
  ai: { provider: 'local', model: 'claude-opus-5-5', geminiModel: 'gemini-3.8-flash', localModel: 'gemma4:e4b' },
  mini: { visible: false },
  teacherSite: { enabled: true, auto: true, urls: [] }
}

const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const
export const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'] as const
const PROVIDERS = ['local', 'gemini', 'claude'] as const

/** Seules les pages de didrit.fr sont lues (format connu, et relais limité à ce site). */
export function isTeacherSiteUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (u.hostname === 'didrit.fr' || u.hostname === 'www.didrit.fr') && /\.html?$/i.test(u.pathname)
  } catch {
    return false
  }
}

/** Réglages du site du prof : mode auto par défaut, pages limitées à didrit.fr (ancien format : une seule `url`). */
function cleanTeacherSite(raw: Partial<Settings['teacherSite']> & { url?: unknown }): Settings['teacherSite'] {
  const list = Array.isArray(raw.urls) ? raw.urls : typeof raw.url === 'string' ? [raw.url] : []
  const urls = [...new Set(list.map((u) => String(u).trim()).filter(isTeacherSiteUrl))].slice(0, 6)
  return { enabled: raw.enabled !== false, auto: raw.auto !== false, urls }
}

let settingsCache: Settings = structuredClone(DEFAULT_SETTINGS)

function mergeSettings(base: Settings, patch: Partial<Settings>): Settings {
  // Ancien réglage « style » (Bento ou classique) : il n'y a plus que le style Bento.
  const { style: _style, ...rest } = patch as Partial<Settings> & { style?: unknown }
  return {
    ...base,
    ...rest,
    notify: { ...base.notify, ...(patch.notify ?? {}) },
    revision: { ...base.revision, ...(patch.revision ?? {}) },
    ai: { ...base.ai, ...(patch.ai ?? {}) },
    mini: { ...base.mini, ...(patch.mini ?? {}) },
    teacherSite: { ...base.teacherSite, ...(patch.teacherSite ?? {}) },
    subjectHues: patch.subjectHues ? { ...patch.subjectHues } : { ...base.subjectHues }
  }
}

export const settings = {
  get(): Settings {
    return settingsCache
  },
  set(patch: Partial<Settings>): Settings {
    const s = mergeSettings(settingsCache, patch)
    s.syncMinutes = Math.min(120, Math.max(5, Math.round(Number(s.syncMinutes) || 20)))
    s.reminderHour = Math.min(23, Math.max(0, Math.round(Number(s.reminderHour) || 18)))
    s.revision.days = [...new Set((s.revision.days ?? []).map(Number).filter((d) => d >= 1 && d <= 14))].sort((a, b) => b - a)
    if (!MODELS.includes(s.ai.model)) s.ai.model = DEFAULT_SETTINGS.ai.model
    if (!GEMINI_MODELS.includes(s.ai.geminiModel)) s.ai.geminiModel = DEFAULT_SETTINGS.ai.geminiModel
    if (!PROVIDERS.includes(s.ai.provider)) s.ai.provider = DEFAULT_SETTINGS.ai.provider
    if (typeof s.ai.localModel !== 'string' || !/^[\w.:/-]{1,100}$/.test(s.ai.localModel)) s.ai.localModel = DEFAULT_SETTINGS.ai.localModel
    if (s.theme !== 'light' && s.theme !== 'dark') s.theme = 'system'
    s.teacherSite = cleanTeacherSite(s.teacherSite)
    for (const [k, v] of Object.entries(s.subjectHues)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) delete s.subjectHues[k]
      else s.subjectHues[k] = ((Math.round(v) % 360) + 360) % 360
    }
    settingsCache = s
    save('settings.json', JSON.stringify(s, null, 2))
    return s
  }
}

// --------------------------------------------------------------------- Cache

type CacheEntry = { data: unknown; updatedAt: number }
let cacheData: Record<string, CacheEntry> = {}
let cacheTimer: ReturnType<typeof setTimeout> | null = null

function flushCacheSoon(): void {
  if (cacheTimer) return
  cacheTimer = setTimeout(() => {
    cacheTimer = null
    save('cache.json', JSON.stringify(cacheData))
  }, 1500)
}

export const cache = {
  get<T>(key: string): Fetched<T> | null {
    const e = cacheData[key]
    return e ? { data: e.data as T, updatedAt: e.updatedAt, stale: true } : null
  },
  set(key: string, data: unknown): number {
    const updatedAt = Date.now()
    cacheData[key] = { data, updatedAt }
    // Les vues « jour » et les semaines d'emploi du temps s'accumulent : on ne garde que les plus récentes.
    for (const prefix of ['day:', 'edt:']) {
      const keys = Object.keys(cacheData).filter((k) => k.startsWith(prefix))
      if (keys.length > 40) {
        keys
          .sort((a, b) => cacheData[a]!.updatedAt - cacheData[b]!.updatedAt)
          .slice(0, keys.length - 40)
          .forEach((k) => delete cacheData[k])
      }
    }
    flushCacheSoon()
    return updatedAt
  },
  keys(prefix: string): string[] {
    return Object.keys(cacheData).filter((k) => k.startsWith(prefix))
  },
  clear(): void {
    cacheData = {}
    if (cacheTimer) clearTimeout(cacheTimer)
    cacheTimer = null
    drop('cache.json')
  },
  /** Enregistre tout de suite (avant de quitter). */
  flush(): void {
    if (!cacheTimer) return
    clearTimeout(cacheTimer)
    cacheTimer = null
    const content = JSON.stringify(cacheData)
    const p = platform().persist
    if (p.writeNow) p.writeNow('cache.json', content)
    else save('cache.json', content)
  }
}

// --------------------------------------------------------- État de synchro

export interface SyncState {
  initialized: { homework?: boolean; grades?: boolean; messages?: boolean; timetable?: boolean; teacherSite?: boolean }
  seenHomework: number[]
  seenGrades: string[]
  seenMessages: number[]
  cancelledLessons: number[]
  /** Rappels de révision déjà envoyés : « idDevoir:jours ». */
  revisionReminders: string[]
  /** Séances et interros du site du prof déjà vues. */
  seenTeacherSite: string[]
  /** Révisions partagées dont la suppression prochaine a déjà été annoncée. */
  sharedWarned: string[]
  lastReminderDay?: string
  lastSync?: number
  lastError?: string
}

const emptyState = (): SyncState => ({
  initialized: {},
  seenHomework: [],
  seenGrades: [],
  seenMessages: [],
  cancelledLessons: [],
  revisionReminders: [],
  seenTeacherSite: [],
  sharedWarned: []
})

let stateCache: SyncState = emptyState()

export const syncState = {
  get(): SyncState {
    return stateCache
  },
  update(fn: (s: SyncState) => void): void {
    const s = stateCache
    fn(s)
    // On borne la taille des listes pour que le fichier ne grossisse pas indéfiniment.
    s.seenHomework = s.seenHomework.slice(-2000)
    s.seenGrades = s.seenGrades.slice(-3000)
    s.seenMessages = s.seenMessages.slice(-2000)
    s.cancelledLessons = s.cancelledLessons.slice(-500)
    s.revisionReminders = s.revisionReminders.slice(-500)
    s.seenTeacherSite = s.seenTeacherSite.slice(-1000)
    s.sharedWarned = (s.sharedWarned ?? []).slice(-300)
    save('state.json', JSON.stringify(s))
  },
  clear(): void {
    stateCache = emptyState()
    drop('state.json')
  }
}

// ------------------------------------------------------------ Identifiants

export interface Secrets {
  /** Logiciel de la dernière connexion (absent : EcoleDirecte, comme avant Pronote). */
  provider?: ProviderKind
  /** EcoleDirecte : identifiant, mot de passe (si « rester connecté »), confiance de l'appareil. */
  username: string
  password?: string
  fa: FaPair[]
  /** Pronote : adresse, identifiant et dernier jeton (jamais le mot de passe). */
  pronote?: PronoteSaved
  /** Identifiant de cet appareil auprès de Pronote (les jetons n'y sont valables qu'avec lui). */
  pronoteDevice?: string
}

let secretsCache: Secrets | null = null
const secretsListeners = new Set<(value: Secrets | null) => void>()

export const secrets = {
  /** Prévenu à chaque changement (site : la connexion suit le compte Sacado, web/schoolLink.ts). */
  onChange(cb: (value: Secrets | null) => void): () => void {
    secretsListeners.add(cb)
    return () => secretsListeners.delete(cb)
  },
  available(): boolean {
    return platform().secrets.available()
  },
  read(): Secrets | null {
    return secretsCache
  },
  write(value: Secrets): void {
    secretsCache = value
    platform()
      .secrets.write('secrets', JSON.stringify(value))
      .catch((e) => log(`Identifiants non enregistrés : ${(e as Error).message}`))
    for (const l of secretsListeners) l(value)
  },
  clear(): void {
    secretsCache = null
    platform()
      .secrets.remove('secrets')
      .catch(() => undefined)
    for (const l of secretsListeners) l(null)
  }
}

// ------------------------------------------------------- Tâches perso

let tasksCache: PersonalTask[] = []

/** Changement d'une tâche fait sur cet appareil (pour Sacado Cloud). */
type TaskChange = { id: string; deleted: boolean }
const taskListeners = new Set<(c: TaskChange) => void>()

export const tasks = {
  list(): PersonalTask[] {
    return tasksCache
  },
  get(id: string): PersonalTask | undefined {
    return tasksCache.find((t) => t.id === id)
  },
  /** `remote` : reçue du cloud (rien à renvoyer, date de modification gardée). */
  save(task: PersonalTask, o: { remote?: boolean } = {}): PersonalTask[] {
    const next = o.remote ? task : { ...task, updatedAt: Date.now() }
    const list = tasksCache.filter((t) => t.id !== task.id)
    list.push(next)
    list.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.createdAt - b.createdAt)
    tasksCache = list
    save('tasks.json', JSON.stringify(list, null, 2))
    if (!o.remote) for (const cb of taskListeners) cb({ id: task.id, deleted: false })
    return list
  },
  remove(id: string, o: { remote?: boolean } = {}): PersonalTask[] {
    tasksCache = tasksCache.filter((t) => t.id !== id)
    save('tasks.json', JSON.stringify(tasksCache, null, 2))
    if (!o.remote) for (const cb of taskListeners) cb({ id, deleted: true })
    return tasksCache
  },
  onChange(cb: (c: TaskChange) => void): () => void {
    taskListeners.add(cb)
    return () => taskListeners.delete(cb)
  }
}

// ------------------------------------------- Fiches et quiz générés (IA)

/** Une fiche de discussion garde le texte du cours pour pouvoir continuer l'échange. */
export type StoredRevision = RevisionDoc & { contextText?: string }
let revisionsCache: StoredRevision[] = []

/** Changement fait sur cet appareil (pour Sacado Cloud) ; `remote` : reçu du cloud, rien à renvoyer. */
type RevisionChange = { id: string; deleted: boolean }
const revisionListeners = new Set<(c: RevisionChange) => void>()
function changed(c: RevisionChange): void {
  for (const cb of revisionListeners) cb(c)
}
/** Les révisions les plus récentes en premier (ordre de création). */
const byNewest = (a: StoredRevision, b: StoredRevision): number => b.createdAt - a.createdAt

export const revisions = {
  list(): StoredRevision[] {
    return revisionsCache
  },
  get(id: string): StoredRevision | undefined {
    return revisionsCache.find((r) => r.id === id)
  },
  save(doc: StoredRevision, o: { remote?: boolean } = {}): void {
    const next = o.remote ? doc : { ...doc, updatedAt: Date.now() }
    const list = revisionsCache.filter((r) => r.id !== doc.id)
    list.unshift(next)
    // Reçue du cloud : rangée à sa place (date de création), pas en tête de liste.
    if (o.remote) list.sort(byNewest)
    revisionsCache = list.slice(0, 300)
    save('revisions.json', JSON.stringify(revisionsCache))
    if (!o.remote) changed({ id: doc.id, deleted: false })
  },
  /** Modifie une révision sans la remonter en tête de liste. */
  update(id: string, fn: (doc: StoredRevision) => StoredRevision): StoredRevision | undefined {
    const i = revisionsCache.findIndex((r) => r.id === id)
    if (i < 0) return undefined
    const next = { ...fn(revisionsCache[i]!), updatedAt: Date.now() }
    revisionsCache = revisionsCache.map((r, k) => (k === i ? next : r))
    save('revisions.json', JSON.stringify(revisionsCache))
    changed({ id, deleted: false })
    return next
  },
  remove(id: string, o: { remote?: boolean } = {}): void {
    revisionsCache = revisionsCache.filter((r) => r.id !== id)
    save('revisions.json', JSON.stringify(revisionsCache))
    if (!o.remote) changed({ id, deleted: true })
  },
  /** Suivre les changements faits sur cet appareil (Sacado Cloud). */
  onChange(cb: (c: RevisionChange) => void): () => void {
    revisionListeners.add(cb)
    return () => revisionListeners.delete(cb)
  }
}

// ------------------------------------------- Clés API (Anthropic, Google)
//
// Une clé par compte EcoleDirecte : deux élèves sur le même appareil n'utilisent pas la même clé, et
// Sacado Cloud la recopie sur les autres appareils du compte (library.ts → /api/account/keys).

/** Nom du secret chiffré de chaque clé (« ai-key » : nom historique de la clé Anthropic). */
const KEY_SECRETS: Record<AiKeyProvider, string> = { claude: 'ai-key', gemini: 'gemini-key' }
const KEY_PROVIDERS = Object.keys(KEY_SECRETS) as AiKeyProvider[]

/** Où en est une clé par rapport au serveur : date du dernier changement, et changement pas encore envoyé. */
interface KeyMeta {
  at: number
  dirty: boolean
}
type KeyState = Record<AiKeyProvider, KeyMeta>

/** Une clé telle que l'échangent l'appareil et le serveur. */
export interface SyncedKey {
  provider: AiKeyProvider
  updatedAt: number
  key?: string
  deleted?: boolean
}

const emptyKeyMeta = (): KeyState => ({ claude: { at: 0, dirty: false }, gemini: { at: 0, dirty: false } })
const aiKeyCache: Record<AiKeyProvider, string | null> = { claude: null, gemini: null }
let keyMeta: KeyState = emptyKeyMeta()
/** Compte dont les clés sont chargées (null : personne de connecté). */
let keyAccount: string | null = null
let keysLoaded = false
/** Chargements successifs (connexion, déconnexion) : jamais deux en même temps. */
let keyQueue: Promise<void> = Promise.resolve()
const keyListeners = new Set<() => void>()

/** Secret d'une clé : propre au compte (« gemini-key-1234 ») ; sans compte, l'ancien nom commun à l'appareil. */
const keySecret = (provider: AiKeyProvider, account: string | null): string =>
  account ? `${KEY_SECRETS[provider]}-${account}` : KEY_SECRETS[provider]
const keyMetaFile = (account: string): string => `ai-keys-${account}.json`

async function saveKeyMeta(): Promise<void> {
  if (!keyAccount) return
  await platform()
    .persist.write(keyMetaFile(keyAccount), JSON.stringify(keyMeta))
    .catch(() => undefined)
}

async function readSecret(name: string): Promise<string | null> {
  try {
    return await platform().secrets.read(name)
  } catch {
    return null
  }
}

async function loadKeys(account: string | null): Promise<void> {
  const p = platform()
  keyAccount = account
  keyMeta = emptyKeyMeta()
  if (account) {
    const saved = parse<Partial<Record<AiKeyProvider, Partial<KeyMeta>>>>(await p.persist.read(keyMetaFile(account)).catch(() => null), {})
    for (const k of KEY_PROVIDERS) keyMeta[k] = { at: Number(saved[k]?.at) || 0, dirty: saved[k]?.dirty === true }
  }
  let migrated = false
  for (const provider of KEY_PROVIDERS) {
    let value = await readSecret(keySecret(provider, account))
    // Clé enregistrée avant qu'elles soient reliées aux comptes : elle revient au premier compte connecté
    // (si le compte en a déjà une sur le serveur, c'est celle-là qui gagnera à la synchro).
    if (account) {
      const legacy = await readSecret(KEY_SECRETS[provider])
      if (legacy) {
        if (!value && p.secrets.available()) {
          await p.secrets.write(keySecret(provider, account), legacy)
          value = legacy
          keyMeta[provider] = { at: 1, dirty: true }
          migrated = true
        }
        await p.secrets.remove(KEY_SECRETS[provider]).catch(() => undefined)
      }
    }
    aiKeyCache[provider] = value
  }
  keysLoaded = true
  if (migrated) await saveKeyMeta()
}

function keysChanged(): void {
  for (const cb of keyListeners) cb()
}

export const aiKey = {
  /** Les clés du compte connecté sont chargées (à attendre avant de les lire juste après une connexion). */
  ready(): Promise<void> {
    return keyQueue
  },
  read(provider: AiKeyProvider): string | null {
    return aiKeyCache[provider]
  },
  /** Compte connecté (ou null à la déconnexion) : on charge ses clés à lui. */
  useAccount(account: string | null): Promise<void> {
    keyQueue = keyQueue
      .then(() => (keysLoaded && account === keyAccount ? undefined : loadKeys(account)))
      .catch((e: unknown) => log(`Clés API illisibles : ${e instanceof Error ? e.message : String(e)}`))
    return keyQueue
  },
  async write(provider: AiKeyProvider, key: string): Promise<void> {
    await keyQueue
    if (!platform().secrets.available()) throw new Error('Le stockage chiffré est indisponible sur cet appareil.')
    await platform().secrets.write(keySecret(provider, keyAccount), key)
    aiKeyCache[provider] = key
    keyMeta[provider] = { at: Date.now(), dirty: true }
    await saveKeyMeta()
    keysChanged()
  },
  /** Supprimée ici, elle l'est aussi sur les autres appareils du compte (sinon elle reviendrait). */
  async clear(provider: AiKeyProvider): Promise<void> {
    await keyQueue
    aiKeyCache[provider] = null
    await platform()
      .secrets.remove(keySecret(provider, keyAccount))
      .catch(() => undefined)
    keyMeta[provider] = { at: Date.now(), dirty: true }
    await saveKeyMeta()
    keysChanged()
  },

  /** Compte dont les clés sont chargées (pour ne rien mélanger si l'élève change de compte pendant une synchro). */
  account(): string | null {
    return keyAccount
  },
  /** Ce qui part sur le serveur : les clés changées (ou supprimées) sur cet appareil. */
  outgoing(): SyncedKey[] {
    return KEY_PROVIDERS.filter((p) => keyMeta[p].dirty).map((provider) => {
      const key = aiKeyCache[provider]
      return key ? { provider, updatedAt: keyMeta[provider].at, key } : { provider, updatedAt: keyMeta[provider].at, deleted: true }
    })
  },
  /**
   * Réponse du serveur (les clés du compte) : la plus récente gagne. Renvoie `changed` si une clé a changé
   * ici, et `resend` si une clé de cet appareil manque sur le serveur (elle partira tout de suite).
   */
  async incoming(account: string, remote: SyncedKey[]): Promise<{ changed: boolean; resend: boolean }> {
    await keyQueue
    if (account !== keyAccount) return { changed: false, resend: false }
    let changed = false
    let resend = false
    for (const provider of KEY_PROVIDERS) {
      const r = remote.find((x) => x.provider === provider)
      const local = aiKeyCache[provider]
      const meta = keyMeta[provider]
      if (!r) {
        // Inconnue du serveur (jamais envoyée, ou effacée là-bas) alors qu'elle est ici : on l'envoie.
        if (local && !meta.dirty) {
          keyMeta[provider] = { at: meta.at || Date.now(), dirty: true }
          resend = true
        }
        continue
      }
      const remoteKey = r.deleted ? null : (r.key ?? null)
      if (remoteKey === local) {
        keyMeta[provider] = { at: r.updatedAt, dirty: false }
        continue
      }
      // Changée ici depuis : c'est celle-ci qui partira.
      if (meta.dirty && meta.at > r.updatedAt) continue
      // Changée sur un autre appareil du compte : on la prend.
      try {
        if (remoteKey) await platform().secrets.write(keySecret(provider, account), remoteKey)
        else await platform().secrets.remove(keySecret(provider, account))
      } catch (e) {
        log(`Clé API reçue mais pas enregistrée : ${e instanceof Error ? e.message : String(e)}`)
        continue
      }
      aiKeyCache[provider] = remoteKey
      keyMeta[provider] = { at: r.updatedAt, dirty: false }
      changed = true
    }
    await saveKeyMeta()
    return { changed, resend }
  },
  /** Clé enregistrée ou supprimée sur cet appareil (Sacado Cloud l'envoie quelques secondes plus tard). */
  onChange(cb: () => void): () => void {
    keyListeners.add(cb)
    return () => keyListeners.delete(cb)
  }
}

// ------------------------------------------------------------ Chargement

export async function initStore(): Promise<void> {
  const p = platform()
  const [s, c, st, t, r] = await Promise.all(
    ['settings.json', 'cache.json', 'state.json', 'tasks.json', 'revisions.json'].map((n) => p.persist.read(n).catch(() => null))
  )
  const saved = parse<Partial<Settings>>(s ?? null, {})
  settingsCache = mergeSettings(structuredClone(DEFAULT_SETTINGS), saved)
  settingsCache.teacherSite = cleanTeacherSite(settingsCache.teacherSite)
  // Sur téléphone et sur le site, pas d'IA locale (Ollama tourne sur un PC) : Gemini, gratuit lui aussi, par défaut.
  if (!saved.ai?.provider && p.kind !== 'desktop') settingsCache.ai.provider = 'gemini'
  cacheData = parse<Record<string, CacheEntry>>(c ?? null, {})
  stateCache = { ...emptyState(), ...parse<Partial<SyncState>>(st ?? null, {}) }
  stateCache.initialized = { ...(stateCache.initialized ?? {}) }
  tasksCache = parse<PersonalTask[]>(t ?? null, [])
  revisionsCache = parse<StoredRevision[]>(r ?? null, [])
  try {
    secretsCache = parse<Secrets | null>(await p.secrets.read('secrets'), null)
  } catch (e) {
    log(`Identifiants illisibles : ${(e as Error).message}`)
    secretsCache = null
  }
  // Les clés API sont chargées à la connexion, pour le compte connecté (aiKey.useAccount).
}
