// Aperçu EcoleDirecte dans le portail (voir shared/apercu.ts) : l'interrupteur « Voir mes notes sur mes autres
// appareils » (Mon compte → EcoleDirecte · Pronote), l'état gardé sur l'appareil pour afficher le sélecteur
// (activé ? quand ? d'où ? : jamais le contenu), et la lecture de la copie, déchiffrée ici avec la clé de
// l'école liée au compte (web/schoolLinkKey.ts), affichée par l'interface de l'appli (apercuApi.ts).
// Ne charge pas le cœur de Sacado.

import { useSyncExternalStore } from 'react'
import { APERCU_SOURCES, type Apercu, type ApercuSource } from '../../../shared/apercu'
import { canUnpack, sealPacked, unsealPacked } from '../../../core/linkCrypto'
import { readLinkKey } from '../../../web/schoolLinkKey'
import { siteRequest } from '../../../web/siteHttp'

export interface ApercuMeta {
  enabled: boolean
  /** Date de la synchro qui a produit la copie (0 : pas encore de copie). */
  updatedAt: number
  source: ApercuSource | null
  size: number
}

const KEY = 'sacado:apercu'
/** Thème et couleurs choisis dans l'aperçu sur cet appareil (apercuApi.ts). */
export const APERCU_SETTINGS_KEY = 'sacado:apercu-reglages'

function clean(v: Partial<ApercuMeta> | null | undefined): ApercuMeta | null {
  if (!v || typeof v.enabled !== 'boolean') return null
  return {
    enabled: v.enabled,
    updatedAt: Number(v.updatedAt) || 0,
    source: APERCU_SOURCES.includes(v.source as ApercuSource) ? (v.source as ApercuSource) : null,
    size: Number(v.size) || 0
  }
}

function read(): ApercuMeta | null {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? 'null') as ApercuMeta | null)
  } catch {
    return null
  }
}

let meta: ApercuMeta | null = read()
const listeners = new Set<() => void>()

function set(m: ApercuMeta | null): void {
  meta = m
  try {
    if (m) localStorage.setItem(KEY, JSON.stringify(m))
    else localStorage.removeItem(KEY)
  } catch {
    /* stockage indisponible : l'état est redemandé à chaque ouverture */
  }
  for (const l of listeners) l()
}

/** L'état connu de l'aperçu (null : pas connecté au compte, ou jamais demandé). */
export function useApercuMeta(): ApercuMeta | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => meta
  )
}

/** Y a-t-il une copie à montrer ? */
export function apercuReady(m: ApercuMeta | null): boolean {
  return !!m?.enabled && m.updatedAt > 0
}

/** Redemande l'état au serveur (à l'ouverture du portail, après la connexion au compte). */
export async function refreshApercu(): Promise<ApercuMeta | null> {
  if (!readLinkKey()) {
    set(null)
    return null
  }
  try {
    const r = await siteRequest<ApercuMeta>('/api/auth/apercu?meta=1', { timeoutMs: 8000 })
    if (r.status === 401) set(null)
    else if (r.ok) set(clean(r.data))
  } catch {
    /* hors ligne : on garde le dernier état connu */
  }
  return meta
}

/** L'interrupteur. Le couper efface la copie gardée sur le serveur. */
export async function setApercuEnabled(on: boolean): Promise<ApercuMeta | null> {
  let r
  try {
    r = await siteRequest<ApercuMeta & { error?: string }>('/api/auth/apercu', { body: { enabled: on } })
  } catch {
    throw new Error('Pas de connexion à internet : réessaie dans un moment.')
  }
  if (!r.ok) throw new Error(r.data.error ?? `Le serveur ne répond pas (${r.status}) : réessaie dans un moment.`)
  set(clean(r.data))
  return meta
}

/** Déconnexion du compte Sacado (ou compte supprimé) : rien ne reste sur l'appareil. */
export function forgetApercu(): void {
  set(null)
  try {
    localStorage.removeItem(APERCU_SETTINGS_KEY)
  } catch {
    /* stockage indisponible */
  }
}

export type ApercuLoad =
  | { ok: true; apercu: Apercu; updatedAt: number }
  | { ok: false; reason: 'login' | 'off' | 'none' | 'key' | 'network' | 'browser' }

/** La copie, déchiffrée sur cet appareil. */
export async function loadApercu(): Promise<ApercuLoad> {
  const link = readLinkKey()
  if (!link) return { ok: false, reason: 'login' }
  if (!canUnpack()) return { ok: false, reason: 'browser' }
  let r
  try {
    r = await siteRequest<ApercuMeta & { body: string | null }>('/api/auth/apercu', { timeoutMs: 15_000 })
  } catch {
    return { ok: false, reason: 'network' }
  }
  if (r.status === 401) {
    set(null)
    return { ok: false, reason: 'login' }
  }
  if (!r.ok) return { ok: false, reason: 'network' }
  set(clean(r.data))
  if (!r.data.enabled) return { ok: false, reason: 'off' }
  if (!r.data.body) return { ok: false, reason: 'none' }
  const apercu = await unsealPacked<Apercu>(link.k, r.data.body)
  // Clé différente : copie chiffrée avec un ancien mot de passe (elle sera remplacée à la prochaine synchro).
  if (!apercu) return { ok: false, reason: 'key' }
  if (apercu.v !== 1 || !apercu.compte) return { ok: false, reason: 'none' }
  return { ok: true, apercu, updatedAt: r.data.updatedAt }
}

/** Dernier échec à l'ouverture de /apercu : le portail l'explique sans redemander la copie. */
let lastFailure: ApercuLoad | null = null

export function setApercuFailure(f: ApercuLoad | null): void {
  lastFailure = f
}

export function takeApercuFailure(): ApercuLoad | null {
  const f = lastFailure
  lastFailure = null
  return f
}

/** Changement de mot de passe : la copie est rechiffrée avec la nouvelle clé (sa date ne change pas). */
export async function reencryptApercu(oldKey: string, newKey: string): Promise<void> {
  try {
    const r = await siteRequest<{ body: string | null; updatedAt: number; source: ApercuSource | null }>('/api/auth/apercu')
    if (!r.ok || !r.data.body) return
    const apercu = await unsealPacked<Apercu>(oldKey, r.data.body)
    if (!apercu) return
    await siteRequest('/api/auth/apercu', {
      body: { body: await sealPacked(newKey, apercu), source: r.data.source ?? apercu.source, at: r.data.updatedAt }
    })
  } catch {
    /* l'appareil qui a EcoleDirecte renverra une copie à sa prochaine synchro */
  }
}
