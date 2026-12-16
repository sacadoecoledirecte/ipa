import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  BookOpenCheck,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileUp,
  PartyPopper,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2
} from 'lucide-react'
import { CacheKeys, type DayEntry, type HomeworkSummary, type PersonalTask } from '../../../shared/types'
import { Attachments } from '../components/Attachments'
import { Html, isBlankHtml } from '../components/Html'
import { useToast } from '../components/Toasts'
import { DoneCheck, Empty, ErrorNote, OfflineNote, PageHeader, Segmented, Spinner, SubjectDot, subjectVars } from '../components/ui'
import { useApp } from '../lib/context'
import { addDays, capitalize, countdown, dayMonth, daysUntil, errorMessage, longDay, plural, relativeDay, ymd } from '../lib/format'
import { api, isReadOnly, useResource } from '../lib/hooks'
import { uuid } from '../../../core/util'
import { SiteTestCard, SiteTodoCard } from '../components/SiteCards'
import { lineKey, siteTodos, upcomingSiteTests, useSiteDone, useTeacherSites, type SiteTestItem, type SiteTodo } from '../lib/teacherSite'

type Filter = 'todo' | 'all' | 'tests'
type View = 'avenir' | 'jour'
const DETAIL_TTL = 10 * 60_000

export function Homework(): ReactNode {
  const { params } = useApp()
  const [view, setView] = useState<View>(params.view === 'jour' ? 'jour' : 'avenir')
  return (
    <div className="page-homework">
      {view === 'avenir' ? <Upcoming view={view} setView={setView} /> : <DayByDay view={view} setView={setView} initialDate={params.date} />}
    </div>
  )
}

function ViewSwitch({ view, setView }: { view: View; setView: (v: View) => void }): ReactNode {
  return (
    <Segmented<View>
      value={view}
      onChange={setView}
      options={[
        { value: 'avenir', label: <><BookOpenCheck size={14} /> À venir</> },
        { value: 'jour', label: <><CalendarDays size={14} /> Jour par jour</> }
      ]}
    />
  )
}

// =============================================================== À venir

