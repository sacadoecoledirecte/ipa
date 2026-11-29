// Source des données Pronote, au format de pawnote. Deux sources possibles :
//  - PawnoteSource : un vrai espace Pronote, par la librairie pawnote (ce fichier) ;
//  - DemoSource : le compte de démonstration intégré (demo.ts), aux mêmes formats.
// Les deux passent ensuite par la même conversion (normalize.ts) : le compte de démonstration teste
// donc aussi la conversion des vraies données.

import * as pronote from 'pawnote'
import type {
  Assignment,
  Discussion,
  DiscussionMessages,
  Discussions,
  GradesOverview,
  NewDiscussionRecipient,
  Notebook,
  Period,
  Resource,
  SessionHandle,
  TimetableClassActivity,
  TimetableClassDetention,
  TimetableClassLesson
} from 'pawnote'
import { EdError } from '../ed/client'
import { platform } from '../platform'
import type { DownloadedFile } from '../provider'

export type PronoteClass = TimetableClassLesson | TimetableClassActivity | TimetableClassDetention

export interface PronoteUser {
  /** « DUPONT Jean » (nom en majuscules, puis prénom). */
  name: string
  className?: string
  establishment: string
  photoUrl?: string
  /** Onglets ouverts à l'élève (pawnote TabLocation). */
  tabs: number[]
  canReadDiscussions: boolean
  canDiscuss: boolean
  canDiscussWithStaff: boolean
  canDiscussWithTeachers: boolean
  /** Messages en HTML (éditeur avancé) ; sinon en texte brut. */
  htmlMessages: boolean
  /** Début et fin de l'année scolaire dans Pronote (rien n'existe en dehors). */
  firstDate: Date
  lastDate: Date
}

export type PeriodTab = 'grades' | 'notebook'

export interface PronoteSource {
  readonly demo: boolean
  user(): PronoteUser
  periods(tab: PeriodTab): { list: Period[]; current?: Period }
  assignments(from: Date, to: Date): Promise<Assignment[]>
  setAssignmentDone(id: string, done: boolean): Promise<void>
  timetable(from: Date, to: Date): Promise<PronoteClass[]>
  /** Contenus des cours (cahier de textes) entre deux dates. */
  resources(from: Date, to: Date): Promise<Resource[]>
  grades(period: Period): Promise<GradesOverview>
  notebook(period: Period): Promise<Notebook>
  discussions(): Promise<Discussions>
  discussionMessages(d: Discussion, markRead: boolean): Promise<DiscussionMessages>
  reply(d: Discussion, content: string): Promise<void>
  recipients(kind: 'teacher' | 'staff'): Promise<NewDiscussionRecipient[]>
  newDiscussion(subject: string, content: string, to: NewDiscussionRecipient[]): Promise<void>
  file(url: string): Promise<DownloadedFile>
}

/** Navigateur annoncé par pawnote (appli mobile Pronote) : on garde le même pour les fichiers. */
const PRONOTE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 PRONOTE Mobile APP Version/2.0.11'

export class PawnoteSource implements PronoteSource {
  readonly demo = false

  /** La session Pronote ; remplacée à chaque reconnexion (les correspondances d'identifiants restent). */
  constructor(public handle: SessionHandle) {}

  user(): PronoteUser {
    const s = this.handle
    const r = s.userResource
    const auth = s.user.authorizations
    return {
      name: r?.name || s.user.name,
      className: r?.className,
      establishment: r?.establishmentName ?? '',
      photoUrl: r?.profilePicture?.url,
      tabs: [...(auth.tabs ?? [])],
      canReadDiscussions: auth.canReadDiscussions,
      canDiscuss: auth.canDiscuss,
      canDiscussWithStaff: auth.canDiscussWithStaff,
      canDiscussWithTeachers: auth.canDiscussWithTeachers,
      htmlMessages: auth.hasAdvancedDiscussionEditor,
      firstDate: s.instance.firstDate,
      lastDate: s.instance.lastDate
    }
  }

