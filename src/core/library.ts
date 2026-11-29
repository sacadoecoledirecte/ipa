// Sacado Cloud : les fiches, quiz, flashcards et tâches perso de l'élève sauvegardés sur le serveur de
// Sacado et retrouvés sur tous ses appareils (PC, site, téléphone), sans compte à créer : c'est son compte
// EcoleDirecte ou Pronote qui les relie. L'appareil envoie une fois au serveur une preuve de connexion
// (en-têtes EcoleDirecte, ou dernier jeton Pronote) ; le serveur demande au logiciel si c'est bien ce
// compte, puis ne garde qu'une empreinte de l'identifiant (ni le jeton, ni le nom, ni les notes).
//
// Activé tout seul à la connexion, sur chaque appareil ; l'élève peut le désactiver (Paramètres).
//
// Synchro : chaque appareil envoie ce qui a changé chez lui (créé, modifié, supprimé) et reçoit ce
// qui a changé ailleurs ; pour une même révision ou tâche, la modification la plus récente gagne.
// Les discussions avec l'IA restent sur l'appareil (elles contiennent le texte des cours).

import type { LibraryStatus, PersonalTask, RevisionDoc } from '../shared/types'
import { CloudError, cloudRequest } from './cloud'
import { log, platform } from './platform'
import { session } from './session'
import { aiKey, revisions, tasks, type StoredRevision, type SyncedKey } from './store'

type Pending = Record<string, 'changed' | 'deleted'>

interface State {
  enabled: boolean
  /** L'élève l'a désactivé : plus d'activation automatique. */
  optedOut?: boolean
  /** Date (serveur) jusqu'à laquelle les changements des autres appareils ont été reçus. */
  since: number
  /** Révisions modifiées sur cet appareil, pas encore envoyées. */
  pending: Pending
  tasksSince?: number
  pendingTasks?: Pending
  lastSync?: number
  saved?: number
  error?: string
}

const SYNCED_KINDS = new Set(['fiche', 'quiz', 'flashcards'])
const syncable = (d: RevisionDoc): boolean => SYNCED_KINDS.has(d.kind)

const empty = (): State => ({ enabled: false, since: 0, pending: {}, tasksSince: 0, pendingTasks: {} })

/** Un état par compte EcoleDirecte (deux élèves sur le même PC ne mélangent rien). */
const states = new Map<string, State>()
let running: Promise<LibraryStatus> | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<(what: 'revisions' | 'tasks' | 'keys') => void>()

function fileName(): string | null {
  return session.account ? `library-${session.account.id}.json` : null
}

async function load(): Promise<State> {
  const name = fileName()
  if (!name) return empty()
  const hit = states.get(name)
  if (hit) return hit
  let s = empty()
  try {
    const raw = await platform().persist.read(name)
    if (raw) s = { ...empty(), ...(JSON.parse(raw) as Partial<State>) }
  } catch {
    s = empty()
  }
  s.pendingTasks ??= {}
  s.tasksSince ??= 0
  states.set(name, s)
  return s
}

async function save(s: State): Promise<void> {
  const name = fileName()
  if (!name) return
  states.set(name, s)
  await platform()
    .persist.write(name, JSON.stringify(s))
    .catch(() => undefined)
}

function status(s: State): LibraryStatus {
  return {
    enabled: s.enabled,
    optedOut: !!s.optedOut,
    syncing: !!running,
    count: revisions.list().filter(syncable).length,
    saved: s.saved,
    lastSync: s.lastSync,
    error: s.error
  }
}

/** Ce qui part sur le serveur : la révision, sans ce qui ne concerne que cet appareil. */
function payload(d: StoredRevision): Partial<RevisionDoc> {
  const { contextText: _ctx, shares: _shares, chat: _chat, ...rest } = d
  return { ...rest, updatedAt: d.updatedAt ?? d.createdAt }
}

/** Pseudo montré dans les dossiers partagés : le prénom EcoleDirecte (le nom de famille n'est jamais envoyé). */
function firstName(): string | undefined {
  const p = session.account?.prenom?.trim()
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : undefined
}

