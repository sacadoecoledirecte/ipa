// Lecture du site d'un prof qui publie son cahier de texte : https://didrit.fr (M. Didrit, NSI).
//
// Les pages sont faites avec openElement : chaque bloc est un <div class="BaseDiv … OEWELabel">
// (titre) ou « OEWEText » (texte), dont le contenu est dans un <span class="ContentBox">.
// On repère les titres (« Cahier de texte… », « Textes d'interros et de devoirs », « Cours et TP… »,
// « Emploi du temps ») et on lit le bloc de texte qui suit. Tout est fait par expressions
// régulières pour tourner aussi bien dans Node (appli Windows) que dans un navigateur.

import { prettySubject } from '../shared/subjects'
import type {
  SchoolLevel,
  SiteChapter,
  SiteLine,
  SiteLineKind,
  SiteLink,
  SitePage,
  SiteSession,
  SiteTest,
  TeacherSiteData
} from '../shared/types'
import { platform } from './platform'
import { addDays, parseYmd, ymd } from './util'

// ---------------------------------------------------------- Pages connues

/** Les cahiers de texte de M. Didrit (La Salle Passy Buzenval), un par classe et par matière. */
export const SITE_PAGES: SitePage[] = [
  { url: 'https://didrit.fr/SNT_2.htm', label: 'Seconde · SNT', subject: 'SNT', level: 'seconde' },
  { url: 'https://didrit.fr/NSI_1.htm', label: 'Première · NSI', subject: 'NSI', level: 'premiere' },
  { url: 'https://didrit.fr/NSI_T.htm', label: 'Terminale · NSI', subject: 'NSI', level: 'terminale' },
  { url: 'https://didrit.fr/Maths_T.htm', label: 'Terminale · Maths spé', subject: 'Mathématiques', level: 'terminale' },
  { url: 'https://didrit.fr/Maths_TE.htm', label: 'Terminale · Maths expertes', subject: 'Maths expertes', level: 'terminale' }
]

/** Libellé court d'une page (« NSI », « Maths expertes ») pour les onglets. */
export function pageLabel(url: string, fallback = ''): string {
  const page = SITE_PAGES.find((p) => p.url === url)
  if (!page) return fallback
  return page.subject === 'Mathématiques' ? 'Maths spé' : page.subject
}

// ------------------------------------------------------------- HTML → texte

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘',
  ldquo: '“', rdquo: '”', hellip: '…', deg: '°', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', ecirc: 'ê',
  euml: 'ë', agrave: 'à', acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ucirc: 'û', ugrave: 'ù',
  Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç', oelig: 'œ', euro: '€', middot: '·', times: '×'
}

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name] ?? m)
}

function clean(s: string): string {
  return decode(s.replace(/<[^>]+>/g, ''))
    .replace(/[ \s]+/g, ' ')
    .trim()
}

/** Texte d'un bloc, une ligne par <br>, paragraphe ou élément de liste. */
function blockText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h\d)>/gi, '\n')
    .split('\n')
    .map(clean)
    .filter(Boolean)
    .join('\n')
}

/** Contenu d'un élément dont la balise ouvrante se termine à `from` (balises <span> imbriquées comprises). */
function innerSpan(html: string, from: number): string {
  const re = /<(\/?)span\b[^>]*>/gi
  re.lastIndex = from
  let depth = 1
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return html.slice(from, m.index)
  }
  return html.slice(from)
}

interface Block {
  type: 'label' | 'text'
  html: string
  text: string
}

function blocks(html: string): Block[] {
  const out: Block[] = []
  const re = /<div\b[^>]*class="BaseDiv[^"]*\b(OEWELabel|OEWEText)\b[^"]*"[^>]*>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const box = /<span\b[^>]*class="[^"]*\bContentBox\b[^"]*"[^>]*>/gi
    box.lastIndex = re.lastIndex
    const b = box.exec(html)
    if (!b) continue
    // Le ContentBox doit appartenir à ce bloc (avant le bloc suivant).
    const next = html.slice(re.lastIndex).search(/<div\b[^>]*class="BaseDiv/i)
    if (next >= 0 && b.index > re.lastIndex + next) continue
    const inner = innerSpan(html, box.lastIndex)
    out.push({ type: m[1] === 'OEWELabel' ? 'label' : 'text', html: inner, text: blockText(inner) })
  }
  return out
}

