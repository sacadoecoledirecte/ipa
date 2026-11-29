// Relais du site web de Sacado.
//
// Un navigateur n'a pas le droit d'appeler directement api.ecoledirecte.com ou l'espace Pronote d'un
// établissement depuis un autre site (CORS), ni d'y envoyer des cookies. La page envoie donc ses
// requêtes ici :
//   POST|GET /proxy?url=<adresse autorisée>
//   en-tête X-Sacado-Headers : les en-têtes à transmettre (JSON encodé), cookies compris ;
//   en-tête X-Sacado-Redirect: manual : renvoyer une redirection telle quelle (sinon elle est suivie) ;
// et reçoit la réponse telle quelle, avec les Set-Cookie dans l'en-tête X-Sacado-Set-Cookie.
//
// Le relais ne garde rien (ni identifiants, ni jetons, ni journal) et ne parle qu'aux sites autorisés :
// EcoleDirecte, didrit.fr, les espaces Pronote (hébergés par Index Éducation, ou par l'établissement
// sous /pronote/), la géolocalisation des espaces Pronote et deux API publiques de l'État pour trouver
// son établissement. Chaque redirection est vérifiée de la même façon.
// Il est utilisé par le Worker Cloudflare (server/worker.mjs), le serveur local (server/serve.mjs)
// et le serveur de développement (vite.web.config.ts).

/** Hôtes autorisés, avec (éventuellement) le début de chemin permis. */
const ALLOWED = [
  { host: /^api\.ecoledirecte\.com$/i },
  { host: /^doc\d*\.ecoledirecte\.com$/i },
  { host: /^(www\.)?didrit\.fr$/i },
  // Pronote : espaces hébergés par Index Éducation (https://0920000a.index-education.net/pronote/…).
  { host: /^[a-z0-9-]+\.index-education\.net$/i },
  // Pronote : établissements proches d'un point (géolocalisation d'Index Éducation).
  { host: /^www\.index-education\.com$/i, path: /^\/swie\/geoloc\.php$/i },
  // Trouver son établissement : communes (API Géo) et annuaire de l'Éducation nationale.
  { host: /^geo\.api\.gouv\.fr$/i, path: /^\/communes\/?$/i },
  { host: /^data\.education\.gouv\.fr$/i, path: /^\/api\/explore\/v2\.1\/catalog\/datasets\/fr-en-annuaire-education\/records\/?$/i }
]

const FORWARD_RESPONSE = ['content-type', 'content-disposition', 'x-token', 'x-code', '2fa-token', 'location']
const DROP_REQUEST = new Set(['host', 'content-length', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'proxy-authorization'])
const MAX_BODY = 1_000_000
const MAX_REDIRECTS = 5

/** Pas d'adresse IP ni de nom local : seulement des noms de domaine publics. */
function publicHost(hostname) {
  if (!hostname.includes('.') || /^localhost$/i.test(hostname) || /\.(local|localhost|internal|lan|home)$/i.test(hostname)) return false
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':') || hostname.startsWith('[')) return false
  return true
}

/** @param {URL} u */
export function allowedTarget(u) {
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !publicHost(u.hostname)) return false
  for (const rule of ALLOWED) {
    if (rule.host.test(u.hostname)) return rule.path ? rule.path.test(u.pathname) : true
  }
  // Pronote hébergé par l'établissement lui-même (https://pronote.lycee-exemple.fr/pronote/…) :
  // seulement les adresses sous /pronote/.
  return /^\/pronote(\/|$)/i.test(u.pathname)
}

/** Origines (autres que celle du site) autorisées à utiliser ce relais, ex. « https://moi.github.io ». */
function allowedOrigin(request, extraOrigins) {
  const origin = request.headers.get('origin')
  if (!origin) return null
  const self = new URL(request.url).origin
  if (origin === self) return origin
  return extraOrigins.includes(origin) ? origin : null
}

function fail(status, message, extra = {}) {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-sacado-proxy': 'error', ...extra }
  })
}

/**
 * @param {Request} request
 * @param {{ extraOrigins?: string[] }} [options]
 * @returns {Promise<Response>}
 */
export async function handleProxy(request, options = {}) {
  const extraOrigins = options.extraOrigins ?? []
  const cors = allowedOrigin(request, extraOrigins)
  const corsHeaders = cors
    ? {
        'access-control-allow-origin': cors,
        'access-control-allow-methods': 'GET, POST, DELETE',
        'access-control-allow-headers': 'content-type, x-sacado-headers, x-sacado-redirect',
        'access-control-expose-headers': [...FORWARD_RESPONSE, 'x-sacado-set-cookie', 'x-sacado-proxy'].join(', '),
        vary: 'origin'
      }
    : {}
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (!['GET', 'POST', 'DELETE'].includes(request.method)) return fail(405, 'Méthode non autorisée.', corsHeaders)

  let target
  try {
    target = new URL(new URL(request.url).searchParams.get('url') ?? '')
  } catch {
    return fail(400, 'Adresse invalide.', corsHeaders)
  }
  if (!allowedTarget(target)) return fail(403, 'Site non autorisé par le relais.', corsHeaders)

  /** @type {Record<string, string>} */
  let wanted = {}
  try {
    wanted = JSON.parse(decodeURIComponent(request.headers.get('x-sacado-headers') ?? '%7B%7D'))
  } catch {
    return fail(400, 'En-têtes invalides.', corsHeaders)
  }
  const headers = new Headers()
  for (const [k, v] of Object.entries(wanted)) {
    if (typeof v !== 'string' || DROP_REQUEST.has(k.toLowerCase())) continue
    try {
      headers.set(k, v)
    } catch {
      /* en-tête refusé : ignoré */
    }
  }

  let body
  if (request.method !== 'GET') {
    const buf = await request.arrayBuffer()
    if (buf.byteLength > MAX_BODY) return fail(413, 'Requête trop lourde.', corsHeaders)
    body = buf.byteLength ? buf : undefined
  }

  const manual = (request.headers.get('x-sacado-redirect') ?? '').toLowerCase() === 'manual'
  let res
  let method = request.method
  try {
    // Redirections suivies une à une : chacune doit mener à un site autorisé.
    for (let hop = 0; ; hop++) {
      res = await fetch(target.toString(), { method, headers, body, redirect: 'manual' })
      const location = res.headers.get('location')
      if (manual || res.status < 300 || res.status >= 400 || !location) break
      if (hop >= MAX_REDIRECTS) return fail(508, 'Trop de redirections.', corsHeaders)
      const next = new URL(location, target)
      if (!allowedTarget(next)) return fail(403, 'Redirection vers un site non autorisé par le relais.', corsHeaders)
      // 303 (et 301/302 après un POST, comme les navigateurs) : la suite se fait en GET, sans corps.
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      target = next
    }
  } catch (e) {
    return fail(502, `Impossible de joindre ${target.hostname} (${e instanceof Error ? e.message : 'erreur réseau'}).`, corsHeaders)
  }

  const out = new Headers(corsHeaders)
  for (const name of FORWARD_RESPONSE) {
    const v = res.headers.get(name)
    if (v !== null) out.set(name, v)
  }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  out.set('x-sacado-set-cookie', encodeURIComponent(JSON.stringify(setCookies)))
  out.set('cache-control', 'no-store')
  return new Response(res.body, { status: res.status, headers: out })
}
