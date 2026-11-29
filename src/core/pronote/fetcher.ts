// Requêtes de pawnote (librairie Pronote) envoyées par la plateforme de Sacado, comme pour EcoleDirecte :
// fetch de Node dans l'appli Windows, requêtes natives sur Android, relais du site (server/proxy.mjs)
// dans un navigateur (Pronote refuse les appels venant d'un autre site : CORS).
//
// Correctif Pronote 2026 : la page de démarrage s'écrit maintenant « Start ({…});} catch » (avec un
// point-virgule) ; pawnote 1.6.2 cherchait « Start ({…})} catch » et croyait que la page n'existait pas.
// Le fork Pawnote-LTS 1.6.4 (installé sous le nom « pawnote ») la lit lui-même ; on remet quand même
// l'ancienne forme, en filet de sécurité.

import type { createSessionHandle } from 'pawnote'
import { EdError } from '../ed/client'
import { log, platform } from '../platform'

export type Fetcher = NonNullable<Parameters<typeof createSessionHandle>[0]>
type FetchRequest = Parameters<Fetcher>[0]

const TIMEOUT_MS = 30_000

function headerRecord(h: FetchRequest['headers']): Record<string, string> {
  if (!h) return {}
  if (typeof Headers !== 'undefined' && h instanceof Headers) {
    const out: Record<string, string> = {}
    h.forEach((v, k) => {
      out[k] = v
    })
    return out
  }
  return { ...(h as Record<string, string>) }
}

/** « Start ({…});} catch » (Pronote 2026) → « Start ({…})} catch » (forme lue par pawnote). */
export function fixStartPage(html: string): string {
  return html.replace(/Start\s*\((\{[^)]*?\})\)\s*;\s*\}\s*catch/, 'Start ($1)} catch')
}

/** Libellé court pour le journal (sans identifiants ni numéro de session). */
function label(url: URL, method: string): string {
  const path = url.pathname.replace(/\/appelfonction\/.*$/, '/appelfonction/…')
  return `${method} ${url.hostname}${path}`
}

export function pronoteFetcher(): Fetcher {
  return async (req) => {
    const method = req.method ?? 'GET'
    const headers = headerRecord(req.headers)
    const p = platform()
    // Android : les cookies passent par le téléphone ; on y dépose exactement ceux que pawnote envoie
    // (« appliMobile=1 » pour la reconnexion par jeton), sinon ceux du téléphone les remplaceraient.
    if (p.nativeCookies && p.setCookies) {
      const cookie = Object.entries(headers).find(([k]) => k.toLowerCase() === 'cookie')?.[1]
      await p.setCookies(req.url.origin, cookie).catch(() => undefined)
    }
    let res
    try {
      res = await p.http({
        url: req.url.toString(),
        method,
        headers,
        body: req.content,
        redirect: req.redirect ?? 'follow',
        timeoutMs: TIMEOUT_MS
      })
    } catch (e) {
      log(`${label(req.url, method)} → échec réseau : ${(e as Error).message}`)
      throw new EdError(
        (e as Error)?.name === 'TimeoutError' ? 'Pronote met trop de temps à répondre.' : 'Impossible de joindre Pronote. Vérifie ta connexion internet.',
        0
      )
    }
    log(`${label(req.url, method)} → HTTP ${res.status} (${res.text.length} o)`)
    if (res.status === 403 && res.headers['x-sacado-proxy'] === 'error') {
      throw new EdError("Le relais du site n'accepte pas cette adresse Pronote. Vérifie l'adresse de ton établissement.", 403)
    }
    const content = /\/mobile\.\w+\.html$/i.test(req.url.pathname) ? fixStartPage(res.text) : res.text
    return { status: res.status, content, headers: res.headers }
  }
}
