import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  Bell,
  BookOpen,
  BookOpenCheck,
  ChevronRight,
  Cloud,
  Cpu,
  CheckCircle2,
  ExternalLink,
  Gem,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Palette,
  PictureInPicture2,
  Power,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  User,
  XCircle
} from 'lucide-react'
import { defaultSubjectHue, modelLabel } from '../../../shared/subjects'
import {
  CacheKeys,
  type AiKeyProvider,
  type AiModel,
  type AiProvider,
  type AiStatus,
  type GeminiModel,
  type GradesData,
  type HomeworkSummary,
  type SchoolLevel,
  type SiteDetection,
  type Settings as SettingsT
} from '../../../shared/types'
import { SITE_PAGES } from '../../../core/teacherSite'
import { CloudLibraryPanel, librarySummary, useLibrary } from '../components/CloudLibrary'
import { LocalAiSetup } from '../components/LocalAi'
import { useToast } from '../components/Toasts'
import { Card, PageHeader, Segmented, Spinner, SubjectDot, Toggle } from '../components/ui'
import { useApp } from '../lib/context'
import { errorMessage, fmtAgo } from '../lib/format'
import { api } from '../lib/hooks'
import { providerName } from '../lib/provider'
import { isDesktop, thisDevice } from '../lib/platform'
import { siteConcerned, useSiteDetection } from '../lib/teacherSite'
import { portalEnabled } from '../portal/site'

const HUES = [0, 20, 38, 55, 95, 130, 160, 190, 210, 230, 265, 290, 315, 340]

const MODELS: Array<{ id: AiModel; label: string; hint: string }> = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', hint: 'Le meilleur · ≈ 10 à 30 centimes par fiche' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', hint: 'Très bon et plus rapide · ≈ 5 à 15 centimes' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', hint: 'Économique · moins d’1 centime' }
]

/** Modèles Gemini de l'offre gratuite (doc Google, novembre 2026). */
const GEMINI_MODELS: Array<{ id: GeminiModel; label: string; hint: string }> = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', hint: 'Le plus récent et le plus fort · gratuit' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', hint: 'Très bon, version stable · gratuit' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', hint: 'Le plus rapide, un peu moins précis · gratuit' }
]

const ANTHROPIC_KEYS_URL = 'https://console.anthropic.com/settings/keys'
const GEMINI_KEYS_URL = 'https://aistudio.google.com/apikey'

function ExtLink({ url, children }: { url: string; children: ReactNode }): ReactNode {
  return (
    <button type="button" className="link-btn" onClick={() => void api().app.openExternal(url)}>
      {children} <ExternalLink size={12} />
    </button>
  )
}

/** Explications pour obtenir une clé API, selon le moteur. */
function KeySteps({ provider }: { provider: AiKeyProvider }): ReactNode {
  if (provider === 'gemini') {
    return (
      <>
        <strong>Utiliser Gemini (gratuit)</strong>
        <p>
          Gemini est l’IA de Google. Elle marche sur PC, sur le site et sur téléphone, et son offre gratuite suffit pour réviser : pas
          de carte bancaire, juste une limite de demandes par jour. Il te faut une clé API personnelle :
        </p>
        <ol>
          <li>
            Ouvre <ExtLink url={GEMINI_KEYS_URL}>aistudio.google.com/apikey</ExtLink> et connecte-toi avec un compte Google. Google
            réserve son API aux plus de 18 ans : si tu es mineur, demande à un parent de créer la clé avec son compte.
          </li>
          <li>Clique sur « Créer une clé API » (Create API key), puis copie la clé.</li>
          <li>Colle-la ici, une seule fois : elle est chiffrée et reliée à ton compte, tu la retrouves sur tes autres appareils.</li>
        </ol>
      </>
    )
  }
  return (
    <>
      <strong>Utiliser Claude (meilleure qualité, payant)</strong>
      <p>Claude est l’IA d’Anthropic. Il te faut une clé API personnelle :</p>
      <ol>
        <li>
          Crée un compte sur <ExtLink url={ANTHROPIC_KEYS_URL}>console.anthropic.com</ExtLink>. Le compte est réservé aux adultes : si
          tu es mineur, demande à un parent de le créer.
        </li>
        <li>Ajoute un peu de crédit (rubrique Billing). Quelques euros suffisent pour beaucoup de fiches.</li>
        <li>Crée une clé (API Keys → Create Key) et colle-la ici : elle est chiffrée et reliée à ton compte, tu la retrouves sur tes autres appareils.</li>
      </ol>
    </>
  )
}

