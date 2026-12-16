import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Building2,
  Check,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LocateFixed,
  Lock,
  Puzzle,
  QrCode,
  Search,
  ShieldQuestion,
  Sparkles,
  TriangleAlert
} from 'lucide-react'
import { isRelayBlockedMessage, RELAY_BLOCKED_MESSAGE } from '../../../shared/edRelay'
import type { AuthStatus, PronoteSchool, ProviderKind, SavedPronote } from '../../../shared/types'
import logo from '../assets/logo.png'
import { detectDevice, DOWNLOADS, INSTALL_PAGE, InstallBanner } from '../components/InstallBanner'
import { QrScanner } from '../components/QrScanner'
import { Segmented, Spinner } from '../components/ui'
import { errorMessage } from '../lib/format'
import { api } from '../lib/hooks'
import { isDesktop, thisDevice } from '../lib/platform'
import { portalEnabled } from '../portal/site'

type Props = {
  status: Extract<AuthStatus, { state: 'logged-out' } | { state: 'needs-2fa' } | { state: 'needs-security' }>
  onStatus: (s: AuthStatus) => void
}

const PROVIDER_KEY = 'sacado:login-provider'

/** Formulaire placé dans une page (portail, « Mon compte ») : pas de focus automatique, qui ferait défiler la page. */
const QuietFocus = createContext(false)

/** Site web : l'extension Sacado est-elle installée ? (elle marque la page : src/web/extension.ts) */
function hasExtension(): boolean {
  return !!document.documentElement.dataset.sacadoExtension
}
function initialProvider(status: Props['status']): ProviderKind {
  if (status.state === 'needs-security') return 'pronote'
  if (status.state === 'needs-2fa') return 'ecoledirecte'
  if (status.provider) return status.provider
  try {
    const v = localStorage.getItem(PROVIDER_KEY)
    if (v === 'pronote' || v === 'ecoledirecte') return v
  } catch {
    /* stockage indisponible */
  }
  return 'ecoledirecte'
}

export function Login({ status, onStatus }: Props): ReactNode {
  return (
    <div className="login-screen">
      <div className="login-drag drag" />
      <SchoolLogin status={status} onStatus={onStatus} />
    </div>
  )
}

/**
 * Le choix EcoleDirecte / Pronote et le formulaire de connexion. Écran de connexion de l'appli, ou, sur le site,
 * la carte « EcoleDirecte · Pronote » de la page « Mon compte » du portail (embedded : sans logo ni bandeaux,
 * et toujours « rester connecté », pour que la connexion tienne en ouvrant ensuite l'appli).
 */
