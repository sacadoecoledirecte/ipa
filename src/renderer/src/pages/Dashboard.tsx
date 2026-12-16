import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, BookOpenCheck, Clock, Globe, GraduationCap, Mail, NotebookPen, Paperclip, PartyPopper, Sparkles } from 'lucide-react'
import { CacheKeys, type HomeworkSummary, type Lesson, type PersonalTask } from '../../../shared/types'
import { useToast } from '../components/Toasts'
import { Card, DoneCheck, Empty, gradeTone, OfflineNote, Spinner, SubjectDot, subjectVars } from '../components/ui'
import { useApp } from '../lib/context'
import {
  addDays,
  capitalize,
  countdown,
  daysUntil,
  errorMessage,
  fmtNum,
  longDay,
  messageDate,
  minutesOfDay,
  plural,
  relativeDay,
  roomLabel,
  time,
  ymd
} from '../lib/format'
import { api, isReadOnly, useNow, useResource } from '../lib/hooks'
import { lineKey, revisionParams, siteTodos, testLabel, upcomingSiteTests, useSiteDone, useTeacherSites, type SiteTodo } from '../lib/teacherSite'
import { clarifyLine } from '../../../shared/siteClarify'

function nowIso(d: Date): string {
  return `${ymd(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function Dashboard(): ReactNode {
  const { account, navigate, hasModule } = useApp()
  const toast = useToast()
  const now = useNow(30_000)
  const today = ymd(now)
  const until = ymd(addDays(now, 7))

  const hw = useResource(hasModule('CAHIER_DE_TEXTES') ? CacheKeys.homework : null, () => api().data.homework())
  const edt = useResource(hasModule('EDT') ? CacheKeys.timetable(today, until) : null, () =>
    api().data.timetable(today, until)
  )
  const grades = useResource(hasModule('NOTES') ? CacheKeys.grades : null, () => api().data.grades())
  const msgs = useResource(hasModule('MESSAGERIE') ? CacheKeys.messages('received') : null, () =>
    api().data.messages('received')
  )

  // Site du prof (didrit.fr) : interros annoncées et exercices à faire.
  const sites = useTeacherSites()
  const [siteDone, setSiteDone] = useSiteDone()
  const siteTests = upcomingSiteTests(sites.data, today).filter(({ test }) => daysUntil(test.date) <= 21)
  const siteTodo = siteTodos(sites.data, siteDone, today)

  const [tasks, setTasks] = useState<PersonalTask[]>([])
  useEffect(() => {
    void api().tasks.list().then(setTasks)
    return api().on('data-changed', (what) => {
      if (what === 'tasks') void api().tasks.list().then(setTasks)
    })
  }, [])

  const homework = hw.data ?? []
  const upcoming = homework.filter((h) => h.date >= today)
  const tests = upcoming.filter((h) => h.isTest && daysUntil(h.date) <= 21).slice(0, 5)
  const todo = upcoming.filter((h) => !h.done)
  const tomorrow = ymd(addDays(now, 1))
  const todoTomorrow = [
    ...todo.filter((h) => h.date === tomorrow),
    ...tasks.filter((t) => !t.done && t.date === tomorrow),
    ...siteTodo.filter((t) => t.due === tomorrow)
  ]
  const testsThisWeek = [...tests.map((t) => t.date), ...siteTests.map(({ test }) => test.date)].filter((d) => daysUntil(d) <= 7)
  const unread = (msgs.data ?? []).filter((m) => !m.read)

  const myTodo = tasks.filter((t) => !t.done && t.date && t.date >= today)
  const todoByDate = useMemo(() => {
    const map = new Map<string, { homework: HomeworkSummary[]; tasks: PersonalTask[]; site: SiteTodo[] }>()
    const slot = (d: string) => map.get(d) ?? map.set(d, { homework: [], tasks: [], site: [] }).get(d)!
    for (const h of todo) slot(h.date).homework.push(h)
    for (const t of myTodo) slot(t.date!).tasks.push(t)
    for (const t of siteTodo) slot(t.due < today ? today : t.due).site.push(t)
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, 3)
  }, [todo, myTodo, siteTodo, today])

  const toggleTask = (t: PersonalTask, done: boolean): void => {
    setTasks((list) => list.map((x) => (x.id === t.id ? { ...x, done } : x)))
    void api().tasks.save({ ...t, done }).then(setTasks)
  }

  const setDone = async (h: HomeworkSummary, done: boolean): Promise<void> => {
    hw.mutate((list) => list.map((x) => (x.id === h.id ? { ...x, done } : x)))
    try {
      await api().data.setHomeworkDone(h.id, done)
    } catch (e) {
      hw.mutate((list) => list.map((x) => (x.id === h.id ? { ...x, done: !done } : x)))
      toast(errorMessage(e), 'error')
    }
  }

  const summary: string[] = []
  if (hw.data) {
    summary.push(
      todoTomorrow.length
        ? `${plural(todoTomorrow.length, 'devoir')} à faire pour demain`
        : 'rien à rendre pour demain'
    )
    if (testsThisWeek.length) summary.push(`${plural(testsThisWeek.length, 'contrôle')} cette semaine`)
  }
  if (unread.length) summary.push(`${plural(unread.length, 'message')} non lu${unread.length > 1 ? 's' : ''}`)

  const latestGrades = useMemo(
    () => [...(grades.data?.grades ?? [])].sort((a, b) => b.enteredOn.localeCompare(a.enteredOn)).slice(0, 6),
    [grades.data]
  )

  // Prochaine interro, d'EcoleDirecte ou du site du prof.
  const nextTest = [
    ...tests.map((t) => ({ date: t.date, subject: t.subject, topic: '', open: () => navigate('devoirs', { filter: 'tests' }) })),
    ...siteTests.map(({ site, test }) => ({
      date: test.date,
      subject: site.label,
      topic: test.topic,
      open: () => navigate('devoirs', { filter: 'tests' })
    }))
  ].sort((a, b) => a.date.localeCompare(b.date))[0]

  return (
    <div className="dashboard">
      <header className="dash-hello">
        <div>
          <div className="dash-date">{capitalize(longDay(now))}</div>
          <h1>Bonjour {account.prenom} 👋</h1>
          {summary.length > 0 && <p className="dash-summary">{capitalize(summary.join(', '))}.</p>}
        </div>
        <OfflineNote error={hw.error && hw.offline ? hw.error : null} updatedAt={hw.updatedAt} />
      </header>

      {/* Tuiles : l'essentiel d'un coup d'œil ; la prochaine interro est un post-it. */}
      <div className="dash-tiles">
        {nextTest && (
          <button type="button" className="dash-tile tile-test" onClick={nextTest.open}>
            <span className="dash-tile-label">Prochaine interro</span>
            <span className={`dash-tile-big ${daysUntil(nextTest.date) <= 1 ? 'word' : ''}`}>
              {daysUntil(nextTest.date) <= 0 ? 'Aujourd’hui' : daysUntil(nextTest.date) === 1 ? 'Demain' : `J-${daysUntil(nextTest.date)}`}
            </span>
            <span className="dash-tile-sub">
              {nextTest.subject}
              {nextTest.topic ? ` · ${nextTest.topic}` : ''}
            </span>
          </button>
        )}
        {hasModule('CAHIER_DE_TEXTES') && (
          <button type="button" className="dash-tile tile-todo" onClick={() => navigate('devoirs')}>
            <span className="dash-tile-label">À faire</span>
            <span className="dash-tile-big">{hw.data ? todoTomorrow.length : '–'}</span>
            <span className="dash-tile-sub">{todoTomorrow.length > 1 ? 'devoirs' : 'devoir'} pour demain</span>
          </button>
        )}
        {hasModule('MESSAGERIE') && (
          <button type="button" className="dash-tile tile-msg" onClick={() => navigate('messages')}>
            <span className="dash-tile-label">Messages</span>
            <span className="dash-tile-big">{msgs.data ? unread.length : '–'}</span>
            <span className="dash-tile-sub">{unread.length > 1 ? 'non lus' : 'non lu'}</span>
          </button>
        )}
        {hasModule('NOTES') && latestGrades[0] && (
          <button type="button" className="dash-tile tile-grade" onClick={() => navigate('notes')}>
            <span className="dash-tile-label">Dernière note</span>
            <span className="dash-tile-big">
              {latestGrades[0].value !== null ? fmtNum(latestGrades[0].value) : latestGrades[0].raw || '–'}
              {latestGrades[0].value !== null && <small>/{fmtNum(latestGrades[0].outOf)}</small>}
            </span>
            <span className="dash-tile-sub">{latestGrades[0].subject}</span>
          </button>
        )}
      </div>

      <div className="dash-grid">
        {hasModule('EDT') && (
          <ScheduleCard lessons={edt.data} loading={edt.loading} now={now} onOpen={() => navigate('edt')} />
        )}

        {hasModule('CAHIER_DE_TEXTES') && (
          <div className="dash-col">
            <Card
              title="Contrôles à venir"
              icon={<NotebookPen size={17} />}
              className="card-tests"
              action={
                <button className="link-btn" onClick={() => navigate('devoirs', { filter: 'tests' })}>
                  Tout voir <ArrowRight size={14} />
                </button>
              }
            >
              {!hw.data && hw.loading ? (
                <div className="card-loading"><Spinner /></div>
              ) : tests.length === 0 && siteTests.length === 0 ? (
                <div className="muted-line">Aucun contrôle annoncé.</div>
              ) : (
                <ul className="test-list">
                  {siteTests.map(({ site: data, test: t }) => {
                      const n = daysUntil(t.date)
                      return (
                        <li key={data.url + t.id} style={subjectVars(data.subject)} onClick={() => navigate('site', { site: data.url })}>
                          <span className="test-bar" />
                          <div className="test-main">
                            <div className="test-subject">
                              {data.label} <span className="muted">· {testLabel(t)}</span>
                            </div>
                            <div className="test-date">
                              {relativeDay(t.date)}
                              {t.topic ? ` · ${t.topic}` : ''}
                            </div>
                          </div>
                          <span className={`pill ${n <= 1 ? 'pill-danger' : n <= 3 ? 'pill-warn' : ''}`}>{countdown(t.date)}</span>
                          <button
                            className="btn btn-small test-revise"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate('revisions', revisionParams(data, t))
                            }}
                            title="Préparer une fiche, un quiz…"
                          >
                            <Sparkles size={13} /> Réviser
                          </button>
                        </li>
                      )
                    })}
                  {tests.map((t) => {
                    const n = daysUntil(t.date)
                    return (
                      <li key={t.id} style={subjectVars(t.subject, t.subjectCode)} onClick={() => navigate('devoirs', { focus: String(t.id) })}>
                        <span className="test-bar" />
                        <div className="test-main">
                          <div className="test-subject">{t.subject}</div>
                          <div className="test-date">{relativeDay(t.date)}</div>
                        </div>
                        <span className={`pill ${n <= 1 ? 'pill-danger' : n <= 3 ? 'pill-warn' : ''}`}>{countdown(t.date)}</span>
                        {!isReadOnly() && (
                          <button
                            className="btn btn-small test-revise"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate('revisions', { testId: String(t.id) })
                            }}
                            title="Préparer une fiche, un quiz…"
                          >
                            <Sparkles size={13} /> Réviser
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>

            <Card
              title="À faire"
              icon={<BookOpenCheck size={17} />}
              action={
                <button className="link-btn" onClick={() => navigate('devoirs')}>
                  Tous les devoirs <ArrowRight size={14} />
                </button>
              }
            >
              {!hw.data && hw.loading ? (
                <div className="card-loading"><Spinner /></div>
              ) : todoByDate.length === 0 ? (
                <Empty icon={<PartyPopper size={22} />} title="Tout est fait !" />
              ) : (
                <div className="todo-groups">
                  {todoByDate.map(([date, { homework: items, tasks: mine, site: fromSite }]) => (
                    <div key={date} className="todo-group">
                      <div className="todo-date">
                        {relativeDay(date)} <span>{items.length + mine.length + fromSite.length}</span>
                      </div>
                      {fromSite.map(({ site: data, line }) => {
                        const clear = clarifyLine(data, line)
                        return (
                          <div
                            key={lineKey(data, line)}
                            className="todo-row"
                            onClick={() => navigate('devoirs', { focus: `site-${line.id}` })}
                            title={`Écrit par le prof : « ${line.text} »`}
                          >
                            <DoneCheck done={false} onChange={(v) => setSiteDone(lineKey(data, line), v)} label={clear.title} />
                            <SubjectDot name={data.subject} />
                            <span className="todo-subject">
                              {data.label} <span className="muted">· {clear.title}</span>
                            </span>
                            {clear.files.length > 0 && <Paperclip size={13} className="muted-icon" />}
                            <span className="pill pill-small pill-site" style={subjectVars(data.subject)}>
                              <Globe size={11} /> Site
                            </span>
                          </div>
                        )
                      })}
                      {mine.map((t) => (
                        <div key={t.id} className="todo-row" onClick={() => navigate('devoirs')}>
                          <DoneCheck done={t.done} onChange={(v) => toggleTask(t, v)} label={t.title} />
                          {t.subject ? <SubjectDot name={t.subject} /> : <span className="subject-dot placeholder" />}
                          <span className="todo-subject">{t.title}</span>
                          <span className="pill pill-small">Perso</span>
                        </div>
                      ))}
                      {items.map((h) => (
                        <div key={h.id} className={`todo-row ${h.done ? 'done' : ''}`} onClick={() => navigate('devoirs', { focus: String(h.id) })}>
                          <DoneCheck done={h.done} onChange={(v) => void setDone(h, v)} label={`Devoir de ${h.subject}`} />
                          <SubjectDot name={h.subject} code={h.subjectCode} />
                          <span className="todo-subject">{h.subject}</span>
                          {h.isTest && <span className="pill pill-danger pill-small">Contrôle</span>}
                          {h.hasDocuments && <Paperclip size={13} className="muted-icon" />}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        {hasModule('NOTES') && (
          <Card
            title="Dernières notes"
            icon={<GraduationCap size={17} />}
            action={
              <button className="link-btn" onClick={() => navigate('notes')}>
                Toutes les notes <ArrowRight size={14} />
              </button>
            }
          >
            {!grades.data && grades.loading ? (
              <div className="card-loading"><Spinner /></div>
            ) : latestGrades.length === 0 ? (
              <div className="muted-line">Aucune note.</div>
            ) : (
              <ul className="grade-feed">
                {latestGrades.map((g) => (
                  <li key={g.id}>
                    <span className={`grade-badge tone-${gradeTone(g.value, g.outOf)}`}>
                      {g.value !== null ? fmtNum(g.value) : g.raw || '–'}
                      {g.value !== null && g.outOf !== 20 && <small>/{fmtNum(g.outOf)}</small>}
                    </span>
                    <div className="grade-feed-text">
                      <div className="grade-feed-subject">
                        <SubjectDot name={g.subject} code={g.subjectCode} size={8} /> {g.subject}
                      </div>
                      <div className="grade-feed-title">{g.title}</div>
                    </div>
                    <span className="grade-feed-date">{daysUntil(g.date) === 0 ? "Aujourd'hui" : messageDate(`${g.date}T00:00`)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {hasModule('MESSAGERIE') && (
          <Card
            title={unread.length ? `Messages · ${unread.length} non lu${unread.length > 1 ? 's' : ''}` : 'Messages'}
            icon={<Mail size={17} />}
            action={
              <button className="link-btn" onClick={() => navigate('messages')}>
                Messagerie <ArrowRight size={14} />
              </button>
            }
          >
            {!msgs.data && msgs.loading ? (
              <div className="card-loading"><Spinner /></div>
            ) : (msgs.data ?? []).length === 0 ? (
              <div className="muted-line">Aucun message.</div>
            ) : (
              <ul className="msg-feed">
                {(msgs.data ?? []).slice(0, 5).map((m) => (
                  <li key={m.id} className={m.read ? '' : 'unread'} onClick={() => navigate('messages', { id: String(m.id) })}>
                    <span className="msg-dot" />
                    <div className="msg-feed-text">
                      <div className="msg-feed-from">{m.from || '—'}</div>
                      <div className="msg-feed-subject">{m.subject}</div>
                    </div>
                    <span className="msg-feed-date">{messageDate(m.date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  )
}

function ScheduleCard({
  lessons,
  loading,
  now,
  onOpen
}: {
  lessons: Lesson[] | null
  loading: boolean
  now: Date
  onOpen: () => void
}): ReactNode {
  const today = ymd(now)
  const current = nowIso(now)

  const { day, list } = useMemo(() => {
    const byDay = new Map<string, Lesson[]>()
    for (const l of lessons ?? []) {
      const d = l.start.slice(0, 10)
      byDay.set(d, [...(byDay.get(d) ?? []), l])
    }
    const todays = byDay.get(today) ?? []
    if (todays.length > 0 && todays.some((l) => l.end > current)) return { day: today, list: todays }
    const next = [...byDay.keys()].sort().find((d) => d > today)
    return next ? { day: next, list: byDay.get(next)! } : { day: today, list: todays }
  }, [lessons, today, current])

  const title = day === today ? "Aujourd'hui" : relativeDay(day)
  const active = list.filter((l) => !l.cancelled)
  const first = active[0]
  const last = active[active.length - 1]

  return (
    <Card
      title={title}
      icon={<Clock size={17} />}
      className="card-schedule"
      action={
        <button className="link-btn" onClick={onOpen}>
          Semaine <ArrowRight size={14} />
        </button>
      }
    >
      {first && last && (
        <div className="schedule-span">
          {time(first.start)} – {time(last.end)} · {plural(active.length, 'cours', 'cours')}
        </div>
      )}
      {!lessons && loading ? (
        <div className="card-loading"><Spinner /></div>
      ) : list.length === 0 ? (
        <Empty icon={<PartyPopper size={22} />} title="Pas de cours" />
      ) : (
        <ol className="schedule">
          {list.map((l, i) => {
            const prev = list[i - 1]
            const gap = prev ? minutesOfDay(l.start) - minutesOfDay(prev.end) : 0
            const isNow = !l.cancelled && l.start <= current && current < l.end
            const isNext = !isNow && !l.cancelled && l.start > current && !list.slice(0, i).some((x) => !x.cancelled && x.start > current)
            const progress = isNow
              ? (minutesOfDay(current) - minutesOfDay(l.start)) / Math.max(1, minutesOfDay(l.end) - minutesOfDay(l.start))
              : 0
            const minutesTo = isNext && day === today ? minutesOfDay(l.start) - minutesOfDay(current) : null
            return (
              <li key={`${l.id}-${l.start}`}>
                {gap >= 30 && (
                  <div className="schedule-gap">
                    {minutesOfDay(prev!.end) <= 13 * 60 && minutesOfDay(l.start) >= 12 * 60 ? 'Pause déjeuner' : 'Pause'} ·{' '}
                    {gap >= 60 ? `${Math.floor(gap / 60)}h${String(gap % 60).padStart(2, '0')}` : `${gap} min`}
                  </div>
                )}
                <div
                  className={`lesson-row ${l.cancelled ? 'cancelled' : ''} ${isNow ? 'now' : ''} ${l.start < current && l.end <= current && day === today ? 'past' : ''}`}
                  style={subjectVars(l.subject, l.subjectCode)}
                >
                  <div className="lesson-time">
                    <span>{time(l.start)}</span>
                    <span>{time(l.end)}</span>
                  </div>
                  <div className="lesson-bar" />
                  <div className="lesson-main">
                    <div className="lesson-subject">
                      {l.subject}
                      {l.cancelled && <span className="pill pill-danger pill-small">{l.statusLabel || 'Annulé'}</span>}
                      {!l.cancelled && l.modified && <span className="pill pill-warn pill-small">{l.statusLabel || 'Modifié'}</span>}
                      {!l.cancelled && l.isTest && <span className="pill pill-warn pill-small">Contrôle</span>}
                      {isNow && <span className="pill pill-accent pill-small">En cours</span>}
                      {minutesTo !== null && minutesTo <= 90 && (
                        <span className="pill pill-small">dans {minutesTo} min</span>
                      )}
                    </div>
                    <div className="lesson-meta">
                      {[roomLabel(l.room), l.teacher].filter(Boolean).join(' · ')}
                    </div>
                    {isNow && (
                      <div className="lesson-progress">
                        <span style={{ width: `${Math.round(progress * 100)}%` }} />
                      </div>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </Card>
  )
}
