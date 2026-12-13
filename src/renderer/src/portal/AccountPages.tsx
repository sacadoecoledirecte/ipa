// Pages du compte Sacado : connexion, inscription, mot de passe oublié, « Mon compte », confidentialité,
// et l'encadré qui remplace une fiche (ou une séance) tant que l'élève n'est pas connecté.

import { lazy, Suspense, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight, Eye, EyeOff, GraduationCap, Lock, LogOut, Timer, MailCheck, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import { LANGUES, NIVEAUX, SERIES, sessionLength, SPECIALITES, specialitesCount, VOIES, type ProfilScolaire, type Voie } from '../../../shared/library'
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
import { Spot } from './Illustrations'
import { findChapter, Link, Loading, useGo } from './Portal'
import { schoolLogout, useSchoolAuth } from './school'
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
        C’est gratuit et sans pub. Avec ton compte, tu retrouves ta méthode, ta progression et tes chapitres à revoir sur tous tes appareils.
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

const VOIE_LEVELS = new Set(['1re', 'tle'])

export const EMPTY_PROFIL: ProfilScolaire = { niveau: '1re', voie: 'generale', specialites: [], serie: '', langues: ['anglais'] }

/** Ce qui manque au profil (null : il est complet). */
export function profilProblem(p: ProfilScolaire): string | null {
  const n = specialitesCount(p.niveau, p.voie)
  if (n && p.specialites.length !== n) return `Choisis tes ${n} spécialités.`
  if (p.voie === 'technologique' && !p.serie) return 'Choisis ta série.'
  return null
}

/** Le profil envoyé au serveur : seulement ce qui a du sens pour cette classe et cette voie. */
export function cleanProfil(p: ProfilScolaire): ProfilScolaire {
  const voie = VOIE_LEVELS.has(p.niveau) ? p.voie : ''
  return {
    niveau: p.niveau,
    voie,
    specialites: specialitesCount(p.niveau, voie) ? p.specialites : [],
    serie: voie === 'technologique' ? p.serie : '',
    langues: p.langues.filter(Boolean)
  }
}

function ProfilFields({ value, onChange, error }: { value: ProfilScolaire; onChange: (p: ProfilScolaire) => void; error?: string }): ReactNode {
  const { data: index } = useLoad(loadIndex, [])
  const written = new Set(index?.niveaux.find((n) => n.id === value.niveau)?.matieres.map((m) => m.id) ?? [])
  const set = (patch: Partial<ProfilScolaire>): void => onChange({ ...value, ...patch })
  const voie = VOIE_LEVELS.has(value.niveau) ? value.voie : ''
  const count = specialitesCount(value.niveau, voie)
  const lv = (i: number, id: string): void => {
    const l = [...value.langues]
    l[i] = id
    set({ langues: l.filter((x, k) => x && (k === i || x !== id)) })
  }
  return (
    <div className="pt-profil">
      <div className="pt-field-row">
        <Field label="Ta classe">
          {(id) => (
            <select
              id={id}
              value={value.niveau}
              onChange={(e) => set({ niveau: e.target.value, voie: VOIE_LEVELS.has(e.target.value) ? value.voie || 'generale' : '', specialites: [] })}
            >
              {NIVEAUX.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.nom}
                </option>
              ))}
            </select>
          )}
        </Field>
        {VOIE_LEVELS.has(value.niveau) && (
          <Field label="Ta voie">
            {(id) => (
              <select id={id} value={value.voie} onChange={(e) => set({ voie: e.target.value as Voie, specialites: [], serie: '' })}>
                {(Object.keys(VOIES) as Voie[]).map((v) => (
                  <option key={v} value={v}>
                    {VOIES[v]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {voie === 'technologique' && (
          <Field label="Ta série">
            {(id) => (
              <select id={id} value={value.serie} onChange={(e) => set({ serie: e.target.value })}>
                <option value="">Choisis…</option>
                {SERIES.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nom}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
      </div>
      {count > 0 && (
        <fieldset className="pt-picks">
          <legend>
            Tes {count} spécialités <span>{value.specialites.length}/{count}</span>
          </legend>
          <div className="pt-pick-list">
            {SPECIALITES.map((sp) => {
              const on = value.specialites.includes(sp.id)
              const full = !on && value.specialites.length >= count
              return (
                <button
                  key={sp.id}
                  type="button"
                  className={`pt-pick ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  disabled={full}
                  onClick={() => set({ specialites: on ? value.specialites.filter((x) => x !== sp.id) : [...value.specialites, sp.id] })}
                >
                  {sp.nom}
                  {index && !written.has(sp.id) && <small>bientôt</small>}
                </button>
              )
            })}
          </div>
        </fieldset>
      )}
      {value.niveau !== '6e' && (
        <div className="pt-field-row">
          {[0, 1].map((i) => (
            <Field key={i} label={i === 0 ? 'Langue vivante A' : 'Langue vivante B'}>
              {(id) => (
                <select id={id} value={value.langues[i] ?? ''} onChange={(e) => lv(i, e.target.value)}>
                  <option value="">{i === 0 ? 'Choisis…' : 'Aucune'}</option>
                  {LANGUES.map((l) => (
                    <option key={l.id} value={l.id} disabled={value.langues.includes(l.id) && value.langues[i] !== l.id}>
                      {l.nom}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ))}
        </div>
      )}
      {error && <span className="pt-field-error">{error}</span>}
    </div>
  )
}

// ------------------------------------------------------------ Inscription

export function SignupPage({ suite }: { suite: string }): ReactNode {
  const go = useGo()
  const auth = useAccount()
  const [form, setForm] = useState({ prenom: '', email: '', password: '', accord: false })
  const [profil, setProfil] = useState<ProfilScolaire>(EMPTY_PROFIL)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [verify, setVerify] = useState<{ devCode?: string } | null>(null)
  useTitle('Créer mon compte')
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]): void => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    if (auth.status === 'in' && !busy && !verify) go(suite)
  }, [auth.status, busy, go, suite, verify])

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const local: Errors = {}
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) local.email = 'Cette adresse e-mail n’est pas valide.'
    if (form.password.length < PASSWORD_MIN) local.password = `Au moins ${PASSWORD_MIN} caractères.`
    if (!form.accord) local.accord = 'Coche la case pour créer ton compte.'
    const problem = profilProblem(cleanProfil(profil))
    if (problem) local.profil = problem
    setErrors(local)
    if (Object.keys(local).length) return
    setBusy(true)
    try {
      const r = await signup({ ...form, ...cleanProfil(profil) })
      if (r.mailSent) setVerify({ devCode: r.devCode })
      else go(suite)
    } catch (err) {
      setErrors(errorsOf(err))
    } finally {
      setBusy(false)
    }
  }

  if (verify) return <VerifyStep devCode={verify.devCode} onDone={() => go(suite)} />

  return (
    <section className="pt-auth">
      <form className="pt-card pt-auth-card" onSubmit={(e) => void submit(e)} noValidate>
        <h1>Créer mon compte</h1>
        <p className="pt-sub">Gratuit, sans pub. Il te faut juste une adresse e-mail.</p>
        <Field label="Prénom (facultatif)" hint="Pour te dire bonjour, c’est tout.">
          {(id, d) => <input id={id} value={form.prenom} onChange={(e) => set('prenom', e.target.value)} autoComplete="given-name" maxLength={30} aria-describedby={d} />}
        </Field>
        <Field label="Adresse e-mail" error={errors.email} hint="Elle sert seulement à te connecter et à retrouver ton mot de passe.">
          {(id, d) => (
            <input id={id} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" aria-describedby={d} aria-invalid={!!errors.email || undefined} required />
          )}
        </Field>
        <Field label="Mot de passe" error={errors.password} hint={`Au moins ${PASSWORD_MIN} caractères. Une petite phrase, c’est encore mieux.`}>
          {(id, d) => <PasswordInput id={id} value={form.password} onChange={(v) => set('password', v)} autoComplete="new-password" describedBy={d} invalid={!!errors.password} />}
        </Field>
        <ProfilFields value={profil} onChange={setProfil} error={errors.profil} />
        <p className="pt-fineprint">Sacado n’affiche que les fiches de tes matières. Tu pourras changer ça dans « Mon compte ».</p>
        <label className={`pt-check ${errors.accord ? 'invalid' : ''}`}>
          <input type="checkbox" checked={form.accord} onChange={(e) => set('accord', e.target.checked)} />
          <span>
            J’ai lu{' '}
            <a href={paths.confidentialite} target="_blank" rel="noopener">
              ce que Sacado garde sur moi
            </a>
            . Si j’ai moins de 15 ans, un de mes parents est d’accord.
          </span>
        </label>
        {errors.accord && <span className="pt-field-error">{errors.accord}</span>}
        <FormError text={errors.form} />
        <button type="submit" className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide" disabled={busy}>
          {busy ? 'Création du compte…' : 'Créer mon compte'}
        </button>
        <div className="pt-auth-links">
          <span>
            Déjà un compte ? <Link to={paths.connexion(suite)}>Connecte-toi</Link>
          </span>
        </div>
      </form>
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
          <p className="pt-sub">Donne l’adresse de ton compte : on t’envoie un code pour choisir un nouveau mot de passe.</p>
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
      {section === 'ecole' && <SchoolCard />}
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
            <p className="pt-sub">Confirme ton adresse : c’est elle qui te permettra de retrouver ton compte si tu oublies ton mot de passe.</p>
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
    niveau: user.niveau || '1re',
    voie: user.voie || (VOIE_LEVELS.has(user.niveau || '1re') ? 'generale' : ''),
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
              ? 'Ton école est reliée : tes notes, ton cahier de textes et ta messagerie sont dans l’onglet du menu, et Sacado te dit quoi réviser d’après tes notes.'
              : 'Connecte-toi ici avec ton compte EcoleDirecte ou Pronote. Tu retrouves ensuite tes notes, ton cahier de textes et ta messagerie dans le menu, et Sacado te dit quels chapitres réviser. Ta connexion suit ton compte Sacado : sur un autre appareil, connecte-toi juste à Sacado. Tes notes restent sur ton appareil.'}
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
                void schoolLogout()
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
            Tes réponses à <b>« Ma façon de réviser »</b>, ta <b>progression</b> (séances faites, scores aux quiz, chapitres à revoir) et tes fiches récentes :
            pour les retrouver sur tous tes appareils.
          </li>
        </ul>
        <h2>Ce qui n’est pas gardé</h2>
        <ul>
          <li>
            Rien de ce que tu as sur EcoleDirecte ou Pronote : tes notes, ton cahier de textes et tes messages sont lus et résumés <b>sur ton appareil</b>{' '}
            pour te conseiller des chapitres, et ne sont jamais envoyés au serveur de Sacado.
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