  periods(tab: PeriodTab): { list: Period[]; current?: Period } {
    const t = this.handle.userResource?.tabs.get(tab === 'grades' ? pronote.TabLocation.Grades : pronote.TabLocation.Notebook)
    return { list: [...(t?.periods ?? [])], current: t?.defaultPeriod }
  }

  /** Les dates sont ramenées à l'année scolaire (pawnote compte en semaines depuis la rentrée). */
  private clamp(from: Date, to: Date): [Date, Date] | null {
    const first = this.handle.instance.firstDate
    const last = new Date(this.handle.instance.lastDate)
    last.setHours(23, 59, 59, 999)
    const a = from < first ? first : from
    const b = to > last ? last : to
    return a <= b ? [a, b] : null
  }

  async assignments(from: Date, to: Date): Promise<Assignment[]> {
    const range = this.clamp(from, to)
    return range ? pronote.assignmentsFromIntervals(this.handle, range[0], range[1]) : []
  }

  setAssignmentDone(id: string, done: boolean): Promise<void> {
    return pronote.assignmentStatus(this.handle, id, done)
  }

  async timetable(from: Date, to: Date): Promise<PronoteClass[]> {
    const range = this.clamp(from, to)
    if (!range) return []
    const tt = await pronote.timetableFromIntervals(this.handle, range[0], range[1])
    // Comme sur Pronote : cours annulés affichés, sauf s'ils sont remplacés par un autre cours au même moment.
    pronote.parseTimetable(this.handle, tt, { withSuperposedCanceledClasses: false, withCanceledClasses: true, withPlannedClasses: true })
    return [...tt.classes]
  }

  async resources(from: Date, to: Date): Promise<Resource[]> {
    const range = this.clamp(from, to)
    return range ? pronote.resourcesFromIntervals(this.handle, range[0], range[1]) : []
  }

  grades(period: Period): Promise<GradesOverview> {
    return pronote.gradesOverview(this.handle, period)
  }

  notebook(period: Period): Promise<Notebook> {
    return pronote.notebook(this.handle, period)
  }

  discussions(): Promise<Discussions> {
    return pronote.discussions(this.handle)
  }

  discussionMessages(d: Discussion, markRead: boolean): Promise<DiscussionMessages> {
    return pronote.discussionMessages(this.handle, d, markRead)
  }

  async reply(d: Discussion, content: string): Promise<void> {
    if (!d.messages) await pronote.discussionMessages(this.handle, d)
    await pronote.discussionSendMessage(this.handle, d, content)
  }

  recipients(kind: 'teacher' | 'staff'): Promise<NewDiscussionRecipient[]> {
    return pronote.newDiscussionRecipients(this.handle, kind === 'teacher' ? pronote.EntityKind.Teacher : pronote.EntityKind.Personal)
  }

  newDiscussion(subject: string, content: string, to: NewDiscussionRecipient[]): Promise<void> {
    return pronote.newDiscussion(this.handle, subject, content, to)
  }

  async file(url: string): Promise<DownloadedFile> {
    const res = await platform().http({ url, method: 'GET', headers: { 'User-Agent': PRONOTE_UA }, binary: true, timeoutMs: 120_000 })
    if (res.status < 200 || res.status >= 300 || !res.bytes) throw new EdError(`Téléchargement impossible (HTTP ${res.status}).`, res.status)
    return { bytes: res.bytes, mime: res.headers['content-type'] ?? 'application/octet-stream', filename: filenameFromDisposition(res.headers['content-disposition']) }
  }
}

function filenameFromDisposition(header: string | undefined): string | undefined {
  if (!header) return undefined
  const star = header.match(/filename\*=(?:UTF-8'')?([^;]+)/i)
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''))
    } catch {
      /* forme simple ci-dessous */
    }
  }
  return header.match(/filename="?([^";]+)"?/i)?.[1]?.trim()
}