/** Bloc de texte qui suit le premier titre correspondant. */
function sectionAfter(list: Block[], title: RegExp): Block | undefined {
  const i = list.findIndex((b) => b.type === 'label' && title.test(b.text))
  if (i < 0) return undefined
  return list.slice(i + 1).find((b) => b.type === 'text' && b.text.trim() !== '')
}

interface Line {
  text: string
  links: SiteLink[]
}

/** Découpe un bloc en lignes (<br>, paragraphes, éléments de liste) en gardant les liens. */
function lines(html: string, base: string): Line[] {
  const found: SiteLink[] = []
  const marked = html.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
    const text = clean(label)
    // Garder les espaces au bord du lien (« <a>TP </a>et » → « TP et »).
    const lead = /^(\s|&nbsp;)/.test(label) ? ' ' : ''
    const trail = /(\s|&nbsp;)$/.test(label) ? ' ' : ''
    let url = ''
    try {
      const u = new URL(decode(href), base)
      if (u.protocol === 'https:' || u.protocol === 'http:') url = u.toString()
    } catch {
      /* lien invalide */
    }
    if (!url) return `${lead}${text}${trail}`
    found.push({ label: text || 'Lien', url })
    return `${lead}\u0001${found.length - 1}\u0002${text}${trail}`
  })
  const raw = marked
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h\d)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n')
    .split('\n')
  return raw.map((chunk) => {
    const links: SiteLink[] = []
    const withoutMarks = chunk.replace(/\u0001(\d+)\u0002/g, (_, i: string) => {
      const l = found[Number(i)]
      if (l) links.push(l)
      return ''
    })
    return { text: clean(withoutMarks), links }
  })
}

// ------------------------------------------------------------------ Analyse

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']