/**
 * Relie l'appareil au compte de l'élève : le serveur le vérifie auprès d'EcoleDirecte (avec les mêmes
 * en-têtes que cette session) ou de Pronote (en se connectant une fois avec le dernier jeton) ; chaque
 * adaptateur sait quoi envoyer et quoi reprendre de la réponse (provider.ts → cloudLink).
 */
async function link(): Promise<number> {
  if (session.account?.demo) throw new Error('Sacado Cloud n’est pas disponible avec le compte de démonstration.')
  const r = await session.run((p) =>
    p.cloudLink((proof) => cloudRequest<Record<string, unknown>>('POST', '/account/link', { ...proof, pseudo: firstName() }))
  )
  return Number(r.count) || 0
}

/** Tout ce qui est sur cet appareil part aussi (révisions et tâches des deux côtés sont réunies). */
function markAll(s: State): void {
  for (const d of revisions.list().filter(syncable)) s.pending[d.id] ??= 'changed'
  for (const t of tasks.list()) s.pendingTasks![t.id] ??= 'changed'
}

async function activate(s: State): Promise<void> {
  const saved = await link()
  s.enabled = true
  s.optedOut = false
  s.since = 0
  s.tasksSince = 0
  s.saved = saved
  s.error = undefined
  markAll(s)
  await save(s)
}

/** Reçoit les révisions changées ailleurs ; renvoie vrai si des révisions ont changé ici. */
async function pull(s: State): Promise<boolean> {
  let touched = false
  for (let round = 0; round < 20; round++) {
    const r = await cloudRequest<{ docs: Array<{ id: string; updatedAt: number; deleted: boolean; doc?: RevisionDoc }>; more: boolean; until: number }>(
      'GET',
      `/library?since=${s.since}`
    )
    for (const item of r.docs) {
      const local = revisions.get(item.id)
      const localAt = local ? (local.updatedAt ?? local.createdAt) : 0
      // Modifiée ici depuis : c'est cette version qui ira sur le serveur.
      if (s.pending[item.id] && localAt > item.updatedAt) continue
      if (item.deleted) {
        if (local && localAt <= item.updatedAt) {
          revisions.remove(item.id, { remote: true })
          touched = true
        }
      } else if (item.doc && (!local || localAt < item.updatedAt)) {
        revisions.save({ ...item.doc, id: item.id, updatedAt: item.updatedAt, shares: local?.shares }, { remote: true })
        touched = true
      }
      delete s.pending[item.id]
    }
    s.since = Math.max(s.since, r.until)
    if (!r.more) break
  }
  return touched
}

/** Envoie les révisions changées sur cet appareil, par paquets (le serveur garde la plus récente). */
async function push(s: State): Promise<void> {
  const ids = Object.keys(s.pending)
  let batch: Array<Record<string, unknown>> = []
  let size = 0
  const send = async (): Promise<void> => {
    if (!batch.length) return
    const r = await cloudRequest<{ accepted: string[]; rejected: Array<{ id: string; error: string }>; count: number }>('POST', '/library', { docs: batch })
    for (const id of r.accepted) delete s.pending[id]
    for (const { id, error } of r.rejected) {
      log(`Sacado Cloud : révision refusée (${error})`)
      delete s.pending[id]
    }
    s.saved = r.count
    batch = []
    size = 0
  }
  for (const id of ids) {
    const doc = revisions.get(id)
    let item: Record<string, unknown>
    if (s.pending[id] === 'deleted' || !doc) item = { id, deleted: true, updatedAt: Date.now() }
    else if (!syncable(doc)) {
      delete s.pending[id]
      continue
    } else item = { id, updatedAt: doc.updatedAt ?? doc.createdAt, doc: payload(doc) }
    const bytes = JSON.stringify(item).length
    if (batch.length && (size + bytes > 1_200_000 || batch.length >= 50)) await send()
    batch.push(item)
    size += bytes
  }
  await send()
}

