// Reformulation du cahier de texte de M. Didrit (didrit.fr), qui écrit en abrégé :
//
//   « Ch.5 TP Ex. n° 5, 6, 7 »                         → Exercices 5, 6 et 7 de la fiche de TP (chapitre 5 · HTML)
//   « -> Chercher Ch.3 Ex. n° 66 p 272 pour J. 05/11 »  → Chercher l'exercice 66 page 272 du livre
//   « Cor. Ch.3 Ex. n° 66 p 272 »                      → Correction : exercice 66 page 272 du livre
//   « Cours Ch.6 - 1°) Langage CSS »                   → Partie 1 · Langage CSS (chapitre 6 · CSS)
//   « Interrogation - 1h - Histogramme »               → Interro (1 h) : Booléens et ASCII
//
// Les documents du chapitre dont parle la ligne (fiche de TP, cours, fichiers) lui sont joints.
// Tout est calculé à l'affichage : les données déjà en cache profitent aussi de la reformulation.

import type { SiteChapter, SiteLine, SiteLink, SiteSession, TeacherSiteData } from './types'

/**
 * devoir : à faire à la maison (« -> Chercher… ») · afinir : exercices commencés en classe, à terminer ·
 * chapitre : début d'un chapitre · cours : partie du cours vue en classe · correction : faite en classe ·
 * classe : autre activité en classe · interro : interro ou devoir surveillé · evenement : « << Journée… >> ».
 */
export type ClearKind = 'devoir' | 'afinir' | 'chapitre' | 'cours' | 'correction' | 'classe' | 'interro' | 'evenement'

export interface SiteFile {
  label: string
  url: string
  type: 'pdf' | 'zip' | 'image' | 'video' | 'site'
}

export interface ClearLine {
  kind: ClearKind
  /** Phrase claire, sans abréviation. */
  title: string
  /** Précision affichée sous la phrase. */
  note?: string
  chapter?: SiteChapter
  /** Numéro de chapitre écrit par le prof (« Ch.5 »). */
  chapterNum?: number
  /** Pièces jointes : documents cités par la ligne et documents du chapitre. */
  files: SiteFile[]
  /** À cocher dans « À faire ». */
  todo: boolean
}

export const CLEAR_KIND_LABEL: Record<ClearKind, string> = {
  devoir: 'À faire',
  afinir: 'À terminer',
  chapitre: 'Nouveau chapitre',
  cours: 'Cours',
  correction: 'Correction',
  classe: 'En classe',
  interro: 'Interro',
  evenement: 'Info'
}

// ------------------------------------------------------------------ Outils

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

/** « -> » et « <-> » écrits au clavier → vraies flèches. */
function arrows(s: string): string {
  return s.replace(/<->/g, '↔').replace(/-+>/g, '→')
}

