// Fiche de révision → vrai PDF A4, fabriqué par Sacado lui-même à partir du contenu de la fiche
// (l'IA ne fait que remplir les blocs). Le même fichier partout : appli Windows, site, Android.
//
// - Texte vectoriel (net à tous les zooms, sélectionnable), police Lexend incluse dans le fichier.
// - Mise en page « manuel scolaire pour les dys », comme la fiche à l'écran : une colonne, encadrés
//   arrondis au code couleur fixe (jaune à retenir, gris cours numéroté, bleu définitions, vert
//   méthodes, post-it attention, violet « Je m'entraîne » avec des lignes pour écrire, corrigé),
//   mots importants en gras surligné, lignes alternées, pas d'italique.
// - Les pages sont coupées entre deux lignes, jamais au milieu d'une ligne ; un encadré coupé reprend
//   son titre en haut de la page suivante.
//
// Chargé seulement quand on ouvre une fiche (pdfmake et les polices pèsent lourd).

import pdfMake from 'pdfmake/build/pdfmake'
import robotoVfs from 'pdfmake/build/vfs_fonts'
import courier from 'pdfmake/build/standard-fonts/Courier'
import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement, type ComponentType } from 'react'
import {
  BookA,
  BookMarked,
  Brain,
  CalendarClock,
  CheckCheck,
  ClipboardCheck,
  CodeXml,
  Feather,
  Lightbulb,
  ListOrdered,
  ListTree,
  Network,
  NotebookText,
  PencilLine,
  Pin,
  ScrollText,
  Sigma,
  Sparkles,
  TriangleAlert,
  Workflow
} from 'lucide-react'
import lexend400 from '@fontsource/lexend/files/lexend-latin-400-normal.woff?inline'
import lexend500 from '@fontsource/lexend/files/lexend-latin-500-normal.woff?inline'
import lexend600 from '@fontsource/lexend/files/lexend-latin-600-normal.woff?inline'
import lexend700 from '@fontsource/lexend/files/lexend-latin-700-normal.woff?inline'
import notoMath from '@fontsource/noto-sans-math/files/noto-sans-math-latin-400-normal.woff?inline'
import logo from '../assets/logo.png?inline'
import { blockTitle, exerciseStarts, ficheBlocks, splitMarkdown } from '../../../shared/fiche'
import { subjectHue } from '../../../shared/subjects'
import type { FicheBlock, FicheContent, RevisionDoc } from '../../../shared/types'

/** Illustration de la banque, déjà chargée : un schéma (SVG) ou une image (data:image/png|jpeg). */
export interface PdfFigure {
  svg?: string
  image?: string
  w: number
  h: number
}

export type PdfDoc = Pick<RevisionDoc, 'title' | 'subject' | 'subjectCode' | 'topic' | 'testDate' | 'createdAt' | 'sources' | 'fiche' | 'markdown' | 'from'> & {
  /** Fiches de la bibliothèque : leurs illustrations, par identifiant. */
  figures?: Record<string, PdfFigure>
}

// ------------------------------------------------------------------ Mesures

/** Taille du texte (≈ 10 points) : tout le reste (titres, marges des encadrés, icônes) en découle. */
const S = 10.25
const PAGE_W = 595.28
const MARGIN = 25.5 // 9 mm
const W = PAGE_W - 2 * MARGIN
const PAD_X = S * 1.2
const GAP = S * 0.8
const RADIUS = S * 1.35

// ------------------------------------------------------------------ Couleurs (comme fiche.css)

const C = {
  ink: '#1d2130',
  ink2: '#3b4051',
  ink3: '#646b7c',
  line: '#e2e5ec',
  mark: '#ffe9a6',
  keyBg: '#fff8dc',
  keyInk: '#7a5600',
  lessonBg: '#f3f5f9',
  defBg: '#e8f1ff',
  defInk: '#1d4e98',
  methodBg: '#e6f5ec',
  methodInk: '#17673f',
  methodLine: '#bfe3cd',
  trainBg: '#f1ecff',
  trainInk: '#5a39a8',
  trainLine: '#a99bd3',
  warnBg: '#fff3a0',
  warnInk: '#7a5d00',
  warnText: '#3a3410',
  answersBg: '#f6f7f9',
  analyseBg: '#fdeee8',
  analyseInk: '#9a3d1c',
  analyseHead: '#f9d9cb',
  analyseZebra: '#fff8f5',
  analyseLine: '#f3d6ca',
  planBg: '#e2f4f3',
  planInk: '#0f6b66',
  tipBg: '#ffecf4',
  tipInk: '#a3215e',
  extraitBg: '#fbf7ee',
  extraitInk: '#6b5531',
  extraitNum: '#b3a07a',
  codeBg: '#1f2330',
  codeInk: '#eef0f5',
  zebra: '#ffffff',
  memoZebra: '#f7f8fb',
  code: '#eceef2'
}

function hsl(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100)
  const f = (n: number): string => {
    const k = (n + h / 30) % 12
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

// ------------------------------------------------------------------ Polices

type Node = Record<string, unknown>

interface PdfMakeApi {
  addVirtualFileSystem(vfs: Record<string, string>): void
  addFontContainer(container: unknown): void
  setFonts(fonts: Record<string, { normal: string; bold?: string; italics?: string; bolditalics?: string }>): void
  createPdf(def: TDocumentDefinitions): { getBuffer(): Promise<Uint8Array> }
}
const pm = pdfMake as unknown as PdfMakeApi

const base64 = (dataUrl: string): string => dataUrl.slice(dataUrl.indexOf(',') + 1)

let fontsReady = false
function setupFonts(): void {
  if (fontsReady) return
  pm.addVirtualFileSystem(robotoVfs as Record<string, string>)
  pm.addVirtualFileSystem({
    'Lexend-400.woff': base64(lexend400),
    'Lexend-500.woff': base64(lexend500),
    'Lexend-600.woff': base64(lexend600),
    'Lexend-700.woff': base64(lexend700),
    'NotoSansMath.woff': base64(notoMath)
  })
  pm.addFontContainer(courier)
  pm.setFonts({
    Lexend: { normal: 'Lexend-400.woff', bold: 'Lexend-700.woff', italics: 'Lexend-400.woff', bolditalics: 'Lexend-700.woff' },
    LexendMedium: { normal: 'Lexend-500.woff', bold: 'Lexend-700.woff', italics: 'Lexend-500.woff', bolditalics: 'Lexend-700.woff' },
    LexendSemi: { normal: 'Lexend-600.woff', bold: 'Lexend-700.woff', italics: 'Lexend-600.woff', bolditalics: 'Lexend-700.woff' },
    // Caractères absents de Lexend : les symboles de maths (≤, √, →, ∈, ℝ…) avec Noto Sans Math,
    // le reste (autres alphabets) avec Roboto.
    NotoMath: { normal: 'NotoSansMath.woff', bold: 'NotoSansMath.woff', italics: 'NotoSansMath.woff', bolditalics: 'NotoSansMath.woff' },
    Roboto: { normal: 'Roboto-Regular.ttf', bold: 'Roboto-Medium.ttf', italics: 'Roboto-Regular.ttf', bolditalics: 'Roboto-Medium.ttf' },
    Courier: { normal: 'Courier', bold: 'Courier-Bold', italics: 'Courier-Oblique', bolditalics: 'Courier-BoldOblique' }
  })
  fontsReady = true
}

/** Caractères présents dans la police Lexend incluse (jeu « latin »). */
const IN_LEXEND = /[\u0000-ÿıŒœʻʼˆ˚˜̩̄̈ -⁯€™↑↓−∕]/u
/** Courier (police standard du PDF) : seulement les caractères occidentaux simples. */
const IN_COURIER = /[ -~ -ÿ]/u

/** Émojis et pictogrammes de couleur : aucune police du PDF ne les a. */
function clean(s: string): string {
  return s
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2B50}\u{2B55}]/gu, '')
    .replace(/\r/g, '')
    .trim()
}

