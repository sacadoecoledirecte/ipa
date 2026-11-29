// Client HTTP minimal pour l'API (non officielle) d'EcoleDirecte.
//
// Fonctionnement reproduit à partir du site officiel (www.ecoledirecte.com) :
//  - toutes les requêtes sont des POST vers https://api.ecoledirecte.com/v3/<chemin>.awp?v=<version>,
//    le « vrai » verbe passant dans le paramètre `verbe` ;
//  - le corps est `data=<JSON>` (form-urlencoded), où seuls %, & et + sont échappés dans les chaînes ;
//  - avant chaque connexion, GET login.awp?gtk=1 dépose un cookie GTK, renvoyé dans l'en-tête X-GTK ;
//  - le code métier est dans l'en-tête X-Code (et dans le corps) ; le jeton dans X-Token ;
//  - pendant la double authentification, l'en-tête 2FA-Token doit être renvoyé.
//
// Les requêtes passent par platform().http : fetch de Node dans l'appli Windows, requêtes natives
// sur Android, et un petit relais (server/proxy.ts) dans un navigateur.

import { RELAY_BLOCKED, RELAY_BLOCKED_MESSAGE } from '../../shared/edRelay'
import { log, platform, type HttpRequest, type HttpResponse } from '../platform'
import { bytesToBase64, decodeBase64Text, fromUtf8 } from '../util'

export const API_VERSION = '4.103.1'
const API_BASE = 'https://api.ecoledirecte.com/v3'
const REST_BASE = 'https://api.ecoledirecte.com/restv3/ws'
const SITE = 'https://www.ecoledirecte.com'
const TIMEOUT_MS = 20_000

export class EdError extends Error {
  constructor(
    message: string,
    public readonly code: number
  ) {
    super(message)
    this.name = 'EdError'
  }
}

export interface FaPair {
  cn: string
  cv: string
}

export interface EdResponse<T> {
  code: number
  message: string
  data: T
}

export const CODE_MESSAGES: Record<number, string> = {
  505: 'Identifiant ou mot de passe incorrect.',
  516: 'Ce compte est désactivé.',
  517: "La version de l'API n'est plus acceptée par EcoleDirecte : l'appli doit être mise à jour.",
  520: 'Session expirée.',
  525: 'Session expirée.',
  535: "L'établissement n'est pas disponible pour le moment (maintenance ou vacances).",
  40129: 'Requête mal formée.'
}

/** EcoleDirecte refuse le relais du site (voir shared/edRelay.ts). */
function isRelayBlocked(status: number, message: string | undefined): boolean {
  return status === 403 && /relais/i.test(message ?? '')
}

export function isTokenError(e: unknown): boolean {
  return e instanceof EdError && (e.code === 520 || e.code === 525 || e.code === 401)
}

/** Encode le corps comme le fait le site officiel. */
function encodeBody(payload: unknown): string {
  const json = JSON.stringify(payload ?? {}, (_key, value) =>
    typeof value === 'string'
      ? value.replaceAll('%', '%25').replaceAll('&', '%26').replaceAll('+', '%2B')
      : value
  )
  return `data=${json}`
}

type Params = Record<string, string | number | boolean | undefined>

export class EdClient {
  token = ''
  twoFAToken = ''
  private cookies = new Map<string, string>()

  /** Cookie GTK de la session (pour que le serveur de Sacado Cloud vérifie le compte comme le site officiel). */
  gtk(): string | undefined {
    return this.cookies.get('GTK')
  }

  /**
   * En-têtes exacts d'une requête de cette session (jeton, cookies, navigateur annoncé) : le serveur de
   * Sacado Cloud les réutilise une fois pour demander à EcoleDirecte de confirmer le compte.
   */
  sessionHeaders(): Record<string, string> {
    return this.headers({ 'Content-Type': 'application/x-www-form-urlencoded' })
  }

  /** Oublie tout l'état de session (jetons, cookies). */
  reset(): void {
    this.token = ''
    this.twoFAToken = ''
    this.cookies.clear()
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = {
      'User-Agent': platform().userAgent,
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      Origin: SITE,
      Referer: `${SITE}/`
    }
    if (this.cookies.size > 0 && !platform().nativeCookies) {
      h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    }
    const gtk = this.cookies.get('GTK')
    if (gtk) h['X-GTK'] = gtk
    if (this.token) h['X-Token'] = this.token
    if (this.twoFAToken) h['2FA-Token'] = this.twoFAToken
    return { ...h, ...extra }
  }

