// Partage des révisions entre élèves, via l'API du site de Sacado (server/api.mjs, base D1).
//
// Le même code tourne dans l'appli Windows, sur le site et dans l'appli Android : tout le monde
// est relié au même serveur. Pas de compte : au premier partage, l'appareil reçoit un identifiant
// et un secret (gardés chiffrés, comme la clé API) et l'élève choisit un pseudo.
//
// Le serveur ne garde qu'une copie de la révision, supprimée automatiquement 3 jours après le
// contrôle (ou au bout d'une semaine) ; l'original reste dans « Mes révisions ».

import type {
  CloudFolder,
  CloudFolderDetail,
  CloudItem,
  CloudProfile,
  CloudShared,
  CodeTarget,
  RevisionDoc
} from '../shared/types'
import { log, platform } from './platform'
import { session } from './session'
import { revisions, type StoredRevision } from './store'
import { uuid } from './util'

const DEFAULT_URL = 'https://ed-sacado.com'

interface Credentials {
  id: string
  secret: string
  pseudo: string
}

/**
 * Une identité de partage par compte EcoleDirecte : deux élèves qui utilisent Sacado sur le même
 * PC ne voient pas les dossiers l'un de l'autre, et se déconnecter ne fait rien perdre.
 */
function secretName(): string {
  return session.account ? `cloud-${session.account.id}` : 'cloud'
}

/** Identités déjà lues dans le stockage chiffré (par plateforme, puis par compte). */
const loaded = new WeakMap<object, Map<string, Credentials | null>>()

function memory(): Map<string, Credentials | null> {
  const p = platform()
  let m = loaded.get(p)
  if (!m) loaded.set(p, (m = new Map()))
  return m
}

export class CloudError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown> | null
  ) {
    super(message)
  }
}

function baseUrl(): string {
  return (platform().cloudUrl || DEFAULT_URL).replace(/\/+$/, '')
}

async function loadCreds(): Promise<Credentials | null> {
  const name = secretName()
  const m = memory()
  if (m.has(name)) return m.get(name)!
  let c: Credentials | null = null
  try {
    const raw = await platform().secrets.read(name)
    const v = raw ? (JSON.parse(raw) as Credentials) : null
    c = v && typeof v.id === 'string' && typeof v.secret === 'string' ? v : null
  } catch {
    c = null
  }
  m.set(name, c)
  return c
}

async function saveCreds(c: Credentials | null): Promise<void> {
  const name = secretName()
  memory().set(name, c)
  if (c) await platform().secrets.write(name, JSON.stringify(c))
  else await platform().secrets.remove(name).catch(() => undefined)
}

function parse(text: string): unknown {
  try {
    return text ? (JSON.parse(text) as unknown) : null
  } catch {
    return null
  }
}

