// Journal technique, pour diagnostiquer les problèmes de connexion ou de format.
// N'écrit JAMAIS de contenu personnel : seulement les chemins appelés, les codes de réponse,
// les durées et la *forme* des réponses (noms de champs et types, sans les valeurs).

import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { shapeOf } from '../core/shape'

function logDir(): string {
  const d = join(app.getPath('userData'), 'logs')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}

export function log(line: string): void {
  try {
    const file = join(logDir(), 'sacado.log')
    if (existsSync(file) && statSync(file).size > 1_000_000) renameSync(file, `${file}.old`)
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
  } catch {
    /* le journal ne doit jamais faire planter l'appli */
  }
}

const shapes: Record<string, Record<string, string>> = {}

/** En développement uniquement : mémorise la forme des réponses dans logs/shapes.json. */
export function recordShape(endpoint: string, data: unknown): void {
  try {
    if (app.isPackaged) return
    const key = endpoint.replace(/\/\d+(?=\/|$)/g, '/<id>').replace(/\d{4}-\d{2}-\d{2}/g, '<date>')
    shapes[key] = { ...(shapes[key] ?? {}), ...shapeOf(data) }
    writeFileSync(join(logDir(), 'shapes.json'), JSON.stringify(shapes, null, 2))
  } catch {
    /* idem */
  }
}