function useTasks(): [PersonalTask[], (t: PersonalTask) => Promise<void>, (id: string) => Promise<void>] {
  const [tasks, setTasks] = useState<PersonalTask[]>([])
  const toast = useToast()
  useEffect(() => {
    void api().tasks.list().then(setTasks)
    return api().on('data-changed', (what) => {
      if (what === 'tasks') void api().tasks.list().then(setTasks)
    })
  }, [])
  const save = async (t: PersonalTask): Promise<void> => {
    setTasks((list) => [...list.filter((x) => x.id !== t.id), t])
    try {
      setTasks(await api().tasks.save(t))
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  const remove = async (id: string): Promise<void> => {
    setTasks((list) => list.filter((x) => x.id !== id))
    setTasks(await api().tasks.remove(id))
  }
  return [tasks, save, remove]
}

function Upcoming({ view, setView }: { view: View; setView: (v: View) => void }): ReactNode {
  const { params } = useApp()
  const toast = useToast()
  const hw = useResource(CacheKeys.homework, () => api().data.homework())
  const [tasks, saveTask, removeTask] = useTasks()
  const [filter, setFilter] = useState<Filter>(params.filter === 'tests' ? 'tests' : 'todo')
  const [subject, setSubject] = useState('')
  const [days, setDays] = useState<Record<string, DayEntry[]>>({})
  const [loadingDays, setLoadingDays] = useState(false)
  // Éléments cochés pendant cette visite : on les laisse visibles dans « À faire » pour ne pas
  // faire sauter la liste sous le curseur.
  const [keepVisible, setKeepVisible] = useState<Set<string>>(new Set())

  const today = ymd(new Date())
  const list = useMemo(() => (hw.data ?? []).filter((h) => h.date >= today), [hw.data, today])
  const sites = useTeacherSites()
  const sitesData = sites.data
  const dates = useMemo(() => [...new Set(list.map((h) => h.date))].sort(), [list])
  const datesKey = dates.join(',')

  // Détail (texte des devoirs) : cache d'abord, puis réseau si le cache a plus de 10 minutes.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const cached = await Promise.all(dates.map((d) => api().cache.get<DayEntry[]>(CacheKeys.day(d))))
      if (cancelled) return
      setDays((prev) => {
        const next = { ...prev }
        dates.forEach((d, i) => {
          const c = cached[i]
          if (c && !next[d]) next[d] = c.data
        })
        return next
      })
      const toFetch = dates.filter((_, i) => !cached[i] || Date.now() - cached[i]!.updatedAt > DETAIL_TTL)
      if (toFetch.length === 0) return
      setLoadingDays(true)
      for (const d of toFetch) {
        if (cancelled) break
        try {
          const r = await api().data.homeworkDay(d)
          if (!cancelled) setDays((prev) => ({ ...prev, [d]: r.data }))
        } catch {
          /* le résumé reste affiché sans le texte */
        }
      }
      if (!cancelled) setLoadingDays(false)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datesKey])

  // Arrivée depuis l'accueil ou la recherche sur un devoir précis : on le fait défiler jusqu'à lui.
  // (« site-… » : exercice du site du prof.)
  const sitesLoaded = !!sitesData
  useEffect(() => {
    if (!params.focus || !hw.data) return
    const el = document.getElementById(params.focus.startsWith('site-') ? params.focus : `hw-${params.focus}`)
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      el.classList.add('flash')
    }
  }, [params.focus, hw.data, filter, sitesLoaded])

  // Site de M. Didrit : ses exercices et ses interros sont mélangés aux devoirs d'EcoleDirecte.
  const [siteDone, setSiteDone] = useSiteDone()
  const allSiteTodos = useMemo(() => siteTodos(sites.data, new Set(), today), [sites.data, today])
  const siteTests = useMemo(
    () => upcomingSiteTests(sites.data, today).filter(({ test }) => daysUntil(test.date) <= 21),
    [sites.data, today]
  )

  const subjects = useMemo(
    () => [...new Set([...list.map((h) => h.subject), ...(sites.data ?? []).map((s) => s.subject)])].sort((a, b) => a.localeCompare(b)),
    [list, sites.data]
  )

  const visibleSite =
    filter === 'tests'
      ? []
      : allSiteTodos.filter(({ site, line }) => {
          if (subject && site.subject !== subject) return false
          const key = lineKey(site, line)
          return filter === 'all' || !siteDone.has(key) || keepVisible.has(`site-${key}`)
        })
  const visibleSiteTests = siteTests.filter(({ site }) => !subject || site.subject === subject)

  const visible = list.filter((h) => {
    if (subject && h.subject !== subject) return false
    if (filter === 'tests') return h.isTest
    if (filter === 'todo') return !h.done || keepVisible.has(`hw-${h.id}`)
    return true
  })
  const visibleTasks =
    filter === 'tests'
      ? []
      : tasks.filter((t) => {
          if (subject && t.subject !== subject) return false
          if (t.date && t.date < today && t.done) return false
          return filter === 'all' || !t.done || keepVisible.has(`task-${t.id}`)
        })

  const groups = useMemo(() => {
    const map = new Map<string, { homework: HomeworkSummary[]; tasks: PersonalTask[]; site: SiteTodo[]; tests: SiteTestItem[] }>()
    const slot = (k: string) => map.get(k) ?? map.set(k, { homework: [], tasks: [], site: [], tests: [] }).get(k)!
    for (const h of visible) slot(h.date).homework.push(h)
    for (const t of visibleTasks) slot(t.date && t.date >= today ? t.date : t.date ? 'retard' : 'sans-date').tasks.push(t)
    for (const s of visibleSite) slot(s.due >= today ? s.due : 'retard').site.push(s)
    for (const t of visibleSiteTests) slot(t.test.date).tests.push(t)
    return [...map.entries()].sort(([a], [b]) => {
      const rank = (k: string): string => (k === 'retard' ? '0' : k === 'sans-date' ? '9' : k)
      return rank(a).localeCompare(rank(b))
    })
  }, [visible, visibleTasks, visibleSite, visibleSiteTests, today])

  const setDone = async (h: HomeworkSummary, done: boolean): Promise<void> => {
    setKeepVisible((s) => new Set(s).add(`hw-${h.id}`))
    hw.mutate((l) => l.map((x) => (x.id === h.id ? { ...x, done } : x)))
    try {
      await api().data.setHomeworkDone(h.id, done)
    } catch (e) {
      hw.mutate((l) => l.map((x) => (x.id === h.id ? { ...x, done: !done } : x)))
      toast(errorMessage(e), 'error')
    }
  }

  const toggleTask = (t: PersonalTask, done: boolean): void => {
    setKeepVisible((s) => new Set(s).add(`task-${t.id}`))
    void saveTask({ ...t, done })
  }

  const toggleSite = (s: SiteTodo, done: boolean): void => {
    const key = lineKey(s.site, s.line)
    setKeepVisible((x) => new Set(x).add(`site-${key}`))
    setSiteDone(key, done)
  }

  const todoCount =
    list.filter((h) => !h.done).length +
    tasks.filter((t) => !t.done).length +
    allSiteTodos.filter(({ site, line }) => !siteDone.has(lineKey(site, line))).length
  const testCount = list.filter((h) => h.isTest).length + siteTests.length

  return (
    <>
      <PageHeader
        title="Devoirs"
        subtitle={hw.data ? `${plural(todoCount, 'chose')} à faire · ${plural(testCount, 'contrôle')} à venir` : undefined}
      >
        <OfflineNote error={hw.offline ? hw.error : null} updatedAt={hw.updatedAt} />
        {loadingDays && <Spinner size={16} />}
        <ViewSwitch view={view} setView={setView} />
        <button className="btn btn-icon" onClick={() => void hw.reload()} title="Actualiser" disabled={hw.loading}>
          <RefreshCw size={16} className={hw.loading ? 'spin' : ''} />
        </button>
      </PageHeader>

      {!isReadOnly() && <TaskComposer subjects={subjects} autoFocus={params.newTask === '1'} onAdd={(t) => void saveTask(t)} />}

      <div className="toolbar">
        <Segmented<Filter>
          value={filter}
          onChange={(v) => {
            setFilter(v)
            setKeepVisible(new Set())
          }}
          options={[
            { value: 'todo', label: 'À faire' },
            { value: 'tests', label: 'Contrôles' },
            { value: 'all', label: 'Tout' }
          ]}
        />
        <select className="select" value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="">Toutes les matières</option>
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {hw.error && !hw.data && <ErrorNote error={hw.error} onRetry={() => void hw.reload()} />}
      {!hw.data && hw.loading && (
        <div className="page-loading">
          <Spinner size={22} />
        </div>
      )}

      {hw.data && groups.length === 0 && (
        <Empty
          icon={filter === 'todo' ? <PartyPopper size={26} /> : <BookOpenCheck size={26} />}
          title={filter === 'todo' ? 'Tout est fait !' : filter === 'tests' ? 'Aucun contrôle annoncé' : 'Aucun devoir'}
        />
      )}

      <div className="hw-days">
        {groups.map(([key, g]) => (
          <section key={key} className="hw-day">
            <h3 className="hw-day-title">
              {key === 'sans-date' ? (
                <span>Sans date</span>
              ) : key === 'retard' ? (
                <span className="tone-bad">En retard</span>
              ) : (
                <>
                  <span>{relativeDay(key)}</span>
                  {daysUntil(key) < 7 && <span className="hw-day-date">{dayMonth(key)}</span>}
                  <span className="hw-day-count">{countdown(key)}</span>
                </>
              )}
            </h3>
            <div className="hw-list">
              {g.tests.map(({ site, test }) => (
                <SiteTestCard key={site.url + test.id} site={site} test={test} />
              ))}
              {g.homework.map((h) => (
                <HomeworkCard
                  key={h.id}
                  h={h}
                  entry={days[key]?.find((e) => e.homework?.id === h.id)}
                  detailLoaded={!!days[key]}
                  onDone={(v) => void setDone(h, v)}
                />
              ))}
              {g.site.map((s) => (
                <SiteTodoCard
                  key={lineKey(s.site, s.line)}
                  item={s}
                  done={siteDone.has(lineKey(s.site, s.line))}
                  onDone={(v) => toggleSite(s, v)}
                />
              ))}
              {g.tasks.map((t) => (
                <TaskRow key={t.id} t={t} onDone={(v) => toggleTask(t, v)} onRemove={() => void removeTask(t.id)} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}

function TaskComposer({
  subjects,
  autoFocus,
  onAdd
}: {
  subjects: string[]
  autoFocus: boolean
  onAdd: (t: PersonalTask) => void
}): ReactNode {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [subject, setSubject] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!title.trim()) return
    onAdd({ id: uuid(), title: title.trim(), date: date || undefined, subject: subject || undefined, done: false, createdAt: Date.now() })
    setTitle('')
    setDate('')
    setSubject('')
  }

  return (
    <form className="task-composer" onSubmit={submit}>
      <Plus size={16} className="muted-icon" />
      <input ref={ref} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ajouter une tâche perso… (ex. acheter une calculatrice)" />
      <input type="date" className="date-input" value={date} min={ymd(new Date())} onChange={(e) => setDate(e.target.value)} title="Pour quand ?" />
      <select className="select" value={subject} onChange={(e) => setSubject(e.target.value)} title="Matière (facultatif)">
        <option value="">Matière…</option>
        {subjects.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <button className="btn btn-primary" disabled={!title.trim()}>
        Ajouter
      </button>
    </form>
  )
}

function TaskRow({ t, onDone, onRemove }: { t: PersonalTask; onDone: (v: boolean) => void; onRemove: () => void }): ReactNode {
  return (
    <div className={`task-row ${t.done ? 'done' : ''}`}>
      <DoneCheck done={t.done} onChange={onDone} label={t.title} />
      {t.subject && <SubjectDot name={t.subject} />}
      <span className="task-title">{t.title}</span>
      {t.subject && <span className="task-subject">{t.subject}</span>}
      <span className="pill pill-small">Perso</span>
      <button className="icon-btn" onClick={onRemove} title="Supprimer" aria-label="Supprimer la tâche">
        <Trash2 size={14} />
      </button>
    </div>
  )
}

function HomeworkCard({
  h,
  entry,
  detailLoaded,
  onDone
}: {
  h: HomeworkSummary
  entry?: DayEntry
  detailLoaded: boolean
  onDone: (v: boolean) => void
}): ReactNode {
  const { navigate } = useApp()
  const [showSession, setShowSession] = useState(false)
  const content = entry?.homework?.html
  return (
    <article id={`hw-${h.id}`} className={`hw-card ${h.done ? 'done' : ''} ${h.isTest ? 'test' : ''}`} style={subjectVars(h.subject, h.subjectCode)}>
      <div className="hw-card-bar" />
      <div className="hw-card-body">
        <div className="hw-card-head">
          <DoneCheck done={h.done} onChange={onDone} label={`Devoir de ${h.subject}`} />
          <div className="hw-card-title">
            <span className="hw-subject">{h.subject}</span>
            {h.isTest && <span className="pill pill-danger">Contrôle</span>}
            {h.onlineSubmission && (
              <span className="pill pill-accent">
                <FileUp size={12} /> À rendre en ligne
              </span>
            )}
            {h.done && <span className="pill pill-ok">Fait</span>}
            {h.isTest && !isReadOnly() && (
              <button className="link-btn hw-revise" onClick={() => navigate('revisions', { testId: String(h.id) })}>
                <Sparkles size={13} /> Réviser avec l’IA
              </button>
            )}
          </div>
          <div className="hw-card-meta">
            {entry?.teacher && <span>{entry.teacher}</span>}
            {h.givenOn && <span>Donné le {longDay(h.givenOn)}</span>}
          </div>
        </div>

        {content && !isBlankHtml(content) ? (
          <Html html={content} className="hw-content" />
        ) : detailLoaded ? (
          <div className="hw-content muted">Pas de consigne détaillée.</div>
        ) : (
          <div className="skeleton-lines">
            <span />
            <span />
          </div>
        )}

        {entry?.homework && <Attachments files={entry.homework.attachments} />}

        {entry?.session && (
          <div className="hw-session">
            <button className="link-btn" onClick={() => setShowSession((v) => !v)}>
              <ChevronDown size={14} className={showSession ? 'rot-180' : ''} />
              Contenu du cours du {longDay(entry.date)}
            </button>
            {showSession && (
              <div className="hw-session-body">
                {!isBlankHtml(entry.session.html) && <Html html={entry.session.html} />}
                <Attachments files={entry.session.attachments} />
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

// ========================================================== Jour par jour

function DayByDay({ view, setView, initialDate }: { view: View; setView: (v: View) => void; initialDate?: string }): ReactNode {
  const { navigate } = useApp()
  const [date, setDate] = useState(() => {
    if (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)) return initialDate
    // Par défaut : aujourd'hui, ou vendredi dernier le week-end.
    const d = new Date()
    const dow = d.getDay()
    return ymd(dow === 6 ? addDays(d, -1) : dow === 0 ? addDays(d, -2) : d)
  })
  const res = useResource(CacheKeys.day(date), () => api().data.homeworkDay(date))
  const entries = res.data ?? []

  const shift = (n: number): void => {
    let d = addDays(new Date(`${date}T12:00`), n)
    // Sauter les week-ends.
    while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, n > 0 ? 1 : -1)
    setDate(ymd(d))
  }

  const withContent = entries.filter((e) => e.session || e.homework)

  return (
    <>
      <PageHeader title="Devoirs">
        <ViewSwitch view={view} setView={setView} />
      </PageHeader>

      <div className="toolbar day-nav">
        <button className="btn btn-icon" onClick={() => shift(-1)} aria-label="Jour précédent">
          <ChevronLeft size={18} />
        </button>
        <input type="date" className="date-input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <button className="btn btn-icon" onClick={() => shift(1)} aria-label="Jour suivant">
          <ChevronRight size={18} />
        </button>
        <button className="btn" onClick={() => setDate(ymd(new Date()))} disabled={date === ymd(new Date())}>
          Aujourd’hui
        </button>
        <span className="day-nav-label">{capitalize(longDay(date))}</span>
        {res.loading && <Spinner size={16} />}
        <OfflineNote error={res.offline ? res.error : null} updatedAt={res.updatedAt} />
      </div>

      {res.error && !res.data && <ErrorNote error={res.error} onRetry={() => void res.reload()} />}
      {res.data && withContent.length === 0 && (
        <Empty icon={<CalendarDays size={26} />} title="Rien dans le cahier de textes" />
      )}

      <div className="hw-list">
        {withContent.map((e, i) => (
          <article key={`${e.subjectCode}-${i}`} className="hw-card" style={subjectVars(e.subject, e.subjectCode)}>
            <div className="hw-card-bar" />
            <div className="hw-card-body">
              <div className="hw-card-head no-check">
                <div className="hw-card-title">
                  <span className="hw-subject">{e.subject}</span>
                  {e.isTest && <span className="pill pill-danger">Contrôle</span>}
                  {!isReadOnly() && (
                    <button
                      className="link-btn hw-revise"
                      onClick={() => navigate('revisions', { subject: e.subject, subjectCode: e.subjectCode })}
                    >
                      <Sparkles size={13} /> Réviser ce cours
                    </button>
                  )}
                </div>
                {e.teacher && <div className="hw-card-meta">{e.teacher}</div>}
              </div>
              {e.session && (
                <div className="day-block">
                  <div className="day-block-title">Ce qui a été fait en cours</div>
                  {isBlankHtml(e.session.html) ? <div className="muted">Pas de description.</div> : <Html html={e.session.html} />}
                  <Attachments files={e.session.attachments} />
                </div>
              )}
              {e.homework && (
                <div className="day-block">
                  <div className="day-block-title">Travail à faire pour ce jour</div>
                  {isBlankHtml(e.homework.html) ? <div className="muted">Pas de consigne détaillée.</div> : <Html html={e.homework.html} />}
                  <Attachments files={e.homework.attachments} />
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
