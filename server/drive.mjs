// Onglet Cloud (/api/drive…) : dossiers, sous-dossiers, fichiers et copies de révisions de chaque
// élève, rangés comme il veut ; partage d'un dossier par code (les membres voient et ajoutent) ;
// tâches perso synchronisées (/api/tasks).
//
// Place limitée par compte (tout ce qui est dans ses dossiers, y compris ce que les membres de ses
// dossiers partagés y ajoutent) et pour tout le serveur, pour rester dans l'offre gratuite de Cloudflare :
// - avec R2 (binding FILES) : 100 Mo par compte, 9 Go en tout ;
// - sans R2 : fichiers dans la base D1, 20 Mo par compte, 350 Mo en tout.
// Fichiers envoyés et lus par morceaux de 1 Mo (en base64 dans du JSON, comme le reste de l'API).

import { cleanDoc } from './api.mjs'
import { ApiError, b64Size, b64ToBytes, bump, clip, json, list, randomCode, rec } from './common.mjs'

const MB = 1024 * 1024
const DAY = 86_400_000
const HOUR = 3_600_000
/** Taille d'un morceau de fichier (avant base64). */
export const CHUNK = MB

const DRIVE = {
  fileMax: 20 * MB,
  quota: { r2: 100 * MB, d1: 20 * MB },
  global: { r2: 9 * 1024 * MB, d1: 350 * MB },
  /** Éléments (dossiers, fichiers, révisions) par compte. */
  nodes: 3000,
  depth: 12,
  membersPerFolder: 40,
  joinedFolders: 40,
  joinPerHour: 30,
  revisionBytes: 450_000,
  tasks: 1000
}

/** Fichier en cours d'envoi (pas encore visible) : marqué dans `body`. */
const UPLOADING = 'uploading'

/** @param {{ FILES?: R2Bucket }} env */
function storageOf(env) {
  return env.FILES ? 'r2' : 'd1'
}

/** @param {{ FILES?: R2Bucket }} env */
function limits(env) {
  const s = storageOf(env)
  return { storage: s, quota: DRIVE.quota[s], fileMax: Math.min(DRIVE.fileMax, DRIVE.quota[s]), global: DRIVE.global[s] }
}

/** @param {unknown} v */
function cleanName(v) {
  const name = clip(v, 300).replace(/[\\/]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!name) throw new ApiError(400, 'Donne un nom.')
  return name
}

/** @param {unknown} v */
function nodeId(v) {
  const id = typeof v === 'string' ? v : ''
  if (!/^[\w-]{8,64}$/.test(id)) throw new ApiError(404, 'Ce dossier ou ce fichier n’existe plus.')
  return id
}

const COLS = `n.id, n.account_id, n.author_id, n.parent_id, n.kind, n.name, n.mime, n.size, n.subject, n.share_code,
  n.created_at, n.updated_at, a.pseudo AS author_pseudo, o.pseudo AS owner_pseudo,
  CASE WHEN n.share_code IS NULL THEN 0 ELSE (SELECT COUNT(*) FROM drive_members m WHERE m.folder_id = n.id) END AS members`
const FROM = 'FROM drive_nodes n LEFT JOIN accounts a ON a.id = n.author_id LEFT JOIN accounts o ON o.id = n.account_id'
const VISIBLE = `NOT (n.kind = 'file' AND COALESCE(n.body, '') = '${UPLOADING}')`

/** @param {any} row @param {string} me */
function nodeOut(row, me) {
  return {
    id: String(row.id),
    parentId: row.parent_id ? String(row.parent_id) : null,
    kind: String(row.kind),
    name: String(row.name),
    mime: String(row.mime ?? ''),
    size: Number(row.size ?? 0),
    subject: row.subject ? String(row.subject) : undefined,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    author: row.author_pseudo ? String(row.author_pseudo) : 'Élève',
    owner: row.owner_pseudo ? String(row.owner_pseudo) : 'Élève',
    mine: row.author_id === me,
    ownedByMe: row.account_id === me,
    shared: row.share_code ? { code: String(row.share_code), members: Number(row.members ?? 0) } : undefined
  }
}

