// Conversion des données Pronote (format de pawnote) vers les types communs de Sacado (shared/types.ts),
// les mêmes que pour EcoleDirecte.
//
// Identifiants : ceux de Pronote ne sont pas garantis d'une session à l'autre ; Sacado a besoin
// d'identifiants stables (pour ne pas re-signaler une note déjà vue). On les fabrique donc à partir
// du contenu (matière, date, intitulé…), et on garde la correspondance avec ceux de Pronote pour
// les actions (cocher un devoir, répondre à une discussion).

import type {
  Assignment,
  Attachment as PronoteAttachment,
  Discussion,
  DiscussionMessages,
  GradeValue,
  GradesOverview,
  NewDiscussionRecipient,
  Notebook,
  Period as PronotePeriod,
  Resource
} from 'pawnote'
import { prettySubject } from '../../shared/subjects'
import type {
  Account,
  Attachment,
  Contact,
  DayEntry,
  Grade,
  GradesData,
  HomeworkSummary,
  Lesson,
  MessageDetail,
  MessageFolder,
  MessageSummary,
  Period,
  SchoolLifeEvent,
  SubjectAverage
} from '../../shared/types'
import { htmlToText, ymd } from '../util'
import type { PronoteClass, PronoteUser } from './source'

// pawnote : valeurs des énumérations (recopiées pour ne pas charger la librairie dans le compte de démo).
export const TAB = { Grades: 198, Resources: 89, Assignments: 88, Timetable: 16, Notebook: 19, Discussions: 131 } as const
export const GRADE_KIND = {
  Error: -1,
  Grade: 0,
  Absent: 1,
  Exempted: 2,
  NotGraded: 3,
  Unfit: 4,
  Unreturned: 5,
  AbsentZero: 6,
  UnreturnedZero: 7,
  Congratulations: 8
} as const
export const FOLDER_KIND = { Reception: 1, Archive: 2, Sent: 3, Draft: 4, Trash: 5 } as const
const RETURN_KIND = { None: 0, Paper: 1 } as const
const ENTITY = { Teacher: 3, Student: 4, Personal: 34 } as const
const OBSERVATION_ENCOURAGEMENT = 2
const ATTACHMENT_LINK = 0

// ------------------------------------------------------------- Utilitaires

/** Empreinte numérique stable (31 bits, jamais 0). */
export function stableId(...parts: Array<string | number | undefined | null>): number {
  let h = 0x811c9dc5
  for (const ch of parts.map((p) => String(p ?? '')).join('\u0001')) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 1 || 1
}