export function SchoolLogin({ status, onStatus, embedded = false }: Props & { embedded?: boolean }): ReactNode {
  const [provider, setProvider] = useState<ProviderKind>(() => initialProvider(status))
  const qcm = status.state === 'needs-2fa'
  const security = status.state === 'needs-security'
  const loggedOut = status.state === 'logged-out' ? status : null

  // Erreur venant de l'autre logiciel (reconnexion automatique) : on montre le bon onglet.
  useEffect(() => {
    if (loggedOut?.provider && loggedOut.error) setProvider(loggedOut.provider)
  }, [loggedOut?.provider, loggedOut?.error])

  const choose = (p: ProviderKind): void => {
    setProvider(p)
    try {
      localStorage.setItem(PROVIDER_KEY, p)
    } catch {
      /* idem */
    }
  }
  // Une erreur ne s'affiche que dans l'onglet du logiciel qui l'a renvoyée.
  const errorFor = (p: ProviderKind): string | undefined =>
    loggedOut?.error && (loggedOut.provider ?? 'ecoledirecte') === p ? loggedOut.error : undefined

  return (
    <QuietFocus.Provider value={embedded}>
      <div className={`login-card${embedded ? ' login-card-embedded' : ''}`} aria-hidden={qcm || security || undefined}>
        {!embedded && (
          <div className="login-brand">
            <img src={logo} alt="" width={52} height={52} />
            <div>
              <div className="login-title">Sacado</div>
              <div className="login-sub">Ton EcoleDirecte ou ton Pronote, en plus clair.</div>
            </div>
          </div>
        )}
        <div className="provider-switch">
          <Segmented
            value={provider}
            onChange={choose}
            options={[
              { value: 'ecoledirecte', label: 'EcoleDirecte' },
              { value: 'pronote', label: 'Pronote' }
            ]}
          />
        </div>
        {provider === 'ecoledirecte' ? (
          <Credentials savedUsername={loggedOut?.savedUsername} error={errorFor('ecoledirecte')} locked={qcm} onStatus={onStatus} persist={embedded} />
        ) : (
          <PronotePanel saved={loggedOut?.savedPronote} error={errorFor('pronote')} locked={security} onStatus={onStatus} persist={embedded} />
        )}
      </div>
      <p className="login-footnote">
        <Lock size={12} />{' '}
        {provider === 'ecoledirecte' ? (
          <>
            Tes identifiants sont chiffrés sur {thisDevice()} et ne sont envoyés qu’à EcoleDirecte
            {api().platform === 'web' && hasExtension() ? ', directement depuis ton navigateur (extension Sacado)' : ''}
            {embedded
              ? ' (et gardés avec ton compte Sacado pour tes autres appareils, chiffrés avec ton mot de passe Sacado : illisibles pour nous, effacés quand tu te déconnectes)'
              : ''}
            .
            {embedded
              ? ' Tes notes restent sur ton appareil. Si tu actives « Voir mes notes sur mes autres appareils », une copie de tes notes, devoirs et emploi du temps (jamais tes messages, ni le contenu de tes fichiers) est chiffrée de la même façon, et effacée quand tu le coupes ou te déconnectes.'
              : ''}{' '}
            Sacado n’est pas une application officielle d’EcoleDirecte.
          </>
        ) : (
          <>
            Ton mot de passe n’est jamais enregistré : comme l’appli Pronote, Sacado garde seulement un jeton de connexion, chiffré sur {thisDevice()}
            {api().platform === 'web' ? ' (les échanges passent par le relais du site, qui ne garde rien)' : ''}
            {embedded ? ', et gardé chiffré avec ton compte Sacado (illisible pour nous) pour tes autres appareils' : ''}. Sacado n’est pas une application officielle
            de Pronote ni d’Index Éducation.
          </>
        )}
      </p>
      {/* Site : la connexion est un plus, les fiches de révision marchent sans. */}
      {portalEnabled() && !embedded && (
        <p className="login-footnote">
          <a href="/">← Retour aux fiches de révision</a>
        </p>
      )}
      {/* Site web : l'appli est proposée sous le formulaire, jamais par-dessus (onglet EcoleDirecte : déjà dans l'avertissement). */}
      {api().platform === 'web' && !embedded && !qcm && !security && provider === 'pronote' && <InstallBanner inline />}
      {/* Question de sécurité : une fenêtre par-dessus, toujours entière à l'écran (le bouton Valider reste visible). */}
      {qcm && <SecurityQuestion status={status} onStatus={onStatus} />}
      {security && <PronoteSecurity status={status} onStatus={onStatus} />}
    </QuietFocus.Provider>
  )
}

// ------------------------------------------------------------ EcoleDirecte