// ------------------------------------------------------------------ Texte enrichi

interface Run {
  text: string
  bold?: boolean
  em?: boolean
  code?: boolean
}

/** **gras**, *mise en valeur* et `code` (les seuls styles qu'écrit l'IA). */
function parseInline(s: string): Run[] {
  const out: Run[] = []
  const re = /\*\*([^*]+?)\*\*|`([^`]+?)`|\*([^*\s][^*]*?)\*/g
  let last = 0
  for (const m of s.matchAll(re)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) })
    if (m[1] !== undefined) out.push({ text: m[1], bold: true })
    else if (m[2] !== undefined) out.push({ text: m[2], code: true })
    else out.push({ text: m[3] ?? '', em: true })
    last = m.index + m[0].length
  }
  if (last < s.length) out.push({ text: s.slice(last) })
  return out.filter((r) => r.text)
}

interface TextStyle {
  color?: string
  font?: string
  fontSize?: number
  /** Gras : surligné (par défaut) ou souligné (post-it des pièges, déjà jaune). */
  strong?: 'mark' | 'underline' | 'plain'
}

/**
 * Symboles de maths absents de Roboto : flèches, ensembles, « ℝ ℕ »… (Noto Sans Math les a tous).
 * Le grec et ≤ ≥ ≠ ≈ √ ∞ ∑ ∫ restent en Roboto : ses lignes ont la même hauteur que celles de Lexend.
 */
const IN_ROBOTO = /[Ͱ-ϿЀ-ӿ∂∆∏∑−∕∙√∞∫≈≠≤≥]/u
const MATH = /[℀-⅏←-⏿■-◿⟀-⟿⤀-⫿⃐-⃿]/u

/** Coupe un texte en morceaux selon la police qui a les caractères (Lexend, sinon une police de secours). */
function byFont(text: string, font: string, covers: RegExp, bold: boolean): Node[] {
  const out: Node[] = []
  let buf = ''
  let current = font
  const flush = (): void => {
    if (!buf) return
    out.push(current === font ? { text: buf, font } : { text: buf, font: current, bold: current === 'Roboto' && bold })
    buf = ''
  }
  for (const ch of text) {
    const f = covers.test(ch) || ch === '\n' ? font : !IN_ROBOTO.test(ch) && MATH.test(ch) ? 'NotoMath' : 'Roboto'
    if (f !== current) {
      flush()
      current = f
    }
    buf += ch
  }
  flush()
  return out
}

/** Un texte de la fiche → morceaux de texte pdfmake (styles, polices de secours). */
function rich(raw: string, st: TextStyle = {}): Node[] {
  const font = st.font ?? 'Lexend'
  const nodes: Node[] = []
  for (const r of parseInline(clean(raw))) {
    if (r.code) {
      for (const n of byFont(r.text, 'Courier', IN_COURIER, false)) {
        nodes.push({ ...n, background: C.code, fontSize: (st.fontSize ?? S) * 0.95, preserveLeadingSpaces: true })
      }
      continue
    }
    const f = r.bold ? 'LexendSemi' : r.em ? 'LexendMedium' : font
    for (const n of byFont(r.text, f, IN_LEXEND, !!r.bold)) {
      if (r.bold) {
        nodes.push({
          ...n,
          color: C.ink,
          ...(st.strong === 'underline' ? { decoration: 'underline' } : st.strong === 'plain' ? {} : { background: C.mark })
        })
      } else if (r.em) nodes.push({ ...n, color: C.ink2 })
      else nodes.push(n)
    }
  }
  return nodes
}

function para(raw: string, st: TextStyle = {}, extra: Node = {}): Node {
  return { text: rich(raw, st), color: st.color ?? C.ink, fontSize: st.fontSize ?? S, ...extra }
}

// ------------------------------------------------------------------ Pictogrammes

type Tone =
  | 'key'
  | 'lesson'
  | 'def'
  | 'method'
  | 'memo'
  | 'warn'
  | 'train'
  | 'answers'
  | 'prop'
  | 'formula'
  | 'example'
  | 'time'
  | 'analyse'
  | 'extrait'
  | 'chain'
  | 'plan'
  | 'map'
  | 'code'
  | 'tip'
  | 'callout'

const ICONS: Record<Tone, ComponentType<{ size?: number; color?: string; strokeWidth?: number }>> = {
  key: Lightbulb,
  lesson: NotebookText,
  def: BookA,
  method: ListOrdered,
  memo: Brain,
  warn: TriangleAlert,
  train: PencilLine,
  answers: CheckCheck,
  prop: BookMarked,
  formula: Sigma,
  example: ClipboardCheck,
  time: CalendarClock,
  analyse: Feather,
  extrait: ScrollText,
  chain: Workflow,
  plan: ListTree,
  map: Network,
  code: CodeXml,
  tip: Sparkles,
  callout: Pin
}

/** Pictogramme dans sa pastille blanche arrondie (comme à l'écran), en dessin vectoriel. */
function icon(tone: Tone, color: string): Node {
  const inner = renderToStaticMarkup(createElement(ICONS[tone], { size: 24, color, strokeWidth: 2 }))
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>$/, '')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="-6 -6 36 36"><rect x="-6" y="-6" width="36" height="36" rx="11" fill="#ffffff" fill-opacity="0.85"/><g fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner.replace(/stroke="[^"]*"/g, '')}</g></svg>`
  return { svg, width: S * 2, height: S * 2 }
}