/** Code de matière stable tiré du nom (« PHYSIQUE-CHIMIE » → « PHYSIQUE-CHIMIE »). */
export function subjectCodeOf(name: string | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'AUTRE'
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** Date/heure locale « AAAA-MM-JJTHH:mm » (format des cours). */
export function isoMinutes(d: Date): string {
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const hhmm = (d: Date): string => `${d.getHours()}h${pad(d.getMinutes())}`

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Texte de Pronote : du HTML, ou du texte brut (messagerie sans éditeur avancé). */
function asHtml(content: string | undefined): string {
  const c = (content ?? '').trim()
  if (!c) return ''
  if (/<\/?[a-z][^>]*>/i.test(c)) return c
  return c
    .split(/\n\s*\n/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
    .join('')
}

/** « DUPONT Jean », « DE LA FONTAINE Marie-Anne » → nom et prénom. */
export function splitName(full: string): { nom: string; prenom: string } {
  const words = full.trim().split(/\s+/).filter(Boolean)
  const nom: string[] = []
  let i = 0
  while (i < words.length - 1 && words[i] === words[i]!.toUpperCase() && /\p{L}/u.test(words[i]!)) nom.push(words[i++]!)
  if (nom.length === 0) return { nom: words.slice(1).join(' '), prenom: words[0] ?? '' }
  return { nom: nom.join(' '), prenom: words.slice(i).join(' ') }
}

/** Année scolaire « 2026-2027 » d'après la rentrée. */
function schoolYear(first: Date): string {
  const y = first.getMonth() >= 6 ? first.getFullYear() : first.getFullYear() - 1
  return `${y}-${y + 1}`
}

// --------------------------------------------------------------- Compte

/** Modules au sens de Sacado (mêmes codes qu'EcoleDirecte) d'après les onglets Pronote ouverts. */
export function modulesOf(user: PronoteUser): string[] {
  const tabs = new Set(user.tabs)
  const out: string[] = []
  if (tabs.has(TAB.Assignments) || tabs.has(TAB.Resources)) out.push('CAHIER_DE_TEXTES')
  if (tabs.has(TAB.Timetable)) out.push('EDT')
  if (tabs.has(TAB.Grades)) out.push('NOTES')
  if (tabs.has(TAB.Notebook)) out.push('VIE_SCOLAIRE')
  if (tabs.has(TAB.Discussions) && user.canReadDiscussions) out.push('MESSAGERIE')
  // Liste vide = « tout est ouvert » pour l'interface : on garde au moins un module.
  return out.length > 0 ? out : ['CAHIER_DE_TEXTES']
}

/** Identifiant de compte stable : établissement + identifiant (≥ 1 000 000 000, jamais un id EcoleDirecte). */
export function accountId(instanceUrl: string, username: string): number {
  return 1_000_000_000 + (stableId('pronote', instanceHost(instanceUrl), username.toLowerCase()) % 1_000_000_000)
}

export function instanceHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return url.toLowerCase()
  }
}

export function accountOf(user: PronoteUser, instanceUrl: string, username: string, demo = false): Account {
  const { nom, prenom } = splitName(user.name)
  return {
    id: demo ? 1_999_999_999 : accountId(instanceUrl, username),
    provider: 'pronote',
    demo: demo || undefined,
    identifiant: username,
    prenom,
    nom,
    classe: user.className ?? '',
    etablissement: user.establishment,
    anneeScolaire: schoolYear(user.firstDate),
    photoUrl: user.photoUrl,
    modules: modulesOf(user)
  }
}

// ---------------------------------------------------------- Pièces jointes

export function attachmentOf(a: PronoteAttachment): Attachment {
  const link = a.kind === ATTACHMENT_LINK
  return {
    id: stableId('pj', a.url || a.name),
    name: a.name || (link ? a.url : 'Fichier'),
    type: link ? 'LIEN' : 'PRONOTE',
    url: a.url,
    link: link || undefined
  }
}

// ---------------------------------------------------------------- Devoirs

/** Mots qui annoncent une évaluation dans une consigne (Pronote n'a pas de case « interrogation »). */
const TEST_WORDS =
  /\b(contr[ôo]les?|interros?|interrogations?|[ée]valuations?|devoirs? surveill[ée]s?|devoirs? sur table|bac blanc|brevet blanc|partiel)\b|\b(DS|DST|DM?S)\b/i

export function looksLikeTest(text: string): boolean {
  return TEST_WORDS.test(text.replace(/<[^>]+>/g, ' '))
}

export function assignmentId(a: Assignment): number {
  return stableId('devoir', subjectCodeOf(a.subject.name), ymd(a.deadline), htmlToText(a.description).slice(0, 80))
}

/** Contrôle repéré dans l'emploi du temps (cours marqué « devoir surveillé ») : clé « date|code matière ». */
export function testKey(date: string, subjectCode: string): string {
  return `${date}|${subjectCode}`
}

export function homeworkOf(a: Assignment, tests: Set<string>): HomeworkSummary {
  const code = subjectCodeOf(a.subject.name)
  const date = ymd(a.deadline)
  return {
    id: assignmentId(a),
    date,
    subject: prettySubject(a.subject.name),
    subjectCode: code,
    givenOn: '',
    done: a.done,
    isTest: tests.has(testKey(date, code)) || looksLikeTest(a.description),
    onlineSubmission: a.return.kind !== RETURN_KIND.None && a.return.kind !== RETURN_KIND.Paper,
    hasDocuments: a.attachments.length > 0
  }
}

/** Contrôle de l'emploi du temps sans devoir correspondant : il apparaît quand même dans les devoirs. */
export function testHomework(c: PronoteClass & { is: 'lesson' }): HomeworkSummary {
  const code = subjectCodeOf(c.subject?.name)
  const date = ymd(c.startDate)
  return {
    id: stableId('controle', code, date),
    date,
    subject: prettySubject(c.subject?.name),
    subjectCode: code,
    givenOn: '',
    done: false,
    isTest: true,
    onlineSubmission: false,
    hasDocuments: false
  }
}

export function testHtml(c: PronoteClass & { is: 'lesson' }): string {
  return `<p><b>Contrôle prévu</b> pendant le cours de ${hhmm(c.startDate)} à ${hhmm(c.endDate)} (indiqué dans l’emploi du temps de Pronote).</p>`
}

function resourceHtml(r: Resource): string {
  return r.contents
    .map((c) => {
      const title = [c.categoryText, c.title].filter(Boolean).join(' · ')
      return `${title ? `<p><b>${escapeHtml(title)}</b></p>` : ''}${c.description ?? ''}`
    })
    .join('')
}

/**
 * Cahier de textes d'une journée : une entrée par devoir à faire pour ce jour, avec le contenu du cours
 * de la même matière ce jour-là ; les cours sans devoir ont leur propre entrée.
 */
export function dayEntries(
  date: string,
  assignments: Assignment[],
  resources: Resource[],
  tests: Array<PronoteClass & { is: 'lesson' }>,
  localDone: (id: number) => boolean | undefined
): DayEntry[] {
  const out: DayEntry[] = []
  const usedResources = new Set<Resource>()
  const testCodes = new Set(tests.map((t) => subjectCodeOf(t.subject?.name)))
  for (const a of assignments.filter((x) => ymd(x.deadline) === date)) {
    const code = subjectCodeOf(a.subject.name)
    const res = resources.find((r) => !usedResources.has(r) && subjectCodeOf(r.subject.name) === code)
    if (res) usedResources.add(res)
    out.push({
      date,
      subject: prettySubject(a.subject.name),
      subjectCode: code,
      teacher: res?.teachers.join(', ') ?? '',
      isTest: testCodes.has(code) || looksLikeTest(a.description),
      homework: {
        id: assignmentId(a),
        html: a.description,
        givenOn: '',
        done: a.done,
        onlineSubmission: a.return.kind !== RETURN_KIND.None && a.return.kind !== RETURN_KIND.Paper,
        attachments: a.attachments.map(attachmentOf)
      },
      ...(res ? { session: { html: resourceHtml(res), attachments: res.contents.flatMap((c) => c.files.map(attachmentOf)) } } : {})
    })
  }
  // Contrôles de l'emploi du temps sans devoir écrit.
  for (const t of tests) {
    const code = subjectCodeOf(t.subject?.name)
    if (out.some((e) => e.subjectCode === code && e.isTest)) continue
    const h = testHomework(t)
    const done = localDone(h.id)
    out.push({
      date,
      subject: h.subject,
      subjectCode: code,
      teacher: t.teacherNames.join(', '),
      isTest: true,
      homework: { id: h.id, html: testHtml(t), givenOn: '', done: done ?? false, onlineSubmission: false, attachments: [] }
    })
  }
  for (const r of resources) {
    if (usedResources.has(r)) continue
    const html = resourceHtml(r)
    const attachments = r.contents.flatMap((c) => c.files.map(attachmentOf))
    if (!htmlToText(html) && attachments.length === 0) continue
    const code = subjectCodeOf(r.subject.name)
    const same = out.find((e) => e.subjectCode === code && !e.session)
    if (same) same.session = { html, attachments }
    else out.push({ date, subject: prettySubject(r.subject.name), subjectCode: code, teacher: r.teachers.join(', '), isTest: false, session: { html, attachments } })
  }
  return out
}

// ------------------------------------------------------- Emploi du temps

/**
 * Statuts de Pronote qui veulent dire « le cours n'a pas lieu pour l'élève » (« Cours annulé »,
 * « Prof. absent », « Classe absente »…). Les autres (« Changement de salle », « Cours modifié »,
 * « Exceptionnel », « Remplacement ») sont affichés comme un cours modifié.
 */
const CANCELLED_STATUS = /annul|absent|pas de cours|non assur/i

export function lessonOf(c: PronoteClass): Lesson {
  const start = isoMinutes(c.startDate)
  const end = isoMinutes(c.endDate)
  if (c.is === 'lesson') {
    const subject = prettySubject(c.subject?.name)
    const status = c.status?.trim() || undefined
    const cancelled = c.canceled || (!!status && CANCELLED_STATUS.test(status))
    return {
      id: stableId('cours', subjectCodeOf(c.subject?.name), start),
      subject,
      subjectCode: subjectCodeOf(c.subject?.name),
      start,
      end,
      teacher: c.teacherNames.join(', ') || c.personalNames.join(', '),
      room: c.classrooms.join(', '),
      group: c.groupNames.join(', '),
      type: 'COURS',
      color: c.backgroundColor || undefined,
      cancelled,
      // « Changement de salle », « Cours modifié », « Exceptionnel »… : affiché en orange.
      modified: !cancelled && !!status,
      exempted: c.exempted,
      hasHomework: false,
      hasSessionContent: !!c.lessonResourceID,
      statusLabel: status,
      isTest: c.test || undefined
    }
  }
  if (c.is === 'detention') {
    return {
      id: stableId('retenue', start),
      subject: c.title?.trim() || 'Retenue',
      subjectCode: 'RETENUE',
      start,
      end,
      teacher: [...c.teacherNames, ...c.personalNames].join(', '),
      room: c.classrooms.join(', '),
      group: '',
      type: 'RETENUE',
      color: c.backgroundColor || undefined,
      cancelled: false,
      modified: false,
      exempted: false,
      hasHomework: false,
      hasSessionContent: false,
      statusLabel: 'Retenue'
    }
  }
  return {
    id: stableId('activite', c.title, start),
    subject: c.title?.trim() || 'Activité',
    subjectCode: subjectCodeOf(c.title),
    start,
    end,
    teacher: c.attendants.join(', '),
    room: c.resourceValue ?? '',
    group: '',
    type: 'ACTIVITE',
    color: c.backgroundColor || undefined,
    cancelled: false,
    modified: false,
    exempted: false,
    hasHomework: false,
    hasSessionContent: false
  }
}

export function lessonsOf(classes: PronoteClass[]): Lesson[] {
  const seen = new Set<number>()
  return classes
    .map(lessonOf)
    .filter((l) => (seen.has(l.id) ? false : (seen.add(l.id), true)))
    .sort((a, b) => a.start.localeCompare(b.start))
}

// -------------------------------------------------------------------- Notes

const GRADE_LABELS: Record<number, string> = {
  [GRADE_KIND.Absent]: 'Abs',
  [GRADE_KIND.Exempted]: 'Disp',
  [GRADE_KIND.NotGraded]: 'N.Not',
  [GRADE_KIND.Unfit]: 'Inap',
  [GRADE_KIND.Unreturned]: 'N.Rdu',
  [GRADE_KIND.AbsentZero]: 'Abs',
  [GRADE_KIND.UnreturnedZero]: 'N.Rdu',
  [GRADE_KIND.Congratulations]: 'Félicitations',
  [GRADE_KIND.Error]: '?'
}

/** Valeur numérique d'une note Pronote (null : absent, dispensé, non noté…). */
export function gradeNumber(v: GradeValue | undefined): number | null {
  if (!v) return null
  if (v.kind === GRADE_KIND.AbsentZero || v.kind === GRADE_KIND.UnreturnedZero) return 0
  if (v.kind !== GRADE_KIND.Grade || !Number.isFinite(v.points)) return null
  return v.points
}

function on20(v: GradeValue | undefined, outOf: GradeValue | undefined): number | null {
  const n = gradeNumber(v)
  if (n === null) return null
  const o = outOf && outOf.kind === GRADE_KIND.Grade && outOf.points > 0 ? outOf.points : 20
  return Math.round((n / o) * 20 * 100) / 100
}

export function periodCode(p: PronotePeriod): string {
  return `pn-${stableId('periode', p.name).toString(36)}`
}

export function gradesOf(overviews: Array<{ period: PronotePeriod; overview: GradesOverview }>): GradesData {
  const today = ymd(new Date())
  const seen = new Set<string>()
  const grades: Grade[] = []
  const periods: Period[] = []
  let anyAverage = false
  for (const { period, overview } of overviews) {
    const code = periodCode(period)
    const counter = new Map<string, number>()
    for (const g of overview.grades) {
      const subjectCode = subjectCodeOf(g.subject.name)
      const outOf = gradeNumber(g.outOf) ?? 20
      const base = ['note', subjectCode, ymd(g.date), g.comment.trim(), outOf, g.coefficient].join('|')
      const n = (counter.get(base) ?? 0) + 1
      counter.set(base, n)
      const id = `pn-${stableId(base, n).toString(36)}`
      // La même note revient dans la période « Année » : on ne la garde qu'une fois.
      if (seen.has(id)) continue
      seen.add(id)
      const value = gradeNumber(g.value)
      const raw = g.value.kind === GRADE_KIND.Grade ? String(g.value.points).replace('.', ',') : (GRADE_LABELS[g.value.kind] ?? '')
      grades.push({
        id,
        title: g.comment.trim() || 'Évaluation',
        subject: prettySubject(g.subject.name),
        subjectCode,
        period: code,
        type: '',
        date: ymd(g.date),
        enteredOn: ymd(g.date),
        value,
        raw,
        outOf,
        coef: Number.isFinite(g.coefficient) && g.coefficient >= 0 ? g.coefficient : 1,
        classAvg: gradeNumber(g.average),
        classMin: gradeNumber(g.min),
        classMax: gradeNumber(g.max),
        notSignificant: g.coefficient === 0,
        comment: g.commentaireSurNote?.trim() || undefined,
        bonus: g.isBonus || undefined,
        optional: g.isOptional || undefined,
        scaled: g.isOutOf20 === false && outOf !== 20 ? false : undefined
      })
    }
    const subjects: SubjectAverage[] = overview.subjectsAverages.map((s) => {
      const average = on20(s.student, s.outOf)
      if (average !== null) anyAverage = true
      return {
        code: subjectCodeOf(s.subject.name),
        name: prettySubject(s.subject.name),
        teachers: [],
        coef: 1,
        average,
        classAverage: on20(s.class_average, s.outOf),
        min: on20(s.min, s.outOf),
        max: on20(s.max, s.outOf)
      }
    })
    const general = gradeNumber(overview.overallAverage)
    if (general !== null) anyAverage = true
    periods.push({
      code,
      name: period.name,
      start: ymd(period.startDate),
      end: ymd(period.endDate),
      closed: ymd(period.endDate) < today,
      annual: /ann[ée]e/i.test(period.name),
      generalAverage: general,
      classGeneralAverage: gradeNumber(overview.classAverage),
      subjects
    })
  }
  return { periods, grades, averagesPublished: anyAverage }
}

// ------------------------------------------------------------ Vie scolaire

const fmtDay = (d: Date): string => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

function duration(hours: number, minutes: number): string {
  if (hours && minutes) return `${hours} h ${pad(minutes)}`
  if (hours) return `${hours} h`
  return `${minutes} min`
}

export function schoolLifeOf(books: Notebook[]): SchoolLifeEvent[] {
  const out = new Map<string, SchoolLifeEvent>()
  const add = (e: SchoolLifeEvent): void => {
    if (!out.has(e.id)) out.set(e.id, e)
  }
  for (const b of books) {
    for (const a of b.absences) {
      const sameDay = ymd(a.startDate) === ymd(a.endDate)
      add({
        id: `abs-${stableId(a.startDate.toISOString(), a.endDate.toISOString())}`,
        kind: 'absence',
        date: ymd(a.startDate),
        label: a.daysMissed > 1 ? `Absence (${a.daysMissed} jours)` : 'Absence',
        when: sameDay
          ? `${fmtDay(a.startDate)}, ${hhmm(a.startDate)}–${hhmm(a.endDate)}${a.hoursMissed || a.minutesMissed ? ` (${duration(a.hoursMissed, a.minutesMissed)})` : ''}`
          : `du ${fmtDay(a.startDate)} au ${fmtDay(a.endDate)}`,
        reason: a.reason?.trim() || (a.isReasonUnknown ? 'Motif inconnu' : ''),
        justified: a.justified,
        comment: a.shouldParentsJustify ? 'À justifier par les parents.' : ''
      })
    }
    for (const d of b.delays) {
      add({
        id: `ret-${stableId(d.date.toISOString())}`,
        kind: 'retard',
        date: ymd(d.date),
        label: `Retard de ${d.minutes} min`,
        when: `${fmtDay(d.date)}, ${hhmm(d.date)}`,
        reason: d.reason?.trim() || d.justification?.trim() || '',
        justified: d.justified,
        comment: ''
      })
    }
    for (const p of b.punishments) {
      add({
        id: `pun-${stableId(p.title, p.dateGiven.toISOString())}`,
        kind: 'sanction',
        date: ymd(p.dateGiven),
        label: p.title,
        when: `${fmtDay(p.dateGiven)}${p.giver ? ` · par ${p.giver}` : ''}`,
        reason: p.reasons.join(', '),
        justified: null,
        comment: [p.circumstances, p.workToDo ? `Travail : ${p.workToDo}` : ''].filter(Boolean).join('\n')
      })
    }
    for (const m of b.precautionaryMeasures) {
      add({
        id: `mes-${stableId(m.title, m.dateGiven.toISOString())}`,
        kind: 'sanction',
        date: ymd(m.dateGiven),
        label: m.title,
        when: fmtDay(m.dateGiven),
        reason: m.reasons.join(', '),
        justified: null,
        comment: m.comments || m.circumstances
      })
    }
    for (const o of b.observations) {
      add({
        id: `obs-${stableId(o.name, o.date.toISOString(), o.subject?.name)}`,
        kind: o.kind === OBSERVATION_ENCOURAGEMENT ? 'encouragement' : 'autre',
        date: ymd(o.date),
        label: o.name,
        when: `${fmtDay(o.date)}${o.subject ? ` · ${prettySubject(o.subject.name)}` : ''}`,
        reason: o.reason?.trim() ?? '',
        justified: null,
        comment: ''
      })
    }
  }
  return [...out.values()].sort((a, b) => b.date.localeCompare(a.date))
}

// ------------------------------------------------------------- Messagerie

export function folderOf(d: Discussion): MessageFolder | null {
  const kinds = new Set(d.folders.map((f) => f.kind))
  if (kinds.has(FOLDER_KIND.Trash) || kinds.has(FOLDER_KIND.Draft)) return null
  if (kinds.has(FOLDER_KIND.Archive)) return 'archived'
  if (kinds.has(FOLDER_KIND.Sent) && !kinds.has(FOLDER_KIND.Reception)) return 'sent'
  return 'received'
}

export function discussionId(d: Discussion): number {
  return stableId('discussion', d.subject, d.creator ?? d.recipientName ?? '', ymd(d.date))
}

export function summaryOf(d: Discussion, folder: MessageFolder): MessageSummary {
  return {
    id: discussionId(d),
    folder,
    subject: d.subject.trim() || '(sans objet)',
    date: isoMinutes(d.date),
    read: folder !== 'received' || d.numberOfMessagesUnread === 0,
    from: (d.creator || d.recipientName || '').trim(),
    to: d.recipientName ? [d.recipientName] : [],
    hasFiles: false
  }
}

export function detailOf(d: Discussion, folder: MessageFolder, m: DiscussionMessages, closedText = 'Discussion fermée'): MessageDetail {
  const summary = summaryOf(d, folder)
  const sents = [...m.sents].sort((a, b) => a.creationDate.getTime() - b.creationDate.getTime())
  const html = sents
    .map((x) => {
      const who = x.author?.name ?? 'Moi'
      const when = `${fmtDay(x.creationDate)}, ${hhmm(x.creationDate)}`
      return `<div class="pn-msg"><p class="pn-msg-head"><b>${escapeHtml(who)}</b> · ${escapeHtml(when)}</p>${asHtml(x.content)}</div>`
    })
    .join('<hr/>')
  const lastOther = [...sents].reverse().find((x) => x.author)
  const from = lastOther?.author?.name ?? summary.from
  const canReply = m.sendAction !== undefined && !d.closed
  return {
    ...summary,
    read: true,
    from,
    html: html || `<p>${escapeHtml(closedText)}</p>`,
    attachments: sents.flatMap((x) => x.files.map(attachmentOf)),
    hasFiles: sents.some((x) => x.files.length > 0),
    // Répondre = écrire dans la discussion : le « destinataire » est la discussion elle-même.
    sender: canReply ? { id: summary.id, type: 'D', name: from || summary.subject, raw: { discussion: summary.id } } : undefined,
    canReply
  }
}

export function contactOf(r: NewDiscussionRecipient): Contact {
  const subject = r.subjects.map((s) => prettySubject(s.name)).join(', ')
  return {
    id: stableId('contact', r.kind, r.name),
    type: r.kind === ENTITY.Teacher ? 'P' : r.kind === ENTITY.Student ? 'E' : 'A',
    name: r.name,
    subject: subject || r.function?.name || undefined,
    isPP: r.isPrincipal || undefined,
    raw: { pronote: true }
  }
}
