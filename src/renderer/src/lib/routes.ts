// Adresse de chaque page : sur le site, l'adresse suit la page (ed-sacado.com/notes/vie-scolaire) et
// un rechargement reste sur la même page. Dans l'appli Windows (fichier local), c'est le « # » de
// l'adresse qui la retient (#/notes) ; sur Android, la même adresse que le site.
//
//   /                        Accueil
//   /devoirs                 Devoirs à faire          /devoirs/site-du-prof   Site de M. Didrit
//   /revisions               Réviser                  /emploi-du-temps        Emploi du temps
//   /notes                   Notes                    /notes/vie-scolaire     Vie scolaire
//   /messages                Messages                 /parametres[/rubrique]  Paramètres
//   /cloud(?folder=…|?doc=…|?item=…)                  Cloud (dossier, révision, révision d'un dossier)
//
// Aperçu EcoleDirecte en lecture seule (site) : /apercu, /apercu/devoirs, /apercu/notes…

import type { Page } from '../../../shared/types'
import { portalEnabled } from '../portal/site'

/** Aperçu EcoleDirecte en lecture seule (site) : les mêmes pages, sous /apercu (/apercu/notes…). */
const BASE = typeof __WEB__ !== 'undefined' && __WEB__ && /^\/apercu(?:\/|$)/.test(location.pathname) ? '/apercu' : ''

const PATHS: Record<Page, string> = {
  // Sur le site, « / » est le portail de révision : l'accueil de l'appli EcoleDirecte / Pronote est à /ecole.
  accueil: BASE || (portalEnabled() ? '/ecole' : '/'),
  devoirs: `${BASE}/devoirs`,
  site: `${BASE}/devoirs/site-du-prof`,
  revisions: `${BASE}/revisions`,
  edt: `${BASE}/emploi-du-temps`,
  notes: `${BASE}/notes`,
  viescolaire: `${BASE}/notes/vie-scolaire`,
  messages: `${BASE}/messages`,
  cloud: `${BASE}/cloud`,
  parametres: `${BASE}/parametres`
}

/** Paramètre écrit dans le chemin plutôt qu'après le « ? » (/parametres/alertes). */
const PATH_PARAM: Partial<Record<Page, string>> = { parametres: 'section' }

/**
 * Paramètres d'une action ponctuelle (ouvrir l'écriture d'un message, une nouvelle tâche, l'export) :
 * pas dans l'adresse, sinon un rechargement la relancerait.
 */
const ONE_SHOT = new Set(['compose', 'newTask', 'export'])

/** Réglages de démonstration (npm run dev:ui) : jamais pris pour des paramètres de page. */
const DEV_FLAGS = new Set(['login', 'ia', 'platform', 'gemini', 'claude', 'partage', 'nocloud', 'appareil', 'page'])

/** Le « # » sert d'adresse quand la page est un fichier local (appli Windows installée). */
function useHash(): boolean {
  return location.protocol === 'file:'
}

export function pageUrl(page: Page, params: Record<string, string> = {}): string {
  let path = PATHS[page]
  const query = new URLSearchParams()
  const sub = PATH_PARAM[page]
  for (const [k, v] of Object.entries(params)) {
    if (!v || ONE_SHOT.has(k)) continue
    if (k === sub) path += `/${encodeURIComponent(v)}`
    else query.set(k, v)
  }
  const q = query.toString()
  const url = `${path}${q ? `?${q}` : ''}`
  return useHash() ? `${location.pathname}${location.search}#${url}` : url
}

/** Page et paramètres d'après l'adresse actuelle (ou les raccourcis de l'appli installée : « ?page=devoirs »). */
export function readLocation(): { page: Page; params: Record<string, string> } {
  const hashRoute = location.hash.startsWith('#/') ? location.hash.slice(1) : null
  const url = new URL(hashRoute ?? `${location.pathname}${location.search}`, 'https://x')
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const params: Record<string, string> = {}
  for (const [k, v] of url.searchParams) if (!DEV_FLAGS.has(k)) params[k] = v

  // Ancien raccourci du site installé (« ?page=devoirs »).
  const legacy = new URLSearchParams(location.search).get('page') as Page | null
  if (legacy && legacy in PATHS) return { page: legacy, params }

  for (const [page, base] of Object.entries(PATHS) as Array<[Page, string]>) {
    if (path === base) return { page, params }
  }
  for (const [page, sub] of Object.entries(PATH_PARAM) as Array<[Page, string]>) {
    const base = PATHS[page]
    if (path.startsWith(`${base}/`)) return { page, params: { ...params, [sub]: decodeURIComponent(path.slice(base.length + 1)) } }
  }
  return { page: 'accueil', params: {} }
}
