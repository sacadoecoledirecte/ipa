// Fausse API avec des données de démonstration, utilisée uniquement quand l'interface est
// ouverte dans un navigateur pendant le développement (npm run dev:ui). Jamais incluse au build.

import { DEMO_ANGLAIS, DEMO_HISTOIRE, DEMO_LECTURE, DEMO_MATHS, DEMO_NSI, DEMO_POEME } from './mockFiches'
import type {
  Account,
  AuthStatus,
  DayEntry,
  EdApi,
  Fetched,
  Grade,
  GradesData,
  HomeworkSummary,
  Lesson,
  MessageDetail,
  MessageFolder,
  MessageSummary,
  PersonalTask,
  QuizQuestion,
  Flashcard,
  CloudFolder,
  CloudItem,
  CloudProfile,
  DriveListing,
  DriveNode,
  FileContent,
  LibraryStatus,
  FicheContent,
  RevisionDoc,
  PlatformKind,
  SchoolLifeEvent,
  SiteDetection,
  Settings,
  SyncStatus,
  TeacherSiteData
} from '../../shared/types'
import { CacheKeys } from '../../shared/types'
import { addDays, mondayOf, ymd } from './lib/format'

const account: Account = {
  id: 4242,
  identifiant: 'alex.martin',
  prenom: 'Alex',
  nom: 'Martin',
  classe: '1re G3',
  etablissement: 'Lycée de démonstration',
  anneeScolaire: '2026-2027',
  modules: ['CAHIER_DE_TEXTES', 'EDT', 'NOTES', 'MESSAGERIE', 'VIE_SCOLAIRE']
}

type Slot = [string, string, string, string, string, string] // matière, code, début, fin, salle, prof
const WEEK: Slot[][] = [
  [
    ['Mathématiques', 'MATHS', '08:00', '09:00', 'B12', 'M. Bernard'],
    ['Français', 'FRANC', '09:00', '10:00', 'A04', 'Mme Leroy'],
    ['Anglais LV1', 'AGL1', '10:15', '11:15', 'C21', 'Mme Smith'],
    ['Histoire-Géographie', 'HIGEO', '11:15', '12:15', 'A11', 'M. Petit'],
    ['Physique-Chimie', 'PHYCH', '13:30', '15:30', 'Labo 2', 'Mme Durand'],
    ['EMC', 'EMC', '15:30', '16:30', 'A11', 'M. Petit']
  ],
  [
    ['SVT', 'SVT', '08:00', '10:00', 'Labo 1', 'M. Garnier'],
    ['Espagnol LV2', 'ESP2', '10:15', '11:15', 'C08', 'Mme Garcia'],
    ['Mathématiques', 'MATHS', '11:15', '12:15', 'B12', 'M. Bernard'],
    ['EPS', 'EPS', '14:00', '16:00', 'Gymnase', 'M. Roux']
  ],
  [
    ['Français', 'FRANC', '08:00', '10:00', 'A04', 'Mme Leroy'],
    ['Enseignement scientifique', 'ENSSC', '10:15', '12:15', 'Labo 1', 'M. Garnier']
  ],
  [
    ['Mathématiques', 'MATHS', '08:00', '10:00', 'B12', 'M. Bernard'],
    ['Anglais LV1', 'AGL1', '10:15', '11:15', 'C21', 'Mme Smith'],
    ['SES', 'SES', '11:15', '12:15', 'B03', 'Mme Fournier'],
    ['Histoire-Géographie', 'HIGEO', '13:30', '15:30', 'A11', 'M. Petit'],
    ['Vie de classe', 'VDC', '15:30', '16:30', 'A11', 'M. Petit']
  ],
  [
    ['Physique-Chimie', 'PHYCH', '08:00', '09:00', 'Labo 2', 'Mme Durand'],
    ['Espagnol LV2', 'ESP2', '09:00', '10:00', 'C08', 'Mme Garcia'],
    ['Français', 'FRANC', '10:15', '12:15', 'A04', 'Mme Leroy'],
    ['SES', 'SES', '13:30', '15:30', 'B03', 'Mme Fournier']
  ]
]

function lessonsBetween(from: string, to: string): Lesson[] {
  const out: Lesson[] = []
  const start = new Date(`${from}T12:00`)
  const end = new Date(`${to}T12:00`)
  const thisMonday = ymd(mondayOf(new Date()))
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const dow = (d.getDay() + 6) % 7
    const day = WEEK[dow]
    if (!day) continue
    const date = ymd(d)
    day.forEach(([subject, code, s, e, room, teacher], i) => {
      const id = Number(date.replaceAll('-', '')) * 10 + i
      const weekOf = ymd(mondayOf(d))
      out.push({
        id,
        subject,
        subjectCode: code,
        start: `${date}T${s}`,
        end: `${date}T${e}`,
        teacher,
        room,
        group: '1re G3',
        type: 'COURS',
        cancelled: weekOf === thisMonday && dow === 3 && i === 1,
        modified: weekOf === thisMonday && dow === 1 && i === 1,
        exempted: false,
        hasHomework: i % 2 === 0,
        hasSessionContent: true
      })
    })
  }
  return out
}

const HW_TEXT: Record<string, string[]> = {
  MATHS: [
    '<p>Exercices <b>34, 35 et 37 p. 112</b> (fonctions dérivées).</p><p>Bien justifier chaque étape.</p>',
    '<p>Contrôle sur le <b>chapitre 3 : second degré</b>. Revoir le cours et la fiche méthode.</p>'
  ],
  FRANC: [
    '<p>Lire le <i>chapitre 4</i> de <i>La Princesse de Clèves</i> et relever trois procédés d’écriture.</p>',
    '<p>Commentaire à rédiger : introduction + premier axe.</p>'
  ],
  AGL1: ['<p>Learn the vocabulary list (unit 3) and prepare a 2-minute oral on your favourite series.</p>'],
  HIGEO: ['<p>Faire la fiche de révision sur la <b>Révolution française</b> (1789-1799). Interrogation écrite.</p>'],
  PHYCH: ['<p>Terminer le compte rendu du TP n°3. Rendu sur EcoleDirecte.</p>'],
  SVT: ['<p>Schéma de la mitose à apprendre, voir <a href="https://fr.wikipedia.org/wiki/Mitose">cette page</a>.</p>'],
  ESP2: ['<p>Ejercicios 2 y 3 p. 45. Apprendre la conjugaison du prétérit.</p>'],
  SES: ['<p>Lire le dossier documentaire p. 60-63, répondre aux questions 1 à 4.</p>'],
  ENSSC: ['<p>Préparer l’exposé en groupe sur l’énergie solaire.</p>']
}

function buildHomework(): { list: HomeworkSummary[]; days: Record<string, DayEntry[]> } {
  const list: HomeworkSummary[] = []
  const days: Record<string, DayEntry[]> = {}
  const today = new Date()
  let id = 9000
  for (let i = 0; i <= 13; i++) {
    const d = addDays(today, i)
    const dow = (d.getDay() + 6) % 7
    const slots = WEEK[dow]
    if (!slots) continue
    const date = ymd(d)
    const seen = new Set<string>()
    slots.forEach(([subject, code, , , , teacher], j) => {
      if (seen.has(code) || !HW_TEXT[code] || (i + j) % 3 === 2) return
      seen.add(code)
      const texts = HW_TEXT[code]!
      const isTest = (code === 'MATHS' && i >= 3 && i <= 6) || (code === 'HIGEO' && i > 6 && i < 11)
      const html = isTest && texts[1] ? texts[1] : texts[0]!
      const h: HomeworkSummary = {
        id: id++,
        date,
        subject,
        subjectCode: code,
        givenOn: ymd(addDays(today, -((i + j) % 5) - 1)),
        done: i === 1 && j === 0,
        isTest,
        onlineSubmission: code === 'PHYCH',
        hasDocuments: code === 'SVT' || code === 'FRANC'
      }
      list.push(h)
      days[date] = [
        ...(days[date] ?? []),
        {
          date,
          subject,
          subjectCode: code,
          teacher,
          isTest,
          homework: {
            id: h.id,
            html,
            givenOn: h.givenOn,
            done: h.done,
            onlineSubmission: h.onlineSubmission,
            attachments: h.hasDocuments ? [{ id: h.id, name: code === 'SVT' ? 'schema-mitose.pdf' : 'extrait-chapitre4.docx', type: 'FICHIER_CDT', size: 248_000 }] : []
          },
          session: { html: '<p>Correction des exercices, début du nouveau chapitre.</p>', attachments: [] }
        }
      ]
    })
  }
  return { list, days }
}

