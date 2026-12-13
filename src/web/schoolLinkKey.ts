// Connexion EcoleDirecte / Pronote reliée au compte Sacado (site seulement) : la clé et le chiffrement.
//
// La connexion à l'école (identifiant et mot de passe EcoleDirecte, ou jeton Pronote) est chiffrée DANS LA PAGE
// (AES-GCM 256) avant d'être gardée sur le serveur, avec une clé tirée du mot de passe Sacado :
// PBKDF2-SHA256, 300 000 tours, sel « sacado-ecole:<adresse> ». C'est une autre clé que celle envoyée pour se
// connecter (sel « sacado-compte:… ») : le serveur ne la connaît pas et ne peut pas lire ce qu'il garde.
// Sur chaque appareil, la clé est calculée à la connexion au compte Sacado et gardée ici jusqu'à la déconnexion.
// Ce module ne charge pas le cœur de Sacado : le portail s'en sert dès la connexion au compte.

import { b64, seal, unseal, type LinkKey } from '../core/linkCrypto'
import { siteRequest } from './siteHttp'

const KEY = 'sacado:lien-ecole'

export type { LinkKey }
export { seal, unseal }

export function readLinkKey(): LinkKey | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as LinkKey | null
    return v && typeof v.k === 'string' ? v : null
  } catch {
    return null
  }
}

let desktopSync: Promise<unknown> = Promise.resolve()

/** Appli Windows : la dernière clé transmise au processus principal a été prise en compte. */
export function desktopKeySynced(): Promise<unknown> {
  return desktopSync
}

export function writeLinkKey(v: LinkKey | null): void {
  // Appli Windows : c'est le processus principal qui garde la connexion à l'école ; il reçoit la clé.
  const ed = (window as { ed?: { schoolLink?: { setKey(v: LinkKey | null): Promise<unknown> } } }).ed
  if (ed?.schoolLink) desktopSync = ed.schoolLink.setKey(v).catch(() => undefined)
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v))
    else localStorage.removeItem(KEY)
  } catch {
    /* stockage indisponible : pas de lien entre appareils */
  }
}

/** La clé de chiffrement de l'école, tirée du mot de passe Sacado. */
export async function deriveLinkKey(email: string, password: string): Promise<string> {
  const enc = new TextEncoder()
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`sacado-ecole:${email.trim().toLowerCase()}`), iterations: 300_000 },
    base,
    256
  )
  return b64(new Uint8Array(bits))
}

/** Ce que le serveur garde pour ce compte (texte chiffré), ou null. */
export async function fetchLinked(timeoutMs = 5000): Promise<{ body: string | null; updatedAt: number } | 'out' | null> {
  try {
    const r = await siteRequest<{ body: string | null; updatedAt: number }>('/api/auth/ecole', { timeoutMs })
    if (r.status === 401) return 'out'
    return r.ok ? r.data : null
  } catch {
    return null
  }
}

/** Envoie la connexion chiffrée (ou null pour délier l'école du compte). */
export async function sendLinked(body: string | null): Promise<number | null> {
  try {
    const r = await siteRequest<{ updatedAt: number }>('/api/auth/ecole', { body: { body } })
    return r.ok ? r.data.updatedAt : null
  } catch {
    return null
  }
}
