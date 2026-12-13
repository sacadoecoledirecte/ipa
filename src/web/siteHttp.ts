// Appels au site (comptes Sacado, fiches) depuis le portail, sur le site comme dans les applis mobiles.
// - Site : fetch sur la même adresse, avec le cookie de connexion du navigateur.
// - Applis Android / iPhone (la page est servie par l'appli, https://localhost) : requête native vers
//   ed-sacado.com (CapacitorHttp) ; le cookie de connexion est gardé par le téléphone comme pour EcoleDirecte,
//   et le serveur accepte ces requêtes (sans « Origin » : elles ne viennent pas d'un autre site).
// Ne charge pas le cœur de Sacado.

/** L'adresse du site, pour les applis mobiles. */
export const SITE_URL = 'https://ed-sacado.com'

export function isNativeApp(): boolean {
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  return !!cap?.isNativePlatform?.()
}

export interface SiteResponse<T = unknown> {
  ok: boolean
  status: number
  data: T
}

/** Requête JSON vers le site. Lève une erreur (name 'NetworkError') sans connexion. */
export async function siteRequest<T = unknown>(path: string, o: { body?: unknown; timeoutMs?: number; fresh?: boolean } = {}): Promise<SiteResponse<T>> {
  const method = o.body === undefined ? 'GET' : 'POST'
  const timeout = o.timeoutMs ?? 20_000
  if (isNativeApp()) {
    const { CapacitorHttp } = await import('@capacitor/core')
    let r
    try {
      r = await CapacitorHttp.request({
        url: `${SITE_URL}${path}`,
        method,
        headers: o.body === undefined ? {} : { 'content-type': 'application/json' },
        data: o.body,
        connectTimeout: timeout,
        readTimeout: timeout
      })
    } catch (e) {
      const err = new Error(String((e as Error)?.message ?? e))
      err.name = 'NetworkError'
      throw err
    }
    let data = r.data as unknown
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data)
      } catch {
        data = {}
      }
    }
    return { ok: r.status >= 200 && r.status < 300, status: r.status, data: data as T }
  }
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: o.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      credentials: 'same-origin',
      cache: o.fresh === false ? 'default' : 'no-store',
      signal: AbortSignal.timeout(timeout)
    })
  } catch (e) {
    const err = new Error(String((e as Error)?.message ?? e))
    err.name = 'NetworkError'
    throw err
  }
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as T }
}
