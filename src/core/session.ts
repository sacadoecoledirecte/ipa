// Gestion de la connexion, pour EcoleDirecte comme pour Pronote :
//  - EcoleDirecte : identifiants, double authentification (QCM ou code TOTP), reconnexion avec le
//    mot de passe mémorisé quand le jeton expire ;
//  - Pronote (pronote/connect.ts) : identifiants, QR code, ENT, vérification de sécurité, reconnexion
//    avec le dernier jeton (le mot de passe n'est jamais gardé), compte de démonstration ;
//  - mode hors-ligne au démarrage (données en cache) dans les deux cas.
// Les données passent ensuite par l'adaptateur du logiciel connecté (provider.ts).

import type { Account, AuthStatus, PronoteLoginRequest, PronoteSecurityAnswer, ProviderKind } from '../shared/types'
import { CODE_MESSAGES, EdClient, EdError, isTokenError, type EdResponse, type FaPair, type LoginData } from './ed/client'
import { normalizeAccount } from './ed/normalize'
import { EdProvider } from './ed/provider'
import { log } from './platform'
import type { CloudSend, SchoolProvider } from './provider'
import { errorBody } from './provider'
import { PronoteConnector, type PronoteOutcome, type PronoteSaved } from './pronote/connect'
import { PronoteProvider } from './pronote/provider'
import { cache, secrets, syncState, type Secrets } from './store'
import { Emitter, uuid } from './util'

interface Pending {
  username: string
  password: string
  remember: boolean
  totp: boolean
  question: string
  choices: Array<{ label: string; value: string }>
}

