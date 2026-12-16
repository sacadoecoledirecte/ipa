// Site (avec l'extension) et applis mobiles : l'aperçu EcoleDirecte part vers le compte Sacado après chaque
// synchro (core/apercu.ts), avec la clé de l'école liée au compte gardée dans la page (web/schoolLinkKey.ts).

import { Capacitor } from '@capacitor/core'
import { createApercuSender } from '../core/apercu'
import type { ApercuSource } from '../shared/apercu'
import { extensionVersion } from './extension'
import { readLinkKey } from './schoolLinkKey'
import { siteRequest } from './siteHttp'

function source(): ApercuSource {
  if (Capacitor.isNativePlatform()) return Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'
  return extensionVersion() ? 'extension' : 'web'
}

const sender = createApercuSender({
  readKey: readLinkKey,
  source,
  async status() {
    try {
      const r = await siteRequest<{ enabled: boolean; updatedAt: number }>('/api/auth/apercu?meta=1', { timeoutMs: 8000 })
      if (r.status === 401) return 'out'
      return r.ok ? r.data : null
    } catch {
      return null
    }
  },
  async send(body, from) {
    try {
      const r = await siteRequest<{ updatedAt: number }>('/api/auth/apercu', { body: { body, source: from } })
      if (r.status === 409) return 'off'
      return r.ok ? r.data.updatedAt : null
    } catch {
      return null
    }
  },
  async erase() {
    await siteRequest('/api/auth/apercu', { body: { enabled: false } })
  }
})

/** Au démarrage du cœur. */
export function startApercu(): void {
  sender.start()
}

export const pushApercu = sender.push
