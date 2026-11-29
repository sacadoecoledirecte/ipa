// Mini-fenêtre toujours au premier plan : cours en cours / prochain cours, salle, compte à rebours.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { MapPin, NotebookPen, X } from 'lucide-react'
import { CacheKeys, type AuthStatus, type HomeworkSummary, type Lesson } from '../../../shared/types'
import { ofSubject } from '../../../shared/subjects'
import { addDays, countdown, minutesOfDay, relativeDay, roomLabel, time, ymd } from '../lib/format'
import { api, useNow } from '../lib/hooks'
import { subjectVars } from './ui'

function useLessons(loggedIn: boolean): Lesson[] {
  const [lessons, setLessons] = useState<Lesson[]>([])
  const today = ymd(new Date())
  const until = ymd(addDays(new Date(), 7))
  useEffect(() => {
    if (!loggedIn) return
    const key = CacheKeys.timetable(today, until)
    const fromCache = (): void => {
      void api().cache.get<Lesson[]>(key).then((c) => c && setLessons(c.data))
    }
    fromCache()
    void api().data.timetable(today, until).then((r) => setLessons(r.data)).catch(() => undefined)
    // Rafraîchissement : à chaque synchro, et toutes les 30 minutes.
    const off = api().on('sync-updated', fromCache)
    const t = setInterval(() => void api().data.timetable(today, until).then((r) => setLessons(r.data)).catch(() => undefined), 30 * 60_000)
    return () => {
      off()
      clearInterval(t)
    }
  }, [loggedIn, today, until])
  return lessons
}

export function MiniWidget({ auth }: { auth: AuthStatus }): ReactNode {
  const loggedIn = auth.state === 'logged-in'
  const now = useNow(20_000)
  const lessons = useLessons(loggedIn)
  const [test, setTest] = useState<HomeworkSummary | null>(null)

  useEffect(() => {
    if (!loggedIn) return
    const load = (): void => {
      void api()
        .cache.get<HomeworkSummary[]>(CacheKeys.homework)
        .then((c) => setTest(c?.data.find((h) => h.isTest && h.date >= ymd(new Date())) ?? null))
    }
    load()
    return api().on('sync-updated', load)
  }, [loggedIn])

  const nowIso = `${ymd(now)}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const { current, next } = useMemo(() => {
    const active = lessons.filter((l) => !l.cancelled && l.type !== 'CONGE')
    return {
      current: active.find((l) => l.start <= nowIso && nowIso < l.end) ?? null,
      next: active.find((l) => l.start > nowIso) ?? null
    }
  }, [lessons, nowIso])

  const main = current ?? next
  const minutesLeft = current ? minutesOfDay(current.end) - minutesOfDay(nowIso) : null
  const sameDay = next && next.start.slice(0, 10) === ymd(now)
  const minutesTo = next && sameDay ? minutesOfDay(next.start) - minutesOfDay(nowIso) : null

  return (
    <div className="mini drag">
      <button className="mini-close" onClick={() => void api().app.closeMini()} aria-label="Fermer">
        <X size={14} />
      </button>
      {!loggedIn ? (
        <div className="mini-empty">Connecte-toi dans Sacado.</div>
      ) : !main ? (
        <div className="mini-empty">Pas de cours prévu cette semaine 🎉</div>
      ) : (
        <>
          <div className="mini-label">
            {current ? `En cours · encore ${minutesLeft} min` : minutesTo !== null && minutesTo <= 120 ? `Dans ${minutesTo} min` : `Prochain cours · ${relativeDay(main.start.slice(0, 10)).toLowerCase()}`}
          </div>
          <div className="mini-lesson" style={subjectVars(main.subject, main.subjectCode)}>
            <span className="mini-bar" />
            <div>
              <div className="mini-subject">{main.subject}</div>
              <div className="mini-meta">
                {time(main.start)}–{time(main.end)}
                {main.room && (
                  <>
                    {' · '}
                    <MapPin size={11} /> {roomLabel(main.room)}
                  </>
                )}
              </div>
            </div>
          </div>
          {current && next && (
            <div className="mini-next">
              Ensuite : <strong>{next.subject}</strong> {sameDay ? `à ${time(next.start)}` : relativeDay(next.start.slice(0, 10)).toLowerCase()}
              {next.room && sameDay ? ` · ${roomLabel(next.room)}` : ''}
            </div>
          )}
          {!current && test && (
            <div className="mini-next">
              <NotebookPen size={11} /> Contrôle {ofSubject(test.subject)} {countdown(test.date)}
            </div>
          )}
        </>
      )}
    </div>
  )
}
