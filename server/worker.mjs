// Sacado en ligne sur Cloudflare (gratuit) : les fichiers du site (dist-web), le relais /proxy,
// et l'API de partage des révisions /api (base D1, ménage automatique toutes les heures).
// Les fiches de la bibliothèque ne sont servies qu'aux élèves connectés à leur compte Sacado.
// Déploiement : npm run web:deploy (voir le README).

import { sessionUser } from './accounts.mjs'
import { handleApi, purge } from './api.mjs'
import { json } from './common.mjs'
import { serveLibrary } from './contenu.mjs'
import { handleProxy } from './proxy.mjs'

/** Une fiche : /bibliotheque/<niveau>/<matiere>/<chapitre>.json (le catalogue index.json et les _matiere.json restent publics). */
const FICHE_PATH = /^\/bibliotheque\/[^/]+\/[^/]+\/[^/_][^/]*\.json$/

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
    if (FICHE_PATH.test(url.pathname)) {
      const user = env.DB ? await sessionUser(/** @type {any} */ (env.DB), request, Date.now()) : null
      if (!user) return json(401, { error: 'Connecte-toi à ton compte Sacado pour lire cette fiche.', reason: 'login' })
      // Fiche modifiée (ou ajoutée, supprimée) en ligne par un administrateur : server/contenu.mjs.
      const edited = await serveLibrary(request, env, url)
      if (edited) return edited
      const res = await env.ASSETS.fetch(request)
      const out = new Response(res.body, res)
      out.headers.set('cache-control', 'private, no-cache')
      return out
    }
    // Index de la bibliothèque et fiches de matière, avec les modifications faites en ligne.
    if (url.pathname.startsWith('/bibliotheque/')) {
      const edited = await serveLibrary(request, env, url)
      if (edited) return edited
    }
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
