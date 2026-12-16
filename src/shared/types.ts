// Modèles de données « propres » échangés entre le cœur (src/core) et l'interface : c'est le format
// commun à EcoleDirecte et à Pronote. L'interface ne connaît que ces types.
// Les réponses brutes sont converties dans src/core/ed/normalize.ts (EcoleDirecte) et
// src/core/pronote/normalize.ts (Pronote).

/** Logiciel de vie scolaire de l'établissement. */
export type ProviderKind = 'ecoledirecte' | 'pronote'

export interface Account {
  /**
   * Identifiant numérique du compte. EcoleDirecte : celui d'EcoleDirecte. Pronote : empreinte de
   * l'établissement et de l'identifiant (≥ 1 000 000 000, pour ne jamais croiser un compte EcoleDirecte).
   */
  id: number
  /** D'où viennent les données (absent dans les données enregistrées avant Pronote : EcoleDirecte). */
  provider?: ProviderKind
  /** Compte de démonstration : données fictives, rien n'est envoyé nulle part. */
  demo?: boolean
  identifiant: string
  prenom: string
  nom: string
  classe: string
  classeId?: number
  etablissement: string
  anneeScolaire: string
  photoUrl?: string
  /** Codes des modules activés par l'établissement (CAHIER_DE_TEXTES, EDT, NOTES, MESSAGERIE…). */
  modules: string[]
}

export interface Attachment {
  id: number
  name: string
  /** Type de fichier attendu par EcoleDirecte (FICHIER_CDT, PIECE_JOINTE…) ; « PRONOTE » ou « LIEN » sinon. */
  type: string
  size?: number
  /** Adresse directe du fichier (Pronote). */
  url?: string
  /** Lien vers un site (Pronote) : il s'ouvre dans le navigateur au lieu d'être téléchargé. */
  link?: boolean
}

/** Devoir tel qu'il apparaît dans la liste « à venir ». */
export interface HomeworkSummary {
  id: number
  /** Date pour laquelle le devoir est à faire (AAAA-MM-JJ). */
  date: string
  subject: string
  subjectCode: string
  givenOn: string
  done: boolean
  isTest: boolean
  onlineSubmission: boolean
  hasDocuments: boolean
}

/** Une matière dans le cahier de textes d'une journée. */
export interface DayEntry {
  date: string
  subject: string
  subjectCode: string
  teacher: string
  isTest: boolean
  homework?: {
    id: number
    html: string
    givenOn: string
    done: boolean
    onlineSubmission: boolean
    attachments: Attachment[]
  }
  session?: {
    html: string
    attachments: Attachment[]
  }
}

export interface Lesson {
  id: number
  subject: string
  subjectCode: string
  /** Date/heure locale ISO sans fuseau : AAAA-MM-JJTHH:mm */
  start: string
  end: string
  teacher: string
  room: string
  group: string
  type: string
  color?: string
  cancelled: boolean
  modified: boolean
  exempted: boolean
  hasHomework: boolean
  hasSessionContent: boolean
  /** Ce qu'affiche le logiciel de l'établissement (Pronote : « Prof. absent », « Changement de salle »…). */
  statusLabel?: string
  /** Contrôle prévu pendant ce cours (Pronote : devoir surveillé). */
  isTest?: boolean
}

export interface Grade {
  id: string
  title: string
  subject: string
  subjectCode: string
  subSubjectCode?: string
  period: string
  type: string
  date: string
  enteredOn: string
  /** Valeur numérique si la note en est une (sinon null : Abs, Disp, NE…). */
  value: number | null
  /** Texte d'origine (« 15,5 », « Abs »…). */
  raw: string
  outOf: number
  coef: number
  classAvg: number | null
  classMin: number | null
  classMax: number | null
  notSignificant: boolean
  comment?: string
  /** Note bonus (Pronote) : seuls les points au-dessus de la moyenne (10/20) comptent. */
  bonus?: boolean
  /** Note facultative (Pronote) : elle ne compte que si elle fait monter la moyenne. */
  optional?: boolean
  /**
   * false : note non « ramenée sur 20 » (Pronote) — un 8/10 pèse deux fois moins qu'une note sur 20.
   * Par défaut (EcoleDirecte), chaque note est ramenée sur 20.
   */
  scaled?: boolean
}

export interface SubjectAverage {
  code: string
  name: string
  teachers: string[]
  coef: number
  average: number | null
  classAverage: number | null
  min: number | null
  max: number | null
  rank?: number
  appreciation?: string
}

