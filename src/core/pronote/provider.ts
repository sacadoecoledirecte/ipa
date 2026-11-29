// Adaptateur Pronote : même interface que l'adaptateur EcoleDirecte (provider.ts), données venant d'une
// PronoteSource (vrai espace Pronote par pawnote, ou compte de démonstration).

import type { Discussion, NewDiscussionRecipient } from 'pawnote'
import type {
  Attachment,
  Contact,
  DayEntry,
  GradesData,
  HomeworkSummary,
  Lesson,
  MessageDetail,
  MessageFolder,
  MessageSummary,
  OutgoingMessage,
  SchoolLifeEvent
} from '../../shared/types'
import { EdError } from '../ed/client'
import { textToHtml } from '../ed/provider'
import type { CloudSend, DownloadedFile, SchoolProvider } from '../provider'
import { cache } from '../store'
import { addDays, bytesToBase64, parseYmd, ymd } from '../util'
import { guard, SESSION_EXPIRED } from './errors'
import {
  assignmentId,
  contactOf,
  dayEntries,
  detailOf,
  discussionId,
  folderOf,
  gradesOf,
  homeworkOf,
  lessonsOf,
  schoolLifeOf,
  subjectCodeOf,
  summaryOf,
  testHomework,
  testKey
} from './normalize'
import type { PronoteClass, PronoteSource } from './source'

type TestLesson = PronoteClass & { is: 'lesson' }

/** Sacado Cloud : preuve du compte envoyée au serveur, et jeton renouvelé à reprendre (gérés par la session). */
export type PronoteCloud = (send: CloudSend) => Promise<Record<string, unknown>>

/** Contrôles de l'emploi du temps cochés « faits » dans Sacado (ils n'existent pas comme devoirs sur Pronote). */
const LOCAL_DONE = 'pronote:controles-faits'

