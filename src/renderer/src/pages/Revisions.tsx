// Réviser : les contrôles à venir (« Réviser avec l'IA » → une fiche de révision, d'où l'on tire quiz et
// flashcards), et la révision libre (fiche, quiz, flashcards ou questions à l'IA, sur n'importe quel thème).
// Les révisions faites sont rangées dans le Cloud (dossier « Révisions », par matière).

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  AlignLeft,
  ArrowLeft,
  BookmarkPlus,
  Bot,
  BrainCircuit,
  Check,
  Cloud,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FileText,
  FolderInput,
  ImageIcon,
  Layers,
  ListChecks,
  MessagesSquare,
  NotebookPen,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import {
  CacheKeys,
  type AiSource,
  type AiStatus,
  type DayEntry,
  type FicheContent,
  type Flashcard,
  type HomeworkSummary,
  type PracticeKind,
  type PreparedContext,
  type QuizQuestion,
  type RevisionDoc,
  type RevisionKind,
  type RevisionTarget
} from '../../../shared/types'
import { ficheToMarkdown, isEmptyFiche, normalizeFiche, parsePartialJson } from '../../../shared/fiche'
import { modelLabel, ofSubject } from '../../../shared/subjects'
import { FicheSheet } from '../components/FicheSheet'
import { FileViewer, FolderPicker } from '../components/FileViewer'
import { Markdown } from '../components/Markdown'
import { PdfViewer } from '../components/PdfViewer'
import { useToast } from '../components/Toasts'
import { Card, PageHeader, Spinner, subjectVars } from '../components/ui'
import { useApp } from '../lib/context'
import { countdown, daysUntil, errorMessage, longDay, relativeDay, ymd } from '../lib/format'
import { api, useResource } from '../lib/hooks'
import { revisionParams, testLabel, upcomingSiteTests, useTeacherSites } from '../lib/teacherSite'
import { LocalAiSetup } from '../components/LocalAi'
import { AiKeySetup } from './Settings'
import { uuid } from '../../../core/util'

/** Carte de mise en route selon le moteur choisi (gratuit sur le PC, Gemini ou Claude). */
function AiSetup({ status, onChange }: { status: AiStatus; onChange: (s: AiStatus) => void }): ReactNode {
  return status.provider === 'local' ? (
    <Card title="IA gratuite sur ton PC" icon={<Sparkles size={17} />} className="setup-card">
      <LocalAiSetup onReady={onChange} />
    </Card>
  ) : (
    <AiKeySetup key={status.provider} provider={status.provider} onSaved={onChange} />
  )
}

/** Où partent les documents, selon le moteur. */
function privacyNote(status: AiStatus): string {
  if (status.provider === 'local') return 'IA sur ton PC : rien ne part sur internet.'
  const who = status.provider === 'gemini' ? 'Google (Gemini)' : 'Anthropic (Claude)'
  return `Seuls les documents cochés sont envoyés à ${who}.`
}

type Mode = { kind: 'home' } | { kind: 'prepare'; target: RevisionTarget; want: RevisionKind } | { kind: 'doc'; id: string }

export const KIND_LABEL: Record<RevisionKind, string> = {
  fiche: 'Fiche',
  quiz: 'Quiz',
  flashcards: 'Flashcards',
  chat: 'Questions'
}
export const KIND_ICON: Record<RevisionKind, ReactNode> = {
  fiche: <FileText size={16} />,
  quiz: <ListChecks size={16} />,
  flashcards: <Layers size={16} />,
  chat: <MessagesSquare size={16} />
}
const FREE: Array<[RevisionKind, string]> = [
  ['fiche', 'Fiche de révision'],
  ['quiz', 'Quiz'],
  ['flashcards', 'Flashcards'],
  ['chat', 'Questions à l’IA']
]
const GO_LABEL: Record<RevisionKind, string> = {
  fiche: 'Créer la fiche',
  quiz: 'Créer le quiz',
  flashcards: 'Créer les flashcards',
  chat: 'Poser mes questions'
}

function plain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function cost(usd?: number): string {
  if (!usd) return ''
  return usd < 0.01 ? '< 0,01 $' : `≈ ${usd.toFixed(2).replace('.', ',')} $`
}

/** PDF des fiches déjà ouvertes (le refaire prend une seconde : inutile en revenant sur la fiche). */
const pdfCache = new Map<string, Uint8Array>()
/** Au-delà, la fiche s'affiche à l'écran (le PDF arrive quand même s'il finit par être prêt). */
const PDF_TIMEOUT = 25_000

