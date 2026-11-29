// Compte de démonstration Pronote, intégré à Sacado : « Léa Martin », élève de Première dans un lycée
// fictif. Rien ne part sur internet : les données sont fabriquées ici, au format de pawnote, puis passent
// par la même conversion que les vraies (normalize.ts). Elles sont calées sur la date du jour (devoirs
// de la semaine prochaine, notes du trimestre en cours…) et contiennent tous les cas particuliers de
// Pronote : cours annulé, prof absent, changement de salle, remplacement, cours exceptionnel, devoir
// surveillé, retenue, sortie ; notes bonus, facultatives, sur 10 non ramenées sur 20, absent, dispensé ;
// devoir à rendre en ligne, liens, pièces jointes (PDF lisibles par l'IA) ; discussions lues et non lues.
//
// Pour l'essayer : écran de connexion → Pronote → « Compte de démonstration ».

import type {
  Assignment,
  Attachment,
  Discussion,
  DiscussionMessages,
  DiscussionSentMessage,
  Discussions,
  Grade,
  GradesOverview,
  GradeValue,
  NewDiscussionRecipient,
  Notebook,
  Period,
  Resource,
  SubjectAverages
} from 'pawnote'
import { averageParts } from '../../shared/average'
import type { DownloadedFile } from '../provider'
import { addDays, utf8, ymd } from '../util'
import { GRADE_KIND, TAB } from './normalize'
import type { PeriodTab, PronoteClass, PronoteSource, PronoteUser } from './source'

export const DEMO_URL = 'https://demo.sacado.invalid/pronote'
export const DEMO_USERNAME = 'demo'
const FILES = 'https://demo.sacado.invalid/pronote/FichiersExternes/'

// ----------------------------------------------------------- Matières, profs

interface DemoSubject {
  code: string
  name: string
  teacher: string
  room: string
  color: string
  /** Niveau de l'élève (sur 20) pour fabriquer ses notes. */
  level: number
}

const S = {
  fr: { code: 'fr', name: 'FRANCAIS', teacher: 'Mme LEROY C.', room: 'B204', color: '#E57373', level: 13 },
  ma: { code: 'ma', name: 'MATHEMATIQUES', teacher: 'M. BERNARD T.', room: 'A301', color: '#64B5F6', level: 14.5 },
  hg: { code: 'hg', name: 'HISTOIRE-GEOGRAPHIE', teacher: 'M. PETIT J.', room: 'B110', color: '#FFB74D', level: 11.5 },
  an: { code: 'an', name: 'ANGLAIS LV1', teacher: 'Mme WILSON K.', room: 'C012', color: '#BA68C8', level: 15 },
  es: { code: 'es', name: 'ESPAGNOL LV2', teacher: 'Mme GARCIA M.', room: 'C105', color: '#F06292', level: 12.5 },
  pc: { code: 'pc', name: 'PHYSIQUE-CHIMIE', teacher: 'Mme MOREAU A.', room: 'Labo 3', color: '#4DD0E1', level: 12 },
  ns: { code: 'ns', name: 'NUMERIQUE ET SCIENCES INFORMATIQUES', teacher: 'M. ROUX P.', room: 'L INFO 2', color: '#7986CB', level: 16.5 },
  sc: { code: 'sc', name: 'ENSEIGN.SCIENTIFIQUE', teacher: 'Mme MOREAU A.', room: 'A105', color: '#81C784', level: 13.5 },
  ep: { code: 'ep', name: 'ED.PHYSIQUE & SPORT.', teacher: 'M. FAURE L.', room: 'Gymnase', color: '#A1887F', level: 15 },
  em: { code: 'em', name: 'ENS. MORAL & CIVIQUE', teacher: 'M. PETIT J.', room: 'B110', color: '#FFD54F', level: 14 },
  vc: { code: 'vc', name: 'VIE DE CLASSE', teacher: 'Mme LEROY C.', room: 'B204', color: '#90A4AE', level: 14 }
} satisfies Record<string, DemoSubject>
type Code = keyof typeof S

const subjectOf = (s: DemoSubject): { id: string; name: string; inGroups: boolean } => ({ id: `demo-${s.code}`, name: s.name, inGroups: false })

/** Emploi du temps type : [heure de début, durée (min), matière]. Index 0 = lundi. */
const WEEK: Array<Array<[string, number, Code]>> = [
  [['08:00', 60, 'fr'], ['09:00', 60, 'hg'], ['10:15', 120, 'ma'], ['13:30', 120, 'ns'], ['15:30', 60, 'an']],
  [['08:00', 120, 'pc'], ['10:15', 60, 'es'], ['11:15', 60, 'sc'], ['14:00', 120, 'ep']],
  [['08:00', 120, 'ma'], ['10:15', 60, 'fr'], ['11:15', 60, 'an']],
  [['08:00', 60, 'hg'], ['09:00', 60, 'em'], ['10:15', 120, 'ns'], ['13:30', 120, 'pc'], ['15:30', 60, 'es']],
  [['08:00', 120, 'fr'], ['10:15', 60, 'ma'], ['11:15', 60, 'sc'], ['13:30', 60, 'hg'], ['14:30', 60, 'an'], ['15:30', 60, 'vc']]
]

