// Bibliothèque de fiches Sacado : fiches toutes prêtes, publiées avec le site (web-public/bibliotheque/).
// Format des fichiers et règles de rédaction : docs/bibliotheque.md.
// L'index (liste des matières et des chapitres) est fabriqué au build par scripts/library/catalog.ts.

import type { FicheContent } from './types'

export type Voie = 'generale' | 'technologique' | 'professionnelle'
export type Categorie = 'tronc-commun' | 'specialite' | 'option'

export interface LibSource {
  titre: string
  url: string
}

/** Une vidéo explicative (YouTube), montrée sous la fiche et lue seulement quand l'élève clique. */
export interface LibVideo {
  /** Identifiant YouTube (11 caractères, le « v= » de l'adresse). */
  youtube: string
  titre: string
  chaine: string
  /** Durée arrondie, en minutes. */
  minutes: number
}

export interface LibQuizQuestion {
  question: string
  choix: string[]
  /** Indice (0 à 3) de la bonne réponse. */
  reponse: number
  explication: string
}

/** Un fichier de fiche (web-public/bibliotheque/<niveau>/<matiere>/<chapitre>.json). */
export interface LibFiche {
  format: 1
  /** « <matiere>/<chapitre> ». */
  id: string
  titre: string
  theme: string
  resume: string
  dureeMin: number
  motsCles: string[]
  fiche: FicheContent
  quiz: LibQuizQuestion[]
  sources: LibSource[]
  /** Facultatif : 1 à 3 vidéos pour réviser autrement. */
  videos?: LibVideo[]
  redaction: string
  date: string
}

/** Un chapitre dans l'index (sans le contenu de la fiche). */
export interface LibChapitre {
  id: string
  titre: string
  theme: string
  resume: string
  dureeMin: number
  motsCles: string[]
  /** Nombre de vidéos de la fiche (absent : aucune). */
  videos?: number
}

export interface LibMatiere {
  id: string
  nom: string
  court: string
  niveau: string
  voies: Voie[]
  categorie: Categorie
  series: string[]
  programme: LibSource
  chapitres: LibChapitre[]
}

/** Ce qui est prévu mais pas encore écrit (affiché « bientôt »). */
export interface LibPrevu {
  nom: string
  detail: string
  voies: Voie[]
}

export interface LibNiveau {
  id: string
  nom: string
  matieres: LibMatiere[]
  prevu: LibPrevu[]
}

export interface LibraryIndex {
  format: 1
  niveaux: LibNiveau[]
}

export const NIVEAUX = [
  { id: '6e', nom: 'Sixième' },
  { id: '5e', nom: 'Cinquième' },
  { id: '4e', nom: 'Quatrième' },
  { id: '3e', nom: 'Troisième' },
  { id: '2nde', nom: 'Seconde' },
  { id: '1re', nom: 'Première' },
  { id: 'tle', nom: 'Terminale' }
] as const

export const VOIES: Record<Voie, string> = {
  generale: 'Voie générale',
  technologique: 'Voie technologique',
  professionnelle: 'Voie professionnelle'
}

// ------------------------------------------------------------ Recherche

/** « Théâtre » → « theatre » : minuscules, sans accents ni ponctuation. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export interface SearchHit {
  niveau: string
  matiere: LibMatiere
  chapitre: LibChapitre
  score: number
}

/** Chapitres qui correspondent à une recherche (titre, mots-clés, matière, thème), les meilleurs d'abord. */
export function searchLibrary(index: LibraryIndex, query: string, limit = 12): SearchHit[] {
  const words = fold(query).split(' ').filter((w) => w.length > 1)
  if (!words.length) return []
  const hits: SearchHit[] = []
  for (const niveau of index.niveaux)
    for (const matiere of niveau.matieres)
      for (const chapitre of matiere.chapitres) {
        const title = fold(chapitre.titre)
        const keys = fold(chapitre.motsCles.join(' '))
        const around = fold(`${matiere.nom} ${chapitre.theme} ${chapitre.resume}`)
        let score = 0
        for (const w of words) {
          if (title.includes(w)) score += 3
          else if (keys.includes(w)) score += 2
          else if (around.includes(w)) score += 1
          else {
            score = 0
            break
          }
        }
        if (score) hits.push({ niveau: niveau.id, matiere, chapitre, score })
      }
  return hits.sort((a, b) => b.score - a.score || a.chapitre.titre.localeCompare(b.chapitre.titre)).slice(0, limit)
}

// --------------------------------------------- Ma façon de réviser