/** Carte d'explication + saisie de la clé API (utilisée ici et sur la page Révisions). */
export function AiKeySetup({ provider, onSaved }: { provider: AiKeyProvider; onSaved: (s: AiStatus) => void }): ReactNode {
  const toast = useToast()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const s = await api().ai.setKey(provider, key)
      setKey('')
      toast(`Clé enregistrée : ${provider === 'gemini' ? 'Gemini' : 'Claude'} est prêt ✨`, 'success')
      onSaved(s)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ai-setup">
      <div className="ai-setup-icon">{provider === 'gemini' ? <Gem size={20} /> : <Sparkles size={20} />}</div>
      <div className="ai-setup-body">
        <KeySteps provider={provider} />
        <form className="ai-key-form" onSubmit={(e) => void submit(e)}>
          <KeyRound size={16} className="muted-icon" />
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={provider === 'gemini' ? 'Ta clé Gemini' : 'sk-ant-…'}
            aria-label={provider === 'gemini' ? 'Clé API Gemini' : 'Clé API Anthropic'}
            autoComplete="off"
            spellCheck={false}
          />
          <button className="btn btn-primary" disabled={busy || key.trim().length < 20}>
            {busy ? <Spinner size={14} /> : null} Enregistrer
          </button>
        </form>
        {error && <div className="form-error">{error}</div>}
      </div>
    </div>
  )
}

/** Clé enregistrée : choix du modèle, et gestion de la clé (Claude ou Gemini). */
function CloudAiPanel({
  provider,
  settings: s,
  shared,
  update,
  onChangeKey,
  onCleared
}: {
  provider: AiKeyProvider
  settings: SettingsT
  /** Sacado Cloud actif : la clé suit le compte sur ses autres appareils. */
  shared: boolean
  update: (p: Partial<SettingsT>) => Promise<void>
  onChangeKey: () => void
  onCleared: (st: AiStatus) => void
}): ReactNode {
  const gemini = provider === 'gemini'
  const models = gemini ? GEMINI_MODELS : MODELS
  const current = gemini ? s.ai.geminiModel : s.ai.model
  const pick = (id: string): void =>
    void update({ ai: gemini ? { ...s.ai, geminiModel: id as GeminiModel } : { ...s.ai, model: id as AiModel } })
  return (
    <div className="settings-list">
      <div className="ai-ok">
        <KeyRound size={15} /> Clé API {gemini ? 'Gemini' : 'Anthropic'} enregistrée, chiffrée
        {shared ? ' et reliée à ton compte : tu la retrouves sur tes autres appareils.' : ` sur ${thisDevice()} (Sacado Cloud désactivé : elle reste ici).`}
      </div>
      <div className="model-list">
        {models.map((m, i) => (
          <label key={m.id} className={`model ${current === m.id ? 'selected' : ''}`}>
            <input type="radio" name={`model-${provider}`} checked={current === m.id} onChange={() => pick(m.id)} />
            <div>
              <div className="toggle-label">
                {m.label}
                {i === 0 && <span className="pill pill-accent pill-small">Recommandé</span>}
              </div>
              <div className="toggle-hint">{m.hint}</div>
            </div>
          </label>
        ))}
      </div>
      {gemini ? (
        <p className="setting-note">
          Gratuit dans les limites de Google ; si un modèle est saturé, Sacado passe au suivant. Ta clé :{' '}
          <ExtLink url={GEMINI_KEYS_URL}>aistudio.google.com</ExtLink>.
        </p>
      ) : (
        <p className="setting-note">
          Payant, sur ton compte Anthropic : <ExtLink url={ANTHROPIC_KEYS_URL}>console.anthropic.com</ExtLink>.
        </p>
      )}
      <div className="modal-actions">
        <button className="btn" onClick={onChangeKey}>
          Changer de clé
        </button>
        <button
          className="btn btn-danger"
          onClick={() => {
            const where = shared ? 'de ton compte (sur tous tes appareils)' : `de ${thisDevice()}`
            if (confirm(`Supprimer la clé API ${gemini ? 'Gemini' : 'Anthropic'} ${where} ?`)) void api().ai.clearKey(provider).then(onCleared)
          }}
        >
          Supprimer la clé
        </button>
      </div>
    </div>
  )
}

