// Connexion à Pronote (par pawnote) :
//  - identifiant + mot de passe Pronote (comptes sans ENT, ou ENT qui laisse aussi entrer en direct) ;
//  - QR code + code à 4 chiffres : l'élève l'affiche dans son Pronote (« Se connecter avec l'appli
//    mobile ») ; marche avec tous les ENT, sans CAPTCHA ni double authentification de l'ENT ;
//  - ENT dans une fenêtre de Sacado (appli Windows) : on récupère un jeton à la fin ;
//  - reconnexion par jeton (« nextTimeToken ») : Pronote donne un jeton à chaque connexion, valable
//    pour cet appareil seulement ; il remplace le mot de passe, qui n'est jamais gardé. Chaque jeton ne
//    sert qu'une fois : on garde toujours le dernier.
//  - vérification de sécurité de Pronote (code PIN, nom de l'appareil) quand l'établissement l'impose.

import * as pronote from 'pawnote'
import type { RefreshInformation, SecurityModal, SessionHandle } from 'pawnote'
import type { Account } from '../../shared/types'
import { EdError } from '../ed/client'
import { log, platform } from '../platform'
import { pronoteError } from './errors'
import { pronoteFetcher } from './fetcher'
import { accountOf } from './normalize'
import { DEMO_URL, DEMO_USERNAME, DemoSource } from './demo'
import { PawnoteSource, type PronoteSource } from './source'
import { cleanPronoteUrl } from './search'

/** Ce que Sacado garde (chiffré) pour se reconnecter à Pronote : jamais le mot de passe. */
export interface PronoteSaved {
  url: string
  /** Nom de l'établissement (affiché sur l'écran de connexion). */
  school?: string
  username: string
  /** Dernier jeton reçu (absent : « rester connecté » décoché, ou déconnecté). */
  token?: string
  kind: number
  navigatorIdentifier?: string
  deviceUUID: string
  demo?: boolean
}

export type PronoteOutcome =
  | { kind: 'ok'; source: PronoteSource; account: Account; saved: PronoteSaved }
  | { kind: 'security'; pin: boolean; deviceName: boolean; defaultDeviceName: string }

interface PendingSecurity {
  handle: SessionHandle
  modal: SecurityModal
  remember: boolean
  school?: string
}

const STUDENT = pronote.AccountKind.STUDENT

export function defaultDeviceName(): string {
  const kind = platform().kind
  return kind === 'desktop' ? 'Sacado (Windows)' : kind === 'android' ? 'Sacado (Android)' : kind === 'ios' ? 'Sacado (iPhone)' : 'Sacado (navigateur)'
}

export class PronoteConnector {
  /** Connexion en cours (compte connecté). */
  source: PronoteSource | null = null
  saved: PronoteSaved | null = null
  private remember = true
  private pending: PendingSecurity | null = null
  /** Un seul usage du jeton à la fois (reconnexion, Sacado Cloud) : chaque jeton ne sert qu'une fois. */
  private lock: Promise<void> = Promise.resolve()

  constructor(
    /** Identifiant de cet appareil pour Pronote (le jeton n'est valable qu'avec lui). */
    private readonly deviceUUID: () => string,
    /** Enregistre la connexion (ou l'oublie si `remember` est faux : le jeton reste alors en mémoire). */
    private readonly persist: (saved: PronoteSaved, remember: boolean) => void
  ) {}

