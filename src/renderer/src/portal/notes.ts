// Résumé des notes et de ce qui a été vu en classe, pour les conseils de révision du portail.
//
// L'appli « Mon école » (EcoleDirecte ou Pronote, /ecole) l'écrit sur l'appareil quand l'élève y est
// connecté ; le portail le lit (conseils.ts). Rien de tout ça n'est envoyé au serveur de Sacado.

import type { EdApi, GradesData } from '../../../shared/types'

export interface NoteResume {
  matiere: string
  titre: string
  /** Note ramenée sur 20. */
  note: number
  /** Moyenne de la classe à ce devoir, sur 20. */
  classe: number | null
  /** AAAA-MM-JJ */
  date: string
  coef: number
}

export interface MoyenneResume {
  matiere: string
  eleve: number | null
  classe: number | null
}

/** Ce qui a été fait en classe un jour donné, dans une matière (contenu de séance, devoirs donnés). */
export interface SeanceResume {
  matiere: string
  date: string
  texte: string
}

export interface NotesResume {
  at: number
  provider: 'ed' | 'pronote'
  notes: NoteResume[]
  moyennes: MoyenneResume[]
  seances: SeanceResume[]
}

const KEY = 'sacado:notes'
/** Où revenir après avoir relié Pronote / EcoleDirecte depuis le portail. */
export const RETOUR_KEY = 'sacado:retour'
const FRESH_MS = 6 * 3_600_000

export function getNotes(): NotesResume | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as NotesResume | null
    return r && Array.isArray(r.notes) ? r : null
  } catch {
    return null
  }
}

export function clearNotes(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* rien */
  }
}

const day = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function text(html: string): string {
  // Un espace à la place des balises de bloc, sinon « titre</b><p>texte » donnerait « titretexte ».
  const doc = new DOMParser().parseFromString(html.replace(/<(?:\/?(?:p|div|li|ul|ol|h\d|tr|td|b|strong)|br)\b[^>]*>/gi, ' $&'), 'text/html')
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
}

function gradesOf(g: GradesData): Pick<NotesResume, 'notes' | 'moyennes'> {
  const since = day(new Date(Date.now() - 200 * 86_400_000))
  const notes = g.grades
    .filter((x) => x.value !== null && !x.notSignificant && x.outOf > 0 && !x.bonus && x.date >= since)
    .map((x) => ({
      matiere: x.subject,
      titre: [x.title, x.comment].filter(Boolean).join(' · ').slice(0, 200),
      note: Math.round(((x.value as number) / x.outOf) * 200) / 10,
      classe: x.classAvg === null ? null : Math.round((x.classAvg / x.outOf) * 200) / 10,
      date: x.date.slice(0, 10),
      coef: x.coef
    }))
  const today = day(new Date())
  const periods = g.periods.filter((p) => !p.annual)
  const current = periods.find((p) => p.start <= today && today <= p.end) ?? periods.at(-1)
  const moyennes = (current?.subjects ?? []).map((s) => ({ matiere: s.name, eleve: s.average, classe: s.classAverage }))
  return { notes, moyennes }
}

/** Contenus de séance des 3 dernières semaines (jours de classe), quelques jours à la fois. */
async function seancesOf(data: EdApi['data'], deadline: number): Promise<SeanceResume[]> {
  const days: string[] = []
  for (let i = 0; i <= 24 && days.length < 16; i++) {
    const d = new Date(Date.now() - i * 86_400_000)
    if (d.getDay() !== 0 && d.getDay() !== 6) days.push(day(d))
  }
  const out: SeanceResume[] = []
  for (let i = 0; i < days.length && Date.now() < deadline; i += 4) {
    const batch = await Promise.allSettled(days.slice(i, i + 4).map((d) => data.homeworkDay(d)))
    for (const r of batch) {
      if (r.status !== 'fulfilled') continue
      for (const e of r.value.data) {
        const t = [e.session?.html, e.homework?.html].filter(Boolean).map((h) => text(h!)).join(' — ')
        if (t) out.push({ matiere: e.subject, date: e.date.slice(0, 10), texte: t })
      }
    }
  }
  return out
}

/**
 * Lit les notes et le cahier de textes, et garde le résumé sur l'appareil (au plus toutes les 6 heures,
 * sauf `force`). Ne lève jamais d'erreur : sans résumé, le portail propose juste de relier son école.
 */
export async function refreshNotes(data: EdApi['data'], provider: 'ed' | 'pronote', force = false, maxMs = 12_000): Promise<void> {
  const old = getNotes()
  if (!force && old && old.provider === provider && Date.now() - old.at < FRESH_MS) return
  const deadline = Date.now() + maxMs
  try {
    const g = await data.grades()
    const seances = await seancesOf(data, deadline).catch(() => [])
    const resume: NotesResume = { at: Date.now(), provider, ...gradesOf(g.data), seances }
    localStorage.setItem(KEY, JSON.stringify(resume))
  } catch {
    /* notes indisponibles (module fermé, hors ligne) : on garde l'ancien résumé */
  }
}
