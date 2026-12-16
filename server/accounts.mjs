// Comptes Sacado du portail de révision (/api/auth/…) : adresse e-mail + mot de passe.
//
// - Le mot de passe ne quitte jamais la page : elle en tire une clé (PBKDF2-SHA256, 300 000 tours, sel =
//   l'adresse). Le serveur garde seulement SHA-256(CLOUD_PEPPER | sel aléatoire | clé) : rapide pour le
//   Worker gratuit (10 ms de calcul), et une base volée ne sert à rien sans le secret ni sans refaire les
//   300 000 tours pour chaque essai.
// - Session = cookie HttpOnly « sacado_s » (90 jours, prolongé à l'usage) ; seule son empreinte est gardée.
// - Contre les requêtes venues d'autres sites : cookie SameSite=Lax, corps JSON obligatoire et Origin vérifiée.
// - Codes à 6 chiffres par e-mail (server/mail.mjs) : confirmer l'adresse, mot de passe oublié.
// - Les fiches de la bibliothèque (/bibliotheque/<niveau>/<matiere>/<chapitre>.json) ne sont servies
//   qu'à un élève connecté (worker.mjs → sessionUser).

import { ApiError, bump, clip, json, rec } from './common.mjs'
import { LANGUES, SERIES, SPECIALITES, specialitesCount } from '../src/shared/library.ts'
import { sendMail } from './mail.mjs'
import { adminEmails, isAdminWith } from './contenu.mjs'

const DAY = 86_400_000
const MINUTE = 60_000
const SESSION_MS = 90 * DAY
const CODE_MS = 15 * MINUTE
export const SESSION_COOKIE = 'sacado_s'

const NIVEAUX = ['6e', '5e', '4e', '3e', '2nde', '1re', 'tle']
const VOIES = ['generale', 'technologique', 'professionnelle']

/**
 * Aperçu EcoleDirecte (table user_apercu, migration 0006) : la copie chiffrée envoyée par l'appareil.
 * Limite D1 : 2 Mo par ligne ; une copie compressée fait en général 10 à 60 Ko. 400 000 caractères
 * (≈ 300 Ko chiffrés) laissent de la marge sans laisser grossir la base.
 */
export const APERCU_MAX = 400_000
const APERCU_SOURCES = ['windows', 'extension', 'android', 'ios', 'web']
/** Une copie qui n'a pas été mise à jour depuis 90 jours est effacée (ménage horaire). */
const APERCU_KEEP_MS = 90 * DAY

const enc = new TextEncoder()

/** @param {ArrayBuffer} buf */
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
/** @param {string} s */
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))