/** Tâches perso : même principe que les révisions. */
async function pullTasks(s: State): Promise<boolean> {
  let touched = false
  const pending = s.pendingTasks!
  for (let round = 0; round < 10; round++) {
    const r = await cloudRequest<{ tasks: Array<{ id: string; updatedAt: number; deleted: boolean; task?: PersonalTask }>; more: boolean; until: number }>(
      'GET',
      `/tasks?since=${s.tasksSince ?? 0}`
    )
    for (const item of r.tasks) {
      const local = tasks.get(item.id)
      const localAt = local ? (local.updatedAt ?? local.createdAt) : 0
      if (pending[item.id] && localAt > item.updatedAt) continue
      if (item.deleted) {
        if (local && localAt <= item.updatedAt) {
          tasks.remove(item.id, { remote: true })
          touched = true
        }
      } else if (item.task && (!local || localAt < item.updatedAt)) {
        tasks.save({ ...item.task, id: item.id, updatedAt: item.updatedAt }, { remote: true })
        touched = true
      }
      delete pending[item.id]
    }
    s.tasksSince = Math.max(s.tasksSince ?? 0, r.until)
    if (!r.more) break
  }
  return touched
}

async function pushTasks(s: State): Promise<void> {
  const pending = s.pendingTasks!
  const ids = Object.keys(pending)
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100).map((id) => {
      const t = tasks.get(id)
      return pending[id] === 'deleted' || !t ? { id, deleted: true, updatedAt: Date.now() } : { id, updatedAt: t.updatedAt ?? t.createdAt, task: t }
    })
    const r = await cloudRequest<{ accepted: string[] }>('POST', '/tasks', { tasks: batch })
    for (const id of r.accepted) delete pending[id]
    // Refusées (plus de 1 000 tâches) : on n'insiste pas.
    for (const b of batch) delete pending[b.id]
  }
}

/**
 * Clés API d'IA (Gemini, Claude) reliées au compte : celles changées ici partent, celles enregistrées sur
 * un autre appareil du compte arrivent. Renvoie vrai si une clé a changé ici.
 */
async function syncKeys(): Promise<boolean> {
  const account = session.account ? String(session.account.id) : null
  if (!account) return false
  await aiKey.useAccount(account)
  let changed = false
  // Deux tours au plus : le second envoie une clé de cet appareil que le serveur n'avait pas.
  for (let round = 0; round < 2; round++) {
    const r = await cloudRequest<{ keys?: SyncedKey[] }>('POST', '/account/keys', { keys: aiKey.outgoing() })
    const res = await aiKey.incoming(account, r.keys ?? [])
    changed ||= res.changed
    if (!res.resend) break
  }
  return changed
}

async function runSync(): Promise<LibraryStatus> {
  const s = await load()
  if (!session.isLoggedIn()) return status(s)
  // Compte de démonstration : rien n'est envoyé sur le serveur.
  if (session.account?.demo) return { ...status(s), enabled: false, error: 'Sacado Cloud n’est pas disponible avec le compte de démonstration.' }
  if (!s.enabled) {
    if (s.optedOut) return status(s)
    // Activé par défaut : dès la connexion, sur chaque appareil.
    try {
      await activate(s)
    } catch (e) {
      s.error = e instanceof Error ? e.message : String(e)
      log(`Sacado Cloud (activation) : ${s.error}`)
      await save(s)
      return status(s)
    }
  }
  try {
    let touched: boolean
    let touchedTasks = false
    try {
      touched = await pull(s)
    } catch (e) {
      // Appareil plus relié (oublié par le serveur après des mois, ou données effacées ailleurs) : on le relie à nouveau.
      if (e instanceof CloudError && e.status === 401 && e.body?.reason === 'account') {
        await link()
        s.since = 0
        s.tasksSince = 0
        markAll(s)
        touched = await pull(s)
      } else throw e
    }
    await push(s)
    try {
      touchedTasks = await pullTasks(s)
      await pushTasks(s)
    } catch (e) {
      // Serveur pas encore à jour (ancienne version) : les révisions passent quand même.
      if (!(e instanceof CloudError && e.status === 404)) throw e
    }
    let touchedKeys = false
    try {
      touchedKeys = await syncKeys()
    } catch (e) {
      // Une clé qui ne passe pas ne bloque pas la synchro des révisions (elle repartira la prochaine fois).
      if (!(e instanceof CloudError && e.status === 404)) log(`Sacado Cloud (clés API) : ${e instanceof Error ? e.message : String(e)}`)
    }
    s.lastSync = Date.now()
    s.error = undefined
    if (touched) for (const cb of listeners) cb('revisions')
    if (touchedTasks) for (const cb of listeners) cb('tasks')
    if (touchedKeys) for (const cb of listeners) cb('keys')
  } catch (e) {
    s.error = e instanceof Error ? e.message : String(e)
    log(`Sacado Cloud : ${s.error}`)
  }
  await save(s)
  return status(s)
}

