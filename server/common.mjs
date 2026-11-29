// Outils partagés par l'API de partage (api.mjs) et le Cloud (drive.mjs).

/** Codes faciles à recopier : sans 0/O, 1/I/L. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export class ApiError extends Error {
  /** @param {number} status @param {string} message @param {Record<string, unknown>} [extra] */
  constructor(status, message, extra = {}) {
    super(message)
    this.status = status
    this.extra = extra
  }
}

/** @param {number} status @param {unknown} body */
export function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  })
}

export function randomCode() {
  const b = crypto.getRandomValues(new Uint8Array(6))
  return [...b].map((x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join('')
}

/** @param {unknown} v @param {number} max */
export const clip = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '')
/** @param {unknown} v */
export const list = (v) => (Array.isArray(v) ? v : [])
/** @param {unknown} v @returns {Record<string, any>} */
export const rec = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, any>} */ (v) : {})

/**
 * Compteur anti-abus : +1, et refus au-delà de `max` sur la période.
 * @param {D1Database} db @param {string} key @param {number} max @param {number} windowMs @param {number} now @param {string} message
 */
export async function bump(db, key, max, windowMs, now, message) {
  const row = await db
    .prepare(
      `INSERT INTO limits (key, count, reset_at) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN reset_at <= ?3 THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
       RETURNING count`
    )
    .bind(key, now + windowMs, now)
    .first()
  if (row && Number(row.count) > max) throw new ApiError(429, message)
}

/** @param {string} b64 */
export function b64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Taille décodée d'une chaîne base64 (sans la décoder). @param {string} b64 */
export function b64Size(b64) {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return (b64.length / 4) * 3 - pad
}
