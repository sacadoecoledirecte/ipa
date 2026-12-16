// Appli Windows : les pages sont servies à l'adresse app://sacado/ (comme le site sur ed-sacado.com), pour que
// les fiches de révision (portail) et l'appli EcoleDirecte / Pronote (/ecole) aient de vraies adresses.
// - les fichiers de l'interface viennent de l'appli (out/renderer), toute autre adresse donne index.html ;
// - /api/auth/… (compte Sacado) et /bibliotheque/… (fiches) sont demandés au site par le processus principal,
//   avec le cookie de connexion gardé par l'appli (jamais transmis à la page).
// Et la connexion EcoleDirecte / Pronote suit le compte Sacado, comme sur le site (core/schoolLink.ts), ainsi que
// l'aperçu EcoleDirecte pour les autres appareils (core/apercu.ts), avec la même clé.

import { net, protocol } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createApercuSender } from '../core/apercu'
import type { LinkKey } from '../core/linkCrypto'
import { platform } from '../core/platform'
import { createSchoolLink, type SchoolLinkIO } from '../core/schoolLink'
import { log } from './debug'

export const APP_ORIGIN = 'app://sacado'

/** Le site. SACADO_SITE : seulement pour essayer l'appli avec le serveur de développement (wrangler dev). */
const SITE = (process.env.SACADO_SITE || 'https://ed-sacado.com').replace(/\/+$/, '')

/** À appeler avant que l'appli soit prête. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
}

/** Appel au site depuis le processus principal (cookie de connexion de l'appli). */
export function siteFetch(path: string, init: { method?: string; body?: string; timeoutMs?: number } = {}): Promise<Response> {
  return net.fetch(`${SITE}${path}`, {
    method: init.method ?? 'GET',
    headers: init.body === undefined ? {} : { 'content-type': 'application/json' },
    body: init.body,
    credentials: 'include',
    signal: AbortSignal.timeout(init.timeoutMs ?? 20_000)
  })
}

/** Sert app://sacado/ : fichiers de l'interface, ou relais vers le site pour les comptes et les fiches. */
export function handleAppScheme(rendererDir: string): void {
  const root = normalize(rendererDir)
  protocol.handle('app', async (request) => {
    const url = new URL(request.url)
    if (url.host !== 'sacado') return new Response('Introuvable', { status: 404 })
    const path = decodeURIComponent(url.pathname)

    if (path.startsWith('/api/auth/') || path.startsWith('/bibliotheque/')) {
      const method = request.method
      if (path.startsWith('/bibliotheque/') && method !== 'GET') return new Response('Refusé', { status: 405 })
      try {
        const body = method === 'GET' || method === 'HEAD' ? undefined : await request.text()
        const r = await siteFetch(`${path}${url.search}`, { method, body })
        // Le cookie reste dans l'appli : la page ne reçoit que la réponse.
        const headers = new Headers({ 'content-type': r.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' })
        return new Response(await r.arrayBuffer(), { status: r.status, headers })
      } catch (e) {
        log(`Site injoignable (${path}) : ${(e as Error).message}`)
        return Response.json({ error: 'Pas de connexion à internet : réessaie dans un moment.', reason: 'network' }, { status: 503 })
      }
    }

    // Les fichiers de l'interface (chemins relatifs : « assets/… » quelle que soit la page ouverte).
    const i = path.indexOf('/assets/')
    const rel = i >= 0 ? path.slice(i + 1) : path.slice(1)
    let file = normalize(join(root, rel))
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      if (extname(rel) && i >= 0) return new Response('Introuvable', { status: 404 })
      file = join(root, 'index.html')
    }
    return net.fetch(pathToFileURL(file).toString(), { bypassCustomProtocolHandlers: true })
  })
}

// ------------------------------------------------------------ École reliée au compte

const KEY_NAME = 'lien-ecole'
let key: LinkKey | null = null

const io: SchoolLinkIO = {
  readKey: () => key,
  writeKey(v) {
    key = v
    const store = platform().secrets
    if (v) void store.write(KEY_NAME, JSON.stringify(v)).catch(() => undefined)
    else void store.remove(KEY_NAME).catch(() => undefined)
  },
  async fetchLinked(timeoutMs = 5000) {
    try {
      const r = await siteFetch('/api/auth/ecole', { timeoutMs })
      if (r.status === 401) return 'out'
      return r.ok ? ((await r.json()) as { body: string | null; updatedAt: number }) : null
    } catch {
      return null
    }
  },
  async sendLinked(body) {
    try {
      const r = await siteFetch('/api/auth/ecole', { method: 'POST', body: JSON.stringify({ body }) })
      return r.ok ? ((await r.json()) as { updatedAt: number }).updatedAt : null
    } catch {
      return null
    }
  }
}
const link = createSchoolLink(io)

/** Au démarrage, avant la reconnexion automatique : la clé gardée (chiffrée par Windows), puis la version du compte. */
export async function startSchoolLink(): Promise<void> {
  try {
    const saved = await platform().secrets.read(KEY_NAME)
    const v = saved ? (JSON.parse(saved) as LinkKey) : null
    key = v && typeof v.k === 'string' ? v : null
    await link.pull()
  } catch (e) {
    log(`École reliée au compte : ${(e as Error).message}`)
  }
  link.watch()
}

/**
 * La page s'est connectée (ou déconnectée) du compte Sacado : nouvelle clé. Vrai si une connexion venue du
 * compte vient d'être prise (il faut alors se reconnecter avec).
 */
export async function setSchoolLinkKey(v: LinkKey | null): Promise<boolean> {
  if (!v) {
    io.writeKey(null)
    return false
  }
  // Même clé : on garde la date de la dernière version vue ici.
  if (key?.k !== v.k) io.writeKey({ k: v.k, at: v.at })
  return link.pull()
}

// ------------------------------------------------------------ Aperçu EcoleDirecte (iPhone…)

const apercu = createApercuSender({
  readKey: () => key,
  source: () => 'windows',
  async status() {
    try {
      const r = await siteFetch('/api/auth/apercu?meta=1', { timeoutMs: 8000 })
      if (r.status === 401) return 'out'
      return r.ok ? ((await r.json()) as { enabled: boolean; updatedAt: number }) : null
    } catch {
      return null
    }
  },
  async send(body, source) {
    try {
      const r = await siteFetch('/api/auth/apercu', { method: 'POST', body: JSON.stringify({ body, source }) })
      if (r.status === 409) return 'off'
      return r.ok ? ((await r.json()) as { updatedAt: number }).updatedAt : null
    } catch {
      return null
    }
  },
  async erase() {
    await siteFetch('/api/auth/apercu', { method: 'POST', body: JSON.stringify({ enabled: false }) })
  }
})

/** Au démarrage : après chaque synchro, la copie part vers le compte si l'élève l'a activé. */
export function startApercu(): void {
  apercu.start()
}

/** L'élève vient d'activer l'aperçu dans la page : on envoie sans attendre. */
export const pushApercu = (): ReturnType<typeof apercu.push> => apercu.push(true)
