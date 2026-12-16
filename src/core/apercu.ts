// Aperçu EcoleDirecte pour les autres appareils (iPhone, navigateur sans extension) : voir shared/apercu.ts.
//
// Sur l'appareil qui a EcoleDirecte (appli Windows, site avec l'extension, appli Android), après chaque synchro
// (même si une partie a échoué : on copie ce qui est là) : si l'élève a activé « Voir mes notes sur mes autres
// appareils » (réglage du compte, vérifié auprès du serveur), on copie notes, devoirs (avec « fait » et le contenu
// des jours à venir), emploi du temps de la semaine en cours et de la suivante, vie scolaire ; on compresse, on
// chiffre avec la clé de l'école liée au compte (tirée du mot de passe Sacado, inconnue du serveur) et on envoie.
// Quand : à la première synchro après l'ouverture (page chargée, appli lancée), puis au plus toutes les 15 minutes.
// La copie part si elle a changé, ou si celle du serveur a plus de 15 minutes (pour que l'iPhone affiche l'heure
// de la dernière synchro, pas celle du dernier changement). Jamais les messages ni les pièces jointes (leurs noms).
//
// Presque tout vient du cache que la synchro vient de remplir. Ce qu'elle ne lit pas est demandé ici, rarement :
// les deux semaines d'emploi du temps (au plus une fois par heure), la vie scolaire (toutes les 6 heures) et le
// texte des devoirs des 3 semaines à venir (chaque jour au plus toutes les 3 heures, 5 jours par passage).
//
// L'élève se déconnecte d'EcoleDirecte lui-même (pas une session expirée) : l'aperçu est effacé et coupé.
// Le stockage de la clé et les appels au site dépendent de la plateforme : web/apercu.ts, main/site.ts.

import { APERCU_EVERY_MS, APERCU_MAX_CHARS, type Apercu, type ApercuPushResult, type ApercuSource } from '../shared/apercu'
import { CacheKeys, type Attachment, type DayEntry, type GradesData, type HomeworkSummary, type Lesson, type SchoolLifeEvent } from '../shared/types'
import { data } from './data'
import { sealPacked, type LinkKey } from './linkCrypto'
import { log } from './platform'
import { session } from './session'
import { cache, settings } from './store'
import { sync } from './sync'
import { addDays, ymd } from './util'

export interface ApercuIO {
  /** La clé de l'école liée au compte (null : pas connecté au compte Sacado sur cet appareil). */
  readKey(): LinkKey | null
  source(): ApercuSource
  /** L'interrupteur est-il activé ? Et la date de la copie gardée (0 : aucune). 'out' : plus connecté au compte. */
  status(): Promise<{ enabled: boolean; updatedAt: number } | 'out' | null>
  /** Envoie la copie chiffrée : la date gardée par le serveur, 'off' si l'aperçu est désactivé, null en cas d'échec. */
  send(body: string, source: ApercuSource): Promise<number | 'off' | null>
  /** Efface la copie et coupe l'interrupteur. */
  erase(): Promise<void>
}

const HOUR = 3_600_000
/** Ce qui a été envoyé d'ici (dans le cache : effacé avec lui à la déconnexion ou au changement d'élève). */
const STATE_KEY = 'apercu:etat'

interface SentState {
  /** Empreinte de la dernière copie envoyée d'ici. */
  hash?: string
  /** Date gardée par le serveur pour cette copie. */
  sentAt?: number
  /** Dernière vérification (envoi ou non). */
  checkedAt?: number
}

const readState = (): SentState => cache.get<SentState>(STATE_KEY)?.data ?? {}
const writeState = (s: SentState): void => {
  cache.set(STATE_KEY, s)
}

/** Seul EcoleDirecte est copié (Pronote marche déjà partout) ; le compte de démonstration aussi, pour essayer. */
function eligible(): boolean {
  const a = session.account
  if (!session.isLoggedIn() || !a) return false
  return (a.provider ?? 'ecoledirecte') === 'ecoledirecte' || !!a.demo
}

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const fresh = (updatedAt: number | undefined, maxMs: number): boolean => !!updatedAt && Date.now() - updatedAt < maxMs

// ------------------------------------------------------------ La copie

/**
 * Contenu des jours à venir qui ont des devoirs (3 semaines, 10 jours au plus) : ce que la synchro ou l'élève a
 * déjà lu ici, relu si un devoir manque ou si c'est vieux de plus de 3 heures (5 jours par passage).
 * Des fichiers joints, seuls les noms sont gardés.
 */