function buildGrades(): GradesData {
  const subjects: Array<[string, string, string, number]> = [
    ['Mathématiques', 'MATHS', 'M. Bernard', 4],
    ['Français', 'FRANC', 'Mme Leroy', 4],
    ['Anglais LV1', 'AGL1', 'Mme Smith', 3],
    ['Espagnol LV2', 'ESP2', 'Mme Garcia', 2],
    ['Histoire-Géographie', 'HIGEO', 'M. Petit', 3],
    ['Physique-Chimie', 'PHYCH', 'Mme Durand', 3],
    ['SVT', 'SVT', 'M. Garnier', 3],
    ['SES', 'SES', 'Mme Fournier', 2],
    ['EPS', 'EPS', 'M. Roux', 1]
  ]
  const titles = ['Interrogation écrite', 'Devoir maison', 'Contrôle', 'Exposé oral', 'Évaluation de fin de chapitre']
  const values = [14.5, 11, 17, 8.5, 15, 12.5, 18, 9, 13, 16.5, 10.5, 19, 7, 14, 12, 15.5]
  const grades: Grade[] = []
  let k = 0
  const today = new Date()
  subjects.forEach(([subject, code], si) => {
    const n = 2 + (si % 3)
    for (let i = 0; i < n; i++) {
      const v = values[k++ % values.length]!
      const outOf = i === 1 && si % 4 === 0 ? 10 : 20
      const date = ymd(addDays(today, -(3 + ((si * 7 + i * 9) % 30))))
      grades.push({
        id: `g${si}-${i}`,
        title: titles[(si + i) % titles.length]!,
        subject,
        subjectCode: code,
        period: 'A001',
        type: (si + i) % 2 ? 'DEVOIR SUR TABLE' : 'INTERROGATION',
        date,
        enteredOn: si === 0 && i === n - 1 ? ymd(addDays(today, -1)) : date,
        value: outOf === 10 ? v / 2 : v,
        raw: String(outOf === 10 ? v / 2 : v).replace('.', ','),
        outOf,
        coef: i === 2 ? 2 : 1,
        classAvg: 11.8,
        classMin: 4,
        classMax: outOf === 10 ? 9.5 : 19,
        notSignificant: false
      })
    }
  })
  const year = today.getMonth() >= 7 ? today.getFullYear() : today.getFullYear() - 1
  return {
    averagesPublished: false,
    grades,
    periods: [
      { code: 'A001', name: '1er trimestre', start: `${year}-09-01`, end: `${year}-11-30`, closed: false, annual: false, generalAverage: null, classGeneralAverage: 12.1, subjects: subjects.map(([name, code, t, coef]) => ({ code, name, teachers: [t], coef, average: null, classAverage: 11.8, min: 6, max: 17.5 })) },
      { code: 'A002', name: '2e trimestre', start: `${year}-12-01`, end: `${year + 1}-03-10`, closed: false, annual: false, generalAverage: null, classGeneralAverage: null, subjects: [] },
      { code: 'A003', name: '3e trimestre', start: `${year + 1}-03-11`, end: `${year + 1}-07-05`, closed: false, annual: false, generalAverage: null, classGeneralAverage: null, subjects: [] }
    ]
  }
}

function buildMessages(): Record<MessageFolder, MessageDetail[]> {
  const now = new Date()
  const at = (days: number, h: string): string => `${ymd(addDays(now, -days))}T${h}`
  const sender = (name: string, id: number): MessageDetail['sender'] => ({ id, type: 'P', name, raw: { id, type: 'P', nom: name } })
  const received: MessageDetail[] = [
    { id: 501, folder: 'received', subject: 'Sortie au musée jeudi prochain', date: at(0, '09:12:00'), read: false, from: 'M. Petit', to: ['Classe 1re G3'], hasFiles: true, html: '<p>Bonjour à tous,</p><p>La sortie au musée des Beaux-Arts aura lieu <b>jeudi prochain</b>. Rendez-vous à 8h devant le lycée. Pensez à rapporter l’autorisation signée.</p><p>Bonne journée,<br>M. Petit</p>', canReply: true, sender: sender('M. Petit', 501), attachments: [{ id: 1, name: 'autorisation-sortie.pdf', type: 'PIECE_JOINTE', size: 120_000 }] },
    { id: 502, folder: 'received', subject: 'TP de physique : consignes du compte rendu', date: at(1, '18:40:00'), read: false, from: 'Mme Durand', to: ['Classe 1re G3'], hasFiles: false, html: '<p>Le compte rendu doit contenir : le protocole, les mesures, un graphique et une conclusion.</p>', canReply: true, sender: sender('Mme Durand', 502), attachments: [] },
    { id: 503, folder: 'received', subject: 'Réunion parents-professeurs', date: at(3, '12:05:00'), read: true, from: 'Vie scolaire', to: [], hasFiles: false, html: '<p>Les réunions parents-professeurs auront lieu le mois prochain.</p>', canReply: true, sender: sender('Vie scolaire', 503), attachments: [] },
    { id: 504, folder: 'received', subject: 'Correction du devoir maison', date: at(5, '20:15:00'), read: true, from: 'M. Bernard', to: [], hasFiles: true, html: '<p>Voici la correction du DM n°2.</p>', canReply: true, sender: sender('M. Bernard', 504), attachments: [{ id: 2, name: 'correction-DM2.pdf', type: 'PIECE_JOINTE', size: 340_000 }] },
    { id: 505, folder: 'received', subject: 'Club théâtre : inscriptions ouvertes', date: at(9, '10:00:00'), read: true, from: 'Mme Leroy', to: [], hasFiles: false, html: '<p>Les inscriptions au club théâtre sont ouvertes jusqu’à vendredi.</p>', canReply: true, sender: sender('Mme Leroy', 505), attachments: [] },
    { id: 506, folder: 'received', subject: 'Vocabulary list – unit 3', date: at(12, '16:30:00'), read: true, from: 'Mme Smith', to: [], hasFiles: true, html: '<p>Here is the vocabulary list for unit 3.</p>', canReply: true, sender: sender('Mme Smith', 506), attachments: [{ id: 3, name: 'unit3-vocabulary.docx', type: 'PIECE_JOINTE', size: 45_000 }] }
  ]
  const sent: MessageDetail[] = [
    { id: 601, folder: 'sent', subject: 'Question sur l’exercice 37', date: at(2, '19:02:00'), read: true, from: 'Alex Martin', to: ['M. Bernard'], hasFiles: false, html: '<p>Bonjour Monsieur, je ne comprends pas la question b) de l’exercice 37. Merci !</p>', attachments: [], canReply: false }
  ]
  return { received, sent, archived: [] }
}

const schoolLife: SchoolLifeEvent[] = [
  { id: 'r1', kind: 'retard', date: ymd(addDays(new Date(), -4)), label: '5 minutes', when: '', reason: 'Transport', justified: true, comment: '' },
  { id: 'a1', kind: 'absence', date: ymd(addDays(new Date(), -16)), label: '1 demi-journée', when: '', reason: 'Rendez-vous médical', justified: true, comment: '' },
  { id: 'e1', kind: 'encouragement', date: ymd(addDays(new Date(), -20)), label: 'Félicitations', when: '', reason: 'Excellent exposé en SES', justified: null, comment: '' }
]