function Credentials({
  savedUsername,
  error: initialError,
  locked,
  onStatus,
  persist = false
}: {
  savedUsername?: string
  error?: string
  /** Question de sécurité affichée par-dessus : le formulaire reste visible mais inactif. */
  locked: boolean
  onStatus: (s: AuthStatus) => void
  /** Toujours rester connecté (case cachée). */
  persist?: boolean
}): ReactNode {
  const quiet = useContext(QuietFocus)
  const [username, setUsername] = useState(savedUsername ?? '')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(initialError ?? null)
  // Site web : EcoleDirecte refuse le relais du site → on propose l'appli avant même de taper ses identifiants.
  const [forceForm, setForceForm] = useState(false)
  const blocked = api().platform === 'web' && !hasExtension() && (!forceForm || isRelayBlockedMessage(error))

  useEffect(() => setError(initialError ?? null), [initialError])
  useEffect(() => {
    if (savedUsername && !username) setUsername(savedUsername)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedUsername])

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!username.trim() || !password || locked) return
    setBusy(true)
    setError(null)
    try {
      onStatus(await api().auth.login(username, password, remember))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (blocked) {
    return (
      <EdBlockedNotice
        onTry={() => {
          setForceForm(true)
          setError(null)
        }}
      />
    )
  }

  return (
    <form className="login-form" onSubmit={(e) => void submit(e)}>
      <fieldset disabled={locked} className="login-fields">
        <label className="field">
          <span>Identifiant</span>
          <input
            autoFocus={!quiet && !username}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            spellCheck={false}
            placeholder="Ton identifiant EcoleDirecte"
          />
        </label>
        <PasswordField value={password} onChange={setPassword} show={show} onToggle={() => setShow((v) => !v)} autoFocus={!quiet && !!username} />
        {!persist && (
          <label className="checkbox">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Rester connecté sur {thisDevice()}</span>
          </label>
        )}
        {error && !locked && <div className="form-error">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={busy || !username.trim() || !password}>
          {busy || locked ? <Spinner size={16} /> : 'Se connecter'}
        </button>
      </fieldset>
    </form>
  )
}

/** Site web : EcoleDirecte n'accepte plus le relais du site. On propose l'appli (qui, elle, marche). */
function EdBlockedNotice({ onTry }: { onTry: () => void }): ReactNode {
  const [device] = useState(detectDevice)
  const android = device === 'android'
  return (
    <div className="ed-blocked">
      <div className="login-hint warn">
        <TriangleAlert size={15} />
        <span>{RELAY_BLOCKED_MESSAGE}</span>
      </div>
      {device === 'ios' ? (
        <p className="ed-blocked-note">
          Sur iPhone, EcoleDirecte ne marche pas en direct. Pour y voir quand même tes notes, devoirs et emploi du temps, active « Voir mes notes sur mes
          autres appareils » dans Mon compte : ton PC ou ton téléphone Android t’en enverra une copie, en lecture seule. Tes fiches de révision et Pronote,
          eux, marchent sur le site.
        </p>
      ) : android ? (
        <>
          <div className="ed-blocked-actions">
            <a className="btn btn-small btn-primary" href={DOWNLOADS.android} rel="noopener">
              <Download size={14} /> Appli Android (APK)
            </a>
            <a className="btn btn-small" href={`${INSTALL_PAGE}#android`}>
              <Puzzle size={14} /> Ou Firefox + extension
            </a>
          </div>
          <p className="ed-blocked-note">Ouvre le fichier téléchargé et autorise « Installer des applis inconnues ». Pronote, lui, marche toujours sur le site.</p>
        </>
      ) : (
        <>
          <div className="ed-blocked-actions">
            <a className="btn btn-small btn-primary" href={DOWNLOADS.extension} target="_blank" rel="noopener">
              <Puzzle size={14} /> Installer l’extension Sacado
            </a>
            <a className="btn btn-small" href={DOWNLOADS.windows} rel="noopener">
              <Download size={14} /> Ou l’appli Windows
            </a>
          </div>
          <p className="ed-blocked-note">
            Sur le Chrome Web Store, pour Chrome et Edge : un clic, puis actualise cette page. <a href={`${INSTALL_PAGE}#extension`}>Autres navigateurs</a>. Pronote, lui, marche
            toujours sur le site.
          </p>
        </>
      )}
      <button type="button" className="link-btn" onClick={onTry}>
        Essayer quand même sans extension
      </button>
    </div>
  )
}

function PasswordField({
  value,
  onChange,
  show,
  onToggle,
  autoFocus,
  label = 'Mot de passe'
}: {
  value: string
  onChange: (v: string) => void
  show: boolean
  onToggle: () => void
  autoFocus?: boolean
  label?: string
}): ReactNode {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="input-with-button">
        <input autoFocus={autoFocus} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="current-password" />
        <button type="button" className="icon-btn" onClick={onToggle} aria-label={show ? 'Masquer' : 'Afficher'}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </label>
  )
}

function SecurityQuestion({
  status,
  onStatus
}: {
  status: Extract<AuthStatus, { state: 'needs-2fa' }>
  onStatus: (s: AuthStatus) => void
}): ReactNode {
  const [choice, setChoice] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(status.error ?? null)
  const isTotp = status.choices.length === 0
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setChoice(null)
    setError(status.error ?? null)
    bodyRef.current?.scrollTo({ top: 0 })
  }, [status])

  useModalBehavior(busy, () => void api().auth.cancel().then(onStatus))

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const answer = isTotp ? code : choice
    if (!answer || busy) return
    setBusy(true)
    setError(null)
    try {
      onStatus(await api().auth.answer(answer))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const ready = isTotp ? code.length >= 6 : !!choice

  return (
    <div className="qcm-backdrop">
      <form className="qcm-modal" role="dialog" aria-modal="true" aria-labelledby="qcm-title" onSubmit={(e) => void submit(e)}>
        <header className="qcm-head">
          <span className="qcm-head-icon">
            <ShieldQuestion size={22} />
          </span>
          <div>
            <h2 id="qcm-title">Vérification de sécurité</h2>
            <p>EcoleDirecte ne connaît pas encore {thisDevice()}. Réponds comme sur le site officiel : ce n’est demandé qu’une fois.</p>
          </div>
        </header>

        <div className="qcm-body" ref={bodyRef}>
          <div className="qcm-question">{status.question}</div>
          {isTotp ? (
            <input
              className="totp-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="123456"
              aria-label="Code de vérification"
            />
          ) : (
            <div className="qcm-choices" role="radiogroup" aria-labelledby="qcm-title">
              {status.choices.map((c) => (
                <label key={c} className={`qcm-choice ${choice === c ? 'selected' : ''}`}>
                  <input type="radio" name="qcm" checked={choice === c} onChange={() => setChoice(c)} disabled={busy} />
                  <span>{c}</span>
                </label>
              ))}
            </div>
          )}
          {error && <div className="form-error">{error}</div>}
        </div>

        <footer className="qcm-foot">
          <button type="button" className="btn btn-ghost" onClick={() => void api().auth.cancel().then(onStatus)} disabled={busy}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={busy || !ready}>
            {busy ? <Spinner size={16} /> : ready ? 'Valider' : isTotp ? 'Entre le code' : 'Choisis une réponse'}
          </button>
        </footer>
      </form>
    </div>
  )
}