// ------------------------------------------------------------------ Encadrés arrondis

/** Points d'un quart de cercle (pour dessiner les coins arrondis). */
function arc(cx: number, cy: number, r: number, from: number, to: number): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = []
  for (let i = 0; i <= 6; i++) {
    const a = from + ((to - from) * i) / 6
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) })
  }
  return pts
}

/**
 * Haut ou bas arrondi d'un encadré : le milieu est le fond des lignes du tableau, ces deux bandes
 * donnent les coins arrondis. Elles prennent toute la largeur (la marge intérieure est dans les lignes).
 */
function cap(where: 'top' | 'bottom', color: string): Node {
  const x0 = 0
  const x1 = W
  const r = RADIUS
  const points =
    where === 'top'
      ? [{ x: x0, y: r }, ...arc(x0 + r, r, r, Math.PI, 1.5 * Math.PI), ...arc(x1 - r, r, r, 1.5 * Math.PI, 2 * Math.PI), { x: x1, y: r }]
      : [{ x: x0, y: 0 }, { x: x1, y: 0 }, ...arc(x1 - r, 0, r, 0, 0.5 * Math.PI), ...arc(x0 + r, 0, r, 0.5 * Math.PI, Math.PI)]
  return { canvas: [{ type: 'polyline', points, closePath: true, color, lineWidth: 0 }] }
}

/** Couleurs de la matière (teinte de la matière dans l'appli). */
interface Ctx {
  accent: string
  soft: string
  mid: string
  figures?: Record<string, PdfFigure>
}

/** Une illustration de la banque, centrée, avec sa légende et son crédit. */
function figure(b: Extract<FicheBlock, { type: 'figure' }>, x: Ctx): Node[] {
  const f = x.figures?.[b.media]
  if (!f || (!f.svg && !f.image)) return []
  const maxW = b.taille === 'petite' ? W * 0.45 : b.taille === 'grande' ? W : W * 0.72
  const width = Math.min(maxW, f.svg ? maxW : Math.max(f.w * 0.75, W * 0.3))
  const height = Math.min((width * f.h) / Math.max(1, f.w), 842 * 0.55)
  const pic: Node = f.svg ? { svg: f.svg, fit: [width, height], alignment: 'center' } : { image: f.image, fit: [width, height], alignment: 'center' }
  const below: Node[] = []
  if (b.legende) below.push(para(b.legende, { color: C.ink2, fontSize: S * 0.92 }, { alignment: 'center', margin: [0, S * 0.45, 0, 0] }))
  if (b.credit) below.push({ text: clean(b.credit), color: C.ink3, fontSize: S * 0.75, alignment: 'center', margin: [0, S * 0.15, 0, 0] })
  return [{ stack: [pic, ...below], unbreakable: true, margin: [0, 0, 0, GAP] }]
}

/** Fond et couleur du titre de chaque type d'encadré (le même sur toutes les fiches). */
function toneStyle(t: Tone, x: Ctx): { bg: string; ink: string } {
  switch (t) {
    case 'key':
      return { bg: C.keyBg, ink: C.keyInk }
    case 'def':
      return { bg: C.defBg, ink: C.defInk }
    case 'method':
      return { bg: C.methodBg, ink: C.methodInk }
    case 'warn':
      return { bg: C.warnBg, ink: C.warnInk }
    case 'train':
      return { bg: C.trainBg, ink: C.trainInk }
    case 'answers':
      return { bg: C.answersBg, ink: C.ink2 }
    case 'analyse':
      return { bg: C.analyseBg, ink: C.analyseInk }
    case 'plan':
      return { bg: C.planBg, ink: C.planInk }
    case 'tip':
      return { bg: C.tipBg, ink: C.tipInk }
    case 'extrait':
      return { bg: C.extraitBg, ink: C.extraitInk }
    case 'code':
      return { bg: C.lessonBg, ink: C.ink }
    case 'formula':
    case 'time':
    case 'callout':
    case 'prop':
      return { bg: x.soft, ink: x.accent }
    default:
      return { bg: C.lessonBg, ink: x.accent }
  }
}

/**
 * Un encadré : bande du haut arrondie, titre, lignes (une par idée), bande du bas.
 * C'est un tableau d'une colonne : la page peut être coupée entre deux lignes (jamais dans une
 * ligne), et le titre est répété en haut de la page suivante. `tight` : lignes collées (tableaux,
 * frise, code), qui font elles-mêmes leurs marges.
 */
function box(bg: string, title: Node | null, rows: Node[], tight = false): Node {
  const inside = (n: Node): Node[] => [{ stack: [n], fillColor: bg, margin: [PAD_X, 0, PAD_X, 0] }]
  const body = [[cap('top', bg)], ...(title ? [inside(title)] : []), ...rows.map(inside), [cap('bottom', bg)]]
  const last = body.length - 1
  return {
    table: { widths: [W], body, headerRows: title ? 2 : 1, keepWithHeaderRows: 1, dontBreakRows: true },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: (i: number) => (i === 0 || i === last ? 0 : title && i === 1 ? S * 0.15 : tight ? 0 : S * 0.12),
      paddingBottom: (i: number) => (i === 0 || i === last ? 0 : i === last - 1 ? S * 0.5 : tight && !(title && i === 1) ? 0 : S * 0.12)
    },
    margin: [0, 0, 0, GAP]
  }
}

/** Titre d'encadré : pictogramme + nom ; `kicker` : petit mot au-dessus (« Méthode », « Théorème »…). */
function boxTitle(tone: Tone, title: string, ink: string, kicker = ''): Node {
  const text = kicker
    ? {
        stack: [
          { text: kicker, font: 'LexendSemi', color: ink, fontSize: S * 0.82, lineHeight: 1.2 },
          { text: rich(title, { strong: 'plain' }), bold: true, color: ink, fontSize: S * 1.16, lineHeight: 1.2 }
        ]
      }
    : { text: rich(title, { font: 'Lexend', strong: 'plain' }), bold: true, color: ink, fontSize: S * 1.16, margin: [0, S * 0.35, 0, 0] }
  return { columns: [icon(tone, ink), text], columnGap: S * 0.6, margin: [0, 0, 0, S * 0.35] }
}