/** Faux site de prof (format didrit.fr) : séances récentes, une interro à venir, les chapitres. */
function buildTeacherSite(level: 'premiere' | 'terminale' = 'premiere', maths = false): TeacherSiteData {
  const today = new Date()
  const back = (n: number): string => ymd(addDays(today, -n))
  const pdf = (n: number, kind: 'C' | 'T'): string => `https://didrit.fr/Files/Other/Cours/1NSI_${kind}${String(n).padStart(2, '0')}.pdf`
  const ch = (n: number, title: string) => ({
    number: n,
    title,
    links: [
      { label: 'Cours', url: pdf(n, 'C') },
      { label: 'TP', url: pdf(n, 'T') }
    ]
  })
  const line = (date: string, text: string, kind: 'cours' | 'exercices' | 'interro' | 'info', links: Array<{ label: string; url: string }> = []) => ({
    id: `${date}:${text.length}${kind}`,
    text,
    kind,
    links
  })
  const d1 = back(1)
  const d2 = back(6)
  const d3 = back(8)
  if (maths) {
    return {
      url: 'https://didrit.fr/Maths_T.htm',
      label: 'Maths spé',
      title: 'Terminale Spécialité Maths 2026/27',
      teacher: 'M. Didrit',
      subject: 'Mathématiques',
      schedule: ['Lundi : 15h30 - 17h20', 'Jeudi : 10h15 - 12h05', 'Vendredi : 08h10 - 10h00'],
      classDays: [1, 4, 5],
      sessions: [
        {
          date: d1,
          hash: 'm1',
          nextClass: ymd(addDays(today, 2)),
          lines: [
            line(d1, 'Cours Ch.3 - Continuité, dérivabilité et convexité', 'cours'),
            { ...line(d1, '-> Finir Ch.3 Ex. n° 12, 15 p 98 pour J. ' + ymd(addDays(today, 2)).slice(8, 10) + '/' + ymd(addDays(today, 2)).slice(5, 7), 'exercices'), due: ymd(addDays(today, 2)) }
          ]
        }
      ],
      tests: [{ id: 'mt1', date: ymd(addDays(today, 5)), title: 'Devoir - 2h', topic: 'Suites et limites', links: [] }],
      chapters: [ch(1, 'Suites'), ch(2, 'Limites de fonctions'), ch(3, 'Continuité')]
    }
  }
  return {
    url: level === 'terminale' ? 'https://didrit.fr/NSI_T.htm' : 'https://didrit.fr/NSI_1.htm',
    label: 'NSI',
    title: level === 'terminale' ? 'Terminale Spé. N.S.I. 2026/27' : 'Première Spé. N.S.I. 2026/27',
    teacher: 'M. Didrit',
    subject: 'NSI',
    schedule: ['Lundi : 10h15 - 12h05', 'Mercredi : 10h15 - 12h05'],
    classDays: [1, 3],
    sessions: [
      {
        date: d1,
        hash: 'a',
        nextClass: ymd(addDays(today, 1)),
        lines: [
          line(d1, 'Ch.5 TP Ex. n° 5, 6, 7', 'exercices'),
          line(d1, 'Cours Ch.6 - CSS : cours, TP et fichiers', 'cours', [
            { label: 'cours', url: pdf(6, 'C') },
            { label: 'TP', url: pdf(6, 'T') }
          ]),
          line(d1, 'Cours Ch.6 - 1°) Langage CSS', 'cours'),
          line(d1, 'Cours Ch.6 - 2°) Sélecteurs', 'cours'),
          line(d1, 'Ch.6 TP Ex. n°1, 2', 'exercices'),
          line(d1, 'Lancement des miniprojets de site-web HTML/CSS : Consignes', 'info', [
            { label: 'Consignes', url: 'https://didrit.fr/Files/Other/Cours/1NSI_Projet_1.pdf' }
          ])
        ]
      },
      {
        date: d2,
        hash: 'b',
        nextClass: d1,
        lines: [
          line(d2, 'Cours Ch.5 - HTML : cours et TP', 'cours', [
            { label: 'cours', url: pdf(5, 'C') },
            { label: 'TP', url: pdf(5, 'T') }
          ]),
          line(d2, 'Cours Ch.5 - 1°) Langage HTML', 'cours'),
          line(d2, 'Ch.5 TP Ex. n° 1, 2, 3, 4', 'exercices')
        ]
      },
      {
        date: d3,
        hash: 'c',
        nextClass: d2,
        lines: [line(d3, 'Cours Ch.4 - 2°) Unicode', 'cours'), line(d3, 'Ch.4 TP Ex. n° 1, 2, 3, 4, 5, 6, 7, 9', 'exercices')]
      },
      {
        date: back(17),
        hash: 'd',
        nextClass: back(15),
        lines: [
          line(back(17), 'Entrainement Concours Castor 2015', 'info', [{ label: 'Castor 2015', url: 'https://castor-informatique.fr/' }]),
          line(back(17), 'Interrogation - 1h - Histogramme', 'interro', [
            { label: 'Interrogation', url: 'https://didrit.fr/Files/Other/Devoirs/2026_1NSI_I01.pdf' },
            { label: 'Histogramme', url: 'https://didrit.fr/Files/Image/Histogra/2026_1NSI_I01.gif' }
          ])
        ]
      },
      {
        date: back(19),
        hash: 'e',
        lines: [line(back(19), '<< Journée de cohésion des 1ères >>', 'info')]
      }
    ],
    tests: [
      { id: 't2', date: ymd(addDays(today, 2)), title: 'Interrogation - 1h', topic: 'Booléens et ASCII', links: [] },
      {
        id: 't1',
        date: back(17),
        title: 'Interrogation - 1h',
        topic: 'Numération et octets',
        links: [{ label: 'Interrogation', url: 'https://didrit.fr/Files/Other/Devoirs/2026_1NSI_I01.pdf' }]
      }
    ],
    chapters: [ch(1, 'Numération'), ch(2, 'Octets'), ch(3, 'Booléens'), ch(4, 'ASCII'), ch(5, 'HTML'), ch(6, 'CSS'), ch(7, 'Python - Variables')]
  }
}

/** Fenêtre de choix de fichiers (démo). */
function pickDemoFiles(): Promise<Array<{ name: string; mime: string; bytes: Uint8Array }>> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.addEventListener('change', () => {
      void Promise.all([...(input.files ?? [])].map(async (f) => ({ name: f.name, mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }))).then(resolve)
    })
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}