/** Contenu des cours, par matière (on avance d'un cran chaque semaine). */
const SYLLABUS: Partial<Record<Code, Array<{ title: string; text: string; category: number }>>> = {
  ma: [
    { title: 'Suites arithmétiques', text: 'Définition par récurrence u(n+1) = u(n) + r, terme général u(n) = u(0) + n·r, somme des termes consécutifs.', category: 1 },
    { title: 'Suites géométriques', text: 'u(n+1) = q·u(n), terme général u(n) = u(0)·qⁿ, somme 1 + q + … + qⁿ = (1 − qⁿ⁺¹)/(1 − q).', category: 1 },
    { title: 'Sens de variation d’une suite', text: 'Étudier le signe de u(n+1) − u(n). Exercices d’application en classe.', category: 5 },
    { title: 'Second degré : forme canonique', text: 'a(x − α)² + β avec α = −b/2a. Discriminant Δ = b² − 4ac et racines.', category: 1 },
    { title: 'Nombre dérivé', text: 'Taux d’accroissement, tangente à une courbe, f′(a) = limite du taux quand h → 0.', category: 1 }
  ],
  fr: [
    { title: 'Le Malade imaginaire : la scène d’exposition', text: 'Molière, 1673. Argan, ses comptes d’apothicaire et sa crédulité.', category: 1 },
    { title: 'Le comique de caractère', text: 'Comique de mots, de gestes, de situation et de caractère : relevé dans l’acte II.', category: 1 },
    { title: 'Méthode du commentaire', text: 'Introduction (présentation, problématique, plan), axes, conclusion.', category: 5 },
    { title: 'La dissertation : problématiser', text: 'Analyser le sujet, définir les termes, formuler une question qui ouvre un débat.', category: 1 }
  ],
  ns: [
    { title: 'Représentation des entiers relatifs', text: 'Complément à deux sur 8 bits, dépassement de capacité.', category: 1 },
    { title: 'TP : tri par sélection', text: 'Écrire tri_selection(t) en Python, compter les comparaisons.', category: 6 },
    { title: 'Complexité des algorithmes', text: 'Coût linéaire, quadratique ; comparaison expérimentale des tris.', category: 1 },
    { title: 'TP : dictionnaires', text: 'Compter les mots d’un texte avec un dictionnaire Python.', category: 6 }
  ],
  pc: [
    { title: 'Quantité de matière', text: 'n = m / M ; la mole, la constante d’Avogadro NA = 6,02 × 10²³ mol⁻¹.', category: 1 },
    { title: 'Concentrations', text: 'Concentration en masse Cm = m/V et concentration molaire C = n/V. Dilution.', category: 1 },
    { title: 'TP : spectrophotométrie', text: 'Loi de Beer-Lambert A = k·C, droite d’étalonnage.', category: 6 }
  ],
  hg: [
    { title: 'La Révolution française (1789-1792)', text: 'États généraux, prise de la Bastille, abolition des privilèges, DDHC.', category: 1 },
    { title: 'La Ire République et la Terreur', text: '1792-1794 : guerre, Comité de salut public, chute de Robespierre.', category: 1 },
    { title: 'Napoléon Bonaparte', text: 'Du Consulat à l’Empire : Code civil, préfets, Légion d’honneur.', category: 1 }
  ],
  an: [
    { title: 'Inventions that changed the world', text: 'Vocabulary: device, breakthrough, to patent. Reading: the printing press.', category: 1 },
    { title: 'Present perfect vs preterit', text: 'Since / for, already / yet ; exercises p. 34.', category: 5 }
  ],
  es: [
    { title: 'Unidad 3 : la ciudad', text: 'Vocabulario de la ciudad, expresar la localización.', category: 1 },
    { title: 'El pretérito indefinido', text: 'Verbos regulares e irregulares (ser, ir, tener, hacer).', category: 1 }
  ],
  sc: [
    { title: 'La photosynthèse', text: 'Énergie solaire → énergie chimique ; 6 CO₂ + 6 H₂O → C₆H₁₂O₆ + 6 O₂.', category: 1 },
    { title: 'Le bilan radiatif terrestre', text: 'Albédo, effet de serre, équilibre entre énergie reçue et émise.', category: 1 }
  ]
}

const TEACHERS_ROOMS = Object.values(S)

// ----------------------------------------------------------- Dates du jour

const pad = (n: number): string => String(n).padStart(2, '0')

function at(day: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h ?? 0, m ?? 0)
}

function mondayOf(d: Date): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  r.setDate(r.getDate() - ((r.getDay() + 6) % 7))
  return r
}