export interface Period {
  code: string
  name: string
  start: string
  end: string
  closed: boolean
  annual: boolean
  generalAverage: number | null
  classGeneralAverage: number | null
  subjects: SubjectAverage[]
}

export interface GradesData {
  periods: Period[]
  grades: Grade[]
  /** L'établissement publie-t-il les moyennes de l'élève ? */
  averagesPublished: boolean
}

export type MessageFolder = 'received' | 'sent' | 'archived'

export interface MessageSummary {
  id: number
  folder: MessageFolder
  subject: string
  date: string
  read: boolean
  from: string
  to: string[]
  hasFiles: boolean
}

/** Un destinataire possible (prof, personnel). `raw` = objet d'origine renvoyé par EcoleDirecte. */
export interface Contact {
  id: number
  type: string
  name: string
  subject?: string
  isPP?: boolean
  raw: Record<string, unknown>
}

export interface MessageDetail extends MessageSummary {
  html: string
  attachments: Attachment[]
  /** Expéditeur, sous forme de contact, pour pouvoir lui répondre. */
  sender?: Contact
  canReply: boolean
}

export interface OutgoingMessage {
  to: Contact[]
  subject: string
  /** Texte saisi (les retours à la ligne deviennent des <br>). */
  text: string
  /** Message d'origine si c'est une réponse. */
  replyTo?: { id: number; date: string; from: string; html: string }
  /** Enregistrer en brouillon plutôt qu'envoyer. */
  draft?: boolean
}

export type SchoolLifeKind = 'absence' | 'retard' | 'sanction' | 'encouragement' | 'dispense' | 'autre'

export interface SchoolLifeEvent {
  id: string
  kind: SchoolLifeKind
  date: string
  label: string
  when: string
  reason: string
  justified: boolean | null
  comment: string
}

/** Tâche personnelle, en plus des devoirs officiels. */
export interface PersonalTask {
  id: string
  title: string
  date?: string
  subject?: string
  done: boolean
  createdAt: number
  /** Dernière modification (synchro Sacado Cloud) ; à défaut, createdAt. */
  updatedAt?: number
}

// ------------------------------------------------------------------ IA

export type AiModel = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5'
/** Modèles Gemini proposés : ceux qui ont une offre gratuite (vérifié sur la doc Google, novembre 2026). */
export type GeminiModel = 'gemini-3.8-flash' | 'gemini-3.6-flash' | 'gemini-3.5-flash-lite'
/**
 * « local » : modèle gratuit qui tourne sur le PC via Ollama.
 * « gemini » : API Google avec la clé de l'élève (offre gratuite, marche aussi sur téléphone et sur le site).
 * « claude » : API Anthropic (payante).
 */
export type AiProvider = 'local' | 'gemini' | 'claude'
/** Moteurs qui ont besoin d'une clé API. */
export type AiKeyProvider = 'claude' | 'gemini'
export type RevisionKind = 'fiche' | 'quiz' | 'flashcards' | 'chat'

export interface RevisionTarget {
  subject: string
  subjectCode: string
  /** Sujet du contrôle ou thème libre (« Le second degré »). */
  topic: string
  testId?: number
  testDate?: string
}

export interface AiSource {
  id: string
  label: string
  kind: 'consigne' | 'seance' | 'document' | 'fichier'
  detail?: string
  selected: boolean
}

export interface PreparedContext {
  contextId: string
  target: RevisionTarget
  sources: AiSource[]
}

export interface QuizQuestion {
  question: string
  choices: string[]
  answer: number
  explanation: string
}

export interface Flashcard {
  front: string
  back: string
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  text: string
}

/**
 * Un bloc de fiche. C'est l'IA qui choisit les blocs, leur ordre et combien en mettre, selon ce
 * qu'il faut apprendre (chapitre de maths, lecture linéaire, vocabulaire, poème à apprendre…) ;
 * Sacado dessine chaque type de bloc toujours de la même façon (code couleur fixe).
 * Les textes acceptent **gras**, *mise en valeur* et `code`.
 */