function normalized(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

function fullYear(y: string): number {
  const n = Number(y)
  return y.length <= 2 ? 2000 + n : n
}

function isoDate(d: string, m: string, y: string): string | null {
  const date = new Date(fullYear(y), Number(m) - 1, Number(d))
  if (Number.isNaN(date.getTime()) || date.getDate() !== Number(d)) return null
  return ymd(date)
}

export function hashText(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

function kindOf(text: string): SiteLineKind {
  const t = normalized(text)
  if (/interro|devoir surveille|\bds\b|controle|evaluation/.test(t)) return 'interro'
  // « Ch.5 TP Ex. n° 5, 6 », « -> Finir Ch.2 Ex. n° 45 p 92 », « Chercher… », « Apprendre… »
  if (/\bex(\.|o|ercices?)?\s*(n|\d)|\btp ex|exercices?\b|^->|^(finir|chercher|faire|rediger|apprendre|reviser|preparer)\b/.test(t)) {
    return 'exercices'
  }
  if (/^cours\b/.test(t)) return 'cours'
  return 'info'
}

const DAY_ABBR: Record<string, number> = { l: 1, lu: 1, lun: 1, ma: 2, mar: 2, me: 3, mer: 3, j: 4, je: 4, jeu: 4, v: 5, ve: 5, ven: 5, s: 6, sa: 6, sam: 6 }

/** « pour L. 12/10 », « pour le 14/10 », « pour lundi 12/10/26 » → date (l'année est déduite de la séance). */
function dueHint(text: string, sessionDate: string): string | undefined {
  const m = /\bpour\s+(?:le\s+)?(?:([a-z]{1,8})\.?\s*)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/i.exec(normalized(text))
  if (!m) return undefined
  if (m[1] && !(m[1] in DAY_ABBR) && !DAYS.includes(m[1])) return undefined
  const session = parseYmd(sessionDate)
  let year = m[4] ? fullYear(m[4]) : session.getFullYear()
  // Séance en décembre, devoir « pour le 05/01 » : l'année suivante.
  if (!m[4] && Number(m[3]) < session.getMonth() + 1 - 6) year++
  const date = isoDate(m[2]!, m[3]!, String(year))
  return date && date >= sessionDate ? date : undefined
}

const HEADER = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\s*:?\s*(.*)$/i

function parseSessions(block: Block | undefined, base: string, classDays: number[]): SiteSession[] {
  if (!block) return []
  const sessions: Array<{ date: string; lines: SiteLine[] }> = []
  let current: { date: string; lines: SiteLine[] } | null = null
  const add = (text: string, links: SiteLink[]): void => {
    // Lignes sans contenu (« - ») ignorées.
    if (!current || !/[\p{L}\d]/u.test(text)) return
    const kind = kindOf(text)
    const due = kind === 'exercices' ? dueHint(text, current.date) : undefined
    current.lines.push({ id: `${current.date}:${hashText(text)}`, text, kind, links, ...(due ? { due } : {}) })
  }
  for (const l of lines(block.html, base)) {
    const h = HEADER.exec(l.text)
    if (h) {
      const date = isoDate(h[2]!, h[3]!, h[4]!)
      current = date ? { date, lines: [] } : null
      if (current) {
        sessions.push(current)
        add(h[5]!.trim(), l.links)
      }
      continue
    }
    // Une ligne vide termine la séance : ce qui suit sans date (« << Début de l'année >> ») est ignoré.
    if (!l.text) {
      current = null
      continue
    }
    add(l.text, l.links)
  }
  const days = classDays.length ? classDays : [...new Set(sessions.map((s) => parseYmd(s.date).getDay() || 7))]
  return sessions
    .filter((s) => s.lines.length > 0)
    .map((s) => {
      let next: string | undefined
      if (days.length) {
        for (let i = 1; i <= 14; i++) {
          const d = addDays(parseYmd(s.date), i)
          if (days.includes(d.getDay() || 7)) {
            next = ymd(d)
            break
          }
        }
      }
      return { date: s.date, hash: hashText(s.lines.map((x) => x.text).join('|')), lines: s.lines, nextClass: next }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}

function parseTests(block: Block | undefined, base: string): SiteTest[] {
  if (!block) return []
  const out: SiteTest[] = []
  let current: { date: string; texts: string[]; links: SiteLink[] } | null = null
  const flush = (): void => {
    if (current && current.texts.length) {
      const title = current.texts[0]!.replace(/\s*-\s*Histogramme\s*$/i, '').trim()
      const topic = current.texts.slice(1).join(' · ')
      out.push({ id: `${current.date}#${hashText(title + topic)}`, date: current.date, title, topic, links: current.links })
    }
    current = null
  }
  for (const l of lines(block.html, base)) {
    const d = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(l.text)
    if (d) {
      flush()
      const date = isoDate(d[1]!, d[2]!, d[3]!)
      if (date) current = { date, texts: [], links: [] }
      continue
    }
    if (!l.text) {
      flush()
      continue
    }
    if (current) {
      current.texts.push(l.text)
      current.links.push(...l.links)
    }
  }
  flush()
  return out.sort((a, b) => b.date.localeCompare(a.date))
}

function prettyLinkLabel(label: string): string {
  const t = label.trim()
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseChapters(block: Block | undefined, base: string): SiteChapter[] {
  if (!block) return []
  const out: SiteChapter[] = []
  for (const l of lines(block.html, base)) {
    if (!l.text) continue
    // « Numération : cours et TP » (Première) ou « BdD SQL. cours » (Terminale) : on garde le titre.
    let title = l.text
    if (title.includes(':')) title = title.split(':')[0]!
    else for (const x of [...l.links].reverse()) title = title.replace(new RegExp(`\\s*${escapeRegExp(x.label)}\\s*$`), '')
    title = title.replace(/^[•\-–]\s*/, '').replace(/[.\s]+$/, '').trim()
    if (!title) continue
    out.push({
      number: out.length + 1,
      title,
      links: l.links.map((x) => ({ label: prettyLinkLabel(x.label), url: x.url }))
    })
  }
  return out
}

function parseClassDays(block: Block | undefined): { schedule: string[]; days: number[] } {
  if (!block) return { schedule: [], days: [] }
  const schedule = block.text
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => /\d/.test(s))
  const days = new Set<number>()
  for (const s of schedule) {
    const i = DAYS.indexOf(normalized(s.split(/[\s:]/)[0] ?? ''))
    if (i >= 0) days.add(i || 7)
  }
  return { schedule, days: [...days].sort() }
}

export function parseTeacherSite(html: string, url: string): TeacherSiteData {
  const body = html.slice(Math.max(0, html.search(/<body\b/i)))
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
  const list = blocks(body)
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(body)
  const title = h1 ? clean(h1[1]!) : ''
  const { schedule, days } = parseClassDays(sectionAfter(list, /^emploi du temps/i))

  let cahier = sectionAfter(list, /^cahier de texte/i)
  if (!cahier) {
    // Repli : le bloc qui contient le plus de dates de séance.
    const score = (b: Block): number => b.text.split('\n').filter((l) => HEADER.test(l.trim())).length
    cahier = list.filter((b) => b.type === 'text').sort((a, b) => score(b) - score(a))[0]
    if (cahier && score(cahier) === 0) cahier = undefined
  }

  const sessions = parseSessions(cahier, url, days)
  const tests = parseTests(sectionAfter(list, /interros?.*devoirs|textes d.interro/i), url)
  const chapters = parseChapters(sectionAfter(list, /^cours\b/i), url)
  // Une page vide (pas de cours cette année) reste valable ; seul un autre format est refusé.
  if (list.length === 0 || (!title && sessions.length === 0 && tests.length === 0 && chapters.length === 0)) {
    throw new Error('Cette page ne ressemble pas à un cahier de texte de didrit.fr.')
  }
  const host = new URL(url).hostname.replace(/^www\./, '')
  const subjectHint = /N\.?\s?S\.?\s?I/i.test(title)
    ? 'NSI'
    : /S\.?\s?N\.?\s?T/i.test(title)
      ? 'SNT'
      : /math.*expert/i.test(title)
        ? 'MATHEMATIQUES EXPERTES'
        : /math/i.test(title)
          ? 'MATHEMATIQUES'
          : title
  const subject = prettySubject(subjectHint)
  return {
    url,
    label: pageLabel(url, subject === 'Mathématiques' ? 'Maths spé' : subject),
    title: title || 'Site du prof',
    teacher: host === 'didrit.fr' ? 'M. Didrit' : host,
    subject,
    schedule,
    classDays: days,
    sessions,
    tests,
    chapters
  }
}

export async function fetchTeacherSite(url: string): Promise<TeacherSiteData> {
  let res
  try {
    res = await platform().http({ url, method: 'GET', headers: { Accept: 'text/html' }, timeoutMs: 20_000 })
  } catch {
    throw new Error('Impossible de joindre le site du prof. Vérifie ta connexion internet.')
  }
  if (res.status !== 200) throw new Error(`Le site du prof ne répond pas (HTTP ${res.status}).`)
  return parseTeacherSite(res.text, url)
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  zip: 'application/zip',
  gif: 'image/gif',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg'
}

/** Télécharge un document de didrit.fr (fiche de TP, cours…) et l'ouvre avec l'appli de l'appareil. */
export async function downloadSiteFile(url: string): Promise<string> {
  const u = new URL(url)
  if (!/^https?:$/.test(u.protocol) || !/^(www\.)?didrit\.fr$/i.test(u.hostname)) throw new Error('Document non autorisé.')
  u.protocol = 'https:'
  let res
  try {
    res = await platform().http({ url: u.toString(), method: 'GET', binary: true, timeoutMs: 30_000 })
  } catch {
    throw new Error('Impossible de télécharger le document. Vérifie ta connexion internet.')
  }
  if (res.status !== 200 || !res.bytes) throw new Error(`Le document n’est pas disponible (HTTP ${res.status}).`)
  const name = decodeURIComponent(u.pathname.split('/').pop() || 'document').replace(/[\\/:*?"<>|]/g, '_')
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const mime = (res.headers['content-type'] ?? '').split(';')[0]!.trim()
  return platform().saveFile(name, res.bytes, mime && mime !== 'application/octet-stream' ? mime : (MIME[ext] ?? 'application/octet-stream'))
}

// --------------------------------------------------------- Pour les révisions

/** Chapitres dont le titre apparaît dans le sujet d'une interro (« Booléens et ASCII »). */
export function chaptersForTopic(site: TeacherSiteData, topic: string): SiteChapter[] {
  const words = normalized(topic)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['les', 'des', 'une', 'pour', 'avec', 'sur'].includes(w))
  if (words.length === 0) return []
  return site.chapters.filter((c) => {
    const t = normalized(c.title)
    return words.some((w) => t.includes(w) || (w.length >= 5 && t.includes(w.slice(0, -1))))
  })
}

/** Le site concerne-t-il cette matière ? (NSI ↔ « NUMERIQUE ET SCIENCES INFORMATIQUES »…) */
export function siteMatchesSubject(site: TeacherSiteData, subject: string): boolean {
  return prettySubject(subject) === site.subject || subject === site.subject
}

/** Pages correspondant à des matières et à un niveau (niveau inconnu : toutes celles de la matière). */
export function pagesFor(subjects: string[], level: SchoolLevel | null): SitePage[] {
  return SITE_PAGES.filter((p) => subjects.includes(p.subject) && (level === null || p.level === level))
}
