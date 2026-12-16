import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookOpenCheck, CalendarPlus, ChevronLeft, ChevronRight, FilePen, MapPin, NotebookText, RefreshCw, User, Users, X } from 'lucide-react'
import { format, getISOWeek } from 'date-fns'
import { fr } from 'date-fns/locale'
import { CacheKeys, type Lesson } from '../../../shared/types'
import { useToast } from '../components/Toasts'
import { ErrorNote, OfflineNote, PageHeader, Spinner, subjectVars } from '../components/ui'
import { useApp } from '../lib/context'
import { addDays, capitalize, errorMessage, longDay, minutesOfDay, mondayOf, roomLabel, time, ymd } from '../lib/format'
import { api, isReadOnly, useBackClose, useIsNarrow, useNow, useResource } from '../lib/hooks'

const PX_PER_MIN = 1.15

interface Placed {
  lesson: Lesson
  lane: number
  lanes: number
}

/** Répartit les cours qui se chevauchent (groupes, cours annulés + remplacement) en colonnes. */
function layoutDay(lessons: Lesson[]): Placed[] {
  const sorted = [...lessons].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))
  const out: Placed[] = []
  let cluster: Placed[] = []
  let clusterEnd = ''
  const flush = (): void => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1))
    cluster.forEach((p) => (p.lanes = lanes))
    out.push(...cluster)
    cluster = []
  }
  for (const lesson of sorted) {
    if (cluster.length && lesson.start >= clusterEnd) flush()
    const used = new Set(cluster.filter((p) => p.lesson.end > lesson.start).map((p) => p.lane))
    let lane = 0
    while (used.has(lane)) lane++
    cluster.push({ lesson, lane, lanes: 1 })
    if (lesson.end > clusterEnd) clusterEnd = lesson.end
  }
  if (cluster.length) flush()
  return out
}

function isAllDay(l: Lesson): boolean {
  return l.type === 'CONGE' || minutesOfDay(l.end) - minutesOfDay(l.start) >= 8 * 60
}