/** Réponses au questionnaire « Ma façon de réviser » (gardées sur l'appareil). */
export interface Methode {
  /** 0 : 10 à 15 min · 1 : 20 à 30 min · 2 : 45 min ou plus · 3 : je ne sais pas. */
  concentration: number
  /** 0 : écouter · 1 : réécrire · 2 : schéma · 3 : se faire interroger (plusieurs possibles). */
  preferences: number[]
  /** 0 : s'y mettre · 1 : rester concentré · 2 : savoir si je sais · 3 : retenir longtemps. */
  difficulte: number
  /** 0 : la veille · 1 : 2 ou 3 jours avant · 2 : un peu chaque semaine. */
  habitude: number
  /** Ajusté par « trop court » / « trop long » à la fin des séances (0,6 à 1,8). */
  facteur: number
  faitLe: number
}

export function sessionLength(m: Methode | null): { work: number; pause: number } {
  const c = m?.concentration ?? 1
  return c === 0 ? { work: 15, pause: 5 } : c === 2 ? { work: 40, pause: 10 } : { work: 25, pause: 5 }
}

/** Ce que Sacado sait d'un chapitre pour un élève (gardé sur l'appareil). */
export interface ChapterProgress {
  /** Séances terminées. */
  seances: number
  /** Dernier score au quiz (bonnes réponses / questions). */
  quiz?: { ok: number; total: number; at: number }
  ouvertLe?: number
  finiLe?: number
  /** Prochaine révision conseillée (répétition espacée : 1, 3 puis 7 jours). */
  prochaine?: number
}

/** Durée de révision d'un chapitre pour cet élève, en minutes (arrondie à 5). */
export function durationFor(base: number, m: Methode | null, p: ChapterProgress | undefined): number {
  let d = base * (m?.facteur ?? 1)
  if (p?.quiz && p.quiz.total) {
    const r = p.quiz.ok / p.quiz.total
    if (r >= 0.8) d *= 0.6
    else if (r < 0.5) d *= 1.25
  }
  return Math.max(10, Math.round(d / 5) * 5)
}