/** Puce ronde de couleur + texte (les lignes suivantes restent alignées sur le texte). */
function bullet(raw: string, color: string, st: TextStyle = {}): Node {
  const d = S * 0.5
  return {
    columns: [
      { width: S * 1.4, canvas: [{ type: 'ellipse', x: S * 0.55, y: S * 0.72, r1: d / 2, r2: d / 2, color }] },
      { width: '*', ...para(raw, st) }
    ],
    columnGap: 0
  }
}

/** Pastille de couleur (numéro, I, II, A…) + texte. */
function numbered(n: number | string, raw: string, color: string, st: TextStyle = {}, below: Node[] = [], width = S * 1.8): Node {
  return {
    columns: [
      {
        width,
        table: { widths: [width], body: [[{ text: String(n), alignment: 'center', color: '#ffffff', fontSize: S * 0.9, font: 'LexendSemi', fillColor: color }]] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => S * 0.12, paddingBottom: () => S * 0.05 }
      },
      { width: '*', stack: [para(raw, st), ...below] }
    ],
    columnGap: S * 0.7,
    margin: [0, S * 0.1, 0, S * 0.1]
  }
}

/** Petite carte blanche à l'intérieur d'un encadré (définition, exemple, ligne alternée). */
function inset(content: Node, fill = '#ffffff', pad = S * 0.55): Node {
  return {
    table: { widths: ['*'], body: [[{ stack: [content], fillColor: fill }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => pad * 1.4, paddingRight: () => pad * 1.4, paddingTop: () => pad * 0.7, paddingBottom: () => pad * 0.7 }
  }
}

/** Lignes pointillées pour écrire sa réponse. */
function writeLines(n: number): Node {
  const h = S * 1.75
  const lines = Array.from({ length: n }, (_, i) => ({
    type: 'line',
    x1: 0,
    y1: h * (i + 1),
    x2: W - 2 * PAD_X - S * 2.5,
    y2: h * (i + 1),
    lineWidth: 0.8,
    lineColor: C.trainLine,
    dash: { length: 1, space: 2 }
  }))
  return { canvas: lines, margin: [0, 0, 0, S * 0.3] }
}

/** Étiquette colorée dans le texte (« Exemple », « Solution »). */
const tag = (text: string, bg: string, color: string): Node => ({ text: ` ${text} `, background: bg, color, font: 'LexendSemi', fontSize: S * 0.88 })

/** Une ligne de tableau (tableau, analyse) : chaque ligne est un petit tableau, pour couper les pages entre deux lignes. */
function gridRow(widths: Array<string | number>, cells: Node[], fill: string, line: string | null, pad = S * 0.42): Node {
  return {
    table: { widths, body: [cells.map((c) => ({ ...c, fillColor: fill }))] },
    layout: {
      hLineWidth: (i: number) => (i === 1 && line ? 0.6 : 0),
      vLineWidth: () => 0,
      hLineColor: () => line ?? C.line,
      paddingLeft: () => pad * 1.6,
      paddingRight: () => pad * 1.2,
      paddingTop: () => pad,
      paddingBottom: () => pad
    }
  }
}

// ------------------------------------------------------------------ Les blocs

const INNER = W - 2 * PAD_X
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']

/** Grande partie de la fiche : barre de la couleur de la matière, titre (pas d'encadré). */
function partHeading(title: string, subtitle: string, x: Ctx): Node {
  return {
    table: {
      widths: [S * 0.42, '*'],
      body: [
        [
          { text: '', fillColor: x.accent },
          {
            stack: [
              ...(subtitle ? [{ text: rich(subtitle, { strong: 'plain' }), font: 'LexendSemi', color: x.accent, fontSize: S * 0.9, lineHeight: 1.2 }] : []),
              { text: rich(title, { strong: 'plain' }), bold: true, color: C.ink, fontSize: S * 1.5, lineHeight: 1.15 }
            ]
          }
        ]
      ]
    },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: (i: number) => (i === 0 ? 0 : S * 0.85), paddingRight: () => 0, paddingTop: () => S * 0.15, paddingBottom: () => S * 0.15 },
    margin: [0, S * 0.7, 0, S * 0.8],
    headlineLevel: 1
  }
}

/** Cours rédigé : des paragraphes, sans encadré, avec un petit titre de la couleur de la matière. */
function prose(title: string, text: string, x: Ctx): Node[] {
  const out: Node[] = []
  if (title) out.push({ text: rich(title, { strong: 'plain' }), font: 'LexendSemi', color: x.accent, fontSize: S * 1.14, margin: [S * 0.3, 0, 0, S * 0.3], headlineLevel: 2 })
  const paras = text.split(/\n\s*\n/).filter((p) => p.trim())
  paras.forEach((p, i) => out.push(para(p.trim(), {}, { lineHeight: 1.5, margin: [S * 0.3, 0, S * 0.3, i === paras.length - 1 ? GAP * 1.2 : S * 0.6] })))
  return out
}

/** Énoncé à connaître (théorème, règle…) : barre de couleur à gauche, comme dans un manuel. */
function property(b: Extract<FicheBlock, { type: 'propriete' }>, x: Ctx): Node {
  const rows: Node[][] = []
  const head: Array<Node | string> = [tag(b.label || 'Propriété', x.accent, '#ffffff')]
  if (b.title) head.push('  ', ...rich(b.title, { strong: 'plain' }).map((n) => ({ ...n, bold: true })))
  rows.push([{ text: head, color: C.ink, fontSize: S * 1.05 }])
  if (b.text) rows.push([para(b.text, { font: 'LexendMedium' })])
  if (b.example) rows.push([inset({ text: [tag('Exemple', x.soft, x.accent), '  ', ...rich(b.example)], color: C.ink, fontSize: S }, '#ffffff', S * 0.45)])
  const last = rows.length - 1
  return {
    table: { widths: [S * 0.42, '*'], body: rows.map((r) => [{ text: '', fillColor: x.accent }, { stack: r, fillColor: x.soft }]), dontBreakRows: true },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: (i: number) => (i === 0 ? 0 : PAD_X),
      paddingRight: (i: number) => (i === 0 ? 0 : PAD_X),
      paddingTop: (i: number) => (i === 0 ? S * 0.75 : S * 0.2),
      paddingBottom: (i: number) => (i === last ? S * 0.8 : S * 0.2)
    },
    margin: [0, 0, 0, GAP]
  }
}

