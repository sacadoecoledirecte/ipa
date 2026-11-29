// Qui est concerné par le site de M. Didrit (didrit.fr) ?
//
// Seulement les élèves de La Salle Passy Buzenval qui l'ont comme prof. On le déduit des données
// déjà reçues d'EcoleDirecte, sans rien demander à l'élève :
//  - l'établissement du compte (« … PASSY BUZENVAL ») ;
//  - le nom du prof dans l'emploi du temps, les notes, le cahier de textes ou la messagerie ;
//  - la classe (« 1ERE G3 », « TG2 », « 2NDE 5 »…) pour choisir Seconde, Première ou Terminale.
// Le résultat (avec les raisons, pour le diagnostic dans les Paramètres) est gardé en cache.

import { prettySubject } from '../shared/subjects'
import {
  CacheKeys,
  type Account,
  type Contact,
  type DayEntry,
  type GradesData,
  type Lesson,
  type SchoolLevel,
  type SiteDetection,
  type TeacherSiteData
} from '../shared/types'
import { log } from './platform'
import { cache, settings } from './store'
import { pagesFor, SITE_PAGES } from './teacherSite'

const TEACHER = /\bDIDRIT\b/
const SCHOOL = /PASSY|BUZENVAL/

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
}

const LEVEL_LABEL: Record<SchoolLevel, string> = { seconde: 'Seconde', premiere: 'Première', terminale: 'Terminale' }

export function levelLabel(level: SchoolLevel | null): string {
  return level ? LEVEL_LABEL[level] : 'classe inconnue'
}

/** « 1ERE G3 », « PREMIERE 2 », « TG1 », « TLE 3 », « 2NDE 5 »… → niveau du lycée. */
export function levelOf(...labels: string[]): SchoolLevel | null {
  for (const raw of labels) {
    const c = norm(raw).replace(/[\s_.-]+/g, ' ').trim()
    if (!c) continue
    if (/^(1|PREM)/.test(c)) return 'premiere'
    // « TG2 », « TLE 3 », mais aussi les groupes de spécialité (« TNSINF1 », « TSPE MATHS »).
    if (/^(TERM|TLE|T ?G|T ?STI|T ?STMG|T ?ST2S|T ?STL|T\d|T\b|T ?(SPE|NSI|MATH|MAEXP|EXP))/.test(c)) return 'terminale'
    if (/^(2|SECOND)/.test(c)) return 'seconde'
  }
  return null
}

/** Matière précise d'un cours (maths expertes / complémentaires d'après le code si le nom ne le dit pas). */
function subjectOf(name: string, code = ''): string {
  const pretty = prettySubject(name)
  if (pretty === 'Mathématiques' && /EXP/i.test(code)) return 'Maths expertes'
  if (pretty === 'Mathématiques' && /COMP/i.test(code)) return 'Maths complémentaires'
  return pretty
}

interface Evidence {
  subjects: Map<string, Set<string>>
  /** Groupes des cours avec M. Didrit (« 1SPE NSI ») : indice de niveau si la classe ne suffit pas. */
  groups: string[]
}

/** Cherche M. Didrit dans tout ce qui est en cache (aucune requête réseau). */
function evidence(): Evidence {
  const subjects = new Map<string, Set<string>>()
  const groups: string[] = []
  const found = (subject: string, source: string): void => {
    if (!subject || subject === 'Autre') return
    if (!subjects.has(subject)) subjects.set(subject, new Set())
    subjects.get(subject)!.add(source)
  }

  for (const key of cache.keys('edt:')) {
    for (const l of cache.get<Lesson[]>(key)?.data ?? []) {
      if (!TEACHER.test(norm(l.teacher))) continue
      found(subjectOf(l.subject, l.subjectCode), 'emploi du temps')
      if (l.group) groups.push(l.group)
    }
  }
  const grades = cache.get<GradesData>(CacheKeys.grades)?.data
  for (const p of grades?.periods ?? []) {
    for (const s of p.subjects) {
      if (s.teachers.some((t) => TEACHER.test(norm(t)))) found(subjectOf(s.name, s.code), 'notes')
    }
  }
  for (const key of cache.keys('day:')) {
    for (const e of cache.get<DayEntry[]>(key)?.data ?? []) {
      if (TEACHER.test(norm(e.teacher))) found(subjectOf(e.subject, e.subjectCode), 'cahier de textes')
    }
  }
  for (const c of cache.get<Contact[]>('contacts')?.data ?? []) {
    if (!TEACHER.test(norm(c.name)) || !c.subject) continue
    for (const s of c.subject.split(/,\s*/)) found(subjectOf(s), 'messagerie')
  }
  return { subjects, groups }
}

export function detectionNow(account: Account | null): SiteDetection {
  const previous = cache.get<SiteDetection>(CacheKeys.siteDetection)?.data
  const schoolName = account?.etablissement ?? ''
  const school = SCHOOL.test(norm(schoolName))
  const ev = evidence()
  let subjects = [...ev.subjects.keys()]
  let sources = [...new Set([...ev.subjects.values()].flatMap((s) => [...s]))]
  // Rien trouvé maintenant (vacances, données pas encore chargées) : on garde ce qu'on savait.
  if (subjects.length === 0 && previous && previous.subjects.length > 0 && previous.className === (account?.classe ?? '')) {
    subjects = previous.subjects
    sources = previous.sources
  }
  const level = levelOf(account?.classe ?? '', ...ev.groups)
  // Avoir M. Didrit comme prof suffit (il n'enseigne qu'à Passy Buzenval) ; l'établissement sert de diagnostic.
  const pages = subjects.length > 0 ? pagesFor(subjects, level) : []
  let reason: string | undefined
  if (subjects.length === 0) {
    reason = school
      ? 'M. Didrit n’apparaît pas dans ton emploi du temps, tes notes ou ton cahier de textes.'
      : 'Ce site ne concerne que les élèves de La Salle Passy Buzenval qui ont M. Didrit.'
  } else if (pages.length === 0) {
    reason = `M. Didrit ne publie pas de cahier de texte pour ${subjects.join(', ')} en ${levelLabel(level)}.`
  }
  return {
    checkedAt: Date.now(),
    school,
    schoolName,
    className: account?.classe ?? '',
    level,
    subjects,
    sources,
    pages,
    reason
  }
}

/** Recalcule la détection et la garde ; renvoie true si les pages concernées ont changé. */
export function updateDetection(account: Account | null): SiteDetection {
  const before = cache.get<SiteDetection>(CacheKeys.siteDetection)?.data
  const next = detectionNow(account)
  cache.set(CacheKeys.siteDetection, next)
  const urls = (d?: SiteDetection): string => (d?.pages ?? []).map((p) => p.url).join(' ')
  if (urls(before) !== urls(next)) {
    log(`Site du prof : ${next.pages.length ? next.pages.map((p) => p.label).join(', ') : `aucune page (${next.reason ?? '?'})`}`)
  }
  return next
}

/** Pages à lire : celles détectées (mode automatique) ou celles choisies dans les Paramètres. */
export function activeSiteUrls(): string[] {
  const s = settings.get().teacherSite
  if (!s.enabled) return []
  if (!s.auto) return s.urls
  return (cache.get<SiteDetection>(CacheKeys.siteDetection)?.data.pages ?? []).map((p) => p.url)
}

/** Sites en cache (format actuel : une liste ; l'ancien format, un seul site, est ignoré). */
export function cachedSites(): TeacherSiteData[] {
  const data = cache.get<unknown>(CacheKeys.teacherSite)?.data
  return Array.isArray(data) ? (data as TeacherSiteData[]) : []
}

export { SITE_PAGES }
