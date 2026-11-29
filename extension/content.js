// Extension Sacado — script de contenu, sur le site de Sacado seulement (voir manifest.json).
//
// 1. Signale sa présence au site : <html data-sacado-extension="<version>">, posé avant les scripts du site.
// 2. Relaie les demandes du site (window.postMessage) à l'arrière-plan de l'extension, qui contacte
//    EcoleDirecte depuis le navigateur, puis renvoie la réponse au site.
// Seules les adresses d'EcoleDirecte sont acceptées (vérifié aussi par background.js).

;(() => {
  const ext = globalThis.browser ?? globalThis.chrome
  const CHANNEL = 'sacado-ext'
  const ALLOWED = /^https:\/\/(api|doc\d*)\.ecoledirecte\.com\//i

  document.documentElement.dataset.sacadoExtension = ext.runtime.getManifest().version

  const reply = (id, res) => window.postMessage({ channel: CHANNEL, dir: 'from-ext', id, res }, location.origin)

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return
    const data = event.data
    if (!data || data.channel !== CHANNEL || data.dir !== 'to-ext' || typeof data.id !== 'number') return
    const req = data.req
    if (!req || typeof req.url !== 'string' || !ALLOWED.test(req.url)) {
      reply(data.id, { error: 'Adresse non autorisée par l’extension.' })
      return
    }
    let sent
    try {
      sent = ext.runtime.sendMessage({ type: 'sacado-http', req })
    } catch (e) {
      // Extension mise à jour ou désactivée depuis l'ouverture de la page.
      reply(data.id, { error: 'Extension rechargée : actualise la page.' })
      return
    }
    Promise.resolve(sent).then(
      (res) => reply(data.id, res ?? { error: 'Pas de réponse de l’extension.' }),
      (e) => reply(data.id, { error: String((e && e.message) || e) })
    )
  })
})()