/** @param {number} bytes */
function randomToken(bytes) {
  const b = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** @param {string} a @param {string} b */
function sameHash(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** @param {unknown} v */
function emailOf(v) {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : ''
  return e.length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null
}

/** La clé tirée du mot de passe par la page (32 octets en base64url). @param {unknown} v */
function keyOf(v) {
  return typeof v === 'string' && /^[\w-]{43}$/.test(v) ? v : null
}

/** @param {any} env @param {string} salt @param {string} key */
const passHash = (env, salt, key) => sha256(`${env.CLOUD_PEPPER || 'sacado'}|${salt}|${key}`)

/** @param {any} env @param {string} email @param {string} purpose @param {string} code */
const codeHash = (env, email, purpose, code) => sha256(`${env.CLOUD_PEPPER || 'sacado'}|code|${email}|${purpose}|${code}`)

/** @param {Request} request */
function cookieToken(request) {
  const m = /(?:^|;\s*)sacado_s=([\w-]{20,100})/.exec(request.headers.get('cookie') ?? '')
  return m ? m[1] : null
}

/** @param {Request} request @param {string} value @param {number} maxAgeSec */
function cookie(request, value, maxAgeSec) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`
}

/** @param {unknown} v @returns {string[]} */
function listOf(v) {
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : []
    return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Adresses des administrateurs (variable ADMIN_EMAILS du Worker), relues à chaque requête (handleAuth). */
let admins = new Set()

/** @param {Record<string, any>} row */
function publicUser(row) {
  const admin = isAdminWith(admins, row)
  return {
    id: String(row.id),
    email: String(row.email),
    prenom: row.prenom ? String(row.prenom) : '',
    niveau: row.niveau ? String(row.niveau) : '',
    voie: row.voie ? String(row.voie) : '',
    specialites: listOf(row.specialites),
    serie: row.serie ? String(row.serie) : '',
    langues: listOf(row.langues),
    verifie: Boolean(row.verified_at),
    creeLe: Number(row.created_at),
    ...(admin ? { admin: true } : {})
  }
}

/**
 * L'élève connecté dans ce navigateur (cookie de session), ou null.
 * @param {D1Database} db @param {Request} request @param {number} now
 */
export async function sessionUser(db, request, now) {
  const token = cookieToken(request)
  if (!token) return null
  const tokenHash = await sha256(token)
  const row = await db
    .prepare(
      `SELECT u.*, s.token_hash AS s_hash, s.seen_at AS s_seen, s.expires_at AS s_expires
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first()
  if (!row || Number(row.s_expires) <= now) return null
  // Session prolongée à l'usage (une écriture par jour au plus).
  if (now - Number(row.s_seen) > DAY) {
    await db.batch([
      db.prepare('UPDATE sessions SET seen_at = ?1, expires_at = ?2 WHERE token_hash = ?3').bind(now, now + SESSION_MS, tokenHash),
      db.prepare('UPDATE users SET seen_at = ? WHERE id = ?').bind(now, row.id)
    ])
  }
  return { row, tokenHash }
}

/** Nouvelle session : renvoie l'en-tête Set-Cookie. @param {D1Database} db @param {Request} request @param {string} userId @param {number} now */
async function openSession(db, request, userId, now) {
  const token = randomToken(32)
  // Pas plus de 20 navigateurs connectés : les plus anciens sont déconnectés.
  await db.batch([
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, seen_at, expires_at) VALUES (?1, ?2, ?3, ?3, ?4)').bind(await sha256(token), userId, now, now + SESSION_MS),
    db
      .prepare('DELETE FROM sessions WHERE user_id = ?1 AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id = ?1 ORDER BY seen_at DESC LIMIT 20)')
      .bind(userId)
  ])
  return cookie(request, token, SESSION_MS / 1000)
}

/** @param {number} status @param {unknown} body @param {string} [setCookie] */
function reply(status, body, setCookie) {
  const res = json(status, body)
  if (setCookie) res.headers.append('set-cookie', setCookie)
  return res
}

/** Envoie un code à 6 chiffres. @param {any} env @param {D1Database} db @param {string} email @param {'verify' | 'reset'} purpose @param {number} now */
async function sendCode(env, db, email, purpose, now) {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000
  const code = String(n).padStart(6, '0')
  await db
    .prepare(
      `INSERT INTO email_codes (email, purpose, code_hash, expires_at, tries) VALUES (?1, ?2, ?3, ?4, 0)
       ON CONFLICT(email, purpose) DO UPDATE SET code_hash = ?3, expires_at = ?4, tries = 0`
    )
    .bind(email, purpose, await codeHash(env, email, purpose, code), now + CODE_MS)
    .run()
  const text =
    purpose === 'verify'
      ? `Bonjour,\n\nVoici ton code pour confirmer ton adresse sur Sacado :\n\n${code}\n\nIl marche pendant 15 minutes. Si tu n'as pas créé de compte sur ed-sacado.com, ignore cet e-mail.`
      : `Bonjour,\n\nVoici ton code pour choisir un nouveau mot de passe sur Sacado :\n\n${code}\n\nIl marche pendant 15 minutes. Si tu n'as rien demandé, ignore cet e-mail : ton mot de passe ne change pas.`
  const sent = await sendMail(env, email, purpose === 'verify' ? `${code} : confirme ton adresse Sacado` : `${code} : ton code Sacado`, text)
  return { sent: sent.sent, devCode: sent.dev ? code : undefined }
}

