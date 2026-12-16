// API de partage des révisions (/api/…), sur le Worker Cloudflare avec une base D1 (binding DB).
//
// - Pas de compte : chaque appareil reçoit un identifiant et un secret au premier partage, et
//   choisit un pseudo. Aucune donnée EcoleDirecte n'arrive ici (ni nom, ni identifiants).
// - On partage une révision avec un code (sans dossier) ou dans un dossier rejoint par code.
// - Suppression automatique : 3 jours après le contrôle, ou 1 semaine pour une fiche de cours.
// - Une même révision ne peut être déposée qu'une fois dans un dossier, et chaque appareil a
//   des limites par jour : l'offre gratuite de Cloudflare n'est jamais dépassée.
// - Sacado Cloud (/account, /library) : l'élève qui l'active relie ses appareils à son compte
//   EcoleDirecte (vérifié une fois auprès d'EcoleDirecte, jamais gardé : seulement une empreinte) et y
//   sauvegarde ses fiches, quiz et flashcards. Effacé à sa demande, ou après 6 mois sans connexion.
// - Clés API d'IA (/account/keys) : chiffrées, reliées au compte, retrouvées sur tous ses appareils.

// Même nettoyage des fiches et même calcul de la date de suppression que dans l'appli.
import { normalizeFiche, shareExpiry } from '../src/shared/fiche.ts'
import { handleAuth, purgeAuth, sessionUser } from './accounts.mjs'
import { ADMIN_BODY_LIMITS, handleAdmin } from './contenu.mjs'
import { ApiError, b64ToBytes, bump, clip, json, list, randomCode, rec } from './common.mjs'
import { eraseAccountDrive, handleDrive, purgeDrive } from './drive.mjs'
import { verifyPronote } from './pronote.mjs'

const DAY = 86_400_000
const HOUR = 3_600_000

const LIMITS = {
  /** Inscriptions par adresse internet et par jour (une classe entière derrière le Wi-Fi du lycée). */
  registerPerIp: 60,
  sharesPerDay: 30,
  foldersPerDay: 5,
  redeemPerHour: 30,
  membersPerFolder: 40,
  foldersPerDevice: 30,
  itemsPerFolder: 200,
  bodyBytes: 400_000,
  /** Sacado Cloud : envoi groupé de révisions, nombre et poids par compte, essais de liaison. */
  libraryBodyBytes: 1_500_000,
  libraryDocBytes: 450_000,
  libraryDocs: 600,
  libraryBytes: 40_000_000,
  linkPerHour: 12,
  /** Changements de clé API d'IA par compte et par heure. */
  keysPerHour: 30
}

const KINDS = ['fiche', 'quiz', 'flashcards']

/** Taille maximale du corps des requêtes, selon l'adresse (envoi de fichiers par morceaux de 1 Mo en base64). */
const BODY_LIMITS = { '/library': 1_500_000, '/drive/upload/part': 1_500_000, '/drive/revision': 600_000, '/tasks': 600_000, '/auth/apercu': 420_000, ...ADMIN_BODY_LIMITS }

// ------------------------------------------------------------ Outils

const enc = new TextEncoder()

/** @param {string} s */
async function sha256(s) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** @param {number} n */
function randomId(n) {
  const b = crypto.getRandomValues(new Uint8Array(n))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** @param {unknown} v */
function pseudoOf(v) {
  const p = clip(v, 60).replace(/\s+/g, ' ').slice(0, 24)
  return p || 'Élève'
}

/**
 * Révision reçue → copie propre (champs connus, longueurs bornées) + empreinte de son contenu.
 * L'empreinte ne dépend que du contenu : une copie renommée reste un doublon.
 * @param {unknown} raw
 */
export async function cleanDoc(raw) {
  const o = rec(raw)
  if (!KINDS.includes(o.kind)) throw new ApiError(400, 'Seules les fiches, les quiz et les flashcards peuvent être partagés.')
  /** @type {Record<string, any>} */
  const content = { kind: o.kind }
  if (o.kind === 'fiche') {
    if (o.fiche) content.fiche = normalizeFiche(o.fiche)
    else if (clip(o.markdown, 60_000)) content.markdown = clip(o.markdown, 60_000)
    else throw new ApiError(400, 'Cette fiche est vide.')
  } else if (o.kind === 'quiz') {
    content.quiz = list(o.quiz)
      .slice(0, 30)
      .map((q) => {
        const choices = list(rec(q).choices).map((c) => clip(c, 300)).filter(Boolean).slice(0, 6)
        const answer = Math.round(Number(rec(q).answer) || 0)
        return { question: clip(rec(q).question, 500), choices, answer: Math.min(Math.max(answer, 0), Math.max(choices.length - 1, 0)), explanation: clip(rec(q).explanation, 800) }
      })
      .filter((q) => q.question && q.choices.length >= 2)
    if (!content.quiz.length) throw new ApiError(400, 'Ce quiz est vide.')
  } else {
    content.flashcards = list(o.flashcards)
      .slice(0, 60)
      .map((c) => ({ front: clip(rec(c).front, 300), back: clip(rec(c).back, 800) }))
      .filter((c) => c.front && c.back)
    if (!content.flashcards.length) throw new ApiError(400, 'Ces flashcards sont vides.')
  }
  const testDate = typeof o.testDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.testDate) ? o.testDate : undefined
  const doc = {
    ...content,
    title: clip(o.title, 200) || 'Révision',
    subject: clip(o.subject, 100) || 'Révision',
    subjectCode: clip(o.subjectCode, 40),
    topic: clip(o.topic, 300),
    testDate,
    model: clip(o.model, 80),
    sources: list(o.sources).map((s) => clip(s, 200)).filter(Boolean).slice(0, 20),
    createdAt: Number.isFinite(o.createdAt) ? Number(o.createdAt) : Date.now()
  }
  return { doc, hash: await sha256(JSON.stringify(content)) }
}