export type FicheBlock =
  /** Grande partie de la fiche (chapitre, mouvement du texte, période). */
  | { type: 'partie'; title: string; subtitle: string }
  | { type: 'retenir'; title: string; items: string[] }
  /** Paragraphes de cours rédigés (séparés par une ligne vide). */
  | { type: 'texte'; title: string; text: string }
  | { type: 'liste'; title: string; items: string[] }
  | { type: 'definitions'; title: string; items: Array<{ term: string; definition: string }> }
  /** Énoncé à connaître exactement : `label` = Théorème, Propriété, Règle, Loi… */
  | { type: 'propriete'; label: string; title: string; text: string; example: string }
  | { type: 'formules'; title: string; items: Array<{ formula: string; legend: string }> }
  | { type: 'methode'; title: string; steps: string[]; example: string }
  | { type: 'exemple'; title: string; statement: string; solution: string }
  | { type: 'tableau'; title: string; columns: string[]; rows: string[][] }
  | { type: 'chronologie'; title: string; items: Array<{ date: string; event: string }> }
  /** Étude d'un texte : citation, procédé, interprétation. */
  | { type: 'analyse'; title: string; items: Array<{ quote: string; device: string; meaning: string }> }
  | { type: 'citation'; text: string; author: string; comment: string }
  /** Texte à connaître mot pour mot (poème, récitation, extrait étudié) : une ligne par élément. */
  | { type: 'extrait'; title: string; author: string; lines: string[] }
  /** Enchaînement : processus, cycle, causes → conséquences. */
  | { type: 'etapes'; title: string; steps: string[] }
  | { type: 'plan'; title: string; parts: Array<{ title: string; points: string[] }> }
  | { type: 'carte'; center: string; branches: Array<{ title: string; items: string[] }> }
  | { type: 'code'; title: string; language: string; code: string; explanation: string }
  | { type: 'attention'; title: string; items: string[] }
  | { type: 'astuce'; title: string; items: string[] }
  /** Idée mise en avant avec son nom : Problématique, Contexte, Thèse… */
  | { type: 'encadre'; label: string; text: string }
  | { type: 'exercices'; title: string; items: Array<{ question: string; answer: string }> }
  /**
   * Illustration de la banque (image ou schéma, page /admin) : seulement dans les fiches de la bibliothèque,
   * jamais demandée à l'IA. `media` : son identifiant ; `taille` : largeur dans la fiche.
   */
  | { type: 'figure'; media: string; legende: string; credit: string; taille: FigureTaille }

export type FicheBlockType = FicheBlock['type']
/** Les blocs que l'IA peut écrire (tous sauf les illustrations). */
export type AiBlockType = Exclude<FicheBlockType, 'figure'>
export type FigureTaille = 'petite' | 'moyenne' | 'grande'

/**
 * Fiche de révision : une suite de blocs choisis par l'IA (voir FicheBlock), mise en page par
 * Sacado, à l'écran comme en PDF.
 */
export interface FicheContent {
  /** Genre de fiche choisi par l'IA : « Lecture linéaire », « Fiche de cours », « Texte à apprendre »… */
  label?: string
  blocks?: FicheBlock[]
  /** Ce que l'IA a ajouté en dehors des documents fournis (programme officiel). */
  beyondSources: string
  // Ancien format (fiches faites avant la 0.8, plan fixe) : converti en blocs à l'affichage (ficheBlocks).
  essentials?: string[]
  lessons?: Array<{ title: string; points: string[] }>
  notions?: Array<{ term: string; definition: string }>
  methods?: Array<{ title: string; steps: string[]; example: string }>
  memo?: { title: string; columns: string[]; rows: string[][] }
  pitfalls?: string[]
  questions?: Array<{ question: string; answer: string }>
}

/** Où une révision de l'élève a été partagée (copie sur le serveur de Sacado). */
export interface ShareRecord {
  /** Identifiant de la copie sur le serveur. */
  id: string
  folderId?: string
  folderName?: string
  /** Code à donner (partage sans dossier). */
  code?: string
  expiresAt: number
}

export interface RevisionDoc {
  id: string
  kind: RevisionKind
  title: string
  subject: string
  subjectCode: string
  topic: string
  testId?: number
  testDate?: string
  createdAt: number
  model: string
  sources: string[]
  costUsd?: number
  /** Ancien format des fiches (avant les blocs), toujours affiché. */
  markdown?: string
  fiche?: FicheContent
  quiz?: QuizQuestion[]
  flashcards?: Flashcard[]
  chat?: ChatTurn[]
  /** Copies partagées (dossiers, codes). */
  shares?: ShareRecord[]
  /** Révision reçue d'un autre élève (enregistrée depuis un dossier ou un code). */
  from?: { author: string; folderName?: string }
  /** Quiz ou flashcards faits à partir d'une fiche : l'identifiant de cette fiche. */
  parentId?: string
  /** Dernière modification (pour la sauvegarde Sacado Cloud) ; à défaut, createdAt. */
  updatedAt?: number
}

/** S'entraîner sur une fiche déjà faite : un quiz ou des flashcards tirés de son contenu. */
export type PracticeKind = 'quiz' | 'flashcards'

