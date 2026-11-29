// Sacado Cloud avec Pronote : vérifier qu'un appareil est bien connecté à un compte Pronote.
//
// L'appareil envoie son dernier jeton Pronote (celui qui remplace le mot de passe, valable pour cet
// appareil seulement). Le serveur se connecte une fois à Pronote avec ce jeton (librairie pawnote) :
// si Pronote accepte, c'est bien ce compte. Pronote renvoie alors un nouveau jeton, rendu à l'appareil
// (l'ancien ne sert plus). Rien n'est gardé : ni jeton, ni nom, ni identifiant — seulement une
// empreinte « établissement + identifiant », comme pour EcoleDirecte.

import * as pronote from 'pawnote'
import { ApiError, clip } from './common.mjs'
import { allowedTarget } from './proxy.mjs'

/** Même correctif que dans l'appli (src/core/pronote/fetcher.ts) : page de démarrage de Pronote 2026. */
function fixStartPage(html) {
  return html.replace(/Start\s*\((\{[^)]*?\})\)\s*;\s*\}\s*catch/, 'Start ($1)} catch')
}

/** Requêtes de pawnote : seulement vers des espaces Pronote, sans suivre de redirection. */
async function fetcher(req) {
  const target = new URL(req.url.href)
  if (!allowedTarget(target)) throw new ApiError(400, 'Adresse Pronote non autorisée.')
  const headers = req.headers instanceof Headers ? Object.fromEntries(req.headers) : { ...(req.headers ?? {}) }
  const res = await fetch(target.toString(), { method: req.method ?? 'GET', headers, body: req.content, redirect: 'manual' })
  let content = await res.text()
  if (/\/mobile\.\w+\.html$/i.test(target.pathname)) content = fixStartPage(content)
  return { status: res.status, content, headers: res.headers }
}

/**
 * @param {Record<string, any>} body
 * @returns {Promise<{ user: string, token: string, navigatorIdentifier: string }>} user : « hôte|identifiant »
 */
export async function verifyPronote(body) {
  const url = clip(body.url, 400)
  const username = clip(body.username, 200)
  const token = clip(body.token, 4000)
  const deviceUUID = clip(body.deviceUUID, 200)
  const navigatorIdentifier = clip(body.navigatorIdentifier, 500) || undefined
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    parsed = null
  }
  if (!parsed || !allowedTarget(parsed) || !username || !token || !deviceUUID) {
    throw new ApiError(400, 'Connexion Pronote manquante : reconnecte-toi.')
  }
  const handle = pronote.createSessionHandle(fetcher)
  let refresh
  try {
    refresh = await pronote.loginToken(handle, { url, kind: pronote.AccountKind.STUDENT, username, token, deviceUUID, navigatorIdentifier })
  } catch (e) {
    if (e instanceof ApiError) throw e
    const name = /** @type {Error} */ (e)?.name ?? ''
    if (name === 'BadCredentialsError' || name === 'AuthenticateError') {
      throw new ApiError(401, 'Pronote n’a pas confirmé ton compte : reconnecte-toi à Sacado, puis réessaie.', { reason: 'pronote' })
    }
    if (name === 'SecurityError') throw new ApiError(401, 'Pronote demande une vérification de sécurité : reconnecte-toi à Sacado.', { reason: 'pronote' })
    throw new ApiError(502, `Pronote ne répond pas correctement (${name || 'erreur'}) : réessaie dans un moment.`)
  }
  if (refresh.kind !== pronote.AccountKind.STUDENT) throw new ApiError(403, 'Sacado Cloud est réservé aux comptes élèves.')
  const host = new URL(refresh.url).hostname.toLowerCase()
  return { user: `${host}|${String(refresh.username).toLowerCase()}`, token: refresh.token, navigatorIdentifier: refresh.navigatorIdentifier }
}