/** Petit générateur pseudo-aléatoire, toujours le même : les données ne changent pas d'un affichage à l'autre. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ------------------------------------------------------------ Le compte

export class DemoSource implements PronoteSource {
  readonly demo = true
  private readonly today = new Date()
  /** Lundi de la semaine « en cours » (le week-end : la semaine qui vient). */
  private readonly week0: Date
  private readonly firstDate: Date
  private readonly lastDate: Date
  private readonly periodList: Period[]
  private readonly assignmentList: Assignment[]
  private readonly discussionList: Discussion[]
  private readonly messages = new Map<string, { sents: DiscussionSentMessage[]; canReply: boolean }>()

  constructor() {
    const t = this.today
    const monday = mondayOf(t)
    this.week0 = t.getDay() === 0 || t.getDay() === 6 ? addDays(monday, 7) : monday
    const y = t.getMonth() >= 7 ? t.getFullYear() : t.getFullYear() - 1
    this.firstDate = new Date(y, 8, 1)
    this.lastDate = new Date(y + 1, 6, 4)
    this.periodList = [
      { id: 'demo-t1', name: 'Trimestre 1', kind: 0, startDate: this.firstDate, endDate: new Date(y, 10, 30) },
      { id: 'demo-t2', name: 'Trimestre 2', kind: 0, startDate: new Date(y, 11, 1), endDate: new Date(y + 1, 2, 7) },
      { id: 'demo-t3', name: 'Trimestre 3', kind: 0, startDate: new Date(y + 1, 2, 8), endDate: this.lastDate },
      { id: 'demo-an', name: 'Année continue', kind: 0, startDate: this.firstDate, endDate: this.lastDate }
    ]
    this.assignmentList = this.buildAssignments()
    this.discussionList = this.buildDiscussions()
  }

  user(): PronoteUser {
    return {
      name: 'MARTIN Léa',
      className: '1ERE 3',
      establishment: 'LYCÉE DE DÉMONSTRATION SACADO',
      tabs: Object.values(TAB),
      canReadDiscussions: true,
      canDiscuss: true,
      canDiscussWithStaff: true,
      canDiscussWithTeachers: true,
      htmlMessages: true,
      firstDate: this.firstDate,
      lastDate: this.lastDate
    }
  }

  periods(_tab: PeriodTab): { list: Period[]; current?: Period } {
    const current = this.periodList.find((p) => p.startDate <= this.today && this.today <= p.endDate && !/ann/i.test(p.name))
    return { list: this.periodList, current }
  }

  // ------------------------------------------------------- Emploi du temps

  /** Semaine relative à la semaine en cours (0 = cette semaine, 1 = la prochaine, −1 = la précédente). */
  private weekIndex(day: Date): number {
    return Math.round((mondayOf(day).getTime() - this.week0.getTime()) / (7 * 86_400_000))
  }

  async timetable(from: Date, to: Date): Promise<PronoteClass[]> {
    const out: PronoteClass[] = []
    for (let day = new Date(from.getFullYear(), from.getMonth(), from.getDate()); day <= to; day = addDays(day, 1)) {
      const dow = (day.getDay() + 6) % 7
      if (dow > 4 || day < this.firstDate || day > this.lastDate) continue
      const w = this.weekIndex(day)
      for (const [start, minutes, code] of WEEK[dow]!) {
        if (code === 'vc' && w % 2 !== 0) continue
        out.push(this.lesson(day, start, minutes, code, w, dow))
      }
      // Cas particuliers autour de la semaine en cours.
      if (w === 1 && dow === 0) out.push(this.lesson(day, '16:30', 60, 'ma', w, dow, { status: 'Exceptionnel', notes: 'Soutien avant le DS' }))
      if (w === -1 && dow === 2) {
        out.push({
          is: 'detention',
          id: `demo-retenue-${ymd(day)}`,
          title: 'Retenue',
          startDate: at(day, '14:00'),
          endDate: at(day, '16:00'),
          blockLength: 4,
          blockPosition: 12,
          weekNumber: 0,
          personalNames: ['M. DURAND (CPE)'],
          teacherNames: [],
          classrooms: ['Permanence']
        })
      }
      if (w === 2 && dow === 4) {
        out.push({
          is: 'activity',
          id: `demo-sortie-${ymd(day)}`,
          title: 'Sortie : musée des Arts et Métiers',
          startDate: at(day, '13:30'),
          endDate: at(day, '16:30'),
          blockLength: 6,
          blockPosition: 11,
          weekNumber: 0,
          attendants: ['M. ROUX P.', 'Mme MOREAU A.'],
          resourceTypeName: 'Lieu',
          resourceValue: 'Paris 3e'
        })
      }
    }
    return out
  }

  private lesson(day: Date, start: string, minutes: number, code: Code, w: number, dow: number, extra: { status?: string; notes?: string } = {}): PronoteClass {
    const s = S[code]
    const begin = at(day, start)
    const end = new Date(begin.getTime() + minutes * 60_000)
    let status = extra.status
    let canceled = false
    let room = s.room
    let teacher = s.teacher
    let test = false
    // Semaine en cours : prof absent, changement de salle, remplacement, cours annulé.
    if (w === 0 && dow === 1 && code === 'pc') [status, canceled] = ['Prof. absent', true]
    if (w === 0 && dow === 2 && code === 'fr') [status, room] = ['Changement de salle', 'CDI']
    if (w === 0 && dow === 3 && code === 'pc') [status, teacher] = ['Remplacement', 'M. LAMBERT G.']
    if (w === 0 && dow === 3 && code === 'es') [status, canceled] = ['Cours annulé', true]
    // Semaine prochaine : devoir surveillé de maths (2 h) et oral d'anglais.
    if (w === 1 && dow === 2 && code === 'ma') test = true
    if (w === 1 && dow === 4 && code === 'an') test = true
    // Dans deux semaines : sortie, la classe n'a pas cours l'après-midi.
    if (w === 2 && dow === 4 && start >= '13:30') [status, canceled] = ['Classe absente', true]
    const resourceID = this.resourceFor(day, code, start) ? `demo-res-${ymd(day)}-${code}-${start}` : undefined
    return {
      is: 'lesson',
      id: `demo-cours-${ymd(day)}-${start}-${code}`,
      kind: 0,
      backgroundColor: s.color,
      startDate: begin,
      endDate: end,
      blockLength: minutes / 30,
      blockPosition: 0,
      notes: extra.notes,
      weekNumber: 0,
      status,
      canceled,
      exempted: code === 'ep' && w === 0,
      test,
      virtualClassrooms: [],
      personalNames: [],
      teacherNames: [teacher],
      classrooms: [room],
      groupNames: ['1ERE 3'],
      subject: subjectOf(s),
      lessonResourceID: resourceID
    }
  }

  // ------------------------------------------------------ Cahier de textes

  /** Contenu d'un cours (cours passés et de la semaine en cours). */
  private resourceFor(day: Date, code: Code, start: string): Resource | null {
    const list = SYLLABUS[code]
    if (!list || day > addDays(this.week0, 6)) return null
    const w = this.weekIndex(day)
    const dow = (day.getDay() + 6) % 7
    const item = list[(((w + dow) % list.length) + list.length) % list.length]!
    const s = S[code]
    const files: Attachment[] = []
    if (code === 'ma' && dow === 0) files.push(this.attachment(`Cours ${item.title}.pdf`))
    if (code === 'ns' && item.category === 6) files.push(this.attachment('tp_eleve.py'))
    const begin = at(day, start)
    return {
      id: `demo-res-${ymd(day)}-${code}-${start}`,
      startDate: begin,
      endDate: begin,
      subject: subjectOf(s),
      haveAssignment: false,
      backgroundColor: s.color,
      teachers: [s.teacher],
      groups: ['1ERE 3'],
      contents: [
        {
          id: `demo-content-${ymd(day)}-${code}`,
          title: item.title,
          description: `<p>${item.text}</p>`,
          category: item.category as Resource['contents'][number]['category'],
          categoryText: item.category === 6 ? 'Travaux pratiques' : item.category === 5 ? 'Travaux dirigés' : 'Cours',
          files,
          themes: [],
          educativeValue: -1
        }
      ]
    }
  }

  async resources(from: Date, to: Date): Promise<Resource[]> {
    const out: Resource[] = []
    for (let day = new Date(from.getFullYear(), from.getMonth(), from.getDate()); day <= to; day = addDays(day, 1)) {
      const dow = (day.getDay() + 6) % 7
      if (dow > 4) continue
      for (const [start, , code] of WEEK[dow]!) {
        const r = this.resourceFor(day, code, start)
        if (r) out.push(r)
      }
    }
    return out
  }

  private attachment(name: string): Attachment {
    return { kind: 1, name, url: `${FILES}${encodeURIComponent(name)}`, id: `demo-file-${name}` }
  }

  /** n-ième jour de classe après aujourd'hui (n < 0 : avant ; 0 : aujourd'hui). */
  private schoolDay(n: number): Date {
    let d = new Date(this.today.getFullYear(), this.today.getMonth(), this.today.getDate())
    let left = n
    while (left > 0) {
      d = addDays(d, 1)
      if (d.getDay() !== 0 && d.getDay() !== 6) left--
    }
    while (left < 0) {
      d = addDays(d, -1)
      if (d.getDay() !== 0 && d.getDay() !== 6) left++
    }
    return d
  }

  /** Jour d'une semaine de l'emploi du temps (w : 0 = semaine en cours ; dow : 0 = lundi). */
  private lessonDay(w: number, dow: number): Date {
    return addDays(this.week0, w * 7 + dow)
  }

  /** Prochain jour de la semaine donné, après aujourd'hui (dow : 0 = lundi). */
  private nextWeekday(dow: number): Date {
    let d = addDays(new Date(this.today.getFullYear(), this.today.getMonth(), this.today.getDate()), 1)
    while ((d.getDay() + 6) % 7 !== dow) d = addDays(d, 1)
    return d
  }

  private buildAssignments(): Assignment[] {
    const make = (
      when: number | Date,
      code: Code,
      description: string,
      o: { done?: boolean; files?: Attachment[]; online?: boolean; minutes?: number; difficulty?: 0 | 1 | 2 | 3 } = {}
    ): Assignment => ({
      id: `demo-devoir-${code}-${typeof when === 'number' ? when : ymd(when)}`,
      subject: subjectOf(S[code]),
      description,
      backgroundColor: S[code].color,
      done: !!o.done,
      deadline: typeof when === 'number' ? this.schoolDay(when) : when,
      attachments: o.files ?? [],
      difficulty: o.difficulty ?? 0,
      length: o.minutes,
      themes: [],
      return: { kind: o.online ? 2 : 0, canUpload: !!o.online }
    })
    return [
      // Déjà passés (visibles en remontant dans le cahier de textes).
      make(-4, 'ma', '<p>Exercices 21 et 22 p. 98.</p>', { done: true }),
      make(-3, 'fr', '<p>Lire la scène 1 de l’acte I du <i>Malade imaginaire</i>.</p>', { done: true }),
      make(-2, 'an', '<p>Learn the irregular verbs list (1 to 40).</p>', { done: false }),
      // Les jours qui viennent.
      make(this.nextWeekday(3), 'pc', '<p>Réviser le chapitre « Quantité de matière » pour l’<b>interrogation</b> de jeudi.</p>', { minutes: 45, difficulty: 2 }),
      make(2, 'fr', '<p>Lire la scène 3 de l’acte II et relever les procédés comiques.</p>', { files: [this.attachment('Acte II scene 3.pdf')], done: true }),
      make(3, 'ep', '<p>Apporter une tenue de sport et une bouteille d’eau (cross du lycée).</p>'),
      make(3, 'ns', '<p>Terminer le TP « Tri par sélection » et <b>déposer le fichier .py sur Pronote</b>.</p>', { online: true, files: [this.attachment('tp_eleve.py')] }),
      make(4, 'an', '<p>Prepare a 2-minute oral presentation about a famous inventor.</p>', { minutes: 60 }),
      make(5, 'ma', '<p>Exercices 34, 35 et 37 p. 112 (suites arithmétiques).</p>', { minutes: 40 }),
      make(6, 'sc', '<p>Lire le document sur la photosynthèse et répondre aux 3 questions.</p>', { files: [this.attachment('Photosynthese - document.pdf')] }),
      make(7, 'hg', '<p>Apprendre la leçon sur la Révolution française (1789-1799) : <b>contrôle de connaissances</b>.</p><p>Vidéo conseillée :</p>', {
        files: [{ kind: 0, name: 'La Révolution française (Lumni)', url: 'https://www.lumni.fr/', id: 'demo-lien-1' }]
      }),
      // Le jour du devoir surveillé de maths (cours marqué « devoir surveillé » dans l'emploi du temps) :
      // devoir et contrôle ne font qu'un. L'oral d'anglais, lui, n'est que dans l'emploi du temps.
      make(this.lessonDay(1, 2), 'ma', '<p>Réviser les chapitres 3 et 4 (suites, second degré). Calculatrice autorisée.</p>', { difficulty: 3, minutes: 90 }),
      make(8, 'es', '<p>Vocabulario unidad 3 + ejercicio 4 p. 52.</p>'),
      make(10, 'fr', '<p>Dissertation : rédiger l’introduction (sujet distribué en classe).</p>', { minutes: 60, difficulty: 2 }),
      make(12, 'ns', '<p>Projet : rendre le cahier des charges du jeu en Python.</p>', { online: true }),
      make(14, 'pc', '<p>Compte rendu du TP de spectrophotométrie (tableau de mesures + droite d’étalonnage).</p>', { minutes: 50 })
    ]
  }

  async assignments(from: Date, to: Date): Promise<Assignment[]> {
    return this.assignmentList.filter((a) => from <= a.deadline && a.deadline <= to)
  }

  async setAssignmentDone(id: string, done: boolean): Promise<void> {
    const i = this.assignmentList.findIndex((a) => a.id === id)
    if (i >= 0) this.assignmentList[i] = { ...this.assignmentList[i]!, done }
  }

  // -------------------------------------------------------------- Notes

  private gradeList(period: Period): Grade[] {
    if (/ann/i.test(period.name)) return this.periodList.filter((p) => !/ann/i.test(p.name)).flatMap((p) => this.gradeList(p))
    const rnd = seeded(period.id.length * 7919 + period.startDate.getMonth())
    const out: Grade[] = []
    const value = (points: number, kind: number = GRADE_KIND.Grade): GradeValue => ({ kind: kind as GradeValue['kind'], points })
    for (const s of TEACHERS_ROOMS) {
      if (s.code === 'vc' || s.code === 'em') continue
      const plan: Array<{ day: number; title: string; outOf: number; coef: number; kind?: number; bonus?: boolean; optional?: boolean; scaled?: boolean; comment?: string }> = [
        { day: 12, title: s.code === 'pc' ? 'TP : mesures et incertitudes' : 'Interrogation écrite', outOf: 10, coef: 1, scaled: s.code !== 'pc' },
        { day: 25, title: 'Devoir maison', outOf: 20, coef: 1, kind: s.code === 'ep' ? GRADE_KIND.Exempted : undefined },
        { day: 40, title: s.code === 'ns' ? 'Projet Python' : 'Devoir surveillé', outOf: 20, coef: 2, kind: s.code === 'hg' ? GRADE_KIND.Absent : undefined },
        { day: 55, title: s.code === 'fr' ? 'Commentaire de texte' : 'Évaluation', outOf: 20, coef: 1, comment: s.code === 'fr' ? 'Bonne analyse des procédés ; attention à l’orthographe.' : undefined },
        { day: 70, title: 'Contrôle de fin de chapitre', outOf: 20, coef: 1.5 }
      ]
      if (s.code === 'ma') {
        plan.push({ day: 33, title: 'QCM automatismes', outOf: 5, coef: 0.5 })
        plan.push({ day: 47, title: 'DM facultatif : suites', outOf: 20, coef: 1, optional: true })
      }
      if (s.code === 'an') plan.push({ day: 30, title: 'Exposé (note bonus)', outOf: 20, coef: 1, bonus: true })
      for (const p of plan) {
        const date = addDays(period.startDate, p.day)
        if (date > this.today || date > period.endDate) continue
        const spread = (rnd() - 0.45) * 6
        const on20 = Math.max(3, Math.min(20, s.level + spread + (p.optional ? 2 : 0) + (p.bonus ? 2.5 : 0)))
        const points = Math.round((on20 / 20) * p.outOf * 2) / 2
        const cls = Math.max(4, Math.min(p.outOf, (p.outOf * (11.5 + (rnd() - 0.5) * 3)) / 20))
        out.push({
          id: `demo-note-${period.id}-${s.code}-${p.day}`,
          value: p.kind !== undefined ? value(Number.NaN, p.kind) : value(points),
          outOf: value(p.outOf),
          defaultOutOf: value(p.outOf),
          date,
          subject: subjectOf(s),
          average: value(Math.round(cls * 100) / 100),
          min: value(Math.round(Math.max(0, cls - p.outOf * 0.35) * 2) / 2),
          max: value(Math.round(Math.min(p.outOf, cls + p.outOf * 0.4) * 2) / 2),
          coefficient: p.coef,
          comment: p.title,
          commentaireSurNote: p.comment,
          isBonus: !!p.bonus,
          isOptional: !!p.optional,
          isOutOf20: p.scaled !== false
        })
      }
    }
    return out
  }

  async grades(period: Period): Promise<GradesOverview> {
    const grades = this.gradeList(period)
    const subjects = new Map<string, Grade[]>()
    for (const g of grades) subjects.set(g.subject.name, [...(subjects.get(g.subject.name) ?? []), g])
    const num = (v: GradeValue | undefined): number | null => (v && v.kind === GRADE_KIND.Grade && Number.isFinite(v.points) ? v.points : null)
    const avg = (list: Grade[]): number | null => {
      const { sum, weight } = averageParts(
        list.map((g) => ({ value: num(g.value), outOf: g.outOf.points, coef: g.coefficient, bonus: g.isBonus, optional: g.isOptional, scaled: g.isOutOf20 }))
      )
      return weight > 0 ? Math.round((sum / weight) * 100) / 100 : null
    }
    const subjectsAverages: SubjectAverages[] = [...subjects].map(([, list]) => {
      const s = list[0]!.subject
      const mine = avg(list)
      const cls = list.map((g) => ((num(g.average) ?? 10) / g.outOf.points) * 20)
      const classAvg = Math.round((cls.reduce((a, b) => a + b, 0) / Math.max(1, cls.length)) * 100) / 100
      const color = TEACHERS_ROOMS.find((x) => x.name === s.name)?.color ?? '#999999'
      return {
        student: mine === null ? undefined : { kind: 0, points: mine },
        class_average: { kind: 0, points: classAvg },
        min: { kind: 0, points: Math.round(Math.max(0, classAvg - 5.5) * 100) / 100 },
        max: { kind: 0, points: Math.round(Math.min(20, classAvg + 5) * 100) / 100 },
        outOf: { kind: 0, points: 20 },
        defaultOutOf: { kind: 0, points: 20 },
        subject: s,
        backgroundColor: color
      }
    })
    const mine = subjectsAverages.map((s) => s.student?.points).filter((x): x is number => typeof x === 'number')
    const classes = subjectsAverages.map((s) => s.class_average!.points)
    const mean = (l: number[]): number => Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 100) / 100
    return {
      grades,
      subjectsAverages,
      overallAverage: mine.length ? { kind: 0, points: mean(mine) } : undefined,
      classAverage: classes.length ? { kind: 0, points: mean(classes) } : undefined
    }
  }

  // ---------------------------------------------------------- Vie scolaire

  async notebook(period: Period): Promise<Notebook> {
    const inside = (d: Date): boolean => period.startDate <= d && d <= period.endDate && d <= this.today
    const d1 = at(this.schoolDay(-8), '08:00')
    const d2 = at(this.schoolDay(-3), '13:30')
    const d3 = at(this.schoolDay(-6), '08:07')
    const d4 = at(this.schoolDay(-1), '10:19')
    const d5 = this.schoolDay(-5)
    const d6 = this.schoolDay(-10)
    const d7 = this.schoolDay(-2)
    return {
      absences: [
        {
          id: 'demo-abs-1', startDate: d1, endDate: at(this.schoolDay(-8), '17:00'), justified: true, opened: false, daysMissed: 1, hoursMissed: 7, minutesMissed: 0,
          shouldParentsJustify: false, administrativelyFixed: true, isReasonUnknown: false, reason: 'Rendez-vous médical'
        },
        {
          id: 'demo-abs-2', startDate: d2, endDate: at(this.schoolDay(-3), '15:30'), justified: false, opened: true, daysMissed: 0, hoursMissed: 2, minutesMissed: 0,
          shouldParentsJustify: true, administrativelyFixed: false, isReasonUnknown: true
        }
      ].filter((a) => inside(a.startDate)),
      delays: [
        { id: 'demo-ret-1', date: d3, minutes: 7, justified: true, justification: 'Transports (RER en retard)', shouldParentsJustify: false, administrativelyFixed: true, isReasonUnknown: false, reason: 'Transports' },
        { id: 'demo-ret-2', date: d4, minutes: 4, justified: false, shouldParentsJustify: true, administrativelyFixed: false, isReasonUnknown: true }
      ].filter((r) => inside(r.date)),
      punishments: [
        {
          id: 'demo-pun-1', title: 'Retenue', reasons: ['Travail non fait à plusieurs reprises'], isDuringLesson: false, exclusion: false,
          workToDo: 'Exercices 12 à 15 p. 76', workToDoDocuments: [], circumstances: 'Devoirs de mathématiques non faits trois fois de suite.',
          circumstancesDocuments: [], giver: 'M. BERNARD T.', dateGiven: d5, durationMinutes: 120
        }
      ].filter((p) => inside(p.dateGiven)),
      observations: [
        { id: 'demo-obs-1', date: d6, opened: true, shouldParentsJustify: false, name: 'Encouragements', kind: 2 as const, sectionID: 'demo-sec-1', subject: subjectOf(S.an), reason: 'Très bel exposé, bravo !' },
        { id: 'demo-obs-2', date: d7, opened: false, shouldParentsJustify: false, name: 'Oubli de matériel', kind: 0 as const, sectionID: 'demo-sec-2', subject: subjectOf(S.pc), reason: 'Blouse oubliée en TP.' }
      ].filter((o) => inside(o.date)),
      precautionaryMeasures: []
    }
  }

  // ------------------------------------------------------------ Messagerie

  private buildDiscussions(): Discussion[] {
    const mk = (
      key: string,
      o: { subject: string; creator?: string; recipient?: string; daysAgo: number; folders: number[]; unread?: number; closed?: boolean },
      messages: Array<{ from?: string; daysAgo: number; html: string; files?: Attachment[] }>,
      canReply = true
    ): Discussion => {
      const sents = messages.map((m, i) => ({
        id: `${key}-m${i}`,
        content: m.html,
        creationDate: at(addDays(this.today, -m.daysAgo), `${pad(9 + i)}:${pad((i * 17) % 60)}`),
        author: m.from ? { name: m.from, kind: 3 as const } : undefined,
        receiver: m.from ? undefined : { name: o.recipient ?? o.creator ?? '', kind: 3 as const },
        partialVisibility: false,
        amountOfRecipients: 1,
        files: m.files ?? [],
        replyMessageID: `${key}-m${Math.max(0, i - 1)}`,
        transferredMessages: []
      })) as unknown as DiscussionSentMessage[]
      this.messages.set(key, { sents, canReply })
      const folderNames: Record<number, string> = { 1: 'Reçus', 2: 'Archivés', 3: 'Envoyés' }
      return {
        creator: o.creator,
        recipientName: o.recipient,
        date: at(addDays(this.today, -o.daysAgo), '18:00'),
        participantsMessageID: key,
        possessions: [],
        subject: o.subject,
        numberOfDrafts: 0,
        numberOfMessages: messages.length,
        numberOfMessagesUnread: o.unread ?? 0,
        folders: o.folders.map((k) => ({ id: `demo-folder-${k}`, name: folderNames[k] ?? '', kind: k as Discussion['folders'][number]['kind'] })),
        closed: !!o.closed,
        cache: { _: [] }
      } as unknown as Discussion
    }
    return [
      mk('demo-d1', { subject: 'Absence du ' + this.schoolDay(-3).toLocaleDateString('fr-FR') + ' à justifier', creator: 'M. DURAND (CPE)', daysAgo: 0, folders: [1], unread: 1 }, [
        { from: 'M. DURAND (CPE)', daysAgo: 0, html: '<p>Bonjour Léa,</p><p>Ton absence de cet après-midi-là n’est pas encore justifiée. Merci de passer à la vie scolaire avec un justificatif signé de tes parents.</p><p>M. Durand, CPE</p>' }
      ]),
      mk('demo-d2', { subject: 'Correction du DS n°2', creator: 'M. BERNARD T.', daysAgo: 1, folders: [1], unread: 1 }, [
        {
          from: 'M. BERNARD T.',
          daysAgo: 1,
          html: '<p>Bonjour à tous,</p><p>Vous trouverez ci-joint la correction du DS n°2. Revoyez bien l’exercice 3 (suites géométriques) avant le prochain DS.</p>',
          files: [this.attachment('Correction DS2 - suites.pdf')]
        }
      ]),
      mk('demo-d3', { subject: 'Réunion parents-professeurs', creator: 'Mme LEROY C.', daysAgo: 4, folders: [1] }, [
        { from: 'Mme LEROY C.', daysAgo: 5, html: '<p>Bonjour,</p><p>La réunion parents-professeurs de la classe de 1ère 3 aura lieu jeudi prochain à partir de 17 h 30. Pensez à prévenir vos parents.</p>' },
        { daysAgo: 4, html: '<p>Bonjour Madame, mes parents viendront à 18 h. Merci !</p>' },
        { from: 'Mme LEROY C.', daysAgo: 4, html: '<p>C’est noté, merci Léa.</p>' }
      ]),
      mk('demo-d4', { subject: 'Question sur le DM de suites', creator: 'MARTIN Léa', recipient: 'M. BERNARD T.', daysAgo: 6, folders: [3] }, [
        { daysAgo: 6, html: '<p>Bonjour Monsieur, pour l’exercice 2 du DM faut-il justifier que la suite est géométrique ? Merci.</p>' },
        { from: 'M. BERNARD T.', daysAgo: 5, html: '<p>Oui Léa : calcule u(n+1)/u(n) et montre que c’est une constante.</p>' }
      ]),
      mk('demo-d5', { subject: 'Sortie au musée des Arts et Métiers', creator: 'M. ROUX P.', daysAgo: 12, folders: [2], closed: true }, [
        {
          from: 'M. ROUX P.',
          daysAgo: 12,
          html: '<p>Bonjour,</p><p>Une sortie au musée des Arts et Métiers est prévue dans deux semaines (vendredi après-midi). L’autorisation est à rendre signée avant mercredi.</p>',
          files: [this.attachment('Autorisation de sortie.pdf')]
        }
      ], false)
    ]
  }

  async discussions(): Promise<Discussions> {
    return { folders: [], items: [...this.discussionList] }
  }

  async discussionMessages(d: Discussion, markRead: boolean): Promise<DiscussionMessages> {
    const m = this.messages.get(d.participantsMessageID)
    if (markRead) {
      const i = this.discussionList.indexOf(d)
      if (i >= 0) this.discussionList[i] = { ...d, numberOfMessagesUnread: 0 } as Discussion
    }
    return {
      defaultReplyMessageID: `${d.participantsMessageID}-m0`,
      sents: m?.sents ?? [],
      drafts: [],
      sendAction: m?.canReply && !d.closed ? 2 : undefined,
      canIncludeStudentsAndParents: false
    } as DiscussionMessages
  }

  async reply(d: Discussion, content: string): Promise<void> {
    const m = this.messages.get(d.participantsMessageID)
    if (!m) return
    m.sents.push({
      id: `${d.participantsMessageID}-m${m.sents.length}`,
      content,
      creationDate: new Date(),
      receiver: { name: d.creator ?? '', kind: 3 },
      partialVisibility: false,
      amountOfRecipients: 1,
      files: [],
      replyMessageID: `${d.participantsMessageID}-m0`,
      transferredMessages: []
    } as unknown as DiscussionSentMessage)
  }

  async recipients(kind: 'teacher' | 'staff'): Promise<NewDiscussionRecipient[]> {
    if (kind === 'staff') {
      return [
        { name: 'M. DURAND (CPE)', kind: 34, id: 'demo-p-cpe', isPrincipal: false, subjects: [], function: { id: 'f1', name: 'Conseiller principal d’éducation' } },
        { name: 'Vie scolaire', kind: 34, id: 'demo-p-vs', isPrincipal: false, subjects: [], function: { id: 'f2', name: 'Surveillants' } },
        { name: 'Mme CLÉMENT (infirmière)', kind: 34, id: 'demo-p-inf', isPrincipal: false, subjects: [], function: { id: 'f3', name: 'Infirmerie' } }
      ]
    }
    const seen = new Set<string>()
    return TEACHERS_ROOMS.filter((s) => s.code !== 'vc' && !seen.has(s.teacher) && seen.add(s.teacher)).map((s) => ({
      name: s.teacher,
      kind: 3 as const,
      id: `demo-t-${s.code}`,
      isPrincipal: s.teacher === S.fr.teacher,
      subjects: TEACHERS_ROOMS.filter((x) => x.teacher === s.teacher && x.code !== 'vc').map((x) => ({ id: x.code, name: x.name, sub: [] }))
    }))
  }

  async newDiscussion(subject: string, content: string, to: NewDiscussionRecipient[]): Promise<void> {
    const key = `demo-new-${this.discussionList.length}`
    const sents = [
      {
        id: `${key}-m0`,
        content,
        creationDate: new Date(),
        receiver: { name: to.map((r) => r.name).join(', '), kind: 3 },
        partialVisibility: false,
        amountOfRecipients: to.length,
        files: [],
        replyMessageID: `${key}-m0`,
        transferredMessages: []
      }
    ] as unknown as DiscussionSentMessage[]
    this.messages.set(key, { sents, canReply: true })
    this.discussionList.unshift({
      creator: 'MARTIN Léa',
      recipientName: to.map((r) => r.name).join(', '),
      date: new Date(),
      participantsMessageID: key,
      possessions: [],
      subject,
      numberOfDrafts: 0,
      numberOfMessages: 1,
      numberOfMessagesUnread: 0,
      folders: [{ id: 'demo-folder-3', name: 'Envoyés', kind: 3 }],
      closed: false,
      cache: { _: [] }
    } as unknown as Discussion)
  }

  // ------------------------------------------------------------- Fichiers

  async file(url: string): Promise<DownloadedFile> {
    const name = decodeURIComponent(url.split('/').pop() ?? 'fichier')
    if (name.endsWith('.py')) {
      const py = '# TP : tri par sélection\n\ndef tri_selection(t):\n    """Trie la liste t en place, du plus petit au plus grand."""\n    for i in range(len(t)):\n        mini = i\n        for j in range(i + 1, len(t)):\n            if t[j] < t[mini]:\n                mini = j\n        t[i], t[mini] = t[mini], t[i]\n    return t\n\nprint(tri_selection([5, 2, 9, 1, 7]))\n'
      return { bytes: utf8(py), mime: 'text/x-python', filename: name }
    }
    return { bytes: demoPdf(name.replace(/\.pdf$/i, ''), pdfLines(name)), mime: 'application/pdf', filename: name }
  }
}