/** @param {D1Database} db @param {string} id @param {string} me */
async function fetchNode(db, id, me) {
  const row = await db.prepare(`SELECT ${COLS} ${FROM} WHERE n.id = ?`).bind(id).first()
  if (!row) throw new ApiError(404, 'Ce dossier ou ce fichier n’existe plus.')
  return nodeOut(row, me)
}

const CHAIN = `WITH RECURSIVE chain(id, parent_id, account_id, author_id, kind, name, share_code, storage, size, mime, body_flag, depth) AS (
    SELECT id, parent_id, account_id, author_id, kind, name, share_code, storage, size, mime, CASE WHEN body = '${UPLOADING}' THEN 1 ELSE 0 END, 0
    FROM drive_nodes WHERE id = ?1
    UNION ALL
    SELECT n.id, n.parent_id, n.account_id, n.author_id, n.kind, n.name, n.share_code, n.storage, n.size, n.mime, 0, c.depth + 1
    FROM drive_nodes n JOIN chain c ON n.id = c.parent_id WHERE c.depth < 30
  )
  SELECT c.*, (SELECT 1 FROM drive_members m WHERE m.folder_id = c.id AND m.account_id = ?2) AS member
  FROM chain c ORDER BY c.depth DESC`

/**
 * Droits sur un élément : propriétaire de l'arborescence, ou membre d'un dossier partagé qui le contient.
 * `path` : les dossiers depuis la racine (propriétaire) ou depuis le dossier partagé (membre).
 * @param {D1Database} db @param {string} id @param {string} me
 */
async function access(db, id, me) {
  const r = await db.prepare(CHAIN).bind(nodeId(id), me).all()
  const chain = /** @type {any[]} */ (r.results)
  const node = chain[chain.length - 1]
  if (!node) throw new ApiError(404, 'Ce dossier ou ce fichier n’existe plus.')
  const owner = node.account_id === me
  const sharedAt = chain.findIndex((c) => c.share_code && Number(c.member) === 1)
  if (!owner && sharedAt < 0) throw new ApiError(403, 'Tu n’as pas accès à ce dossier.')
  const path = chain
    .slice(owner ? 0 : sharedAt)
    .filter((c) => c.kind === 'folder')
    .map((c) => ({ id: String(c.id), name: String(c.name) }))
  return { node, owner, depth: chain.length, path, uploading: Number(node.body_flag) === 1 }
}

/** Où ajouter quelque chose : dans quel compte (sa place) et à quelle profondeur. @param {D1Database} db @param {unknown} parentId @param {string} me */
async function target(db, parentId, me) {
  if (!parentId) return { account: me, depth: 0, parent: '' }
  const a = await access(db, String(parentId), me)
  if (a.node.kind !== 'folder') throw new ApiError(400, 'Ce n’est pas un dossier.')
  return { account: String(a.node.account_id), depth: a.depth, parent: String(a.node.id) }
}

/** @param {D1Database} db @param {string} account */
async function usage(db, account) {
  const row = await db.prepare('SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS n FROM drive_nodes WHERE account_id = ?').bind(account).first()
  return { bytes: Number(row?.bytes ?? 0), count: Number(row?.n ?? 0) }
}

/**
 * Assez de place pour `add` octets de plus dans le Cloud de `account` ?
 * @param {D1Database} db @param {any} env @param {string} account @param {string} me @param {number} add @param {boolean} [file]
 */