const endOfDay = (d: Date): Date => {
  const r = new Date(d)
  r.setHours(23, 59, 59, 999)
  return r
}
const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export class PronoteProvider implements SchoolProvider {
  readonly kind = 'pronote' as const
  /** Identifiant Sacado d'un devoir → identifiant Pronote (pour le cocher). */
  private readonly assignmentIds = new Map<number, string>()
  /** Contrôles (cours « devoir surveillé ») par jour, pour les jours dont on a vu l'emploi du temps. */
  private readonly tests = new Map<string, TestLesson[]>()
  private readonly discussions = new Map<number, { d: Discussion; folder: MessageFolder }>()
  private readonly recipients = new Map<number, NewDiscussionRecipient>()

  constructor(
    /** Source actuelle (elle change après une reconnexion ; null tant qu'on n'est pas reconnecté). */
    private readonly getSource: () => PronoteSource | null,
    private readonly cloud: PronoteCloud
  ) {}

  private get source(): PronoteSource {
    const s = this.getSource()
    // Pas encore reconnecté (démarrage hors ligne) : « session expirée » → la session se reconnecte.
    if (!s) throw new EdError('Connexion à Pronote…', SESSION_EXPIRED)
    return s
  }

  // ----------------------------------------------------------- Contrôles

  private localDone(): Record<string, boolean> {
    return cache.get<Record<string, boolean>>(LOCAL_DONE)?.data ?? {}
  }

  /** Retient les contrôles vus dans l'emploi du temps entre deux dates. */
  private rememberTests(classes: PronoteClass[], from: Date, to: Date): void {
    for (let d = startOfDay(from); d <= to; d = addDays(d, 1)) this.tests.set(ymd(d), [])
    for (const c of classes) {
      if (c.is !== 'lesson' || !c.test || c.canceled) continue
      const day = ymd(c.startDate)
      this.tests.set(day, [...(this.tests.get(day) ?? []), c])
    }
  }

  private testSet(): Set<string> {
    const out = new Set<string>()
    for (const [day, list] of this.tests) for (const c of list) out.add(testKey(day, subjectCodeOf(c.subject?.name)))
    return out
  }

  // ------------------------------------------------------------- Devoirs

  homework(): Promise<HomeworkSummary[]> {
    return guard(async () => {
      const from = startOfDay(new Date())
      const to = endOfDay(addDays(from, 35))
      const [assignments, classes] = await Promise.all([
        this.source.assignments(from, to),
        this.source.timetable(from, to).catch((e: unknown) => {
          if (this.isSessionError(e) || (e as Error)?.name === 'SessionExpiredError') throw e
          return [] as PronoteClass[]
        })
      ])
      this.rememberTests(classes, from, to)
      const tests = this.testSet()
      const list = assignments.map((a) => {
        this.assignmentIds.set(assignmentId(a), a.id)
        return homeworkOf(a, tests)
      })
      // Contrôle de l'emploi du temps sans devoir écrit pour ce jour-là : on l'ajoute quand même.
      const done = this.localDone()
      for (const day of this.tests.values()) {
        for (const c of day) {
          const h = testHomework(c)
          if (list.some((x) => x.isTest && x.date === h.date && x.subjectCode === h.subjectCode)) continue
          list.push({ ...h, done: done[h.id] === true })
        }
      }
      return list.sort((a, b) => a.date.localeCompare(b.date) || a.subject.localeCompare(b.subject))
    })
  }

  homeworkDay(date: string): Promise<DayEntry[]> {
    return guard(async () => {
      const from = parseYmd(date)
      const to = endOfDay(from)
      const needTests = !this.tests.has(date) && date >= ymd(new Date())
      const [assignments, resources, classes] = await Promise.all([
        this.source.assignments(from, to),
        this.source.resources(from, to),
        needTests ? this.source.timetable(from, to).catch(() => null) : Promise.resolve(null)
      ])
      if (classes) this.rememberTests(classes, from, to)
      for (const a of assignments) this.assignmentIds.set(assignmentId(a), a.id)
      const done = this.localDone()
      return dayEntries(date, assignments, resources, this.tests.get(date) ?? [], (id) => done[id])
    })
  }

  setHomeworkDone(id: number, done: boolean): Promise<void> {
    return guard(async () => {
      let pronoteId = this.assignmentIds.get(id)
      if (!pronoteId) {
        // Liste pas encore chargée depuis l'ouverture de Sacado : on la recharge pour retrouver le devoir.
        const list = await this.homework()
        pronoteId = this.assignmentIds.get(id)
        if (!pronoteId && !list.some((h) => h.id === id && h.isTest)) throw new EdError('Ce devoir n’existe plus sur Pronote.', 404)
      }
      if (pronoteId) {
        await this.source.setAssignmentDone(pronoteId, done)
        return
      }
      // Contrôle repéré dans l'emploi du temps : coché seulement dans Sacado.
      cache.set(LOCAL_DONE, { ...this.localDone(), [id]: done })
    })
  }

  // ----------------------------------------------------- Emploi du temps

  timetable(from: string, to: string): Promise<Lesson[]> {
    return guard(async () => {
      const a = parseYmd(from)
      const b = endOfDay(parseYmd(to))
      const classes = await this.source.timetable(a, b)
      this.rememberTests(classes, a, b)
      return lessonsOf(classes)
    })
  }

  // --------------------------------------------------------------- Notes

  grades(): Promise<GradesData> {
    return guard(async () => {
      const { list } = this.source.periods('grades')
      // Trimestres/semestres d'abord : une note est rangée dans sa période, pas dans « Année ».
      const ordered = [...list].sort((a, b) => Number(/ann[ée]e/i.test(a.name)) - Number(/ann[ée]e/i.test(b.name)) || a.startDate.getTime() - b.startDate.getTime())
      const overviews = []
      let firstError: unknown = null
      for (const period of ordered) {
        try {
          overviews.push({ period, overview: await this.source.grades(period) })
        } catch (e) {
          if ((e as Error)?.name === 'SessionExpiredError' || this.isSessionError(e)) throw e
          firstError ??= e
        }
      }
      if (overviews.length === 0 && firstError) throw firstError
      return gradesOf(overviews)
    })
  }

  // -------------------------------------------------------- Vie scolaire

  schoolLife(): Promise<SchoolLifeEvent[]> {
    return guard(async () => {
      const { list } = this.source.periods('notebook')
      const year = list.find((p) => /ann[ée]e/i.test(p.name))
      const periods = year ? [year] : list
      const books = []
      for (const p of periods) books.push(await this.source.notebook(p))
      return schoolLifeOf(books)
    })
  }

  // ---------------------------------------------------------- Messagerie

  private async loadDiscussions(): Promise<void> {
    const all = await this.source.discussions()
    this.discussions.clear()
    for (const d of all.items) {
      const folder = folderOf(d)
      if (folder) this.discussions.set(discussionId(d), { d, folder })
    }
  }

  messages(folder: MessageFolder): Promise<MessageSummary[]> {
    return guard(async () => {
      await this.loadDiscussions()
      return [...this.discussions.values()]
        .filter((x) => x.folder === folder)
        .map((x) => summaryOf(x.d, folder))
        .sort((a, b) => b.date.localeCompare(a.date))
    })
  }

  private async findDiscussion(id: number): Promise<{ d: Discussion; folder: MessageFolder }> {
    if (!this.discussions.has(id)) await this.loadDiscussions()
    const hit = this.discussions.get(id)
    if (!hit) throw new EdError('Cette discussion n’existe plus sur Pronote.', 404)
    return hit
  }

  message(id: number, folder: MessageFolder): Promise<MessageDetail> {
    return guard(async () => {
      const { d } = await this.findDiscussion(id)
      const msgs = await this.source.discussionMessages(d, true)
      return detailOf(d, folder, msgs)
    })
  }

  contacts(): Promise<Contact[]> {
    return guard(async () => {
      const user = this.source.user()
      if (!user.canDiscuss) throw new EdError('Ton établissement ne permet pas aux élèves d’écrire sur Pronote.', 403)
      const all: NewDiscussionRecipient[] = []
      if (user.canDiscussWithTeachers) all.push(...(await this.source.recipients('teacher')))
      if (user.canDiscussWithStaff) all.push(...(await this.source.recipients('staff')))
      this.recipients.clear()
      return all.map((r) => {
        const c = contactOf(r)
        this.recipients.set(c.id, r)
        return c
      })
    })
  }

  sendMessage(m: OutgoingMessage): Promise<void> {
    return guard(async () => {
      if (m.draft) throw new EdError('Les brouillons ne sont pas disponibles avec Pronote : envoie le message directement.', 400)
      const html = this.source.user().htmlMessages
      const content = html ? textToHtml(m.text) : m.text.trim()
      if (m.replyTo) {
        const { d } = await this.findDiscussion(m.replyTo.id)
        await this.source.reply(d, content)
        return
      }
      if (m.to.some((c) => !this.recipients.has(c.id))) await this.contacts()
      const to = m.to.map((c) => this.recipients.get(c.id)).filter((r): r is NewDiscussionRecipient => !!r)
      if (to.length !== m.to.length) throw new EdError('Un destinataire n’est plus disponible : choisis-le à nouveau.', 400)
      await this.source.newDiscussion(m.subject.trim(), content, to)
    })
  }

  // ------------------------------------------------------------- Fichiers

  download(file: Attachment): Promise<DownloadedFile> {
    return guard(async () => {
      if (file.link || !file.url) throw new EdError('C’est un lien vers un site : ouvre-le dans le navigateur.', 400)
      const res = await this.source.file(file.url)
      return { ...res, mime: res.mime.split(';')[0]!.trim() }
    })
  }

  async photo(): Promise<string | null> {
    const s = this.getSource()
    const url = s?.user().photoUrl
    if (!s || !url) return null
    try {
      const res = await s.file(url)
      const mime = res.mime.split(';')[0]!.trim()
      return mime.startsWith('image/') ? `data:${mime};base64,${bytesToBase64(res.bytes)}` : null
    } catch {
      return null
    }
  }

  isSessionError(e: unknown): boolean {
    return (e instanceof EdError && (e.code === SESSION_EXPIRED || e.code === 401)) || (e as Error)?.name === 'SessionExpiredError'
  }

  cloudLink(send: CloudSend): Promise<Record<string, unknown>> {
    return this.cloud(send)
  }
}
