// Service worker du site Sacado (modèle : VERSION et PRECACHE, ci-dessous, sont remplis au build
// par vite.web.config.ts).
// - l'interface est gardée en cache pour s'ouvrir même sans réseau ;
// - les requêtes vers /proxy (EcoleDirecte) ne sont jamais mises en cache ;
// - un clic sur une notification ramène l'appli au premier plan.

const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('/proxy')) return

  // Page (n'importe quelle adresse : /notes, /devoirs…) : le réseau d'abord (toujours la dernière
  // version), sinon l'appli en cache, qui affiche elle-même la bonne page.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match(new URL('./', self.registration.scope).toString()).then((r) => r ?? Response.error()))
    )
    return
  }

  // Fichiers de l'appli (noms uniques à chaque version) : le cache d'abord.
  event.respondWith(
    caches.match(request).then(
      (hit) =>
        hit ??
        fetch(request).then((res) => {
          if (res.ok && url.pathname.includes('/assets/')) {
            const copy = res.clone()
            void caches.open(VERSION).then((c) => c.put(request, copy))
          }
          return res
        })
    )
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const tag = event.notification.data?.tag
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const client = list[0]
      if (client) {
        client.postMessage({ type: 'notification-click', tag })
        return client.focus()
      }
      return self.clients.openWindow('./')
    })
  )
})