// ------------------------------------------------------------- Partage

/** Révisions qu'on peut partager (pas les discussions, qui sont personnelles). */
export type ShareableKind = Exclude<RevisionKind, 'chat'>

export interface CloudProfile {
  id: string
  pseudo: string
}

export interface CloudFolder {
  id: string
  name: string
  /** Code d'invitation à donner aux autres. */
  code: string
  /** L'élève a créé ce dossier. */
  owner: boolean
  members: number
  items: number
  createdAt: number
}

/** Révision déposée sur le serveur (sans son contenu). */
export interface CloudItem {
  id: string
  folderId: string | null
  /** Code de partage (révision partagée sans dossier). */
  code?: string
  kind: ShareableKind
  title: string
  subject: string
  subjectCode: string
  topic: string
  testDate?: string
  author: string
  /** Déposée par l'élève lui-même. */
  mine: boolean
  createdAt: number
  /** Suppression automatique du serveur (3 jours après le contrôle, ou 1 semaine). */
  expiresAt: number
  /** Nom du dossier (dans les listes qui mélangent plusieurs dossiers). */
  folderName?: string
}

export interface CloudFolderDetail extends CloudFolder {
  memberNames: string[]
  list: CloudItem[]
}

export interface CloudShared {
  item: CloudItem
  doc: RevisionDoc
  folderName?: string
}

/** Sacado Cloud : révisions et tâches perso de l'élève sauvegardées et retrouvées sur tous ses appareils. */
export interface LibraryStatus {
  /** Activé sur cet appareil. */
  enabled: boolean
  /** Désactivé par l'élève (sinon, Sacado Cloud s'active tout seul à la connexion). */
  optedOut?: boolean
  /** Synchronisation en cours. */
  syncing: boolean
  /** Révisions sauvegardables sur cet appareil (fiches, quiz, flashcards). */
  count: number
  /** Révisions sauvegardées sur le serveur (connu après une synchro). */
  saved?: number
  lastSync?: number
  error?: string
}

/** Ce qu'un code ouvre : un dossier (on le rejoint) ou une révision. */
export type CodeTarget = { type: 'folder'; folder: CloudFolder } | { type: 'item'; shared: CloudShared }

// --------------------------------------------------------- Onglet Cloud

/** Un élément du Cloud : dossier, fichier envoyé, ou copie d'une révision. */
export interface DriveNode {
  id: string
  parentId: string | null
  kind: 'folder' | 'file' | 'revision'
  name: string
  /** Type du fichier ; pour une révision : « revision/fiche », « revision/quiz »… */
  mime: string
  size: number
  /** Matière (révisions). */
  subject?: string
  createdAt: number
  updatedAt: number
  /** Pseudo de la personne qui l'a ajouté. */
  author: string
  /** Pseudo du propriétaire du dossier (dossiers partagés). */
  owner: string
  /** Ajouté par l'élève. */
  mine: boolean
  /** Dans le Cloud de l'élève (sinon : dans un dossier partagé par quelqu'un d'autre). */
  ownedByMe: boolean
  /** Dossier partagé : code d'invitation et nombre de membres. */
  shared?: { code: string; members: number }
}

export interface DriveUsage {
  used: number
  quota: number
  /** Taille maximale d'un fichier. */
  fileMax: number
  chunk: number
}

export interface DriveListing {
  /** Dossier ouvert (null : racine du Cloud). */
  folder: DriveNode | null
  /** Dossiers parents, depuis la racine (ou depuis le dossier partagé). */
  path: Array<{ id: string; name: string }>
  items: DriveNode[]
  /** Racine seulement : dossiers partagés par d'autres, place utilisée, pseudo. */
  shared?: DriveNode[]
  usage?: DriveUsage
  pseudo?: string | null
}

/** Fichier lu depuis le Cloud (ou document d'une révision) pour l'afficher. */
export interface FileContent {
  name: string
  mime: string
  bytes?: Uint8Array
  /** Contenu texte (consigne, cours du cahier de textes, fichier .txt). */
  text?: string
}

export interface LocalAiStatus {
  /** Ollama répond-il sur ce PC ? */
  running: boolean
  version?: string
  models: Array<{ name: string; size: number }>
}

export interface AiStatus {
  provider: AiProvider
  /** Prêt à générer : clé API présente (Claude, Gemini) ou Ollama lancé avec le modèle choisi (local). */
  configured: boolean
  model: AiModel
  geminiModel: GeminiModel
  localModel: string
  /** Clés API du compte connecté (enregistrées ici ou reçues d'un autre appareil du compte). */
  keys: Record<AiKeyProvider, boolean>
  /** Sacado Cloud est actif : les clés suivent le compte sur ses autres appareils. */
  keysShared?: boolean
  local?: LocalAiStatus
}