/** Texte des documents de démonstration (pour que l'IA ait vraiment quelque chose à lire). */
function pdfLines(name: string): string[] {
  if (/suite/i.test(name)) {
    return [
      'Chapitre 3 - Les suites numeriques',
      '1. Suite arithmetique : u(n+1) = u(n) + r. Terme general : u(n) = u(0) + n x r.',
      '   Somme : 1 + 2 + ... + n = n(n+1)/2.',
      '2. Suite geometrique : u(n+1) = q x u(n). Terme general : u(n) = u(0) x q^n.',
      '   Somme : 1 + q + ... + q^n = (1 - q^(n+1)) / (1 - q) si q different de 1.',
      '3. Sens de variation : etudier le signe de u(n+1) - u(n).',
      'Exercice type : u(0) = 3 et u(n+1) = 2u(n). Montrer que la suite est geometrique.',
      'Correction : u(n+1)/u(n) = 2 est constant, donc la suite est geometrique de raison 2.'
    ]
  }
  if (/photosynth/i.test(name)) {
    return [
      'Document - La photosynthese',
      'Les vegetaux chlorophylliens captent l energie lumineuse du Soleil.',
      'Bilan : 6 CO2 + 6 H2O -> C6H12O6 + 6 O2 (dans les chloroplastes).',
      'Question 1 : quels sont les reactifs et les produits ?',
      'Question 2 : pourquoi parle-t-on de conversion d energie ?',
      'Question 3 : quel est le role de la chlorophylle ?'
    ]
  }
  if (/acte/i.test(name)) {
    return ['Moliere - Le Malade imaginaire (1673)', 'Acte II, scene 3 - extrait etudie en classe.', 'Relever : comique de mots, de gestes, de situation, de caractere.']
  }
  return [name, 'Document du compte de demonstration Sacado (Pronote).']
}

/** Petit PDF valide (une page, police Helvetica) fabriqué à la volée. */
export function demoPdf(title: string, lines: string[]): Uint8Array {
  const esc = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1')
  const text = [`BT /F1 18 Tf 56 780 Td (${esc(title)}) Tj ET`, ...lines.map((l, i) => `BT /F1 11 Tf 56 ${740 - i * 20} Td (${esc(l)}) Tj ET`)].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((o, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return utf8(pdf)
}