export function createMockApi(): EdApi {
  const listeners = new Map<string, Set<(p: unknown) => void>>()
  const emit = (event: string, payload: unknown): void => listeners.get(event)?.forEach((cb) => cb(payload))
  const store = new Map<string, Fetched<unknown>>()
  const hw = buildHomework()
  const grades = buildGrades()
  const messages = buildMessages()
  const startParams = new URLSearchParams(location.search)
  const params0 = startParams
  // ?login : écran de connexion ; ?qcm : question de sécurité.
  let auth: AuthStatus = startParams.has('qcm')
    ? { state: 'needs-2fa', question: 'Quelle est votre date de naissance ?', choices: ['12/03/2009', '07/11/2009', '23/01/2010', '17/07/2010', '02/05/2010', '30/09/2010', '14/02/2011', '08/12/2011'] }
    : startParams.has('login')
      ? { state: 'logged-out' }
      : { state: 'logged-in', account }
  let settings: Settings = {
    syncMinutes: 20,
    notify: { homework: true, tests: true, grades: true, showGradeValue: true, messages: true, timetable: true, eveningReminder: true, teacherSite: true, sharedExpiry: true },
    reminderHour: 18,
    revision: { enabled: true, days: [3, 1] },
    launchAtStartup: false,
    closeToTray: true,
    theme: 'system',
    subjectHues: {},
    ai: {
      provider: params0.has('gemini') ? 'gemini' : params0.has('claude') ? 'claude' : 'local',
      model: 'claude-opus-5-5',
      geminiModel: 'gemini-3.8-flash',
      localModel: 'gemma4:e4b'
    },
    mini: { visible: false },
    teacherSite: { enabled: true, auto: true, urls: [] }
  }
  let tasks: PersonalTask[] = [
    { id: 't1', title: 'Acheter une calculatrice graphique', date: ymd(addDays(new Date(), 2)), subject: 'Mathématiques', done: false, createdAt: Date.now() },
    { id: 't2', title: 'Rendre le livre au CDI', done: false, createdAt: Date.now() }
  ]
  const params = new URLSearchParams(location.search)
  const aiConfigured = params.has('ia')
  const aiKeys = { claude: aiConfigured, gemini: aiConfigured }
  const ollamaRunning = !params.has('noollama')
  let localModels: Array<{ name: string; size: number }> = aiConfigured ? [{ name: 'gemma4:e4b', size: 7.2e9 }] : []
  const localStatus = () => ({ running: ollamaRunning, version: '0.20.1', models: localModels })
  const aiStatus = () => {
    const local = localStatus()
    const provider = settings.ai.provider
    const ready = provider === 'local' ? local.running && local.models.some((m) => m.name === settings.ai.localModel) : aiKeys[provider]
    return {
      provider,
      configured: ready,
      model: settings.ai.model,
      geminiModel: settings.ai.geminiModel,
      localModel: settings.ai.localModel,
      keys: { ...aiKeys },
      // `?nocloud` : Sacado Cloud désactivé, la clé reste sur l'appareil.
      keysShared: !params0.has('nocloud'),
      local
    }
  }
  // Fiches au format en blocs (un exemple par type de révision), une fiche de l'ancien format à
  // plan fixe et une fiche Markdown, pour vérifier que tout s'affiche.
  const docs: RevisionDoc[] = [
    {
      id: 'demo-maths',
      kind: 'fiche',
      title: 'Fiche : Le second degré',
      subject: 'Mathématiques',
      subjectCode: 'MATHS',
      topic: 'Le second degré',
      testDate: ymd(addDays(new Date(), 2)),
      createdAt: Date.now() - 2 * 3_600_000,
      model: 'gemini-3.8-flash',
      sources: ['Cours'],
      fiche: DEMO_MATHS
    },
    {
      id: 'demo-lecture',
      kind: 'fiche',
      title: 'Fiche : Demain, dès l’aube (lecture linéaire)',
      subject: 'Français',
      subjectCode: 'FRANC',
      topic: 'Demain, dès l’aube (lecture linéaire)',
      testDate: ymd(addDays(new Date(), 3)),
      createdAt: Date.now() - 3 * 3_600_000,
      model: 'gemini-3.8-flash',
      sources: ['Cours'],
      fiche: DEMO_LECTURE
    },
    {
      id: 'demo-histoire',
      kind: 'fiche',
      title: 'Fiche : La Révolution française',
      subject: 'Histoire-Géographie',
      subjectCode: 'HIGEO',
      topic: 'La Révolution française',
      testDate: ymd(addDays(new Date(), 4)),
      createdAt: Date.now() - 4 * 3_600_000,
      model: 'gemini-3.8-flash',
      sources: ['Cours'],
      fiche: DEMO_HISTOIRE
    },
    {
      id: 'demo-poeme',
      kind: 'fiche',
      title: 'Fiche : Poème à réciter',
      subject: 'Français',
      subjectCode: 'FRANC',
      topic: 'Poème à réciter',
      testDate: ymd(addDays(new Date(), 5)),
      createdAt: Date.now() - 5 * 3_600_000,
      model: 'gemini-3.8-flash',
      sources: ['Cours'],
      fiche: DEMO_POEME
    },
    {
      id: 'demo-anglais',
      kind: 'fiche',
      title: 'Fiche : Unit 3 : achievements',
      subject: 'Anglais',
      subjectCode: 'AGL1',
      topic: 'Unit 3 : achievements',
      testDate: ymd(addDays(new Date(), 6)),
      createdAt: Date.now() - 6 * 3_600_000,
      model: 'gemini-3.8-flash',
      sources: ['Cours'],
      fiche: DEMO_ANGLAIS
    },
    {
      id: 'demo-nsi',
      kind: 'fiche',
      title: 'Fiche : Recherche dichotomique',
      subject: 'NSI',
      subjectCode: 'NSI',
      topic: 'Recherche dichotomique',
      testDate: ymd(addDays(new Date(), 7)),
      createdAt: Date.now() - 7 * 3_600_000,
      model: 'gemini-3.8-flash',
      sources: ['Cours'],
      fiche: DEMO_NSI
    },

    {
      id: 'demo-blocs',
      kind: 'fiche',
      title: 'Fiche : Le second degré (format 0.7)',
      subject: 'Mathématiques',
      subjectCode: 'MATHS',
      topic: 'Le second degré (format 0.7)',
      testDate: ymd(addDays(new Date(), 6)),
      createdAt: Date.now() - 86_400_000,
      model: 'gemini-3.8-flash',
      sources: ['Consigne du contrôle', 'Cours du jeudi 8 octobre', 'fiche-methode-second-degre.pdf'],
      fiche: DEMO_FICHE_BLOCKS
    },
    {
      id: 'demo-ancienne',
      kind: 'fiche',
      title: 'Fiche : Le second degré (ancien format)',
      subject: 'Mathématiques',
      subjectCode: 'MATHS',
      topic: 'Le second degré',
      createdAt: Date.now() - 3 * 86_400_000,
      model: 'gemini-3.8-flash',
      sources: ['Cours du jeudi 8 octobre'],
      markdown: DEMO_FICHE
    }
  ]

  // Sacado Cloud simulé : activé par défaut ; ?nocloud = désactivé par l'élève.
  let library: { enabled: boolean; optedOut?: boolean; lastSync?: number } = params0.has('nocloud')
    ? { enabled: false, optedOut: true }
    : { enabled: true, lastSync: Date.now() - 6 * 60_000 }
  const libraryStatus = (): LibraryStatus => {
    const count = docs.filter((d) => d.kind !== 'chat').length
    return { enabled: library.enabled, optedOut: library.optedOut, syncing: false, count, saved: library.enabled ? count : undefined, lastSync: library.lastSync }
  }

  // Onglet Cloud simulé : quelques dossiers, un dossier partagé par toi, un autre partagé par Inès.
  type MockNode = DriveNode & { doc?: RevisionDoc; bytes?: Uint8Array; text?: string; acct: 'moi' | 'ines'; members?: string[] }
  let pseudo = account.prenom
  const mk = (n: Partial<MockNode> & Pick<MockNode, 'id' | 'kind' | 'name'>): MockNode => ({
    parentId: null,
    mime: '',
    size: 0,
    createdAt: Date.now() - 5 * 86_400_000,
    updatedAt: Date.now() - 5 * 86_400_000,
    author: pseudo,
    owner: pseudo,
    mine: true,
    ownedByMe: true,
    acct: 'moi',
    ...n
  })
  const ines = { author: 'Inès', owner: 'Inès', mine: false, ownedByMe: false, acct: 'ines' as const }
  const TP = ['def dicho(t, x):', '    a, b = 0, len(t) - 1', '    while a <= b:', '        m = (a + b) // 2', '        if t[m] == x:', '            return m', '        if t[m] < x:', '            a = m + 1', '        else:', '            b = m - 1', '    return -1'].join('\n')
  const driveNodes: MockNode[] = [
    mk({ id: 'n-maths', kind: 'folder', name: 'Maths' }),
    mk({ id: 'n-nsi', kind: 'folder', name: 'NSI', shared: { code: 'K7P3QX', members: 3 }, members: ['Léa', 'Hugo'] }),
    mk({ id: 'n-perso', kind: 'folder', name: 'Perso' }),
    mk({ id: 'n-suites', kind: 'file', parentId: 'n-maths', name: 'Cours - les suites.pdf', mime: 'application/pdf', size: 412_000 }),
    mk({ id: 'n-photo', kind: 'file', parentId: 'n-maths', name: 'Tableau du 12 nov.jpg', mime: 'image/jpeg', size: 1_830_000 }),
    mk({ id: 'n-chap', kind: 'folder', parentId: 'n-maths', name: 'Chapitre 4' }),
    mk({ id: 'n-tp', kind: 'file', parentId: 'n-nsi', name: 'tp-dichotomie.py', mime: 'text/x-python', size: 1_200, text: TP }),
    mk({ id: 'n-nsi-fiche', kind: 'revision', parentId: 'n-nsi', name: 'Fiche : Recherche dichotomique', mime: 'revision/fiche', subject: 'NSI', size: 9_000, author: 'Léa', mine: false }),
    mk({ id: 'n-gm', kind: 'folder', name: 'Groupe maths', ...ines, shared: { code: 'M4TH2S', members: 5 } }),
    mk({ id: 'n-gm-fiche', kind: 'revision', parentId: 'n-gm', name: 'Fiche : Les suites', mime: 'revision/fiche', subject: 'Mathématiques', size: 12_000, ...ines }),
    mk({ id: 'n-gm-pdf', kind: 'file', parentId: 'n-gm', name: 'Annales suites.pdf', mime: 'application/pdf', size: 820_000, ...ines })
  ]
  const joined = new Set(['n-gm'])
  const DRIVE_QUOTA = 20 * 1024 * 1024
  const driveUsed = (): number => driveNodes.filter((n) => n.acct === 'moi').reduce((a, n) => a + n.size, 0)
  const pub = (n: MockNode): DriveNode => {
    const { doc: _d, bytes: _b, text: _t, acct: _a, members: _m, ...rest } = n
    return { ...rest, author: n.mine ? pseudo : n.author, owner: n.ownedByMe ? pseudo : n.owner }
  }
  const nodeById = (id: string): MockNode => {
    const n = driveNodes.find((x) => x.id === id)
    if (!n) throw new Error('Ce dossier ou ce fichier n’existe plus.')
    return n
  }
  const pathOf = (id: string): Array<{ id: string; name: string }> => {
    const out: Array<{ id: string; name: string }> = []
    let cur: MockNode | undefined = driveNodes.find((x) => x.id === id)
    while (cur) {
      if (cur.kind === 'folder') out.unshift({ id: cur.id, name: cur.name })
      if (!cur.ownedByMe && joined.has(cur.id)) break
      const parent: string | null = cur.parentId
      cur = parent ? driveNodes.find((x) => x.id === parent) : undefined
    }
    return out
  }
  const sortNodes = (list: MockNode[]): MockNode[] =>
    [...list].sort((a, b) => (a.kind === 'folder' ? 0 : 1) - (b.kind === 'folder' ? 0 : 1) || a.name.localeCompare(b.name, 'fr'))
  const subtree = (id: string): string[] => [id, ...driveNodes.filter((n) => n.parentId === id).flatMap((n) => subtree(n.id))]
  /** Un vrai PDF pour la démo (la fiche de maths mise en page par Sacado). */
  const demoPdf = async (): Promise<Uint8Array> => (await import('./lib/fichePdf')).fichePdf(docs[0]!)
  const demoImage = async (): Promise<Uint8Array> => {
    const c = document.createElement('canvas')
    c.width = 900
    c.height = 600
    const g = c.getContext('2d')!
    g.fillStyle = '#1f3b2c'
    g.fillRect(0, 0, 900, 600)
    g.fillStyle = '#f4f1e8'
    g.font = '40px serif'
    g.fillText('u(n+1) = q × u(n)', 80, 160)
    g.fillText('S = u0 (1 − q^(n+1)) / (1 − q)', 80, 260)
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85))
    return new Uint8Array(await blob.arrayBuffer())
  }

  // Partage simulé (dossiers, codes) : ?partage pour avoir déjà un pseudo et deux dossiers.
  const DAY = 86_400_000
  let profile: CloudProfile | null = params0.has('partage') ? { id: 'moi', pseudo: account.prenom } : null
  const cloudFolders: Array<CloudFolder & { memberNames: string[] }> = params0.has('partage')
    ? [
        { id: 'f-nsi', name: '1re NSI', code: 'K7P3QX', owner: true, members: 3, items: 0, createdAt: Date.now() - 9 * DAY, memberNames: ['Ewan', 'Léa', 'Hugo'] },
        { id: 'f-maths', name: 'Groupe maths', code: 'M4TH2S', owner: false, members: 5, items: 0, createdAt: Date.now() - 20 * DAY, memberNames: ['Inès', 'Ewan', 'Tom', 'Léa', 'Noé'] }
      ]
    : []
  const cloudItems: Array<CloudItem & { doc: RevisionDoc; hash: string }> = []
  if (params0.has('partage')) {
    const theirs: RevisionDoc = { ...docs[0]!, id: 'c-1', title: 'Fiche : Les suites', topic: 'Les suites numériques', fiche: DEMO_FICHE_BLOCKS, markdown: undefined }
    cloudItems.push({
      id: 'c-1', folderId: 'f-maths', kind: 'fiche', title: theirs.title, subject: 'Mathématiques', subjectCode: 'MATHS', topic: theirs.topic,
      author: 'Inès', mine: false, createdAt: Date.now() - 6 * DAY, expiresAt: Date.now() + 20 * 3_600_000, folderName: 'Groupe maths', doc: theirs, hash: 'x'
    })
  }
  const contentHash = (d: RevisionDoc): string => JSON.stringify([d.kind, d.fiche, d.markdown, d.quiz, d.flashcards])
  const folderOut = (f: (typeof cloudFolders)[number]): CloudFolder => {
    const { memberNames: _m, ...rest } = f
    return { ...rest, items: cloudItems.filter((i) => i.folderId === f.id && i.expiresAt > Date.now()).length }
  }
  const itemOut = (i: (typeof cloudItems)[number]): CloudItem => {
    const { doc: _d, hash: _h, ...rest } = i
    return rest
  }
  const needProfile = (): CloudProfile => {
    if (!profile) profile = { id: 'moi', pseudo: account.prenom }
    return profile
  }
  const randomCode = (): string => Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('')

  const streamText = async (jobId: string, text: string): Promise<void> => {
    for (const chunk of text.match(/[\s\S]{1,24}/g) ?? []) {
      emit('ai-stream', { jobId, delta: chunk })
      await wait(null, 25)
    }
  }
  let sync: SyncStatus = { running: false, lastSync: Date.now() - 4 * 60_000 }

  const wait = <T,>(v: T, ms = 250): Promise<T> => new Promise((r) => setTimeout(() => r(v), ms))
  const fetched = async <T,>(key: string, data: T): Promise<Fetched<T>> => {
    const r = { data, updatedAt: Date.now(), stale: false }
    store.set(key, r)
    return wait(r)
  }

  const platform = (params.get('platform') as PlatformKind | null) ?? 'desktop'
  // ?terminale : élève de Terminale avec M. Didrit en NSI et en maths (deux onglets) ; ?autrelycee : pas concerné.
  const terminale = params.has('terminale')
  const otherSchool = params.has('autrelycee')
  const teacherSites: TeacherSiteData[] = otherSchool
    ? []
    : terminale
      ? [buildTeacherSite('terminale'), buildTeacherSite('terminale', true)]
      : [buildTeacherSite()]
  const detection = (): SiteDetection => ({
    checkedAt: Date.now(),
    school: !otherSchool,
    schoolName: otherSchool ? 'LYCEE DE DEMONSTRATION' : 'LA SALLE PASSY BUZENVAL',
    className: terminale ? 'TG2' : '1ERE G3',
    level: terminale ? 'terminale' : 'premiere',
    subjects: otherSchool ? [] : terminale ? ['NSI', 'Mathématiques'] : ['NSI'],
    sources: otherSchool ? [] : ['emploi du temps', 'notes'],
    pages: teacherSites.map((t) => ({ url: t.url, label: t.title, subject: t.subject, level: terminale ? 'terminale' : 'premiere' })),
    reason: otherSchool ? 'Ce site ne concerne que les élèves de La Salle Passy Buzenval qui ont M. Didrit.' : undefined
  })
  store.set(CacheKeys.siteDetection, { data: detection(), updatedAt: Date.now(), stale: false })

  return {
    platform,
    auth: {
      status: () => wait(auth, 50),
      login: async (u, p) => {
        await wait(null, 600)
        if (p === 'qcm') {
          auth = { state: 'needs-2fa', question: 'Quelle est votre date de naissance ?', choices: ['12/03/2009', '07/11/2009', '23/01/2010', '17/07/2010', '02/05/2010', '30/09/2010', '14/02/2011', '08/12/2011'] }
        } else if (!u || p.length < 3) {
          auth = { state: 'logged-out', savedUsername: u, error: 'Identifiant ou mot de passe incorrect.' }
        } else auth = { state: 'logged-in', account }
        return auth
      },
      answer: async () => {
        auth = { state: 'logged-in', account }
        return wait(auth, 500)
      },
      cancel: async () => (auth = { state: 'logged-out' }),
      logout: async () => {
        auth = { state: 'logged-out', savedUsername: account.identifiant }
        emit('auth-changed', auth)
        return auth
      }
    },
    // Aperçu de l'écran de connexion Pronote (le vrai compte de démonstration est dans src/core/pronote/demo.ts).
    pronote: {
      search: async (q) =>
        wait(
          [
            { name: `Lycée ${q}`, url: 'https://0920000a.index-education.net/pronote', city: 'Rueil-Malmaison', postalCode: '92500', distance: 850 },
            { name: 'Collège Jules Verne', url: 'https://0921590d.index-education.net/pronote', city: 'Rueil-Malmaison', distance: 1_900 }
          ],
          500
        ),
      nearby: async () => wait([{ name: 'Collège Jules Verne', url: 'https://0921590d.index-education.net/pronote', distance: 839 }], 500),
      check: async (url) => wait({ url, name: 'Lycée de test', version: '2026.2.8', ent: url.includes('0921590d'), students: true }, 300),
      login: async (req) => {
        await wait(null, 600)
        if (req.method === 'credentials' && req.password === 'pin') {
          auth = { state: 'needs-security', pin: true, deviceName: true, defaultDeviceName: 'Sacado (navigateur)' }
        } else if (req.method === 'credentials' && req.password.length < 3) {
          auth = { state: 'logged-out', provider: 'pronote', error: 'Identifiant ou mot de passe incorrect.' }
        } else auth = { state: 'logged-in', account: { ...account, provider: 'pronote', demo: req.method === 'demo' || undefined } }
        return auth
      },
      security: async (a) => {
        auth = a.pin === '0000' ? { state: 'needs-security', pin: true, deviceName: true, defaultDeviceName: 'Sacado (navigateur)', error: 'Code PIN incorrect.' } : { state: 'logged-in', account: { ...account, provider: 'pronote' } }
        return wait(auth, 400)
      }
    },
    data: {
      homework: () => fetched(CacheKeys.homework, hw.list),
      homeworkDay: (date) => fetched(CacheKeys.day(date), hw.days[date] ?? []),
      setHomeworkDone: async (id, done) => {
        const h = hw.list.find((x) => x.id === id)
        if (h) h.done = done
        await wait(null, 200)
      },
      timetable: (from, to) => fetched(CacheKeys.timetable(from, to), lessonsBetween(from, to)),
      grades: () => fetched(CacheKeys.grades, grades),
      messages: (folder) =>
        fetched(
          CacheKeys.messages(folder),
          messages[folder].map(({ html: _h, attachments: _a, ...m }) => m as MessageSummary)
        ),
      message: async (id, folder) => {
        const m = messages[folder].find((x) => x.id === id)
        if (!m) throw new Error('Message introuvable')
        m.read = true
        return wait({ ...m })
      },
      contacts: async () =>
        wait([
          { id: 1, type: 'P', name: 'M. Bernard', subject: 'Mathématiques', isPP: true, raw: {} },
          { id: 2, type: 'P', name: 'Mme Leroy', subject: 'Français', raw: {} },
          { id: 3, type: 'P', name: 'Mme Smith', subject: 'Anglais LV1', raw: {} },
          { id: 4, type: 'P', name: 'M. Petit', subject: 'Histoire-Géographie', raw: {} },
          { id: 9, type: 'A', name: 'Vie scolaire', subject: 'CPE', raw: {} }
        ]),
      sendMessage: async () => {
        await wait(null, 700)
      },
      schoolLife: () => fetched(CacheKeys.schoolLife, schoolLife),
      teacherSites: async () => fetched(CacheKeys.teacherSite, settings.teacherSite.enabled ? teacherSites : []),
      detectTeacherSites: async () => wait(detection(), 800),
      photo: async () => null,
      download: async (file) => wait(`C:\\Users\\demo\\Downloads\\${file.name}`, 700)
    },
    cache: {
      get: async <T,>(key: string) => (store.get(key) as Fetched<T> | undefined) ?? null,
      keys: async (prefix: string) => [...store.keys()].filter((k) => k.startsWith(prefix))
    },
    tasks: {
      list: async () => tasks,
      save: async (t) => {
        tasks = [...tasks.filter((x) => x.id !== t.id), t]
        emit('data-changed', 'tasks')
        return tasks
      },
      remove: async (id) => {
        tasks = tasks.filter((x) => x.id !== id)
        emit('data-changed', 'tasks')
        return tasks
      }
    },
    ai: {
      status: async () => aiStatus(),
      setKey: async (provider, key) => {
        await wait(null, 600)
        // Démo : une clé contenant « bidon » est refusée, comme le ferait Google ou Anthropic.
        if (/bidon/i.test(key)) {
          throw new Error(
            provider === 'gemini'
              ? 'Ta clé API Gemini a été refusée par Google. Vérifie qu’elle est copiée en entier, ou crées-en une nouvelle sur aistudio.google.com.'
              : 'Ta clé API Anthropic a été refusée. Vérifie-la dans les Paramètres.'
          )
        }
        aiKeys[provider] = true
        return aiStatus()
      },
      clearKey: async (provider) => {
        aiKeys[provider] = false
        return aiStatus()
      },
      localStatus: async () => wait(localStatus(), 100),
      pull: async (model: string) => {
        const total = 7.2e9
        void (async () => {
          for (let k = 0; k <= 10; k++) {
            emit('ai-pull', { model, status: 'pulling', completed: (total * k) / 10, total })
            await wait(null, 300)
          }
          localModels = [...localModels, { name: model, size: total }]
          emit('ai-pull', { model, status: 'success', done: true })
        })()
      },
      cancelPull: async () => undefined,
      deleteModel: async (model: string) => {
        localModels = localModels.filter((m) => m.name !== model)
        return localStatus()
      },
      prepare: async (target) =>
        wait(
          {
            contextId: 'ctx-demo',
            target,
            sources: [
              { id: 'consigne', kind: 'consigne' as const, label: 'Consigne du contrôle (lundi 19 octobre)', detail: 'Contrôle sur le chapitre 3 : second degré. Revoir le cours et la fiche méthode.', selected: true },
              { id: 'seance-1', kind: 'seance' as const, label: 'Cours du jeudi 8 octobre', detail: 'Forme canonique, discriminant, racines d’un trinôme…', selected: true },
              { id: 'seance-2', kind: 'seance' as const, label: 'Cours du lundi 5 octobre', detail: 'Introduction au second degré, variations de x ↦ ax²+bx+c…', selected: true },
              { id: 'doc-1', kind: 'document' as const, label: 'fiche-methode-second-degre.pdf', detail: 'Cours du jeudi 8 octobre', selected: true },
              { id: 'doc-2', kind: 'document' as const, label: 'photo-tableau.jpg', detail: 'Cours du lundi 5 octobre', selected: false }
            ]
          },
          1200
        ),
      addFiles: async () => {
        throw new Error('Disponible uniquement dans l’appli.')
      },
      source: async (_ctx, id) => {
        await wait(null, 500)
        if (id === 'doc-1') return { name: 'fiche-methode-second-degre.pdf', mime: 'application/pdf', bytes: await demoPdf() }
        if (id === 'doc-2') return { name: 'photo-tableau.jpg', mime: 'image/jpeg', bytes: await demoImage() }
        const texts: Record<string, string> = {
          consigne: ['Contrôle sur le chapitre 3 : second degré.', 'Revoir le cours et la fiche méthode.', 'Calculatrice autorisée.'].join('\n'),
          'seance-1': ['Contenu de la séance :', 'Forme canonique, discriminant, racines d’un trinôme.', '', 'Travail demandé :', 'Exercices 12, 14 et 17 p. 58.'].join('\n'),
          'seance-2': ['Contenu de la séance :', 'Introduction au second degré, variations de x ↦ ax² + bx + c.'].join('\n')
        }
        return { name: id, mime: 'text/plain', text: texts[id] ?? '' }
      },
      generate: async (req) => {
        emit('ai-stream', { jobId: req.jobId, stage: 'L’IA rédige…' })
        await wait(null, 600)
        const base = { id: crypto.randomUUID(), subject: 'Mathématiques', subjectCode: 'MATHS', topic: req.topic ?? 'Le second degré', createdAt: Date.now(), model: settings.ai.provider === 'local' ? settings.ai.localModel : settings.ai.provider === 'gemini' ? settings.ai.geminiModel : settings.ai.model, sources: ['Consigne du contrôle', 'Cours du jeudi 8 octobre'], costUsd: settings.ai.provider === 'claude' ? 0.14 : 0 }
        let doc: RevisionDoc
        if (req.kind === 'fiche') {
          // La fiche de démo dépend du thème tapé (pour voir chaque type de fiche s'écrire en direct).
          const t = base.topic
          const fiche = /lecture|po[eè]me|texte/i.test(t)
            ? DEMO_LECTURE
            : /histoire|r[ée]volution/i.test(t)
              ? DEMO_HISTOIRE
              : /nsi|code|python/i.test(t)
                ? DEMO_NSI
                : /anglais|english/i.test(t)
                  ? DEMO_ANGLAIS
                  : DEMO_MATHS
          await streamText(req.jobId, JSON.stringify(fiche))
          doc = { ...base, kind: 'fiche', title: `Fiche : ${base.topic}`, testDate: ymd(addDays(new Date(), 4)), fiche }
        } else if (req.kind === 'quiz') {
          await wait(null, 1500)
          doc = { ...base, kind: 'quiz', title: `Quiz : ${base.topic}`, quiz: DEMO_QUIZ }
        } else if (req.kind === 'flashcards') {
          await wait(null, 1200)
          doc = { ...base, kind: 'flashcards', title: `Flashcards : ${base.topic}`, flashcards: DEMO_CARDS }
        } else {
          doc = { ...base, kind: 'chat', title: `Questions : ${base.topic}`, chat: [], costUsd: 0 }
        }
        docs.unshift(doc)
        emit('data-changed', 'revisions')
        return doc
      },
      chat: async (req) => {
        const doc = docs.find((d) => d.id === req.docId)!
        await streamText(req.jobId, DEMO_ANSWER)
        doc.chat = [...(doc.chat ?? []), { role: 'user', text: req.message }, { role: 'assistant', text: DEMO_ANSWER }]
        return { ...doc }
      },
      practice: async (req) => {
        const fiche = docs.find((d) => d.id === req.docId)!
        emit('ai-stream', { jobId: req.jobId, stage: req.kind === 'quiz' ? 'L’IA prépare les questions à partir de ta fiche…' : 'L’IA prépare les cartes à partir de ta fiche…' })
        await wait(null, 1400)
        const n = docs.filter((d) => d.parentId === fiche.id && d.kind === req.kind).length + 1
        const shuffle = <T,>(list: T[]): T[] => [...list].sort(() => Math.random() - 0.5)
        const doc: RevisionDoc = {
          id: crypto.randomUUID(),
          kind: req.kind,
          parentId: fiche.id,
          title: `${req.kind === 'quiz' ? 'Quiz' : 'Flashcards'}${n > 1 ? ` n° ${n}` : ''} : ${fiche.topic}`,
          subject: fiche.subject,
          subjectCode: fiche.subjectCode,
          topic: fiche.topic,
          testDate: fiche.testDate,
          createdAt: Date.now(),
          model: settings.ai.provider === 'gemini' ? settings.ai.geminiModel : settings.ai.provider === 'claude' ? settings.ai.model : settings.ai.localModel,
          sources: [`Ta fiche « ${fiche.topic} »`],
          ...(req.kind === 'quiz' ? { quiz: shuffle(DEMO_QUIZ) } : { flashcards: shuffle(DEMO_CARDS) })
        }
        docs.unshift(doc)
        emit('data-changed', 'revisions')
        return doc
      },
      cancel: async () => undefined,
      list: async () => docs,
      remove: async (id) => {
        const i = docs.findIndex((d) => d.id === id)
        if (i >= 0) docs.splice(i, 1)
        emit('data-changed', 'revisions')
        return docs
      }
    },
    settings: {
      get: () => wait(settings, 50),
      set: async (patch) => {
        settings = { ...settings, ...patch, notify: { ...settings.notify, ...(patch.notify ?? {}) } }
        emit('settings-changed', settings)
        return settings
      }
    },
    sync: {
      now: async () => {
        sync = { ...sync, running: true }
        emit('sync-updated', sync)
        await wait(null, 1200)
        sync = { running: false, lastSync: Date.now() }
        emit('sync-updated', sync)
        return sync
      },
      status: () => wait(sync, 50)
    },
    app: {
      openExternal: async (url) => void window.open(url, '_blank'),
      testNotification: async () => void new Notification('🔔 Les alertes fonctionnent !'),
      version: async () => '0.2.0-demo',
      exportCalendar: async () => wait('C:/Users/demo/Downloads/emploi-du-temps.ics', 800),
      toggleMini: async (show) => {
        settings = { ...settings, mini: { ...settings.mini, visible: show ?? !settings.mini.visible } }
        emit('settings-changed', settings)
        return settings.mini.visible
      },
      closeMini: async () => undefined,
      printPdf: async () => {
        await document.fonts?.ready
        window.print()
        return null
      },
      saveFile: async (name, data, mime) => {
        const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }))
        const a = document.createElement('a')
        a.href = url
        a.download = name
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
        return name
      }
    },
    cloud: {
      me: async () => wait(profile, 80),
      setPseudo: async (pseudo) => {
        if (!pseudo.trim()) throw new Error('Choisis un pseudo.')
        profile = { id: 'moi', pseudo: pseudo.trim().slice(0, 24) }
        return wait(profile, 300)
      },
      folders: async () => wait(profile ? cloudFolders.map(folderOut) : [], 300),
      createFolder: async (name) => {
        needProfile()
        if (!name.trim()) throw new Error('Donne un nom au dossier.')
        const f = { id: crypto.randomUUID(), name: name.trim().slice(0, 40), code: randomCode(), owner: true, members: 1, items: 0, createdAt: Date.now(), memberNames: [profile!.pseudo] }
        cloudFolders.unshift(f)
        return wait(folderOut(f), 400)
      },
      folder: async (id) => {
        const f = cloudFolders.find((x) => x.id === id)
        if (!f) throw new Error('Ce dossier n’existe plus, ou tu n’en fais plus partie.')
        const list = cloudItems.filter((i) => i.folderId === id && i.expiresAt > Date.now()).sort((a, b) => b.createdAt - a.createdAt)
        return wait({ ...folderOut(f), memberNames: f.memberNames, list: list.map(itemOut) }, 400)
      },
      leaveFolder: async (id) => {
        const k = cloudFolders.findIndex((x) => x.id === id)
        if (k >= 0) cloudFolders.splice(k, 1)
        await wait(null, 300)
      },
      redeem: async (code) => {
        needProfile()
        const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
        await wait(null, 500)
        if (c.length !== 6) throw new Error('Un code Sacado a 6 caractères (lettres et chiffres).')
        const f = cloudFolders.find((x) => x.code === c)
        if (f) return { type: 'folder' as const, folder: folderOut(f) }
        const i = cloudItems.find((x) => x.code === c && x.expiresAt > Date.now())
        if (i) return { type: 'item' as const, shared: { item: itemOut(i), doc: { ...i.doc, from: { author: i.author } } } }
        // Démo : « DEMO42 » rejoint un dossier d'exemple.
        if (c === 'DEMO42') {
          const g = { id: 'f-demo', name: 'Révisions bac de français', code: c, owner: false, members: 12, items: 0, createdAt: Date.now() - 30 * DAY, memberNames: ['Jade', 'Sacha', 'Ewan'] }
          cloudFolders.push(g)
          return { type: 'folder' as const, folder: folderOut(g) }
        }
        throw new Error('Code inconnu, ou la révision a déjà été supprimée du serveur.')
      },
      share: async (docId, folderId) => {
        const me = needProfile()
        const d = docs.find((x) => x.id === docId)
        if (!d) throw new Error('Révision introuvable.')
        if (d.kind === 'chat') throw new Error('Les discussions restent privées.')
        await wait(null, 500)
        const hash = contentHash(d)
        const fid = folderId ?? null
        const existing = cloudItems.find((i) => i.folderId === fid && i.hash === hash && i.expiresAt > Date.now())
        const folder = cloudFolders.find((f) => f.id === folderId)
        const record = (i: CloudItem): void => {
          d.shares = [...(d.shares ?? []).filter((s) => s.id !== i.id), { id: i.id, folderId: i.folderId ?? undefined, folderName: i.folderName, code: i.code, expiresAt: i.expiresAt }]
          emit('data-changed', 'revisions')
        }
        if (existing) {
          if (!fid) return itemOut(existing)
          if (existing.mine) record(existing)
          throw new Error('Cette révision est déjà dans ce dossier.')
        }
        const now = Date.now()
        const end = d.testDate ? new Date(`${d.testDate}T23:59:59`).getTime() + 3 * DAY : 0
        const item = {
          id: crypto.randomUUID(), folderId: fid, code: fid ? undefined : randomCode(), kind: d.kind, title: d.title, subject: d.subject,
          subjectCode: d.subjectCode, topic: d.topic, testDate: d.testDate, author: me.pseudo, mine: true, createdAt: now,
          expiresAt: end > now + DAY ? end : now + 7 * DAY, folderName: folder?.name, doc: { ...d, shares: undefined }, hash
        } as CloudItem & { doc: RevisionDoc; hash: string }
        cloudItems.push(item)
        record(item)
        return itemOut(item)
      },
      open: async (id) => {
        const i = cloudItems.find((x) => x.id === id)
        if (!i) throw new Error('Cette révision n’existe plus : elle a été supprimée du serveur.')
        return wait({ item: itemOut(i), doc: { ...i.doc, id: i.id, from: { author: i.author, folderName: i.folderName } }, folderName: i.folderName }, 300)
      },
      unshare: async (id) => {
        const k = cloudItems.findIndex((x) => x.id === id)
        if (k >= 0) cloudItems.splice(k, 1)
        for (const d of docs) if (d.shares) d.shares = d.shares.filter((s) => s.id !== id)
        emit('data-changed', 'revisions')
        await wait(null, 300)
      },
      keep: async (id) => {
        const i = cloudItems.find((x) => x.id === id)
        if (!i) throw new Error('Cette révision n’existe plus.')
        const kept: RevisionDoc = { ...i.doc, id: crypto.randomUUID(), shares: undefined, from: { author: i.author, folderName: i.folderName } }
        docs.unshift(kept)
        emit('data-changed', 'revisions')
        return wait(kept, 300)
      }
    },
    library: {
      status: async () => wait(libraryStatus(), 80),
      enable: async () => {
        await wait(null, 900)
        library = { enabled: true, lastSync: Date.now() }
        return libraryStatus()
      },
      disable: async () => {
        library = { enabled: false, optedOut: true }
        return wait(libraryStatus(), 300)
      },
      sync: async () => {
        await wait(null, 700)
        if (library.enabled) library.lastSync = Date.now()
        return libraryStatus()
      },
      erase: async () => {
        library = { enabled: false, optedOut: true }
        return wait(libraryStatus(), 500)
      }
    },
    drive: {
      list: async (folderId) => {
        if (!library.enabled) throw new Error('Sacado Cloud est désactivé sur cet appareil : réactive-le dans les Paramètres.')
        await wait(null, 250)
        if (!folderId) {
          return {
            folder: null,
            path: [],
            items: sortNodes(driveNodes.filter((n) => !n.parentId && n.ownedByMe)).map(pub),
            shared: driveNodes.filter((n) => joined.has(n.id)).map(pub),
            usage: { used: driveUsed(), quota: DRIVE_QUOTA, fileMax: DRIVE_QUOTA, chunk: 1024 * 1024 },
            pseudo
          } satisfies DriveListing
        }
        const f = nodeById(folderId)
        return { folder: pub(f), path: pathOf(f.id), items: sortNodes(driveNodes.filter((n) => n.parentId === f.id)).map(pub) } satisfies DriveListing
      },
      createFolder: async (parentId, name) => {
        if (!name.trim()) throw new Error('Donne un nom.')
        const parent = parentId ? nodeById(parentId) : null
        const n = mk({
          id: crypto.randomUUID(),
          kind: 'folder',
          parentId,
          name: name.trim().slice(0, 120),
          createdAt: Date.now(),
          updatedAt: Date.now(),
          ...(parent && !parent.ownedByMe ? { ownedByMe: false, acct: 'ines' as const, owner: parent.owner } : {})
        })
        driveNodes.push(n)
        return wait(pub(n), 250)
      },
      rename: async (id, name) => {
        const n = nodeById(id)
        n.name = name.trim().slice(0, 120) || n.name
        return wait(pub(n), 200)
      },
      move: async (id, parentId) => {
        const n = nodeById(id)
        if (parentId && subtree(id).includes(parentId)) throw new Error('Impossible de mettre un dossier dans lui-même.')
        n.parentId = parentId
        return wait(pub(n), 250)
      },
      remove: async (id) => {
        const gone = new Set(subtree(id))
        for (let i = driveNodes.length - 1; i >= 0; i--) if (gone.has(driveNodes[i]!.id)) driveNodes.splice(i, 1)
        await wait(null, 250)
      },
      upload: async (parentId) => {
        const files = await pickDemoFiles()
        const out: DriveNode[] = []
        for (const f of files) {
          if (driveUsed() + f.bytes.length > DRIVE_QUOTA) throw new Error('Ton Cloud est plein : supprime des fichiers pour faire de la place.')
          await wait(null, 300)
          const n = mk({ id: crypto.randomUUID(), kind: 'file', parentId, name: f.name, mime: f.mime || 'application/octet-stream', size: f.bytes.length, bytes: f.bytes, createdAt: Date.now(), updatedAt: Date.now() })
          driveNodes.push(n)
          out.push(pub(n))
        }
        return out
      },
      file: async (id) => {
        const n = nodeById(id)
        await wait(null, 300)
        if (n.bytes) return { name: n.name, mime: n.mime, bytes: n.bytes } satisfies FileContent
        if (n.text) return { name: n.name, mime: n.mime, text: n.text }
        if (n.mime === 'application/pdf') return { name: n.name, mime: n.mime, bytes: (n.bytes = await demoPdf()) }
        if (n.mime.startsWith('image/')) return { name: n.name, mime: n.mime, bytes: (n.bytes = await demoImage()) }
        return { name: n.name, mime: n.mime, bytes: new Uint8Array(0) }
      },
      addRevision: async (parentId, docId) => {
        const d = docs.find((x) => x.id === docId)
        if (!d) throw new Error('Révision introuvable.')
        if (driveNodes.some((n) => n.parentId === parentId && n.kind === 'revision' && n.doc?.id === d.id)) throw new Error('Elle est déjà dans ce dossier.')
        const parent = parentId ? nodeById(parentId) : null
        const n = mk({
          id: crypto.randomUUID(),
          kind: 'revision',
          parentId,
          name: d.title,
          mime: `revision/${d.kind}`,
          subject: d.subject,
          size: JSON.stringify(d).length,
          doc: d,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          ...(parent && !parent.ownedByMe ? { ownedByMe: false, acct: 'ines' as const, owner: parent.owner } : {})
        })
        driveNodes.push(n)
        return wait(pub(n), 300)
      },
      revision: async (id) => {
        const n = nodeById(id)
        const base = n.doc ?? (n.id === 'n-nsi-fiche' ? docs.find((d) => d.id === 'demo-nsi')! : { ...docs[0]!, title: n.name, topic: 'Les suites numériques', fiche: DEMO_FICHE_BLOCKS })
        return wait({ ...base, id: n.id, from: n.mine ? undefined : { author: n.author } }, 300)
      },
      keep: async (id) => {
        const n = nodeById(id)
        const base = n.doc ?? { ...docs[0]!, title: n.name, topic: 'Les suites numériques', fiche: DEMO_FICHE_BLOCKS }
        const kept: RevisionDoc = { ...base, id: crypto.randomUUID(), shares: undefined, from: n.mine ? undefined : { author: n.author } }
        docs.unshift(kept)
        emit('data-changed', 'revisions')
        return wait(kept, 300)
      },
      share: async (id) => {
        const n = nodeById(id)
        n.shared ??= { code: randomCode(), members: 1 }
        return wait(pub(n), 300)
      },
      unshare: async (id) => {
        const n = nodeById(id)
        n.shared = undefined
        return wait(pub(n), 300)
      },
      join: async (code) => {
        const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
        await wait(null, 400)
        if (c.length !== 6) throw new Error('Un code a 6 caractères (lettres et chiffres).')
        const f = driveNodes.find((n) => n.shared?.code === c)
        if (f) {
          if (!f.ownedByMe) joined.add(f.id)
          return pub(f)
        }
        if (c === 'DEMO42') {
          const g = mk({ id: 'n-bac', kind: 'folder', name: 'Révisions bac de français', ...ines, owner: 'Jade', author: 'Jade', shared: { code: 'DEMO42', members: 12 } })
          driveNodes.push(g)
          joined.add(g.id)
          return pub(g)
        }
        throw new Error('Code inconnu, ou le dossier n’est plus partagé.')
      },
      leave: async (id) => {
        joined.delete(id)
        await wait(null, 250)
      },
      setPseudo: async (p) => {
        pseudo = p.trim().slice(0, 24) || pseudo
        return wait(pseudo, 250)
      }
    },
    on(event: string, cb: (p: never) => void) {
      const set = listeners.get(event) ?? new Set()
      set.add(cb as (p: unknown) => void)
      listeners.set(event, set)
      return () => set.delete(cb as (p: unknown) => void)
    }
  } as EdApi
}

