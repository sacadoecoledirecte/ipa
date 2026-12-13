// Chiffrement de la connexion à l'école gardée avec le compte Sacado (AES-GCM 256, voir web/schoolLinkKey.ts).
// Sans dépendance au navigateur : utilisé par la page (site, applis mobiles) et par l'appli Windows (processus principal).

export interface LinkKey {
  /** Clé AES (32 octets, base64url). */
  k: string
  /** Date (serveur) de la dernière version reçue ou envoyée. */
  at: number
}

export const b64 = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

export function unb64(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function aes(k: string): ReturnType<typeof crypto.subtle.importKey> {
  return crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** Chiffre (texte « iv.données », en base64url). */
export async function seal(k: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(k), new TextEncoder().encode(JSON.stringify(value)))
  return `${b64(iv)}.${b64(new Uint8Array(data))}`
}

/** Déchiffre ; null si la clé n'est pas la bonne (mot de passe changé ailleurs) ou le texte abîmé. */
export async function unseal<T>(k: string, text: string): Promise<T | null> {
  try {
    const [iv, data] = text.split('.')
    if (!iv || !data) return null
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aes(k), unb64(data))
    return JSON.parse(new TextDecoder().decode(plain)) as T
  } catch {
    return null
  }
}