// ----------------------------------------------------------- Base

/** @param {D1Database} db @param {Request} request @param {number} now */
async function auth(db, request, now) {
  const m = /^Bearer ([\w-]{10,64})\.([\w-]{20,128})$/.exec(request.headers.get('authorization') ?? '')
  if (!m) throw new ApiError(401, 'Appareil non reconnu.', { reason: 'device' })
  const row = await db.prepare('SELECT id, secret_hash, pseudo, seen_at, account_id FROM devices WHERE id = ?').bind(m[1]).first()
  if (!row || row.secret_hash !== (await sha256(m[2]))) throw new ApiError(401, 'Appareil non reconnu.', { reason: 'device' })
  if (now - Number(row.seen_at) > DAY) await db.prepare('UPDATE devices SET seen_at = ? WHERE id = ?').bind(now, row.id).run()
  return { id: String(row.id), pseudo: String(row.pseudo), accountId: row.account_id ? String(row.account_id) : null }
}

// ------------------------------------------------------ Sacado Cloud

const ED_API = 'https://api.ecoledirecte.com/v3'

/** En-têtes de la session de l'élève que l'on transmet à EcoleDirecte (comme le relais /proxy). */
const SESSION_HEADERS = ['user-agent', 'accept', 'accept-language', 'origin', 'referer', 'cookie', 'x-gtk', 'x-token', '2fa-token', 'content-type']

/**
 * L'élève est-il bien connecté à ce compte EcoleDirecte ? On pose une petite question à EcoleDirecte
 * avec les en-têtes exacts de sa session (jeton, cookies, navigateur annoncé, comme le relais) : elle
 * ne répond que si la session correspond à ce compte. Rien n'est gardé ni écrit dans un journal.
 * Renvoie le code d'EcoleDirecte (200 : confirmé) et le jeton qu'elle renvoie (elle le renouvelle :
 * l'appareil doit continuer avec celui-là).
 * @param {number} edId @param {Record<string, string>} session @param {string} version
 * @returns {Promise<{ code: number, token?: string, relay?: boolean }>}
 */
async function verifyEcoleDirecte(edId, session, version) {
  /** @type {Record<string, string>} */
  const headers = {
    'content-type': 'application/x-www-form-urlencoded',
    accept: 'application/json, text/plain, */*',
    origin: 'https://www.ecoledirecte.com',
    referer: 'https://www.ecoledirecte.com/'
  }
  for (const [k, v] of Object.entries(session)) {
    const name = k.toLowerCase()
    if (SESSION_HEADERS.includes(name) && typeof v === 'string' && v.length <= 4000) headers[name] = v
  }
  // Deux questions possibles (vie scolaire, puis cahier de textes) : un établissement peut fermer l'une d'elles.
  let last = 0
  for (const path of [`eleves/${edId}/viescolaire`, `Eleves/${edId}/cahierdetexte`]) {
    let res
    try {
      res = await fetch(`${ED_API}/${path}.awp?verbe=get&v=${encodeURIComponent(version)}`, { method: 'POST', headers, body: 'data={}' })
    } catch {
      throw new ApiError(502, 'EcoleDirecte ne répond pas : réessaie dans un moment.')
    }
    const text = await res.text()
    /** @type {any} */
    let parsed = null
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
    // Depuis novembre 2026, EcoleDirecte refuse les requêtes venant d'un serveur (« Acces par relais non autorise »).
    if (res.status === 403 && /relais/i.test(String(parsed?.message ?? ''))) return { code: 403, relay: true }
    let code = Number(res.headers.get('x-code'))
    if (!Number.isFinite(code) || code <= 0) code = Number(parsed?.code ?? res.status)
    const fresh = res.headers.get('x-token') || (typeof parsed?.token === 'string' ? parsed.token : '')
    if (fresh) headers['x-token'] = fresh
    if (code === 200 || code === 210) return { code: 200, token: headers['x-token'] }
    last = code
    // Jeton refusé : inutile d'essayer l'autre question.
    if (code === 520 || code === 525 || code === 401) break
  }
  return { code: last, token: headers['x-token'] }
}

/** Empreinte du compte EcoleDirecte (l'identifiant lui-même n'est jamais gardé). @param {number} edId @param {string} pepper */
async function accountKey(edId, pepper) {
  return (await sha256(`sacado-cloud:${pepper}:${edId}`)).slice(0, 40)
}

// ------------------------------------------- Clés API d'IA du compte

const KEY_PROVIDERS = ['gemini', 'claude']

/** @param {Uint8Array} b */
const bytesToB64 = (b) => btoa(String.fromCharCode(...b))

/**
 * Clé de chiffrement propre à un compte, tirée du secret du serveur (jamais gardée nulle part).
 * @param {string} pepper @param {string} account
 */