export interface PullProgress {
  model: string
  status: string
  completed?: number
  total?: number
  done?: boolean
  error?: string
}

export interface AiStreamEvent {
  jobId: string
  /** Morceau de texte généré (fiche, réponse de discussion). */
  delta?: string
  /** Étape en cours (« Lecture des documents… »). */
  stage?: string
}

// ------------------------------------------------- Site d'un prof (didrit.fr)

export interface SiteLink {
  label: string
  url: string
}

/** cours : notion vue en classe · exercices : « Ch.5 TP Ex. n° 5, 6 » · interro : contrôle. */
export type SiteLineKind = 'cours' | 'exercices' | 'interro' | 'info'

export interface SiteLine {
  id: string
  text: string
  kind: SiteLineKind
  links: SiteLink[]
  /** Date limite écrite par le prof (« pour L. 12/10 »), si elle est indiquée. */
  due?: string
}

/** Une séance du cahier de texte publié par le prof sur son site. */
export interface SiteSession {
  /** Date de la séance (AAAA-MM-JJ). */
  date: string
  /** Empreinte du contenu : change quand le prof complète la séance. */
  hash: string
  lines: SiteLine[]
  /** Cours suivant (d'après l'emploi du temps affiché sur le site) : pour quand faire les exercices. */
  nextClass?: string
}

/** Interro ou devoir annoncé dans « Textes d'interros et de devoirs ». */
export interface SiteTest {
  id: string
  date: string
  title: string
  topic: string
  links: SiteLink[]
}

export interface SiteChapter {
  number: number
  title: string
  links: SiteLink[]
}

export interface TeacherSiteData {
  url: string
  /** Libellé court de la page : « NSI », « Maths spé », « Maths expertes »… */
  label: string
  /** « Première Spé. N.S.I. 2026/27 » */
  title: string
  teacher: string
  /** Matière (nom propre, comme prettySubject) : « NSI ». */
  subject: string
  /** Horaires affichés sur le site (« Lundi : 10h15 - 12h05 »). */
  schedule: string[]
  /** Jours de cours (1 = lundi … 7 = dimanche). */
  classDays: number[]
  /** Séances, les plus récentes d'abord. */
  sessions: SiteSession[]
  tests: SiteTest[]
  chapters: SiteChapter[]
}

/** Une page de cahier de texte du site (une par classe et par matière). */
export interface SitePage {
  url: string
  /** « Première · NSI » */
  label: string
  subject: string
  level: SchoolLevel
}

export type SchoolLevel = 'seconde' | 'premiere' | 'terminale'

/**
 * Est-ce que l'élève est concerné par le site de M. Didrit ? Calculé après la connexion à partir
 * de l'établissement, de la classe et des profs (emploi du temps, notes, cahier de textes).
 */
export interface SiteDetection {
  checkedAt: number
  /** Élève de La Salle Passy Buzenval. */
  school: boolean
  schoolName: string
  className: string
  level: SchoolLevel | null
  /** Matières où M. Didrit est le prof de l'élève. */
  subjects: string[]
  /** Où on l'a trouvé : « emploi du temps », « notes »… */
  sources: string[]
  /** Pages du site qui correspondent. */
  pages: SitePage[]
  /** Pourquoi rien n'est affiché (pas le bon lycée, pas ce prof…). */
  reason?: string
}

// --------------------------------------------------------------- Divers

/** Résultat d'une récupération : les données, et si elles viennent du cache (hors-ligne). */
export interface Fetched<T> {
  data: T
  updatedAt: number
  stale: boolean
  error?: string
}

/** Dernière connexion Pronote (pour pré-remplir l'écran de connexion). */
export interface SavedPronote {
  url: string
  school?: string
  username?: string
}

export type AuthStatus =
  | { state: 'loading' }
  | {
      state: 'logged-out'
      savedUsername?: string
      error?: string
      /** Logiciel utilisé la dernière fois (onglet ouvert d'office sur l'écran de connexion). */
      provider?: ProviderKind
      savedPronote?: SavedPronote
    }
  | { state: 'needs-2fa'; question: string; choices: string[]; error?: string }
  /**
   * Pronote demande une vérification (double authentification) : code PIN choisi par l'élève sur
   * Pronote, et/ou nom à donner à cet appareil (« source de connexion »).
   */
  | { state: 'needs-security'; pin: boolean; deviceName: boolean; defaultDeviceName: string; error?: string }
  | { state: 'logged-in'; account: Account }