/** Découpage en séances : autant que nécessaire pour ne jamais dépasser le temps de concentration. */
export function sessionsFor(total: number, m: Methode | null): { count: number; each: number } {
  const { work } = sessionLength(m)
  const count = Math.max(1, Math.ceil(total / work))
  return { count, each: Math.max(5, Math.round(total / count)) }
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const r = min % 60
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`
}

export interface SessionStep {
  id: 'facile' | 'pretest' | 'ecouter' | 'lire' | 'reecrire' | 'schema' | 'reciter' | 'quiz' | 'pause'
  titre: string
  detail: string
  minutes: number
}

/**
 * Les étapes d'une séance : découvrir, s'approprier, se tester (toujours). La façon de découvrir et de
 * s'approprier suit les préférences de l'élève ; on alterne quand il en a plusieurs.
 */
export function sessionSteps(minutes: number, m: Methode | null, seance: number, last: boolean): SessionStep[] {
  const prefs = m?.preferences?.length ? m.preferences : [1]
  const steps: SessionStep[] = []
  const share = (r: number): number => Math.max(2, Math.round(minutes * r))
  if (m?.difficulte === 0) steps.push({ id: 'facile', titre: 'Pour te lancer', detail: 'Lis juste les encadrés « À retenir ». Deux minutes, pas plus.', minutes: 2 })
  if (m?.difficulte === 2 && seance === 0) steps.push({ id: 'pretest', titre: 'Mini-test de départ', detail: 'Réponds à 2 questions sans regarder : tu sauras ce que tu sais déjà.', minutes: 2 })
  steps.push(
    prefs.includes(0) && seance % 2 === 0
      ? { id: 'ecouter', titre: 'Écoute la fiche', detail: 'Sacado te la lit à voix haute. Suis en même temps sur la fiche.', minutes: share(0.3) }
      : { id: 'lire', titre: 'Lis la fiche', detail: 'Une partie après l’autre. Arrête-toi sur chaque mot en gras : tu sais l’expliquer ?', minutes: share(0.3) }
  )
  const own = prefs.filter((p) => p !== 0)
  const pick = own.length ? own[seance % own.length] : 1
  steps.push(
    pick === 2
      ? { id: 'schema', titre: 'Fais-en un schéma', detail: 'Une carte mentale du chapitre sur une feuille : le titre au centre, une branche par partie.', minutes: share(0.35) }
      : pick === 3
        ? { id: 'reciter', titre: 'Récite sans regarder', detail: 'Cache la fiche et explique l’essentiel à voix haute, ou demande à quelqu’un de t’interroger.', minutes: share(0.35) }
        : { id: 'reecrire', titre: 'Réécris l’essentiel', detail: 'Sans regarder, écris ce que tu as retenu en version courte, puis compare avec la fiche.', minutes: share(0.35) }
  )
  steps.push({
    id: 'quiz',
    titre: last ? 'Je me teste' : 'Je me teste (rapide)',
    detail: 'Le quiz de la fiche, puis les exercices si tu as le temps. C’est l’étape qui fait le plus retenir.',
    minutes: share(0.35)
  })
  if (!last) steps.push({ id: 'pause', titre: 'Pause', detail: 'Lève-toi, bois de l’eau, pas d’écran. La prochaine séance peut être plus tard.', minutes: sessionLength(m).pause })
  return steps
}

/** Prochaine révision conseillée après une séance finie : 1, puis 3, puis 7 jours (répétition espacée). */
export function nextReview(p: ChapterProgress, now = Date.now()): number {
  const days = p.seances <= 1 ? 1 : p.seances <= 3 ? 3 : 7
  return now + days * 86_400_000
}

// --------------------------------------------- Profil scolaire (compte Sacado)

/** Ce que l'élève indique à l'inscription : les fiches affichées en dépendent. */
export interface ProfilScolaire {
  niveau: string
  voie: Voie | ''
  /** Spécialités (voie générale), identifiants des matières de la bibliothèque. */
  specialites: string[]
  /** Série de la voie technologique (« STMG »…). */
  serie: string
  /** Langues vivantes A et B (identifiants : anglais, espagnol…). */
  langues: string[]
}

export interface Choix {
  id: string
  nom: string
}

/** Spécialités de la voie générale (3 en 1re, 2 en terminale). Celles sans fiches sont marquées « bientôt ». */
export const SPECIALITES: Choix[] = [
  { id: 'maths', nom: 'Mathématiques' },
  { id: 'physique-chimie', nom: 'Physique-chimie' },
  { id: 'svt', nom: 'SVT' },
  { id: 'ses', nom: 'SES' },
  { id: 'hggsp', nom: 'HGGSP' },
  { id: 'nsi', nom: 'NSI' },
  { id: 'hlp', nom: 'HLP (humanités, littérature, philo)' },
  { id: 'si', nom: 'Sciences de l’ingénieur' },
  { id: 'llcer', nom: 'LLCER (langue, littérature)' },
  { id: 'llca', nom: 'LLCA (latin ou grec)' },
  { id: 'arts', nom: 'Arts' },
  { id: 'biologie-ecologie', nom: 'Biologie-écologie' },
  { id: 'eppcs', nom: 'EPPCS (sport)' }
]

export const SERIES: Choix[] = ['STMG', 'STI2D', 'STL', 'ST2S', 'STD2A', 'STHR', 'S2TMD', 'STAV'].map((s) => ({ id: s, nom: s }))

export const LANGUES: Choix[] = [
  { id: 'anglais', nom: 'Anglais' },
  { id: 'espagnol', nom: 'Espagnol' },
  { id: 'allemand', nom: 'Allemand' },
  { id: 'italien', nom: 'Italien' },
  { id: 'portugais', nom: 'Portugais' },
  { id: 'chinois', nom: 'Chinois' },
  { id: 'arabe', nom: 'Arabe' },
  { id: 'autre', nom: 'Autre langue' }
]

/** Nombre de spécialités à choisir pour une classe de la voie générale (0 : pas de spécialité). */
export function specialitesCount(niveau: string, voie: string): number {
  if (voie !== 'generale') return 0
  return niveau === '1re' ? 3 : niveau === 'tle' ? 2 : 0
}

/** Identifiants des langues vivantes de la bibliothèque (filtrées selon le profil). */
const LANGUE_IDS = new Set(LANGUES.map((l) => l.id))

/**
 * La matière concerne-t-elle cet élève ? Tronc commun de sa voie, ses langues, ses spécialités ou sa série.
 * Sans profil (ou profil vide), tout est affiché.
 */
export function matiereVisible(m: LibMatiere, p: ProfilScolaire | null): boolean {
  if (!p || !p.voie) return true
  if (!m.voies.includes(p.voie)) return false
  if (LANGUE_IDS.has(m.id)) return !p.langues.length || p.langues.includes(m.id)
  if (m.categorie === 'tronc-commun') return true
  if (m.series.length) return !!p.serie && m.series.includes(p.serie)
  return p.specialites.includes(m.id)
}

/** La bibliothèque réduite aux matières de l'élève (sa classe d'abord : les autres classes restent si rien n'existe pour elle). */
export function filterIndex(index: LibraryIndex, p: ProfilScolaire | null): LibraryIndex {
  if (!p || !p.voie) return index
  return {
    ...index,
    niveaux: index.niveaux.map((n) => ({ ...n, matieres: n.matieres.filter((m) => matiereVisible(m, p)) })).filter((n) => n.matieres.length)
  }
}
