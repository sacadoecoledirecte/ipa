// Erreurs de pawnote → messages en français (et codes compris par le reste de Sacado).

import { EdError } from '../ed/client'

/** Code « session expirée » (comme EcoleDirecte) : la session se reconnecte toute seule. */
export const SESSION_EXPIRED = 525

export function pronoteError(e: unknown): unknown {
  if (e instanceof EdError) return e
  const name = (e as Error | undefined)?.name ?? ''
  const msg = (e as Error | undefined)?.message ?? String(e)
  switch (name) {
    case 'SessionExpiredError':
      return new EdError('Ta session Pronote a expiré.', SESSION_EXPIRED)
    case 'BadCredentialsError':
      return new EdError('Identifiant ou mot de passe incorrect.', 505)
    case 'AccountDisabledError':
      return new EdError('Ce compte Pronote est désactivé.', 516)
    case 'AccessDeniedError':
      return new EdError('Pronote refuse l’accès (compte ou espace non autorisé).', 403)
    case 'AuthenticateError':
      return new EdError(`Pronote a refusé la connexion : ${msg}`, 401)
    case 'RateLimitedError':
      return new EdError('Pronote limite le nombre de demandes : réessaie dans quelques minutes.', 429)
    case 'BusyPageError':
      return new EdError('Pronote est très sollicité en ce moment : réessaie dans un instant.', 503)
    case 'SuspendedIPError':
      return new EdError('Pronote a suspendu provisoirement cette connexion (trop d’essais). Réessaie plus tard.', 423)
    case 'PageUnavailableError':
      return new EdError('L’espace Pronote de l’établissement ne répond pas (adresse incorrecte ou site en maintenance).', 503)
    case 'ServerSideError':
      return new EdError(`Pronote a renvoyé une erreur${msg && msg !== 'ServerSideError' ? ` : ${msg}` : ''}.`, 500)
    case 'DiscussionActionError':
      return new EdError('Pronote ne permet pas de répondre à cette discussion.', 403)
    case 'UnreachableError':
      return new EdError('Réponse de Pronote inattendue (version pas encore prise en charge par Sacado).', 500)
    default:
      return e
  }
}

export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    throw pronoteError(e)
  }
}