export function Timetable(): ReactNode {
  const { navigate, params } = useApp()
  const now = useNow(60_000)
  const [exporting, setExporting] = useState(params.export === '1')
  const [monday, setMonday] = useState(() => {
    const d = new Date()
    // Le week-end, on affiche directement la semaine suivante.
    return mondayOf(d.getDay() === 6 || d.getDay() === 0 ? addDays(d, 2) : d)
  })
  const [selected, setSelected] = useState<Lesson | null>(null)
  useBackClose(() => setSelected(null), selected !== null)
  const from = ymd(monday)
  const to = ymd(addDays(monday, 6))
  const edt = useResource(CacheKeys.timetable(from, to), () => api().data.timetable(from, to))

  const lessons = edt.data ?? []
  const today = ymd(now)

  const days = useMemo(() => {
    const list: string[] = []
    for (let i = 0; i < 7; i++) {
      const d = ymd(addDays(monday, i))
      if (i < 5 || lessons.some((l) => l.start.startsWith(d))) list.push(d)
    }
    return list
  }, [monday, lessons])

  // Sur téléphone : un jour à la fois (onglets des jours, glisser pour changer).
  const narrow = useIsNarrow()
  const [focus, setFocus] = useState(today)
  const pendingFocus = useRef<'first' | 'last' | null>(null)
  useEffect(() => {
    if (days.includes(focus)) return
    const want = pendingFocus.current
    pendingFocus.current = null
    setFocus(want === 'last' ? days[days.length - 1]! : want === 'first' ? days[0]! : days.includes(today) ? today : days[0]!)
  }, [days, focus, today])
  const shiftDay = (delta: number): void => {
    const i = days.indexOf(focus) + delta
    if (i >= 0 && i < days.length) return setFocus(days[i]!)
    pendingFocus.current = delta < 0 ? 'last' : 'first'
    setMonday(addDays(monday, delta < 0 ? -7 : 7))
  }
  const touch = useRef<{ x: number; y: number } | null>(null)
  const shown = narrow ? days.filter((d) => d === focus) : days

  const timed = lessons.filter((l) => !isAllDay(l))
  const startMin = Math.min(8 * 60, ...timed.map((l) => Math.floor(minutesOfDay(l.start) / 60) * 60))
  const endMin = Math.max(17 * 60, ...timed.map((l) => Math.ceil(minutesOfDay(l.end) / 60) * 60))
  const hours: number[] = []
  for (let m = startMin; m <= endMin; m += 60) hours.push(m)
  const height = (endMin - startMin) * PX_PER_MIN

  const nowMin = now.getHours() * 60 + now.getMinutes()
  const sunday = addDays(monday, days.length > 5 ? days.length - 1 : 4)
  const thisWeek = ymd(mondayOf(new Date())) === from

  return (
    <div className="page-edt">
      <PageHeader
        title="Emploi du temps"
        subtitle={`Semaine ${getISOWeek(monday)} · du ${format(monday, 'd MMMM', { locale: fr })} au ${format(sunday, 'd MMMM', { locale: fr })}`}
      >
        <OfflineNote error={edt.offline ? edt.error : null} updatedAt={edt.updatedAt} />
        <div className="week-nav">
          <button className="btn btn-icon" onClick={() => setMonday(addDays(monday, -7))} aria-label="Semaine précédente">
            <ChevronLeft size={18} />
          </button>
          <button className="btn" onClick={() => setMonday(mondayOf(new Date()))} disabled={thisWeek}>
            Cette semaine
          </button>
          <button className="btn btn-icon" onClick={() => setMonday(addDays(monday, 7))} aria-label="Semaine suivante">
            <ChevronRight size={18} />
          </button>
        </div>
        {!isReadOnly() && (
          <button className="btn" onClick={() => setExporting(true)} title="Exporter vers Google Agenda, Outlook ou ton téléphone">
            <CalendarPlus size={16} /> Exporter
          </button>
        )}
        <button className="btn btn-icon" onClick={() => void edt.reload()} title="Actualiser" disabled={edt.loading}>
          <RefreshCw size={16} className={edt.loading ? 'spin' : ''} />
        </button>
      </PageHeader>

      {exporting && !isReadOnly() && <ExportDialog onClose={() => setExporting(false)} />}

      {edt.error && !edt.data && <ErrorNote error={edt.error} onRetry={() => void edt.reload()} />}

      {narrow && (
        <div className="edt-daytabs" role="tablist">
          {days.map((d) => {
            const n = lessons.filter((l) => l.start.startsWith(d) && !l.cancelled && !isAllDay(l)).length
            return (
              <button
                key={d}
                role="tab"
                aria-selected={d === focus}
                className={`edt-daytab ${d === focus ? 'active' : ''} ${d === today ? 'today' : ''}`}
                onClick={() => setFocus(d)}
              >
                <span>{format(new Date(`${d}T12:00`), 'EEE', { locale: fr }).replace('.', '')}</span>
                <strong>{format(new Date(`${d}T12:00`), 'd')}</strong>
                <i>{n > 0 ? `${n} cours` : '—'}</i>
              </button>
            )
          })}
        </div>
      )}

      <div
        className={`edt ${narrow ? 'edt-oneday' : ''}`}
        style={{ gridTemplateColumns: `${narrow ? 44 : 56}px repeat(${shown.length}, minmax(0, 1fr))` }}
        onTouchStart={(e) => {
          const t = e.touches[0]
          touch.current = t ? { x: t.clientX, y: t.clientY } : null
        }}
        onTouchEnd={(e) => {
          const start = touch.current
          const t = e.changedTouches[0]
          touch.current = null
          if (!narrow || !start || !t) return
          const dx = t.clientX - start.x
          if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(t.clientY - start.y)) shiftDay(dx < 0 ? 1 : -1)
        }}
      >
        <div className="edt-corner" />
        {shown.map((d) => {
          const allDay = lessons.filter((l) => l.start.startsWith(d) && isAllDay(l))
          return (
            <div key={d} className={`edt-dayhead ${d === today ? 'today' : ''}`}>
              <span className="edt-dayname">{capitalize(format(new Date(`${d}T12:00`), 'EEEE', { locale: fr }))}</span>
              <span className="edt-daynum">{format(new Date(`${d}T12:00`), 'd')}</span>
              {allDay.map((l) => (
                <span key={l.id} className="edt-allday" title={l.subject}>
                  {l.subject}
                </span>
              ))}
            </div>
          )
        })}

        <div className="edt-hours" style={{ height }}>
          {hours.map((m) => (
            <span key={m} style={{ top: (m - startMin) * PX_PER_MIN }}>
              {m / 60}h
            </span>
          ))}
        </div>

        {shown.map((d) => {
          const placed = layoutDay(lessons.filter((l) => l.start.startsWith(d) && !isAllDay(l)))
          return (
            <div key={d} className={`edt-col ${d === today ? 'today' : ''}`} style={{ height }}>
              {hours.map((m) => (
                <div key={m} className="edt-line" style={{ top: (m - startMin) * PX_PER_MIN }} />
              ))}
              {placed.map(({ lesson: l, lane, lanes }) => {
                const top = (minutesOfDay(l.start) - startMin) * PX_PER_MIN
                const h = Math.max(18, (minutesOfDay(l.end) - minutesOfDay(l.start)) * PX_PER_MIN - 3)
                return (
                  <button
                    key={`${l.id}-${l.start}`}
                    className={`edt-lesson ${l.cancelled ? 'cancelled' : ''} ${l.modified ? 'modified' : ''} ${h < 44 ? 'compact' : ''}`}
                    style={{
                      ...subjectVars(l.subject, l.subjectCode),
                      top,
                      height: h,
                      left: `calc(${(lane / lanes) * 100}% + 3px)`,
                      width: `calc(${100 / lanes}% - 6px)`
                    }}
                    onClick={() => setSelected(l)}
                    title={`${l.subject} · ${time(l.start)}–${time(l.end)}${l.statusLabel ? ` · ${l.statusLabel}` : ''}${l.isTest ? ' · contrôle' : ''}`}
                  >
                    <span className="edt-lesson-subject">
                      {l.subject}
                      {l.hasHomework && <BookOpenCheck size={12} />}
                      {l.isTest && <FilePen size={12} aria-label="Contrôle" />}
                    </span>
                    {h >= 44 && (
                      <span className="edt-lesson-meta">
                        {l.cancelled
                          ? l.statusLabel || 'Annulé'
                          : [l.statusLabel, roomLabel(l.room), time(l.start)].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {h >= 64 && !l.cancelled && l.teacher && <span className="edt-lesson-meta">{l.teacher}</span>}
                  </button>
                )
              })}
              {d === today && nowMin >= startMin && nowMin <= endMin && (
                <div className="edt-now" style={{ top: (nowMin - startMin) * PX_PER_MIN }} />
              )}
            </div>
          )
        })}

        {!edt.data && edt.loading && (
          <div className="edt-loading">
            <Spinner size={22} />
          </div>
        )}
      </div>

      {edt.data && lessons.length === 0 && <div className="muted-line center">Aucun cours cette semaine.</div>}

      {selected && (
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <aside className="drawer" style={subjectVars(selected.subject, selected.subjectCode)} onClick={(e) => e.stopPropagation()}>
            <button className="icon-btn drawer-close" onClick={() => setSelected(null)} aria-label="Fermer">
              <X size={18} />
            </button>
            <div className="drawer-color" />
            <h2>{selected.subject}</h2>
            <div className="drawer-when">
              {capitalize(longDay(selected.start.slice(0, 10)))} · {time(selected.start)} – {time(selected.end)}
            </div>
            <div className="drawer-tags">
              {selected.cancelled && <span className="pill pill-danger">{selected.statusLabel || 'Annulé'}</span>}
              {selected.modified && <span className="pill pill-warn">{selected.statusLabel || 'Modifié'}</span>}
              {selected.isTest && <span className="pill pill-warn">Contrôle</span>}
              {selected.exempted && <span className="pill">Dispensé</span>}
              {selected.type && selected.type !== 'COURS' && <span className="pill">{capitalize(selected.type.toLowerCase())}</span>}
            </div>
            <ul className="drawer-facts">
              {selected.room && (
                <li>
                  <MapPin size={16} /> {roomLabel(selected.room)}
                </li>
              )}
              {selected.teacher && (
                <li>
                  <User size={16} /> {selected.teacher}
                </li>
              )}
              {selected.group && (
                <li>
                  <Users size={16} /> {selected.group}
                </li>
              )}
            </ul>
            <div className="drawer-actions">
              {selected.hasSessionContent && (
                <button className="btn btn-primary" onClick={() => navigate('devoirs', { view: 'jour', date: selected.start.slice(0, 10) })}>
                  <NotebookText size={16} /> Contenu du cours
                </button>
              )}
              {selected.hasHomework && (
                <button className="btn" onClick={() => navigate('devoirs')}>
                  <BookOpenCheck size={16} /> Voir les devoirs
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

function ExportDialog({ onClose }: { onClose: () => void }): ReactNode {
  const toast = useToast()
  const [weeks, setWeeks] = useState(4)
  const [includeTests, setIncludeTests] = useState(true)
  const [includeHomework, setIncludeHomework] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (): Promise<void> => {
    setBusy(true)
    try {
      const path = await api().app.exportCalendar({ weeks, includeTests, includeHomework })
      if (path) {
        toast('Calendrier exporté ✔', 'success')
        onClose()
      }
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  useBackClose(onClose)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Fermer">
          <X size={18} />
        </button>
        <h2>Exporter l’emploi du temps</h2>
        <p className="modal-text">
          Crée un fichier <code>.ics</code> à importer dans ton agenda. Il faudra le refaire si l’emploi du temps change.
        </p>
        <div className="settings-list">
          <div className="setting-row">
            <span>Période</span>
            <select className="select" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
              {[1, 2, 4, 8, 12].map((w) => (
                <option key={w} value={w}>
                  {w === 1 ? 'Cette semaine' : `${w} semaines`}
                </option>
              ))}
            </select>
          </div>
          <label className="toggle-row">
            <div className="toggle-label">Ajouter les contrôles à venir</div>
            <input type="checkbox" className="switch" checked={includeTests} onChange={(e) => setIncludeTests(e.target.checked)} />
          </label>
          <label className="toggle-row">
            <div className="toggle-label">Ajouter les devoirs à rendre</div>
            <input type="checkbox" className="switch" checked={includeHomework} onChange={(e) => setIncludeHomework(e.target.checked)} />
          </label>
        </div>
        <details className="howto">
          <summary>Comment l’importer ?</summary>
          <ul>
            <li>
              <strong>Google Agenda</strong> (sur ordinateur) : Paramètres ⚙ → Importer et exporter → Importer → choisis le fichier. Il
              apparaîtra ensuite sur ton téléphone.
            </li>
            <li>
              <strong>iPhone</strong> : envoie-toi le fichier (mail, AirDrop) et ouvre-le → Ajouter tout.
            </li>
            <li>
              <strong>Outlook</strong> : Fichier → Ouvrir et exporter → Importer.
            </li>
          </ul>
        </details>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>
            {busy ? <Spinner size={16} /> : <CalendarPlus size={16} />} Exporter
          </button>
        </div>
      </div>
    </div>
  )
}