async function jours(list: HomeworkSummary[]): Promise<Record<string, DayEntry[]>> {
  const today = ymd(new Date())
  const limit = ymd(addDays(new Date(), 21))
  const upcoming = list.filter((h) => h.date >= today && h.date <= limit)
  const dates = [...new Set(upcoming.map((h) => h.date))].sort().slice(0, 10)
  const out: Record<string, DayEntry[]> = {}
  let fetches = 0
  for (const date of dates) {
    let day = cache.get<DayEntry[]>(CacheKeys.day(date))
    const ids = new Set(day?.data.map((e) => e.homework?.id))
    const missing = upcoming.some((h) => h.date === date && !ids.has(h.id))
    if ((!day || missing || !fresh(day.updatedAt, 3 * HOUR)) && fetches < 5) {
      fetches++
      day = await data.homeworkDay(date).catch(() => day)
    }
    if (day?.data.length) out[date] = day.data.map(nameOnly)
  }
  return out
}

/** Nom et taille des fichiers ; l'adresse seulement pour un lien vers un site (Pronote), qui n'est pas un fichier. */
const names = (files: Attachment[]): Attachment[] =>
  files.map(({ id, name, type, size, link, url }) => ({ id, name, type, size, ...(link ? { link, url } : {}) }))

/** Les fichiers joints sans leur adresse : l'aperçu ne les ouvre pas. */
function nameOnly(e: DayEntry): DayEntry {
  return {
    ...e,
    ...(e.homework ? { homework: { ...e.homework, attachments: names(e.homework.attachments) } } : {}),
    ...(e.session ? { session: { ...e.session, attachments: names(e.session.attachments) } } : {})
  }
}

/** Semaine en cours et suivante (le week-end : les deux qui viennent), complétées par la synchro, plus récente. */
async function emploiDuTemps(): Promise<Apercu['edt']> {
  const now = new Date()
  const base = now.getDay() === 6 || now.getDay() === 0 ? addDays(now, 2) : now
  const monday = addDays(base, -((base.getDay() + 6) % 7))
  const du = ymd(monday)
  const au = ymd(addDays(monday, 13))
  let week = cache.get<Lesson[]>(CacheKeys.timetable(du, au))
  if (!fresh(week?.updatedAt, HOUR)) {
    const r = await data.timetable(du, au).catch(() => null)
    if (r) week = { data: r.data, updatedAt: r.updatedAt, stale: r.stale }
  }
  // Ce que la synchro vient de lire (aujourd'hui → 13 jours) remplace ces jours-là.
  const today = ymd(now)
  const syncEnd = ymd(addDays(now, 13))
  const recent = cache.get<Lesson[]>(CacheKeys.timetable(today, syncEnd))
  if (!week && !recent) return null
  let cours = week?.data ?? []
  if (recent && (!week || recent.updatedAt > week.updatedAt)) {
    const day = (l: Lesson): string => l.start.slice(0, 10)
    cours = [...cours.filter((l) => day(l) < today || day(l) > syncEnd), ...recent.data.filter((l) => day(l) >= du && day(l) <= au)]
  }
  cours = cours.filter((l) => l.start.slice(0, 10) >= du && l.start.slice(0, 10) <= au).sort((a, b) => a.start.localeCompare(b.start))
  return { du, au, cours }
}

async function vieScolaire(): Promise<SchoolLifeEvent[] | null> {
  const hit = cache.get<SchoolLifeEvent[]>(CacheKeys.schoolLife)
  if (fresh(hit?.updatedAt, 6 * HOUR)) return hit!.data
  const r = await data.schoolLife().catch(() => null)
  return r?.data ?? hit?.data ?? null
}

/** La copie (null : rien à copier, ou pas EcoleDirecte). */
export async function buildApercu(source: ApercuSource): Promise<Apercu | null> {
  if (!eligible()) return null
  const a = session.account!
  const modules = a.modules ?? []
  const has = (code: string): boolean => modules.length === 0 || modules.includes(code)
  const homework = has('CAHIER_DE_TEXTES') ? (cache.get<HomeworkSummary[]>(CacheKeys.homework)?.data ?? null) : null
  const { photoUrl: _photo, ...compte } = a
  const apercu: Apercu = {
    v: 1,
    at: Date.now(),
    source,
    compte: { ...compte, identifiant: '' },
    devoirs: homework,
    jours: homework ? await jours(homework) : {},
    edt: has('EDT') ? await emploiDuTemps().catch(() => null) : null,
    notes: has('NOTES') ? (cache.get<GradesData>(CacheKeys.grades)?.data ?? null) : null,
    vieScolaire: has('VIE_SCOLAIRE') ? await vieScolaire() : null,
    couleurs: settings.get().subjectHues ?? {}
  }
  if (!apercu.notes && !apercu.devoirs && !apercu.edt) return null
  return apercu
}