async function checkRoom(db, env, account, me, add, file = false) {
  const lim = limits(env)
  const u = await usage(db, account)
  if (u.count >= DRIVE.nodes) throw new ApiError(409, 'Trop d’éléments dans ce Cloud : fais un peu de ménage.')
  if (u.bytes + add > lim.quota) {
    throw new ApiError(409, account === me ? 'Ton Cloud est plein : supprime des fichiers pour faire de la place.' : 'Le Cloud de la personne qui partage ce dossier est plein.')
  }
  if (file) {
    const all = await db.prepare("SELECT COALESCE(SUM(size), 0) AS bytes FROM drive_nodes WHERE kind = 'file'").first()
    if (Number(all?.bytes ?? 0) + add > lim.global) throw new ApiError(507, 'Le serveur de Sacado est plein pour l’instant : impossible d’envoyer des fichiers.')
  }
}

/** @param {D1Database} db */
async function freeShareCode(db) {
  for (let i = 0; i < 8; i++) {
    const code = randomCode()
    if (!(await db.prepare('SELECT 1 FROM drive_nodes WHERE share_code = ?').bind(code).first())) return code
  }
  throw new ApiError(503, 'Impossible de créer un code pour l’instant. Réessaie.')
}

/** @param {number} size */
const partsOf = (size) => Math.max(1, Math.ceil(size / CHUNK))

/** @param {D1Database} db @param {any} env @param {any[]} files */
async function deleteBlobs(db, env, files) {
  for (const f of files) {
    if (f.storage === 'r2' && env.FILES) {
      await env.FILES.delete(Array.from({ length: partsOf(Number(f.size)) }, (_, i) => `${f.id}/${i}`)).catch(() => undefined)
    }
    await db.prepare('DELETE FROM drive_blobs WHERE node_id = ?').bind(f.id).run()
  }
}

/** Supprime un élément et tout ce qu'il contient (fichiers compris). @param {D1Database} db @param {any} env @param {string} id */
export async function removeTree(db, env, id) {
  const r = await db
    .prepare(
      `WITH RECURSIVE t(id, depth) AS (SELECT ?1, 0 UNION ALL SELECT n.id, t.depth + 1 FROM drive_nodes n JOIN t ON n.parent_id = t.id WHERE t.depth < 40)
       SELECT d.id, d.kind, d.storage, d.size FROM drive_nodes d JOIN t ON d.id = t.id`
    )
    .bind(id)
    .all()
  const rows = /** @type {any[]} */ (r.results)
  await deleteBlobs(db, env, rows.filter((x) => x.kind === 'file'))
  for (let i = 0; i < rows.length; i += 50) {
    const ids = rows.slice(i, i + 50).map((x) => String(x.id))
    const marks = ids.map(() => '?').join(',')
    await db.batch([
      db.prepare(`DELETE FROM drive_nodes WHERE id IN (${marks})`).bind(...ids),
      db.prepare(`DELETE FROM drive_members WHERE folder_id IN (${marks})`).bind(...ids)
    ])
  }
  return rows.length
}

/** Tout le Cloud d'un compte (« Supprimer mes données », compte abandonné). @param {D1Database} db @param {any} env @param {string} account */
export async function eraseAccountDrive(db, env, account) {
  const roots = await db.prepare("SELECT id FROM drive_nodes WHERE account_id = ? AND parent_id = ''").bind(account).all()
  for (const r of roots.results) await removeTree(db, env, String(r.id))
  // Éléments orphelins (dossier parent disparu) : rattrapés ici aussi.
  const rest = await db.prepare('SELECT id FROM drive_nodes WHERE account_id = ? LIMIT 500').bind(account).all()
  for (const r of rest.results) await removeTree(db, env, String(r.id))
  await db.batch([
    db.prepare('DELETE FROM drive_members WHERE account_id = ?').bind(account),
    db.prepare('DELETE FROM account_tasks WHERE account_id = ?').bind(account)
  ])
}

