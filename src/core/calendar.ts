// Export de l'emploi du temps au format iCalendar (.ics), importable dans Google Agenda,
// Outlook, l'agenda de l'iPhone ou d'Android.

import { CacheKeys, type CalendarExportOptions, type HomeworkSummary, type Lesson } from '../shared/types'
import { ofSubject } from '../shared/subjects'
import { data } from './data'
import { cache, settings } from './store'
import { cachedSites } from './teacherDetect'
import { utf8 } from './util'

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** « 2026-10-12T08:00 » (heure locale) → « 20261012T060000Z » (UTC). */
function utc(iso: string): string {
  const [date, time = '00:00'] = iso.split('T')
  const [y, m, d] = date!.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const t = new Date(y!, m! - 1, d!, h ?? 0, min ?? 0)
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}00Z`
}

function dateOnly(s: string, plusDays = 0): string {
  const [y, m, d] = s.split('-').map(Number)
  const t = new Date(y!, m! - 1, d! + plusDays)
  return `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}`
}

function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** Coupe les lignes à 75 octets comme l'exige la norme (continuation par un espace). */
function fold(line: string): string {
  const out: string[] = []
  let current = ''
  let bytes = 0
  for (const ch of line) {
    const b = utf8(ch).length
    if (bytes + b > 74) {
      out.push(current)
      current = ` ${ch}`
      bytes = 1 + b
    } else {
      current += ch
      bytes += b
    }
  }
  out.push(current)
  return out.join('\r\n')
}

async function fetchLessons(from: Date, weeks: number): Promise<Lesson[]> {
  const all: Lesson[] = []
  // Par tranches de 4 semaines pour ne pas demander une période trop longue d'un coup.
  for (let w = 0; w < weeks; w += 4) {
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate() + w * 7)
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + Math.min(4, weeks - w) * 7 - 1)
    const r = await data.timetable(ymd(start), ymd(end))
    all.push(...r.data)
  }
  return all
}

/** Fichier .ics : cours des prochaines semaines, contrôles (et devoirs si demandé). */
export async function buildCalendar(opts: CalendarExportOptions): Promise<string> {
  const weeks = Math.min(16, Math.max(1, Math.round(opts.weeks)))
  const today = new Date()
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7))
  const lessons = await fetchLessons(monday, weeks)
  const stamp = utc(`${ymd(today)}T${pad(today.getHours())}:${pad(today.getMinutes())}`)

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sacado//Emploi du temps//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Emploi du temps (Sacado)',
    'X-WR-TIMEZONE:Europe/Paris'
  ]

  for (const l of lessons) {
    if (l.type === 'CONGE') {
      lines.push(
        'BEGIN:VEVENT',
        `UID:conge-${l.id}-${l.start.slice(0, 10)}@sacado`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${dateOnly(l.start.slice(0, 10))}`,
        `DTEND;VALUE=DATE:${dateOnly(l.start.slice(0, 10), 1)}`,
        `SUMMARY:${esc(l.subject)}`,
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      )
      continue
    }
    const details = [l.teacher, l.group, l.modified ? 'Cours modifié' : ''].filter(Boolean).join(' · ')
    lines.push(
      'BEGIN:VEVENT',
      `UID:cours-${l.id}-${l.start}@sacado`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utc(l.start)}`,
      `DTEND:${utc(l.end)}`,
      `SUMMARY:${esc(l.cancelled ? `ANNULÉ – ${l.subject}` : l.subject)}`,
      ...(l.room ? [`LOCATION:${esc(l.room)}`] : []),
      ...(details ? [`DESCRIPTION:${esc(details)}`] : []),
      ...(l.cancelled ? ['STATUS:CANCELLED', 'TRANSP:TRANSPARENT'] : []),
      'END:VEVENT'
    )
  }

  const homework = cache.get<HomeworkSummary[]>(CacheKeys.homework)?.data ?? []
  for (const h of homework) {
    if (h.isTest ? !opts.includeTests : !opts.includeHomework) continue
    lines.push(
      'BEGIN:VEVENT',
      `UID:devoir-${h.id}@sacado`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dateOnly(h.date)}`,
      `DTEND;VALUE=DATE:${dateOnly(h.date, 1)}`,
      `SUMMARY:${esc(h.isTest ? `📝 Contrôle : ${h.subject}` : `Devoir : ${h.subject}`)}`,
      'TRANSP:TRANSPARENT',
      ...(h.isTest ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`Contrôle ${ofSubject(h.subject)} demain`)}`, 'TRIGGER:-PT15H', 'END:VALARM'] : []),
      'END:VEVENT'
    )
  }
  // Interros annoncées sur le site du prof.
  const sites = settings.get().teacherSite.enabled && opts.includeTests ? cachedSites() : []
  for (const site of sites) {
    for (const t of site.tests.filter((x) => x.date >= ymd(today))) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:site-${t.id.replace(/[^\w-]/g, '')}@sacado`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${dateOnly(t.date)}`,
        `DTEND;VALUE=DATE:${dateOnly(t.date, 1)}`,
        `SUMMARY:${esc(`📝 ${t.title.split(' - ')[0]} : ${site.label}`)}`,
        ...(t.topic ? [`DESCRIPTION:${esc(t.topic)}`] : []),
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      )
    }
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