/** Chiffrée ; trop lourde (très rare) : sans le contenu des séances, puis sans le texte des jours, puis sans les vieilles notes. */
async function seal(k: string, apercu: Apercu): Promise<string | null> {
  let body = await sealPacked(k, apercu)
  if (body.length <= APERCU_MAX_CHARS) return body
  const noSessions = Object.fromEntries(Object.entries(apercu.jours).map(([d, list]) => [d, list.map(({ session: _s, ...e }) => e)]))
  let lighter: Apercu = { ...apercu, jours: noSessions }
  body = await sealPacked(k, lighter)
  if (body.length <= APERCU_MAX_CHARS) return body
  lighter = { ...lighter, jours: {} }
  body = await sealPacked(k, lighter)
  if (body.length <= APERCU_MAX_CHARS) return body
  const since = ymd(addDays(new Date(), -120))
  const notes = lighter.notes ? { ...lighter.notes, grades: lighter.notes.grades.filter((g) => g.date >= since) } : null
  body = await sealPacked(k, { ...lighter, notes })
  return body.length <= APERCU_MAX_CHARS ? body : null
}

// ------------------------------------------------------------ Envoi

export interface ApercuSender {
  /** À appeler une fois, au démarrage du cœur. */
  start(): void
  /** Vérifie et envoie si besoin. `force` : sans attendre 15 minutes (interrupteur qu'on vient d'activer ici). */
  push(force?: boolean): Promise<ApercuPushResult>
}

export function createApercuSender(io: ApercuIO): ApercuSender {
  let running: Promise<ApercuPushResult> | null = null

  /** Première vérification depuis l'ouverture : pas d'attente de 15 minutes (l'élève vient de charger la page). */
  let first = true

  async function run(force: boolean): Promise<ApercuPushResult> {
    const link = io.readKey()
    if (!link || !eligible()) return 'skip'
    const st = readState()
    if (!force && !first && st.checkedAt && Date.now() - st.checkedAt < APERCU_EVERY_MS) return 'skip'
    first = false
    writeState({ ...st, checkedAt: Date.now() })
    const remote = await io.status()
    if (remote === null || remote === 'out') return 'error'
    if (!remote.enabled) {
      writeState({ checkedAt: Date.now() })
      return 'off'
    }
    const source = io.source()
    const apercu = await buildApercu(source)
    if (!apercu) return 'skip'
    const { at: _at, ...content } = apercu
    // La clé compte aussi : après un changement de mot de passe, la copie repart chiffrée avec la nouvelle.
    const hash = await sha256(`${link.k}|${JSON.stringify(content)}`)
    // Même copie que la dernière envoyée d'ici, le serveur a celle-là (ou une plus récente d'un autre appareil), et
    // elle est récente. Plus vieille que 15 minutes : elle repart, pour que l'iPhone affiche la bonne heure.
    const recent = Date.now() - remote.updatedAt < APERCU_EVERY_MS
    if (hash === st.hash && remote.updatedAt > 0 && remote.updatedAt >= (st.sentAt ?? 0) && recent) return 'same'
    const body = await seal(link.k, apercu)
    if (!body) {
      log('Aperçu EcoleDirecte : trop lourd, pas envoyé')
      return 'error'
    }
    const at = await io.send(body, source)
    if (at === 'off') {
      writeState({ checkedAt: Date.now() })
      return 'off'
    }
    if (at === null) return 'error'
    writeState({ hash, sentAt: at, checkedAt: Date.now() })
    log(`Aperçu EcoleDirecte envoyé (${Math.round(body.length / 1024)} Ko chiffrés)`)
    return 'sent'
  }

  function push(force = false): Promise<ApercuPushResult> {
    if (running) return running
    running = run(force)
      .catch((e: unknown) => {
        log(`Aperçu EcoleDirecte : ${e instanceof Error ? e.message : String(e)}`)
        return 'error' as const
      })
      .finally(() => {
        running = null
      })
    return running
  }

  function start(): void {
    let wasRunning = false
    sync.on('updated', (s) => {
      // À la fin de chaque synchro, même si une partie a échoué (messagerie, vie scolaire…) : on copie ce qui est là.
      const ended = wasRunning && !s.running
      wasRunning = s.running
      if (ended) void push()
    })
    session.on('user-logout', ({ provider, demo }) => {
      // Sans clé (déconnexion du compte Sacado, qui déconnecte aussi l'école) : l'aperçu reste pour les autres appareils.
      if (!io.readKey() || (provider !== 'ecoledirecte' && !demo)) return
      void io.erase().catch(() => undefined)
    })
  }

  return { start, push }
}