async function send(method: 'GET' | 'POST' | 'DELETE', path: string, body: unknown, auth: Credentials | null, timeoutMs = 25_000): Promise<unknown> {
  let res
  try {
    res = await platform().http({
      url: `${baseUrl()}/api${path}`,
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(auth ? { Authorization: `Bearer ${auth.id}.${auth.secret}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      timeoutMs
    })
  } catch (e) {
    log(`Partage : ${(e as Error).message}`)
    throw new Error('Impossible de joindre le serveur de partage. Vérifie ta connexion internet.')
  }
  const value = parse(res.text)
  const json = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  if (res.status >= 400) {
    const message = typeof json?.error === 'string' ? json.error : `Le serveur de partage ne répond pas correctement (${res.status}).`
    throw new CloudError(message, res.status, json)
  }
  return value
}

/** Pseudo proposé : le prénom EcoleDirecte (modifiable). Le nom de famille n'est jamais envoyé. */
function defaultPseudo(): string {
  const p = session.account?.prenom?.trim()
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : 'Élève'
}

async function register(pseudo = defaultPseudo()): Promise<Credentials> {
  const r = (await send('POST', '/device', { pseudo }, null)) as Credentials
  const c = { id: r.id, secret: r.secret, pseudo: r.pseudo }
  await saveCreds(c)
  return c
}

/** Requête authentifiée ; inscrit l'appareil au besoin (et à nouveau s'il a été oublié du serveur). */
export async function cloudRequest<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, timeoutMs?: number): Promise<T> {
  return call<T>(method, path, body, timeoutMs)
}

/** Fichier binaire (onglet Cloud) : ses octets et son type. */
export async function cloudFile(path: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const c = (await loadCreds()) ?? (await register())
  let res
  try {
    res = await platform().http({
      url: `${baseUrl()}/api${path}`,
      method: 'GET',
      headers: { Authorization: `Bearer ${c.id}.${c.secret}` },
      binary: true,
      timeoutMs: 120_000
    })
  } catch (e) {
    log(`Cloud : ${(e as Error).message}`)
    throw new Error('Impossible de joindre Sacado Cloud. Vérifie ta connexion internet.')
  }
  if (res.status >= 400) {
    const value = parse(res.text)
    const json = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
    throw new CloudError(typeof json?.error === 'string' ? json.error : `Sacado Cloud ne répond pas correctement (${res.status}).`, res.status, json)
  }
  return { bytes: res.bytes ?? new Uint8Array(), mime: (res.headers['content-type'] ?? 'application/octet-stream').split(';')[0]!.trim() }
}

async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, timeoutMs?: number): Promise<T> {
  const c = (await loadCreds()) ?? (await register())
  try {
    return (await send(method, path, body, c, timeoutMs)) as T
  } catch (e) {
    if (e instanceof CloudError && e.status === 401 && e.body?.reason === 'device') {
      // Appareil inactif depuis des mois (effacé par le ménage) : nouvelle inscription, même pseudo.
      await saveCreds(null)
      const fresh = await register(c.pseudo)
      return (await send(method, path, body, fresh, timeoutMs)) as T
    }
    throw e
  }
}

/** Ce qui part sur le serveur : le contenu de la révision, sans rien de personnel. */
function payload(d: StoredRevision): Partial<RevisionDoc> {
  return {
    kind: d.kind,
    title: d.title,
    subject: d.subject,
    subjectCode: d.subjectCode,
    topic: d.topic,
    testDate: d.testDate,
    model: d.model,
    sources: d.sources,
    createdAt: d.createdAt,
    fiche: d.fiche,
    markdown: d.fiche ? undefined : d.markdown,
    quiz: d.quiz,
    flashcards: d.flashcards
  }
}

function record(docId: string, item: CloudItem): void {
  const now = Date.now()
  revisions.update(docId, (d) => ({
    ...d,
    shares: [
      ...(d.shares ?? []).filter((s) => s.id !== item.id && s.expiresAt > now),
      { id: item.id, folderId: item.folderId ?? undefined, folderName: item.folderName, code: item.code, expiresAt: item.expiresAt }
    ]
  }))
}

export const cloud = {
  async me(): Promise<CloudProfile | null> {
    const c = await loadCreds()
    return c ? { id: c.id, pseudo: c.pseudo } : null
  },

  async setPseudo(pseudo: string): Promise<CloudProfile> {
    const clean = pseudo.trim().slice(0, 24)
    if (!clean) throw new Error('Choisis un pseudo.')
    const c = await loadCreds()
    if (!c) {
      const r = await register(clean)
      return { id: r.id, pseudo: r.pseudo }
    }
    const r = await call<CloudProfile>('POST', '/me', { pseudo: clean })
    await saveCreds({ ...c, pseudo: r.pseudo })
    return r
  },

  async folders(): Promise<CloudFolder[]> {
    // Sans inscription, aucun dossier : inutile de créer un appareil juste pour regarder.
    if (!(await loadCreds())) return []
    return call<CloudFolder[]>('GET', '/folders')
  },

  createFolder(name: string): Promise<CloudFolder> {
    return call<CloudFolder>('POST', '/folders', { name })
  },

  folder(id: string): Promise<CloudFolderDetail> {
    return call<CloudFolderDetail>('GET', `/folders/${encodeURIComponent(id)}`)
  },

  async leaveFolder(id: string): Promise<void> {
    await call('POST', `/folders/${encodeURIComponent(id)}/leave`)
  },

  redeem(code: string): Promise<CodeTarget> {
    return call<CodeTarget>('POST', '/redeem', { code })
  },

  async share(docId: string, folderId?: string): Promise<CloudItem> {
    const doc = revisions.get(docId)
    if (!doc) throw new Error('Révision introuvable.')
    if (doc.kind === 'chat') throw new Error('Les discussions restent privées : partage plutôt une fiche, un quiz ou des flashcards.')
    try {
      const item = await call<CloudItem>('POST', '/items', { folderId: folderId ?? null, doc: payload(doc) })
      record(docId, item)
      return item
    } catch (e) {
      // Déjà déposée (par soi ou par un autre) : on la retrouve quand même dans « partagée dans ».
      const existing = e instanceof CloudError ? (e.body?.item as CloudItem | undefined) : undefined
      if (existing?.mine) record(docId, existing)
      throw e
    }
  },

  open(id: string): Promise<CloudShared> {
    return call<CloudShared>('GET', `/items/${encodeURIComponent(id)}`)
  },

  async unshare(id: string): Promise<void> {
    await call('DELETE', `/items/${encodeURIComponent(id)}`)
    for (const d of revisions.list()) {
      if (d.shares?.some((s) => s.id === id)) revisions.update(d.id, (x) => ({ ...x, shares: x.shares!.filter((s) => s.id !== id) }))
    }
  },

  /** Copie une révision partagée dans « Mes révisions » : elle y reste, même après sa suppression du serveur. */
  async keep(id: string): Promise<RevisionDoc> {
    const { doc, item, folderName } = await cloud.open(id)
    const kept: StoredRevision = {
      ...doc,
      id: uuid(),
      shares: undefined,
      from: { author: item.author, folderName: folderName ?? item.folderName }
    }
    revisions.save(kept)
    return kept
  },

  /** Révisions qui seront supprimées du serveur dans moins d'un jour (pour prévenir l'élève). */
  async expiring(): Promise<CloudItem[]> {
    if (!(await loadCreds())) return []
    return call<CloudItem[]>('GET', '/expiring')
  }
}
