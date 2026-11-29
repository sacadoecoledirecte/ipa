// Depuis novembre 2026, EcoleDirecte refuse les requêtes qui passent par un relais, comme celui du site
// de Sacado (HTTP 403 « Acces par relais non autorise : utilisez le site ou l application officielle »).
// Les applis Windows et Android parlent directement à EcoleDirecte depuis l'appareil : elles ne sont pas
// concernées. Message partagé par le cœur (qui le lève) et l'écran de connexion (qui propose l'appli).

export const RELAY_BLOCKED = 4030

export const RELAY_BLOCKED_MESSAGE =
  'EcoleDirecte n’accepte plus les connexions qui passent par le serveur du site. Pour ouvrir ton EcoleDirecte, ' +
  'installe l’extension Sacado sur ton navigateur, ou l’appli Sacado sur ton téléphone ou ton PC : elles se ' +
  'connectent directement depuis ton appareil.'

export function isRelayBlockedMessage(message: string | null | undefined): boolean {
  return !!message && message.startsWith(RELAY_BLOCKED_MESSAGE.slice(0, 60))
}