  /** Exécute fn seul (aucun autre usage du jeton pendant ce temps). */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn)
    this.lock = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  reset(): void {
    this.source = null
    this.pending = null
  }

  private handle(): SessionHandle {
    return pronote.createSessionHandle(pronoteFetcher())
  }

  /** Après une connexion réussie : le compte, la source de données, et le jeton à garder. */
  private done(handle: SessionHandle, refresh: RefreshInformation, remember: boolean, school?: string): PronoteOutcome {
    if (refresh.kind !== STUDENT) throw new EdError('Sacado est prévu pour les comptes élèves (ce compte Pronote est un compte parent ou personnel).', 403)
    const source = this.source instanceof PawnoteSource && this.saved?.url === refresh.url ? this.source : new PawnoteSource(handle)
    if (source instanceof PawnoteSource) source.handle = handle
    const user = source.user()
    const saved: PronoteSaved = {
      url: refresh.url,
      school: school || this.saved?.school || user.establishment || undefined,
      username: refresh.username,
      token: refresh.token,
      kind: refresh.kind,
      navigatorIdentifier: refresh.navigatorIdentifier,
      deviceUUID: this.deviceUUID()
    }
    this.source = source
    this.saved = saved
    this.remember = remember
    this.pending = null
    this.persist(saved, remember)
    return { kind: 'ok', source, account: accountOf(user, refresh.url, refresh.username), saved }
  }

  /** Erreur de pawnote : vérification de sécurité demandée, ou message lisible. */
  private failed(e: unknown, handle: SessionHandle, remember: boolean, school?: string): PronoteOutcome {
    if (e instanceof pronote.SecurityError || (e as Error)?.name === 'SecurityError') {
      const modal = (e as pronote.SecurityError).handle
      if (modal.shouldCustomPassword || (modal.shouldCustomDoubleAuth && !modal.shouldEnterPIN && !modal.shouldEnterSource)) {
        throw new EdError(
          'Pronote te demande d’abord de choisir un nouveau mot de passe ou ta protection de compte : fais-le une fois sur le site Pronote de ton établissement, puis reviens ici.',
          240
        )
      }
      this.pending = { handle, modal, remember, school }
      return { kind: 'security', pin: modal.shouldEnterPIN, deviceName: modal.shouldEnterSource, defaultDeviceName: defaultDeviceName() }
    }
    throw pronoteError(e)
  }

  async loginCredentials(url: string, username: string, password: string, remember: boolean, school?: string): Promise<PronoteOutcome> {
    const clean = cleanPronoteUrl(url)
    if (!clean) throw new EdError('Adresse Pronote invalide.', 400)
    const handle = this.handle()
    try {
      const refresh = await pronote.loginCredentials(handle, { url: clean, kind: STUDENT, username: username.trim(), password, deviceUUID: this.deviceUUID() })
      log('Pronote : connexion par identifiants réussie')
      return this.done(handle, refresh, remember, school)
    } catch (e) {
      log(`Pronote : connexion refusée (${(e as Error)?.name ?? 'erreur'})`)
      return this.failed(e, handle, remember, school)
    }
  }

  /** QR code de Pronote (texte JSON lu dans l'image) + code à 4 chiffres choisi par l'élève. */
  async loginQr(qrText: string, pin: string, remember: boolean): Promise<PronoteOutcome> {
    let qr: { jeton?: string; login?: string; url?: string }
    try {
      qr = JSON.parse(qrText.trim()) as typeof qr
    } catch {
      throw new EdError('Ce QR code n’est pas celui de Pronote. Dans Pronote, ouvre le menu (ton nom en haut) → « Code QR pour l’appli mobile ».', 400)
    }
    if (!qr?.jeton || !qr.login || !qr.url) throw new EdError('QR code Pronote incomplet : génère-en un nouveau.', 400)
    if (!/mobile\.eleve\.html/i.test(qr.url)) throw new EdError('Ce QR code est celui d’un compte parent ou personnel : Sacado est prévu pour les élèves.', 403)
    if (!/^\d{4}$/.test(pin)) throw new EdError('Le code de vérification fait 4 chiffres (celui que tu as choisi en créant le QR code).', 400)
    const handle = this.handle()
    try {
      const refresh = await pronote.loginQrCode(handle, { deviceUUID: this.deviceUUID(), pin, qr })
      log('Pronote : connexion par QR code réussie')
      return this.done(handle, refresh, remember)
    } catch (e) {
      // Code faux : le déchiffrement donne n'importe quoi, et Pronote refuse le défi.
      if ((e as Error)?.name === 'BadCredentialsError') {
        throw new EdError('Code à 4 chiffres incorrect, ou QR code expiré (il ne dure que quelques minutes) : génère-en un nouveau.', 505)
      }
      return this.failed(e, handle, remember)
    }
  }

  /** Jeton obtenu par l'ENT (fenêtre de connexion de l'appli Windows). */
  async loginEnt(url: string, remember: boolean): Promise<PronoteOutcome> {
    const clean = cleanPronoteUrl(url)
    if (!clean) throw new EdError('Adresse Pronote invalide.', 400)
    const ent = platform().pronoteEntLogin
    if (!ent) throw new EdError('La connexion par l’ENT n’existe que dans l’appli Windows : utilise le QR code.', 400)
    const got = await ent(clean, this.deviceUUID())
    if (!got) throw new EdError('Connexion par l’ENT annulée.', 499)
    const handle = this.handle()
    try {
      const refresh = await pronote.loginToken(handle, { url: clean, kind: STUDENT, username: got.username, token: got.token, deviceUUID: this.deviceUUID() })
      return this.done(handle, refresh, remember)
    } catch (e) {
      return this.failed(e, handle, remember)
    }
  }

  /** Reconnexion avec le dernier jeton gardé (au démarrage, ou quand la session Pronote a expiré). */
  loginSaved(saved: PronoteSaved, remember = true): Promise<PronoteOutcome> {
    return this.exclusive(async () => {
      if (!saved.token) throw new EdError('Reconnecte-toi à Pronote.', 401)
      const handle = this.handle()
      try {
        const refresh = await pronote.loginToken(handle, {
          url: saved.url,
          kind: STUDENT,
          username: saved.username,
          token: saved.token,
          deviceUUID: saved.deviceUUID,
          navigatorIdentifier: saved.navigatorIdentifier
        })
        return this.done(handle, refresh, remember, saved.school)
      } catch (e) {
        if ((e as Error)?.name === 'BadCredentialsError') throw new EdError('Ta connexion Pronote a expiré : reconnecte-toi.', 401)
        return this.failed(e, handle, remember, saved.school)
      }
    })
  }

  /** Session expirée pendant l'utilisation : nouvelle session avec le dernier jeton. */
  async reconnect(): Promise<void> {
    const saved = this.saved
    if (!saved?.token) throw new EdError('Ta session Pronote a expiré : reconnecte-toi.', 401)
    const r = await this.loginSaved(saved, this.remember)
    if (r.kind !== 'ok') throw new EdError('Pronote demande une vérification : reconnecte-toi.', 401)
  }

  demo(): PronoteOutcome {
    const source = new DemoSource()
    const saved: PronoteSaved = { url: DEMO_URL, school: 'Lycée de démonstration Sacado', username: DEMO_USERNAME, kind: STUDENT, deviceUUID: this.deviceUUID(), demo: true }
    this.source = source
    this.saved = saved
    this.remember = true
    this.pending = null
    this.persist(saved, true)
    return { kind: 'ok', source, account: accountOf(source.user(), DEMO_URL, DEMO_USERNAME, true), saved }
  }

  hasPendingSecurity(): boolean {
    return !!this.pending
  }

  cancelSecurity(): void {
    this.pending = null
  }

  /** Réponse à la vérification de sécurité de Pronote. */
  async security(answer: { pin?: string; deviceName?: string }): Promise<PronoteOutcome> {
    const p = this.pending
    if (!p) throw new EdError('Plus de vérification en cours : reconnecte-toi.', 400)
    const { handle, modal } = p
    const pin = (answer.pin ?? '').trim()
    const deviceName = (answer.deviceName ?? '').trim().slice(0, 30) || defaultDeviceName()
    try {
      if (modal.shouldEnterPIN) {
        if (!/^\d{4,8}$/.test(pin)) throw new EdError('Entre ton code PIN Pronote.', 400)
        const ok = await pronote.securityCheckPIN(handle, pin)
        if (!ok) throw new EdError('Code PIN incorrect.', 505)
      }
      if (modal.shouldEnterSource) await pronote.securitySource(handle, deviceName)
      await pronote.securitySave(handle, modal, {
        ...(modal.shouldEnterPIN ? { pin } : {}),
        ...(modal.shouldEnterSource ? { deviceName } : {})
      })
      const refresh = await pronote.finishLoginManually(handle, modal.context.authentication, modal.context.identity, modal.context.initialUsername)
      return this.done(handle, refresh, p.remember, p.school)
    } catch (e) {
      if (e instanceof EdError) throw e
      if ((e as Error)?.name === 'SecuritySourceTooLongError') throw new EdError('Nom d’appareil trop long.', 400)
      throw pronoteError(e)
    }
  }
}