const DEMO_FICHE = `## L'essentiel
- Un trinôme s'écrit **f(x) = ax² + bx + c** avec a ≠ 0.
- Le **discriminant** Δ = b² − 4ac donne le nombre de racines.
- La parabole est tournée vers le haut si a > 0, vers le bas si a < 0.

## Notions et définitions
**Forme canonique** : f(x) = a(x − α)² + β avec α = −b/(2a) et β = f(α). Le sommet de la parabole est S(α ; β).

## Méthodes
**Résoudre ax² + bx + c = 0**
1. Calculer Δ = b² − 4ac.
2. Si Δ > 0 : x₁ = (−b − √Δ)/(2a) et x₂ = (−b + √Δ)/(2a).
3. Si Δ = 0 : x₀ = −b/(2a).
4. Si Δ < 0 : pas de solution réelle.

*Exemple* : x² − 5x + 6 = 0 → Δ = 25 − 24 = 1 → x₁ = 2, x₂ = 3.

## À connaître par cœur
| Signe de Δ | Nombre de racines | Factorisation |
|---|---|---|
| Δ > 0 | 2 | a(x − x₁)(x − x₂) |
| Δ = 0 | 1 | a(x − x₀)² |
| Δ < 0 | 0 | impossible |

## Pièges fréquents
- Oublier le signe de **a** dans le tableau de signes.
- Écrire √(b² − 4ac) quand Δ < 0.

## Teste-toi
1. Combien de racines a x² + 1 = 0 ?
2. Quel est le sommet de f(x) = (x − 2)² + 3 ?

## Réponses
1. Aucune (Δ = −4 < 0).
2. S(2 ; 3).
`

