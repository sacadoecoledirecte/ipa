// Synchronisation en arrière-plan et alertes.
// À chaque passage : devoirs, notes, messages, emploi du temps des 2 prochaines semaines, site du prof.
// On compare avec ce qui a déjà été vu (state.json) pour ne notifier que les nouveautés.
// Le tout premier passage après connexion ne notifie rien (sinon : avalanche).

import {
  CacheKeys,
  type HomeworkSummary,
  type MessageSummary,
  type Page,
  type SyncStatus,
  type TeacherSiteData
} from '../shared/types'
import { library } from './library'
import { clarifyLine } from '../shared/siteClarify'
import { ofSubject } from '../shared/subjects'
import { data } from './data'
import { log, platform } from './platform'
import { session } from './session'
import { cache, settings, syncState, tasks } from './store'
import { cachedSites, updateDetection } from './teacherDetect'
import { addDays, Emitter, parseYmd, ymd } from './util'

export { ymd }

/** « demain », « aujourd'hui », « lundi 13 oct. » */
export function dayLabel(date: string): string {
  const today = ymd(new Date())
  if (date === today) return "aujourd'hui"
  if (date === ymd(addDays(new Date(), 1))) return 'demain'
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(parseYmd(date))
}

function hhmm(iso: string): string {
  return iso.slice(11, 16).replace(':', 'h')
}

function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s
}

function fmtNum(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',')
}

export interface NavigateTarget {
  page: Page
  params?: Record<string, string>
}

class SyncEngine extends Emitter<{ updated: SyncStatus; navigate: NavigateTarget }> {
  private timer: ReturnType<typeof setTimeout> | null = null
  private nextAt?: number
  private running = false

  start(): void {
    let wasLoggedIn = session.isLoggedIn()
    session.on('changed', (s) => {
      const loggedIn = s.state === 'logged-in'
      if (loggedIn && !wasLoggedIn) this.schedule(3_000)
      else if (!loggedIn) this.stop()
      wasLoggedIn = loggedIn
    })
    if (session.isLoggedIn()) this.schedule(3_000)
  }

  /** Retour de veille / appli rouverte : synchroniser bientôt si la dernière synchro date un peu. */
  wake(delay = 15_000): void {
    if (!session.isLoggedIn() || this.running) return
    const last = syncState.get().lastSync ?? 0
    if (Date.now() - last < 2 * 60_000) return
    if (this.nextAt && this.nextAt - Date.now() < delay) return
    this.schedule(delay)
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.nextAt = undefined
  }

  schedule(delay = settings.get().syncMinutes * 60_000): void {
    this.stop()
    this.nextAt = Date.now() + delay
    this.timer = setTimeout(() => void this.run(), delay)
  }

  status(): SyncStatus {
    const st = syncState.get()
    return { running: this.running, lastSync: st.lastSync, lastError: st.lastError, nextSync: this.nextAt }
  }

  counts(): { todo: number; unread: number } {
    const today = ymd(new Date())
    const hw = cache.get<HomeworkSummary[]>(CacheKeys.homework)?.data ?? []
    const msgs = cache.get<MessageSummary[]>(CacheKeys.messages('received'))?.data ?? []
    return {
      todo: hw.filter((h) => !h.done && h.date >= today).length,
      unread: msgs.filter((m) => !m.read).length
    }
  }