function useSubjects(): Array<{ name: string; code: string }> {
  const [list, setList] = useState<Array<{ name: string; code: string }>>([])
  useEffect(() => {
    void (async () => {
      const map = new Map<string, string>()
      const [hw, grades, keys] = await Promise.all([
        api().cache.get<HomeworkSummary[]>(CacheKeys.homework),
        api().cache.get<GradesData>(CacheKeys.grades),
        api().cache.keys('edt:')
      ])
      for (const h of hw?.data ?? []) map.set(h.subject, h.subjectCode)
      for (const g of grades?.data.grades ?? []) map.set(g.subject, g.subjectCode)
      for (const k of keys) {
        const c = await api().cache.get<Array<{ subject: string; subjectCode: string; type: string }>>(k)
        for (const l of c?.data ?? []) if (l.type !== 'CONGE' && l.subject !== 'Autre') map.set(l.subject, l.subjectCode)
      }
      setList([...map.entries()].map(([name, code]) => ({ name, code })).sort((a, b) => a.name.localeCompare(b.name)))
    })()
  }, [])
  return list
}

/** Rubriques des Paramètres : chacune a sa page (/parametres/alertes…), avec un bouton retour. */
type SectionId = 'alertes' | 'revisions' | 'cloud' | 'apparence' | 'synchro' | 'site' | 'windows' | 'compte'

interface SectionDef {
  id: SectionId
  title: string
  /** Rubrique sans objet ici (fenêtres : seulement dans l'appli Windows). */
  hidden?: boolean
  icon: ReactNode
  /** Teinte de la pastille de l'icône. */
  hue: number
  /** Résumé du réglage actuel, sous le titre. */
  summary: string
  content: ReactNode
}

/** Les rubriques rangées en sections (la rubrique Compte est la carte du profil, en haut). */
const SETTINGS_GROUPS: { title: string; ids: SectionId[] }[] = [
  { title: 'Mon école', ids: ['synchro', 'alertes', 'site'] },
  { title: 'Révisions', ids: ['revisions', 'cloud'] },
  { title: 'L’appli', ids: ['apparence', 'windows'] }
]

const PROVIDER_LABEL: Record<AiProvider, string> = { local: 'IA gratuite sur ton PC', gemini: 'Gemini', claude: 'Claude' }