/** Vérifie un code (5 essais au plus). @param {any} env @param {D1Database} db @param {string} email @param {'verify' | 'reset'} purpose @param {unknown} code @param {number} now */
async function checkCode(env, db, email, purpose, code, now) {
  const c = typeof code === 'string' ? code.replace(/\D/g, '') : ''
  const row = await db.prepare('SELECT code_hash, expires_at, tries FROM email_codes WHERE email = ? AND purpose = ?').bind(email, purpose).first()
  if (!row || Number(row.expires_at) <= now || Number(row.tries) >= 5) throw new ApiError(400, 'Ce code ne marche plus : demande-en un nouveau.', { reason: 'code-expired' })
  if (c.length !== 6 || !sameHash(String(row.code_hash), await codeHash(env, email, purpose, c))) {
    await db.prepare('UPDATE email_codes SET tries = tries + 1 WHERE email = ? AND purpose = ?').bind(email, purpose).run()
    throw new ApiError(400, 'Ce code n’est pas le bon.', { reason: 'code' })
  }
  await db.prepare('DELETE FROM email_codes WHERE email = ? AND purpose = ?').bind(email, purpose).run()
}

/** @param {Record<string, any>} body */
function profileOf(body) {
  const prenom = clip(body.prenom, 60).replace(/\s+/g, ' ').slice(0, 30) || null
  const niveau = NIVEAUX.includes(body.niveau) ? body.niveau : null
  // Pas de voie (ni de spécialité) avant la 1re : au collège et en seconde, tout le monde a les mêmes matières.
  const voie = (niveau === '1re' || niveau === 'tle') && VOIES.includes(body.voie) ? body.voie : null
  const pick = (/** @type {unknown} */ v, /** @type {{ id: string }[]} */ allowed, /** @type {number} */ max) =>
    [...new Set(Array.isArray(v) ? v.filter((x) => allowed.some((a) => a.id === x)) : [])].slice(0, max)
  const max = specialitesCount(niveau ?? '', voie ?? '')
  const specialites = JSON.stringify(pick(body.specialites, SPECIALITES, max))
  const serie = voie === 'technologique' && SERIES.some((x) => x.id === body.serie) ? body.serie : null
  const langues = JSON.stringify(pick(body.langues, LANGUES, 3))
  return { prenom, niveau, voie, specialites, serie, langues }
}

/**
 * /api/auth/… (path sans /api). Renvoie null si l'adresse n'est pas une adresse de compte.
 * @param {Request} request @param {any} env @param {string} path @param {Record<string, any>} body @param {number} now
 * @returns {Promise<Response | null>}
 */