interface Credentials {
  username: string
  password: string
  remember: boolean
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

class Session extends Emitter<{
  changed: AuthStatus
  /** L'élève s'est déconnecté lui-même (pas une session expirée) : l'aperçu EcoleDirecte est effacé (core/apercu.ts). */
  'user-logout': { provider: ProviderKind; demo: boolean }
}> {
  readonly client = new EdClient()
  readonly pronote = new PronoteConnector(
    () => this.deviceUUID(),
    (saved, remember) => this.savePronote(saved, remember)
  )
  account: Account | null = null
  private provider: SchoolProvider | null = null
  private readonly ed = new EdProvider(this.client, () => this.account!)
  private pronoteProvider: PronoteProvider | null = null
  private current: AuthStatus = { state: 'loading' }
  private creds: Credentials | null = null
  private fa: FaPair[] = []
  private pending: Pending | null = null
  private needsLogin = false
  private relogin: Promise<void> | null = null

  status(): AuthStatus {
    return this.current
  }

  /** Logiciel du compte connecté (EcoleDirecte si personne). */
  kind(): ProviderKind {
    return this.provider?.kind ?? this.account?.provider ?? 'ecoledirecte'
  }

  private setStatus(status: AuthStatus): AuthStatus {
    this.current = status
    this.emit('changed', status)
    return status
  }

  // ------------------------------------------------------------ Secrets

  /** Modifie les identifiants enregistrés sans effacer ceux de l'autre logiciel. */
  private writeSecrets(patch: Partial<Secrets>): void {
    const prev = secrets.read()
    secrets.write({ username: '', fa: this.fa, ...(prev ?? {}), ...patch })
  }

  private deviceUUID(): string {
    const s = secrets.read()
    if (s?.pronoteDevice) return s.pronoteDevice
    const id = `sacado-${uuid()}`
    this.writeSecrets({ pronoteDevice: id })
    return id
  }

  private savePronote(saved: PronoteSaved, remember: boolean): void {
    this.writeSecrets({ provider: 'pronote', pronote: remember ? saved : { ...saved, token: undefined } })
  }

  /** Écran de connexion, pré-rempli avec ce qui a été utilisé la dernière fois. */
  private loggedOut(o: { error?: string; savedUsername?: string; provider?: ProviderKind } = {}): AuthStatus {
    const s = secrets.read()
    const p = s?.pronote && !s.pronote.demo ? s.pronote : undefined
    return this.setStatus({
      state: 'logged-out',
      savedUsername: o.savedUsername ?? (s?.username || undefined),
      provider: o.provider ?? s?.provider,
      savedPronote: p ? { url: p.url, school: p.school, username: p.username } : undefined,
      error: o.error
    })
  }

  /** Compte connecté : on change de cache si ce n'est plus le même élève. */
  private useAccount(account: Account, provider: SchoolProvider): AuthStatus {
    const previousId = cache.get<Account>('account')?.data.id
    if (previousId !== undefined && previousId !== account.id) {
      // Changement de compte : on repart d'un cache et d'un historique vierges.
      cache.clear()
      syncState.clear()
    }
    this.account = account
    this.provider = provider
    this.needsLogin = false
    cache.set('account', account)
    return this.setStatus({ state: 'logged-in', account })
  }

  // ------------------------------------------------------------ Démarrage

  /** Au démarrage : reconnexion silencieuse si les identifiants (ou le jeton Pronote) ont été mémorisés. */
  async restore(): Promise<void> {
    const saved = secrets.read()
    this.fa = saved?.fa ?? []
    if (saved?.provider === 'pronote') return this.restorePronote(saved)
    if (!saved?.username || !saved.password) {
      log(`Reconnexion automatique : ${saved ? 'mot de passe non mémorisé' : 'aucun identifiant enregistré (ou illisible)'}`)
      this.loggedOut()
      return
    }
    this.creds = { username: saved.username, password: saved.password, remember: true }
    try {
      const status = await this.login(saved.username, saved.password, true)
      log(`Reconnexion automatique : ${status.state}`)
    } catch (e) {
      log(`Reconnexion automatique impossible : ${message(e)}`)
      // Pas de réseau : on ouvre quand même l'appli avec les données en cache.
      const cached = cache.get<Account>('account')
      if (e instanceof EdError && e.code === 0 && cached && (cached.data.provider ?? 'ecoledirecte') === 'ecoledirecte') {
        this.account = cached.data
        this.provider = this.ed
        this.needsLogin = true
        this.setStatus({ state: 'logged-in', account: cached.data })
      } else {
        this.loggedOut({ error: message(e) })
      }
    }
  }

  private async restorePronote(saved: Secrets): Promise<void> {
    const p = saved.pronote
    if (p?.demo) {
      log('Reconnexion automatique (Pronote) : compte de démonstration')
      this.pronoteProvider = null
      this.applyPronote(this.pronote.demo())
      return
    }
    if (!p?.token) {
      log('Reconnexion automatique (Pronote) : jeton non mémorisé')
      this.loggedOut({ provider: 'pronote' })
      return
    }
    this.pronoteProvider = null
    try {
      const r = await this.pronote.loginSaved(p)
      log(`Reconnexion automatique (Pronote) : ${r.kind === 'ok' ? 'logged-in' : 'vérification demandée'}`)
      this.applyPronote(r)
    } catch (e) {
      log(`Reconnexion automatique (Pronote) impossible : ${message(e)}`)
      const cached = cache.get<Account>('account')
      if (e instanceof EdError && e.code === 0 && cached?.data.provider === 'pronote') {
        // Hors ligne : données en cache, reconnexion au premier besoin avec le même jeton.
        this.pronote.saved = p
        this.account = cached.data
        this.provider = this.getPronoteProvider()
        this.needsLogin = true
        this.setStatus({ state: 'logged-in', account: cached.data })
      } else {
        this.loggedOut({ provider: 'pronote', error: message(e) })
      }
    }
  }

  // ------------------------------------------------------- EcoleDirecte

  async login(username: string, password: string, remember: boolean): Promise<AuthStatus> {
    username = username.trim()
    this.pending = null
    this.client.reset()
    const r = await this.client.login(username, password, this.fa)
    return this.handleLogin(r, { username, password, remember })
  }

  private async handleLogin(r: EdResponse<LoginData>, c: Credentials): Promise<AuthStatus> {
    const out = (error: string): AuthStatus => this.loggedOut({ provider: 'ecoledirecte', savedUsername: c.username, error })
    if (r.code === 200) {
      const accounts = r.data?.accounts ?? []
      const raw = accounts.find((a) => a.typeCompte === 'E') ?? accounts[0]
      if (!raw) return out('Aucun compte trouvé.')
      if (raw.typeCompte !== 'E') return out('Sacado est prévu pour les comptes élèves (ce compte est un compte parent ou personnel).')
      this.creds = c
      this.pending = null
      this.writeSecrets({ provider: 'ecoledirecte', username: c.username, password: c.remember ? c.password : undefined, fa: this.fa })
      return this.useAccount({ ...normalizeAccount(raw, c.username), provider: 'ecoledirecte' }, this.ed)
    }

    if (r.code === 250) {
      if (r.data?.totp) {
        this.pending = { ...c, totp: true, question: "Entre le code à 6 chiffres de ton application d'authentification.", choices: [] }
      } else {
        const qcm = await this.client.getQcm()
        this.pending = { ...c, totp: false, ...qcm }
      }
      return this.setStatus({
        state: 'needs-2fa',
        question: this.pending.question,
        choices: this.pending.choices.map((x) => x.label)
      })
    }

    if (r.code === 202 || r.code === 240) {
      return out(
        "EcoleDirecte demande une action sur ton compte (charte à accepter ou mot de passe à changer). Connecte-toi une fois sur le site officiel, puis réessaie."
      )
    }

    return out(r.message || CODE_MESSAGES[r.code] || `Connexion refusée (code ${r.code}).`)
  }

  async answer(choice: string): Promise<AuthStatus> {
    const p = this.pending
    if (!p) return this.current
    let pair: FaPair
    try {
      pair = p.totp
        ? await this.client.validateTotp(choice.replace(/\s+/g, ''))
        : await this.client.answerQcm(p.choices.find((c) => c.label === choice)?.value ?? choice)
    } catch (e) {
      // Mauvaise réponse : EcoleDirecte repose une question.
      if (!p.totp) {
        try {
          const qcm = await this.client.getQcm()
          this.pending = { ...p, ...qcm }
          return this.setStatus({
            state: 'needs-2fa',
            question: qcm.question,
            choices: qcm.choices.map((x) => x.label),
            error: 'Ce n’est pas la bonne réponse, réessaie.'
          })
        } catch {
          /* on retombe sur l'écran de connexion */
        }
      }
      if (p.totp) return this.setStatus({ state: 'needs-2fa', question: p.question, choices: [], error: 'Code incorrect.' })
      return this.loggedOut({ provider: 'ecoledirecte', savedUsername: p.username, error: message(e) })
    }
    this.fa = [...this.fa.filter((f) => f.cn !== pair.cn), pair]
    const r = await this.client.login(p.username, p.password, this.fa)
    return this.handleLogin(r, p)
  }

  // ------------------------------------------------------------- Pronote

  private getPronoteProvider(): PronoteProvider {
    this.pronoteProvider ??= new PronoteProvider(
      () => this.pronote.source,
      (send) => this.pronoteCloud(send)
    )
    return this.pronoteProvider
  }

  private applyPronote(r: PronoteOutcome): AuthStatus {
    if (r.kind === 'security') {
      return this.setStatus({ state: 'needs-security', pin: r.pin, deviceName: r.deviceName, defaultDeviceName: r.defaultDeviceName })
    }
    return this.useAccount(r.account, this.getPronoteProvider())
  }

  /** Nouvelle connexion à Pronote (identifiants, QR code, compte de démonstration). */
  async pronoteLogin(req: PronoteLoginRequest): Promise<AuthStatus> {
    this.pending = null
    this.pronote.reset()
    this.pronoteProvider = null
    try {
      const r =
        req.method === 'demo'
          ? this.pronote.demo()
          : req.method === 'qr'
            ? await this.pronote.loginQr(req.qr, req.pin, req.remember)
            : await this.pronote.loginCredentials(req.url, req.username, req.password, req.remember)
      return this.applyPronote(r)
    } catch (e) {
      return this.loggedOut({ provider: 'pronote', error: message(e) })
    }
  }

  /** Connexion par l'ENT (fenêtre de l'appli Windows). */
  async pronoteEnt(url: string, remember: boolean): Promise<AuthStatus> {
    this.pending = null
    this.pronote.reset()
    this.pronoteProvider = null
    try {
      return this.applyPronote(await this.pronote.loginEnt(url, remember))
    } catch (e) {
      return this.loggedOut({ provider: 'pronote', error: e instanceof EdError && e.code === 499 ? undefined : message(e) })
    }
  }

  async pronoteSecurity(answer: PronoteSecurityAnswer): Promise<AuthStatus> {
    const cur = this.current
    try {
      return this.applyPronote(await this.pronote.security(answer))
    } catch (e) {
      // Code faux : on redemande, sans tout recommencer.
      if (cur.state === 'needs-security' && e instanceof EdError && (e.code === 505 || e.code === 400) && this.pronote.hasPendingSecurity()) {
        return this.setStatus({ ...cur, error: e.message })
      }
      return this.loggedOut({ provider: 'pronote', error: message(e) })
    }
  }

  /**
   * Sacado Cloud avec Pronote : le serveur se connecte une fois à Pronote avec le dernier jeton (preuve
   * que l'appareil est bien connecté à ce compte), puis renvoie le nouveau jeton, que l'on garde.
   */
  private pronoteCloud(send: CloudSend): Promise<Record<string, unknown>> {
    return this.pronote.exclusive(async () => {
      const s = this.pronote.saved
      if (!s || s.demo) throw new Error('Sacado Cloud n’est pas disponible avec le compte de démonstration.')
      if (!s.token) throw new Error('Reconnecte-toi à Pronote pour activer Sacado Cloud.')
      const absorb = (r: Record<string, unknown> | null): void => {
        const token = r?.pronoteToken
        if (typeof token !== 'string' || !token || !this.pronote.saved) return
        const nav = typeof r?.navigatorIdentifier === 'string' ? r.navigatorIdentifier : this.pronote.saved.navigatorIdentifier
        this.pronote.saved = { ...this.pronote.saved, token, navigatorIdentifier: nav }
        const stored = secrets.read()?.pronote
        this.savePronote(this.pronote.saved, !!stored?.token)
      }
      try {
        const res = await send({ provider: 'pronote', url: s.url, username: s.username, token: s.token, deviceUUID: s.deviceUUID, navigatorIdentifier: s.navigatorIdentifier })
        absorb(res)
        return res
      } catch (e) {
        absorb(errorBody(e))
        throw e
      }
    })
  }

  // ------------------------------------------------------------- Commun

  cancel(): AuthStatus {
    if (this.current.state === 'needs-security') {
      this.pronote.cancelSecurity()
      return this.loggedOut({ provider: 'pronote' })
    }
    const username = this.pending?.username
    this.pending = null
    this.client.reset()
    return this.loggedOut({ provider: 'ecoledirecte', savedUsername: username })
  }

  logout(): AuthStatus {
    const kind = this.kind()
    const demo = !!this.account?.demo
    if (kind === 'pronote') {
      // On garde l'établissement et l'identifiant, mais plus le jeton (ni le compte de démonstration).
      const s = secrets.read()?.pronote
      this.writeSecrets({ provider: 'pronote', pronote: s && !s.demo ? { ...s, token: undefined } : undefined })
      this.pronote.reset()
      this.pronote.saved = null
      this.pronoteProvider = null
    } else {
      const username = this.account?.identifiant ?? this.creds?.username
      // On garde l'identifiant et la « confiance » de l'appareil (pas de QCM à la prochaine connexion),
      // mais on oublie le mot de passe et toutes les données.
      this.writeSecrets({ provider: 'ecoledirecte', username: username ?? '', password: undefined, fa: this.fa })
    }
    this.client.reset()
    this.account = null
    this.provider = null
    this.creds = null
    this.pending = null
    this.needsLogin = false
    cache.clear()
    syncState.clear()
    const status = this.loggedOut({ provider: kind })
    this.emit('user-logout', { provider: kind, demo })
    return status
  }

  isLoggedIn(): boolean {
    return this.current.state === 'logged-in' && this.account !== null
  }

  /** Exécute une requête authentifiée, en se reconnectant si la session a expiré. */
  async run<T>(fn: (p: SchoolProvider, account: Account) => Promise<T>): Promise<T> {
    const p = this.provider
    if (!this.account || !p || this.current.state !== 'logged-in') throw new EdError('Tu n’es pas connecté.', 401)
    if (this.needsLogin || (p.kind === 'ecoledirecte' && !this.client.token)) await this.reconnect()
    try {
      return await fn(p, this.account)
    } catch (e) {
      if (!p.isSessionError(e)) throw e
      await this.reconnect()
      return fn(p, this.account)
    }
  }

  private reconnect(): Promise<void> {
    if (!this.relogin) {
      this.relogin = (this.kind() === 'pronote' ? this.doReconnectPronote() : this.doReconnect()).finally(() => {
        this.relogin = null
      })
    }
    return this.relogin
  }

  private async doReconnectPronote(): Promise<void> {
    try {
      await this.pronote.reconnect()
      this.needsLogin = false
    } catch (e) {
      // Pas de réseau : on reste connecté avec les données en cache.
      if (e instanceof EdError && e.code === 0) throw e
      this.pronote.reset()
      this.loggedOut({ provider: 'pronote', error: message(e) })
      throw e instanceof EdError ? e : new EdError(message(e), 401)
    }
  }

  private async doReconnect(): Promise<void> {
    if (!this.creds) {
      this.loggedOut({ provider: 'ecoledirecte', savedUsername: this.account?.identifiant, error: 'Ta session a expiré, reconnecte-toi.' })
      throw new EdError('Session expirée.', 525)
    }
    const c = this.creds
    this.client.reset()
    const r = await this.client.login(c.username, c.password, this.fa)
    if (r.code === 200) {
      const status = await this.handleLogin(r, c)
      if (status.state !== 'logged-in') throw new EdError('Reconnexion impossible.', 401)
      return
    }
    if (r.code === 505) {
      this.creds = null
      this.writeSecrets({ username: c.username, password: undefined, fa: this.fa })
    }
    await this.handleLogin(r, c)
    throw new EdError(
      r.code === 250 ? 'EcoleDirecte demande de répondre à la question de sécurité.' : CODE_MESSAGES[r.code] || r.message || 'Reconnexion impossible.',
      r.code
    )
  }
}

export { isTokenError }
export const session = new Session()