/** Formules : chacune dans sa carte blanche, en grand ; deux par ligne quand elles sont courtes. */
function formulas(b: Extract<FicheBlock, { type: 'formules' }>, x: Ctx): Node {
  const card = (f: { formula: string; legend: string }): Node =>
    inset({
      stack: [
        { text: rich(f.formula, { strong: 'plain' }), font: 'LexendSemi', fontSize: S * 1.3, color: C.ink, alignment: 'center', lineHeight: 1.25 },
        ...(f.legend ? [{ text: rich(f.legend), fontSize: S * 0.9, color: C.ink2, alignment: 'center', margin: [0, S * 0.15, 0, 0] }] : [])
      ]
    })
  const two = b.items.length > 1 && b.items.every((f) => f.formula.length <= 34 && f.legend.length <= 110)
  const rows: Node[] = []
  if (two) {
    for (let i = 0; i < b.items.length; i += 2) {
      const right = b.items[i + 1]
      rows.push({ columns: [card(b.items[i]!), right ? card(right) : { text: '' }], columnGap: S * 0.6 })
    }
  } else rows.push(...b.items.map(card))
  const t = toneStyle('formula', x)
  return box(t.bg, boxTitle('formula', blockTitle(b), t.ink), rows)
}

/** Exemple résolu : cadre en pointillés, énoncé puis solution. */
function example(b: Extract<FicheBlock, { type: 'exemple' }>, x: Ctx): Node {
  const rows: Node[] = [{ columns: [icon('example', x.accent), { text: rich(b.title || 'Exemple', { strong: 'plain' }), bold: true, color: x.accent, fontSize: S * 1.1, margin: [0, S * 0.35, 0, 0] }], columnGap: S * 0.6 }]
  if (b.statement) rows.push(para(b.statement))
  if (b.solution) rows.push({ text: [tag('Solution', C.methodBg, C.methodInk), '  ', ...rich(b.solution)], color: C.ink, fontSize: S })
  const last = rows.length - 1
  const dash = { dash: { length: 3, space: 2.5 } }
  return {
    table: { widths: ['*'], body: rows.map((r) => [r]), dontBreakRows: true },
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === node.table.body.length ? 1 : 0),
      vLineWidth: () => 1,
      hLineColor: () => x.mid,
      vLineColor: () => x.mid,
      hLineStyle: () => dash,
      vLineStyle: () => dash,
      paddingLeft: () => PAD_X,
      paddingRight: () => PAD_X,
      paddingTop: (i: number) => (i === 0 ? S * 0.6 : S * 0.25),
      paddingBottom: (i: number) => (i === last ? S * 0.75 : S * 0.25)
    },
    margin: [0, 0, 0, GAP]
  }
}

/** Tableau : en-tête de la couleur de la matière, lignes alternées. */
function grid(b: Extract<FicheBlock, { type: 'tableau' }>, x: Ctx): Node {
  const n = Math.max(1, b.columns.length || (b.rows[0]?.length ?? 1))
  const widths = Array.from({ length: n }, () => '*')
  const rows: Node[] = []
  if (b.columns.some(Boolean)) rows.push(gridRow(widths, b.columns.map((c) => ({ text: rich(c, { strong: 'plain' }), font: 'LexendSemi', color: C.ink, fontSize: S })), x.mid, null, S * 0.37))
  b.rows.forEach((r, i) =>
    rows.push(
      gridRow(
        widths,
        Array.from({ length: n }, (_, k) => ({ text: rich(r[k] ?? ''), ...(k === 0 ? { font: 'LexendSemi' } : {}), color: C.ink, fontSize: S })),
        i % 2 === 1 ? C.memoZebra : '#ffffff',
        i < b.rows.length - 1 ? C.line : null,
        S * 0.37
      )
    )
  )
  return box(C.lessonBg, boxTitle('memo', blockTitle(b), x.accent), rows, true)
}

/** Frise chronologique : dates à gauche, trait vertical avec des points, événements à droite. */
function timeline(b: Extract<FicheBlock, { type: 'chronologie' }>, x: Ctx): Node {
  const t = toneStyle('time', x)
  const dateW = Math.min(S * 10, Math.max(S * 4.5, ...b.items.map((e) => e.date.length * S * 0.58)))
  const rows = b.items.map((e, i) => ({
    table: {
      widths: [dateW, S * 1.3, '*'],
      body: [
        [
          { text: rich(e.date, { strong: 'plain' }), font: 'LexendSemi', color: x.accent, alignment: 'right' },
          { canvas: [{ type: 'ellipse', x: 0, y: S * 0.78, r1: S * 0.34, r2: S * 0.34, color: x.accent }] },
          para(e.event)
        ]
      ]
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: (k: number) => (k === 1 ? 1.4 : 0),
      vLineColor: () => x.accent,
      paddingLeft: (k: number) => (k === 0 ? 0 : k === 1 ? 0 : S * 0.2),
      paddingRight: (k: number) => (k === 0 ? S * 0.8 : 0),
      paddingTop: () => (i === 0 ? S * 0.15 : S * 0.3),
      paddingBottom: () => S * 0.3
    }
  }))
  return box(t.bg, boxTitle('time', blockTitle(b), t.ink), rows, true)
}

/** Analyse de texte : citation, procédé, interprétation (le tableau de la lecture linéaire). */
function analysis(b: Extract<FicheBlock, { type: 'analyse' }>): Node {
  const widths = ['34%', '22%', '*']
  const head = gridRow(
    widths,
    ['Citation', 'Procédé', 'Interprétation'].map((h) => ({ text: h, font: 'LexendSemi', color: C.analyseInk, fontSize: S * 0.9 })),
    C.analyseHead,
    null,
    S * 0.35
  )
  const rows = b.items.map((a, i) =>
    gridRow(
      widths,
      [
        // Espaces insécables : les guillemets ne partent jamais seuls à la ligne.
        { text: a.quote ? [{ text: '« ', color: C.analyseInk }, ...rich(a.quote, { font: 'LexendMedium' }), { text: ' »', color: C.analyseInk }] : '', color: C.ink, fontSize: S },
        { text: rich(a.device, { strong: 'plain' }), font: 'LexendSemi', color: C.analyseInk, fontSize: S * 0.95 },
        para(a.meaning)
      ],
      i % 2 === 1 ? C.analyseZebra : '#ffffff',
      i < b.items.length - 1 ? C.analyseLine : null
    )
  )
  return box(C.analyseBg, boxTitle('analyse', blockTitle(b), C.analyseInk), [head, ...rows], true)
}