/** Le PDF d'une fiche, fabriqué par Sacado (lib/fichePdf.ts). */
function useFichePdf(doc: RevisionDoc | null): { bytes: Uint8Array | null; error: string | null } {
  const key = doc ? `${doc.id}:${doc.updatedAt ?? doc.createdAt}:${doc.from?.author ?? ''}` : ''
  const [state, setState] = useState<{ key: string; bytes: Uint8Array | null; error: string | null }>(() => ({
    key,
    bytes: pdfCache.get(key) ?? null,
    error: null
  }))
  const docRef = useRef(doc)
  docRef.current = doc
  useEffect(() => {
    const d = docRef.current
    if (!d || !key) return
    const hit = pdfCache.get(key)
    if (hit) {
      setState({ key, bytes: hit, error: null })
      return
    }
    let cancelled = false
    setState({ key, bytes: null, error: null })
    // Filet de sécurité : si la fabrication ne se termine jamais, on montre la fiche à l'écran au lieu d'attendre.
    const timer = setTimeout(() => {
      if (!cancelled) setState((st) => (st.key === key && !st.bytes ? { key, bytes: null, error: 'il prend trop de temps' } : st))
    }, PDF_TIMEOUT)
    import('../lib/fichePdf')
      .then(({ fichePdf }) => fichePdf(d))
      .then((bytes) => {
        pdfCache.set(key, bytes)
        if (!cancelled) setState({ key, bytes, error: null })
      })
      .catch((e: unknown) => !cancelled && setState({ key, bytes: null, error: errorMessage(e) }))
      .finally(() => clearTimeout(timer))
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [key])
  return state.key === key ? state : { bytes: pdfCache.get(key) ?? null, error: null }
}

/** Liste de révisions : chaque quiz ou jeu de flashcards fait à partir d'une fiche est rangé sous elle. */
export function withChildren(docs: RevisionDoc[]): Array<{ doc: RevisionDoc; child: boolean }> {
  const ids = new Set(docs.map((d) => d.id))
  const out: Array<{ doc: RevisionDoc; child: boolean }> = []
  for (const d of docs) {
    if (d.parentId && ids.has(d.parentId)) continue
    out.push({ doc: d, child: false })
    for (const c of docs.filter((x) => x.parentId === d.id).sort((a, b) => a.createdAt - b.createdAt)) out.push({ doc: c, child: true })
  }
  return out
}

/** Lance un quiz ou des flashcards à partir d'une fiche (une nouvelle série à chaque fois). */
function usePractice(onDone: (doc: RevisionDoc) => void): {
  start: (ficheId: string, kind: PracticeKind) => void
  running: PracticeKind | null
  stage: string
  cancel: () => void
} {
  const toast = useToast()
  const [running, setRunning] = useState<PracticeKind | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const { stage } = useStream(jobId)
  const start = (ficheId: string, kind: PracticeKind): void => {
    if (running) return
    const id = uuid()
    setJobId(id)
    setRunning(kind)
    api()
      .ai.practice({ docId: ficheId, kind, jobId: id })
      .then(onDone)
      .catch((e: unknown) => toast(errorMessage(e), 'error'))
      .finally(() => {
        setRunning(null)
        setJobId(null)
      })
  }
  return { start, running, stage, cancel: () => jobId && void api().ai.cancel(jobId) }
}

/** Les révisions de l'élève, tenues à jour (créées ici, ou reçues d'un autre appareil). */
export function useDocs(): RevisionDoc[] {
  const [docs, setDocs] = useState<RevisionDoc[]>([])
  useEffect(() => {
    void api().ai.list().then(setDocs)
    return api().on('data-changed', (what) => {
      if (what === 'revisions') void api().ai.list().then(setDocs)
    })
  }, [])
  return docs
}

async function targetForTest(h: HomeworkSummary): Promise<RevisionTarget> {
  // Le sujet du contrôle, tiré de la consigne si elle est en cache.
  const day = await api().cache.get<DayEntry[]>(CacheKeys.day(h.date))
  const consigne = day?.data.find((e) => e.homework?.id === h.id)?.homework?.html
  const text = consigne ? plain(consigne) : ''
  return {
    subject: h.subject,
    subjectCode: h.subjectCode,
    testId: h.id,
    testDate: h.date,
    topic: text ? text.slice(0, 140) : `Contrôle ${ofSubject(h.subject)} du ${longDay(h.date)}`
  }
}

export function Revisions(): ReactNode {
  const { params, navigate, back } = useApp()
  const [status, setStatus] = useState<AiStatus | null>(null)
  // Une révision ouverte a sa propre adresse (/revisions?doc=…) : le retour et le rechargement y ramènent.
  const [mode, setMode] = useState<Mode>(params.doc ? { kind: 'doc', id: params.doc } : { kind: 'home' })
  const openDoc = (id: string): void => navigate('revisions', { doc: id })
  const hw = useResource(CacheKeys.homework, () => api().data.homework())
  const sites = useTeacherSites()
  const docs = useDocs()

  useEffect(() => {
    void api().ai.status().then(setStatus)
    // Clé enregistrée sur un autre appareil du compte : elle arrive à la synchro.
    return api().on('data-changed', (what) => what === 'keys' && void api().ai.status().then(setStatus))
  }, [])

  // Arrivée depuis une alerte (« Contrôle de maths dans 3 jours ») ou le cahier de textes : une fiche.
  const handled = useRef(false)
  useEffect(() => {
    if (handled.current) return
    if (params.testId && hw.data) {
      handled.current = true
      const h = hw.data.find((x) => String(x.id) === params.testId)
      if (h) void targetForTest(h).then((target) => setMode({ kind: 'prepare', target, want: 'fiche' }))
    } else if (params.subject) {
      // Depuis le site du prof (interro annoncée) ou une matière choisie.
      handled.current = true
      setMode({
        kind: 'prepare',
        want: 'fiche',
        target: {
          subject: params.subject,
          subjectCode: params.subjectCode ?? '',
          topic: params.topic ?? params.subject,
          testDate: params.testDate
        }
      })
    }
  }, [params, hw.data])

  if (!status) {
    return (
      <div className="page-loading">
        <Spinner size={22} />
      </div>
    )
  }

  if (mode.kind === 'prepare') {
    return (
      <Workspace
        target={mode.target}
        want={mode.want}
        status={status}
        onConfigured={setStatus}
        onBack={() => setMode({ kind: 'home' })}
        onDone={(doc) => openDoc(doc.id)}
      />
    )
  }
  if (mode.kind === 'doc') {
    const doc = docs.find((d) => d.id === mode.id)
    const parent = doc?.parentId ? docs.find((d) => d.id === doc.parentId) : undefined
    return doc ? (
      <DocView
        doc={doc}
        parent={parent}
        related={docs.filter((d) => d.parentId === doc.id)}
        onOpen={openDoc}
        onBack={() => (parent ? back('revisions', { doc: parent.id }) : back('revisions'))}
        backLabel={parent ? `Fiche : ${parent.topic}` : 'Réviser'}
      />
    ) : (
      <div className="page-loading">
        <Spinner size={22} />
      </div>
    )
  }

  const today = ymd(new Date())
  const tests = (hw.data ?? []).filter((h) => h.isTest && h.date >= today)
  const siteTests = upcomingSiteTests(sites.data, today)
  const ficheFor = (match: (d: RevisionDoc) => boolean): RevisionDoc | undefined => docs.find((d) => d.kind === 'fiche' && match(d))

  /** Une ligne de contrôle : « Réviser avec l'IA », et la fiche si elle est déjà faite. */
  const row = (key: string, subject: string, code: string, title: string, date: string, fiche: RevisionDoc | undefined, start: () => void): ReactNode => {
    const n = daysUntil(date)
    return (
      <li key={key} style={subjectVars(subject, code)}>
        <span className="test-bar" />
        <div className="test-main">
          <div className="test-subject">{title}</div>
          <div className="test-date">
            {relativeDay(date)} · <span className={n <= 1 ? 'tone-bad' : n <= 3 ? 'tone-mid' : ''}>{countdown(date)}</span>
          </div>
        </div>
        <div className="test-actions">
          {fiche && (
            <button className="btn btn-small" onClick={() => openDoc(fiche.id)}>
              <FileText size={14} /> Ma fiche
            </button>
          )}
          <button className="btn btn-primary btn-small" onClick={start}>
            <Sparkles size={14} /> {fiche ? 'Refaire' : 'Réviser avec l’IA'}
          </button>
        </div>
      </li>
    )
  }

  return (
    <div className="page-revisions">
      <PageHeader title="Révisions">
        <button className="btn" onClick={() => navigate('cloud', { folder: 'rev' })}>
          <Cloud size={15} /> Mes révisions
        </button>
      </PageHeader>

      {!status.configured && <AiSetup status={status} onChange={setStatus} />}

      <Card title="Contrôles à venir" icon={<NotebookPen size={17} />}>
        {!hw.data && hw.loading ? (
          <div className="card-loading">
            <Spinner />
          </div>
        ) : tests.length === 0 && siteTests.length === 0 ? (
          <div className="muted-line">Aucun contrôle annoncé.</div>
        ) : (
          <ul className="rev-tests">
            {siteTests.map(({ site: data, test: t }) =>
              row(
                data.url + t.id,
                data.subject,
                '',
                `${data.label} · ${testLabel(t)}${t.topic ? ` : ${t.topic}` : ''}`,
                t.date,
                ficheFor((d) => d.subject === data.subject && d.testDate === t.date),
                () => {
                  const p = revisionParams(data, t)
                  setMode({ kind: 'prepare', want: 'fiche', target: { subject: p.subject!, subjectCode: '', topic: p.topic!, testDate: p.testDate } })
                }
              )
            )}
            {tests.map((t) =>
              row(String(t.id), t.subject, t.subjectCode, t.subject, t.date, ficheFor((d) => d.testId === t.id), () => {
                void targetForTest(t).then((target) => setMode({ kind: 'prepare', target, want: 'fiche' }))
              })
            )}
          </ul>
        )}
      </Card>

      <FreeRevision onStart={(target, want) => setMode({ kind: 'prepare', target, want })} />
    </div>
  )
}

/** Révision libre : on choisit d'abord quoi (fiche, quiz, flashcards, questions), puis la matière et le thème. */
function FreeRevision({ onStart }: { onStart: (t: RevisionTarget, want: RevisionKind) => void }): ReactNode {
  const [want, setWant] = useState<RevisionKind | null>(null)
  const [subjects, setSubjects] = useState<Array<{ name: string; code: string }>>([])
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')

  useEffect(() => {
    if (!want || subjects.length) return
    void (async () => {
      const [hw, keys] = await Promise.all([api().cache.get<HomeworkSummary[]>(CacheKeys.homework), api().cache.keys('edt:')])
      const map = new Map<string, string>()
      for (const h of hw?.data ?? []) map.set(h.subject, h.subjectCode)
      for (const k of keys) {
        const c = await api().cache.get<Array<{ subject: string; subjectCode: string; type: string }>>(k)
        for (const l of c?.data ?? []) if (l.type !== 'CONGE' && l.subject !== 'Autre') map.set(l.subject, l.subjectCode)
      }
      setSubjects([...map.entries()].map(([name, code]) => ({ name, code })).sort((a, b) => a.name.localeCompare(b.name)))
    })()
  }, [want, subjects.length])

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    const s = subjects.find((x) => x.name === subject)
    if (!s || !want) return
    onStart({ subject: s.name, subjectCode: s.code, topic: topic.trim() || s.name }, want)
  }

  return (
    <Card title="Révision libre" icon={<Sparkles size={17} />}>
      <div className="rev-actions free-actions">
        {FREE.map(([kind, title]) => (
          <button key={kind} className={`rev-action ${want === kind ? 'on' : ''}`} onClick={() => setWant(want === kind ? null : kind)} aria-pressed={want === kind}>
            <span className="rev-action-icon">{KIND_ICON[kind]}</span>
            <span className="rev-action-title">{title}</span>
          </button>
        ))}
      </div>
      {want && (
        <form className="rev-free" onSubmit={submit}>
          <select className="select" value={subject} onChange={(e) => setSubject(e.target.value)} required>
            <option value="">Matière…</option>
            {subjects.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
          <input className="text-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Thème (ex. la Révolution française)" />
          <button className="btn btn-primary" disabled={!subject}>
            Continuer
          </button>
        </form>
      )}
    </Card>
  )
}

// ============================================================ Préparation

function useStream(jobId: string | null): { text: string; stage: string } {
  const [text, setText] = useState('')
  const [stage, setStage] = useState('')
  useEffect(() => {
    setText('')
    setStage('')
    if (!jobId) return
    return api().on('ai-stream', (e) => {
      if (e.jobId !== jobId) return
      if (e.delta) setText((t) => t + e.delta)
      if (e.stage) setStage(e.stage)
    })
  }, [jobId])
  return { text, stage }
}

/** La fiche se dessine pendant que l'IA l'écrit (JSON incomplet lu au fil de l'eau). */
function useLiveFiche(text: string): FicheContent | null {
  const last = useRef<FicheContent | null>(null)
  return useMemo(() => {
    if (!text) {
      last.current = null
      return null
    }
    const raw = parsePartialJson(text)
    if (raw) {
      const f = normalizeFiche(raw)
      if (!isEmptyFiche(f)) last.current = f
    }
    return last.current
  }, [text])
}

/** Type d'une source, pour son icône et l'aperçu. */
function sourceType(s: AiSource): 'pdf' | 'image' | 'text' {
  if (s.kind === 'consigne' || s.kind === 'seance') return 'text'
  if (/\.(png|jpe?g|webp|gif|heic)$/i.test(s.label) || s.detail?.startsWith('Image')) return 'image'
  if (/\.pdf$/i.test(s.label) || s.detail?.startsWith('PDF') || s.kind === 'document') return 'pdf'
  return 'text'
}
const TYPE_ICON = { pdf: <FileText size={22} />, image: <ImageIcon size={22} />, text: <AlignLeft size={22} /> }
const TYPE_MIME = { pdf: 'application/pdf', image: 'image/jpeg', text: 'text/plain' }

function Workspace({
  target,
  want,
  status,
  onConfigured,
  onBack,
  onDone
}: {
  target: RevisionTarget
  want: RevisionKind
  status: AiStatus
  onConfigured: (s: AiStatus) => void
  onBack: () => void
  onDone: (d: RevisionDoc) => void
}): ReactNode {
  const toast = useToast()
  const [ctx, setCtx] = useState<PreparedContext | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [notes, setNotes] = useState('')
  const [topic, setTopic] = useState(target.topic)
  const [jobId, setJobId] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [adding, setAdding] = useState(false)
  const [viewing, setViewing] = useState<AiSource | null>(null)
  const stream = useStream(jobId)
  const live = useLiveFiche(running && want === 'fiche' ? stream.text : '')
  const configured = status.configured
  const local = status.provider === 'local'

  useEffect(() => {
    let cancelled = false
    api()
      .ai.prepare(target)
      .then((c) => {
        if (cancelled) return
        setCtx(c)
        setSelected(new Set(c.sources.filter((s) => s.selected).map((s) => s.id)))
      })
      .catch((e) => !cancelled && setError(errorMessage(e)))
    return () => {
      cancelled = true
    }
  }, [target])

  const addFiles = async (): Promise<void> => {
    if (!ctx) return
    setAdding(true)
    try {
      const before = new Set(ctx.sources.map((s) => s.id))
      const next = await api().ai.addFiles(ctx.contextId)
      setCtx(next)
      setSelected((sel) => new Set([...sel, ...next.sources.filter((s) => !before.has(s.id)).map((s) => s.id)]))
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setAdding(false)
    }
  }

  const generate = async (): Promise<void> => {
    if (!ctx) return
    const id = uuid()
    setJobId(id)
    setRunning(true)
    try {
      const doc = await api().ai.generate({ contextId: ctx.contextId, kind: want, selected: [...selected], notes, topic, jobId: id })
      onDone(doc)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setRunning(false)
      setJobId(null)
    }
  }

  const toggle = (id: string): void =>
    setSelected((sel) => {
      const next = new Set(sel)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const groups: Array<[string, AiSource[], boolean]> = ctx
    ? [
        ['Cours', ctx.sources.filter((s) => s.kind === 'consigne' || s.kind === 'seance'), false],
        ['Documents des profs', ctx.sources.filter((s) => s.kind === 'document'), false],
        ['Tes fichiers', ctx.sources.filter((s) => s.kind === 'fichier'), true]
      ]
    : []

  return (
    <div className="page-revisions" style={subjectVars(target.subject, target.subjectCode)}>
      <button className="link-btn back" onClick={onBack} disabled={running}>
        <ArrowLeft size={14} /> Réviser
      </button>
      <PageHeader
        title={target.subject}
        subtitle={target.testDate ? `Contrôle ${relativeDay(target.testDate).toLowerCase()} · ${countdown(target.testDate)}` : FREE.find(([k]) => k === want)?.[1]}
      />

      {!configured && <AiSetup status={status} onChange={onConfigured} />}

      <label className="field rev-topic">
        <span>Sujet</span>
        <input value={topic} onChange={(e) => setTopic(e.target.value)} disabled={running} />
      </label>

      {running ? (
        <Card className="rev-running">
          <div className="rev-running-head">
            <Spinner size={18} />
            <strong>{stream.stage || 'Préparation…'}</strong>
            <button className="btn btn-small" onClick={() => jobId && void api().ai.cancel(jobId)}>
              Annuler
            </button>
          </div>
          {want === 'fiche' && live ? (
            <div className="rev-live">
              <FicheSheet doc={{ ...target, topic, title: topic, createdAt: Date.now(), sources: [], fiche: live }} live />
            </div>
          ) : (
            <p className="muted">{local ? '1 à 3 minutes sur ton PC.' : '20 à 60 secondes.'}</p>
          )}
        </Card>
      ) : (
        <>
          <Card
            title="Documents"
            icon={<FileText size={17} />}
            action={ctx && <span className="src-count">{selected.size} choisi{selected.size > 1 ? 's' : ''}</span>}
          >
            {error && <div className="form-error">{error}</div>}
            {!ctx && !error && (
              <div className="card-loading rev-gathering">
                <Spinner />
                <span>Recherche de tes cours de {target.subject}…</span>
              </div>
            )}
            {ctx &&
              groups
                .filter(([, list, always]) => always || list.length > 0)
                .map(([label, list, isFiles]) => (
                  <div key={label} className="src-group">
                    <div className="src-group-title">{label}</div>
                    <div className="src-grid">
                      {list.map((s) => {
                        const type = sourceType(s)
                        const on = selected.has(s.id)
                        return (
                          <div
                            key={s.id}
                            className={`src-tile ${on ? 'on' : ''}`}
                            role="checkbox"
                            aria-checked={on}
                            tabIndex={0}
                            onClick={() => toggle(s.id)}
                            onKeyDown={(e) => {
                              if (e.key === ' ' || e.key === 'Enter') {
                                e.preventDefault()
                                toggle(s.id)
                              }
                            }}
                          >
                            <span className="src-check">
                              <Check size={13} strokeWidth={3} />
                            </span>
                            <span className={`src-thumb ${type}`}>{TYPE_ICON[type]}</span>
                            <span className="src-name">{s.label}</span>
                            {s.detail && <span className="src-from">{s.detail}</span>}
                            <button
                              className="btn btn-small src-view"
                              onClick={(e) => {
                                e.stopPropagation()
                                setViewing(s)
                              }}
                            >
                              <Eye size={14} /> Voir
                            </button>
                          </div>
                        )
                      })}
                      {isFiles && (
                        <button className="src-tile src-add" onClick={() => void addFiles()} disabled={adding}>
                          {adding ? <Spinner size={20} /> : <FilePlus2 size={22} />}
                          <span>Ajouter des photos ou PDF</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            {ctx && (
              <textarea
                className="notes-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ce que le prof a dit (facultatif) : « tombera : l’exercice 3 p. 112… »"
              />
            )}
          </Card>

          <div className="rev-go">
            <button className="btn btn-primary btn-big" onClick={() => void generate()} disabled={!ctx || !configured || (selected.size === 0 && !notes.trim())}>
              {KIND_ICON[want]} {GO_LABEL[want]}
            </button>
            <span className="setting-note">{privacyNote(status)}</span>
          </div>
        </>
      )}
      {viewing && ctx && (
        <FileViewer
          name={viewing.label}
          mime={TYPE_MIME[sourceType(viewing)]}
          load={() => api().ai.source(ctx.contextId, viewing.id)}
          onClose={() => setViewing(null)}
          actions={
            <button
              className={`btn btn-small ${selected.has(viewing.id) ? '' : 'btn-primary'}`}
              onClick={() => {
                toggle(viewing.id)
                setViewing(null)
              }}
            >
              {selected.has(viewing.id) ? 'Ne pas utiliser' : (
                <>
                  <Check size={14} /> Utiliser
                </>
              )}
            </button>
          }
        />
      )}
    </div>
  )
}

// ================================================================= Vues

/**
 * Une révision : la sienne, ou (copyId) une révision rangée dans un dossier du Cloud — la sienne ou
 * celle d'un autre élève, qu'on peut garder dans ses révisions.
 */
export function DocView({
  doc,
  copyId,
  parent,
  related = [],
  onOpen,
  onBack,
  backLabel,
  onKept
}: {
  doc: RevisionDoc
  copyId?: string
  /** Fiche dont ce quiz ou ces flashcards sont tirés. */
  parent?: RevisionDoc
  /** Quiz et flashcards déjà faits à partir de cette fiche. */
  related?: RevisionDoc[]
  onOpen: (id: string) => void
  onBack: () => void
  backLabel?: string
  onKept?: (d: RevisionDoc) => void
}): ReactNode {
  const toast = useToast()
  const practice = usePractice((d) => onOpen(d.id))
  const [busy, setBusy] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const isFiche = doc.kind === 'fiche' && !!(doc.fiche || doc.markdown)
  const pdfFile = useFichePdf(isFiche ? doc : null)
  const meta = doc.model.startsWith('claude')
    ? [modelLabel(doc.model), cost(doc.costUsd)].filter(Boolean).join(' · ')
    : doc.model.startsWith('gemini')
      ? modelLabel(doc.model)
      : doc.model
        ? `${doc.model} (sur un PC)`
        : ''

  /** Télécharge exactement le PDF affiché (fabriqué par Sacado, le même sur PC, site et téléphone). */
  const pdf = async (): Promise<void> => {
    if (!pdfFile.bytes) return
    const name = `Fiche ${doc.topic || doc.title}`.replace(/\s+/g, ' ').trim().slice(0, 100)
    setBusy('pdf')
    try {
      await api().app.saveFile(`${name}.pdf`, pdfFile.bytes, 'application/pdf')
      toast(api().platform === 'desktop' ? 'Enregistrée dans Téléchargements' : 'Fiche enregistrée', 'success')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const keep = async (): Promise<void> => {
    if (!copyId) return
    setBusy('keep')
    try {
      const d = await api().drive.keep(copyId)
      toast('Ajoutée à tes révisions', 'success')
      onKept?.(d)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const subtitle = [doc.subject, doc.testDate ? `contrôle ${relativeDay(doc.testDate).toLowerCase()}` : '', doc.from ? `de ${doc.from.author}` : '']
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="page-revisions" style={subjectVars(doc.subject, doc.subjectCode)}>
      <button className="link-btn back" onClick={onBack}>
        <ArrowLeft size={14} /> {backLabel ?? 'Retour'}
      </button>
      <PageHeader title={doc.title} subtitle={subtitle}>
        {isFiche && (
          <button className="btn btn-primary" onClick={() => void pdf()} disabled={busy === 'pdf' || !pdfFile.bytes}>
            {busy === 'pdf' || (!pdfFile.bytes && !pdfFile.error) ? <Spinner size={14} /> : <Download size={15} />} PDF
          </button>
        )}
        {copyId ? (
          <button className="btn" onClick={() => void keep()} disabled={busy === 'keep'}>
            {busy === 'keep' ? <Spinner size={14} /> : <BookmarkPlus size={15} />} Garder
          </button>
        ) : (
          doc.kind !== 'chat' && (
            <button className="btn" onClick={() => setAdding(true)}>
              <FolderInput size={15} /> <span className="hide-narrow">Ajouter à un dossier</span>
            </button>
          )
        )}
        {isFiche && (
          <button
            className="btn"
            onClick={() => {
              void navigator.clipboard.writeText(ficheToMarkdown(doc))
              toast('Fiche copiée', 'success')
            }}
            aria-label="Copier le texte"
          >
            <Copy size={15} />
          </button>
        )}
        {!copyId && (
          <button
            className="btn btn-danger"
            onClick={() => {
              if (confirm('Supprimer cette révision ?')) void api().ai.remove(doc.id).then(onBack)
            }}
            aria-label="Supprimer"
          >
            <Trash2 size={15} />
          </button>
        )}
      </PageHeader>

      {/* La fiche est montrée telle qu'elle sera téléchargée : le vrai PDF, qu'on peut zoomer. */}
      {isFiche &&
        (pdfFile.bytes ? (
          <PdfViewer data={pdfFile.bytes} />
        ) : pdfFile.error ? (
          <>
            <div className="form-error">Le PDF n’a pas pu être fabriqué ({pdfFile.error}) : voici la fiche à l’écran.</div>
            <FicheSheet doc={doc} />
          </>
        ) : (
          <div className="card-loading rev-gathering">
            <Spinner />
            <span>Mise en page…</span>
          </div>
        ))}
      {isFiche && !copyId && <PracticePanel fiche={doc} related={related} practice={practice} onOpen={onOpen} />}
      {doc.kind === 'quiz' && doc.quiz && (
        <Quiz
          key={doc.id}
          questions={doc.quiz}
          another={parent && !copyId ? { label: 'Nouveau quiz', run: () => practice.start(parent.id, 'quiz'), busy: practice.running === 'quiz', stage: practice.stage } : undefined}
        />
      )}
      {doc.kind === 'flashcards' && doc.flashcards && (
        <Cards
          key={doc.id}
          cards={doc.flashcards}
          another={
            parent && !copyId
              ? { label: 'Nouvelles flashcards', run: () => practice.start(parent.id, 'flashcards'), busy: practice.running === 'flashcards', stage: practice.stage }
              : undefined
          }
        />
      )}
      {doc.kind === 'chat' && <Chat doc={doc} />}

      {meta && (
        <p className="rev-meta">
          <Bot size={13} /> {meta}
        </p>
      )}
      {adding && (
        <FolderPicker
          title="Ajouter à un dossier"
          action="Ajouter"
          shared
          onPick={async (folderId) => {
            await api().drive.addRevision(folderId, doc.id)
            toast('Ajoutée', 'success')
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  )
}

/** Nouvelle série tirée de la même fiche (fin d'un quiz ou des flashcards). */
interface Another {
  label: string
  run: () => void
  busy: boolean
  stage: string
}

function AnotherButton({ another }: { another?: Another }): ReactNode {
  if (!another) return null
  return (
    <button className="btn" onClick={another.run} disabled={another.busy}>
      {another.busy ? <Spinner size={14} /> : <Sparkles size={15} />} {another.busy ? another.stage || 'Préparation…' : another.label}
    </button>
  )
}

/** Sous la fiche : s'entraîner dessus (quiz, flashcards), sans renvoyer ses cours à l'IA. */
function PracticePanel({
  fiche,
  related,
  practice,
  onOpen
}: {
  fiche: RevisionDoc
  related: RevisionDoc[]
  practice: ReturnType<typeof usePractice>
  onOpen: (id: string) => void
}): ReactNode {
  const quizzes = related.filter((d) => d.kind === 'quiz').length
  const decks = related.filter((d) => d.kind === 'flashcards').length
  const actions: Array<[PracticeKind, string, string]> = [
    ['quiz', quizzes ? 'Nouveau quiz' : 'Quiz', '10 questions'],
    ['flashcards', decks ? 'Nouvelles flashcards' : 'Flashcards', '16 cartes']
  ]
  return (
    <Card title="Entraîne-toi sur cette fiche" icon={<BrainCircuit size={17} />} className="practice-card">
      {practice.running ? (
        <div className="rev-running-head">
          <Spinner size={18} />
          <strong>{practice.stage || 'Préparation…'}</strong>
          <button className="btn btn-small" onClick={practice.cancel}>
            Annuler
          </button>
        </div>
      ) : (
        <div className="rev-actions practice-actions">
          {actions.map(([kind, title, desc]) => (
            <button key={kind} className="rev-action" onClick={() => practice.start(fiche.id, kind)}>
              <span className="rev-action-icon">{KIND_ICON[kind]}</span>
              <span className="rev-action-title">{title}</span>
              <span className="rev-action-desc">{desc}</span>
            </button>
          ))}
        </div>
      )}
      {related.length > 0 && (
        <ul className="practice-list">
          {[...related]
            .sort((a, b) => a.createdAt - b.createdAt)
            .map((d) => (
              <li key={d.id}>
                <button className="practice-item" onClick={() => onOpen(d.id)}>
                  <span className="rev-doc-icon">{KIND_ICON[d.kind]}</span>
                  <span className="practice-item-title">{d.title.replace(/ : .*$/, '')}</span>
                  <span className="muted">{new Date(d.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </Card>
  )
}

function Quiz({ questions, another }: { questions: QuizQuestion[]; another?: Another }): ReactNode {
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [missed, setMissed] = useState<number[]>([])
  const done = i >= questions.length
  const q = questions[i]

  const restart = (): void => {
    setI(0)
    setPicked(null)
    setScore(0)
    setMissed([])
  }

  if (done) {
    const ratio = score / questions.length
    return (
      <Card className="quiz quiz-end">
        <div className="quiz-score">
          {score}/{questions.length}
        </div>
        <p>{ratio === 1 ? 'Parfait ! 🎉' : ratio >= 0.7 ? 'Très bien.' : 'Revois ta fiche puis retente.'}</p>
        {missed.length > 0 && (
          <div className="quiz-missed">
            <div className="src-group-title">À revoir</div>
            {missed.map((k) => (
              <div key={k} className="quiz-missed-item">
                <strong>{questions[k]!.question}</strong>
                <span>→ {questions[k]!.choices[questions[k]!.answer]}</span>
              </div>
            ))}
          </div>
        )}
        <div className="modal-actions center">
          <button className="btn btn-primary" onClick={restart}>
            <RotateCcw size={15} /> Recommencer
          </button>
          <AnotherButton another={another} />
        </div>
      </Card>
    )
  }

  return (
    <Card className="quiz">
      <div className="quiz-progress">
        <span>
          Question {i + 1}/{questions.length}
        </span>
        <span>Score : {score}</span>
      </div>
      <div className="progress">
        <span style={{ width: `${(i / questions.length) * 100}%` }} />
      </div>
      <h3 className="quiz-q">{q!.question}</h3>
      <div className="quiz-choices">
        {q!.choices.map((c, k) => {
          const state = picked === null ? '' : k === q!.answer ? 'right' : k === picked ? 'wrong' : 'dim'
          return (
            <button
              key={k}
              className={`quiz-choice ${state}`}
              disabled={picked !== null}
              onClick={() => {
                setPicked(k)
                if (k === q!.answer) setScore((s) => s + 1)
                else setMissed((m) => [...m, i])
              }}
            >
              <span className="quiz-letter">{String.fromCharCode(65 + k)}</span>
              <span>{c}</span>
              {state === 'right' && <Check size={16} />}
              {state === 'wrong' && <X size={16} />}
            </button>
          )
        })}
      </div>
      {picked !== null && (
        <div className={`quiz-explain ${picked === q!.answer ? 'right' : 'wrong'}`}>
          <strong>{picked === q!.answer ? 'Bonne réponse !' : 'Pas tout à fait.'}</strong> {q!.explanation}
        </div>
      )}
      {picked !== null && (
        <button
          className="btn btn-primary quiz-next"
          autoFocus
          onClick={() => {
            setI(i + 1)
            setPicked(null)
          }}
        >
          {i + 1 < questions.length ? 'Question suivante' : 'Voir mon score'}
        </button>
      )}
    </Card>
  )
}

function Cards({ cards, another }: { cards: Flashcard[]; another?: Another }): ReactNode {
  const [deck, setDeck] = useState<number[]>(() => cards.map((_, k) => k))
  const [pos, setPos] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [known, setKnown] = useState<Set<number>>(new Set())
  const [again, setAgain] = useState<number[]>([])
  const current = deck[pos]

  const answer = (ok: boolean): void => {
    if (current === undefined) return
    if (ok) setKnown((s) => new Set(s).add(current))
    else setAgain((a) => [...a, current])
    setFlipped(false)
    setPos(pos + 1)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (current === undefined) return
      if (e.key === ' ') {
        e.preventDefault()
        setFlipped((f) => !f)
      } else if (flipped && e.key === 'ArrowRight') answer(true)
      else if (flipped && e.key === 'ArrowLeft') answer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (current === undefined) {
    return (
      <Card className="quiz quiz-end">
        <div className="quiz-score">
          {known.size}/{cards.length}
        </div>
        <p>{again.length === 0 ? 'Tu connais toutes les cartes ! 🎉' : `${again.length} carte${again.length > 1 ? 's' : ''} à revoir.`}</p>
        <div className="modal-actions center">
          {again.length > 0 && (
            <button
              className="btn btn-primary"
              onClick={() => {
                setDeck(again)
                setAgain([])
                setPos(0)
              }}
            >
              Revoir les ratées
            </button>
          )}
          <button
            className="btn"
            onClick={() => {
              setDeck(cards.map((_, k) => k).sort(() => Math.random() - 0.5))
              setKnown(new Set())
              setAgain([])
              setPos(0)
            }}
          >
            <RotateCcw size={15} /> Tout recommencer
          </button>
          <AnotherButton another={another} />
        </div>
      </Card>
    )
  }

  const card = cards[current]!
  return (
    <div className="cards">
      <div className="quiz-progress">
        <span>
          Carte {pos + 1}/{deck.length}
        </span>
        <span>{known.size} sue{known.size > 1 ? 's' : ''}</span>
      </div>
      <div className="progress">
        <span style={{ width: `${(pos / deck.length) * 100}%` }} />
      </div>
      <button className={`flashcard ${flipped ? 'flipped' : ''}`} onClick={() => setFlipped((f) => !f)}>
        <span className="flashcard-face front">{card.front}</span>
        <span className="flashcard-face back">{card.back}</span>
      </button>
      {flipped ? (
        <div className="modal-actions center">
          <button className="btn" onClick={() => answer(false)}>
            ← À revoir
          </button>
          <button className="btn btn-primary" onClick={() => answer(true)}>
            Je savais →
          </button>
        </div>
      ) : (
        <p className="muted center-text">Touche la carte pour la retourner.</p>
      )}
    </div>
  )
}

const SUGGESTIONS = [
  'Explique-moi ce cours simplement.',
  'Donne-moi un exercice type contrôle (sans la correction).',
  'Quels sont les pièges classiques ?',
  'Pose-moi une question pour vérifier si j’ai compris.'
]

function Chat({ doc }: { doc: RevisionDoc }): ReactNode {
  const toast = useToast()
  const [turns, setTurns] = useState(doc.chat ?? [])
  const [input, setInput] = useState('')
  const [jobId, setJobId] = useState<string | null>(null)
  const stream = useStream(jobId)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [turns, stream.text])

  const send = async (message: string): Promise<void> => {
    if (!message.trim() || jobId) return
    const id = uuid()
    setTurns((t) => [...t, { role: 'user', text: message.trim() }])
    setInput('')
    setJobId(id)
    try {
      const updated = await api().ai.chat({ docId: doc.id, message, jobId: id })
      setTurns(updated.chat ?? [])
    } catch (e) {
      toast(errorMessage(e), 'error')
      setTurns((t) => t.slice(0, -1))
      setInput(message)
    } finally {
      setJobId(null)
    }
  }

  return (
    <Card className="chat">
      <div className="chat-log">
        {turns.length === 0 && !jobId && (
          <div className="chat-empty">
            <Bot size={22} />
            <p>Pose ta question sur « {doc.topic} ».</p>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="evo-chip" onClick={() => void send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, k) => (
          <div key={k} className={`bubble ${t.role}`}>
            {t.role === 'assistant' ? <Markdown text={t.text} /> : t.text}
          </div>
        ))}
        {jobId && <div className="bubble assistant">{stream.text ? <Markdown text={stream.text} /> : <Spinner size={16} />}</div>}
        <div ref={endRef} />
      </div>
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault()
          void send(input)
        }}
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(input)
            }
          }}
          placeholder="Ta question…"
          rows={2}
        />
        <button className="btn btn-primary" disabled={!input.trim() || !!jobId} aria-label="Envoyer">
          <Send size={15} />
        </button>
      </form>
    </Card>
  )
}