  private absorb(res: HttpResponse): void {
    for (const line of res.setCookies) {
      const pair = line.split(';')[0] ?? ''
      const eq = pair.indexOf('=')
      if (eq <= 0) continue
      const name = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      const expired = /max-age=0\b/i.test(line) || /expires=Thu, 01 Jan 1970/i.test(line)
      if (!value || expired) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    const token = res.headers['x-token']
    if (token) this.token = token
    const twoFA = res.headers['2fa-token']
    if (twoFA) this.twoFAToken = twoFA
  }

  private url(path: string, params: Params = {}, base = API_BASE, ext = '.awp'): string {
    const u = new URL(`${base}/${path}${ext}`)
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v))
    u.searchParams.set('v', API_VERSION)
    return u.toString()
  }

  private async send(req: HttpRequest): Promise<HttpResponse> {
    let res: HttpResponse
    try {
      res = await platform().http({ timeoutMs: TIMEOUT_MS, ...req })
    } catch (e) {
      const name = (e as Error)?.name
      throw new EdError(
        name === 'TimeoutError'
          ? 'EcoleDirecte met trop de temps à répondre.'
          : 'Impossible de joindre EcoleDirecte. Vérifie ta connexion internet.',
        0
      )
    }
    this.absorb(res)
    return res
  }

  /** Requête brute : renvoie le code métier sans lever d'erreur s'il n'est pas 200. */
  async post<T = unknown>(path: string, params: Params = {}, body: unknown = {}): Promise<EdResponse<T>> {
    const started = Date.now()
    const label = `POST ${path.replace(/\/\d+(?=\/|$)/g, '/<id>')}${params.verbe ? ` (${params.verbe})` : ''}`
    let res: HttpResponse
    try {
      res = await this.send({
        url: this.url(path, params),
        method: 'POST',
        headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded' }),
        body: encodeBody(body)
      })
    } catch (e) {
      log(`${label} → échec réseau : ${(e as Error).message}`)
      throw e
    }
    const text = res.text
    let json: { code?: number; token?: string; message?: string; data?: T }
    try {
      json = JSON.parse(text)
    } catch {
      log(`${label} → HTTP ${res.status}, réponse non JSON (${text.length} octets)`)
      throw new EdError(`Réponse inattendue d'EcoleDirecte (HTTP ${res.status}).`, res.status || 0)
    }
    if (isRelayBlocked(res.status, json.message)) {
      log(`${label} → HTTP 403, relais refusé par EcoleDirecte`)
      throw new EdError(RELAY_BLOCKED_MESSAGE, RELAY_BLOCKED)
    }
    if (json.token) this.token = json.token
    const headerCode = Number(res.headers['x-code'])
    const code = Number.isFinite(headerCode) && headerCode > 0 ? headerCode : Number(json.code ?? res.status)
    log(`${label} → HTTP ${res.status}, code ${code}${code !== 200 && json.message ? ` « ${json.message} »` : ''} (${Date.now() - started} ms)`)
    if (code === 200) platform().recordShape?.(path, json.data)
    return { code, message: json.message ?? '', data: json.data as T }
  }

  /** Requête « normale » : renvoie `data` ou lève une EdError. */
  async call<T = unknown>(path: string, params: Params = {}, body: unknown = {}): Promise<T> {
    const r = await this.post<T>(path, params, body)
    // 210 = « Aucune donnée à afficher » : pas une erreur, juste une liste vide.
    if (r.code === 210) return undefined as T
    if (r.code !== 200) {
      throw new EdError(r.message || CODE_MESSAGES[r.code] || `Erreur EcoleDirecte (code ${r.code}).`, r.code)
    }
    return r.data
  }

  // ---------------------------------------------------------------- Connexion

  /**
   * Connexion. Comme le site officiel, on ne vide pas le jeton ici : après la question de
   * sécurité, la seconde connexion part avec le jeton (et le 2FA-Token) reçus à la première.
   * Pour repartir de zéro, appeler reset() avant.
   */
  async login(identifiant: string, motdepasse: string, fa: FaPair[]): Promise<EdResponse<LoginData>> {
    let gtk: HttpResponse
    try {
      gtk = await this.send({ url: this.url('login', { gtk: 1 }), method: 'GET', headers: this.headers() })
    } catch (e) {
      log(`GET login (gtk) → échec réseau : ${(e as Error).message}`)
      throw e
    }
    log(`GET login (gtk) → HTTP ${gtk.status}, cookie GTK ${this.cookies.has('GTK') ? 'reçu' : 'ABSENT'}`)
    return this.post<LoginData>('login', {}, { identifiant, motdepasse, isReLogin: false, uuid: '', fa })
  }

  /** Récupère la question de sécurité (QCM) ; question et propositions sont décodées. */
  async getQcm(): Promise<{ question: string; choices: Array<{ label: string; value: string }> }> {
    const data = await this.call<{ question?: string; propositions?: string[] }>('connexion/doubleauth', {
      verbe: 'get'
    })
    return {
      question: decodeBase64Text(data?.question ?? ''),
      choices: (data?.propositions ?? []).map((value) => ({ label: decodeBase64Text(value), value }))
    }
  }

  async answerQcm(choix: string): Promise<FaPair> {
    const data = await this.call<{ cn?: string; cv?: string }>('connexion/doubleauth', { verbe: 'post' }, { choix })
    if (!data?.cn || !data?.cv) throw new EdError('Mauvaise réponse à la question de sécurité.', 505)
    return { cn: data.cn, cv: data.cv }
  }

  /** Double authentification par application (TOTP), pour les comptes qui l'ont activée. */
  async validateTotp(code: string): Promise<FaPair> {
    const res = await this.send({
      url: this.url('auth/totp', {}, REST_BASE, ''),
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json; charset=UTF-8' }),
      body: JSON.stringify({ codeVerification: code })
    })
    let json: { cn?: string; cv?: string; data?: FaPair; message?: string } = {}
    try {
      json = JSON.parse(res.text)
    } catch {
      /* corps vide */
    }
    const pair = json.cn ? { cn: json.cn, cv: json.cv ?? '' } : json.data
    if (!pair?.cn) throw new EdError(json.message || 'Code incorrect.', res.status)
    return pair
  }

  // ---------------------------------------------------------------- Fichiers

  async download(
    fichierId: number,
    type: string,
    extra: Record<string, unknown> = {}
  ): Promise<{ bytes: Uint8Array; filename?: string; mime: string }> {
    const res = await this.send({
      url: this.url('telechargement', { verbe: 'get', fichierId, leTypeDeFichier: type }),
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: encodeBody({ forceDownload: 0, ...extra }),
      binary: true,
      timeoutMs: 120_000
    })
    const mime = res.headers['content-type'] ?? 'application/octet-stream'
    const bytes = res.bytes ?? new Uint8Array()
    if (mime.includes('application/json')) {
      let j: { code?: number; message?: string } = {}
      try {
        j = JSON.parse(res.text || fromUtf8(bytes))
      } catch {
        /* corps illisible */
      }
      throw new EdError(j.message || 'Téléchargement impossible.', j.code ?? res.status)
    }
    if (res.status < 200 || res.status >= 300) throw new EdError(`Téléchargement impossible (HTTP ${res.status}).`, res.status)
    return { bytes, filename: filenameFromDisposition(res.headers['content-disposition']), mime }
  }

  /** Photo de l'élève (hébergée sur doc1.ecoledirecte.com), renvoyée en data: URL. */
  async photo(url: string): Promise<string | null> {
    const full = url.startsWith('//') ? `https:${url}` : url
    if (!/^https:\/\/[a-z0-9.-]+\.ecoledirecte\.com\//i.test(full)) return null
    const res = await this.send({ url: full, method: 'GET', headers: this.headers({ Accept: 'image/*' }), binary: true })
    if (res.status < 200 || res.status >= 300 || !res.bytes) return null
    const mime = res.headers['content-type'] ?? 'image/jpeg'
    if (!mime.startsWith('image/')) return null
    return `data:${mime};base64,${bytesToBase64(res.bytes)}`
  }
}

export interface LoginData {
  accounts?: RawAccount[]
  totp?: boolean
}

export interface RawAccount {
  id: number
  idLogin?: number
  identifiant?: string
  typeCompte: string
  prenom?: string
  nom?: string
  nomEtablissement?: string
  anneeScolaireCourante?: string
  modules?: Array<{ code: string; enable: boolean }>
  profile?: {
    classe?: { id?: number; code?: string; libelle?: string }
    photo?: string
    nomEtablissement?: string
  }
}

export { decodeBase64Text }

function filenameFromDisposition(header: string | undefined): string | undefined {
  if (!header) return undefined
  const star = header.match(/filename\*=(?:UTF-8'')?([^;]+)/i)
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''))
    } catch {
      /* on tente la forme simple */
    }
  }
  const plain = header.match(/filename="?([^";]+)"?/i)
  return plain?.[1]?.trim()
}