/** Fenêtre par-dessus l'écran : pas de défilement derrière, Échap pour annuler. */
function useModalBehavior(busy: boolean, cancel: () => void): void {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busy) cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}

// ----------------------------------------------------------------- Pronote

type Method = 'credentials' | 'qr' | 'ent'
type School = { url: string; name: string; ent?: boolean }

function PronotePanel({
  saved,
  error: initialError,
  locked,
  onStatus,
  persist = false
}: {
  saved?: SavedPronote
  error?: string
  locked: boolean
  onStatus: (s: AuthStatus) => void
  persist?: boolean
}): ReactNode {
  const quiet = useContext(QuietFocus)
  const desktop = isDesktop() && !!api().pronote.ent
  const [method, setMethod] = useState<Method>('credentials')
  const [school, setSchool] = useState<School | null>(saved ? { url: saved.url, name: saved.school || saved.url } : null)
  const [username, setUsername] = useState(saved?.username ?? '')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [qr, setQr] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState<null | 'login' | 'demo'>(null)
  const [error, setError] = useState<string | null>(initialError ?? null)

  useEffect(() => setError(initialError ?? null), [initialError])

  // Établissement choisi : on regarde s'il passe par un ENT (pour conseiller la bonne méthode).
  useEffect(() => {
    if (!school || school.ent !== undefined) return
    let stale = false
    api()
      .pronote.check(school.url)
      .then((info) => {
        if (stale) return
        setSchool((s) => (s && s.url === school.url ? { ...s, ent: info.ent, name: s.name === s.url ? info.name : s.name } : s))
        if (info.ent) setMethod((m) => (m === 'credentials' ? (desktop ? 'ent' : 'qr') : m))
      })
      .catch(() => undefined)
    return () => {
      stale = true
    }
  }, [school, desktop])

  const run = async (kind: 'login' | 'demo', fn: () => Promise<AuthStatus>): Promise<void> => {
    if (busy || locked) return
    setBusy(kind)
    setError(null)
    try {
      onStatus(await fn())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (method === 'credentials') {
      if (!school || !username.trim() || !password) return
      void run('login', () => api().pronote.login({ method: 'credentials', url: school.url, username, password, remember }))
    } else if (method === 'qr') {
      if (!qr || !/^\d{4}$/.test(pin)) return
      void run('login', () => api().pronote.login({ method: 'qr', qr, pin, remember }))
    } else if (school && api().pronote.ent) {
      void run('login', () => api().pronote.ent!(school.url, remember))
    }
  }

  const ready =
    method === 'credentials' ? !!school && !!username.trim() && !!password : method === 'qr' ? !!qr && /^\d{4}$/.test(pin) : !!school

  const options: Array<{ value: Method; label: ReactNode }> = [
    { value: 'credentials', label: <><KeyRound size={14} /> Identifiants</> },
    { value: 'qr', label: <><QrCode size={14} /> QR code</> }
  ]
  if (desktop) options.push({ value: 'ent', label: <><Building2 size={14} /> ENT</> })

  return (
    <form className="login-form" onSubmit={submit}>
      <fieldset disabled={locked} className="login-fields">
        <div className="pronote-methods">
          <Segmented
            value={method}
            onChange={(m) => {
              setMethod(m)
              // L'erreur d'une autre méthode (identifiants refusés…) ne concerne pas celle-ci.
              setError(null)
            }}
            options={options}
          />
        </div>

        {method !== 'qr' && <SchoolPicker school={school} onPick={setSchool} />}

        {method === 'credentials' && school && (
          <>
            {school.ent && (
              <div className="login-hint warn">
                <TriangleAlert size={15} />
                <span>
                  Cet établissement passe par un ENT : les identifiants de l’ENT ne marchent pas ici. Utilise plutôt le QR code
                  {desktop ? ' ou la connexion ENT' : ''}.
                </span>
              </div>
            )}
            <label className="field">
              <span>Identifiant Pronote</span>
              <input
                autoFocus={!quiet && !username}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                spellCheck={false}
                placeholder="Ton identifiant Pronote"
              />
            </label>
            <PasswordField value={password} onChange={setPassword} show={show} onToggle={() => setShow((v) => !v)} autoFocus={!quiet && !!username} />
          </>
        )}

        {method === 'qr' &&
          (qr ? (
            <>
              <div className="login-hint ok">
                <Check size={15} />
                <span>
                  QR code lu{qrHost(qr) ? ` (${qrHost(qr)})` : ''}.{' '}
                  <button type="button" className="link-btn" onClick={() => setQr(null)}>
                    En lire un autre
                  </button>
                </span>
              </div>
              <label className="field">
                <span>Code à 4 chiffres choisi sur Pronote</span>
                <input
                  className="pin-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus={!quiet}
                  maxLength={4}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                />
              </label>
            </>
          ) : (
            <>
              <ol className="login-steps">
                <li>Ouvre Pronote sur un ordinateur, comme d’habitude (par ton ENT si besoin).</li>
                <li>Clique sur l’icône du QR code en haut de la page, choisis un code à 4 chiffres : le QR code s’affiche.</li>
                <li>Lis ce QR code ici (il ne dure que quelques minutes).</li>
              </ol>
              <QrScanner
                onResult={(text) => {
                  setQr(text)
                  setPin('')
                  setError(null)
                }}
              />
            </>
          ))}

        {method === 'ent' && school && (
          <div className="login-hint">
            <Building2 size={15} />
            <span>Une fenêtre va s’ouvrir sur la page de connexion de ton ENT. Connecte-toi comme d’habitude : Sacado ne voit pas ton mot de passe.</span>
          </div>
        )}

        {!persist && (method === 'qr' ? !!qr : !!school) && (
          <label className="checkbox">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Rester connecté sur {thisDevice()}</span>
          </label>
        )}
        {error && !locked && <div className="form-error">{error}</div>}
        {(method === 'qr' ? !!qr : !!school) && (
          <button className="btn btn-primary btn-block" disabled={!!busy || !ready}>
            {busy === 'login' || locked ? <Spinner size={16} /> : method === 'ent' ? 'Ouvrir la connexion ENT' : 'Se connecter'}
          </button>
        )}

        <div className="login-demo">
          <span>Pas de compte Pronote sous la main ?</span>
          <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => void run('demo', () => api().pronote.login({ method: 'demo' }))}>
            {busy === 'demo' ? <Spinner size={14} /> : <Sparkles size={14} />} Compte de démonstration
          </button>
        </div>
      </fieldset>
    </form>
  )
}