  async run(): Promise<SyncStatus> {
    if (this.running) return this.status()
    if (!session.isLoggedIn()) {
      this.stop()
      return this.status()
    }
    this.running = true
    this.emit('updated', this.status())
    const errors: string[] = []
    const modules = session.account?.modules ?? []
    const has = (code: string): boolean => modules.length === 0 || modules.includes(code)
    const step = async (fn: () => Promise<void>): Promise<void> => {
      try {
        await fn()
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e))
      }
    }
    try {
      if (has('CAHIER_DE_TEXTES')) await step(() => this.checkHomework())
      if (has('NOTES')) await step(() => this.checkGrades())
      if (has('MESSAGERIE')) await step(() => this.checkMessages())
      if (has('EDT')) await step(() => this.checkTimetable())
      // Le site du prof ne dépend pas d'EcoleDirecte : une panne là-bas ne compte pas comme un échec de synchro.
      try {
        await this.checkTeacherSite()
      } catch (e) {
        log(`Site du prof : ${(e as Error).message}`)
      }
      this.checkRevisionReminders()
      this.checkReminder()
      // Sacado Cloud : révisions faites sur les autres appareils (si l'élève l'a activé).
      await library.sync().catch(() => undefined)
    } finally {
      syncState.update((s) => {
        if (errors.length === 0) s.lastSync = Date.now()
        s.lastError = errors[0]
      })
      this.running = false
      if (session.isLoggedIn()) this.schedule()
      this.emit('updated', this.status())
    }
    return this.status()
  }

  notify(title: string, body: string, page: Page, params?: Record<string, string>): void {
    try {
      platform().notify(title, body, () => this.emit('navigate', { page, params }))
    } catch (e) {
      log(`Notification impossible : ${(e as Error).message}`)
    }
  }

  // ------------------------------------------------------------- Devoirs

  private async checkHomework(): Promise<void> {
    const r = await data.homework()
    if (r.stale) throw new Error(r.error ?? 'Devoirs indisponibles')
    const st = syncState.get()
    const seen = new Set(st.seenHomework)
    const fresh = r.data.filter((h) => !seen.has(h.id))
    const s = settings.get()

    if (st.initialized.homework && fresh.length > 0) {
      const today = ymd(new Date())
      const relevant = fresh.filter((h) => h.date >= today && !h.done)
      const tests = s.notify.tests ? relevant.filter((h) => h.isTest) : []
      const others = relevant.filter((h) => !tests.includes(h))
      const previews = await this.previews(relevant)

      for (const t of tests.slice(0, 3)) {
        this.notify(
          `📝 Contrôle ${ofSubject(t.subject)} ${dayLabel(t.date)}`,
          previews.get(t.id) ?? 'Clique pour préparer tes révisions.',
          'revisions',
          { testId: String(t.id) }
        )
      }
      if (s.notify.homework && others.length === 1) {
        const h = others[0]!
        this.notify(`Nouveau devoir ${ofSubject(h.subject)}`, `Pour ${dayLabel(h.date)}${previews.has(h.id) ? ` : ${previews.get(h.id)}` : ''}`, 'devoirs')
      } else if (s.notify.homework && others.length > 1) {
        const lines = others.slice(0, 4).map((h) => `${h.subject} (${dayLabel(h.date)})`)
        if (others.length > 4) lines.push(`et ${others.length - 4} autre(s)`)
        this.notify(`${others.length} nouveaux devoirs`, lines.join(' · '), 'devoirs')
      }
    }
    syncState.update((x) => {
      x.initialized.homework = true
      x.seenHomework.push(...fresh.map((h) => h.id))
    })
  }

  /** Récupère le début du texte des nouveaux devoirs (au plus 3 journées). */
  private async previews(list: HomeworkSummary[]): Promise<Map<number, string>> {
    const out = new Map<number, string>()
    const dates = [...new Set(list.map((h) => h.date))].slice(0, 3)
    for (const date of dates) {
      try {
        const day = await data.homeworkDay(date)
        for (const e of day.data) {
          if (e.homework) out.set(e.homework.id, truncate(plainText(e.homework.html), 120))
        }
      } catch {
        /* l'aperçu est facultatif */
      }
    }
    return out
  }

  // --------------------------------------------------------------- Notes

  private async checkGrades(): Promise<void> {
    const r = await data.grades()
    if (r.stale) throw new Error(r.error ?? 'Notes indisponibles')
    const st = syncState.get()
    const seen = new Set(st.seenGrades)
    const fresh = r.data.grades.filter((g) => !seen.has(g.id))
    const s = settings.get()

    if (st.initialized.grades && s.notify.grades && fresh.length > 0) {
      if (fresh.length <= 3) {
        for (const g of fresh) {
          const value = g.value !== null ? `${fmtNum(g.value)}/${fmtNum(g.outOf)}` : g.raw
          const cls = g.classAvg !== null ? ` (moyenne de classe : ${fmtNum(g.classAvg)})` : ''
          this.notify(
            `Nouvelle note en ${g.subject}`,
            s.notify.showGradeValue ? `${value} · ${g.title}${cls}` : g.title,
            'notes'
          )
        }
      } else {
        const subjects = [...new Set(fresh.map((g) => g.subject))]
        this.notify(`${fresh.length} nouvelles notes`, truncate(subjects.join(', '), 140), 'notes')
      }
    }
    syncState.update((x) => {
      x.initialized.grades = true
      x.seenGrades.push(...fresh.map((g) => g.id))
    })
  }

  // ------------------------------------------------------------ Messages

  private async checkMessages(): Promise<void> {
    const r = await data.messages('received')
    if (r.stale) throw new Error(r.error ?? 'Messagerie indisponible')
    const st = syncState.get()
    const seen = new Set(st.seenMessages)
    const fresh = r.data.filter((m) => !seen.has(m.id))
    const s = settings.get()

    if (st.initialized.messages && s.notify.messages) {
      const unread = fresh.filter((m) => !m.read)
      if (unread.length <= 3) {
        for (const m of unread) this.notify(`✉️ ${m.from || 'Nouveau message'}`, m.subject, 'messages')
      } else {
        this.notify(`${unread.length} nouveaux messages`, truncate(unread.map((m) => m.from).join(', '), 140), 'messages')
      }
    }
    syncState.update((x) => {
      x.initialized.messages = true
      x.seenMessages.push(...fresh.map((m) => m.id))
    })
  }

  // ----------------------------------------------------- Emploi du temps

  private async checkTimetable(): Promise<void> {
    const now = new Date()
    const r = await data.timetable(ymd(now), ymd(addDays(now, 13)))
    if (r.stale) throw new Error(r.error ?? 'Emploi du temps indisponible')
    const st = syncState.get()
    const nowIso = `${ymd(now)}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const known = new Set(st.cancelledLessons)
    const cancelled = r.data.filter((l) => l.cancelled && l.end >= nowIso)
    const fresh = cancelled.filter((l) => !known.has(l.id))
    const s = settings.get()

    if (st.initialized.timetable && s.notify.timetable && fresh.length > 0) {
      if (fresh.length <= 3) {
        for (const l of fresh) {
          this.notify(
            `Cours annulé : ${l.subject}`,
            `${dayLabel(l.start.slice(0, 10))}, ${hhmm(l.start)}–${hhmm(l.end)}${l.teacher ? ` · ${l.teacher}` : ''}`,
            'edt'
          )
        }
      } else {
        this.notify(`${fresh.length} cours annulés`, truncate(fresh.map((l) => `${l.subject} (${dayLabel(l.start.slice(0, 10))})`).join(', '), 140), 'edt')
      }
    }
    syncState.update((x) => {
      x.initialized.timetable = true
      x.cancelledLessons.push(...fresh.map((l) => l.id))
    })
  }

  // ------------------------------------------------------ Site du prof

  private async checkTeacherSite(): Promise<void> {
    const s = settings.get()
    // Qui est concerné ? (établissement, classe, M. Didrit dans l'emploi du temps ou les notes)
    updateDetection(session.account)
    if (!s.teacherSite.enabled) return
    const r = await data.teacherSites()
    if (r.stale) throw new Error(r.error ?? 'Site du prof indisponible')
    const st = syncState.get()
    const seen = new Set(st.seenTeacherSite)
    const today = ymd(new Date())
    const twoWeeksAgo = ymd(addDays(new Date(), -14))
    const keys: string[] = []
    for (const site of r.data) {
      const sessionKey = (x: TeacherSiteData['sessions'][number]): string => `s:${site.url}:${x.date}#${x.hash}`
      const testKey = (t: TeacherSiteData['tests'][number]): string => `t:${site.url}:${t.id}`
      keys.push(...site.sessions.map(sessionKey), ...site.tests.map(testKey))
      // Une page qu'on voit pour la première fois (changement de classe…) ne notifie rien.
      const known = st.seenTeacherSite.some((k) => k.includes(`:${site.url}:`))
      if (!st.initialized.teacherSite || !known || !s.notify.teacherSite) continue
      const freshTests = site.tests.filter((t) => !seen.has(testKey(t)) && t.date >= today)
      const freshSessions = site.sessions.filter((x) => !seen.has(sessionKey(x)) && x.date >= twoWeeksAgo)
      for (const t of freshTests.slice(0, 2)) {
        this.notify(`📝 ${t.title.split(' - ')[0]} de ${site.label} ${dayLabel(t.date)}`, t.topic || t.title, 'site', { site: site.url })
      }
      if (freshSessions.length === 1) {
        const x = freshSessions[0]!
        // Texte reformulé (« Exercices 5, 6 et 7 de la fiche de TP ») plutôt que l'abrégé du prof.
        const clear = x.lines.map((l) => clarifyLine(site, l))
        const ex = clear.filter((c) => c.todo)
        this.notify(
          `${site.label} : nouveau sur le site de ${site.teacher}`,
          truncate((ex.length ? ex : clear).map((c) => c.title).join(' · '), 140),
          'site',
          { site: site.url }
        )
      } else if (freshSessions.length > 1) {
        this.notify(`${site.label} : ${freshSessions.length} séances mises à jour`, `Sur le site de ${site.teacher}`, 'site', { site: site.url })
      }
    }
    syncState.update((x) => {
      x.initialized.teacherSite = true
      x.seenTeacherSite.push(...keys.filter((k) => !seen.has(k)))
    })
  }

  // --------------------------------------------- Rappels de révision

  /** « Contrôle de maths dans 3 jours », « … demain », à l'heure du rappel du soir. */
  private checkRevisionReminders(): void {
    const s = settings.get()
    if (!s.revision.enabled || s.revision.days.length === 0) return
    const now = new Date()
    if (now.getHours() < s.reminderHour || now.getHours() >= 23) return
    const sent = new Set(syncState.get().revisionReminders)
    const hw = cache.get<HomeworkSummary[]>(CacheKeys.homework)?.data ?? []
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const due: Array<{ h: HomeworkSummary; days: number }> = []
    for (const h of hw.filter((x) => x.isTest)) {
      const days = Math.round((parseYmd(h.date).getTime() - todayMs) / 86_400_000)
      if (s.revision.days.includes(days) && !sent.has(`${h.id}:${days}`)) due.push({ h, days })
    }
    // Interros annoncées sur le site du prof.
    const sites = settings.get().teacherSite.enabled ? cachedSites() : []
    const siteDue: Array<{ id: string; date: string; topic: string; days: number; subject: string }> = []
    for (const site of sites) {
      for (const t of site.tests) {
        const days = Math.round((parseYmd(t.date).getTime() - todayMs) / 86_400_000)
        const key = `site:${t.id}:${days}`
        if (s.revision.days.includes(days) && !sent.has(key)) siteDue.push({ id: key, date: t.date, topic: t.topic, days, subject: site.subject })
      }
    }
    if (due.length === 0 && siteDue.length === 0) return
    syncState.update((x) => {
      x.revisionReminders.push(...due.map(({ h, days }) => `${h.id}:${days}`), ...siteDue.map((d) => d.id))
    })
    for (const d of siteDue.slice(0, 2)) {
      const subject = d.subject
      this.notify(
        d.days === 1 ? `📝 Interro ${ofSubject(subject)} demain` : `📚 Interro ${ofSubject(subject)} dans ${d.days} jours`,
        d.topic ? `Au programme : ${d.topic}` : 'Sacado peut te préparer une fiche et un quiz.',
        'revisions',
        { subject, topic: d.topic || subject, testDate: d.date }
      )
    }
    for (const { h, days } of due.slice(0, 3)) {
      this.notify(
        days === 1 ? `📝 Contrôle ${ofSubject(h.subject)} demain` : `📚 Contrôle ${ofSubject(h.subject)} dans ${days} jours`,
        days === 1
          ? 'Dernière révision : relis ta fiche et refais le quiz.'
          : 'C’est le bon moment pour commencer : Sacado peut te préparer une fiche et un quiz.',
        'revisions',
        { testId: String(h.id) }
      )
    }
  }

  // ------------------------------------------------- Rappel de la veille

  private checkReminder(): void {
    const s = settings.get()
    if (!s.notify.eveningReminder) return
    const now = new Date()
    if (now.getHours() < s.reminderHour || now.getHours() >= 23) return
    const today = ymd(now)
    if (syncState.get().lastReminderDay === today) return
    syncState.update((x) => {
      x.lastReminderDay = today
    })

    const tomorrow = ymd(addDays(now, 1))
    const hw = cache.get<HomeworkSummary[]>(CacheKeys.homework)?.data ?? []
    // Les contrôles du lendemain ont déjà leur propre rappel s'il est activé à J-1.
    const testsHandled = s.revision.enabled && s.revision.days.includes(1)
    const todo = hw.filter((h) => h.date === tomorrow && !h.done && !(h.isTest && testsHandled))
    const mine = tasks.list().filter((t) => t.date === tomorrow && !t.done)
    if (todo.length === 0 && mine.length === 0) return
    const tests = todo.filter((h) => h.isTest)
    const count = todo.length - tests.length + mine.length
    const title = tests.length
      ? `📝 Contrôle demain : ${tests.map((t) => t.subject).join(', ')}`
      : `${count} chose${count > 1 ? 's' : ''} à faire pour demain`
    const body = [...todo.filter((h) => !h.isTest).map((h) => h.subject), ...mine.map((t) => t.title)].join(' · ')
    this.notify(title, body || 'Pense à réviser !', 'devoirs')
  }
}

export const sync = new SyncEngine()