const DEMO_FICHE_BLOCKS: FicheContent = {
  essentials: [
    'Un trinôme s’écrit **f(x) = ax² + bx + c** avec a ≠ 0 : sa courbe est une parabole.',
    'Le **discriminant Δ = b² − 4ac** donne le nombre de racines (2, 1 ou 0).',
    'La parabole est tournée vers le haut si **a > 0**, vers le bas si **a < 0**.',
    'Le sommet a pour abscisse **α = −b/(2a)**.'
  ],
  lessons: [
    {
      title: 'Fonction polynôme du second degré',
      points: [
        'Une fonction f définie sur ℝ par **f(x) = ax² + bx + c**, avec a, b, c réels et **a ≠ 0**, est une fonction polynôme du second degré (ou trinôme).',
        'Les nombres a, b et c sont les **coefficients** : a est le coefficient de x², b celui de x, c le terme constant.',
        'Sa courbe représentative dans un repère est une **parabole**, symétrique par rapport à la droite verticale d’équation x = α.',
        'Si a > 0, la parabole est « tournée vers le haut » : f est décroissante puis croissante, et admet un **minimum** en α.',
        'Si a < 0, la parabole est « tournée vers le bas » : f est croissante puis décroissante, et admet un **maximum** en α.'
      ]
    },
    {
      title: 'Forme canonique',
      points: [
        'Tout trinôme peut s’écrire sous la forme **f(x) = a(x − α)² + β** : c’est la forme canonique.',
        'On a **α = −b/(2a)** et **β = f(α)** ; le sommet de la parabole est le point S(α ; β).',
        'Pour l’obtenir, on factorise par a puis on reconnaît le début d’une identité remarquable : x² + (b/a)x = (x + b/(2a))² − b²/(4a²).',
        'La forme canonique sert à dresser le tableau de variations et à trouver l’extremum sans calcul de dérivée.'
      ]
    },
    {
      title: 'Discriminant et racines',
      points: [
        'Le **discriminant** du trinôme est le nombre **Δ = b² − 4ac**.',
        'Si Δ > 0, l’équation ax² + bx + c = 0 a **deux solutions** x₁ = (−b − √Δ)/(2a) et x₂ = (−b + √Δ)/(2a).',
        'Si Δ = 0, elle a **une seule solution** (racine double) x₀ = −b/(2a).',
        'Si Δ < 0, elle n’a **aucune solution réelle** : la parabole ne coupe pas l’axe des abscisses.',
        'Somme et produit des racines (quand Δ ≥ 0) : x₁ + x₂ = −b/a et x₁ × x₂ = c/a.',
        'Le trinôme est du **signe de a** partout, sauf entre les racines où il est du signe contraire.'
      ]
    }
  ],
  notions: [
    { term: 'Racine', definition: 'Nombre x tel que f(x) = 0 : là où la parabole coupe l’axe des abscisses.' },
    { term: 'Forme canonique', definition: 'f(x) = a(x − α)² + β, avec β = f(α). Le sommet est S(α ; β).' },
    { term: 'Forme factorisée', definition: 'f(x) = a(x − x₁)(x − x₂), seulement si Δ ≥ 0.' }
  ],
  methods: [
    {
      title: 'Résoudre ax² + bx + c = 0',
      steps: ['Calculer Δ = b² − 4ac.', 'Si Δ > 0 : x₁ = (−b − √Δ)/(2a) et x₂ = (−b + √Δ)/(2a).', 'Si Δ = 0 : une seule racine x₀ = −b/(2a).', 'Si Δ < 0 : aucune solution réelle.'],
      example: 'x² − 5x + 6 = 0 → Δ = 25 − 24 = 1 → x₁ = 2 et x₂ = 3.'
    },
    {
      title: 'Étudier le signe de f(x)',
      steps: ['Trouver les racines.', 'f(x) est du signe de a à l’extérieur des racines, du signe contraire entre elles.'],
      example: 'f(x) = −x² + 4 : racines −2 et 2, f(x) > 0 sur ]−2 ; 2[.'
    }
  ],
  memo: {
    title: 'À connaître par cœur',
    columns: ['Signe de Δ', 'Racines', 'Factorisation'],
    rows: [
      ['Δ > 0', '2 racines x₁ et x₂', 'a(x − x₁)(x − x₂)'],
      ['Δ = 0', '1 racine x₀ = −b/(2a)', 'a(x − x₀)²'],
      ['Δ < 0', 'aucune', 'impossible']
    ]
  },
  pitfalls: ['Oublier le signe de **a** dans le tableau de signes.', 'Écrire √Δ quand Δ < 0.', 'Confondre −b/(2a) et b/(2a).'],
  questions: [
    { question: 'Combien de racines a x² + 1 = 0 ?', answer: 'Aucune : Δ = −4 < 0.' },
    { question: 'Quel est le sommet de f(x) = (x − 2)² + 3 ?', answer: 'S(2 ; 3).' },
    { question: 'Factorise x² − 5x + 6.', answer: '(x − 2)(x − 3).' },
    { question: 'f(x) = −2x² + … est-elle tournée vers le haut ?', answer: 'Non : a = −2 < 0, vers le bas.' },
    { question: 'Résous x² − 4x + 4 = 0.', answer: 'Δ = 0, une racine : x = 2.' }
  ],
  beyondSources: ''
}

