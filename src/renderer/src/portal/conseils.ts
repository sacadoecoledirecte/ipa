// Conseils de révision tirés de Pronote / EcoleDirecte (résumé gardé sur l'appareil, notes.ts) :
// - les mauvaises notes récentes, reliées au chapitre de la bibliothèque qui y correspond (d'après le
//   titre du devoir et ce qui a été vu en classe les semaines d'avant) ;
// - les chapitres vus en classe ces derniers jours ;
// - les matières où la moyenne décroche.
// Les titres de devoirs sont souvent vagues (« Devoir surveillé ») : c'est le cahier de textes qui dit
// de quel chapitre il s'agissait.

import { fold, type LibChapitre, type LibMatiere, type LibraryIndex } from '../../../shared/library'
import type { NoteResume, NotesResume } from './notes'

/** Nom d'une matière dans Pronote / EcoleDirecte (« HIST.GEO.GEOPOL.S.P. ») → matières de la bibliothèque. */
const SUBJECTS: Array<[RegExp, string[]]> = [
  [/geopol|hggsp|sc(iences)? ?pol/, ['hggsp']],
  [/numerique|nsi|informat/, ['nsi']],
  [/scientifique|ens sci/, ['enseignement-scientifique']],
  [/physique|chimie/, ['physique-chimie']],
  [/svt|vie (et|de la) terre|vie terre|biolog/, ['svt']],
  [/econ|ses\b/, ['ses']],
  [/moral|civique|emc/, ['emc']],
  [/math/, ['maths', 'maths-commun', 'maths-techno']],
  [/francais|lettres/, ['francais', 'francais-bac']],
  [/hist|geo/, ['histoire', 'geographie', 'histoire-geo-techno']],
  [/anglais|english/, ['anglais']],
  [/espagnol/, ['espagnol']],
  [/allemand/, ['allemand']]
]

export interface Conseil {
  niveau: string
  m: LibMatiere
  /** null : on sait la matière, pas le chapitre. */
  c: LibChapitre | null
  /** « 7/20 au devoir surveillé du 3 décembre (classe : 11,2) ». */
  raison: string
  date: string
}

export interface MatiereFaible {
  niveau: string
  m: LibMatiere
  nom: string
  eleve: number
  classe: number | null
}

export interface Conseils {
  aReviser: Conseil[]
  enCours: Conseil[]
  faibles: MatiereFaible[]
}

function matieresOf(name: string, index: LibraryIndex): Array<{ niveau: string; m: LibMatiere }> {
  const f = fold(name)
  const rule = SUBJECTS.find(([re]) => re.test(f))
  if (!rule) return []
  const out: Array<{ niveau: string; m: LibMatiere }> = []
  for (const n of index.niveaux) for (const m of n.matieres) if (rule[1].includes(m.id)) out.push({ niveau: n.id, m })
  return out
}

/** Le chapitre dont les mots-clés et le titre se retrouvent le plus dans le texte (null si rien de net). */
function bestChapter(text: string, candidates: Array<{ niveau: string; m: LibMatiere }>): { niveau: string; m: LibMatiere; c: LibChapitre } | null {
  const t = ` ${fold(text)} `
  let best: { niveau: string; m: LibMatiere; c: LibChapitre; score: number } | null = null
  for (const { niveau, m } of candidates)
    for (const c of m.chapitres) {
      let score = 0
      for (const k of c.motsCles) {
        const w = fold(k)
        if (w.length >= 4 && t.includes(` ${w} `)) score += w.includes(' ') ? 4 : 3
      }
      for (const w of fold(c.titre).split(' ')) if (w.length >= 6 && t.includes(` ${w}`)) score += 1
      if (score >= 3 && (!best || score > best.score)) best = { niveau, m, c, score }
    }
  return best
}

const dateFr = (d: string): string => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
const num = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',')
const daysBefore = (d: string, n: number): string => new Date(Date.parse(`${d}T12:00:00`) - n * 86_400_000).toISOString().slice(0, 10)

/** Une note à retravailler : sous la moyenne, ou nettement sous celle de la classe. */
const isLow = (n: NoteResume): boolean => n.note < 10 || (n.classe !== null && n.note < n.classe - 3)

export function conseils(index: LibraryIndex, r: NotesResume): Conseils {
  const today = new Date().toISOString().slice(0, 10)
  const since = daysBefore(today, 120)
  const aReviser: Conseil[] = []
  const seen = new Set<string>()

  const low = r.notes.filter((n) => isLow(n) && n.date >= since).sort((a, b) => a.note - b.note || b.date.localeCompare(a.date))
  for (const n of low) {
    const candidates = matieresOf(n.matiere, index)
    if (!candidates.length) continue
    // Le titre du devoir, puis ce qui a été fait en classe dans cette matière les 4 semaines d'avant.
    const before = r.seances.filter((s) => s.matiere === n.matiere && s.date <= n.date && s.date >= daysBefore(n.date, 28))
    const hit = bestChapter(n.titre, candidates) ?? bestChapter(before.map((s) => s.texte).join(' '), candidates)
    const key = hit ? `${hit.niveau}/${hit.m.id}/${hit.c.id}` : `${candidates[0]!.niveau}/${candidates[0]!.m.id}`
    if (seen.has(key)) continue
    seen.add(key)
    const titre = n.titre.split(' · ')[0] || 'un devoir'
    aReviser.push({
      niveau: hit?.niveau ?? candidates[0]!.niveau,
      m: hit?.m ?? candidates[0]!.m,
      c: hit?.c ?? null,
      raison: `${num(n.note)}/20 · ${titre.toLowerCase()} du ${dateFr(n.date)}${n.classe !== null ? ` (classe : ${num(n.classe)})` : ''}`,
      date: n.date
    })
    if (aReviser.length >= 6) break
  }

  const enCours: Conseil[] = []
  const recent = r.seances.filter((s) => s.date >= daysBefore(today, 10)).sort((a, b) => b.date.localeCompare(a.date))
  for (const s of recent) {
    const hit = bestChapter(s.texte, matieresOf(s.matiere, index))
    if (!hit) continue
    const key = `${hit.niveau}/${hit.m.id}/${hit.c.id}`
    if (seen.has(key)) continue
    seen.add(key)
    enCours.push({ ...hit, raison: `Vu en classe le ${dateFr(s.date)}`, date: s.date })
    if (enCours.length >= 6) break
  }

  const faibles: MatiereFaible[] = []
  for (const a of r.moyennes) {
    if (a.eleve === null || !(a.eleve < 10 || (a.classe !== null && a.eleve < a.classe - 2))) continue
    const m = matieresOf(a.matiere, index)[0]
    if (m) faibles.push({ ...m, nom: a.matiere, eleve: a.eleve, classe: a.classe })
  }
  faibles.sort((a, b) => a.eleve - b.eleve)

  return { aReviser, enCours, faibles }
}