/** Ménage (cron) : envois abandonnés depuis un jour, Cloud des comptes inactifs. @param {D1Database} db @param {any} env @param {number} cutoff */
export async function purgeDrive(db, env, cutoff) {
  const now = Date.now()
  const stale = await db.prepare(`SELECT id FROM drive_nodes WHERE kind = 'file' AND body = '${UPLOADING}' AND created_at < ? LIMIT 50`).bind(now - DAY).all()
  for (const r of stale.results) await removeTree(db, env, String(r.id))
  const old = await db.prepare('SELECT id FROM accounts WHERE seen_at < ? LIMIT 20').bind(cutoff).all()
  for (const r of old.results) await eraseAccountDrive(db, env, String(r.id))
  await db.batch([
    db.prepare('DELETE FROM drive_members WHERE folder_id NOT IN (SELECT id FROM drive_nodes)'),
    db.prepare('DELETE FROM drive_blobs WHERE node_id NOT IN (SELECT id FROM drive_nodes)')
  ])
}

// --------------------------------------------------------------- Tâches

/** @param {unknown} raw @param {string} id @param {number} updatedAt */
function cleanTask(raw, id, updatedAt) {
  const o = rec(raw)
  const title = clip(o.title, 500)
  if (!title) throw new ApiError(400, 'Tâche sans titre.')
  const date = typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : undefined
  return {
    id,
    title,
    date,
    subject: clip(o.subject, 100) || undefined,
    done: o.done === true,
    createdAt: Number.isFinite(o.createdAt) ? Number(o.createdAt) : updatedAt,
    updatedAt
  }
}

// --------------------------------------------------------------- Routes

/**
 * Routes du Cloud et des tâches ; null si l'adresse n'en fait pas partie.
 * @param {{ db: D1Database, env: any, me: string, path: string, method: string, body: Record<string, any>, url: URL, now: number }} o
 * @returns {Promise<Response | null>}
 */