const DEMO_ANSWER = `Bonne question ! Le **discriminant** Δ = b² − 4ac te dit combien de solutions a l'équation ax² + bx + c = 0 :

- si Δ > 0 : deux solutions ;
- si Δ = 0 : une seule solution, x = −b/(2a) ;
- si Δ < 0 : aucune solution réelle.

👉 À toi : combien de solutions a x² − 4x + 4 = 0 ?`

const DEMO_QUIZ: QuizQuestion[] = [
  { question: 'Que vaut le discriminant de x² − 5x + 6 ?', choices: ['1', '−1', '25', '49'], answer: 0, explanation: 'Δ = b² − 4ac = 25 − 24 = 1.' },
  { question: "Si Δ < 0, l'équation ax² + bx + c = 0…", choices: ['a deux solutions', 'a une solution', "n'a pas de solution réelle", 'a une infinité de solutions'], answer: 2, explanation: "On ne peut pas prendre la racine carrée d'un nombre négatif." },
  { question: 'Le sommet de f(x) = 2(x − 1)² + 4 est…', choices: ['S(1 ; 4)', 'S(−1 ; 4)', 'S(4 ; 1)', 'S(2 ; 4)'], answer: 0, explanation: 'En forme canonique a(x − α)² + β, le sommet est S(α ; β).' }
]

const DEMO_CARDS: Flashcard[] = [
  { front: 'Formule du discriminant', back: 'Δ = b² − 4ac' },
  { front: 'Racines quand Δ > 0', back: 'x₁ = (−b − √Δ)/(2a) et x₂ = (−b + √Δ)/(2a)' },
  { front: 'Forme canonique', back: 'f(x) = a(x − α)² + β, avec α = −b/(2a) et β = f(α)' }
]