/** Citation à connaître : grand guillemet, texte, auteur, commentaire (sans encadré). */
function quote(b: Extract<FicheBlock, { type: 'citation' }>, x: Ctx): Node {
  return {
    columns: [
      { width: S * 2.4, text: '“', fontSize: S * 4.2, color: x.mid, font: 'Lexend', bold: true, lineHeight: 1, margin: [0, -S * 0.5, 0, 0] },
      {
        width: '*',
        stack: [
          para(b.text, { font: 'LexendMedium', fontSize: S * 1.12 }, { lineHeight: 1.45 }),
          ...(b.author ? [{ text: rich(`— ${b.author}`, { strong: 'plain' }), font: 'LexendSemi', color: x.accent, fontSize: S * 0.95, margin: [0, S * 0.25, 0, 0] }] : []),
          ...(b.comment ? [para(b.comment, { color: C.ink2 }, { margin: [0, S * 0.35, 0, 0] })] : [])
        ]
      }
    ],
    columnGap: S * 0.2,
    margin: [S * 0.3, S * 0.2, S * 0.6, GAP * 1.3]
  }
}

/** Texte à apprendre : comme sur papier, une ligne par vers, numéros tous les 5 vers. */
function excerpt(b: Extract<FicheBlock, { type: 'extrait' }>): Node {
  const counted = b.lines.filter(Boolean).length >= 6
  let n = 0
  const rows: Node[] = []
  if (b.author) rows.push({ text: rich(b.author, { strong: 'plain' }), color: C.ink3, font: 'LexendMedium', fontSize: S * 0.92, margin: [0, 0, 0, S * 0.4] })
  for (const l of b.lines) {
    if (!l) {
      rows.push({ text: ' ', fontSize: S * 0.7 })
      continue
    }
    n++
    const line = { text: rich(l), fontSize: S * 1.05, lineHeight: 1.5, color: C.ink }
    rows.push(counted ? { columns: [{ width: S * 1.6, text: n % 5 === 0 ? String(n) : '', fontSize: S * 0.72, color: C.extraitNum, alignment: 'right', margin: [0, S * 0.25, 0, 0] }, { width: '*', ...line }], columnGap: S * 0.9 } : line)
  }
  return box(C.extraitBg, boxTitle('extrait', blockTitle(b), C.extraitInk), rows, true)
}

/** Enchaînement : des cartes reliées par des flèches (en ligne si c'est court, sinon les unes sous les autres). */
function chain(b: Extract<FicheBlock, { type: 'etapes' }>, x: Ctx): Node {
  const t = toneStyle('chain', x)
  const arrow = (ch: string): Node => ({ text: ch, font: 'NotoMath', color: x.accent, fontSize: S * 1.35, alignment: 'center' })
  const inline = b.steps.length >= 2 && b.steps.length <= 4 && b.steps.every((s) => s.length <= 38)
  let rows: Node[]
  if (inline) {
    const widths: Array<string | number> = []
    const cells: Node[] = []
    b.steps.forEach((s, i) => {
      if (i > 0) {
        widths.push(S * 1.6)
        cells.push({ ...arrow('→'), margin: [0, S * 0.2, 0, 0] })
      }
      widths.push('*')
      cells.push({ ...para(s, {}, { alignment: 'center' }), fillColor: '#ffffff' })
    })
    rows = [
      {
        table: { widths, body: [cells] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => S * 0.5, paddingRight: () => S * 0.5, paddingTop: () => S * 0.5, paddingBottom: () => S * 0.5 }
      }
    ]
  } else {
    rows = b.steps.flatMap((s, i) => [...(i > 0 ? [{ ...arrow('↓'), fontSize: S * 1.05, lineHeight: 1, margin: [0, -S * 0.2, 0, -S * 0.25] }] : []), inset(para(s), '#ffffff', S * 0.45)])
  }
  return box(t.bg, boxTitle('chain', blockTitle(b), t.ink), rows)
}

/** Plan : parties I, II, III dans des pastilles, sous-parties A, B, C. */
function outline(b: Extract<FicheBlock, { type: 'plan' }>): Node {
  const rows: Node[] = []
  b.parts.forEach((p, i) => {
    rows.push({ ...numbered(ROMAN[i] ?? i + 1, p.title || ' ', C.planInk, { font: 'LexendSemi', strong: 'plain' }, [], S * 2.3), margin: [0, i ? S * 0.5 : 0, 0, S * 0.1] })
    p.points.forEach((pt, k) =>
      rows.push({
        columns: [
          { width: S * 3, text: '' },
          { width: S * 1.5, text: `${String.fromCharCode(65 + k)}.`, font: 'LexendSemi', color: C.planInk },
          { width: '*', ...para(pt) }
        ],
        columnGap: 0
      })
    )
  })
  return box(C.planBg, boxTitle('plan', blockTitle(b), C.planInk), rows)
}

const BRANCH = [C.defInk, C.methodInk, C.analyseInk, C.trainInk, C.planInk, C.keyInk, C.tipInk, C.ink2]

/** Carte mentale : le sujet au centre (titre), les branches en cartes de couleur, deux par ligne. */
function mindMap(b: Extract<FicheBlock, { type: 'carte' }>, x: Ctx): Node {
  const gap = S * 0.6
  const pad = S * 0.7
  // Largeur du contenu d'une carte (pdfmake ajoute les marges intérieures autour).
  const cardW = (INNER - gap - 4 * pad) / 2
  const card = (br: { title: string; items: string[] }, k: number): Node => {
    const color = BRANCH[k % BRANCH.length]!
    return {
      stack: [
        { canvas: [{ type: 'rect', x: 0, y: 0, w: cardW, h: S * 0.28, r: S * 0.14, color }], margin: [0, 0, 0, S * 0.35] },
        { text: rich(br.title, { strong: 'plain' }), font: 'LexendSemi', color, fontSize: S * 1.02, margin: [0, 0, 0, S * 0.15] },
        ...br.items.map((it) => bullet(it, color))
      ],
      fillColor: '#ffffff'
    }
  }
  const rows: Node[] = []
  for (let i = 0; i < b.branches.length; i += 2) {
    const right = b.branches[i + 1]
    rows.push({
      table: { widths: [cardW, gap, cardW], body: [[card(b.branches[i]!, i), { text: '' }, right ? card(right, i + 1) : { text: '' }]] },
      layout: {
        hLineWidth: () => 0,
        vLineWidth: () => 0,
        paddingLeft: (k: number) => (k === 1 ? 0 : pad),
        paddingRight: (k: number) => (k === 1 ? 0 : pad),
        paddingTop: () => pad,
        paddingBottom: () => pad
      },
      margin: [0, 0, 0, S * 0.3]
    })
  }
  return box(C.lessonBg, boxTitle('map', b.center || 'Carte mentale', x.accent, b.center ? 'Carte mentale' : ''), rows)
}

