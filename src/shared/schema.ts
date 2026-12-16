// Schémas de la banque (page /admin/schemas) : un dessin fait de formes simples (cadres, ronds, flèches,
// textes, images), gardé en JSON, et le SVG qu'on en tire. Le même code sert à l'éditeur, au serveur (qui
// fabrique le SVG servi aux fiches, à partir du dessin nettoyé : rien d'autre ne passe) et au PDF.

export type SchemaShapeType = 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'image'

export interface SchemaShape {
  id: string
  type: SchemaShapeType
  /** Cadre de la forme. Trait et flèche : départ (x, y), arrivée (x + w, y + h) ; w et h peuvent être négatifs. */
  x: number
  y: number
  w: number
  h: number
  /** Couleurs : « #rrggbb » ou « none ». */
  fill?: string
  stroke?: string
  strokeWidth?: number
  dashed?: boolean
  /** Coins arrondis d'un cadre. */
  radius?: number
  /** Texte (dans un cadre, un rond, ou tout seul) ; les retours à la ligne sont gardés. */
  text?: string
  color?: string
  fontSize?: number
  bold?: boolean
  align?: 'left' | 'center' | 'right'
  /** Flèche : une pointe au bout, ou aux deux bouts. */
  heads?: 'end' | 'both'
  /** Image : data:image/png|jpeg;base64,… (lisible aussi par le PDF) */
  href?: string
}

export interface SchemaDoc {
  v: 1
  w: number
  h: number
  /** Fond : « #rrggbb » ou « none » (transparent). */
  bg: string
  shapes: SchemaShape[]
}

export const SCHEMA_TYPES: SchemaShapeType[] = ['rect', 'ellipse', 'line', 'arrow', 'text', 'image']
/** Couleurs proposées (celles des fiches). */
export const SCHEMA_COLORS = [
  '#1d2130',
  '#646b7c',
  '#ffffff',
  '#ff6b2c',
  '#e5484d',
  '#f5a524',
  '#2f9e5b',
  '#1d6fd8',
  '#7c4dcc',
  '#d6409f',
  '#fff8dc',
  '#e8f1ff',
  '#e6f5ec',
  '#fdecec',
  '#f1ebfd',
  '#f3f5f9'
]
export const SCHEMA_MAX_SHAPES = 400
/** Poids maximal d'un schéma (images comprises), en caractères JSON. */
export const SCHEMA_MAX_CHARS = 1_500_000

const COLOR = /^#[0-9a-fA-F]{6}$/
const IMAGE_HREF = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/

export function emptySchema(): SchemaDoc {
  return { v: 1, w: 800, h: 450, bg: '#ffffff', shapes: [] }
}

const num = (v: unknown, min: number, max: number, def: number): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 10) / 10)) : def
}
const color = (v: unknown, def: string): string => (typeof v === 'string' && (COLOR.test(v) || v === 'none') ? v : def)
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, max) : '')

/** Dessin reçu (éditeur, serveur) → dessin propre : formes connues, nombres bornés, couleurs et images vérifiées. */
export function cleanSchema(input: unknown): SchemaDoc {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const w = num(o.w, 100, 2400, 800)
  const h = num(o.h, 60, 2400, 450)
  const shapes: SchemaShape[] = []
  for (const raw of Array.isArray(o.shapes) ? o.shapes : []) {
    if (shapes.length >= SCHEMA_MAX_SHAPES) break
    const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const type = SCHEMA_TYPES.includes(s.type as SchemaShapeType) ? (s.type as SchemaShapeType) : null
    if (!type) continue
    const line = type === 'line' || type === 'arrow'
    const shape: SchemaShape = {
      id: typeof s.id === 'string' && /^[\w-]{1,24}$/.test(s.id) ? s.id : `s${shapes.length + 1}`,
      type,
      x: num(s.x, -w, 2 * w, 0),
      y: num(s.y, -h, 2 * h, 0),
      w: num(s.w, line ? -2 * w : 1, 2 * w, 100),
      h: num(s.h, line ? -2 * h : 1, 2 * h, 60)
    }
    if (type === 'image') {
      if (typeof s.href !== 'string' || !IMAGE_HREF.test(s.href)) continue
      shape.href = s.href
    } else {
      if (type !== 'text') {
        shape.stroke = color(s.stroke, '#1d2130')
        shape.strokeWidth = num(s.strokeWidth, 0, 20, 2)
        if (s.dashed === true) shape.dashed = true
      }
      if (type === 'rect' || type === 'ellipse') shape.fill = color(s.fill, 'none')
      if (type === 'rect') shape.radius = num(s.radius, 0, 200, 10)
      if (type === 'arrow') shape.heads = s.heads === 'both' ? 'both' : 'end'
      if (!line) {
        shape.text = text(s.text, 2000)
        shape.color = color(s.color, '#1d2130')
        shape.fontSize = num(s.fontSize, 8, 120, 20)
        if (s.bold === true) shape.bold = true
        shape.align = s.align === 'left' || s.align === 'right' ? s.align : 'center'
      }
    }
    shapes.push(shape)
  }
  return { v: 1, w, h, bg: color(o.bg, '#ffffff'), shapes }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r1 = (n: number): number => Math.round(n * 10) / 10

/** Cadre d'une forme, côtés dans le bon sens (w et h positifs). */
export function shapeBox(s: SchemaShape): { x: number; y: number; w: number; h: number } {
  return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) }
}

