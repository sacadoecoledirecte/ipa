// Le portail de révision existe sur le site (ed-sacado.com, et le serveur de développement) et dans les applis
// Android, iPhone et Windows, qui s'ouvrent dessus comme le site.

import { isNativeApp } from '../../../web/siteHttp'

/** Les adresses du portail (le reste du site est l'appli EcoleDirecte / Pronote, à partir de /ecole). */
export const PORTAL_PATH = /^\/(?:$|fiches(?:\/|$)|reviser\/|apercu(?:\/|$)|admin(?:\/|$)|exercices(?:\/|$)|(?:ma-methode|connexion|inscription|mot-de-passe-oublie|compte(?:\/[a-z-]+)?|confidentialite)\/?$)/

/** Vrai sur le site web, dans les applis mobiles et dans l'appli Windows installée (servie à app://sacado/). */
export function portalEnabled(): boolean {
  // Appli Windows : comptes et fiches passent par le processus principal (main/site.ts) ; pas en développement.
  if (!__WEB__) return location.protocol === 'app:'
  // Applis mobiles (https://localhost, capacitor://) : comptes et fiches viennent d'ed-sacado.com (web/siteHttp.ts).
  if (isNativeApp()) return true
  const { protocol, hostname } = location
  return protocol === 'http:' || (protocol === 'https:' && hostname !== 'localhost')
}