/** [« 5 », « 6 », « 7 »] → « 5, 6 et 7 ». */
function joinFr(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`
}


export function fileType(url: string): SiteFile['type'] {
  const path = url.toLowerCase().split(/[?#]/)[0] ?? ''
  if (path.endsWith('.pdf')) return 'pdf'
  if (/\.(zip|rar|7z)$/.test(path)) return 'zip'
  if (/\.(gif|png|jpe?g|webp|svg)$/.test(path)) return 'image'
  if (/youtube\.com|youtu\.be|vimeo\.com|\.(mp4|webm)$/.test(path)) return 'video'
  return 'site'
}

function fileLabel(label: string, chapter?: number): string {
  const l = norm(label.trim())
  const ch = chapter ? ` · ch. ${chapter}` : ''
  if (l === 'cours') return `Cours${ch}`
  if (l === 'tp') return `Fiche de TP${ch}`
  if (/^fichiers?$/.test(l)) return `Fichiers du TP${ch}`
  if (/^tuto/.test(l)) return `Tuto${ch}`
  if (/^(interrogation|interro|devoir|sujet)/.test(l)) return 'Sujet'
  if (/^histogramme/.test(l)) return 'Histogramme des notes'
  return cap(label.trim())
}

function toFiles(links: SiteLink[], chapter?: number): SiteFile[] {
  return links.map((l) => ({ label: fileLabel(l.label, chapter), url: l.url, type: fileType(l.url) }))
}

function uniqueFiles(files: SiteFile[]): SiteFile[] {
  const seen = new Set<string>()
  return files.filter((f) => !seen.has(f.url) && seen.add(f.url))
}

/**
 * Chapitre n° `n` du site : d'après le nom des fichiers (« 1NSI_C05.pdf », « TS_C03.pdf »), plus sûr que
 * la position dans la liste (en Terminale, des tutos s'intercalent entre les chapitres).
 */
export function findChapter(site: TeacherSiteData, n: number | undefined): SiteChapter | undefined {
  if (!n) return undefined
  const byFile = (letter: string): SiteChapter | undefined =>
    site.chapters.find((c) => c.links.some((l) => new RegExp(`_${letter}0*${n}\\.(pdf|zip)$`, 'i').test(l.url)))
  return byFile('C') ?? byFile('T') ?? site.chapters.find((c) => c.number === n)
}

/** Documents d'un chapitre, la fiche de TP d'abord si la ligne parle du TP. */
function chapterFiles(chapter: SiteChapter | undefined, n: number | undefined, tpFirst: boolean, onlyCours = false): SiteFile[] {
  if (!chapter) return []
  const rank = (l: SiteLink): number => {
    const x = norm(l.label)
    if (x === 'tp') return tpFirst ? 0 : 1
    if (x === 'cours') return tpFirst ? 1 : 0
    return 2
  }
  const links = [...chapter.links].sort((a, b) => rank(a) - rank(b))
  return toFiles(onlyCours ? links.filter((l) => norm(l.label) === 'cours') : links, n)
}

/**
 * « CSS : cours, TP et fichiers » → « CSS » ; « Continuité, dérivabilité. cours » → « Continuité, dérivabilité » :
 * la fin de phrase qui ne fait que nommer les liens (devenus pièces jointes) est retirée.
 */
function stripLinkLabels(text: string, links: SiteLink[]): string {
  if (links.length === 0) return text
  // Les noms de liens, et les mots qui désignent les documents d'un chapitre (même si un lien manque).
  const labels = new Set([...links.map((l) => norm(l.label.trim())), 'cours', 'tp', 'td', 'fichiers', 'fichier', 'corrige', 'corriges'])
  const m = /^(.*\S)\s*(?::|\.\s)\s*([^:]+)$/.exec(text)
  if (!m) return text
  const tokens = norm(m[2]!)
    .split(/\s*(?:,|;|\bet\b)\s*/)
    .map((x) => x.trim())
    .filter(Boolean)
  return tokens.length > 0 && tokens.every((t) => labels.has(t)) ? m[1]!.replace(/[\s,.;:-]+$/, '') : text
}

// ---------------------------------------------------------------- Exercices

interface ExRef {
  /** « exercice 66 page 272 », « exercices 5, 6 et 7 », « exercices de limites du cours » */
  text: string
  plural: boolean
}

/** « Ex. n° 113, 115 p 212 + n°81 p 274 », « Ex. limites du cours » → références lisibles. */
function exerciseRefs(rest: string): { refs: ExRef[]; book: boolean } {
  const refs: ExRef[] = []
  let book = false
  for (const raw of rest.split(/\s+\+\s+(?=n\s*[°º]|ex\b|ex\.|exercices?\b)/i)) {
    const p = raw.replace(/^ex(?:ercices?|o)?\s*\.?\s*:?\s*/i, '').trim()
    if (!p) continue
    const m = /^n\s*[°º]\s*(.+?)(?:\s*,?\s+p\.?\s*(\d+))?$/i.exec(p)
    if (m) {
      const items = m[1]!
        .split(/\s*,\s*|\s+et\s+/)
        .map((x) => arrows(x.trim()))
        .filter(Boolean)
      const plural = items.length > 1
      if (m[2]) book = true
      refs.push({ text: `${plural ? 'exercices' : 'exercice'} ${joinFr(items)}${m[2] ? ` page ${m[2]}` : ''}`, plural })
    } else if (/^[a-zà-ÿ]/i.test(p)) {
      refs.push({ text: `exercices de ${arrows(p.charAt(0).toLowerCase() + p.slice(1))}`, plural: true })
    } else {
      refs.push({ text: `exercice ${arrows(p)}`, plural: false })
    }
  }
  return { refs, book }
}

function refsPhrase(refs: ExRef[], book: boolean, article: boolean): string {
  const parts = refs.map((r) => (article ? `${r.plural ? 'les' : 'l’'}${r.plural ? ' ' : ''}${r.text}` : r.text))
  return `${joinFr(parts)}${book ? ' du livre' : ''}`
}

const EX_START = /^(ex\b|ex\.|exo|exercices?\b|n\s*[°º])/i
const VERBS = new Set([
  'chercher', 'finir', 'terminer', 'faire', 'refaire', 'rediger', 'apprendre', 'reviser', 'preparer', 'lire',
  'completer', 'rendre', 'envoyer', 'regarder', 'relire', 'corriger'
])

// ------------------------------------------------------------------ Analyse

const arrowPages = new WeakMap<TeacherSiteData, boolean>()

/**
 * Le prof marque-t-il les devoirs d'une flèche (« -> Chercher… ») sur cette page ? Si oui, les exercices
 * sans flèche ont été faits en classe ; sinon (NSI), les exercices du TP sont à terminer pour le cours suivant.
 */
function usesArrows(site: TeacherSiteData): boolean {
  let v = arrowPages.get(site)
  if (v === undefined) {
    v = site.sessions.some((s) => s.lines.some((l) => /^\s*-+>/.test(l.text)))
    arrowPages.set(site, v)
  }
  return v
}

const memo = new WeakMap<TeacherSiteData, Map<string, ClearLine>>()

/** La ligne reformulée, avec ses pièces jointes. */
export function clarifyLine(site: TeacherSiteData, line: SiteLine): ClearLine {
  let cache = memo.get(site)
  if (!cache) memo.set(site, (cache = new Map()))
  const key = `${line.id}|${line.text}`
  let c = cache.get(key)
  if (!c) {
    c = clarifyRaw(site, line)
    const m = /\bch(?:ap(?:itre)?)?\s*\.?\s*(\d+)\b/i.exec(line.text) ?? /^cours\s*-\s*(\d+)\./i.exec(line.text)
    if (m) c = { ...c, chapterNum: Number(m[1]) }
    cache.set(key, c)
  }
  return c
}

function clarifyRaw(site: TeacherSiteData, line: SiteLine): ClearLine {
  const raw = line.text.replace(/\s+/g, ' ').trim()
  const own = toFiles(line.links)

  // « << Journée pédagogique >> », « << Cours supprimé : Evaluation nationale >> »
  const ev = /^<<\s*(.*?)\s*>>$/.exec(raw)
  if (ev) return { kind: 'evenement', title: cap(ev[1]!), files: own, todo: false }

  let t = raw
  const arrow = /^-+>\s*/.test(t)
  t = t.replace(/^-+>\s*/, '')
  // La date limite (« pour J. 05/11 ») est affichée à part.
  t = t.replace(/\s*\bpour\s+(?:le\s+)?(?:[a-zéû]{1,8}\.?\s*)?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*$/i, '')

  // Interro ou devoir surveillé : « Interrogation - 1h - Histogramme »
  const test = /^(interrogation|interro|devoir|ds|contr[ôo]le|[ée]valuation)\b\s*(?:-\s*(\d+)\s*h\s*(\d+)?)?/i.exec(t)
  if (test && (line.kind === 'interro' || test[2])) {
    const name = /^devoir|^ds/i.test(test[1]!) ? 'Devoir surveillé' : /^interro/i.test(test[1]!) ? 'Interro' : cap(test[1]!)
    const duration = test[2] ? ` (${test[2]} h${test[3] ? ` ${test[3]}` : ''})` : ''
    const date = line.id.slice(0, 10)
    const topic = site.tests.find((x) => x.date === date || (x.date > date && x.date <= addDaysYmd(date, 3)))?.topic
    return {
      kind: 'interro',
      title: `${name}${duration}${topic ? ` : ${topic}` : ''}`,
      files: own,
      todo: false
    }
  }

  // Chapitre : « Ch.5 », « Ch 5 »
  let n: number | undefined
  const ch = /\bch(?:ap(?:itre)?)?\s*\.?\s*(\d+)\b\s*/i.exec(t)
  if (ch) {
    n = Number(ch[1])
    t = `${t.slice(0, ch.index)} ${t.slice(ch.index + ch[0].length)}`.replace(/\s+/g, ' ').trim()
  }

  // Cours : « Cours Ch.6 - 1°) Langage CSS », « Cours Ch.6 - CSS : cours, TP et fichiers », « Cours - 2. Réseaux : cours »
  if (/^cours\b/i.test(t)) {
    let rest = t.replace(/^cours\b\s*/i, '').replace(/^-\s*/, '').trim()
    if (n === undefined) {
      const num = /^(\d+)\.\s*/.exec(rest)
      if (num) {
        n = Number(num[1])
        rest = rest.slice(num[0].length)
      }
    }
    const chapter = findChapter(site, n)
    const part = /^(\d+)\s*°\s*\)\s*(.*)$/.exec(rest)
    if (part) {
      const body = arrows(part[2]!.trim())
      const title = !body ? `Partie ${part[1]}` : /^\(fin\)$/i.test(body) ? `Partie ${part[1]} (fin)` : `Partie ${part[1]} · ${body}`
      return { kind: 'cours', title, chapter, files: uniqueFiles([...own, ...chapterFiles(chapter, n, false, true)]), todo: false }
    }
    const name = arrows(stripLinkLabels(rest, line.links)) || chapter?.title || 'Nouveau chapitre'
    return {
      kind: 'chapitre',
      title: n ? `Chapitre ${n} : ${name}` : cap(name),
      chapter,
      files: uniqueFiles([...toFiles(line.links, n), ...chapterFiles(chapter, n, false)]),
      todo: false
    }
  }

  const chapter = findChapter(site, n)
  const tp = /^tp\b/i.test(t)
  if (tp) t = t.replace(/^tp\b\s*/i, '')
  const docs = (): SiteFile[] => uniqueFiles([...own, ...chapterFiles(chapter, n, tp)])

  // Correction faite en classe : « Cor. Ex. n° 66 p 272 »
  const cor = /^cor(?:r?ection|rig[ée]s?)?\b\.?\s*/i.exec(t)
  if (cor) {
    const rest = t.slice(cor[0].length)
    const { refs, book } = exerciseRefs(rest)
    const what = refs.length ? refsPhrase(refs, book, false) : arrows(rest)
    return { kind: 'correction', title: `Correction : ${what || 'exercices'}`, note: 'Faite en classe', chapter, files: docs(), todo: false }
  }

  // Travail à la maison : « -> Chercher Ex. n° 66 p 272 », « Apprendre le cours »
  const verbM = /^([a-zàâçéèêëîïôûùü]+)\b\s*/i.exec(t)
  const verb = verbM && VERBS.has(norm(verbM[1]!)) ? cap(verbM[1]!.toLowerCase()) : null
  if (arrow || verb) {
    let rest = verb ? t.slice(verbM![0].length) : t
    let tpWord = tp
    if (/^tp\b/i.test(rest)) {
      tpWord = true
      rest = rest.replace(/^tp\b\s*/i, '')
    }
    let what: string
    if (EX_START.test(rest)) {
      const { refs, book } = exerciseRefs(rest)
      what = `${refsPhrase(refs, book, true)}${tpWord ? ' de la fiche de TP' : ''}`
    } else {
      what = arrows(rest)
    }
    return {
      kind: 'devoir',
      title: `${verb ?? 'Faire'} ${what}`.trim(),
      chapter,
      files: uniqueFiles([...own, ...chapterFiles(chapter, n, tpWord)]),
      todo: true
    }
  }

  // Exercices faits en classe (ou à terminer, quand le prof ne met pas de flèche aux devoirs).
  if (tp && /^\(?fin\)?$/i.test(t)) {
    return { kind: 'classe', title: 'Fin du TP', chapter, files: docs(), todo: false }
  }
  if (EX_START.test(t) || tp) {
    const { refs, book } = exerciseRefs(t)
    const what = refs.length ? cap(refsPhrase(refs, book, false)) : tp ? 'Exercices' : cap(arrows(t))
    const title = `${what}${tp ? ' de la fiche de TP' : ''}`
    const numbered = /n\s*[°º]/i.test(t)
    if (!usesArrows(site) && numbered) {
      return {
        kind: 'afinir',
        title,
        note: 'Commencés en classe : à terminer si tu n’as pas fini',
        chapter,
        files: docs(),
        todo: true
      }
    }
    return { kind: 'classe', title, chapter, files: docs(), todo: false }
  }

  // Le reste : activité en classe (« Suivi des miniprojets », « Lancement des miniprojets : Consignes »).
  const title = cap(arrows(stripLinkLabels(t, line.links))) || cap(arrows(raw))
  return { kind: 'classe', title, chapter, files: uniqueFiles([...own, ...(chapter ? chapterFiles(chapter, n, false) : [])]), todo: false }
}

/** La ligne est-elle un travail à faire (case à cocher) ? */
export function isSiteTodo(site: TeacherSiteData, line: SiteLine): boolean {
  return clarifyLine(site, line).todo
}

export interface ClearGroup {
  /** Plusieurs parties de cours du même chapitre sont regroupées. */
  kind: ClearKind
  lines: Array<{ line: SiteLine; clear: ClearLine }>
}

/** Lignes d'une séance reformulées ; les parties de cours d'un même chapitre sont regroupées. */
export function clarifySession(site: TeacherSiteData, session: SiteSession): ClearGroup[] {
  const out: ClearGroup[] = []
  for (const line of session.lines) {
    const clear = clarifyLine(site, line)
    const last = out[out.length - 1]
    const prev = last?.lines[last.lines.length - 1]?.clear
    const sameChapter = !!prev && prev.chapter?.number === clear.chapter?.number
    if (last && clear.kind === 'cours' && (last.kind === 'cours' || last.kind === 'chapitre') && sameChapter) {
      last.lines.push({ line, clear })
    } else {
      out.push({ kind: clear.kind, lines: [{ line, clear }] })
    }
  }
  return out
}

function addDaysYmd(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const x = new Date(y!, m! - 1, d! + n)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

/** Documents d'un chapitre (« Cours », « Fiche de TP », « Fichiers du TP »). */
export function chapterDocs(c: SiteChapter): SiteFile[] {
  return toFiles(c.links)
}

/** Le texte reformulé dit-il autre chose que le texte du prof ? (sinon, inutile d'afficher les deux) */
export function isReworded(clear: ClearLine, original: string): boolean {
  const flat = (s: string): string => norm(s).replace(/[^a-z0-9]+/g, '')
  return flat(clear.title) !== flat(original.replace(/^<<|>>$/g, ''))
}

/** « Chapitre 5 · HTML » (le numéro est celui écrit par le prof). */
export function chapterLabel(c: ClearLine): string {
  const n = c.chapterNum ?? c.chapter?.number
  if (!n) return ''
  return c.chapter ? `Chapitre ${n} · ${c.chapter.title}` : `Chapitre ${n}`
}
