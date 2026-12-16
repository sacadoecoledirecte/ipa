// Pages du compte Sacado : connexion, inscription, mot de passe oublié, « Mon compte », confidentialité,
// et l'encadré qui remplace une fiche (ou une séance) tant que l'élève n'est pas connecté.

import { lazy, Suspense, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Eye, EyeOff, GraduationCap, Lock, LogOut, PenLine, Smartphone, Timer, MailCheck, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import { APERCU_SOURCE_LABEL } from '../../../shared/apercu'
import { hasVoie, NIVEAUX, sessionLength, SPECIALITES, specialitesCount, VOIES, type ProfilScolaire, type Voie } from '../../../shared/library'
import { langueOptions, niveauOptions, serieOptions, specialiteOptions, voieOptions } from './choices'
import { Picker } from './Picker'
import {
  AuthError,
  changePassword,
  confirmEmail,
  deleteAccount,
  login,
  logout,
  PASSWORD_MIN,
  resetConfirm,
  resetSend,
  sendVerifyCode,
  signup,
  updateProfile,
  useAccount,
  type Account
} from './auth'
import { apercuReady, refreshApercu, setApercuEnabled, useApercuMeta } from './apercu'
import { Spot } from './Illustrations'
import { findChapter, Link, Loading, useGo } from './Portal'
import { loadCore, schoolLogout, useSchoolAuth } from './school'
import { getMethode, getSchool, loadIndex, paths, useLoad, useStored, type CompteSection } from './store'

// ------------------------------------------------------------ Briques

function useTitle(t: string): void {
  useEffect(() => {
    document.title = `${t} · Sacado`
  }, [t])
}

type Errors = { form?: string; [field: string]: string | undefined }

function errorsOf(e: unknown): Errors {
  if (e instanceof AuthError) return e.field ? { [e.field]: e.message } : { form: e.message }
  return { form: e instanceof Error ? e.message : String(e) }
}

function Field({
  label,
  error,
  hint,
  children
}: {
  label: string
  error?: string
  hint?: string
  children: (id: string, describedBy: string | undefined) => ReactNode
}): ReactNode {
  const id = useId()
  const help = error || hint ? `${id}-help` : undefined
  return (
    <div className={`pt-field ${error ? 'invalid' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children(id, help)}
      {(error || hint) && (
        <span id={help} className={error ? 'pt-field-error' : 'pt-field-hint'}>
          {error || hint}
        </span>
      )}
    </div>
  )
}

function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  describedBy,
  invalid
}: {
  id: string
  value: string
  onChange: (v: string) => void
  autoComplete: 'current-password' | 'new-password'
  describedBy?: string
  invalid?: boolean
}): ReactNode {
  const [show, setShow] = useState(false)
  return (
    <span className="pt-password">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        required
      />
      <button type="button" className="pt-password-eye" onClick={() => setShow(!show)} aria-label={show ? 'Cacher le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show}>
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </span>
  )
}

function FormError({ text }: { text?: string }): ReactNode {
  return text ? (
    <p className="pt-form-error" role="alert">
      {text}
    </p>
  ) : null
}

function CodeInput({ id, value, onChange, describedBy }: { id: string; value: string; onChange: (v: string) => void; describedBy?: string }): ReactNode {
  return (
    <input
      id={id}
      className="pt-code"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      aria-describedby={describedBy}
      placeholder="000000"
      required
    />
  )
}

/** En local seulement (wrangler dev --var MAIL_DEV:log-local-test) : le serveur renvoie le code. */
function DevCode({ code }: { code?: string }): ReactNode {
  return code ? <p className="pt-fineprint">Test en local : le code est {code}.</p> : null
}

// ------------------------------------------------------------ Encadré « connecte-toi »

/** Affiché à la place d'une fiche, d'une séance ou de « Ma méthode » tant que l'élève n'est pas connecté. */
export function AuthGate({ niveau, matiere, chapitre, what }: { niveau?: string; matiere?: string; chapitre?: string; what: string }): ReactNode {
  const auth = useAccount()
  const { data: index } = useLoad(loadIndex, [])
  const here = `${location.pathname}${location.search}`
  const found = index && niveau && matiere ? findChapter(index, niveau, matiere, chapitre) : null
  useTitle(found?.c?.titre ?? 'Connexion')
  if (auth.status === 'loading') return <Loading error={null} />
  return (
    <section className="pt-card pt-gate">
      <Spot name="cadenas" className="pt-gate-art" />
      {found?.c && (
        <div className="pt-gate-chapter">
          <span className="pt-tag">
            {found.m.nom} · {niveau}
          </span>
          <b>{found.c.titre}</b>
          <span>{found.c.resume}</span>
        </div>
      )}
      <h1>Crée ton compte pour {what}</h1>
      <p className="pt-sub">
        Gratuit, sans pub. Ta progression suit sur tous tes appareils.
      </p>
      {auth.status === 'offline' && <p className="pt-form-error">Sacado n’arrive pas à vérifier ton compte : vérifie ta connexion, puis recharge la page.</p>}
      <div className="pt-row">
        <Link to={paths.inscription(here)} className="pt-btn pt-btn-primary pt-btn-big">
          Créer mon compte
        </Link>
        <Link to={paths.connexion(here)} className="pt-btn pt-btn-big">
          J’ai déjà un compte
        </Link>
      </div>
    </section>
  )
}

// ------------------------------------------------------------ Connexion

export function LoginPage({ suite }: { suite: string }): ReactNode {
  const go = useGo()
  const auth = useAccount()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  useTitle('Connexion')

  useEffect(() => {
    if (auth.status === 'in' && !busy) go(suite)
  }, [auth.status, busy, go, suite])

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      await login(email, password)
      go(suite)
    } catch (err) {
      setErrors(errorsOf(err))
      setBusy(false)
    }
  }

  return (
    <section className="pt-auth">
      <form className="pt-card pt-auth-card" onSubmit={(e) => void submit(e)} noValidate>
        <h1>Connexion</h1>
        <p className="pt-sub">Content de te revoir !</p>
        <Field label="Adresse e-mail" error={errors.email}>
          {(id, d) => <input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-describedby={d} required autoFocus />}
        </Field>
        <Field label="Mot de passe" error={errors.password}>
          {(id, d) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="current-password" describedBy={d} />}
        </Field>
        <FormError text={errors.form} />
        <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide" disabled={busy || !email || !password}>
          {busy ? 'Connexion…' : 'Me connecter'}
        </button>
        <div className="pt-auth-links">
          <Link to={paths.oubli}>Mot de passe oublié ?</Link>
          <span>
            Pas encore de compte ? <Link to={paths.inscription(suite)}>Crée-le</Link>
          </span>
        </div>
        <div className="pt-auth-or">
          <span>en plus</span>
        </div>
        <p className="pt-sub pt-auth-school">
          <GraduationCap size={18} />
          <span>
            Une fois connecté, relie Pronote ou EcoleDirecte dans <b>Mon compte</b> : Sacado te dira quels chapitres réviser d’après tes notes, et tu
            auras tes devoirs, ton cahier de textes et ta messagerie au même endroit.
          </span>
        </p>
      </form>
    </section>
  )
}

// ------------------------------------------------------------ Classe, voie, spécialités, langues

export const EMPTY_PROFIL: ProfilScolaire = { niveau: '', voie: '', specialites: [], serie: '', langues: ['anglais'] }

/** Ce qui manque au profil (null : il est complet). */
export function profilProblem(p: ProfilScolaire): string | null {
  if (!p.niveau) return 'Choisis ta classe.'
  const n = specialitesCount(p.niveau, p.voie)
  if (n && p.specialites.length !== n) return `Choisis tes ${n} spécialités.`
  if (p.voie === 'technologique' && !p.serie) return 'Choisis ta série.'
  return null
}

/** Le profil envoyé au serveur : seulement ce qui a du sens pour cette classe (pas de voie avant la 1re). */
export function cleanProfil(p: ProfilScolaire): ProfilScolaire {
  const voie = hasVoie(p.niveau) ? p.voie || 'generale' : ''
  return {
    niveau: p.niveau,
    voie,
    specialites: specialitesCount(p.niveau, voie) ? p.specialites : [],
    serie: voie === 'technologique' ? p.serie : '',
    langues: p.niveau === '6e' ? p.langues.slice(0, 1).filter(Boolean) : p.langues.filter(Boolean)
  }
}

/** Nouvelle classe : la voie et les spécialités repartent de zéro (elles n'existent qu'en 1re et en terminale). */
function withNiveau(p: ProfilScolaire, niveau: string): ProfilScolaire {
  return { ...p, niveau, voie: hasVoie(niveau) ? p.voie || 'generale' : '', specialites: niveau === p.niveau ? p.specialites : [], serie: hasVoie(niveau) ? p.serie : '' }
}

function useReadyLevels(): { ready: Set<string> | undefined; written: (niveau: string) => Set<string> | undefined } {
  const { data: index } = useLoad(loadIndex, [])
  return {
    ready: index ? new Set(index.niveaux.map((n) => n.id)) : undefined,
    written: (niveau) => (index ? new Set(index.niveaux.find((n) => n.id === niveau)?.matieres.map((m) => m.id) ?? []) : undefined)
  }
}

/** Voie, série et spécialités (1re et terminale seulement). */
function VoieFields({ value, set, error }: { value: ProfilScolaire; set: (patch: Partial<ProfilScolaire>) => void; error?: string }): ReactNode {
  const { written } = useReadyLevels()
  const voie = value.voie || 'generale'
  const count = specialitesCount(value.niveau, voie)
  return (
    <>
      <div className="pt-field">
        <span className="pt-label">Ta voie</span>
        <Picker inline label="Ta voie" options={voieOptions()} value={voie} onChange={(v) => set({ voie: v as Voie, specialites: [], serie: '' })} />
      </div>
      {voie === 'technologique' && (
        <div className="pt-field">
          <span className="pt-label">Ta série</span>
          <Picker label="Ta série" options={serieOptions()} value={value.serie} onChange={(v) => set({ serie: v })} invalid={!!error && !value.serie} />
        </div>
      )}
      {count > 0 && (
        <div className="pt-field">
          <span className="pt-label">
            Tes {count} spécialités <span className="pt-label-count">{value.specialites.length}/{count}</span>
          </span>
          <Picker
            inline
            compact
            label={`Tes ${count} spécialités`}
            options={specialiteOptions(written(value.niveau))}
            multiple={{ max: count }}
            value={value.specialites}
            onChange={(v: string[]) => set({ specialites: v })}
          />
        </div>
      )}
    </>
  )
}

/** Langues vivantes A et B (une seule en 6e). */
function LangueFields({ value, set }: { value: ProfilScolaire; set: (patch: Partial<ProfilScolaire>) => void }): ReactNode {
  const lv = (i: number, id: string): void => {
    const l = [...value.langues]
    l[i] = id
    set({ langues: l.filter((x, k) => x && (k === i || x !== id)) })
  }
  const opts = langueOptions()
  return (
    <div className="pt-field-row">
      {(value.niveau === '6e' ? [0] : [0, 1]).map((i) => (
        <div key={i} className="pt-field">
          <span className="pt-label">{i === 0 ? 'Langue vivante A' : 'Langue vivante B'}</span>
          <Picker
            label={i === 0 ? 'Langue vivante A' : 'Langue vivante B'}
            placeholder={i === 0 ? 'Choisis…' : 'Aucune'}
            options={i === 1 ? [{ id: '', label: 'Aucune' }, ...opts.filter((o) => o.id !== value.langues[0])] : opts.filter((o) => o.id !== value.langues[1])}
            value={value.langues[i] ?? ''}
            onChange={(v) => lv(i, v)}
          />
        </div>
      ))}
    </div>
  )
}

/** Tout le profil sur une page (« Mon compte »). */
function ProfilFields({ value, onChange, error }: { value: ProfilScolaire; onChange: (p: ProfilScolaire) => void; error?: string }): ReactNode {
  const { ready } = useReadyLevels()
  const set = (patch: Partial<ProfilScolaire>): void => onChange({ ...value, ...patch })
  return (
    <div className="pt-profil">
      <div className="pt-field">
        <span className="pt-label">Ta classe</span>
        <Picker inline pills label="Ta classe" options={niveauOptions(ready)} value={value.niveau} onChange={(n) => onChange(withNiveau(value, n))} />
      </div>
      {hasVoie(value.niveau) && <VoieFields value={value} set={set} error={error} />}
      <LangueFields value={value} set={set} />
      {error && <span className="pt-field-error">{error}</span>}
    </div>
  )
}

// ------------------------------------------------------------ Inscription (un écran après l'autre)

type SignupStep = 'compte' | 'classe' | 'voie' | 'fin'

export function SignupPage({ suite }: { suite: string }): ReactNode {
  const go = useGo()
  const auth = useAccount()
  const { ready } = useReadyLevels()
  const [form, setForm] = useState({ prenom: '', email: '', password: '', accord: false })
  const [profil, setProfil] = useState<ProfilScolaire>(EMPTY_PROFIL)
  const [step, setStep] = useState<SignupStep>('compte')
  const [dir, setDir] = useState<'next' | 'back'>('next')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [verify, setVerify] = useState<{ devCode?: string } | null>(null)
  useTitle('Créer mon compte')
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]): void => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    if (auth.status === 'in' && !busy && !verify) go(suite)
  }, [auth.status, busy, go, suite, verify])

  const steps: SignupStep[] = ['compte', 'classe', ...(hasVoie(profil.niveau) ? (['voie'] as const) : []), 'fin']
  const at = steps.indexOf(step)
  const move = (to: SignupStep, d: 'next' | 'back'): void => {
    setDir(d)
    setErrors({})
    setStep(to)
  }
  const next = (): void => move(steps[at + 1]!, 'next')
  const back = (): void => move(steps[at - 1]!, 'back')

  const submitCompte = (e: FormEvent): void => {
    e.preventDefault()
    const local: Errors = {}
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) local.email = 'Adresse e-mail pas valide.'
    if (form.password.length < PASSWORD_MIN) local.password = `Au moins ${PASSWORD_MIN} caractères.`
    setErrors(local)
    if (!Object.keys(local).length) next()
  }

  const submitVoie = (e: FormEvent): void => {
    e.preventDefault()
    const problem = profilProblem(cleanProfil(profil))
    if (problem) return setErrors({ profil: problem })
    next()
  }

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!form.accord) return setErrors({ accord: 'Coche la case pour continuer.' })
    setBusy(true)
    setErrors({})
    try {
      const r = await signup({ ...form, ...cleanProfil(profil) })
      if (r.mailSent) setVerify({ devCode: r.devCode })
      else go(suite)
    } catch (err) {
      const errs = errorsOf(err)
      setErrors(errs)
      // Adresse déjà prise, mot de passe refusé : retour au premier écran.
      if (errs.email || errs.password) move('compte', 'back')
    } finally {
      setBusy(false)
    }
  }

  if (verify) return <VerifyStep devCode={verify.devCode} onDone={() => go(suite)} />

  const head = (title: string): ReactNode => (
    <div className="pt-steps-head">
      {at > 0 ? (
        <button type="button" className="pt-steps-back" onClick={back} aria-label="Retour">
          <ArrowLeft size={20} />
        </button>
      ) : (
        <span />
      )}
      <div className="pt-steps-dots" aria-label={`Étape ${at + 1} sur ${steps.length}`}>
        {steps.map((s, i) => (
          <span key={s} className={i < at ? 'done' : i === at ? 'on' : ''} />
        ))}
      </div>
      <span />
      <h1>{title}</h1>
    </div>
  )

  return (
    <section className="pt-auth">
      <div className="pt-card pt-auth-card pt-wizard">
        <div key={step} className={`pt-step pt-step-${dir}`}>
          {step === 'compte' && (
            <form onSubmit={submitCompte} noValidate>
              {head('Créer mon compte')}
              <p className="pt-sub">Gratuit, sans pub.</p>
              <Field label="Adresse e-mail" error={errors.email}>
                {(id, d) => (
                  <input id={id} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" aria-describedby={d} aria-invalid={!!errors.email || undefined} required autoFocus />
                )}
              </Field>
              <Field label="Mot de passe" error={errors.password} hint={`${PASSWORD_MIN} caractères minimum.`}>
                {(id, d) => <PasswordInput id={id} value={form.password} onChange={(v) => set('password', v)} autoComplete="new-password" describedBy={d} invalid={!!errors.password} />}
              </Field>
              <FormError text={errors.form} />
              <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide">
                Continuer <ArrowRight size={18} />
              </button>
              <div className="pt-auth-links">
                <span>
                  Déjà un compte ? <Link to={paths.connexion(suite)}>Connecte-toi</Link>
                </span>
              </div>
            </form>
          )}

          {step === 'classe' && (
            <div>
              {head('Tu es en quelle classe ?')}
              <div className="pt-class-grid">
                {niveauOptions(ready, true).map((n, i) => (
                  <button
                    key={n.id}
                    type="button"
                    className={`pt-class-card ${profil.niveau === n.id ? 'on' : ''}`}
                    style={{ animationDelay: `${i * 35}ms` }}
                    onClick={() => {
                      const p = withNiveau(profil, n.id)
                      setProfil(p)
                      setDir('next')
                      setErrors({})
                      setStep(hasVoie(n.id) ? 'voie' : 'fin')
                    }}
                  >
                    <b>{n.id}</b>
                    <span>{n.label}</span>
                    {ready && !ready.has(n.id) && <small>fiches bientôt</small>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 'voie' && (
            <form onSubmit={submitVoie} noValidate>
              {head(profil.niveau === 'tle' ? 'Ta terminale' : 'Ta première')}
              <div className="pt-profil">
                <VoieFields value={profil} set={(patch) => setProfil((p) => ({ ...p, ...patch }))} error={errors.profil} />
              </div>
              {errors.profil && <p className="pt-form-error">{errors.profil}</p>}
              <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide">
                Continuer <ArrowRight size={18} />
              </button>
            </form>
          )}

          {step === 'fin' && (
            <form onSubmit={(e) => void submit(e)} noValidate>
              {head('Dernière étape')}
              <Field label="Prénom (facultatif)">
                {(id, d) => <input id={id} value={form.prenom} onChange={(e) => set('prenom', e.target.value)} autoComplete="given-name" maxLength={30} aria-describedby={d} autoFocus />}
              </Field>
              <div className="pt-profil">
                <LangueFields value={profil} set={(patch) => setProfil((p) => ({ ...p, ...patch }))} />
              </div>
              <label className={`pt-check ${errors.accord ? 'invalid' : ''}`}>
                <input type="checkbox" checked={form.accord} onChange={(e) => set('accord', e.target.checked)} />
                <span>
                  J’ai lu{' '}
                  <a href={paths.confidentialite} target="_blank" rel="noopener">
                    ce que Sacado garde sur moi
                  </a>
                  . Moins de 15 ans : un parent est d’accord.
                </span>
              </label>
              {errors.accord && <span className="pt-field-error">{errors.accord}</span>}
              <FormError text={errors.form} />
              <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide" disabled={busy}>
                {busy ? 'Création…' : 'Créer mon compte'}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}

/** Après l'inscription : le code reçu par e-mail (on peut le faire plus tard depuis « Mon compte »). */
function VerifyStep({ devCode, onDone }: { devCode?: string; onDone: () => void }): ReactNode {
  const auth = useAccount()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [dev, setDev] = useState(devCode)
  const [resent, setResent] = useState(false)
  const email = auth.status === 'in' ? auth.user.email : ''

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      await confirmEmail(code)
      onDone()
    } catch (err) {
      setErrors(errorsOf(err))
      setBusy(false)
    }
  }

  const resend = async (): Promise<void> => {
    setErrors({})
    try {
      const r = await sendVerifyCode()
      setDev(r.devCode)
      setResent(true)
    } catch (err) {
      setErrors(errorsOf(err))
    }
  }

  return (
    <section className="pt-auth">
      <form className="pt-card pt-auth-card" onSubmit={(e) => void submit(e)} noValidate>
        <span className="pt-gate-icon" aria-hidden="true">
          <MailCheck size={26} />
        </span>
        <h1>Ton compte est créé !</h1>
        <p className="pt-sub">
          Dernière petite étape : on t’a envoyé un code à <b>{email}</b>. Recopie-le pour confirmer ton adresse (regarde aussi dans les indésirables).
        </p>
        <Field label="Code à 6 chiffres" error={errors.form}>
          {(id, d) => <CodeInput id={id} value={code} onChange={setCode} describedBy={d} />}
        </Field>
        <DevCode code={dev} />
        <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide" disabled={busy || code.length !== 6}>
          {busy ? 'Vérification…' : 'Confirmer mon adresse'}
        </button>
        <div className="pt-auth-links">
          <button type="button" className="pt-link" onClick={() => void resend()} disabled={resent}>
            {resent ? 'Nouveau code envoyé' : 'Renvoyer un code'}
          </button>
          <button type="button" className="pt-link" onClick={onDone}>
            Plus tard
          </button>
        </div>
      </form>
    </section>
  )
}

// ------------------------------------------------------------ Mot de passe oublié

export function ForgotPage(): ReactNode {
  const go = useGo()
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [dev, setDev] = useState<string>()
  useTitle('Mot de passe oublié')

  const send = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      const r = await resetSend(email)
      setDev(r.devCode)
      setStep('code')
    } catch (err) {
      setErrors(errorsOf(err))
    } finally {
      setBusy(false)
    }
  }

  const confirm = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (password.length < PASSWORD_MIN) return setErrors({ password: `Au moins ${PASSWORD_MIN} caractères.` })
    setBusy(true)
    setErrors({})
    try {
      await resetConfirm(email, code, password)
      go(paths.home)
    } catch (err) {
      setErrors(errorsOf(err))
      setBusy(false)
    }
  }

  return (
    <section className="pt-auth">
      {step === 'email' ? (
        <form className="pt-card pt-auth-card" onSubmit={(e) => void send(e)} noValidate>
          <h1>Mot de passe oublié</h1>
          <p className="pt-sub">On t’envoie un code par e-mail.</p>
          <Field label="Adresse e-mail" error={errors.email}>
            {(id, d) => <input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-describedby={d} required autoFocus />}
          </Field>
          <FormError text={errors.form} />
          <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide" disabled={busy || !email}>
            {busy ? 'Envoi…' : 'Recevoir un code'}
          </button>
          <div className="pt-auth-links">
            <Link to={paths.connexion()}>Retour à la connexion</Link>
          </div>
        </form>
      ) : (
        <form className="pt-card pt-auth-card" onSubmit={(e) => void confirm(e)} noValidate>
          <h1>Nouveau mot de passe</h1>
          <p className="pt-sub">
            Si un compte existe pour <b>{email}</b>, un code vient d’y être envoyé (regarde aussi dans les indésirables). Il marche 15 minutes.
          </p>
          <Field label="Code à 6 chiffres" error={errors.form}>
            {(id, d) => <CodeInput id={id} value={code} onChange={setCode} describedBy={d} />}
          </Field>
          <DevCode code={dev} />
          <Field label="Nouveau mot de passe" error={errors.password} hint={`Au moins ${PASSWORD_MIN} caractères.`}>
            {(id, d) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="new-password" describedBy={d} invalid={!!errors.password} />}
          </Field>
          <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide" disabled={busy || code.length !== 6 || !password}>
            {busy ? 'Enregistrement…' : 'Changer mon mot de passe'}
          </button>
          <div className="pt-auth-links">
            <button type="button" className="pt-link" onClick={() => setStep('email')}>
              Changer d’adresse ou renvoyer un code
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

// ------------------------------------------------------------ Mon compte

export function AccountPage({ section }: { section: CompteSection | null }): ReactNode {
  const auth = useAccount()
  useTitle(section ? RUBRIQUES[section].title : 'Mon compte')
  if (auth.status !== 'in') return <AuthGate what="voir ton compte" />
  return section ? <AccountSection user={auth.user} section={section} /> : <AccountHome user={auth.user} />
}

/** Les rubriques de « Mon compte » : chacune a sa page (/compte/ecole…), comme les Paramètres de l'appli. */
const RUBRIQUES: Record<CompteSection, { title: string; icon: ReactNode; tint: string }> = {
  ecole: { title: 'EcoleDirecte · Pronote', icon: <GraduationCap size={20} />, tint: 'var(--pt-sky)' },
  classe: { title: 'Ma classe et mes matières', icon: <BookOpen size={20} />, tint: 'var(--pt-mint)' },
  email: { title: 'Adresse e-mail', icon: <MailCheck size={20} />, tint: 'var(--pt-lilac)' },
  'mot-de-passe': { title: 'Mot de passe', icon: <ShieldCheck size={20} />, tint: 'var(--pt-lemon)' },
  supprimer: { title: 'Supprimer mon compte', icon: <Trash2 size={20} />, tint: 'var(--pt-pink)' }
}

function Rubrique({ to, icon, tint, title, summary, danger }: { to: string; icon: ReactNode; tint: string; title: string; summary: string; danger?: boolean }): ReactNode {
  return (
    <Link to={to} className={`pt-rubrique${danger ? ' danger' : ''}`}>
      <span className="pt-rubrique-icon" style={{ background: tint }}>
        {icon}
      </span>
      <span className="pt-rubrique-text">
        <b>{title}</b>
        <span>{summary}</span>
      </span>
      <ChevronRight size={18} className="pt-rubrique-chevron" />
    </Link>
  )
}

function profilSummary(user: Account): string {
  const niveau = NIVEAUX.find((n) => n.id === user.niveau)?.nom
  if (!niveau) return 'Pas encore choisie : Sacado te montre toutes les matières'
  const voie = user.voie ? VOIES[user.voie as Voie].replace('Voie ', 'voie ') : ''
  const spe = (user.specialites ?? []).map((id) => SPECIALITES.find((x) => x.id === id)?.nom ?? id)
  return [`${niveau}${voie ? ` ${voie}` : ''}`, user.serie ?? '', spe.join(', ')].filter(Boolean).join(' · ')
}

function AccountHome({ user }: { user: Account }): ReactNode {
  useStored()
  const go = useGo()
  const school = getSchool()
  const methode = getMethode()
  const created = new Date(user.creeLe).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
  const initial = (user.prenom || user.email).charAt(0).toUpperCase()
  return (
    <div className="pt-settings">
      <section className="pt-settings-profile">
        <span className="pt-avatar pt-avatar-lg" aria-hidden="true">
          {initial}
        </span>
        <span>
          <h1>{user.prenom || 'Mon compte'}</h1>
          <span className="pt-sub">
            {user.email} · compte créé le {created}
          </span>
        </span>
      </section>

      <section className="pt-settings-group" aria-labelledby="g-ecole">
        <h2 id="g-ecole">Mon école</h2>
        <Rubrique
          to={paths.compteSection('ecole')}
          {...RUBRIQUES.ecole}
          summary={school ? `${school === 'pronote' ? 'Pronote' : 'EcoleDirecte'} relié · notes, cahier de textes, messagerie` : 'Pas encore relié : connecte-toi ici'}
        />
      </section>

      <section className="pt-settings-group" aria-labelledby="g-revisions">
        <h2 id="g-revisions">Mes révisions</h2>
        <Rubrique to={paths.compteSection('classe')} {...RUBRIQUES.classe} summary={profilSummary(user)} />
        <Rubrique
          to={paths.methode}
          icon={<Timer size={20} />}
          tint="var(--pt-peach)"
          title="Ma façon de réviser"
          summary={methode ? `Séances de ${sessionLength(methode).work} min, ${sessionLength(methode).pause} min de pause` : '4 questions, 1 minute : pas encore faite'}
        />
      </section>

      <section className="pt-settings-group" aria-labelledby="g-compte">
        <h2 id="g-compte">Mon compte Sacado</h2>
        <Rubrique to={paths.compteSection('email')} {...RUBRIQUES.email} summary={`${user.email} · ${user.verifie ? 'confirmée' : 'à confirmer'}`} />
        <Rubrique to={paths.compteSection('mot-de-passe')} {...RUBRIQUES['mot-de-passe']} summary="Changer ton mot de passe" />
        <Rubrique to={paths.confidentialite} icon={<Lock size={20} />} tint="var(--pt-mint)" title="Confidentialité" summary="Ce que Sacado garde, et où" />
      </section>

      {user.admin && (
        <section className="pt-settings-group" aria-labelledby="g-admin">
          <h2 id="g-admin">Administration</h2>
          <Rubrique
            to={paths.admin()}
            icon={<PenLine size={20} />}
            tint="var(--pt-lilac)"
            title="Modifier la bibliothèque"
            summary="Matières, catégories, fiches, quiz, vidéos et icônes"
          />
        </section>
      )}

      <section className="pt-settings-group" aria-labelledby="g-fin">
        <h2 id="g-fin">Quitter</h2>
        <button
          type="button"
          className="pt-rubrique"
          onClick={() =>
            void logout()
              .catch(() => undefined)
              .then(() => go(paths.home))
          }
        >
          <span className="pt-rubrique-icon" style={{ background: 'var(--pt-lemon)' }}>
            <LogOut size={20} />
          </span>
          <span className="pt-rubrique-text">
            <b>Me déconnecter</b>
            <span>Sur un ordinateur partagé (CDI, salle info) : rien ne reste sur l’appareil, ton école non plus.</span>
          </span>
        </button>
        <Rubrique to={paths.compteSection('supprimer')} {...RUBRIQUES.supprimer} summary="Effacer ton compte, ta méthode et ta progression" danger />
      </section>
    </div>
  )
}

function AccountSection({ user, section }: { user: Account; section: CompteSection }): ReactNode {
  const r = RUBRIQUES[section]
  return (
    <div className="pt-settings pt-settings-sub">
      <Link to={paths.compte} className="pt-settings-back">
        <ArrowLeft size={16} /> Mon compte
      </Link>
      <section className="pt-settings-head">
        <span className="pt-rubrique-icon pt-rubrique-icon-lg" style={{ background: r.tint }}>
          {r.icon}
        </span>
        <h1>{r.title}</h1>
      </section>
      {section === 'ecole' && (
        <>
          <SchoolCard />
          <ApercuCard />
        </>
      )}
      {section === 'classe' && <ProfileCard user={user} />}
      {section === 'email' && <EmailCard user={user} />}
      {section === 'mot-de-passe' && <PasswordCard user={user} />}
      {section === 'supprimer' && <DeleteCard user={user} />}
    </div>
  )
}

function EmailCard({ user }: { user: Account }): ReactNode {
  const [sent, setSent] = useState<{ devCode?: string } | null>(null)
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)

  const send = async (): Promise<void> => {
    setErrors({})
    try {
      setSent(await sendVerifyCode())
    } catch (err) {
      setErrors(errorsOf(err))
    }
  }
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      await confirmEmail(code)
    } catch (err) {
      setErrors(errorsOf(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="pt-card pt-account-card">
      <h2>
        <MailCheck size={20} /> Adresse e-mail
      </h2>
      <p className="pt-account-email">
        <b>{user.email}</b> <span className={`pt-status ${user.verifie ? 'done' : 'redo'}`}>{user.verifie ? 'Confirmée' : 'Pas confirmée'}</span>
      </p>
      {!user.verifie &&
        (sent ? (
          <form className="pt-inline-form" onSubmit={(e) => void submit(e)} noValidate>
            <Field label="Code reçu par e-mail" error={errors.form}>
              {(id, d) => <CodeInput id={id} value={code} onChange={setCode} describedBy={d} />}
            </Field>
            <DevCode code={sent.devCode} />
            <button type="submit" className="pt-btn pt-btn-primary" disabled={busy || code.length !== 6}>
              Confirmer
            </button>
          </form>
        ) : (
          <>
            <p className="pt-sub">Utile si tu oublies ton mot de passe.</p>
            <FormError text={errors.form} />
            <button type="button" className="pt-btn" onClick={() => void send()}>
              Recevoir un code
            </button>
          </>
        ))}
    </section>
  )
}

function ProfileCard({ user }: { user: Account }): ReactNode {
  const [prenom, setPrenom] = useState(user.prenom)
  const [profil, setProfil] = useState<ProfilScolaire>({
    niveau: user.niveau || '',
    voie: user.voie || (hasVoie(user.niveau) ? 'generale' : ''),
    specialites: user.specialites ?? [],
    serie: user.serie ?? '',
    langues: user.langues ?? []
  })
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle')
  const [errors, setErrors] = useState<Errors>({})
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const clean = cleanProfil(profil)
    const problem = profilProblem(clean)
    if (problem) return setErrors({ profil: problem })
    setState('busy')
    setErrors({})
    try {
      await updateProfile({ prenom, ...clean })
      setState('saved')
    } catch (err) {
      setErrors(errorsOf(err))
      setState('idle')
    }
  }
  return (
    <form className="pt-card pt-account-card pt-account-wide" onSubmit={(e) => void submit(e)} noValidate>
      <h2>
        <UserRound size={20} /> Ma classe et mes matières
      </h2>
      <p className="pt-sub">Sacado n’affiche que les fiches de ces matières.</p>
      <Field label="Prénom (facultatif)">
        {(id) => (
          <input
            id={id}
            value={prenom}
            onChange={(e) => {
              setPrenom(e.target.value)
              setState('idle')
            }}
            maxLength={30}
            autoComplete="given-name"
          />
        )}
      </Field>
      <ProfilFields
        value={profil}
        onChange={(p) => {
          setProfil(p)
          setState('idle')
        }}
        error={errors.profil}
      />
      <FormError text={errors.form} />
      <button type="submit" className="pt-btn" disabled={state !== 'idle'}>
        {state === 'busy' ? 'Enregistrement…' : state === 'saved' ? 'Enregistré' : 'Enregistrer'}
      </button>
    </form>
  )
}

function PasswordCard({ user }: { user: Account }): ReactNode {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle')
  const [errors, setErrors] = useState<Errors>({})
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (next.length < PASSWORD_MIN) return setErrors({ next: `Au moins ${PASSWORD_MIN} caractères.` })
    setState('busy')
    setErrors({})
    try {
      await changePassword(user.email, current, next)
      setCurrent('')
      setNext('')
      setState('saved')
    } catch (err) {
      setErrors(errorsOf(err))
      setState('idle')
    }
  }
  return (
    <form className="pt-card pt-account-card" onSubmit={(e) => void submit(e)} noValidate>
      <h2>
        <ShieldCheck size={20} /> Mot de passe
      </h2>
      <Field label="Mot de passe actuel" error={errors.password}>
        {(id, d) => <PasswordInput id={id} value={current} onChange={setCurrent} autoComplete="current-password" describedBy={d} invalid={!!errors.password} />}
      </Field>
      <Field label="Nouveau mot de passe" error={errors.next} hint="Tes autres appareils seront déconnectés.">
        {(id, d) => <PasswordInput id={id} value={next} onChange={setNext} autoComplete="new-password" describedBy={d} invalid={!!errors.next} />}
      </Field>
      <FormError text={errors.form} />
      {state === 'saved' && <p className="pt-form-ok">Mot de passe changé.</p>}
      <button type="submit" className="pt-btn" disabled={state === 'busy' || !current || !next}>
        {state === 'busy' ? 'Enregistrement…' : 'Changer mon mot de passe'}
      </button>
    </form>
  )
}

// ------------------------------------------------------------ EcoleDirecte · Pronote

/** Le formulaire de connexion de l'appli (EcoleDirecte ou Pronote), chargé seulement sur cette page. */
const SchoolLogin = lazy(() => import('../pages/Login').then((m) => ({ default: m.SchoolLogin })))

/** Relier son école, directement depuis le compte. Une fois connecté : l'onglet de l'école apparaît dans le menu. */
function SchoolCard(): ReactNode {
  const [status, setStatus] = useSchoolAuth()
  const [busy, setBusy] = useState(false)
  const account = status?.state === 'logged-in' ? status.account : null
  const name = account?.provider === 'pronote' ? 'Pronote' : 'EcoleDirecte'
  return (
    <section className="pt-card pt-account-card pt-school-card">
      <div className="pt-school-card-head">
        <Spot name="notes" />
        <div>
          <h2>
            <GraduationCap size={20} /> EcoleDirecte · Pronote
          </h2>
          <p className="pt-sub">
            {account
              ? 'Ton école est reliée.'
              : 'Notes, devoirs et messages ici, et Sacado te dit quoi réviser. Tes notes restent sur ton appareil.'}
          </p>
        </div>
      </div>
      {!status || status.state === 'loading' ? (
        <p className="pt-loading">Un instant…</p>
      ) : status.state === 'logged-in' ? (
        <div className="pt-school-on">
          <div className="pt-school-who">
            <span className="pt-school-badge">{name}</span>
            <b>
              {status.account.prenom} {status.account.nom}
            </b>
            <span>
              {status.account.classe}
              {status.account.demo ? ' · compte de démonstration' : ''}
            </span>
          </div>
          <div className="pt-row">
            <a href={paths.ecole} className="pt-btn pt-btn-dark pt-btn-big">
              Ouvrir mon {name} <ArrowRight size={18} />
            </a>
            <button
              type="button"
              className="pt-btn pt-btn-big"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                // Se déconnecter d'EcoleDirecte coupe aussi l'aperçu pour les autres appareils, et l'efface.
                const erase = status.account.provider !== 'pronote' || !!status.account.demo
                void schoolLogout()
                  .then(() => (erase ? setApercuEnabled(false).catch(() => undefined) : undefined))
                  .then(() => window.ed.auth.status())
                  .then(setStatus)
                  .catch(() => undefined)
                  .finally(() => setBusy(false))
              }}
            >
              {busy ? 'Déconnexion…' : `Déconnecter ${name}`}
            </button>
          </div>
        </div>
      ) : (
        <div className="pt-school-login">
          <Suspense fallback={<p className="pt-loading">Un instant…</p>}>
            <SchoolLogin status={status} onStatus={setStatus} embedded />
          </Suspense>
        </div>
      )}
    </section>
  )
}

/**
 * « Voir mes notes sur mes autres appareils » (désactivé par défaut) : l'appareil qui a EcoleDirecte (PC, Android)
 * envoie une copie chiffrée de sa dernière synchro, lue en lecture seule sur l'iPhone (/apercu).
 */
function ApercuCard(): ReactNode {
  const meta = useApercuMeta()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    void refreshApercu()
    // Cet appareil a EcoleDirecte : la copie part après chaque synchro (core/apercu.ts) ; l'état suit, un peu après.
    // (Le cœur est déjà chargé sur cette page par la carte de l'école, juste au-dessus.)
    let alive = true
    let off: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    void loadCore().then(() => {
      if (!alive) return
      off = window.ed.on('sync-updated', (st) => {
        if (st.running) return
        clearTimeout(timer)
        timer = setTimeout(() => void refreshApercu(), 4000)
      })
    })
    return () => {
      alive = false
      off?.()
      clearTimeout(timer)
    }
  }, [])
  const on = !!meta?.enabled
  const toggle = async (next: boolean): Promise<void> => {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      await setApercuEnabled(next)
      // Cet appareil a EcoleDirecte (PC, Android) : la première copie part tout de suite.
      if (next && window.ed?.apercu) {
        const r = await window.ed.apercu.push().catch(() => 'error' as const)
        if (r === 'sent' || r === 'same') setNote('Première copie envoyée depuis cet appareil.')
        await refreshApercu()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const ago = meta?.updatedAt ? new Date(meta.updatedAt).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <section className="pt-card pt-account-card pt-apercu-card" aria-labelledby="apercu-title">
      <h2 id="apercu-title">
        <Smartphone size={20} /> EcoleDirecte sur mes autres appareils
      </h2>
      <label className="pt-apercu-toggle">
        <span>
          <b>Voir mes notes sur mes autres appareils</b>
          <span className="pt-sub">
            Pour ton iPhone, ou un navigateur sans l’extension, où EcoleDirecte ne marche pas en direct : ton PC (appli Windows ou extension) ou ton
            téléphone Android, connecté à EcoleDirecte, envoie après chaque synchro (au plus toutes les 15 minutes) une copie de tes notes, devoirs,
            emploi du temps et vie scolaire. Tu la vois ici, en lecture seule, dans l’onglet EcoleDirecte.
          </span>
        </span>
        <input type="checkbox" role="switch" className="switch" checked={on} disabled={busy || !meta} onChange={(e) => void toggle(e.target.checked)} />
      </label>
      <ul>
        <li>Chiffrée sur ton appareil avec ton mot de passe Sacado : le serveur ne garde qu’un texte illisible. Personne, même nous, ne peut la lire.</li>
        <li>Jamais tes messages. Des fichiers joints, seulement leurs noms : ils s’ouvrent sur ton PC ou ton téléphone.</li>
        <li>
          Effacée quand tu coupes cet interrupteur, quand tu cliques sur « Déconnecter EcoleDirecte », quand tu supprimes ton compte ou réinitialises ton
          mot de passe, et après 90 jours sans mise à jour.
        </li>
      </ul>
      {on && (
        <div className="pt-apercu-state" role="status">
          {apercuReady(meta) ? (
            <>
              <span>
                Dernière copie : le {ago}
                {meta?.source ? ` depuis ${APERCU_SOURCE_LABEL[meta.source]}` : ''}.
              </span>
              <a href={paths.apercu} className="pt-btn pt-btn-dark">
                Ouvrir l’aperçu <ArrowRight size={16} />
              </a>
            </>
          ) : (
            <span>
              Pas encore de copie : ouvre Sacado sur ton PC ou ton téléphone Android, connecté à EcoleDirecte. Elle partira à sa prochaine synchro (en
              général moins de 30 minutes).
            </span>
          )}
        </div>
      )}
      {note && <p className="pt-fineprint">{note}</p>}
      <FormError text={error ?? undefined} />
    </section>
  )
}

function DeleteCard({ user }: { user: Account }): ReactNode {
  const go = useGo()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!confirm('Supprimer ton compte Sacado ? Ta méthode et ta progression seront effacées pour toujours.')) return
    setBusy(true)
    setErrors({})
    try {
      await deleteAccount(user.email, password)
      go(paths.home)
    } catch (err) {
      setErrors(errorsOf(err))
      setBusy(false)
    }
  }
  return (
    <section className="pt-card pt-account-card">
      <h2>
        <Trash2 size={20} /> Supprimer mon compte
      </h2>
      <p className="pt-sub">Ton adresse, ta méthode et ta progression sont effacées du serveur, tout de suite et pour toujours.</p>
      {open ? (
        <form className="pt-inline-form" onSubmit={(e) => void submit(e)} noValidate>
          <Field label="Ton mot de passe, pour confirmer" error={errors.password}>
            {(id, d) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="current-password" describedBy={d} invalid={!!errors.password} />}
          </Field>
          <FormError text={errors.form} />
          <div className="pt-row">
            <button type="submit" className="pt-btn pt-btn-danger" disabled={busy || !password}>
              {busy ? 'Suppression…' : 'Supprimer mon compte'}
            </button>
            <button type="button" className="pt-btn" onClick={() => setOpen(false)}>
              Annuler
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="pt-btn" onClick={() => setOpen(true)}>
          Supprimer mon compte…
        </button>
      )}
    </section>
  )
}

// ------------------------------------------------------------ Confidentialité

export function PrivacyPage(): ReactNode {
  useTitle('Confidentialité')
  return (
    <>
      <section className="pt-page-head">
        <h1>Ce que Sacado garde sur toi</h1>
        <p>En clair, et sans petites lignes.</p>
      </section>
      <section className="pt-card pt-prose">
        <h2>Ce qui est gardé</h2>
        <ul>
          <li>
            Ton <b>adresse e-mail</b> : pour te connecter et t’envoyer un code si tu oublies ton mot de passe. Jamais de pub, jamais revendue ni donnée à
            quelqu’un.
          </li>
          <li>
            Ton <b>mot de passe</b> ne nous arrive jamais : ton navigateur en tire une clé, et le serveur n’en garde qu’une empreinte. Personne, même nous, ne peut
            le lire.
          </li>
          <li>
            Ton <b>prénom</b> (si tu le donnes), ta <b>classe</b>, ta <b>voie</b>, tes <b>spécialités</b> et tes <b>langues</b> : pour ne te montrer que les fiches de tes matières.
          </li>
          <li>
            Si tu relies <b>EcoleDirecte ou Pronote</b> : ta connexion (identifiant et mot de passe EcoleDirecte, ou le jeton de connexion Pronote),{' '}
            <b>chiffrée dans ton navigateur</b> avec une clé tirée de ton mot de passe Sacado, que le serveur ne connaît pas. Elle sert seulement à te
            reconnecter sur tes autres appareils ; personne, même nous, ne peut la lire. Elle est effacée quand tu cliques sur « Déconnecter », quand tu
            supprimes ton compte, ou si tu réinitialises ton mot de passe.
          </li>
          <li>
            Si tu actives <b>« Voir mes notes sur mes autres appareils »</b> (désactivé au départ, dans Mon compte → EcoleDirecte · Pronote) : une copie
            de tes notes, devoirs, emploi du temps et vie scolaire EcoleDirecte, envoyée par ton PC ou ton téléphone Android après chaque synchro (au plus
            toutes les 15 minutes), pour la voir sur ton iPhone. Jamais tes messages ; des fichiers joints, seulement leurs noms. Elle est compressée puis{' '}
            <b>chiffrée dans ton appareil</b> (AES-256) avec la même clé que ta connexion à l’école, tirée de ton mot de passe Sacado : le serveur ne garde
            qu’un texte illisible, avec sa date, sa taille et le type d’appareil qui l’a envoyée. Elle est effacée quand tu coupes l’interrupteur, quand tu
            cliques sur « Déconnecter EcoleDirecte », quand tu supprimes ton compte, si tu réinitialises ton mot de passe, ou après 90 jours sans mise à
            jour.
          </li>
          <li>
            Tes réponses à <b>« Ma façon de réviser »</b>, ta <b>progression</b> (séances faites, scores aux quiz, chapitres à revoir) et tes fiches récentes :
            pour les retrouver sur tous tes appareils.
          </li>
        </ul>
        <h2>Ce qui n’est pas gardé</h2>
        <ul>
          <li>
            Rien de lisible de ce que tu as sur EcoleDirecte ou Pronote : tes notes, ton cahier de textes et tes messages sont lus et résumés{' '}
            <b>sur ton appareil</b> pour te conseiller des chapitres. Ils ne sont jamais envoyés en clair au serveur de Sacado ; seule la copie chiffrée de
            l’aperçu, si tu l’actives, y est gardée. Tes messages et le contenu de tes fichiers joints n’y vont jamais.
          </li>
          <li>Pas de traceur, pas de publicité, pas de mesure d’audience.</li>
          <li>
            Les vidéos de certaines fiches viennent de YouTube. Rien n’est chargé tant que tu ne cliques pas dessus ; ensuite, la vidéo est lue avec le
            lecteur « sans cookies » de YouTube (youtube-nocookie.com), qui reçoit alors ton adresse IP comme n’importe quel site.
          </li>
        </ul>
        <h2>Où et combien de temps</h2>
        <ul>
          <li>Sur les serveurs de Cloudflare (base de données en Europe de l’Ouest). Les e-mails partent par le service Resend.</li>
          <li>Un cookie de connexion reste 90 jours dans ton navigateur (prolongé quand tu reviens). Il ne sert qu’à ça.</li>
          <li>Tu peux tout supprimer quand tu veux depuis « Mon compte ». Un compte sans connexion pendant 2 ans est supprimé automatiquement.</li>
        </ul>
        <h2>Moins de 15 ans ?</h2>
        <p>Demande à un de tes parents s’il est d’accord avant de créer ton compte : c’est ce que prévoit la loi française.</p>
      </section>
    </>
  )
}