/** Programme : bloc sombre, police à chasse fixe, indentation gardée, puis l'explication. */
function codeBlock(b: Extract<FicheBlock, { type: 'code' }>): Node {
  // Un seul fond sombre par morceau de 30 lignes (des lignes séparées laissent des fils clairs entre elles),
  // et la page peut être coupée entre deux morceaux.
  const lines = b.code.replace(/\t/g, '    ').split('\n')
  const chunks: string[][] = []
  for (let i = 0; i < lines.length; i += 30) chunks.push(lines.slice(i, i + 30))
  const rows: Node[] = chunks.map((chunk, i) => ({
    table: {
      widths: ['*'],
      body: [
        [
          {
            text: chunk.flatMap((l, k) => [...(k ? [{ text: '\n' }] : []), ...(l ? byFont(l, 'Courier', IN_COURIER, false) : [{ text: ' ' }])]),
            color: C.codeInk,
            fontSize: S * 0.95,
            preserveLeadingSpaces: true,
            lineHeight: 1.3,
            fillColor: C.codeBg
          }
        ]
      ]
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => S * 0.9,
      paddingRight: () => S * 0.9,
      paddingTop: () => (i === 0 ? S * 0.6 : 0),
      paddingBottom: () => (i === chunks.length - 1 ? S * 0.6 : 0)
    }
  }))
  if (b.explanation) rows.push(para(b.explanation, {}, { margin: [0, S * 0.5, 0, 0] }))
  return box(C.lessonBg, boxTitle('code', blockTitle(b), C.ink, b.language), rows, true)
}

/** Un bloc de la fiche → ce qu'il faut dessiner. `start` : numéro de sa première question. */
function block(b: FicheBlock, x: Ctx, start: number): Node[] {
  const st = (t: Tone): { bg: string; ink: string } => toneStyle(t, x)
  switch (b.type) {
    case 'partie':
      return [partHeading(b.title, b.subtitle, x)]
    case 'retenir':
      return [box(C.keyBg, boxTitle('key', blockTitle(b), C.keyInk), b.items.map((p) => bullet(p, C.keyInk, { font: 'LexendMedium' })))]
    case 'texte':
      return prose(b.title, b.text, x)
    case 'liste': {
      // Lignes alternées : une sur deux sur fond blanc, pour suivre le texte sans sauter de ligne.
      const rows = b.items.map((p, k) => (k % 2 === 1 ? inset(bullet(p, x.accent), C.zebra, S * 0.3) : { ...bullet(p, x.accent), margin: [S * 0.42, S * 0.21, S * 0.42, S * 0.21] }))
      return [box(C.lessonBg, b.title ? boxTitle('lesson', b.title, x.accent) : null, rows)]
    }
    case 'definitions':
      return [
        box(
          C.defBg,
          boxTitle('def', blockTitle(b), C.defInk),
          b.items.map((n) =>
            inset({ stack: [...(n.term ? [{ text: rich(n.term, { strong: 'plain' }), font: 'LexendSemi', color: C.defInk, fontSize: S }] : []), para(n.definition, { strong: 'plain' })] })
          )
        )
      ]
    case 'propriete':
      return [property(b, x)]
    case 'formules':
      return [formulas(b, x)]
    case 'methode': {
      const rows: Node[] = b.steps.map((s, k) => numbered(k + 1, s, C.methodInk))
      if (b.example) rows.push({ ...inset({ text: [tag('Exemple', C.methodBg, C.methodInk), '  ', ...rich(b.example)], color: C.ink, fontSize: S }), margin: [0, S * 0.35, 0, 0] })
      return [box(C.methodBg, boxTitle('method', b.title || 'Méthode', C.methodInk, b.title ? 'Méthode' : ''), rows)]
    }
    case 'exemple':
      return [example(b, x)]
    case 'tableau':
      return [grid(b, x)]
    case 'chronologie':
      return [timeline(b, x)]
    case 'analyse':
      return [analysis(b)]
    case 'citation':
      return [quote(b, x)]
    case 'extrait':
      return [excerpt(b)]
    case 'etapes':
      return [chain(b, x)]
    case 'plan':
      return [outline(b)]
    case 'carte':
      return [mindMap(b, x)]
    case 'code':
      return [codeBlock(b)]
    case 'attention':
      return [box(C.warnBg, boxTitle('warn', blockTitle(b), C.warnInk), b.items.map((p) => bullet(p, C.warnInk, { color: C.warnText, strong: 'underline' })))]
    case 'astuce':
      return [box(C.tipBg, boxTitle('tip', blockTitle(b), C.tipInk), b.items.map((p) => bullet(p, C.tipInk, { font: 'LexendMedium' })))]
    case 'encadre': {
      const t = st('callout')
      return [box(t.bg, boxTitle('callout', b.label || 'À savoir', t.ink), [para(b.text, { font: 'LexendMedium', fontSize: S * 1.05 }, { lineHeight: 1.45 })])]
    }
    case 'exercices':
      return [box(C.trainBg, boxTitle('train', blockTitle(b), C.trainInk), b.items.map((q, i) => numbered(start + i, q.question, C.trainInk, {}, [writeLines(2)])))]
    case 'figure':
      return figure(b, x)
  }
}

function blocks(f: FicheContent, x: Ctx): Node[] {
  const list = ficheBlocks(f)
  const starts = exerciseStarts(list)
  const out = list.flatMap((b, i) => block(b, x, starts[i]!))
  // Le corrigé de tous les exercices, à la fin (numéros continus).
  const answers = list.flatMap((b) => (b.type === 'exercices' ? b.items.map((q) => q.answer) : []))
  if (answers.some(Boolean)) {
    out.push(box(C.answersBg, boxTitle('answers', 'Corrigé', C.ink2), answers.map((a, i) => numbered(i + 1, a || '—', C.ink2, { color: C.ink2 }))))
  }
  return out
}