/** Pointe de flèche (triangle plein) au point (x2, y2), venant de (x1, y1). */
function arrowHead(x1: number, y1: number, x2: number, y2: number, width: number, fill: string): string {
  const len = Math.max(10, width * 4.5)
  const a = Math.atan2(y2 - y1, x2 - x1)
  const p = (ang: number): string => `${r1(x2 - len * Math.cos(a + ang))},${r1(y2 - len * Math.sin(a + ang))}`
  return `<polygon points="${r1(x2)},${r1(y2)} ${p(0.42)} ${p(-0.42)}" fill="${fill}"/>`
}

/** Lignes de texte d'une forme, placées dans son cadre. */
function textOf(s: SchemaShape): string {
  if (!s.text?.trim()) return ''
  const lines = s.text.split('\n')
  const size = s.fontSize ?? 20
  const lh = size * 1.25
  const b = shapeBox(s)
  const align = s.align ?? 'center'
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
  const pad = s.type === 'text' ? 0 : Math.min(12, b.w / 8)
  const x = align === 'left' ? b.x + pad : align === 'right' ? b.x + b.w - pad : b.x + b.w / 2
  // Texte seul : en haut de son cadre ; dans une forme : centré en hauteur.
  const top = s.type === 'text' ? b.y + size * 0.9 : b.y + b.h / 2 - ((lines.length - 1) * lh) / 2 + size * 0.35
  const spans = lines.map((l, i) => `<tspan x="${r1(x)}" y="${r1(top + i * lh)}">${esc(l) || ' '}</tspan>`).join('')
  return `<text font-size="${size}" fill="${s.color ?? '#1d2130'}"${s.bold ? ' font-weight="700"' : ''} text-anchor="${anchor}">${spans}</text>`
}

/** Le SVG d'une forme. */
export function shapeSvg(s: SchemaShape): string {
  const stroke = s.stroke ?? '#1d2130'
  const sw = s.strokeWidth ?? 2
  const dash = s.dashed ? ` stroke-dasharray="${r1(sw * 3)} ${r1(sw * 2)}"` : ''
  const strokeAttrs = stroke === 'none' || sw === 0 ? 'stroke="none"' : `stroke="${stroke}" stroke-width="${sw}"${dash}`
  const b = shapeBox(s)
  switch (s.type) {
    case 'rect':
      return `<rect x="${r1(b.x)}" y="${r1(b.y)}" width="${r1(b.w)}" height="${r1(b.h)}" rx="${r1(Math.min(s.radius ?? 10, b.w / 2, b.h / 2))}" fill="${s.fill ?? 'none'}" ${strokeAttrs}/>${textOf(s)}`
    case 'ellipse':
      return `<ellipse cx="${r1(b.x + b.w / 2)}" cy="${r1(b.y + b.h / 2)}" rx="${r1(b.w / 2)}" ry="${r1(b.h / 2)}" fill="${s.fill ?? 'none'}" ${strokeAttrs}/>${textOf(s)}`
    case 'line':
    case 'arrow': {
      const x2 = s.x + s.w
      const y2 = s.y + s.h
      const len = Math.hypot(s.w, s.h) || 1
      // La ligne s'arrête au pied de la pointe (sinon le bout carré dépasse).
      const cut = s.type === 'arrow' ? Math.min(len / 2, Math.max(10, sw * 4.5) * 0.8) : 0
      const ux = s.w / len
      const uy = s.h / len
      const both = s.type === 'arrow' && s.heads === 'both'
      const sx = both ? s.x + ux * cut : s.x
      const sy = both ? s.y + uy * cut : s.y
      let out = `<line x1="${r1(sx)}" y1="${r1(sy)}" x2="${r1(x2 - ux * cut)}" y2="${r1(y2 - uy * cut)}" ${strokeAttrs} stroke-linecap="round"/>`
      if (s.type === 'arrow' && stroke !== 'none') {
        out += arrowHead(s.x, s.y, x2, y2, sw, stroke)
        if (both) out += arrowHead(x2, y2, s.x, s.y, sw, stroke)
      }
      return out
    }
    case 'text':
      return textOf(s)
    case 'image':
      return s.href
        ? `<image x="${r1(b.x)}" y="${r1(b.y)}" width="${r1(b.w)}" height="${r1(b.h)}" preserveAspectRatio="xMidYMid meet" href="${s.href}" xlink:href="${s.href}"/>`
        : ''
  }
}

/** Le schéma en SVG autonome (affiché avec <img>, dans le PDF, ou téléchargé). */
export function schemaToSvg(doc: SchemaDoc): string {
  const bg = doc.bg && doc.bg !== 'none' ? `<rect width="${doc.w}" height="${doc.h}" fill="${doc.bg}"/>` : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${doc.w} ${doc.h}" width="${doc.w}" height="${doc.h}" font-family="Lexend, Arial, Helvetica, sans-serif">` +
    bg +
    doc.shapes.map(shapeSvg).join('') +
    '</svg>'
  )
}
