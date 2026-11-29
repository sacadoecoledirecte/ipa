// Ce que le « cœur » de Sacado attend de la plateforme sur laquelle il tourne.
//
// Le même code (connexion EcoleDirecte, cache, synchro, IA…) fonctionne :
//  - dans l'appli Windows (processus principal Electron, src/main/platform.ts) ;
//  - dans un navigateur ou dans l'appli Android (src/web/platform.ts).
// Seules ces quelques briques changent : requêtes HTTP, stockage, notifications, fichiers.

import type { PlatformKind } from '../shared/types'

export type { PlatformKind }

export interface HttpRequest {
  url: string
  method: 'GET' | 'POST' | 'DELETE'
  headers?: Record<string, string>
  body?: string
  /** Réponse binaire attendue (fichier, image) : elle arrive dans `bytes`. */
  binary?: boolean
  timeoutMs?: number
  /** « manual » : une redirection est renvoyée telle quelle au lieu d'être suivie (Pronote). */
  redirect?: 'follow' | 'manual'
}

export interface HttpResponse {
  status: number
  /** En-têtes de la réponse, noms en minuscules. */
  headers: Record<string, string>
  /** Valeurs brutes des en-têtes Set-Cookie. */
  setCookies: string[]
  /** Corps en texte (toujours rempli, sauf pour une réponse binaire). */
  text: string
  /** Corps binaire, si `binary` était demandé. */
  bytes?: Uint8Array
}

/** Stockage de fichiers texte (JSON) propres à l'appli. */
export interface Persistence {
  read(name: string): Promise<string | null>
  write(name: string, content: string): Promise<void>
  remove(name: string): Promise<void>
  /** Écriture immédiate, utilisée juste avant de quitter (si la plateforme le permet). */
  writeNow?(name: string, content: string): void
}

/** Stockage chiffré (identifiants, clé API). */
export interface SecretStore {
  available(): boolean
  read(name: string): Promise<string | null>
  write(name: string, value: string): Promise<void>
  remove(name: string): Promise<void>
}

export interface PickedFile {
  name: string
  mime: string
  bytes: Uint8Array
  /** Taille réelle (un fichier trop lourd n'est pas lu : bytes est alors vide). */
  size?: number
}

export interface OllamaRequest {
  method: 'GET' | 'POST' | 'DELETE'
  path: string
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
}

/** Accès à Ollama (IA locale). Les erreurs sont converties par classifyOllama / ollamaOffline. */
export interface OllamaTransport {
  request<T>(o: OllamaRequest): Promise<T>
  /** Flux NDJSON : une ligne JSON par événement. */
  stream(o: OllamaRequest, onEvent: (e: Record<string, unknown>) => void): Promise<void>
}

export interface Platform {
  kind: PlatformKind
  /** User-Agent à annoncer (ignoré quand la plateforme ne permet pas de le choisir). */
  userAgent: string
  /** Les cookies sont gérés par la plateforme (Android) : ne pas envoyer d'en-tête Cookie. */
  nativeCookies?: boolean
  http(req: HttpRequest): Promise<HttpResponse>
  persist: Persistence
  secrets: SecretStore
  log(line: string): void
  /** Mémorise la forme des réponses (développement uniquement). */
  recordShape?(endpoint: string, data: unknown): void
  notify(title: string, body: string, onClick: () => void): void
  /** Enregistre un fichier téléchargé et l'ouvre. Renvoie son emplacement (ou son nom). */
  saveFile(name: string, bytes: Uint8Array, mime: string): Promise<string>
  /** Réduit une image pour l'IA ; null si le format n'est pas lisible. */
  prepareImage(bytes: Uint8Array, mime: string): Promise<{ bytes: Uint8Array; mime: string } | null>
  pdfToText(bytes: Uint8Array): Promise<string>
  ollama: OllamaTransport
  /**
   * Cookies gardés par le système pour une adresse (Android : ils ne passent pas par le cœur, voir
   * nativeCookies), au format d'un en-tête Cookie.
   */
  cookieHeader?(url: string): Promise<string | undefined>
  /**
   * Android (nativeCookies) : remplace les cookies gardés par le système pour une adresse par ceux d'un
   * en-tête Cookie (undefined : aucun). Pronote en a besoin pour la reconnexion par jeton.
   */
  setCookies?(origin: string, cookieHeader: string | undefined): Promise<void>
  /** Adresse du serveur de partage (par défaut, le site de Sacado). */
  cloudUrl?: string
  /** Connexion Pronote par l'ENT dans une fenêtre (appli Windows) : renvoie l'identifiant et le jeton obtenus. */
  pronoteEntLogin?(instanceUrl: string, deviceUUID: string): Promise<{ username: string; token: string } | null>
}

let current: Platform | null = null

export function setPlatform(p: Platform): void {
  current = p
}

export function platform(): Platform {
  if (!current) throw new Error('Plateforme non initialisée')
  return current
}

export function log(line: string): void {
  try {
    current?.log(line)
  } catch {
    /* le journal ne doit jamais faire planter l'appli */
  }
}
