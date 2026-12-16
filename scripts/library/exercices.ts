// Index des exercices (/bibliotheque/exercices/index.json) : pour chaque matière, ses types d'exercices et le
// nombre d'exercices par chapitre. Fabriqué au build et servi à la volée en développement (vite.web.config.ts).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ExFile, ExIndex } from '../../src/shared/exercices'

export function buildExerciseIndex(root: string): ExIndex {
  const out: ExIndex = { format: 1, matieres: [] }
  if (!existsSync(root)) return out
  for (const niveau of readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory())) {
    for (const file of readdirSync(join(root, niveau)).filter((f) => f.endsWith('.json'))) {
      let f: ExFile
      try {
        f = JSON.parse(readFileSync(join(root, niveau, file), 'utf8')) as ExFile
      } catch {
        continue
      }
      if (!Array.isArray(f.exercices)) continue
      const chapitres: Record<string, number> = {}
      for (const e of f.exercices) chapitres[e.chapitre] = (chapitres[e.chapitre] ?? 0) + 1
      out.matieres.push({ niveau, matiere: file.replace(/\.json$/, ''), types: f.types ?? [], chapitres })
    }
  }
  return out
}
