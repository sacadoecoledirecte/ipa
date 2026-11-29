// Extension Sacado — arrière-plan : fait les requêtes vers EcoleDirecte demandées par le site de Sacado,
// depuis le navigateur de l'élève (comme le site officiel ou l'appli Windows), au lieu du relais du
// serveur, qu'EcoleDirecte refuse.
//
// Règles :
//  - seulement depuis le site de Sacado (ed-sacado.com, ou localhost pour le développement) ;
//  - seulement vers EcoleDirecte (api.ecoledirecte.com et docN.ecoledirecte.com) ;
//  - rien n'est gardé ni envoyé ailleurs. Les cookies d'EcoleDirecte restent dans le navigateur ;
//    seul le cookie « GTK » est renvoyé au site, qui doit le recopier dans l'en-tête X-GTK.

const ext = globalThis.browser ?? globalThis.chrome

const TARGETS = /^https:\/\/(api|doc\d*)\.ecoledirecte\.com\//i
const SITES = [/^https:\/\/(www\.)?ed-sacado\.com\//i, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i]
// Le navigateur gère lui-même ces en-têtes (et refuse qu'on les change).
const SKIP = new Set(['cookie', 'user-agent', 'origin', 'referer', 'host', 'content-length', 'connection', 'accept-encoding'])
const MAX_BODY = 1_000_000

function bytesToBase64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function gtkCookie() {
  try {
    const c = await ext.cookies.get({ url: 'https://api.ecoledirecte.com/', name: 'GTK' })
    return c?.value ? [`GTK=${c.value}`] : []
  } catch {
    return []
  }
}

async function request(req) {
  const url = String(req.url ?? '')
  if (!TARGETS.test(url)) return { error: 'Adresse non autorisée par l’extension.' }
  const method = ['GET', 'POST', 'DELETE'].includes(req.method) ? req.method : 'GET'
  const body = method === 'GET' || typeof req.body !== 'string' ? undefined : req.body
  if (body && body.length > MAX_BODY) return { error: 'Requête trop lourde.' }
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers ?? {})) {
    if (typeof v !== 'string' || SKIP.has(k.toLowerCase())) continue
    try {
      headers.set(k, v)
    } catch {
      /* en-tête refusé : ignoré */
    }
  }
  const timeoutMs = Math.min(Math.max(Number(req.timeoutMs) || 20_000, 1_000), 180_000)
  let res
  try {
    res = await fetch(url, {
      method,
      headers,
      body,
      credentials: 'include',
      cache: 'no-store',
      redirect: req.redirect === 'manual' ? 'manual' : 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError'
    return { error: timeout ? 'timeout' : `Impossible de joindre EcoleDirecte (${e?.message ?? 'erreur réseau'}).`, timeout }
  }
  const out = {}
  res.headers.forEach((v, k) => {
    out[k.toLowerCase()] = v
  })
  const setCookies = await gtkCookie()
  if (req.binary) {
    const bytes = new Uint8Array(await res.arrayBuffer())
    return { status: res.status, headers: out, setCookies, base64: bytesToBase64(bytes) }
  }
  return { status: res.status, headers: out, setCookies, text: await res.text() }
}

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'sacado-http') return false
  const from = sender?.url ?? sender?.origin ?? ''
  if (sender?.id !== ext.runtime.id || !SITES.some((r) => r.test(from))) {
    sendResponse({ error: 'Site non autorisé par l’extension.' })
    return false
  }
  request(msg.req ?? {}).then(sendResponse, (e) => sendResponse({ error: String(e?.message ?? e) }))
  return true
})