/** Fiches de l'ancien format (Markdown) : chaque section devient un encadré du même code couleur. */
function markdownBlocks(md: string, x: Ctx): Node[] {
  return splitMarkdown(md).map((s) => {
    const t = s.title.toLowerCase()
    const tone: Tone = /essentiel|retenir/.test(t)
      ? 'key'
      : /notion|d[ée]finition|vocabulaire/.test(t)
        ? 'def'
        : /m[ée]thode/.test(t)
          ? 'method'
          : /pi[eè]ge|attention/.test(t)
            ? 'warn'
            : /teste|question|entra[iî]ne/.test(t)
              ? 'train'
              : /r[ée]ponse|corrig/.test(t)
                ? 'answers'
                : 'memo'
    const { bg, ink } = toneStyle(tone, x)
    const rows: Node[] = []
    for (const line of s.body.split('\n')) {
      const l = line.trim()
      if (!l || /^\|?\s*:?-{2,}/.test(l)) continue
      if (/^[-*•]\s+/.test(l)) rows.push(bullet(l.replace(/^[-*•]\s+/, ''), ink))
      else if (/^\d+[.)]\s+/.test(l)) rows.push(numbered(Number(l.match(/^\d+/)![0]), l.replace(/^\d+[.)]\s+/, ''), ink))
      else if (/^#{1,6}\s+/.test(l)) rows.push({ text: rich(l.replace(/^#{1,6}\s+/, '')), bold: true, color: ink, fontSize: S * 1.1, margin: [0, S * 0.3, 0, 0] })
      else if (l.startsWith('|')) rows.push(para(l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).join('  ·  ')))
      else rows.push(para(l))
    }
    return box(bg, boxTitle(tone, s.title || 'Fiche', ink), rows.length ? rows : [para(' ')])
  })
}

/** Pastille arrondie de l'en-tête (matière, date du contrôle), sur une seule ligne. */
function pill(text: string, bg: string, color: string): Node {
  const fontSize = S * 0.9
  const h = fontSize * 1.9
  return {
    width: 'auto',
    table: { body: [[{ text: short(text, 60), noWrap: true, color, font: 'LexendSemi', fontSize, fillColor: bg }]] },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => fontSize * 0.95,
      paddingRight: () => fontSize * 0.95,
      paddingTop: () => (h - fontSize * 1.38) / 2,
      paddingBottom: () => (h - fontSize * 1.38) / 2 - 0.5
    },
    margin: [0, S * 0.35, 0, 0]
  }
}

/** Bas de page sur une seule ligne. */
const short = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

function longDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y!, m! - 1, d!))
}

/** Fabrique le PDF de la fiche (octets du fichier). */
export async function fichePdf(doc: PdfDoc): Promise<Uint8Array> {
  setupFonts()
  const h = subjectHue(doc.subject, doc.subjectCode)
  const accent = hsl(h, 58, 38)
  const accentSoft = hsl(h, 85, 95)
  const accentMid = hsl(h, 70, 87)
  const made = new Date(doc.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

  const header: Node = {
    columns: [
      { image: logo, width: S * 2.2, height: S * 2.2 },
      { text: 'Sacado', bold: true, fontSize: S * 1.15, color: C.ink, margin: [0, S * 0.5, 0, 0], width: '*' },
      pill(clean(doc.subject), accentSoft, accent),
      ...(doc.testDate ? [pill(`Contrôle du ${longDay(doc.testDate)}`, C.ink, '#ffffff')] : [])
    ],
    columnGap: S * 0.6
  }
  const title: Node = {
    stack: [
      { text: clean(doc.fiche?.label || 'Fiche de révision'), font: 'LexendSemi', color: accent, fontSize: S },
      { text: rich(doc.topic || doc.title), bold: true, color: C.ink, fontSize: S * 1.87, lineHeight: 1.15 },
      { canvas: [{ type: 'line', x1: 0, y1: S * 0.6, x2: W, y2: S * 0.6, lineWidth: 2.4, lineColor: accentMid }] }
    ],
    margin: [0, S * 0.9, 0, S * 0.9]
  }
  const x: Ctx = { accent, soft: accentSoft, mid: accentMid, figures: doc.figures }
  const content = doc.fiche ? blocks(doc.fiche, x) : doc.markdown ? markdownBlocks(doc.markdown, x) : []
  const tail: Node[] = []
  if (doc.fiche?.beyondSources) tail.push(para(`Hors des documents fournis : ${doc.fiche.beyondSources}`, { color: C.ink3, fontSize: S * 0.95 }, { margin: [S * 0.3, 0, 0, S * 0.6] }))
  tail.push({
    stack: [
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: W, y2: 0, lineWidth: 0.6, lineColor: C.line }] },
      {
        text: `Fiche Sacado du ${made}${doc.from ? `, partagée par ${clean(doc.from.author)}` : ''}. Écrite par une IA à partir de : ${clean(doc.sources.join(', ')) || 'le programme'}. Vérifie avec ton cours.`,
        color: C.ink3,
        fontSize: S * 0.8,
        margin: [0, S * 0.45, 0, 0]
      }
    ],
    unbreakable: true
  })

  const def = {
    pageSize: 'A4',
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN + S * 1.4],
    info: { title: doc.title, creator: 'Sacado', producer: 'Sacado', subject: doc.subject },
    defaultStyle: { font: 'Lexend', fontSize: S, lineHeight: 1.38, color: C.ink },
    content: [header, title, ...content, ...tail],
    // Un titre de partie n'est jamais seul en bas de page : il passe avec son contenu sur la suivante.
    pageBreakBefore: (node: { headlineLevel?: number; startPosition: { verticalRatio: number } }) =>
      (node.headlineLevel === 1 && node.startPosition.verticalRatio > 0.86) || (node.headlineLevel === 2 && node.startPosition.verticalRatio > 0.92),
    footer: (page: number, pages: number) => ({
      columns: [
        { text: `Fiche Sacado · ${short(clean(doc.topic || doc.title), 90)}`, color: C.ink3, fontSize: S * 0.78, width: '*' },
        { text: `${page} / ${pages}`, color: C.ink3, fontSize: S * 0.78, alignment: 'right', width: 'auto' }
      ],
      margin: [MARGIN, S * 0.6, MARGIN, 0]
    })
  }
  const buffer = await pm.createPdf(def as unknown as TDocumentDefinitions).getBuffer()
  return new Uint8Array(buffer)
}
