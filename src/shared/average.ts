// Calcul des moyennes, le même pour EcoleDirecte et Pronote (page Notes, simulateur, évolution).
//
// Règles :
//  - une note compte avec son coefficient, ramenée sur 20 (8/10 → 16/20) ;
//  - Pronote, note non « ramenée sur 20 » (scaled: false) : elle pèse selon son barème
//    (un 8/10 coef. 1 pèse comme une note sur 20 de coef. 0,5) ;
//  - note bonus : seuls les points au-dessus de 10/20 s'ajoutent, sans alourdir la moyenne ;
//  - note facultative : elle ne compte que si elle fait monter la moyenne ;
//  - non significative, absent, dispensé… (valeur null) : ignorée.

export interface AverageInput {
  value: number | null
  outOf: number
  coef: number
  notSignificant?: boolean
  bonus?: boolean
  optional?: boolean
  scaled?: boolean
}

/** Somme des notes (sur 20) multipliées par leur poids, et poids total : moyenne = sum / weight. */
export interface AverageParts {
  sum: number
  weight: number
}

type Counted = AverageInput & { value: number }

const weightOf = (g: Counted): number => (g.scaled === false ? (g.coef * g.outOf) / 20 : g.coef)
const on20 = (g: Counted): number => (g.value / g.outOf) * 20

export function averageParts(grades: readonly AverageInput[]): AverageParts {
  const valid = grades.filter((g): g is Counted => g.value !== null && Number.isFinite(g.value) && !g.notSignificant && g.outOf > 0 && g.coef > 0)
  let sum = 0
  let weight = 0
  const add = (g: Counted): void => {
    const w = weightOf(g)
    sum += on20(g) * w
    weight += w
  }
  for (const g of valid) if (!g.bonus && !g.optional) add(g)

  let bonus = 0
  for (const g of valid) if (g.bonus) bonus += Math.max(0, on20(g) - 10) * weightOf(g)

  // Facultatives : la meilleure d'abord, gardée seulement si elle fait monter la moyenne.
  const optional = valid.filter((g) => g.optional && !g.bonus).sort((a, b) => on20(b) - on20(a))
  for (const g of optional) {
    const current = weight > 0 ? (sum + bonus) / weight : null
    if (current === null || on20(g) > current) add(g)
  }
  return { sum: sum + bonus, weight }
}

/** Moyenne sur 20 (null s'il n'y a aucune note qui compte). */
export function weightedAverage(grades: readonly AverageInput[]): number | null {
  const { sum, weight } = averageParts(grades)
  return weight > 0 ? Math.min(20, sum / weight) : null
}