async function keyCipher(pepper, account) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pepper), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode(`sacado-ai-keys:${account}`), info: enc.encode('sacado-ai-keys-v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

/** @param {CryptoKey} cipher @param {string} account @param {string} provider @param {string} key */
async function sealKey(cipher, account, provider, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${account}:${provider}`) }, cipher, enc.encode(key))
  return { iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(data)) }
}

/** @param {CryptoKey} cipher @param {string} account @param {string} provider @param {string} iv @param {string} data */
async function openKey(cipher, account, provider, iv, data) {
  try {
    const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(iv), additionalData: enc.encode(`${account}:${provider}`) }, cipher, b64ToBytes(data))
    return new TextDecoder().decode(clear)
  } catch {
    return null
  }
}

/** @param {{ accountId: string | null }} me */
function needAccount(me) {
  if (!me.accountId) throw new ApiError(401, 'Sacado Cloud n’est pas activé sur cet appareil.', { reason: 'account' })
  return me.accountId
}

/**
 * Révision sauvegardée → copie propre (mêmes règles que le partage, plus ce qui la relie à ses
 * appareils : identifiant, fiche d'origine, date de modification).
 * @param {unknown} raw
 */
async function cleanLibraryDoc(raw) {
  const o = rec(raw)
  const { doc } = await cleanDoc(o)
  const id = clip(o.id, 80)
  if (!/^[\w-]{8,80}$/.test(id)) throw new ApiError(400, 'Révision sans identifiant.')
  const from = rec(o.from)
  return {
    ...doc,
    id,
    parentId: /^[\w-]{8,80}$/.test(clip(o.parentId, 80)) ? clip(o.parentId, 80) : undefined,
    testId: Number.isFinite(o.testId) ? Number(o.testId) : undefined,
    costUsd: Number.isFinite(o.costUsd) ? Number(o.costUsd) : undefined,
    from: clip(from.author, 60) ? { author: clip(from.author, 60), folderName: clip(from.folderName, 60) || undefined } : undefined,
    updatedAt: Number.isFinite(o.updatedAt) ? Number(o.updatedAt) : Number(doc.createdAt)
  }
}

/** @param {D1Database} db @param {string} account */
async function libraryUsage(db, account) {
  const row = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM library WHERE account_id = ? AND deleted = 0').bind(account).first()
  return { count: Number(row?.n ?? 0), bytes: Number(row?.bytes ?? 0) }
}

/** @param {D1Database} db */
async function freeCode(db) {
  for (let i = 0; i < 8; i++) {
    const code = randomCode()
    const taken = await db.prepare('SELECT 1 FROM folders WHERE code = ?1 UNION ALL SELECT 1 FROM items WHERE code = ?1').bind(code).first()
    if (!taken) return code
  }
  throw new ApiError(503, 'Impossible de créer un code pour l’instant. Réessaie.')
}

/** @param {any} row @param {string} me */
function folderOut(row, me) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    owner: row.owner_id === me,
    members: Number(row.members ?? 0),
    items: Number(row.items ?? 0),
    createdAt: Number(row.created_at)
  }
}

/** @param {any} row @param {string} me */
function itemOut(row, me) {
  return {
    id: row.id,
    folderId: row.folder_id || null,
    code: row.code || undefined,
    kind: row.kind,
    title: row.title,
    subject: row.subject,
    subjectCode: row.subject_code,
    topic: row.topic,
    testDate: row.test_date || undefined,
    author: row.author ?? 'Élève',
    mine: row.author_id === me,
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    folderName: row.folder_name || undefined
  }
}

const ITEM_COLUMNS = `i.id, i.folder_id, i.code, i.author_id, i.kind, i.title, i.subject, i.subject_code, i.topic, i.test_date,
  i.created_at, i.expires_at, d.pseudo AS author, f.name AS folder_name`
const ITEM_JOINS = 'FROM items i LEFT JOIN devices d ON d.id = i.author_id LEFT JOIN folders f ON f.id = i.folder_id'

/** @param {D1Database} db @param {string} folderId @param {string} me */
async function isMember(db, folderId, me) {
  return !!(await db.prepare('SELECT 1 FROM members WHERE folder_id = ? AND device_id = ?').bind(folderId, me).first())
}

/** @param {D1Database} db @param {string} me @param {string} [where] @param {unknown[]} [args] */
async function foldersOf(db, me, where = '', args = []) {
  const r = await db
    .prepare(
      `SELECT f.*, (SELECT COUNT(*) FROM members m2 WHERE m2.folder_id = f.id) AS members,
              (SELECT COUNT(*) FROM items i WHERE i.folder_id = f.id AND i.expires_at > ?2) AS items
       FROM folders f JOIN members m ON m.folder_id = f.id AND m.device_id = ?1 ${where}
       ORDER BY f.active_at DESC`
    )
    .bind(me, Date.now(), ...args)
    .all()
  return r.results.map((row) => folderOut(row, me))
}

/** @param {D1Database} db @param {string} id @param {string} me @param {number} now */
async function openItem(db, id, me, now, viaCode = false) {
  const row = await db.prepare(`SELECT ${ITEM_COLUMNS}, i.body ${ITEM_JOINS} WHERE i.id = ? AND i.expires_at > ?`).bind(id, now).first()
  if (!row) throw new ApiError(404, 'Cette révision n’existe plus : elle a été supprimée du serveur.')
  const allowed = viaCode || row.author_id === me || (row.folder_id && (await isMember(db, String(row.folder_id), me)))
  if (!allowed) throw new ApiError(403, 'Tu n’as pas accès à cette révision.')
  const item = itemOut(row, me)
  const doc = { ...JSON.parse(String(row.body)), id: item.id, from: { author: item.author, folderName: item.folderName } }
  return { item, doc, folderName: item.folderName }
}

// ------------------------------------------------------------ Routes

/**
 * @param {Request} request
 * @param {{ DB?: D1Database, CLOUD_PEPPER?: string, ED_CHECK?: string }} env
 * @returns {Promise<Response>}
 */
export async function handleApi(request, env) {
  const db = env.DB
  if (!db) return json(503, { error: 'Le partage n’est pas encore activé sur ce serveur.' })
  const url = new URL(request.url)
  const path = url.pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/'
  const method = request.method
  const now = Date.now()
  try {
    /** @type {Record<string, any>} */
    let body = {}
    if (method === 'POST') {
      const text = await request.text()
      if (text.length > (BODY_LIMITS[/** @type {keyof typeof BODY_LIMITS} */ (path)] ?? LIMITS.bodyBytes)) throw new ApiError(413, 'Trop lourd pour être envoyé.')
      try {
        body = rec(text ? JSON.parse(text) : {})
      } catch {
        throw new ApiError(400, 'Requête illisible.')
      }
    }

    // Comptes Sacado du portail de révision (e-mail + mot de passe, cookie de session).
    const authRes = await handleAuth(request, env, path, body, now)
    if (authRes) return authRes

    // Bibliothèque modifiée en ligne par un administrateur (server/contenu.mjs).
    if (path.startsWith('/admin/')) return /** @type {Response} */ (await handleAdmin(request, env, path, body, now, await sessionUser(db, request, now)))

    // Inscription d'un appareil (au premier partage ou au premier code saisi).
    if (method === 'POST' && path === '/device') {
      const ip = request.headers.get('cf-connecting-ip') ?? 'local'
      await bump(db, `reg:${(await sha256(ip)).slice(0, 20)}`, LIMITS.registerPerIp, DAY, now, 'Trop d’inscriptions depuis cette connexion aujourd’hui. Réessaie demain.')
      const id = randomId(12)
      const secret = randomId(24)
      const pseudo = pseudoOf(body.pseudo)
      await db.prepare('INSERT INTO devices (id, secret_hash, pseudo, created_at, seen_at) VALUES (?, ?, ?, ?, ?)').bind(id, await sha256(secret), pseudo, now, now).run()
      return json(201, { id, secret, pseudo })
    }

    const me = await auth(db, request, now)

    if (path === '/me') {
      if (method === 'POST') {
        const pseudo = pseudoOf(body.pseudo)
        await db.prepare('UPDATE devices SET pseudo = ? WHERE id = ?').bind(pseudo, me.id).run()
        return json(200, { id: me.id, pseudo })
      }
      return json(200, { id: me.id, pseudo: me.pseudo })
    }

    if (path === '/folders' && method === 'GET') return json(200, await foldersOf(db, me.id))

    if (path === '/folders' && method === 'POST') {
      const name = clip(body.name, 60).replace(/\s+/g, ' ').slice(0, 40)
      if (!name) throw new ApiError(400, 'Donne un nom au dossier.')
      const count = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE device_id = ?').bind(me.id).first()
      if (Number(count?.n ?? 0) >= LIMITS.foldersPerDevice) throw new ApiError(409, `Tu es déjà dans ${LIMITS.foldersPerDevice} dossiers : quittes-en un d’abord.`)
      await bump(db, `folder:${me.id}`, LIMITS.foldersPerDay, DAY, now, 'Tu as créé assez de dossiers pour aujourd’hui.')
      const id = crypto.randomUUID()
      const code = await freeCode(db)
      await db.batch([
        db.prepare('INSERT INTO folders (id, name, code, owner_id, created_at, active_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, name, code, me.id, now, now),
        db.prepare('INSERT INTO members (folder_id, device_id, joined_at) VALUES (?, ?, ?)').bind(id, me.id, now)
      ])
      return json(201, { id, name, code, owner: true, members: 1, items: 0, createdAt: now })
    }

    let m = /^\/folders\/([\w-]{8,64})$/.exec(path)
    if (m && method === 'GET') {
      const [folder] = await foldersOf(db, me.id, 'WHERE f.id = ?3', [m[1]])
      if (!folder) throw new ApiError(404, 'Ce dossier n’existe plus, ou tu n’en fais plus partie.')
      const [names, items] = await db.batch([
        db.prepare('SELECT d.pseudo FROM members m JOIN devices d ON d.id = m.device_id WHERE m.folder_id = ? ORDER BY m.joined_at').bind(m[1]),
        db.prepare(`SELECT ${ITEM_COLUMNS} ${ITEM_JOINS} WHERE i.folder_id = ? AND i.expires_at > ? ORDER BY i.created_at DESC LIMIT ?`).bind(m[1], now, LIMITS.itemsPerFolder)
      ])
      return json(200, {
        ...folder,
        memberNames: names.results.map((r) => String(r.pseudo)),
        list: items.results.map((r) => itemOut(r, me.id))
      })
    }

    m = /^\/folders\/([\w-]{8,64})\/leave$/.exec(path)
    if (m && method === 'POST') {
      const folder = await db.prepare('SELECT owner_id FROM folders WHERE id = ?').bind(m[1]).first()
      await db.prepare('DELETE FROM members WHERE folder_id = ? AND device_id = ?').bind(m[1], me.id).run()
      const next = await db.prepare('SELECT device_id FROM members WHERE folder_id = ? ORDER BY joined_at LIMIT 1').bind(m[1]).first()
      if (!next) {
        // Plus personne : le dossier et ses révisions disparaissent.
        await db.batch([db.prepare('DELETE FROM items WHERE folder_id = ?').bind(m[1]), db.prepare('DELETE FROM folders WHERE id = ?').bind(m[1])])
      } else if (folder?.owner_id === me.id) {
        await db.prepare('UPDATE folders SET owner_id = ? WHERE id = ?').bind(next.device_id, m[1]).run()
      }
      return json(200, { ok: true })
    }

    if (path === '/redeem' && method === 'POST') {
      const code = clip(body.code, 40).toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (code.length !== 6) throw new ApiError(400, 'Un code Sacado a 6 caractères (lettres et chiffres).')
      await bump(db, `redeem:${me.id}`, LIMITS.redeemPerHour, HOUR, now, 'Trop de codes essayés : réessaie dans une heure.')
      const folder = await db.prepare('SELECT id FROM folders WHERE code = ?').bind(code).first()
      if (folder) {
        const id = String(folder.id)
        if (!(await isMember(db, id, me.id))) {
          const [members, mine] = await db.batch([
            db.prepare('SELECT COUNT(*) AS n FROM members WHERE folder_id = ?').bind(id),
            db.prepare('SELECT COUNT(*) AS n FROM members WHERE device_id = ?').bind(me.id)
          ])
          if (Number(members.results[0]?.n ?? 0) >= LIMITS.membersPerFolder) throw new ApiError(409, `Ce dossier est complet (${LIMITS.membersPerFolder} personnes).`)
          if (Number(mine.results[0]?.n ?? 0) >= LIMITS.foldersPerDevice) throw new ApiError(409, `Tu es déjà dans ${LIMITS.foldersPerDevice} dossiers : quittes-en un d’abord.`)
          await db.batch([
            db.prepare('INSERT OR IGNORE INTO members (folder_id, device_id, joined_at) VALUES (?, ?, ?)').bind(id, me.id, now),
            db.prepare('UPDATE folders SET active_at = ? WHERE id = ?').bind(now, id)
          ])
        }
        const [out] = await foldersOf(db, me.id, 'WHERE f.id = ?3', [id])
        return json(200, { type: 'folder', folder: out })
      }
      const item = await db.prepare("SELECT id FROM items WHERE code = ? AND folder_id = '' AND expires_at > ?").bind(code, now).first()
      if (!item) throw new ApiError(404, 'Code inconnu, ou la révision a déjà été supprimée du serveur.')
      return json(200, { type: 'item', shared: await openItem(db, String(item.id), me.id, now, true) })
    }

    if (path === '/items' && method === 'POST') {
      const folderId = typeof body.folderId === 'string' && body.folderId ? body.folderId : ''
      if (folderId && !(await isMember(db, folderId, me.id))) throw new ApiError(403, 'Tu ne fais pas partie de ce dossier.')
      const { doc, hash } = await cleanDoc(body.doc)
      const serialized = JSON.stringify(doc)
      if (serialized.length > LIMITS.bodyBytes) throw new ApiError(413, 'Cette révision est trop longue pour être partagée.')
      // Les copies expirées (pas encore effacées par le ménage) ne bloquent pas un nouveau dépôt.
      await db.prepare('DELETE FROM items WHERE folder_id = ? AND hash = ? AND expires_at <= ?').bind(folderId, hash, now).run()
      const existing = await db.prepare(`SELECT ${ITEM_COLUMNS} ${ITEM_JOINS} WHERE i.folder_id = ? AND i.hash = ?`).bind(folderId, hash).first()
      if (existing) {
        const item = itemOut(existing, me.id)
        // Partage par code : la même révision garde le même code.
        if (!folderId) return json(200, item)
        throw new ApiError(409, 'Cette révision est déjà dans ce dossier.', { item })
      }
      if (folderId) {
        const n = await db.prepare('SELECT COUNT(*) AS n FROM items WHERE folder_id = ? AND expires_at > ?').bind(folderId, now).first()
        if (Number(n?.n ?? 0) >= LIMITS.itemsPerFolder) throw new ApiError(409, 'Ce dossier est plein : attends que les anciennes révisions soient supprimées.')
      }
      await bump(db, `share:${me.id}`, LIMITS.sharesPerDay, DAY, now, `Tu as déjà partagé ${LIMITS.sharesPerDay} révisions aujourd’hui. Réessaie demain.`)
      const id = crypto.randomUUID()
      const code = folderId ? null : await freeCode(db)
      const expiresAt = shareExpiry(doc.testDate, now)
      const statements = [
        db
          .prepare(
            `INSERT INTO items (id, folder_id, code, author_id, hash, kind, title, subject, subject_code, topic, test_date, body, size, created_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(id, folderId, code, me.id, hash, doc.kind, doc.title, doc.subject, doc.subjectCode, doc.topic, doc.testDate ?? null, serialized, serialized.length, now, expiresAt)
      ]
      if (folderId) statements.push(db.prepare('UPDATE folders SET active_at = ? WHERE id = ?').bind(now, folderId))
      await db.batch(statements)
      const row = await db.prepare(`SELECT ${ITEM_COLUMNS} ${ITEM_JOINS} WHERE i.id = ?`).bind(id).first()
      return json(201, itemOut(row, me.id))
    }

    m = /^\/items\/([\w-]{8,64})$/.exec(path)
    if (m && method === 'GET') return json(200, await openItem(db, m[1], me.id, now))
    if (m && method === 'DELETE') {
      const row = await db.prepare('SELECT i.author_id, f.owner_id FROM items i LEFT JOIN folders f ON f.id = i.folder_id WHERE i.id = ?').bind(m[1]).first()
      if (!row) return json(200, { ok: true })
      if (row.author_id !== me.id && row.owner_id !== me.id) throw new ApiError(403, 'Seule la personne qui l’a déposée (ou le créateur du dossier) peut la retirer.')
      await db.prepare('DELETE FROM items WHERE id = ?').bind(m[1]).run()
      return json(200, { ok: true })
    }

    // Révisions supprimées dans moins d'un jour : les siennes, et celles de ses dossiers.
    if (path === '/expiring' && method === 'GET') {
      const r = await db
        .prepare(
          `SELECT ${ITEM_COLUMNS} ${ITEM_JOINS}
           WHERE i.expires_at > ?1 AND i.expires_at <= ?2
             AND (i.author_id = ?3 OR i.folder_id IN (SELECT folder_id FROM members WHERE device_id = ?3))
           ORDER BY i.expires_at LIMIT 50`
        )
        .bind(now, now + DAY + 2 * HOUR, me.id)
        .all()
      return json(200, r.results.map((row) => itemOut(row, me.id)))
    }

    // Ses partages par code (pour les retrouver).
    if (path === '/shared' && method === 'GET') {
      const r = await db.prepare(`SELECT ${ITEM_COLUMNS} ${ITEM_JOINS} WHERE i.author_id = ? AND i.folder_id = '' AND i.expires_at > ? ORDER BY i.created_at DESC LIMIT 100`).bind(me.id, now).all()
      return json(200, r.results.map((row) => itemOut(row, me.id)))
    }

    // ---------------------------------------------------- Sacado Cloud

    // Relier l'appareil au compte EcoleDirecte de l'élève (vérifié auprès d'EcoleDirecte).
    if (path === '/account/link' && method === 'POST') {
      await bump(db, `link:${me.id}`, LIMITS.linkPerHour, HOUR, now, 'Trop d’essais : réessaie dans une heure.')
      // Compte Pronote : le serveur se connecte une fois avec le dernier jeton de l'appareil (server/pronote.mjs).
      if (body.provider === 'pronote') {
        // Tests en local seulement (wrangler dev --var ED_CHECK:off-local-test) : pas d'appel à Pronote.
        const check =
          env.ED_CHECK === 'off-local-test'
            ? { user: `${clip(body.url, 400)}|${clip(body.username, 200)}`.toLowerCase(), token: clip(body.token, 4000), navigatorIdentifier: clip(body.navigatorIdentifier, 500) }
            : await verifyPronote(body)
        const fresh = { pronoteToken: check.token, navigatorIdentifier: check.navigatorIdentifier }
        try {
          const account = await accountKey(`pronote:${check.user}`, env.CLOUD_PEPPER || 'sacado')
          const pseudo = clip(body.pseudo, 60).replace(/\s+/g, ' ').slice(0, 24) || null
          await db.batch([
            db.prepare('INSERT INTO accounts (id, created_at, seen_at, pseudo) VALUES (?1, ?2, ?2, ?3) ON CONFLICT(id) DO UPDATE SET seen_at = ?2, pseudo = COALESCE(pseudo, ?3)').bind(account, now, pseudo),
            db.prepare('UPDATE devices SET account_id = ? WHERE id = ?').bind(account, me.id)
          ])
          return json(200, { linked: true, ...fresh, ...(await libraryUsage(db, account)) })
        } catch (e) {
          // Le jeton envoyé ne sert plus : l'appareil doit garder le nouveau, même en cas d'erreur.
          if (e instanceof ApiError) throw new ApiError(e.status, e.message, { ...e.extra, ...fresh })
          throw new ApiError(500, 'Erreur du serveur : réessaie dans un moment.', fresh)
        }
      }
      const edId = Math.round(Number(body.edId))
      const version = /^\d{1,3}\.\d{1,4}\.\d{1,4}$/.test(String(body.v)) ? String(body.v) : '4.0.0'
      // En-têtes de la session de l'élève (jeton, cookies…) ; à défaut (ancienne version de l'appli), jeton et GTK seuls.
      /** @type {Record<string, string>} */
      const sessionHeaders = {}
      for (const [k, v] of Object.entries(rec(body.headers))) if (typeof v === 'string') sessionHeaders[k] = v
      const token = clip(body.token, 600)
      if (token && !Object.keys(sessionHeaders).some((k) => k.toLowerCase() === 'x-token')) sessionHeaders['x-token'] = token
      const gtk = typeof body.gtk === 'string' && /^[\w%.-]{10,400}$/.test(body.gtk) ? body.gtk : undefined
      if (gtk && !Object.keys(sessionHeaders).some((k) => k.toLowerCase() === 'x-gtk')) {
        sessionHeaders['x-gtk'] = gtk
        sessionHeaders.cookie ??= `GTK=${gtk}`
      }
      if (!Number.isFinite(edId) || edId <= 0 || !Object.keys(sessionHeaders).some((k) => k.toLowerCase() === 'x-token')) {
        throw new ApiError(400, 'Connexion EcoleDirecte manquante : reconnecte-toi.')
      }
      // Tests en local seulement (wrangler dev --var ED_CHECK:off-local-test) : pas d'appel à EcoleDirecte.
      // Cette variable n'est jamais définie sur le vrai serveur.
      const skip = env.ED_CHECK === 'off-local-test'
      const check = skip ? { code: 200, token: undefined } : await verifyEcoleDirecte(edId, sessionHeaders, version)
      if (check.relay) {
        throw new ApiError(
          503,
          'EcoleDirecte refuse maintenant les vérifications faites par le serveur de Sacado : impossible de relier un nouvel appareil à Sacado Cloud pour le moment. Les appareils déjà reliés continuent de fonctionner.',
          { reason: 'ed-relay' }
        )
      }
      if (check.code !== 200) {
        throw new ApiError(401, `EcoleDirecte n’a pas confirmé ton compte (code ${check.code}) : reconnecte-toi à Sacado, puis réessaie.`, {
          reason: 'ed',
          code: check.code,
          edToken: check.token
        })
      }
      const account = await accountKey(edId, env.CLOUD_PEPPER || 'sacado')
      // Pseudo affiché dans les dossiers partagés : le prénom envoyé par l'appareil, s'il n'y en a pas déjà un.
      const pseudo = clip(body.pseudo, 60).replace(/\s+/g, ' ').slice(0, 24) || null
      await db.batch([
        db.prepare('INSERT INTO accounts (id, created_at, seen_at, pseudo) VALUES (?1, ?2, ?2, ?3) ON CONFLICT(id) DO UPDATE SET seen_at = ?2, pseudo = COALESCE(pseudo, ?3)').bind(account, now, pseudo),
        db.prepare('UPDATE devices SET account_id = ? WHERE id = ?').bind(account, me.id)
      ])
      return json(200, { linked: true, edToken: check.token, ...(await libraryUsage(db, account)) })
    }

    if (path === '/account/unlink' && method === 'POST') {
      await db.prepare('UPDATE devices SET account_id = NULL WHERE id = ?').bind(me.id).run()
      return json(200, { linked: false })
    }

    if (path === '/account' && method === 'GET') {
      if (!me.accountId) return json(200, { linked: false, count: 0, bytes: 0 })
      return json(200, { linked: true, ...(await libraryUsage(db, me.accountId)) })
    }

    // « Supprimer mes données » : toutes les révisions sauvegardées, et le lien de tous ses appareils.
    if (path === '/account' && method === 'DELETE') {
      const account = needAccount(me)
      await eraseAccountDrive(db, env, account)
      await db.batch([
        db.prepare('DELETE FROM library WHERE account_id = ?').bind(account),
        db.prepare('DELETE FROM account_keys WHERE account_id = ?').bind(account),
        db.prepare('UPDATE devices SET account_id = NULL WHERE account_id = ?').bind(account),
        db.prepare('DELETE FROM accounts WHERE id = ?').bind(account)
      ])
      return json(200, { linked: false })
    }

    // Ce qui a changé depuis la dernière synchro de cet appareil (ajouts, modifications, suppressions).
    if (path === '/library' && method === 'GET') {
      const account = needAccount(me)
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0)
      const r = await db
        .prepare('SELECT doc_id, updated_at, deleted, body FROM library WHERE account_id = ? AND updated_at > ? ORDER BY updated_at LIMIT 200')
        .bind(account, since)
        .all()
      const docs = r.results.map((row) => ({
        id: String(row.doc_id),
        updatedAt: Number(row.updated_at),
        deleted: Number(row.deleted) === 1,
        doc: Number(row.deleted) === 1 || !row.body ? undefined : JSON.parse(String(row.body))
      }))
      await db.prepare('UPDATE accounts SET seen_at = ? WHERE id = ? AND seen_at < ?').bind(now, account, now - DAY).run()
      // 200 au plus par appel : « more » demande à l'appareil de continuer.
      return json(200, { docs, more: docs.length === 200, until: docs.length ? docs[docs.length - 1].updatedAt : since })
    }

    // Envoi des révisions modifiées ou supprimées sur l'appareil (la plus récente gagne).
    if (path === '/library' && method === 'POST') {
      const account = needAccount(me)
      const incoming = list(body.docs).slice(0, 60)
      let usage = await libraryUsage(db, account)
      /** @type {string[]} */
      const accepted = []
      /** @type {Array<{ id: string, error: string }>} */
      const rejected = []
      for (const raw of incoming) {
        const o = rec(raw)
        const id = clip(o.id, 80)
        const updatedAt = Number(o.updatedAt)
        if (!/^[\w-]{8,80}$/.test(id) || !Number.isFinite(updatedAt)) continue
        const existing = await db.prepare('SELECT updated_at, size, deleted FROM library WHERE account_id = ? AND doc_id = ?').bind(account, id).first()
        // Déjà plus récente sur le serveur : on garde celle-là (l'appareil la recevra à la prochaine synchro).
        if (existing && Number(existing.updated_at) >= updatedAt) {
          accepted.push(id)
          continue
        }
        if (o.deleted === true) {
          await db
            .prepare(
              `INSERT INTO library (account_id, doc_id, kind, updated_at, deleted, body, size) VALUES (?1, ?2, '', ?3, 1, NULL, 0)
               ON CONFLICT(account_id, doc_id) DO UPDATE SET updated_at = ?3, deleted = 1, body = NULL, size = 0`
            )
            .bind(account, id, updatedAt)
            .run()
          if (existing && Number(existing.deleted) === 0) usage = { count: usage.count - 1, bytes: usage.bytes - Number(existing.size) }
          accepted.push(id)
          continue
        }
        try {
          const doc = await cleanLibraryDoc({ ...rec(o.doc), id, updatedAt })
          const serialized = JSON.stringify(doc)
          if (serialized.length > LIMITS.libraryDocBytes) throw new ApiError(413, 'Révision trop longue pour Sacado Cloud.')
          const wasLive = existing && Number(existing.deleted) === 0
          const count = usage.count + (wasLive ? 0 : 1)
          const bytes = usage.bytes - (wasLive ? Number(existing.size) : 0) + serialized.length
          if (count > LIMITS.libraryDocs || bytes > LIMITS.libraryBytes) throw new ApiError(409, 'Sacado Cloud est plein : supprime d’anciennes révisions.')
          await db
            .prepare(
              `INSERT INTO library (account_id, doc_id, kind, updated_at, deleted, body, size) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)
               ON CONFLICT(account_id, doc_id) DO UPDATE SET kind = ?3, updated_at = ?4, deleted = 0, body = ?5, size = ?6`
            )
            .bind(account, id, doc.kind, updatedAt, serialized, serialized.length)
            .run()
          usage = { count, bytes }
          accepted.push(id)
        } catch (e) {
          rejected.push({ id, error: e instanceof Error ? e.message : 'Révision refusée.' })
        }
      }
      return json(200, { accepted, rejected, ...usage })
    }

    // Clés API d'IA reliées au compte : l'appareil envoie celles qui ont changé chez lui (la plus récente
    // gagne) et reçoit en retour les clés du compte, pour les retrouver sur tous ses appareils.
    if (path === '/account/keys' && method === 'POST') {
      const account = needAccount(me)
      const cipher = await keyCipher(env.CLOUD_PEPPER || 'sacado', account)
      let wrote = false
      for (const raw of list(body.keys).slice(0, KEY_PROVIDERS.length)) {
        const o = rec(raw)
        const provider = String(o.provider)
        // Date de l'appareil, jamais dans le futur (une horloge en avance gagnerait toujours).
        const at = Math.min(Number(o.updatedAt), now)
        if (!KEY_PROVIDERS.includes(provider) || !Number.isFinite(at) || at <= 0) continue
        const deleted = o.deleted === true
        const key = deleted ? '' : clip(o.key, 500).replace(/\s+/g, '')
        if (!deleted && !/^[\x21-\x7e]{20,400}$/.test(key)) continue
        const existing = await db.prepare('SELECT updated_at FROM account_keys WHERE account_id = ? AND provider = ?').bind(account, provider).first()
        if (existing && Number(existing.updated_at) >= at) continue
        if (!wrote) await bump(db, `keys:${account}`, LIMITS.keysPerHour, HOUR, now, 'Trop de changements de clé API : réessaie dans une heure.')
        wrote = true
        const sealed = deleted ? { iv: '', data: '' } : await sealKey(cipher, account, provider, key)
        await db
          .prepare(
            `INSERT INTO account_keys (account_id, provider, iv, data, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(account_id, provider) DO UPDATE SET iv = ?3, data = ?4, updated_at = ?5`
          )
          .bind(account, provider, sealed.iv, sealed.data, at)
          .run()
      }
      const rows = await db.prepare('SELECT provider, iv, data, updated_at FROM account_keys WHERE account_id = ?').bind(account).all()
      /** @type {Array<{ provider: string, updatedAt: number, key?: string, deleted?: boolean }>} */
      const keys = []
      for (const row of rows.results) {
        const provider = String(row.provider)
        const updatedAt = Number(row.updated_at)
        if (!row.data) {
          keys.push({ provider, updatedAt, deleted: true })
          continue
        }
        // Illisible (ne doit jamais arriver) : on ne dit rien plutôt que d'effacer la clé des appareils.
        const key = await openKey(cipher, account, provider, String(row.iv), String(row.data))
        if (key) keys.push({ provider, updatedAt, key })
      }
      return json(200, { keys })
    }

    // Onglet Cloud (dossiers, fichiers, partage) et tâches perso : réservés aux comptes Sacado Cloud.
    if (path.startsWith('/drive') || path === '/tasks' || path === '/account/pseudo') {
      const res = await handleDrive({ db, env, me: needAccount(me), path, method, body, url, now })
      if (res) return res
    }

    throw new ApiError(404, 'Adresse inconnue.')
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.message, ...e.extra })
    console.error('api', e)
    return json(500, { error: 'Le serveur de partage a eu un problème. Réessaie dans un moment.' })
  }
}