// --------------------------------------------------------------- Pronote

/** Un établissement qui utilise Pronote (recherche par nom, ville ou autour de soi). */
export interface PronoteSchool {
  name: string
  /** Adresse de l'espace Pronote (https://0920000a.index-education.net/pronote). */
  url: string
  city?: string
  postalCode?: string
  /** Distance en mètres (recherche autour d'un point). */
  distance?: number
}

/** Ce que l'espace Pronote d'un établissement dit de lui-même. */
export interface PronoteInstanceInfo {
  url: string
  name: string
  version: string
  /** Connexion par un ENT (EduConnect, MonLycée.net…) : identifiants Pronote directs souvent impossibles. */
  ent: boolean
  /** L'espace Élèves existe. */
  students: boolean
}

export type PronoteLoginRequest =
  | { method: 'credentials'; url: string; username: string; password: string; remember: boolean }
  /** QR code affiché par Pronote (« Se connecter avec l'appli mobile ») + code à 4 chiffres choisi par l'élève. */
  | { method: 'qr'; qr: string; pin: string; remember: boolean }
  /** Compte de démonstration intégré à Sacado (données fictives). */
  | { method: 'demo' }

export interface PronoteSecurityAnswer {
  pin?: string
  deviceName?: string
}

export interface Settings {
  syncMinutes: number
  notify: {
    homework: boolean
    tests: boolean
    grades: boolean
    showGradeValue: boolean
    messages: boolean
    timetable: boolean
    eveningReminder: boolean
    /** Nouveautés sur le site du prof (séances, interros). */
    teacherSite: boolean
    /** Révisions partagées supprimées du serveur dans moins d'un jour. */
    sharedExpiry: boolean
  }
  reminderHour: number
  /** Rappels de révision avant chaque contrôle (jours avant). */
  revision: { enabled: boolean; days: number[] }
  launchAtStartup: boolean
  closeToTray: boolean
  theme: 'system' | 'light' | 'dark'
  /** Teintes personnalisées par matière (nom de matière → teinte 0-360). */
  subjectHues: Record<string, number>
  ai: { provider: AiProvider; model: AiModel; geminiModel: GeminiModel; localModel: string }
  mini: { visible: boolean; x?: number; y?: number }
  /**
   * Site de M. Didrit (didrit.fr, La Salle Passy Buzenval). auto : les pages sont choisies selon la
   * classe et les cours de l'élève ; sinon, celles de `urls`.
   */
  teacherSite: { enabled: boolean; auto: boolean; urls: string[] }
}

export interface SyncStatus {
  running: boolean
  lastSync?: number
  lastError?: string
  nextSync?: number
}

export type Page =
  | 'accueil'
  | 'devoirs'
  | 'edt'
  | 'notes'
  | 'messages'
  | 'revisions'
  | 'viescolaire'
  | 'site'
  | 'cloud'
  | 'parametres'

export interface DownloadContext {
  /** Pour les pièces jointes de messages, EcoleDirecte demande l'année des messages. */
  anneeMessages?: string
}

export interface CalendarExportOptions {
  weeks: number
  includeTests: boolean
  includeHomework: boolean
}

/** Où tourne l'appli : Windows (Electron), navigateur (site web) ou appli mobile. */
export type PlatformKind = 'desktop' | 'web' | 'android' | 'ios'