export function Settings(): ReactNode {
  const { account, photo, params, navigate, back } = useApp()
  const toast = useToast()
  const [s, setS] = useState<SettingsT | null>(null)
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [changingKey, setChangingKey] = useState(false)
  const [version, setVersion] = useState('')
  const subjects = useSubjects()
  const [library, setLibrary] = useLibrary()
  const [detection] = useSiteDetection()
  const readOnly = api().readOnly

  useEffect(() => {
    void api().settings.get().then(setS)
    void api().ai.status().then(setAi)
    void api().app.version().then(setVersion)
    const offKeys = api().on('data-changed', (what) => what === 'keys' && void api().ai.status().then(setAi))
    const offSettings = api().on('settings-changed', setS)
    return () => {
      offKeys()
      offSettings()
    }
  }, [])

  if (!s || !ai) {
    return (
      <div className="page-loading">
        <Spinner size={22} />
      </div>
    )
  }

  const update = async (patch: Partial<SettingsT>): Promise<void> => {
    const previous = s
    setS({ ...s, ...patch, notify: { ...s.notify, ...(patch.notify ?? {}) }, revision: { ...s.revision, ...(patch.revision ?? {}) } })
    try {
      setS(await api().settings.set(patch))
    } catch (e) {
      setS(previous)
      toast(errorMessage(e), 'error')
    }
  }
  const notify = (key: keyof SettingsT['notify'], value: boolean): void => {
    void update({ notify: { ...s.notify, [key]: value } })
  }
  const toggleDay = (d: number): void => {
    const days = s.revision.days.includes(d) ? s.revision.days.filter((x) => x !== d) : [...s.revision.days, d]
    void update({ revision: { ...s.revision, days } })
  }
  const setProvider = async (provider: AiProvider): Promise<void> => {
    setChangingKey(false)
    await update({ ai: { ...s.ai, provider } })
    setAi(await api().ai.status())
  }
  const setHue = (name: string, hue: number | null): void => {
    const next = { ...s.subjectHues }
    if (hue === null) delete next[name]
    else next[name] = hue
    void update({ subjectHues: next })
  }

  const ts = s.teacherSite
  // Site de M. Didrit : seulement pour ses élèves (ou si des cahiers ont été choisis à la main).
  const concerned = siteConcerned(detection, ts)
  const { showGradeValue: _shown, teacherSite: siteAlert, ...alerts } = s.notify
  const alertsOn = Object.values(alerts).filter(Boolean).length + (concerned && siteAlert ? 1 : 0)
  const themeLabel = s.theme === 'system' ? 'thème du système' : s.theme === 'light' ? 'thème clair' : 'thème sombre'
  const aiLabel =
    s.ai.provider === 'local'
      ? PROVIDER_LABEL.local
      : `${PROVIDER_LABEL[s.ai.provider]} · ${modelLabel(s.ai.provider === 'gemini' ? s.ai.geminiModel : s.ai.model)}`

  const sections: SectionDef[] = [
    {
      id: 'alertes',
      title: 'Alertes',
      icon: <Bell size={19} />,
      hue: 28,
      summary: `${alertsOn} alerte${alertsOn > 1 ? 's' : ''} activée${alertsOn > 1 ? 's' : ''} · rappels à ${s.reminderHour} h`,
      content: (
          <Card>
            <div className="settings-list">
              <Toggle label="Nouveaux devoirs" checked={s.notify.homework} onChange={(v) => notify('homework', v)} />
              <Toggle label="Contrôles annoncés" checked={s.notify.tests} onChange={(v) => notify('tests', v)} />
              <Toggle label="Nouvelles notes" checked={s.notify.grades} onChange={(v) => notify('grades', v)} />
              <Toggle
                label="Afficher la note dans l’alerte"
                checked={s.notify.showGradeValue}
                disabled={!s.notify.grades}
                onChange={(v) => notify('showGradeValue', v)}
              />
              <Toggle label="Nouveaux messages" checked={s.notify.messages} onChange={(v) => notify('messages', v)} />
              <Toggle label="Cours annulés" hint="Pour les 2 prochaines semaines." checked={s.notify.timetable} onChange={(v) => notify('timetable', v)} />
              <Toggle
                label="Rappel la veille au soir"
                hint="Devoirs et tâches du lendemain pas encore cochés."
                checked={s.notify.eveningReminder}
                onChange={(v) => notify('eveningReminder', v)}
              />
              <div className="setting-row">
                <span>Heure des rappels</span>
                <select className="select" value={s.reminderHour} onChange={(e) => void update({ reminderHour: Number(e.target.value) })}>
                  {[16, 17, 18, 19, 20, 21].map((h) => (
                    <option key={h} value={h}>
                      {h}h00
                    </option>
                  ))}
                </select>
              </div>
              {concerned && (
                <Toggle
                  label="Site du prof"
                  hint="Nouvelle séance, exercices ou interro publiés sur didrit.fr."
                  checked={s.notify.teacherSite}
                  disabled={!s.teacherSite.enabled}
                  onChange={(v) => notify('teacherSite', v)}
                />
              )}
              {!isDesktop() && (
                <p className="setting-note">
                  Sur le site et le téléphone, les alertes n’arrivent que si Sacado est ouvert ou en arrière-plan.
                </p>
              )}
              <button
                className="btn"
                onClick={() => void api().app.testNotification().catch((e: unknown) => toast(errorMessage(e), 'error'))}
              >
                <Bell size={15} /> Tester une alerte
              </button>
            </div>
          </Card>
      )
    },
    {
      id: 'revisions',
      title: 'Révisions et IA',
      icon: <Sparkles size={19} />,
      hue: 265,
      summary: `${aiLabel}${ai.configured ? '' : ' · à configurer'}${s.revision.enabled ? ' · rappels avant les contrôles' : ''}`,
      content: (
        <>
          <Card title="Rappels avant les contrôles" icon={<BookOpenCheck size={17} />}>
            <div className="settings-list">
              <Toggle
                label="Me rappeler de réviser avant chaque contrôle"
                checked={s.revision.enabled}
                onChange={(v) => void update({ revision: { ...s.revision, enabled: v } })}
              />
              <div className={`setting-row ${s.revision.enabled ? '' : 'disabled'}`}>
                <span>Quand ?</span>
                <div className="day-chips">
                  {[7, 3, 2, 1].map((d) => (
                    <button
                      key={d}
                      className={`evo-chip ${s.revision.days.includes(d) ? 'on' : ''}`}
                      onClick={() => toggleDay(d)}
                      disabled={!s.revision.enabled}
                    >
                      {d === 1 ? 'la veille' : `J-${d}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          <Card title="Moteur d’IA" icon={<Sparkles size={17} />}>
            <Segmented<AiProvider>
              value={s.ai.provider}
              onChange={(v) => void setProvider(v)}
              options={[
                { value: 'local', label: <><Cpu size={14} /> Gratuite, sur PC</> },
                { value: 'gemini', label: <><Gem size={14} /> Gemini (gratuite)</> },
                { value: 'claude', label: <><Sparkles size={14} /> Claude (payante)</> }
              ]}
            />
            <div className="provider-body">
            {s.ai.provider === 'local' ? (
              <LocalAiSetup onReady={setAi} />
            ) : !ai.keys[s.ai.provider] || changingKey ? (
              <AiKeySetup
                key={s.ai.provider}
                provider={s.ai.provider}
                onSaved={(st) => {
                  setAi(st)
                  setChangingKey(false)
                }}
              />
            ) : (
              <CloudAiPanel
                provider={s.ai.provider}
                settings={s}
                shared={ai.keysShared === true}
                update={update}
                onChangeKey={() => setChangingKey(true)}
                onCleared={setAi}
              />
            )}
            </div>
          </Card>
        </>
      )
    },
    {
      id: 'cloud',
      title: 'Sacado Cloud',
      icon: <Cloud size={19} />,
      hue: 205,
      summary: librarySummary(library),
      content: <CloudLibraryPanel status={library} onStatus={setLibrary} />
    },
    {
      id: 'synchro',
      title: 'Synchronisation',
      icon: <RefreshCw size={19} />,
      hue: 190,
      summary: `Nouveautés vérifiées toutes les ${s.syncMinutes} minutes`,
      content: (
          <Card>
            <div className="settings-list">
              <div className="setting-row">
                <span>Vérifier les nouveautés toutes les</span>
                <select className="select" value={s.syncMinutes} onChange={(e) => void update({ syncMinutes: Number(e.target.value) })}>
                  {[10, 15, 20, 30, 45, 60].map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Card>
      )
    },
    {
      id: 'site',
      title: 'Site de M. Didrit',
      icon: <Globe size={19} />,
      hue: 130,
      hidden: !concerned,
      summary: !ts.enabled ? 'Désactivé' : ts.auto ? 'Cahiers choisis selon ta classe' : `${ts.urls.length} cahier${ts.urls.length > 1 ? 's' : ''} choisi${ts.urls.length > 1 ? 's' : ''}`,
      content: <TeacherSiteCard settings={s} update={update} />
    },
    {
      id: 'windows',
      title: 'Démarrage et fenêtres',
      icon: <Power size={19} />,
      hue: 210,
      hidden: !isDesktop(),
      summary:
        [s.launchAtStartup ? 'Lancé avec Windows' : '', s.closeToTray ? 'reste en arrière-plan' : '', s.mini.visible ? 'mini-fenêtre' : '']
          .filter(Boolean)
          .join(' · ') || 'Lancement, fermeture, mini-fenêtre',
      content: (
          <Card>
            <div className="settings-list">
              <Toggle
                label="Lancer Sacado avec Windows"
                hint="Discrètement, près de l’horloge."
                checked={s.launchAtStartup}
                onChange={(v) => void update({ launchAtStartup: v })}
              />
              <Toggle
                label="Garder Sacado ouvert en arrière-plan"
                hint="Fermer la fenêtre la réduit près de l’horloge au lieu de quitter."
                checked={s.closeToTray}
                onChange={(v) => void update({ closeToTray: v })}
              />
              <Toggle
                label={
                  <>
                    <PictureInPicture2 size={14} /> Mini-fenêtre « prochain cours »
                  </>
                }
                hint="Toujours au premier plan."
                checked={s.mini.visible}
                onChange={(v) => void api().app.toggleMini(v)}
              />
            </div>
          </Card>
      )
    },
    {
      id: 'apparence',
      title: 'Apparence',
      icon: <Palette size={19} />,
      hue: 330,
      summary: `${themeLabel} · couleurs des matières`,
      content: (
          <Card>
            <div className="appearance-row">
              <div className="src-group-title">Thème</div>
              <Segmented<SettingsT['theme']>
                value={s.theme}
                onChange={(v) => void update({ theme: v })}
                options={[
                  { value: 'system', label: <><Monitor size={14} /> Système</> },
                  { value: 'light', label: <><Sun size={14} /> Clair</> },
                  { value: 'dark', label: <><Moon size={14} /> Sombre</> }
                ]}
              />
            </div>
            {subjects.length > 0 && (
              <div className="colors">
                <div className="src-group-title">Couleurs des matières</div>
                {subjects.map(({ name, code }) => {
                  const custom = s.subjectHues[name]
                  const current = custom ?? defaultSubjectHue(name, code)
                  return (
                    <div key={name} className="color-row">
                      <span className="color-name">
                        <SubjectDot name={name} code={code} /> {name}
                      </span>
                      <div className="swatches">
                        {HUES.map((h) => (
                          <button
                            key={h}
                            className={`swatch ${Math.abs(current - h) < 6 ? 'on' : ''}`}
                            style={{ background: `hsl(${h} 65% var(--sl))` }}
                            onClick={() => setHue(name, h)}
                            aria-label={`Teinte ${h}`}
                          />
                        ))}
                        <button className="icon-btn" title="Couleur automatique" onClick={() => setHue(name, null)} disabled={custom === undefined}>
                          <RotateCcw size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
      )
    },
    {
      id: 'compte',
      title: 'Compte',
      icon: <User size={19} />,
      hue: 45,
      summary: `${account.prenom} ${account.nom} · ${readOnly ? 'aperçu en lecture seule' : 'se déconnecter'}`,
      content: (
        <>
          <Card>
            <div className="account-card">
              {photo ? <img className="avatar avatar-lg" src={photo} alt="" /> : <div className="avatar avatar-lg">{account.prenom[0]}</div>}
              <div>
                <div className="account-name">
                  {account.prenom} {account.nom}
                </div>
                <div className="account-sub">{[account.classe, account.etablissement].filter(Boolean).join(' · ')}</div>
                <div className="account-sub">
                  {readOnly ? (
                    <>Aperçu EcoleDirecte en lecture seule · copie envoyée par {readOnly.from}</>
                  ) : account.demo ? (
                    <>Compte de démonstration Pronote · données fictives, rien n’est envoyé</>
                  ) : (
                    <>
                      {providerName(account)} · année {account.anneeScolaire} · identifiant {account.identifiant}
                    </>
                  )}
                </div>
              </div>
            </div>
            {readOnly ? (
              // Aperçu : rien à déconnecter ici ; l'aperçu se règle dans le compte Sacado.
              <a className="btn" href="/compte/ecole">
                <Lock size={15} /> Réglages de l’aperçu
              </a>
            ) : (
              <button className="btn btn-danger" onClick={() => void api().auth.logout()}>
                <LogOut size={15} /> Se déconnecter
              </button>
            )}
          </Card>
        </>
      )
    }
  ]

  // Aperçu en lecture seule : seulement l'apparence de cet appareil et le compte.
  const visible = sections.filter((x) => !x.hidden && (!readOnly || x.id === 'apparence' || x.id === 'compte'))
  const current = visible.find((x) => x.id === params.section)
  const about = (
    <p className="about">
      Sacado {version} · Application indépendante, non affiliée à EcoleDirecte (Aplim), ni à Pronote (Index Éducation).
    </p>
  )

  // Une rubrique : sa page à elle, avec le retour vers la liste.
  if (current) {
    return (
      <div className="page-settings settings-sub" style={{ '--h': current.hue } as CSSProperties}>
        <button className="link-btn back" onClick={() => back('parametres')}>
          <ArrowLeft size={14} /> Paramètres
        </button>
        <PageHeader title={current.title} subtitle={current.summary} />
        <div className="settings-section">{current.content}</div>
        {current.id === 'compte' && about}
      </div>
    )
  }

  // La liste des rubriques.
  return (
    <div className="page-settings">
      <PageHeader title="Paramètres" />
      <button className="settings-profile" onClick={() => navigate('parametres', { section: 'compte' })}>
        {photo ? <img className="avatar avatar-lg" src={photo} alt="" /> : <span className="avatar avatar-lg">{account.prenom[0]}</span>}
        <span className="settings-profile-text">
          <strong>
            {account.prenom} {account.nom}
          </strong>
          <span>{[account.classe, account.etablissement].filter(Boolean).join(' · ')}</span>
        </span>
        <ChevronRight size={18} className="settings-chevron" />
      </button>
      {SETTINGS_GROUPS.map((g) => {
        const items = g.ids.map((id) => visible.find((x) => x.id === id)).filter((x): x is SectionDef => !!x)
        if (!items.length) return null
        return (
          <section key={g.title} className="settings-group">
            <h2 className="settings-group-title">{g.title}</h2>
            <nav className="settings-cats" aria-label={g.title}>
              {items.map((x) => (
                <button key={x.id} className="settings-cat" style={{ '--h': x.hue } as CSSProperties} onClick={() => navigate('parametres', { section: x.id })}>
                  <span className="settings-cat-icon">{x.icon}</span>
                  <span className="settings-cat-text">
                    <strong>{x.title}</strong>
                    <span>{x.summary}</span>
                  </span>
                  <ChevronRight size={18} className="settings-chevron" />
                </button>
              ))}
            </nav>
          </section>
        )
      })}
      {/* Site : le compte Sacado (fiches de révision, matières, méthode) est sur le portail. */}
      {portalEnabled() && (
        <section className="settings-group">
          <h2 className="settings-group-title">Sacado</h2>
          <nav className="settings-cats" aria-label="Sacado">
            <a className="settings-cat" style={{ '--h': 24 } as CSSProperties} href="/compte">
              <span className="settings-cat-icon">
                <BookOpen size={19} />
              </span>
              <span className="settings-cat-text">
                <strong>Mon compte Sacado</strong>
                <span>Fiches de révision, mes matières, ma méthode</span>
              </span>
              <ChevronRight size={18} className="settings-chevron" />
            </a>
          </nav>
        </section>
      )}
      {about}
    </div>
  )
}

const LEVELS: Record<SchoolLevel, string> = { seconde: 'Seconde', premiere: 'Première', terminale: 'Terminale' }

function Check({ ok }: { ok: boolean }): ReactNode {
  return ok ? <CheckCircle2 size={15} className="tone-good" /> : <XCircle size={15} className="muted-icon" />
}

/** Ce que Sacado a trouvé : établissement, classe, M. Didrit dans les cours de l'élève. */
function DetectionView({ detection, busy, onCheck }: { detection: SiteDetection | null; busy: boolean; onCheck: () => void }): ReactNode {
  return (
    <div className="site-detect">
      {!detection ? (
        <p className="setting-note">La vérification se fait après la première synchronisation.</p>
      ) : (
        <ul className="site-detect-list">
          <li>
            <Check ok={detection.school} />
            <span>
              Établissement : <strong>{detection.schoolName || '—'}</strong>
            </span>
          </li>
          <li>
            <Check ok={detection.level !== null} />
            <span>
              Classe : <strong>{detection.className || '—'}</strong>
              {detection.level ? ` (${LEVELS[detection.level]})` : ' (niveau non reconnu)'}
            </span>
          </li>
          <li>
            <Check ok={detection.subjects.length > 0} />
            <span>
              M. Didrit :{' '}
              <strong>{detection.subjects.length ? detection.subjects.join(', ') : 'pas trouvé dans tes cours'}</strong>
              {detection.sources.length > 0 && <span className="muted"> · vu dans : {detection.sources.join(', ')}</span>}
            </span>
          </li>
          <li>
            <Check ok={detection.pages.length > 0} />
            <span>
              {detection.pages.length ? (
                <>
                  Cahiers suivis : <strong>{detection.pages.map((pg) => pg.label).join(', ')}</strong>
                </>
              ) : (
                detection.reason
              )}
            </span>
          </li>
        </ul>
      )}
      <div className="site-detect-actions">
        <button className="btn btn-small" onClick={onCheck} disabled={busy}>
          {busy ? <Spinner size={14} /> : <RefreshCw size={14} />} Vérifier maintenant
        </button>
        {detection && <span className="muted">vérifié {fmtAgo(detection.checkedAt)}</span>}
      </div>
    </div>
  )
}

/** Site de M. Didrit (didrit.fr) : réservé aux élèves de La Salle Passy Buzenval qui l'ont comme prof. */
function TeacherSiteCard({ settings: s, update }: { settings: SettingsT; update: (p: Partial<SettingsT>) => Promise<void> }): ReactNode {
  const toast = useToast()
  const [detection, recheck, busy] = useSiteDetection()
  const ts = s.teacherSite
  const set = (patch: Partial<SettingsT['teacherSite']>): void => void update({ teacherSite: { ...ts, ...patch } })
  const check = (): void => {
    recheck().catch((e: unknown) => toast(errorMessage(e), 'error'))
  }
  return (
    <Card>
      <div className="settings-list">
        <Toggle
          label="Cahiers de texte de didrit.fr"
          hint="Séances, exercices et interros, avec tes devoirs."
          checked={ts.enabled}
          onChange={(v) => set({ enabled: v })}
        />
        {ts.enabled && (
          <>
            <Segmented<'auto' | 'manual'>
              value={ts.auto ? 'auto' : 'manual'}
              onChange={(v) =>
                set({
                  auto: v === 'auto',
                  // Passage en manuel : on part de ce qui a été détecté.
                  urls: v === 'manual' && ts.urls.length === 0 ? (detection?.pages.map((pg) => pg.url) ?? []) : ts.urls
                })
              }
              options={[
                { value: 'auto', label: 'Selon ma classe' },
                { value: 'manual', label: 'Choisir' }
              ]}
            />
            {ts.auto ? (
              <DetectionView detection={detection} busy={busy} onCheck={check} />
            ) : (
              <div className="site-pages">
                {SITE_PAGES.map((pg) => (
                  <label key={pg.url} className="checkbox">
                    <input
                      type="checkbox"
                      checked={ts.urls.includes(pg.url)}
                      onChange={(e) =>
                        set({ urls: e.target.checked ? [...ts.urls, pg.url] : ts.urls.filter((u) => u !== pg.url) })
                      }
                    />
                    <span>{pg.label}</span>
                  </label>
                ))}
              </div>
            )}
            <button type="button" className="link-btn" onClick={() => void api().app.openExternal('https://didrit.fr/')}>
              Ouvrir didrit.fr <ExternalLink size={12} />
            </button>
          </>
        )}
      </div>
    </Card>
  )
}