/**
 * Ménage (toutes les heures, Cron Trigger) : révisions expirées, appareils inactifs depuis 4 mois,
 * dossiers vides ou abandonnés, compteurs périmés.
 * @param {{ DB?: D1Database }} env
 */
export async function purge(env) {
  const db = env.DB
  if (!db) return
  const now = Date.now()
  // Le Cloud des comptes abandonnés (fichiers compris) part avant les comptes eux-mêmes.
  await purgeDrive(db, env, now - 183 * DAY)
  await db.batch([
    db.prepare('DELETE FROM items WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM devices WHERE seen_at < ?').bind(now - 120 * DAY),
    db.prepare('DELETE FROM members WHERE device_id NOT IN (SELECT id FROM devices)'),
    db.prepare('DELETE FROM folders WHERE id NOT IN (SELECT folder_id FROM members)'),
    db.prepare('DELETE FROM folders WHERE active_at < ? AND id NOT IN (SELECT folder_id FROM items)').bind(now - 60 * DAY),
    db.prepare('DELETE FROM members WHERE folder_id NOT IN (SELECT id FROM folders)'),
    db.prepare("DELETE FROM items WHERE folder_id <> '' AND folder_id NOT IN (SELECT id FROM folders)"),
    db.prepare('UPDATE folders SET owner_id = (SELECT device_id FROM members m WHERE m.folder_id = folders.id ORDER BY joined_at LIMIT 1) WHERE owner_id NOT IN (SELECT id FROM devices)'),
    db.prepare('DELETE FROM limits WHERE reset_at < ?').bind(now),
    // Sacado Cloud : comptes sans connexion depuis 6 mois (et leurs révisions), suppressions déjà vues partout.
    db.prepare('DELETE FROM library WHERE account_id IN (SELECT id FROM accounts WHERE seen_at < ?)').bind(now - 183 * DAY),
    db.prepare('DELETE FROM accounts WHERE seen_at < ?').bind(now - 183 * DAY),
    db.prepare('DELETE FROM account_keys WHERE account_id NOT IN (SELECT id FROM accounts)'),
    db.prepare('DELETE FROM library WHERE deleted = 1 AND updated_at < ?').bind(now - 120 * DAY)
  ])
  await purgeAuth(db, now)
}