/** API exposée à l'interface (window.ed) : par le préchargement d'Electron, ou par src/web. */
export interface EdApi {
  platform: PlatformKind
  /** Appli Windows : la clé qui chiffre l'école reliée au compte Sacado (le reste se fait dans le processus principal). */
  schoolLink?: {
    setKey(v: { k: string; at: number } | null): Promise<AuthStatus>
  }
  /**
   * Aperçu EcoleDirecte pour les autres appareils (core/apercu.ts) : vérifie et envoie la copie tout de suite
   * (interrupteur qu'on vient d'activer). Absent de l'aperçu de l'interface (dev:ui).
   */
  apercu?: {
    push(): Promise<'sent' | 'same' | 'off' | 'skip' | 'error'>
  }
  /**
   * Aperçu EcoleDirecte (site, /apercu) : l'interface habituelle affiche une copie envoyée par un autre appareil,
   * sans rien pouvoir modifier (renderer/src/apercuApi.ts). Absent partout ailleurs.
   */
  readOnly?: {
    /** Date de la synchro qui a produit la copie. */
    at: number
    /** « ton PC (appli Windows) », « ton téléphone Android »… */
    from: string
  }
  auth: {
    status(): Promise<AuthStatus>
    login(username: string, password: string, remember: boolean): Promise<AuthStatus>
    answer(choice: string): Promise<AuthStatus>
    cancel(): Promise<AuthStatus>
    logout(): Promise<AuthStatus>
  }
  /** Connexion à Pronote (l'écran de connexion propose EcoleDirecte ou Pronote). */
  pronote: {
    /** Établissements par nom, ville ou code postal. */
    search(query: string): Promise<PronoteSchool[]>
    /** Établissements autour d'un point (géolocalisation de l'appareil). */
    nearby(latitude: number, longitude: number): Promise<PronoteSchool[]>
    /** Vérifie une adresse Pronote collée par l'élève. */
    check(url: string): Promise<PronoteInstanceInfo>
    login(req: PronoteLoginRequest): Promise<AuthStatus>
    /** Réponse à la vérification de sécurité de Pronote (code PIN, nom de l'appareil). */
    security(answer: PronoteSecurityAnswer): Promise<AuthStatus>
    /** Connexion par l'ENT dans une fenêtre de Sacado (appli Windows seulement). */
    ent?(url: string, remember: boolean): Promise<AuthStatus>
  }
  data: {
    homework(): Promise<Fetched<HomeworkSummary[]>>
    homeworkDay(date: string): Promise<Fetched<DayEntry[]>>
    setHomeworkDone(id: number, done: boolean): Promise<void>
    timetable(from: string, to: string): Promise<Fetched<Lesson[]>>
    grades(): Promise<Fetched<GradesData>>
    messages(folder: MessageFolder): Promise<Fetched<MessageSummary[]>>
    message(id: number, folder: MessageFolder): Promise<MessageDetail>
    contacts(): Promise<Contact[]>
    sendMessage(msg: OutgoingMessage): Promise<void>
    schoolLife(): Promise<Fetched<SchoolLifeEvent[]>>
    /** Cahiers de texte du site de M. Didrit qui concernent l'élève (vide sinon). */
    teacherSites(): Promise<Fetched<TeacherSiteData[]>>
    /** Refait la détection (établissement, classe, profs) et la renvoie. */
    detectTeacherSites(): Promise<SiteDetection>
    photo(): Promise<string | null>
    download(file: Attachment, context?: DownloadContext): Promise<string>
    /** Télécharge un document du site du prof (PDF, ZIP) et l'ouvre avec l'appli du téléphone. */
    openSiteFile?(url: string): Promise<string>
  }
  tasks: {
    list(): Promise<PersonalTask[]>
    save(task: PersonalTask): Promise<PersonalTask[]>
    remove(id: string): Promise<PersonalTask[]>
  }
  ai: {
    status(): Promise<AiStatus>
    setKey(provider: AiKeyProvider, key: string): Promise<AiStatus>
    clearKey(provider: AiKeyProvider): Promise<AiStatus>
    prepare(target: RevisionTarget): Promise<PreparedContext>
    addFiles(contextId: string): Promise<PreparedContext>
    /** Contenu d'une source (document à afficher, texte du cours) pour vérifier avant de générer. */
    source(contextId: string, sourceId: string): Promise<FileContent>
    generate(req: { contextId: string; kind: RevisionKind; selected: string[]; notes: string; topic?: string; jobId: string }): Promise<RevisionDoc>
    chat(req: { docId: string; message: string; jobId: string }): Promise<RevisionDoc>
    /** Quiz ou flashcards à partir d'une fiche déjà faite (sans relire les cours) ; à chaque fois une nouvelle série. */
    practice(req: { docId: string; kind: PracticeKind; jobId: string }): Promise<RevisionDoc>
    cancel(jobId: string): Promise<void>
    localStatus(): Promise<LocalAiStatus>
    pull(model: string): Promise<void>
    cancelPull(model: string): Promise<void>
    deleteModel(model: string): Promise<LocalAiStatus>
    list(): Promise<RevisionDoc[]>
    remove(id: string): Promise<RevisionDoc[]>
  }
  /** Partage des révisions entre élèves (serveur de Sacado, suppression automatique). */
  cloud: {
    /** Profil de partage de l'appareil (null tant que l'élève n'a rien partagé ni rejoint). */
    me(): Promise<CloudProfile | null>
    setPseudo(pseudo: string): Promise<CloudProfile>
    folders(): Promise<CloudFolder[]>
    createFolder(name: string): Promise<CloudFolder>
    folder(id: string): Promise<CloudFolderDetail>
    leaveFolder(id: string): Promise<void>
    /** Code reçu d'un ami : rejoint le dossier ou ouvre la révision. */
    redeem(code: string): Promise<CodeTarget>
    /** Dépose une révision dans un dossier, ou crée un code de partage (sans dossier). */
    share(docId: string, folderId?: string): Promise<CloudItem>
    open(id: string): Promise<CloudShared>
    unshare(id: string): Promise<void>
    /** Garde une révision partagée dans « Mes révisions » (elle ne sera plus supprimée). */
    keep(id: string): Promise<RevisionDoc>
  }
  /** Sacado Cloud : sauvegarde des révisions, liée au compte EcoleDirecte. */
  library: {
    status(): Promise<LibraryStatus>
    /** Relie l'appareil au compte EcoleDirecte (vérifié par le serveur) et synchronise. */
    enable(): Promise<LibraryStatus>
    /** Arrête la sauvegarde sur cet appareil (rien n'est effacé). */
    disable(): Promise<LibraryStatus>
    sync(): Promise<LibraryStatus>
    /** Efface toutes les révisions sauvegardées sur le serveur (celles des appareils restent). */
    erase(): Promise<LibraryStatus>
  }
  /** Onglet Cloud : dossiers, fichiers et révisions rangés sur le serveur, partage de dossiers. */
  drive: {
    /** Contenu d'un dossier (sans identifiant : la racine, avec les dossiers partagés et la place utilisée). */
    list(folderId?: string): Promise<DriveListing>
    createFolder(parentId: string | null, name: string): Promise<DriveNode>
    rename(id: string, name: string): Promise<DriveNode>
    move(id: string, parentId: string | null): Promise<DriveNode>
    remove(id: string): Promise<void>
    /** Ouvre la fenêtre de choix de fichiers et les envoie dans le dossier. */
    upload(parentId: string | null): Promise<DriveNode[]>
    file(id: string): Promise<FileContent>
    /** Copie une de ses révisions dans un dossier. */
    addRevision(parentId: string | null, docId: string): Promise<DriveNode>
    revision(id: string): Promise<RevisionDoc>
    /** Garde une révision d'un dossier dans ses propres révisions. */
    keep(id: string): Promise<RevisionDoc>
    share(id: string): Promise<DriveNode>
    unshare(id: string): Promise<DriveNode>
    join(code: string): Promise<DriveNode>
    leave(id: string): Promise<void>
    setPseudo(pseudo: string): Promise<string>
  }
  cache: {
    get<T>(key: string): Promise<Fetched<T> | null>
    keys(prefix: string): Promise<string[]>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  sync: {
    now(): Promise<SyncStatus>
    status(): Promise<SyncStatus>
  }
  app: {
    openExternal(url: string): Promise<void>
    testNotification(): Promise<void>
    version(): Promise<string>
    exportCalendar(options: CalendarExportOptions): Promise<string | null>
    toggleMini(show?: boolean): Promise<boolean>
    closeMini(): Promise<void>
    /**
     * Fiche affichée → PDF A4. Windows : fichier enregistré directement (renvoie son chemin, null si
     * annulé) ; site et téléphone : fenêtre d'impression « Enregistrer en PDF » (renvoie null).
     */
    printPdf(fileName: string): Promise<string | null>
    /**
     * Enregistre un fichier fabriqué par l'appli (PDF d'une fiche) : téléchargement sur le site,
     * ouverture dans l'appli de lecture sur Android, dossier Téléchargements sur Windows.
     */
    saveFile(name: string, data: Uint8Array, mime: string): Promise<string>
  }
  on(event: 'auth-changed', cb: (status: AuthStatus) => void): () => void
  on(event: 'sync-updated', cb: (status: SyncStatus) => void): () => void
  on(event: 'navigate', cb: (target: { page: Page; params?: Record<string, string> }) => void): () => void
  on(event: 'ai-stream', cb: (e: AiStreamEvent) => void): () => void
  on(event: 'ai-pull', cb: (p: PullProgress) => void): () => void
  on(event: 'settings-changed', cb: (s: Settings) => void): () => void
  on(event: 'data-changed', cb: (what: 'tasks' | 'revisions' | 'keys') => void): () => void
}

/** Clés de cache utilisées des deux côtés. */
export const CacheKeys = {
  homework: 'homework',
  day: (date: string) => `day:${date}`,
  timetable: (from: string, to: string) => `edt:${from}:${to}`,
  grades: 'grades',
  messages: (folder: MessageFolder) => `messages:${folder}`,
  schoolLife: 'viescolaire',
  teacherSite: 'site',
  siteDetection: 'site-detect'
} as const
