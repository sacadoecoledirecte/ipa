import { differenceInCalendarDays, format, isSameYear } from 'date-fns'
import { fr } from 'date-fns/locale'

export function ymd(d: Date): string {
  return format(d, 'yyyy-MM-dd')
}

export function parseYmd(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1)
}

/** « 2025-10-13T08:30 » → Date locale */
export function parseLocal(iso: string): Date {
  const [datePart, timePart = '00:00'] = iso.split('T')
  const d = parseYmd(datePart!)
  const [h, min] = timePart.split(':').map(Number)
  d.setHours(h ?? 0, min ?? 0, 0, 0)
  return d
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

export function mondayOf(d: Date): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const day = (r.getDay() + 6) % 7
  r.setDate(r.getDate() - day)
  return r
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** « lundi 13 octobre » */
export function longDay(date: string | Date): string {
  const d = typeof date === 'string' ? parseYmd(date) : date
  return format(d, isSameYear(d, new Date()) ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy', { locale: fr })
}

/** « 13 octobre » */
export function dayMonth(date: string): string {
  return format(parseYmd(date), 'd MMMM', { locale: fr })
}

/** « lun. 13 oct. » */
export function shortDay(date: string | Date): string {
  const d = typeof date === 'string' ? parseYmd(date) : date
  return format(d, 'EEE d MMM', { locale: fr })
}

export function daysUntil(date: string): number {
  return differenceInCalendarDays(parseYmd(date), new Date())
}

/** « Aujourd'hui », « Demain », « Jeudi », « Lundi 20 octobre » */
export function relativeDay(date: string): string {
  const n = daysUntil(date)
  if (n === 0) return "Aujourd'hui"
  if (n === 1) return 'Demain'
  if (n === -1) return 'Hier'
  if (n >= 2 && n < 7) return capitalize(format(parseYmd(date), 'EEEE', { locale: fr }))
  return capitalize(longDay(date))
}

/** « dans 3 j », « demain », « aujourd'hui » */
export function countdown(date: string): string {
  const n = daysUntil(date)
  if (n < 0) return 'passé'
  if (n === 0) return "aujourd'hui"
  if (n === 1) return 'demain'
  if (n < 7) return `dans ${n} j`
  const w = Math.round(n / 7)
  return n < 14 ? `dans ${n} j` : `dans ${w} sem.`
}

/** « 8h00 » */
export function time(iso: string): string {
  const [h, m] = iso.slice(11, 16).split(':')
  return `${Number(h)}h${m ?? '00'}`
}

export function minutesOfDay(iso: string): number {
  const [h, m] = iso.slice(11, 16).split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

export function fmtNum(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–'
  const f = 10 ** digits
  return String(Math.round(n * f) / f).replace('.', ',')
}

export function fmtAgo(ts: number | null | undefined): string {
  if (!ts) return 'jamais'
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 45) return "à l'instant"
  const m = Math.round(s / 60)
  if (m < 60) return `il y a ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `il y a ${h} h`
  return `le ${format(ts, 'd MMM à HH:mm', { locale: fr })}`
}

/** Date de message : heure si aujourd'hui, jour si cette semaine, sinon date courte. */
export function messageDate(iso: string): string {
  const d = parseLocal(iso)
  const n = differenceInCalendarDays(new Date(), d)
  if (n === 0) return format(d, 'HH:mm')
  if (n === 1) return 'Hier'
  if (n < 7) return capitalize(format(d, 'EEEE', { locale: fr }))
  return format(d, isSameYear(d, new Date()) ? 'd MMM' : 'd MMM yyyy', { locale: fr })
}

export function fullDateTime(iso: string): string {
  return format(parseLocal(iso), "EEEE d MMMM yyyy 'à' HH:mm", { locale: fr })
}

export function roomLabel(room: string): string {
  if (!room) return ''
  return /^(salle|labo|gymnase|cdi|amphi|stade|piscine)/i.test(room) ? room : `Salle ${room}`
}

export function plural(n: number, one: string, many?: string): string {
  return `${n} ${n > 1 ? (many ?? `${one}s`) : one}`
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
}