export async function handleDrive({ db, env, me, path, method, body, url, now }) {
  // ------------------------------------------------ Tâches perso
  if (path === '/tasks' && method === 'GET') {
    const since = Math.max(0, Number(url.searchParams.get('since')) || 0)
    const r = await db
      .prepare('SELECT task_id, updated_at, deleted, body FROM account_tasks WHERE account_id = ? AND updated_at > ? ORDER BY updated_at LIMIT 500')
      .bind(me, since)
      .all()
    const tasks = r.results.map((row) => ({
      id: String(row.task_id),
      updatedAt: Number(row.updated_at),
      deleted: Number(row.deleted) === 1,
      task: Number(row.deleted) === 1 || !row.body ? undefined : JSON.parse(String(row.body))
    }))
    return json(200, { tasks, more: tasks.length === 500, until: tasks.length ? tasks[tasks.length - 1].updatedAt : since })
  }

  if (path === '/tasks' && method === 'POST') {
    const accepted = []
    let live = Number((await db.prepare('SELECT COUNT(*) AS n FROM account_tasks WHERE account_id = ? AND deleted = 0').bind(me).first())?.n ?? 0)
    for (const raw of list(body.tasks).slice(0, 100)) {
      const o = rec(raw)
      const id = clip(o.id, 80)
      const updatedAt = Number(o.updatedAt)
      if (!/^[\w-]{2,80}$/.test(id) || !Number.isFinite(updatedAt)) continue
      const existing = await db.prepare('SELECT updated_at, deleted FROM account_tasks WHERE account_id = ? AND task_id = ?').bind(me, id).first()
      if (existing && Number(existing.updated_at) >= updatedAt) {
        accepted.push(id)
        continue
      }
      const wasLive = !!existing && Number(existing.deleted) === 0
      if (o.deleted === true) {
        await db
          .prepare(
            `INSERT INTO account_tasks (account_id, task_id, updated_at, deleted, body) VALUES (?1, ?2, ?3, 1, NULL)
             ON CONFLICT(account_id, task_id) DO UPDATE SET updated_at = ?3, deleted = 1, body = NULL`
          )
          .bind(me, id, updatedAt)
          .run()
        if (wasLive) live--
        accepted.push(id)
        continue
      }
      let task
      try {
        task = cleanTask(o.task, id, updatedAt)
      } catch {
        accepted.push(id)
        continue
      }
      if (!wasLive && live >= DRIVE.tasks) continue
      await db
        .prepare(
          `INSERT INTO account_tasks (account_id, task_id, updated_at, deleted, body) VALUES (?1, ?2, ?3, 0, ?4)
           ON CONFLICT(account_id, task_id) DO UPDATE SET updated_at = ?3, deleted = 0, body = ?4`
        )
        .bind(me, id, updatedAt, JSON.stringify(task))
        .run()
      if (!wasLive) live++
      accepted.push(id)
    }
    return json(200, { accepted })
  }

  if (path === '/account/pseudo' && method === 'POST') {
    const pseudo = clip(body.pseudo, 60).replace(/\s+/g, ' ').slice(0, 24)
    if (!pseudo) throw new ApiError(400, 'Choisis un pseudo.')
    await db.prepare('UPDATE accounts SET pseudo = ? WHERE id = ?').bind(pseudo, me).run()
    return json(200, { pseudo })
  }

  if (!path.startsWith('/drive')) return null

  // ---------------------------------------------------- Lister
  if (path === '/drive' && method === 'GET') {
    const folder = url.searchParams.get('folder')
    if (!folder) {
      const lim = limits(env)
      const [items, shared, used, pseudo] = await db.batch([
        db.prepare(`SELECT ${COLS} ${FROM} WHERE n.parent_id = '' AND n.account_id = ? AND ${VISIBLE} ORDER BY CASE n.kind WHEN 'folder' THEN 0 ELSE 1 END, n.name COLLATE NOCASE LIMIT 1000`).bind(me),
        db.prepare(`SELECT ${COLS} FROM drive_members dm JOIN drive_nodes n ON n.id = dm.folder_id LEFT JOIN accounts a ON a.id = n.author_id LEFT JOIN accounts o ON o.id = n.account_id WHERE dm.account_id = ? ORDER BY dm.joined_at DESC`).bind(me),
        db.prepare('SELECT COALESCE(SUM(size), 0) AS bytes FROM drive_nodes WHERE account_id = ?').bind(me),
        db.prepare('SELECT pseudo FROM accounts WHERE id = ?').bind(me)
      ])
      return json(200, {
        folder: null,
        path: [],
        items: items.results.map((r) => nodeOut(r, me)),
        shared: shared.results.map((r) => nodeOut(r, me)),
        usage: { used: Number(used.results[0]?.bytes ?? 0), quota: lim.quota, fileMax: lim.fileMax, chunk: CHUNK },
        pseudo: pseudo.results[0]?.pseudo ? String(pseudo.results[0].pseudo) : null,
        canEdit: true
      })
    }
    const a = await access(db, folder, me)
    if (a.node.kind !== 'folder') throw new ApiError(400, 'Ce n’est pas un dossier.')
    const items = await db
      .prepare(`SELECT ${COLS} ${FROM} WHERE n.parent_id = ? AND ${VISIBLE} ORDER BY CASE n.kind WHEN 'folder' THEN 0 ELSE 1 END, n.name COLLATE NOCASE LIMIT 1000`)
      .bind(a.node.id)
      .all()
    return json(200, {
      folder: await fetchNode(db, String(a.node.id), me),
      path: a.path,
      items: items.results.map((r) => nodeOut(r, me)),
      canEdit: true
    })
  }

  if (method !== 'POST' && !(method === 'GET' && /^\/drive\/(file|revision)\//.test(path))) throw new ApiError(404, 'Adresse inconnue.')

  // ------------------------------------------------- Dossiers
  if (path === '/drive/folder') {
    const t = await target(db, body.parentId, me)
    if (t.depth + 1 > DRIVE.depth) throw new ApiError(409, 'Trop de sous-dossiers les uns dans les autres.')
    await checkRoom(db, env, t.account, me, 0)
    const id = crypto.randomUUID()
    await db
      .prepare('INSERT INTO drive_nodes (id, account_id, author_id, parent_id, kind, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, t.account, me, t.parent, 'folder', cleanName(body.name), now, now)
      .run()
    return json(201, await fetchNode(db, id, me))
  }

  if (path === '/drive/rename') {
    const a = await access(db, String(body.id ?? ''), me)
    if (!a.owner && a.node.author_id !== me) throw new ApiError(403, 'Seule la personne qui l’a ajouté (ou le propriétaire du dossier) peut le renommer.')
    await db.prepare('UPDATE drive_nodes SET name = ?, updated_at = ? WHERE id = ?').bind(cleanName(body.name), now, a.node.id).run()
    return json(200, await fetchNode(db, String(a.node.id), me))
  }

  if (path === '/drive/move') {
    const a = await access(db, String(body.id ?? ''), me)
    if (!a.owner) throw new ApiError(403, 'Seul le propriétaire peut déplacer cet élément.')
    const t = await target(db, body.parentId, me)
    if (t.account !== me) throw new ApiError(403, 'Tu ne peux déplacer que vers tes propres dossiers.')
    if (t.parent) {
      const dest = await access(db, t.parent, me)
      if (dest.path.some((p) => p.id === a.node.id)) throw new ApiError(400, 'Impossible de mettre un dossier dans lui-même.')
    }
    await db.prepare('UPDATE drive_nodes SET parent_id = ?, updated_at = ? WHERE id = ?').bind(t.parent, now, a.node.id).run()
    return json(200, await fetchNode(db, String(a.node.id), me))
  }

  if (path === '/drive/delete') {
    const a = await access(db, String(body.id ?? ''), me)
    if (!a.owner && a.node.author_id !== me) throw new ApiError(403, 'Seule la personne qui l’a ajouté (ou le propriétaire du dossier) peut le supprimer.')
    await removeTree(db, env, String(a.node.id))
    return json(200, { ok: true })
  }

  // ------------------------------------------------- Fichiers
  if (path === '/drive/upload/start') {
    const lim = limits(env)
    const size = Math.round(Number(body.size))
    if (!Number.isFinite(size) || size <= 0) throw new ApiError(400, 'Ce fichier est vide.')
    if (size > lim.fileMax) throw new ApiError(413, `Fichier trop lourd : ${Math.round(lim.fileMax / MB)} Mo maximum.`)
    const t = await target(db, body.parentId, me)
    await checkRoom(db, env, t.account, me, size, true)
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(body.mime ?? '')) ? String(body.mime).slice(0, 100) : 'application/octet-stream'
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO drive_nodes (id, account_id, author_id, parent_id, kind, name, mime, size, body, storage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(id, t.account, me, t.parent, 'file', cleanName(body.name), mime, size, UPLOADING, lim.storage, now, now)
      .run()
    return json(201, { id, chunk: CHUNK, parts: partsOf(size) })
  }

  if (path === '/drive/upload/part') {
    const id = nodeId(body.id)
    const node = await db.prepare('SELECT id, author_id, size, storage, body FROM drive_nodes WHERE id = ?').bind(id).first()
    if (!node || node.body !== UPLOADING || node.author_id !== me) throw new ApiError(404, 'Envoi introuvable : recommence.')
    const size = Number(node.size)
    const part = Math.round(Number(body.part))
    const parts = partsOf(size)
    const data = typeof body.data === 'string' ? body.data : ''
    if (!Number.isInteger(part) || part < 0 || part >= parts || !/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0) {
      throw new ApiError(400, 'Morceau de fichier invalide.')
    }
    const expected = part === parts - 1 ? size - part * CHUNK : CHUNK
    if (b64Size(data) !== expected) throw new ApiError(400, 'Morceau de fichier incomplet : recommence.')
    if (node.storage === 'r2') {
      if (!env.FILES) throw new ApiError(503, 'Stockage indisponible.')
      await env.FILES.put(`${id}/${part}`, b64ToBytes(data))
      await db.prepare("INSERT OR REPLACE INTO drive_blobs (node_id, part, data) VALUES (?, ?, '')").bind(id, part).run()
    } else {
      await db.prepare('INSERT OR REPLACE INTO drive_blobs (node_id, part, data) VALUES (?, ?, ?)').bind(id, part, data).run()
    }
    return json(200, { ok: true })
  }

  if (path === '/drive/upload/finish') {
    const id = nodeId(body.id)
    const node = await db.prepare('SELECT id, author_id, size, storage, body FROM drive_nodes WHERE id = ?').bind(id).first()
    if (!node || node.body !== UPLOADING || node.author_id !== me) throw new ApiError(404, 'Envoi introuvable : recommence.')
    const got = await db.prepare('SELECT COUNT(*) AS n FROM drive_blobs WHERE node_id = ?').bind(id).first()
    if (Number(got?.n ?? 0) !== partsOf(Number(node.size))) throw new ApiError(400, 'Fichier incomplet : recommence l’envoi.')
    const statements = [db.prepare('UPDATE drive_nodes SET body = NULL, updated_at = ? WHERE id = ?').bind(now, id)]
    // Avec R2, les lignes ne servaient qu'à compter les morceaux reçus.
    if (node.storage === 'r2') statements.push(db.prepare('DELETE FROM drive_blobs WHERE node_id = ?').bind(id))
    await db.batch(statements)
    return json(200, await fetchNode(db, id, me))
  }

  let m = /^\/drive\/file\/([\w-]{8,64})$/.exec(path)
  if (m && method === 'GET') {
    const a = await access(db, m[1], me)
    if (a.node.kind !== 'file' || a.uploading) throw new ApiError(404, 'Ce fichier n’existe plus.')
    const size = Number(a.node.size)
    const out = new Uint8Array(size)
    let offset = 0
    for (let part = 0; part < partsOf(size); part++) {
      /** @type {Uint8Array} */
      let bytes
      if (a.node.storage === 'r2') {
        const obj = env.FILES ? await env.FILES.get(`${a.node.id}/${part}`) : null
        if (!obj) throw new ApiError(500, 'Fichier abîmé sur le serveur.')
        bytes = new Uint8Array(await obj.arrayBuffer())
      } else {
        const row = await db.prepare('SELECT data FROM drive_blobs WHERE node_id = ? AND part = ?').bind(a.node.id, part).first()
        if (!row) throw new ApiError(500, 'Fichier abîmé sur le serveur.')
        bytes = b64ToBytes(String(row.data))
      }
      out.set(bytes.subarray(0, size - offset), offset)
      offset += bytes.length
    }
    return new Response(out, {
      status: 200,
      headers: {
        'content-type': String(a.node.mime || 'application/octet-stream'),
        'cache-control': 'private, no-store',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(String(a.node.name))}`
      }
    })
  }

  // ------------------------------------------- Copies de révisions
  if (path === '/drive/revision') {
    const t = await target(db, body.parentId, me)
    // L'empreinte ne dépend que du contenu : une copie renommée reste un doublon.
    const { doc, hash } = await cleanDoc(body.doc)
    const serialized = JSON.stringify(doc)
    if (serialized.length > DRIVE.revisionBytes) throw new ApiError(413, 'Cette révision est trop longue.')
    const dup = await db.prepare("SELECT 1 FROM drive_nodes WHERE parent_id = ? AND account_id = ? AND kind = 'revision' AND hash = ?").bind(t.parent, t.account, hash).first()
    if (dup) throw new ApiError(409, 'Elle est déjà dans ce dossier.')
    await checkRoom(db, env, t.account, me, serialized.length)
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO drive_nodes (id, account_id, author_id, parent_id, kind, name, mime, size, subject, body, hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(id, t.account, me, t.parent, 'revision', cleanName(doc.title), `revision/${doc.kind}`, serialized.length, doc.subject, serialized, hash, now, now)
      .run()
    return json(201, await fetchNode(db, id, me))
  }

  m = /^\/drive\/revision\/([\w-]{8,64})$/.exec(path)
  if (m && method === 'GET') {
    const a = await access(db, m[1], me)
    if (a.node.kind !== 'revision') throw new ApiError(404, 'Cette révision n’existe plus.')
    const row = await db.prepare('SELECT body FROM drive_nodes WHERE id = ?').bind(a.node.id).first()
    return json(200, { node: await fetchNode(db, String(a.node.id), me), doc: JSON.parse(String(row?.body ?? '{}')), path: a.path })
  }

  // -------------------------------------------------- Partage
  if (path === '/drive/share') {
    const a = await access(db, String(body.id ?? ''), me)
    if (!a.owner || a.node.kind !== 'folder') throw new ApiError(403, 'Seul le propriétaire peut partager ce dossier.')
    if (!a.node.share_code) await db.prepare('UPDATE drive_nodes SET share_code = ? WHERE id = ?').bind(await freeShareCode(db), a.node.id).run()
    return json(200, await fetchNode(db, String(a.node.id), me))
  }

  if (path === '/drive/unshare') {
    const a = await access(db, String(body.id ?? ''), me)
    if (!a.owner) throw new ApiError(403, 'Seul le propriétaire peut arrêter le partage.')
    await db.batch([
      db.prepare('UPDATE drive_nodes SET share_code = NULL WHERE id = ?').bind(a.node.id),
      db.prepare('DELETE FROM drive_members WHERE folder_id = ?').bind(a.node.id)
    ])
    return json(200, await fetchNode(db, String(a.node.id), me))
  }

  if (path === '/drive/join') {
    const code = clip(body.code, 40).toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (code.length !== 6) throw new ApiError(400, 'Un code a 6 caractères (lettres et chiffres).')
    await bump(db, `join:${me}`, DRIVE.joinPerHour, HOUR, now, 'Trop de codes essayés : réessaie dans une heure.')
    const folder = await db.prepare('SELECT id, account_id FROM drive_nodes WHERE share_code = ?').bind(code).first()
    if (!folder) throw new ApiError(404, 'Code inconnu, ou le dossier n’est plus partagé.')
    const id = String(folder.id)
    if (folder.account_id !== me && !(await db.prepare('SELECT 1 FROM drive_members WHERE folder_id = ? AND account_id = ?').bind(id, me).first())) {
      const [members, mine] = await db.batch([
        db.prepare('SELECT COUNT(*) AS n FROM drive_members WHERE folder_id = ?').bind(id),
        db.prepare('SELECT COUNT(*) AS n FROM drive_members WHERE account_id = ?').bind(me)
      ])
      if (Number(members.results[0]?.n ?? 0) >= DRIVE.membersPerFolder) throw new ApiError(409, `Ce dossier est complet (${DRIVE.membersPerFolder} personnes).`)
      if (Number(mine.results[0]?.n ?? 0) >= DRIVE.joinedFolders) throw new ApiError(409, `Tu as déjà rejoint ${DRIVE.joinedFolders} dossiers : quittes-en un d’abord.`)
      await db.prepare('INSERT OR IGNORE INTO drive_members (folder_id, account_id, joined_at) VALUES (?, ?, ?)').bind(id, me, now).run()
    }
    return json(200, await fetchNode(db, id, me))
  }

  if (path === '/drive/leave') {
    await db.prepare('DELETE FROM drive_members WHERE folder_id = ? AND account_id = ?').bind(nodeId(body.id), me).run()
    return json(200, { ok: true })
  }

  throw new ApiError(404, 'Adresse inconnue.')
}