function sync(): Promise<LibraryStatus> {
  if (!running) {
    running = runSync().finally(() => {
      running = null
    })
  }
  return running
}

function soon(): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void sync(), 4_000)
}

// Chaque changement fait sur cet appareil est noté, puis envoyé quelques secondes plus tard.
revisions.onChange(({ id, deleted }) => {
  void (async () => {
    const s = await load()
    if (!s.enabled) return
    s.pending[id] = deleted ? 'deleted' : 'changed'
    await save(s)
    soon()
  })()
})
tasks.onChange(({ id, deleted }) => {
  void (async () => {
    const s = await load()
    if (!s.enabled) return
    s.pendingTasks![id] = deleted ? 'deleted' : 'changed'
    await save(s)
    soon()
  })()
})
// Clé API enregistrée ou supprimée ici : elle part elle aussi (l'appareil note lui-même ce qui reste à envoyer).
aiKey.onChange(() => {
  void load().then((s) => s.enabled && soon())
})
// Chaque compte a ses clés : on charge celles du compte qui se connecte (et plus aucune à la déconnexion).
session.on('changed', (st) => {
  void aiKey.useAccount(st.state === 'logged-in' && st.account ? String(st.account.id) : null)
})

export const library = {
  async status(): Promise<LibraryStatus> {
    return status(await load())
  },

  async enable(): Promise<LibraryStatus> {
    if (!session.isLoggedIn()) throw new Error('Connecte-toi d’abord à EcoleDirecte ou à Pronote.')
    await activate(await load())
    return sync()
  },

  /** Arrêt voulu par l'élève : plus d'activation automatique sur cet appareil (rien n'est effacé). */
  async disable(): Promise<LibraryStatus> {
    const s = await load()
    await cloudRequest('POST', '/account/unlink').catch(() => undefined)
    Object.assign(s, empty(), { optedOut: true })
    await save(s)
    return status(s)
  },

  sync,

  /** Efface tout du serveur (révisions, Cloud, tâches) ; ce qui est sur les appareils reste. */
  async erase(): Promise<LibraryStatus> {
    const s = await load()
    try {
      await cloudRequest('DELETE', '/account')
    } catch (e) {
      if (!(e instanceof CloudError && e.status === 401)) throw e
    }
    Object.assign(s, empty(), { optedOut: true })
    await save(s)
    return status(s)
  },

  /**
   * Avant d'utiliser l'onglet Cloud : l'appareil doit être relié au compte (activé tout seul, sauf si
   * l'élève l'a désactivé).
   */
  async ready(): Promise<void> {
    const s = await load()
    if (s.enabled) return
    if (s.optedOut) throw new Error('Sacado Cloud est désactivé sur cet appareil : réactive-le dans les Paramètres.')
    const st = await sync()
    if (!st.enabled) throw new Error(st.error ?? 'Sacado Cloud n’a pas pu être activé. Réessaie dans un moment.')
  },

  /** L'appareil n'est plus relié (serveur) : on le relie à nouveau. */
  async relink(): Promise<void> {
    await link()
  },

  /** Révisions, tâches ou clés API reçues d'un autre appareil (pour rafraîchir l'interface). */
  onChanged(cb: (what: 'revisions' | 'tasks' | 'keys') => void): () => void {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }
}
