// Exercices corrigés de Sacado (page /exercices) : rangés par classe, matière et chapitre, à part des fiches.
//
//   web-public/bibliotheque/exercices/index.json               ce qui existe (public)
//   web-public/bibliotheque/exercices/<niveau>/<matiere>.json  les exercices d'une matière (élèves connectés)
//
// Chaque question a ses mots-clés : la réponse de l'élève est comparée à eux (sans accents ni majuscules), et
// Sacado lui dit ce qu'il a trouvé et ce qui manque, avant la correction.

import { fold } from './library'

/** Un type d'exercice d'une matière (« Étude de document », « Questions de cours »…). */
export interface ExType {
  id: string
  nom: string
  /** Pictogramme (nom lucide, voir ExercicesPage). */
  icone: string
}

/** Un document à étudier : un texte (paragraphes séparés par une ligne vide) ou un tableau de chiffres. */
export interface ExDocument {
  titre: string
  /** « Auteur, œuvre, date » : la source, sous le document. */
  source: string
  texte?: string
  tableau?: string[][]
  /** Ce qu'il faut savoir du document avant de le lire (nature, auteur, contexte). */
  presentation?: string
}

/** Une idée attendue : un mot-clé, ou plusieurs façons de le dire (une seule suffit). */
export type ExMotCle = string | string[]

export interface ExQuestion {
  question: string
  /** Ce qu'une bonne réponse doit contenir (vide : pas de vérification, juste la correction). */
  motsCles: ExMotCle[]
  corrige: string
  /** Réponse courte (une date, un nom) : une ligne au lieu d'une zone de texte. */
  courte?: boolean
}

export interface Exercice {
  id: string
  /** Identifiant du chapitre (celui de la fiche). */
  chapitre: string
  type: string
  titre: string
  consigne?: string
  documents?: ExDocument[]
  questions: ExQuestion[]
  minutes: number
  /** 1 : facile · 2 : moyen · 3 : type brevet / bac. */
  niveau: 1 | 2 | 3
}

export interface ExFile {
  format: 1
  niveau: string
  matiere: string
  types: ExType[]
  exercices: Exercice[]
}

/** index.json : pour chaque matière, ses types et le nombre d'exercices par chapitre. */
export interface ExIndex {
  format: 1
  matieres: { niveau: string; matiere: string; types: ExType[]; chapitres: Record<string, number> }[]
}

// ------------------------------------------------------------ Vérification d'une réponse

export interface ExCheck {
  /** Les idées trouvées (le mot-clé tel qu'il est écrit dans l'exercice). */
  trouves: string[]
  manquants: string[]
  /** 0 à 1. */
  score: number
}

const STOP = new Set(['le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'en', 'au', 'aux', 'a', 'l', 'd'])

/** « la Révolution française » → ['revolution', 'francaise'] : les mots qui comptent. */
function words(s: string): string[] {
  return fold(s)
    .split(' ')
    .filter((w) => w && !STOP.has(w))
}

/** Un mot de la réponse ressemble-t-il à celui attendu ? (même début : « industrialisation » ≈ « industriel ») */
function near(a: string, b: string): boolean {
  if (a === b) return true
  if (/^\d+$/.test(b)) return a === b
  const n = Math.min(a.length, b.length)
  if (n < 4) return false
  const k = Math.max(4, Math.min(7, n - 1))
  return a.slice(0, k) === b.slice(0, k)
}

/** La réponse contient-elle cette façon de dire l'idée ? Tous ses mots doivent y être. */
function has(answer: string[], key: string): boolean {
  const need = words(key)
  return need.length > 0 && need.every((w) => answer.some((a) => near(a, w)))
}

export function checkAnswer(answer: string, motsCles: ExMotCle[]): ExCheck {
  const a = words(answer)
  const trouves: string[] = []
  const manquants: string[] = []
  for (const k of motsCles) {
    const alts = Array.isArray(k) ? k : [k]
    ;(alts.some((alt) => has(a, alt)) ? trouves : manquants).push(alts[0]!)
  }
  return { trouves, manquants, score: motsCles.length ? trouves.length / motsCles.length : 1 }
}