function qrHost(text: string): string | null {
  try {
    return new URL((JSON.parse(text) as { url: string }).url).hostname
  } catch {
    return null
  }
}

function km(m?: number): string {
  // Trouvé par son nom (on cherche autour de lui-même) : la distance ne veut rien dire.
  if (m === undefined || m < 50) return ''
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`
}

/** Choix de l'établissement : recherche par nom, ville ou code postal, autour de soi, ou adresse collée. */
function SchoolPicker({ school, onPick }: { school: School | null; onPick: (s: School | null) => void }): ReactNode {
  const quiet = useContext(QuietFocus)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PronoteSchool[] | null>(null)
  const [busy, setBusy] = useState<null | 'search' | 'near'>(null)
  const [error, setError] = useState<string | null>(null)

  if (school) {
    return (
      <div className="school-chosen">
        <Building2 size={18} />
        <div>
          <div className="school-name">{school.name}</div>
          <div className="school-url">{school.url.replace(/^https:\/\//, '')}</div>
        </div>
        <button type="button" className="link-btn" onClick={() => onPick(null)}>
          Changer
        </button>
      </div>
    )
  }

  const search = async (): Promise<void> => {
    const q = query.trim()
    if (q.length < 2 || busy) return
    setBusy('search')
    setError(null)
    try {
      const list = await api().pronote.search(q)
      setResults(list)
      // Adresse collée et vérifiée : choisie directement.
      if (list.length === 1 && /^https?:|\.(net|fr|com)\b/i.test(q)) onPick({ url: list[0]!.url, name: list[0]!.name })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const nearby = (): void => {
    if (!navigator.geolocation) {
      setError('Position indisponible sur cet appareil : cherche par nom ou par ville.')
      return
    }
    setBusy('near')
    setError(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        api()
          .pronote.nearby(pos.coords.latitude, pos.coords.longitude)
          .then((list) => setResults(list))
          .catch((e: unknown) => setError(errorMessage(e)))
          .finally(() => setBusy(null))
      },
      () => {
        setBusy(null)
        setError('Position refusée ou indisponible : cherche par nom ou par ville.')
      },
      { timeout: 12_000, maximumAge: 600_000 }
    )
  }

  return (
    <div className="school-picker">
      <label className="field">
        <span>Ton établissement</span>
        <div className="input-with-button">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void search()
              }
            }}
            placeholder="Nom du lycée, ville, code postal ou adresse Pronote"
            spellCheck={false}
            autoFocus={!quiet}
          />
          <button type="button" className="icon-btn" onClick={() => void search()} aria-label="Chercher" disabled={!!busy}>
            {busy === 'search' ? <Spinner size={14} /> : <Search size={16} />}
          </button>
        </div>
      </label>
      <button type="button" className="link-btn school-near" onClick={nearby} disabled={!!busy}>
        {busy === 'near' ? <Spinner size={13} /> : <LocateFixed size={14} />} Établissements autour de moi
      </button>
      {error && <div className="form-error">{error}</div>}
      {results && (
        <div className="school-results" role="listbox" aria-label="Établissements trouvés">
          {results.length === 0 && <div className="muted-line">Aucun établissement Pronote trouvé. Essaie la ville, ou colle l’adresse de ton Pronote.</div>}
          {results.map((r) => (
            <button type="button" key={r.url} className="school-result" onClick={() => onPick({ url: r.url, name: r.name })}>
              <span className="school-name">{r.name}</span>
              <span className="school-meta">{[r.city, r.postalCode && !r.city ? r.postalCode : '', km(r.distance)].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function PronoteSecurity({
  status,
  onStatus
}: {
  status: Extract<AuthStatus, { state: 'needs-security' }>
  onStatus: (s: AuthStatus) => void
}): ReactNode {
  const [pin, setPin] = useState('')
  const [deviceName, setDeviceName] = useState(status.defaultDeviceName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(status.error ?? null)

  useEffect(() => setError(status.error ?? null), [status])
  useModalBehavior(busy, () => void api().auth.cancel().then(onStatus))

  const ready = (!status.pin || /^\d{4,8}$/.test(pin)) && (!status.deviceName || deviceName.trim().length > 0)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError(null)
    try {
      onStatus(await api().pronote.security({ pin: status.pin ? pin : undefined, deviceName: status.deviceName ? deviceName : undefined }))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="qcm-backdrop">
      <form className="qcm-modal" role="dialog" aria-modal="true" aria-labelledby="pn-sec-title" onSubmit={(e) => void submit(e)}>
        <header className="qcm-head">
          <span className="qcm-head-icon">
            <ShieldQuestion size={22} />
          </span>
          <div>
            <h2 id="pn-sec-title">Vérification Pronote</h2>
            <p>Ton établissement protège les connexions depuis un nouvel appareil. C’est demandé une seule fois pour {thisDevice()}.</p>
          </div>
        </header>
        <div className="qcm-body">
          {status.pin && (
            <label className="field">
              <span>Ton code PIN Pronote</span>
              <input
                className="pin-input"
                inputMode="numeric"
                autoFocus
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                aria-label="Code PIN Pronote"
              />
            </label>
          )}
          {status.deviceName && (
            <label className="field">
              <span>Nom de cet appareil (il apparaîtra dans ton Pronote)</span>
              <input value={deviceName} maxLength={30} onChange={(e) => setDeviceName(e.target.value)} autoFocus={!status.pin} />
            </label>
          )}
          {error && <div className="form-error">{error}</div>}
        </div>
        <footer className="qcm-foot">
          <button type="button" className="btn btn-ghost" onClick={() => void api().auth.cancel().then(onStatus)} disabled={busy}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={busy || !ready}>
            {busy ? <Spinner size={16} /> : 'Valider'}
          </button>
        </footer>
      </form>
    </div>
  )
}