export async function handleAuth(request, env, path, body, now) {
  if (!path.startsWith('/auth/')) return null
  const db = /** @type {D1Database} */ (env.DB)
  admins = adminEmails(env)
  const method = request.method

  if (method === 'POST') {
    // Seulement depuis les pages de Sacado (pas depuis un autre site qui utiliserait le cookie).
    const origin = request.headers.get('origin')
    const host = request.headers.get('host')
    // En développement (Vite sur localhost:5174 → wrangler dev), l'adresse est réécrite en http://ed-sacado.com.
    // En ligne, la requête est toujours en https (et le cookie est Secure).
    const fromDev = origin && new URL(request.url).protocol === 'http:' && /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(new URL(origin).host)
    if (origin && host && new URL(origin).host !== host && !fromDev) throw new ApiError(403, 'Requête refusée.')
    if (!(request.headers.get('content-type') ?? '').includes('application/json')) throw new ApiError(415, 'Requête refusée.')
  }
  const ip = request.headers.get('cf-connecting-ip') ?? 'local'
  const ipKey = (await sha256(ip)).slice(0, 20)

  if (path === '/auth/signup' && method === 'POST') {
    await bump(db, `signup:${ipKey}`, 30, DAY, now, 'Trop de comptes créés depuis cette connexion aujourd’hui. Réessaie demain.')
    const email = emailOf(body.email)
    const key = keyOf(body.key)
    if (!email) throw new ApiError(400, 'Cette adresse e-mail n’est pas valide.', { field: 'email' })
    if (!key) throw new ApiError(400, 'Mot de passe illisible : recharge la page.', { field: 'password' })
    if (body.accord !== true) throw new ApiError(400, 'Coche la case pour créer ton compte.', { field: 'accord' })
    if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) {
      throw new ApiError(409, 'Un compte existe déjà avec cette adresse. Connecte-toi, ou choisis « Mot de passe oublié ».', { field: 'email', reason: 'exists' })
    }
    const id = crypto.randomUUID()
    const salt = randomToken(16)
    const p = profileOf(body)
    await db
      .prepare(
        'INSERT INTO users (id, email, pass_salt, pass_hash, prenom, niveau, voie, specialites, serie, langues, created_at, seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)'
      )
      .bind(id, email, salt, await passHash(env, salt, key), p.prenom, p.niveau, p.voie, p.specialites, p.serie, p.langues, now)
      .run()
    const setCookie = await openSession(db, request, id, now)
    const mail = await sendCode(env, db, email, 'verify', now)
    const row = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first()
    return reply(201, { user: publicUser(/** @type {any} */ (row)), mailSent: mail.sent, devCode: mail.devCode }, setCookie)
  }

  if (path === '/auth/login' && method === 'POST') {
    const email = emailOf(body.email)
    const key = keyOf(body.key)
    await bump(db, `login-ip:${ipKey}`, 60, 60 * MINUTE, now, 'Trop d’essais depuis cette connexion : réessaie dans une heure.')
    if (!email || !key) throw new ApiError(401, 'Adresse ou mot de passe incorrect.')
    await bump(db, `login:${await sha256(email)}`, 10, 15 * MINUTE, now, 'Trop d’essais pour ce compte : réessaie dans 15 minutes, ou choisis « Mot de passe oublié ».')
    const row = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first()
    if (!row || !sameHash(String(row.pass_hash), await passHash(env, String(row.pass_salt), key))) throw new ApiError(401, 'Adresse ou mot de passe incorrect.')
    await db.prepare('UPDATE users SET seen_at = ? WHERE id = ?').bind(now, row.id).run()
    return reply(200, { user: publicUser(row) }, await openSession(db, request, String(row.id), now))
  }

  if (path === '/auth/reset/send' && method === 'POST') {
    const email = emailOf(body.email)
    if (!email) throw new ApiError(400, 'Cette adresse e-mail n’est pas valide.', { field: 'email' })
    await bump(db, `reset-ip:${ipKey}`, 20, 60 * MINUTE, now, 'Trop de demandes depuis cette connexion : réessaie dans une heure.')
    await bump(db, `reset:${await sha256(email)}`, 3, 60 * MINUTE, now, 'Tu as déjà demandé 3 codes : regarde dans tes e-mails (et les indésirables), ou réessaie dans une heure.')
    if (!env.RESEND_API_KEY && env.MAIL_DEV !== 'log-local-test') {
      throw new ApiError(503, 'L’envoi d’e-mails n’est pas encore activé sur Sacado : impossible de changer le mot de passe pour le moment.', { reason: 'mail-off' })
    }
    // Même réponse que le compte existe ou non (on ne dit pas qui a un compte).
    const row = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()
    const mail = row ? await sendCode(env, db, email, 'reset', now) : { sent: true, devCode: undefined }
    return json(200, { ok: true, devCode: mail.devCode })
  }

  if (path === '/auth/reset/confirm' && method === 'POST') {
    const email = emailOf(body.email)
    const key = keyOf(body.key)
    if (!email || !key) throw new ApiError(400, 'Requête incomplète : recharge la page.')
    await checkCode(env, db, email, 'reset', body.code, now)
    const row = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first()
    if (!row) throw new ApiError(400, 'Ce code ne marche plus : demande-en un nouveau.', { reason: 'code-expired' })
    const salt = randomToken(16)
    // Nouveau mot de passe : tous les navigateurs connectés sont déconnectés. Le code reçu prouve l'adresse.
    await db.batch([
      db.prepare('UPDATE users SET pass_salt = ?1, pass_hash = ?2, verified_at = COALESCE(verified_at, ?3), seen_at = ?3 WHERE id = ?4').bind(salt, await passHash(env, salt, key), now, row.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.id),
      // La connexion à l'école était chiffrée avec l'ancien mot de passe : illisible désormais.
      db.prepare('DELETE FROM user_ecole WHERE user_id = ?').bind(row.id),
      // L'aperçu aussi : on l'efface (l'interrupteur reste comme l'élève l'avait mis).
      db.prepare('UPDATE user_apercu SET body = NULL, source = NULL, size = 0, updated_at = 0 WHERE user_id = ?').bind(row.id)
    ])
    const fresh = await db.prepare('SELECT * FROM users WHERE id = ?').bind(row.id).first()
    return reply(200, { user: publicUser(/** @type {any} */ (fresh)) }, await openSession(db, request, String(row.id), now))
  }

  // ------------------------------------------- Le reste demande d'être connecté
  const me = await sessionUser(db, request, now)

  if (path === '/auth/me' && method === 'GET') {
    // 200 même sans compte : la page demande « qui est connecté ? » à chaque ouverture.
    return json(200, { user: me ? publicUser(me.row) : null })
  }

  if (path === '/auth/logout' && method === 'POST') {
    if (me) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(me.tokenHash).run()
    return reply(200, { user: null }, cookie(request, '', 0))
  }

  if (!me) throw new ApiError(401, 'Connecte-toi pour continuer.', { reason: 'login' })
  const user = me.row
  const userId = String(user.id)

  if (path === '/auth/profile' && method === 'POST') {
    const p = profileOf(body)
    await db
      .prepare('UPDATE users SET prenom = ?1, niveau = ?2, voie = ?3, specialites = ?4, serie = ?5, langues = ?6 WHERE id = ?7')
      .bind(p.prenom, p.niveau, p.voie, p.specialites, p.serie, p.langues, userId)
      .run()
    return json(200, { user: publicUser({ ...user, ...p }) })
  }

  if (path === '/auth/email/send' && method === 'POST') {
    if (user.verified_at) return json(200, { user: publicUser(user), mailSent: false })
    await bump(db, `verify:${userId}`, 5, 60 * MINUTE, now, 'Tu as déjà demandé 5 codes : regarde dans tes e-mails (et les indésirables), ou réessaie dans une heure.')
    const mail = await sendCode(env, db, String(user.email), 'verify', now)
    if (!mail.sent) throw new ApiError(503, 'L’e-mail n’a pas pu être envoyé : réessaie plus tard.', { reason: 'mail-off' })
    return json(200, { mailSent: true, devCode: mail.devCode })
  }

  if (path === '/auth/email/confirm' && method === 'POST') {
    await checkCode(env, db, String(user.email), 'verify', body.code, now)
    await db.prepare('UPDATE users SET verified_at = ? WHERE id = ?').bind(now, userId).run()
    return json(200, { user: publicUser({ ...user, verified_at: now }) })
  }

  if (path === '/auth/password' && method === 'POST') {
    const key = keyOf(body.key)
    const newKey = keyOf(body.newKey)
    if (!key || !newKey) throw new ApiError(400, 'Requête incomplète : recharge la page.')
    await bump(db, `password:${userId}`, 10, 60 * MINUTE, now, 'Trop d’essais : réessaie dans une heure.')
    if (!sameHash(String(user.pass_hash), await passHash(env, String(user.pass_salt), key))) throw new ApiError(400, 'Ton mot de passe actuel n’est pas le bon.', { field: 'password' })
    const salt = randomToken(16)
    // Les autres navigateurs sont déconnectés, celui-ci reste connecté.
    await db.batch([
      db.prepare('UPDATE users SET pass_salt = ?1, pass_hash = ?2 WHERE id = ?3').bind(salt, await passHash(env, salt, newKey), userId),
      db.prepare('DELETE FROM sessions WHERE user_id = ?1 AND token_hash != ?2').bind(userId, me.tokenHash)
    ])
    return json(200, { ok: true })
  }

  if (path === '/auth/delete' && method === 'POST') {
    const key = keyOf(body.key)
    if (!key || !sameHash(String(user.pass_hash), await passHash(env, String(user.pass_salt), key))) throw new ApiError(400, 'Ce mot de passe n’est pas le bon.', { field: 'password' })
    await db.batch([
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
      db.prepare('DELETE FROM user_state WHERE user_id = ?').bind(userId),
      db.prepare('DELETE FROM user_ecole WHERE user_id = ?').bind(userId),
      db.prepare('DELETE FROM user_apercu WHERE user_id = ?').bind(userId),
      db.prepare('DELETE FROM email_codes WHERE email = ?').bind(user.email),
      db.prepare('DELETE FROM users WHERE id = ?').bind(userId)
    ])
    return reply(200, { user: null }, cookie(request, '', 0))
  }

  // Ce que le portail garde pour l'élève, sur tous ses appareils (fusionné par la page).
  if (path === '/auth/state' && method === 'GET') {
    const row = await db.prepare('SELECT body, updated_at FROM user_state WHERE user_id = ?').bind(userId).first()
    let state = {}
    try {
      state = row ? JSON.parse(String(row.body)) : {}
    } catch {
      state = {}
    }
    return json(200, { state, updatedAt: row ? Number(row.updated_at) : 0 })
  }

  if (path === '/auth/state' && method === 'POST') {
    const s = rec(body.state)
    const text = JSON.stringify({ methode: s.methode ?? null, progres: rec(s.progres), recent: Array.isArray(s.recent) ? s.recent.slice(0, 20) : [], exos: rec(s.exos) })
    if (text.length > 200_000) throw new ApiError(413, 'Trop lourd pour être envoyé.')
    await db
      .prepare('INSERT INTO user_state (user_id, body, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET body = ?2, updated_at = ?3')
      .bind(userId, text, now)
      .run()
    return json(200, { updatedAt: now })
  }

  // Connexion EcoleDirecte / Pronote, chiffrée par la page (le serveur ne la lit pas) : la même école sur tous les appareils.
  if (path === '/auth/ecole' && method === 'GET') {
    const row = await db.prepare('SELECT body, updated_at FROM user_ecole WHERE user_id = ?').bind(userId).first()
    return json(200, { body: row ? String(row.body) : null, updatedAt: row ? Number(row.updated_at) : 0 })
  }

  if (path === '/auth/ecole' && method === 'POST') {
    if (body.body === null) {
      await db.prepare('DELETE FROM user_ecole WHERE user_id = ?').bind(userId).run()
      return json(200, { updatedAt: 0 })
    }
    const text = typeof body.body === 'string' ? body.body : ''
    if (!/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{20,20000}$/.test(text)) throw new ApiError(400, 'Requête incomplète : recharge la page.')
    await bump(db, `ecole:${userId}`, 120, 60 * MINUTE, now, 'Trop d’envois : réessaie dans une heure.')
    await db
      .prepare('INSERT INTO user_ecole (user_id, body, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET body = ?2, updated_at = ?3')
      .bind(userId, text, now)
      .run()
    return json(200, { updatedAt: now })
  }

  // Aperçu EcoleDirecte, chiffré par l'appareil qui a EcoleDirecte (le serveur ne le lit pas), pour l'iPhone.
  // GET ?meta=1 : seulement l'état (activé ? quand ? d'où ?), sans la copie.
  if (path === '/auth/apercu' && method === 'GET') {
    const meta = new URL(request.url).searchParams.get('meta') === '1'
    const row = await db
      .prepare(`SELECT ${meta ? '' : 'body, '}source, size, updated_at FROM user_apercu WHERE user_id = ?`)
      .bind(userId)
      .first()
    return json(200, {
      enabled: !!row,
      ...(meta ? {} : { body: row?.body ? String(row.body) : null }),
      source: row?.source ? String(row.source) : null,
      size: row ? Number(row.size) : 0,
      updatedAt: row ? Number(row.updated_at) : 0
    })
  }

  if (path === '/auth/apercu' && method === 'POST') {
    // L'interrupteur « Voir mes notes sur mes autres appareils ». Le couper efface la copie.
    if (body.enabled === false) {
      await db.prepare('DELETE FROM user_apercu WHERE user_id = ?').bind(userId).run()
      return json(200, { enabled: false, source: null, size: 0, updatedAt: 0 })
    }
    if (body.enabled === true) {
      await bump(db, `apercu-switch:${userId}`, 30, 60 * MINUTE, now, 'Trop de changements : réessaie dans une heure.')
      await db.prepare('INSERT INTO user_apercu (user_id, enabled_at) VALUES (?1, ?2) ON CONFLICT(user_id) DO NOTHING').bind(userId, now).run()
      const row = await db.prepare('SELECT source, size, updated_at FROM user_apercu WHERE user_id = ?').bind(userId).first()
      return json(200, { enabled: true, source: row?.source ?? null, size: Number(row?.size ?? 0), updatedAt: Number(row?.updated_at ?? 0) })
    }
    // Une copie : texte chiffré seulement (« iv.données » en base64url), jamais lu ici.
    const text = typeof body.body === 'string' ? body.body : ''
    if (text.length > APERCU_MAX) throw new ApiError(413, 'Aperçu trop lourd pour être envoyé.')
    if (!/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{20,}$/.test(text)) throw new ApiError(400, 'Requête incomplète : recharge la page.')
    const source = APERCU_SOURCES.includes(body.source) ? String(body.source) : null
    if (!source) throw new ApiError(400, 'Requête incomplète : recharge la page.')
    await bump(db, `apercu:${userId}`, 30, 60 * MINUTE, now, 'Trop d’envois : réessaie dans une heure.')
    // « at » : la date de la synchro (rechiffrement après un changement de mot de passe : on garde l'ancienne).
    const at = Number(body.at)
    const updatedAt = Number.isFinite(at) && at > now - APERCU_KEEP_MS && at <= now ? Math.round(at) : now
    const r = await db
      .prepare('UPDATE user_apercu SET body = ?1, source = ?2, size = ?3, updated_at = ?4 WHERE user_id = ?5')
      .bind(text, source, text.length, updatedAt, userId)
      .run()
    // Pas de ligne : l'élève ne l'a pas activé (ou l'a coupé entre-temps). Rien n'est gardé.
    if (!r.meta.changes) throw new ApiError(409, 'L’aperçu n’est pas activé sur ce compte.', { reason: 'off' })
    return json(200, { enabled: true, source, size: text.length, updatedAt })
  }

  throw new ApiError(404, 'Adresse inconnue.')
}

/**
 * Ménage horaire : sessions et codes expirés, aperçus EcoleDirecte sans mise à jour depuis 90 jours,
 * comptes sans connexion depuis 2 ans. @param {D1Database} db @param {number} now
 */
export async function purgeAuth(db, now) {
  const old = now - 730 * DAY
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM email_codes WHERE expires_at <= ?').bind(now),
    db.prepare('UPDATE user_apercu SET body = NULL, source = NULL, size = 0, updated_at = 0 WHERE body IS NOT NULL AND updated_at < ?').bind(now - APERCU_KEEP_MS),
    db.prepare('DELETE FROM user_state WHERE user_id IN (SELECT id FROM users WHERE seen_at < ?)').bind(old),
    db.prepare('DELETE FROM user_ecole WHERE user_id IN (SELECT id FROM users WHERE seen_at < ?)').bind(old),
    db.prepare('DELETE FROM user_apercu WHERE user_id IN (SELECT id FROM users WHERE seen_at < ?)').bind(old),
    db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE seen_at < ?)').bind(old),
    db.prepare('DELETE FROM users WHERE seen_at < ?').bind(old)
  ])
}
