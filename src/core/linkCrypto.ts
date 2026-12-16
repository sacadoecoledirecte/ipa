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

/** gzip (CompressionStream : navigateurs récents, Safari 16.4+, Node 18+). */
async function gzip(bytes: Uint8Array<ArrayBuffer>, way: 'pack' | 'unpack'): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(way === 'pack' ? new CompressionStream('gzip') : new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Le navigateur sait-il décompresser (unsealPacked) ? */
export function canUnpack(): boolean {
  return typeof DecompressionStream === 'function'
}

/** Comme seal, mais compressé avant d'être chiffré (gros contenus : aperçu EcoleDirecte). Même format « iv.données ». */
export async function sealPacked(k: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const packed = await gzip(new TextEncoder().encode(JSON.stringify(value)), 'pack')
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(k), packed)
  return `${b64(iv)}.${b64(new Uint8Array(data))}`
}

/** Déchiffre un texte de sealPacked ; null si la clé n'est pas la bonne ou le texte abîmé. */
export async function unsealPacked<T>(k: string, text: string): Promise<T | null> {
  try {
    const [iv, data] = text.split('.')
    if (!iv || !data) return null
    const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aes(k), unb64(data))
    const plain = await gzip(new Uint8Array(packed), 'unpack')
    return JSON.parse(new TextDecoder().decode(plain)) as T
  } catch {
    return null
  }
}
