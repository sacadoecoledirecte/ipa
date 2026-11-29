// Sacado en ligne sur Cloudflare (gratuit) : les fichiers du site (dist-web), le relais /proxy,
// et l'API de partage des révisions /api (base D1, ménage automatique toutes les heures).
// Déploiement : npm run web:deploy (voir le README).

import { handleApi, purge } from './api.mjs'
import { handleProxy } from './proxy.mjs'

export default {
  /**
   * @param {Request} request
   * @param {{ ASSETS: { fetch(r: Request): Promise<Response> }, EXTRA_ORIGINS?: string, DB?: unknown }} env
   */
  async fetch(request, env) {
    const url = new URL(request.url)
    // Une seule adresse (les données du site sont rangées par adresse dans le navigateur) : www → sans www.
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4)
      return Response.redirect(url.toString(), 301)
    }
    if (url.pathname === '/proxy') {
      const extraOrigins = (env.EXTRA_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
      return handleProxy(request, { extraOrigins })
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return handleApi(request, /** @type {any} */ (env))
    return env.ASSETS.fetch(request)
  },

  /**
   * Suppression des révisions arrivées à échéance (3 jours après le contrôle, ou 1 semaine).
   * @param {unknown} _event @param {any} env @param {{ waitUntil(p: Promise<unknown>): void }} ctx
   */
  scheduled(_event, env, ctx) {
    ctx.waitUntil(purge(env))
  }
}
