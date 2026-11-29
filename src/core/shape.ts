/** Décrit la structure d'une valeur : { "data.matieres[].aFaire.contenu": "string", … } (sans les valeurs). */
export function shapeOf(value: unknown, path = '', out: Record<string, string> = {}, depth = 0): Record<string, string> {
  if (depth > 8) return out
  if (Array.isArray(value)) {
    if (value.length === 0) out[`${path}[]`] = 'empty'
    for (const item of value.slice(0, 5)) shapeOf(item, `${path}[]`, out, depth + 1)
  } else if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    // Les objets indexés par date (cahier de textes) : on remplace la clé par <date>.
    for (const [k, v] of entries.slice(0, 60)) {
      const key = /^\d{4}-\d{2}-\d{2}$/.test(k) ? '<date>' : /^\d+$/.test(k) ? '<id>' : k
      shapeOf(v, path ? `${path}.${key}` : key, out, depth + 1)
    }
  } else {
    const t = value === null ? 'null' : typeof value
    const prev = out[path]
    out[path] = prev && !prev.split('|').includes(t) ? `${prev}|${t}` : (prev ?? t)
  }
  return out
}
