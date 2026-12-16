// Fiches de révision en blocs : format demandé à l'IA, nettoyage de sa réponse, lecture « au fil
// de l'eau » pendant qu'elle écrit, et conversion en texte (bouton Copier).
//
// La fiche est une suite de blocs (les « balises ») : c'est l'IA qui choisit lesquels utiliser,
// dans quel ordre et combien de fois, selon ce qu'il y a à apprendre (une lecture linéaire ne
// ressemble pas à un chapitre de maths ni à un poème à apprendre). Sacado dessine chaque type de
// bloc toujours de la même façon (code couleur fixe, à l'écran comme en PDF A4).

import type { AiBlockType, FicheBlock, FicheBlockType, FicheContent, FigureTaille, RevisionDoc } from './types'

// ------------------------------------------------------- Les balises

type Schema = Record<string, unknown>

const str = (description?: string): Schema => ({ type: 'string', ...(description ? { description } : {}) })
const strs = (description?: string): Schema => ({ type: 'array', items: { type: 'string' }, ...(description ? { description } : {}) })
/** Objet dont tous les champs sont demandés (l'IA met "" ou [] à ce qui ne sert pas). */
const obj = (properties: Record<string, Schema>, description?: string): Schema => ({
  type: 'object',
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false
})
const objs = (properties: Record<string, Schema>, description?: string): Schema => ({
  type: 'array',
  items: obj(properties),
  ...(description ? { description } : {})
})

interface BlockSpec {
  /** Champs du bloc (en plus de « type »). */
  fields: Record<string, Schema>
  /** Quand l'utiliser (dans le prompt et dans le schéma). */
  use: string
}

/**
 * Le catalogue des balises : la même liste sert au schéma JSON, au prompt, et à la mise en page
 * (components/FicheSheet.tsx, lib/fichePdf.ts).
 */
const BLOCKS: Record<AiBlockType, BlockSpec> = {
  partie: {
    fields: { title: str(), subtitle: str('Petite précision au-dessus du titre, ou ""') },
    use: "ouvre une grande partie de la fiche (un chapitre, un mouvement du texte, une période, un thème). subtitle : précision courte au-dessus du titre (« Mouvement 1 · vers 1 à 8 », « 1789-1792 ») ou \"\""
  },
  retenir: {
    fields: { title: str(), items: strs() },
    use: "l'essentiel en quelques phrases : souvent en tout premier, ou en bilan à la fin d'une partie"
  },
  texte: {
    fields: { title: str(), text: str('Paragraphes séparés par une ligne vide') },
    use: 'du cours rédigé en paragraphes, quand les idées s’enchaînent (récit historique, raisonnement, contexte, explication)'
  },
  liste: {
    fields: { title: str(), items: strs() },
    use: 'des points de cours, une idée précise par élément'
  },
  definitions: {
    fields: { title: str(), items: objs({ term: str(), definition: str() }) },
    use: 'vocabulaire, notions, personnages, figures de style, mots de langue étrangère et leur traduction… avec un titre adapté (« Vocabulaire », « Personnages clés », « Figures de style »)'
  },
  propriete: {
    fields: { label: str('Théorème, Propriété, Règle, Loi, Principe…'), title: str(), text: str(), example: str() },
    use: "un énoncé à connaître exactement (théorème, propriété, règle de grammaire, loi, principe) ; label = le mot qui convient ; example peut être \"\""
  },
  formules: {
    fields: { title: str(), items: objs({ formula: str(), legend: str('Ce que veut dire chaque lettre, les unités') }) },
    use: 'les formules à connaître, avec ce que veut dire chaque lettre et les unités'
  },
  methode: {
    fields: { title: str(), steps: strs(), example: str() },
    use: 'un savoir-faire attendu au contrôle, en étapes dans l’ordre, avec un exemple résolu en entier (ou "")'
  },
  exemple: {
    fields: { title: str(), statement: str('Énoncé'), solution: str('Solution complète') },
    use: 'un exemple ou un exercice résolu en entier, pour voir le cours appliqué'
  },
  tableau: {
    fields: { title: str(), columns: strs('2 à 4 colonnes'), rows: { type: 'array', items: strs() } },
    use: 'comparer, classer ou récapituler (2 à 4 colonnes ; chaque ligne a autant de cases que de colonnes)'
  },
  chronologie: {
    fields: { title: str(), items: objs({ date: str(), event: str() }) },
    use: 'des dates et ce qui s’est passé, dans l’ordre'
  },
  analyse: {
    fields: { title: str(), items: objs({ quote: str('Citation exacte'), device: str('Procédé'), meaning: str('Interprétation') }) },
    use: "l'étude d'un texte : une citation exacte, le procédé (figure de style, temps, champ lexical, rythme…) et ce qu'il montre ; le cœur d'une lecture linéaire ou d'un commentaire"
  },
  citation: {
    fields: { text: str(), author: str(), comment: str() },
    use: 'une citation à connaître (auteur, philosophe, personnage historique, document) et ce qu’elle montre'
  },
  extrait: {
    fields: { title: str(), author: str(), lines: strs('Une ligne ou un vers par élément, "" entre deux strophes') },
    use: 'un texte à connaître mot pour mot ou à avoir sous les yeux : poème, récitation, définition par cœur, extrait étudié ; une ligne ou un vers par élément, "" entre deux strophes'
  },
  etapes: {
    fields: { title: str(), steps: strs() },
    use: 'un enchaînement : processus, cycle, mécanisme, causes → conséquences (des étapes courtes)'
  },
  plan: {
    fields: { title: str(), parts: objs({ title: str(), points: strs() }) },
    use: 'un plan de dissertation, de commentaire ou de composition (parties I, II, III ; points A, B, C)'
  },
  carte: {
    fields: { center: str(), branches: objs({ title: str(), items: strs() }) },
    use: 'une carte mentale pour avoir la vue d’ensemble d’un chapitre (3 à 6 branches, des mots-clés courts)'
  },
  code: {
    fields: { title: str(), language: str(), code: str('Le code, avec ses retours à la ligne et son indentation'), explanation: str() },
    use: 'un programme ou un algorithme, avec son explication'
  },
  attention: {
    fields: { title: str(), items: strs() },
    use: 'les erreurs fréquentes et les confusions à éviter'
  },
  astuce: {
    fields: { title: str(), items: strs() },
    use: 'des moyens mnémotechniques et des astuces pour retenir ou pour réussir le contrôle'
  },
  encadre: {
    fields: { label: str('Problématique, Contexte, Thèse, À savoir…'), text: str() },
    use: 'une idée à mettre en avant, avec son nom (label) : « Problématique », « Contexte », « Thèse », « À savoir », « Ouverture »…'
  },
  exercices: {
    fields: { title: str(), items: objs({ question: str(), answer: str('Réponse ou corrigé complet') }) },
    use: 'des questions type contrôle, du plus simple au plus difficile, avec la réponse ou le corrigé complet (imprimé à la fin de la fiche)'
  }
}

/** Les champs de chaque balise (vérification des fiches de la bibliothèque : scripts/library/check.ts). */
export const BLOCK_FIELDS = Object.fromEntries(Object.entries(BLOCKS).map(([type, spec]) => [type, Object.keys(spec.fields)])) as Record<AiBlockType, string[]>

/** Quand utiliser chaque balise (même texte que dans le prompt de l'IA). */
export const BLOCK_USES = Object.fromEntries(Object.entries(BLOCKS).map(([type, spec]) => [type, spec.use])) as Record<AiBlockType, string>

/** Forme d'un champ de balise (schéma JSON simplifié) : l'éditeur de fiches de la page /admin s'en sert. */
export interface BlockFieldSchema {
  type: 'string' | 'array' | 'object'
  description?: string
  items?: BlockFieldSchema
  properties?: Record<string, BlockFieldSchema>
}

/** Les champs de chaque balise, avec leur forme (éditeur de fiches de la page /admin). */
export const BLOCK_SCHEMAS = Object.fromEntries(Object.entries(BLOCKS).map(([type, spec]) => [type, spec.fields])) as unknown as Record<
  AiBlockType,
  Record<string, BlockFieldSchema>
>

/** Titre par défaut de chaque bloc quand l'IA n'en a pas donné. */
const DEFAULT_TITLE: Partial<Record<FicheBlockType, string>> = {
  retenir: 'À retenir',
  definitions: 'Vocabulaire et définitions',
  formules: 'Formules à connaître',
  methode: 'Méthode',
  exemple: 'Exemple',
  tableau: 'À connaître',
  chronologie: 'Chronologie',
  analyse: 'Analyse du texte',
  extrait: 'Le texte',
  etapes: 'Les étapes',
  plan: 'Plan',
  code: 'Programme',
  attention: 'Attention aux pièges',
  astuce: 'Astuces pour retenir',
  exercices: 'Je m’entraîne'
}

/** Titre par défaut d'un type de bloc ("" s'il n'en a pas). */
export function defaultTitle(type: FicheBlockType): string {
  return DEFAULT_TITLE[type] ?? ''
}

/** Titre affiché d'un bloc (celui de l'IA, sinon le titre par défaut ; "" pour un texte ou une liste sans titre). */
export function blockTitle(b: FicheBlock): string {
  return ('title' in b && b.title) || DEFAULT_TITLE[b.type] || ''
}

/** Schéma JSON envoyé à Gemini, Claude et Ollama (sorties structurées). */
export const FICHE_SCHEMA = obj({
  label: str('Genre de fiche en 2 à 4 mots'),
  blocks: {
    type: 'array',
    description: 'Les blocs de la fiche, choisis et ordonnés selon ce qu’il faut apprendre',
    items: {
      anyOf: Object.entries(BLOCKS).map(([type, spec]) => obj({ type: { type: 'string', enum: [type] }, ...spec.fields }, spec.use))
    }
  },
  beyondSources: str('Ce qui a été complété hors des documents fournis (chaîne vide sinon)')
})

/** « items: [{ term, definition }] » : la forme d'un champ, pour le prompt. */
function shape(s: Schema): string {
  const items = s.items as Schema | undefined
  if (s.type === 'array' && items?.type === 'object') return `[{ ${Object.keys(items.properties as Schema).join(', ')} }]`
  return ''
}

export function fichePrompt(topic: string): string {
  const catalog = Object.entries(BLOCKS)
    .map(([type, spec]) => {
      const fields = Object.entries(spec.fields).map(([name, s]) => (shape(s) ? `${name}: ${shape(s)}` : name))
      return `- ${type} { ${fields.join(', ')} } : ${spec.use} ;`
    })
    .join('\n')
  return `Rédige une fiche de révision COMPLÈTE pour « ${topic} », en JSON.

La règle la plus importante : la fiche doit contenir TOUTES les informations des documents fournis. Un élève doit pouvoir réviser son contrôle avec cette seule fiche. Ne résume pas au point de perdre une information : chaque définition, propriété, théorème, formule, date, personnage, lieu, chiffre, exemple, exception, citation, schéma (décrit en mots) ou ligne de code des documents doit s'y retrouver. Une fiche longue et complète vaut mieux qu'une fiche courte qui oublie des choses : il n'y a pas de limite de pages.

C'est toi qui construis la fiche. Elle est une suite de blocs (« blocks ») que tu choisis, que tu ordonnes et que tu répètes autant que nécessaire, selon ce qu'il faut apprendre et la meilleure façon de l'apprendre. Il n'y a pas de plan imposé : un chapitre de maths, une lecture linéaire, une leçon d'histoire, une liste de vocabulaire ou un poème à apprendre par cœur ne se présentent pas de la même façon. N'utilise un bloc que s'il aide vraiment à réviser ce cours : pas de méthode, de formule, de date ou d'exercice inventés juste pour remplir un bloc. Si le cours est surtout un texte à apprendre, la fiche peut tenir en quelques blocs ; s'il est long, utilise beaucoup de blocs et des parties.

Les blocs possibles (champ « type ») :
${catalog}

Quelques façons d'organiser une fiche (à adapter au cours, ce ne sont pas des modèles à recopier) :
- chapitre de maths ou de sciences : retenir, puis pour chaque partie : partie, definitions, propriete, formules, methode, exemple ; à la fin attention et exercices ;
- lecture linéaire ou commentaire de texte : encadre (contexte, puis problématique), extrait (le texte étudié), puis pour chaque mouvement : partie + analyse ; à la fin retenir (le bilan) et encadre (ouverture) ;
- histoire-géographie : retenir, chronologie, puis les parties avec texte, liste, definitions (notions, personnages) et etapes (causes et conséquences) ; carte pour la vue d'ensemble, plan pour une composition ;
- langue vivante : definitions (le vocabulaire et sa traduction), propriete (les règles de grammaire) avec des exemples, tableau (conjugaisons), exercices ;
- texte à apprendre par cœur : extrait, puis astuce pour le retenir, et seulement si c'est utile analyse ou definitions ;
- philosophie : encadre (problématique), definitions (notions, distinctions), citation (auteurs), plan, attention ;
- NSI : definitions, code avec son explication, etapes (algorithme), tableau (comparaisons, complexités), exercices.

- label : le genre de fiche en 2 à 4 mots (« Fiche de cours », « Lecture linéaire », « Fiche méthode », « Texte à apprendre », « Fiche vocabulaire »…) ;
- beyondSources : si tu as complété avec le programme officiel, dis en une phrase ce que tu as ajouté ; sinon une chaîne vide.

Chaque bloc a tous ses champs : mets "" (ou une liste vide) à un champ qui ne sert pas ; un title "" donne un titre par défaut. Les citations et les extraits sont recopiés exactement, sans guillemets autour.

Écriture : du français simple et précis. Mets en **gras** les mots importants. Les formules s'écrivent en texte lisible (x², √2, ≤, a/b, π, Δ = b² − 4ac), jamais en LaTeX ni avec des $. Dans un texte, le code s'écrit entre \`…\` ; un programme entier va dans un bloc code. Ne commence pas les éléments par des puces ou des numéros, et n'écris pas de titres Markdown : la mise en page est faite par l'appli.`
}

// --------------------------------------------------------- Nettoyage

/** Puces et numéros que l'IA met parfois devant les éléments de liste (l'appli met les siens). */
const LIST_MARK = /^\s*(?:[-*•·▪◦‣–—]\s+|\(?\d{1,2}[.)°]\s+|étape\s*\d{1,2}\s*[:.)–-]\s*|question\s*\d{1,2}\s*[:.)–-]\s*)/i

const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻', n: 'ⁿ', '(': '⁽', ')': '⁾' }
const SUB: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ'
}
const SYMBOLS: Record<string, string> = {
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', leq: '≤', le: '≤', leqslant: '≤', geq: '≥', ge: '≥', geqslant: '≥',
  neq: '≠', ne: '≠', approx: '≈', simeq: '≃', equiv: '≡', infty: '∞', to: '→', rightarrow: '→', longrightarrow: '→',
  Rightarrow: '⇒', implies: '⇒', leftarrow: '←', Leftarrow: '⇐', iff: '⇔', Leftrightarrow: '⇔', mapsto: '↦', in: '∈',
  notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', forall: '∀', exists: '∃', emptyset: '∅', varnothing: '∅',
  sum: 'Σ', prod: '∏', int: '∫', partial: '∂', nabla: '∇', degree: '°', circ: '°', ldots: '…', dots: '…', cdots: '⋯',
  quad: ' ', qquad: ' ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', theta: 'θ',
  lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', omega: 'ω', Gamma: 'Γ',
  Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Omega: 'Ω', ell: 'ℓ', parallel: '∥', perp: '⊥',
  angle: '∠', wedge: '∧', vee: '∨', neg: '¬', lnot: '¬', land: '∧', lor: '∨', percent: '%'
}
const SETS: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' }

/** Un argument entre accolades, ou un seul caractère. */
const ARG = String.raw`(?:\{((?:[^{}]|\{[^{}]*\})*)\}|(\\?[A-Za-z0-9]))`
/** Un seul nombre ou une seule lettre : pas besoin de parenthèses (« 2a » en a besoin : (−b)/(2a)). */
const simple = (s: string): boolean => /^(?:\d+(?:[.,]\d+)?|[A-Za-zα-ωΑ-Ω][²³]?|π)$/.test(s.trim())

function script(s: string, map: Record<string, string>, mark: string): string {
  const chars = [...s]
  return chars.every((c) => map[c]) ? chars.map((c) => map[c]).join('') : `${mark}(${s})`
}

/** Formule LaTeX → texte lisible (x², √2, a/b, ≤…). `full` : aussi les exposants et indices (dans $…$). */
function latexToText(src: string, full: boolean): string {
  // Symboles d'abord (\Delta → Δ), pour que « \sqrt{\Delta} » donne « √Δ ».
  let s = src.replace(/\\([A-Za-z]+)/g, (m, name: string) => SYMBOLS[name] ?? m)
  for (let pass = 0; pass < 4; pass++) {
    const before = s
    s = s
      .replace(/\\(?:text|mathrm|textbf|mathbf|operatorname|textit|mathit)\s*\{([^{}]*)\}/g, '$1')
      .replace(/\\mathbb\s*\{?([RNZQC])\}?/g, (_, l: string) => SETS[l] ?? l)
      .replace(new RegExp(String.raw`\\[dt]?frac\s*${ARG}\s*${ARG}`, 'g'), (_m, a1, a2, b1, b2) => {
        const a = String(a1 ?? a2)
        const b = String(b1 ?? b2)
        return `${simple(a) ? a : `(${a})`}/${simple(b) ? b : `(${b})`}`
      })
      .replace(new RegExp(String.raw`\\sqrt\s*(?:\[([^\]]*)\])?\s*${ARG}`, 'g'), (_m, n, a1, a2) => {
        const a = String(a1 ?? a2)
        const root = n === '3' ? '∛' : n === '4' ? '∜' : n ? `${n}√` : '√'
        return simple(a) ? `${root}${a}` : `${root}(${a})`
      })
      .replace(new RegExp(String.raw`\\(?:vec|overrightarrow)\s*${ARG}`, 'g'), (_m, a1, a2) => `vecteur ${a1 ?? a2}`)
      .replace(new RegExp(String.raw`\\overline\s*${ARG}`, 'g'), (_m, a1, a2) => `${a1 ?? a2}̄`)
    if (s === before) break
  }
  s = s
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)\s*/g, '')
    .replace(/\\([{}%$&#_])/g, '$1')
    .replace(/\\[,;:!]/g, ' ')
    .replace(/\\\\/g, ' ')
    .replace(/\\([A-Za-z]+)/g, (_m, name: string) => SYMBOLS[name] ?? name)
  if (full) {
    s = s
      .replace(/\^\{([^{}]*)\}|\^(\S)/g, (_m, a, b) => script(String(a ?? b), SUP, '^'))
      .replace(/_\{([^{}]*)\}|_(\w)/g, (_m, a, b) => script(String(a ?? b), SUB, '_'))
      .replace(/[{}]/g, '')
  }
  return s.replace(/[ \t]{2,}/g, ' ')
}

/**
 * Bizarreries fréquentes des IA (surtout Gemini) : formules en LaTeX ($x^2$, \frac{a}{b}),
 * entités HTML, « \n » écrits en toutes lettres. Le code (entre `…` ou ```) n'est pas touché.
 */
export function tidy(text: string): string {
  if (!text) return text
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => {
      if (i % 2) return part
      let s = part
        .replace(/\\n(?![a-z])/g, '\n')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
      // $…$, $$…$$, \(…\), \[…\] : vraie formule (pas « 5 $ et 10 $ » : pas d'espace collé aux $).
      s = s.replace(/\$\$([^$]+)\$\$|\$(?!\s)([^$\n]+?)(?<!\s)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g, (_m, a, b, c, d) =>
        latexToText(String(a ?? b ?? c ?? d), true)
      )
      // Commandes LaTeX restées hors des $ (\Delta, \times, \frac…).
      if (/\\[A-Za-z]{2,}/.test(s)) s = latexToText(s, false)
      // Exposants écrits « x^2 », « 10^-3 » (pas « 10^8,5 » : un exposant décimal reste tel quel).
      return s.replace(/([\w)²³])\^\{?([-−]?\d{1,3})\}?(?![.,]\d)/g, (_m, base: string, exp: string) => base + script(exp, SUP, '^'))
    })
    .join('')
    .trim()
}

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? tidy(v).slice(0, max) : '')
const item = (v: unknown, max: number): string => clip(v, max + 20).replace(LIST_MARK, '').trim().slice(0, max)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const items = (v: unknown, n: number, max: number): string[] =>
  list(v)
    .map((x) => item(x, max))
    .filter(Boolean)
    .slice(0, n)

/** « Aucun », « Rien », « N/A »… : l'IA n'a rien ajouté. */
const NOTHING = /^(?:aucun(?:e)?|rien|néant|none|n\/a|non|-|—|\.)\.?$/i

/** Premier champ présent parmi plusieurs noms possibles (l'IA ne respecte pas toujours le format). */
function pick(o: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]
  return undefined
}

/** « Méthode », « method », « METHODES » → « methode » (sans accents, minuscules, lettres seules). */
const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')

/**
 * Les mots-clés reconnus pour chaque balise, au cas où l'IA écrit le type autrement
 * (synonyme, anglais, pluriel, accents) — surtout les modèles sur PC, ou si le schéma a été refusé.
 */
const ALIASES: Record<string, FicheBlockType> = {
  section: 'partie', titre: 'partie', chapitre: 'partie', heading: 'partie', mouvement: 'partie', part: 'partie',
  essentiel: 'retenir', aretenir: 'retenir', resume: 'retenir', bilan: 'retenir', synthese: 'retenir', key: 'retenir', summary: 'retenir',
  paragraphe: 'texte', cours: 'texte', text: 'texte', paragraph: 'texte', redaction: 'texte',
  points: 'liste', list: 'liste', puces: 'liste',
  definition: 'definitions', vocabulaire: 'definitions', notion: 'definitions', notions: 'definitions', lexique: 'definitions', glossaire: 'definitions', personnages: 'definitions', vocabulary: 'definitions',
  proprietes: 'propriete', theoreme: 'propriete', regle: 'propriete', loi: 'propriete', principe: 'propriete', property: 'propriete', theorem: 'propriete', rule: 'propriete',
  formule: 'formules', formula: 'formules', formulas: 'formules',
  methodes: 'methode', method: 'methode', savoirfaire: 'methode',
  exemples: 'exemple', example: 'exemple', exerciceresolu: 'exemple',
  table: 'tableau', tableaux: 'tableau', memo: 'tableau', comparaison: 'tableau',
  dates: 'chronologie', frise: 'chronologie', timeline: 'chronologie', reperes: 'chronologie',
  lecture: 'analyse', lecturelineaire: 'analyse', procedes: 'analyse', commentaire: 'analyse', analysis: 'analyse',
  quote: 'citation', citations: 'citation',
  texteaapprendre: 'extrait', parcoeur: 'extrait', poeme: 'extrait', recitation: 'extrait', extract: 'extrait', poem: 'extrait',
  etape: 'etapes', processus: 'etapes', enchainement: 'etapes', cycle: 'etapes', schema: 'etapes', causes: 'etapes', steps: 'etapes',
  plandetaille: 'plan', outline: 'plan',
  cartementale: 'carte', mindmap: 'carte', schemaheuristique: 'carte',
  programme: 'code', algorithme: 'code', algorithm: 'code',
  pieges: 'attention', piege: 'attention', erreurs: 'attention', warning: 'attention', pitfalls: 'attention',
  astuces: 'astuce', mnemotechnique: 'astuce', moyenmnemotechnique: 'astuce', conseil: 'astuce', conseils: 'astuce', tip: 'astuce', tips: 'astuce',
  problematique: 'encadre', contexte: 'encadre', these: 'encadre', info: 'encadre', remarque: 'encadre', callout: 'encadre',
  exercice: 'exercices', questions: 'exercices', question: 'exercices', quiz: 'exercices', entrainement: 'exercices', exercises: 'exercices'
}

/** Type d'un bloc : la balise écrite par l'IA, un de ses mots-clés, sinon deviné d'après ses champs. */
function blockType(o: Record<string, unknown>): FicheBlockType | null {
  const t = typeof o.type === 'string' ? fold(o.type) : ''
  if (t === 'figure') return 'figure'
  if (t in BLOCKS) return t as FicheBlockType
  if (ALIASES[t]) return ALIASES[t]
  if (t.endsWith('s') && (t.slice(0, -1) in BLOCKS || ALIASES[t.slice(0, -1)])) return (ALIASES[t.slice(0, -1)] ?? t.slice(0, -1)) as FicheBlockType
  if (Array.isArray(o.rows)) return 'tableau'
  if (Array.isArray(o.lines)) return 'extrait'
  if (Array.isArray(o.branches)) return 'carte'
  if (Array.isArray(o.parts)) return 'plan'
  if (typeof o.code === 'string') return 'code'
  if (Array.isArray(o.steps)) return typeof o.example === 'string' ? 'methode' : 'etapes'
  const first = rec(list(o.items)[0])
  if ('term' in first) return 'definitions'
  if ('question' in first) return 'exercices'
  if ('date' in first) return 'chronologie'
  if ('quote' in first) return 'analyse'
  if ('formula' in first) return 'formules'
  if (Array.isArray(o.items)) return 'liste'
  if (typeof o.text === 'string') return typeof o.label === 'string' ? 'encadre' : 'texte'
  return null
}

/** Texte recopié tel quel (code) : seulement les ``` autour retirés. */
const raw = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? v
        .replace(/^\s*```[\w+-]*\n?/, '')
        .replace(/\n?```\s*$/, '')
        .replace(/\s+$/, '')
        .slice(0, max)
    : ''

/** Guillemets autour d'une citation : Sacado met les siens. */
const unquote = (s: string): string => s.replace(/^[«"“„]\s*/, '').replace(/\s*[»"”]$/, '')

/** Lignes d'un extrait : pas plus d'une ligne vide d'affilée (entre deux strophes), aucune au bord. */
function lines(v: unknown, text: unknown): string[] {
  const src = Array.isArray(v) ? v : typeof text === 'string' ? text.split('\n') : []
  const out: string[] = []
  for (const l of src.slice(0, 160)) {
    const s = typeof l === 'string' ? tidy(l).slice(0, 300) : ''
    if (s || (out.length && out[out.length - 1] !== '')) out.push(s)
  }
  while (out.length && !out[out.length - 1]) out.pop()
  return out
}

const FIGURE_TAILLES: FigureTaille[] = ['petite', 'moyenne', 'grande']

/**
 * Un bloc écrit par l'IA → bloc propre (longueurs bornées), ou null s'il est vide. `figures` : illustrations de la
 * banque acceptées (fiches de la bibliothèque seulement ; jamais dans une réponse de l'IA).
 */
function normalizeBlock(o: Record<string, unknown>, figures: boolean): FicheBlock | null {
  const type = blockType(o)
  const title = item(pick(o, 'title', 'titre', 'heading', 'name'), 200)
  const strItems = (n: number, max: number): string[] => items(pick(o, 'items', 'points', 'list', 'content'), n, max)
  switch (type) {
    case 'figure': {
      const media = typeof o.media === 'string' && /^[a-z0-9]{6,32}$/.test(o.media) ? o.media : ''
      const taille = FIGURE_TAILLES.includes(o.taille as FigureTaille) ? (o.taille as FigureTaille) : 'moyenne'
      return figures && media ? { type, media, legende: clip(o.legende, 400), credit: item(o.credit, 200), taille } : null
    }
    case 'partie':
      return title ? { type, title, subtitle: item(pick(o, 'subtitle', 'kicker', 'soustitre'), 160) } : null
    case 'retenir':
    case 'liste':
    case 'attention':
    case 'astuce': {
      const entries = strItems(type === 'liste' ? 30 : 16, 900)
      return entries.length ? { type, title, items: entries } : null
    }
    case 'texte': {
      const text = clip(pick(o, 'text', 'content', 'body', 'paragraphs'), 8000)
      return text ? { type, title, text } : null
    }
    case 'definitions': {
      const defs = list(pick(o, 'items', 'notions', 'terms', 'words'))
        .map((x) => {
          const d = rec(x)
          return { term: item(pick(d, 'term', 'word', 'name', 'mot', 'terme'), 200), definition: clip(pick(d, 'definition', 'meaning', 'translation', 'def'), 1500) }
        })
        .filter((d) => d.term || d.definition)
        .slice(0, 60)
      return defs.length ? { type, title, items: defs } : null
    }
    case 'propriete': {
      const text = clip(pick(o, 'text', 'statement', 'enonce'), 2000)
      return text || title ? { type, label: item(o.label, 40), title, text, example: clip(o.example, 2500) } : null
    }
    case 'formules': {
      const formulas = list(o.items)
        .map((x) => ({ formula: clip(pick(rec(x), 'formula', 'formule'), 300), legend: clip(pick(rec(x), 'legend', 'meaning', 'description'), 700) }))
        .filter((f) => f.formula)
        .slice(0, 30)
      return formulas.length ? { type, title, items: formulas } : null
    }
    case 'methode': {
      const steps = items(o.steps, 15, 700)
      return steps.length || title ? { type, title, steps, example: clip(o.example, 3000) } : null
    }
    case 'exemple': {
      const statement = clip(pick(o, 'statement', 'question', 'enonce', 'text'), 2500)
      const solution = clip(pick(o, 'solution', 'answer', 'correction'), 4000)
      return statement || solution ? { type, title, statement, solution } : null
    }
    case 'tableau': {
      const rawRows = list(o.rows).map((r) => list(r))
      let columns = list(o.columns)
        .map((c) => clip(c, 80))
        .slice(0, 5)
      while (columns.length && !columns[columns.length - 1]) columns.pop()
      const n = Math.min(5, columns.length || Math.max(1, ...rawRows.map((r) => r.length)))
      const rows = rawRows
        .map((r) => Array.from({ length: n }, (_, i) => clip(r[i], 500)))
        .filter((r) => r.some(Boolean))
        .slice(0, 60)
      if (!columns.some(Boolean)) columns = []
      return rows.length ? { type, title, columns, rows } : null
    }
    case 'chronologie': {
      const events = list(o.items)
        .map((x) => ({ date: item(pick(rec(x), 'date', 'year', 'annee'), 80), event: clip(pick(rec(x), 'event', 'text', 'evenement', 'description'), 900) }))
        .filter((e) => e.event)
        .slice(0, 50)
      return events.length ? { type, title, items: events } : null
    }
    case 'analyse': {
      const rows = list(o.items)
        .map((x) => {
          const a = rec(x)
          return {
            quote: unquote(clip(pick(a, 'quote', 'citation'), 700)),
            device: clip(pick(a, 'device', 'procede', 'figure'), 300),
            meaning: clip(pick(a, 'meaning', 'interpretation', 'analyse', 'effet'), 1500)
          }
        })
        .filter((a) => a.quote || a.meaning)
        .slice(0, 40)
      return rows.length ? { type, title, items: rows } : null
    }
    case 'citation': {
      const text = unquote(clip(pick(o, 'text', 'quote', 'citation'), 1500))
      return text ? { type, text, author: item(o.author, 200), comment: clip(pick(o, 'comment', 'meaning', 'explanation'), 1500) } : null
    }
    case 'extrait': {
      const l = lines(o.lines, pick(o, 'text', 'content'))
      return l.length ? { type, title, author: item(o.author, 200), lines: l } : null
    }
    case 'etapes': {
      const steps = items(pick(o, 'steps', 'items'), 14, 500)
      return steps.length ? { type, title, steps } : null
    }
    case 'plan': {
      const parts = list(o.parts)
        .map((x) => ({ title: item(rec(x).title, 240), points: items(pick(rec(x), 'points', 'items'), 8, 600) }))
        .filter((p) => p.title || p.points.length)
        .slice(0, 6)
      return parts.length ? { type, title, parts } : null
    }
    case 'carte': {
      const branches = list(o.branches)
        .map((x) => ({ title: item(rec(x).title, 120), items: items(pick(rec(x), 'items', 'points'), 8, 240) }))
        .filter((b) => b.title)
        .slice(0, 8)
      const center = item(pick(o, 'center', 'centre', 'title'), 140)
      return branches.length ? { type, center, branches } : null
    }
    case 'code': {
      const code = raw(o.code, 8000)
      return code ? { type, title, language: item(o.language, 30), code, explanation: clip(o.explanation, 2500) } : null
    }
    case 'encadre': {
      const text = clip(pick(o, 'text', 'content'), 2500)
      return text ? { type, label: item(pick(o, 'label', 'title'), 60), text } : null
    }
    case 'exercices': {
      const qs = list(pick(o, 'items', 'questions'))
        .map((x) => ({ question: item(rec(x).question, 900), answer: item(pick(rec(x), 'answer', 'correction', 'reponse'), 2500) }))
        .filter((q) => q.question)
        .slice(0, 25)
      return qs.length ? { type, title, items: qs } : null
    }
    default:
      return null
  }
}

/** Fiches de l'ancien format (plan fixe, avant la 0.8) → les mêmes blocs qu'avant, dans le même ordre. */
function legacyBlocks(o: Record<string, unknown>): unknown[] {
  const memo = rec(o.memo)
  return [
    { type: 'retenir', title: '', items: o.essentials },
    ...list(o.lessons).map((l) => ({ type: 'liste', title: rec(l).title, items: rec(l).points })),
    { type: 'definitions', title: '', items: o.notions },
    ...list(o.methods).map((m) => ({ ...rec(m), type: 'methode' })),
    { type: 'tableau', title: memo.title || 'À connaître par cœur', columns: memo.columns, rows: memo.rows },
    { type: 'attention', title: '', items: o.pitfalls },
    { type: 'exercices', title: '', items: o.questions }
  ]
}

/**
 * Réponse de l'IA (ou fiche reçue d'un autre élève) → fiche propre en blocs, aux longueurs bornées.
 * `figures` : fiche de la bibliothèque (page /admin), qui peut avoir des illustrations de la banque.
 */
export function normalizeFiche(input: unknown, { figures = false }: { figures?: boolean } = {}): FicheContent {
  const o = rec(input)
  const beyond = clip(o.beyondSources, 600)
  const source = Array.isArray(o.blocks) ? o.blocks : legacyBlocks(o)
  return {
    label: item(o.label, 60),
    blocks: source
      .map((b) => normalizeBlock(rec(b), figures))
      .filter((b): b is FicheBlock => b !== null)
      .slice(0, 150),
    beyondSources: NOTHING.test(beyond) ? '' : beyond
  }
}

/** Les blocs d'une fiche (les anciennes fiches à plan fixe sont converties). */
export function ficheBlocks(f: FicheContent): FicheBlock[] {
  return f.blocks ?? normalizeFiche(f).blocks ?? []
}

export function isEmptyFiche(f: FicheContent): boolean {
  return !ficheBlocks(f).some((b) => b.type !== 'partie')
}

// ------------------------------------------------- Lecture en direct

/**
 * JSON incomplet (l'IA est encore en train d'écrire) → objet lisible : on referme la chaîne,
 * les tableaux et les objets ouverts, et on retire le dernier morceau inachevé.
 */
export function parsePartialJson(text: string): unknown {
  const start = text.indexOf('{')
  if (start < 0) return null
  let out = ''
  const stack: string[] = []
  let inString = false
  let escaped = false
  for (const ch of text.slice(start)) {
    out += ch
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') stack.push('}')
    else if (ch === '[') stack.push(']')
    else if (ch === '}' || ch === ']') stack.pop()
  }
  if (inString) out = `${escaped ? out.slice(0, -1) : out}"`
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return JSON.parse(out + [...stack].reverse().join(''))
    } catch {
      const before = out
      out = out
        .replace(/[,:]\s*$/, '')
        .replace(/,?\s*"(?:[^"\\]|\\.)*"\s*:?\s*$/, '')
        .replace(/,?\s*[-\w.]+\s*$/, '')
      if (out === before) return null
    }
  }
  return null
}

// --------------------------------------------- Fiches de l'ancien format

export interface MarkdownSection {
  title: string
  body: string
}

/** Anciennes fiches (Markdown) : découpées par titres « ## » pour être dessinées en blocs. */
export function splitMarkdown(md: string): MarkdownSection[] {
  const sections: MarkdownSection[] = []
  let current: MarkdownSection | null = null
  for (const line of md.split('\n')) {
    const h = /^#{1,3}\s+(.+?)\s*#*$/.exec(line)
    if (h) {
      if (current) sections.push(current)
      current = { title: h[1]!.replace(/\*\*/g, ''), body: '' }
    } else {
      if (!current) current = { title: '', body: '' }
      current.body += `${line}\n`
    }
  }
  if (current) sections.push(current)
  return sections.map((s) => ({ ...s, body: s.body.trim() })).filter((s) => s.title || s.body)
}

// ------------------------------------------------------------ Partage

const DAY = 86_400_000

/**
 * Suppression automatique d'une révision partagée (le serveur et l'appli utilisent ce même calcul) :
 * 3 jours après le contrôle (fin de journée, heure de Paris), ou 1 semaine pour une fiche de cours.
 * Un contrôle déjà passé depuis longtemps compte comme une fiche de cours.
 */
export function shareExpiry(testDate: string | undefined, now = Date.now()): number {
  if (testDate) {
    const end = Date.parse(`${testDate}T23:59:59+01:00`) + 3 * DAY
    if (Number.isFinite(end) && end > now + DAY) return Math.min(end, now + 60 * DAY)
  }
  return now + 7 * DAY
}

// ----------------------------------------------------------- Texte

/** Numéro de la première question de chaque bloc d'exercices (numérotation continue jusqu'au corrigé). */
export function exerciseStarts(blocks: FicheBlock[]): number[] {
  let n = 1
  return blocks.map((b) => {
    const start = n
    if (b.type === 'exercices') n += b.items.length
    return start
  })
}

const cell = (c: string): string => c.replace(/\|/g, '\|').replace(/\n/g, ' ')

function blockMarkdown(b: FicheBlock, start: number): string[] {
  const head = blockTitle(b) ? [`### ${blockTitle(b)}`] : []
  const bullets = (items: string[]): string[] => items.map((x) => `- ${x}`)
  switch (b.type) {
    case 'partie':
      return [`## ${b.subtitle ? `${b.subtitle} · ` : ''}${b.title}`]
    case 'retenir':
    case 'liste':
    case 'attention':
    case 'astuce':
      return [...head, ...bullets(b.items)]
    case 'texte':
      return [...head, b.text]
    case 'definitions':
      return [...head, ...b.items.map((d) => `- **${d.term}** : ${d.definition}`)]
    case 'propriete':
      return [`### ${[b.label || 'Propriété', b.title].filter(Boolean).join(' : ')}`, b.text, ...(b.example ? [`Exemple : ${b.example}`] : [])]
    case 'formules':
      return [...head, ...b.items.map((f) => `- ${f.formula}${f.legend ? ` (${f.legend})` : ''}`)]
    case 'methode':
      return [...head, ...b.steps.map((s, i) => `${i + 1}. ${s}`), ...(b.example ? [`Exemple : ${b.example}`] : [])]
    case 'exemple':
      return [...head, b.statement, ...(b.solution ? [`Solution : ${b.solution}`] : [])].filter(Boolean)
    case 'tableau': {
      const cols = b.columns.length ? b.columns : b.rows[0]!.map(() => ' ')
      return [
        ...head,
        `| ${cols.map(cell).join(' | ')} |`,
        `| ${cols.map(() => '---').join(' | ')} |`,
        ...b.rows.map((r) => `| ${cols.map((_, i) => cell(r[i] ?? '')).join(' | ')} |`)
      ]
    }
    case 'chronologie':
      return [...head, ...b.items.map((e) => `- **${e.date}** : ${e.event}`)]
    case 'analyse':
      return [...head, ...b.items.map((a) => `- « ${a.quote} »${a.device ? ` — ${a.device}` : ''}${a.meaning ? ` : ${a.meaning}` : ''}`)]
    case 'citation':
      return [`> « ${b.text} »${b.author ? ` (${b.author})` : ''}`, ...(b.comment ? [b.comment] : [])]
    case 'extrait':
      return [...head, ...(b.author ? [b.author] : []), b.lines.map((l) => (l ? `> ${l}` : '>')).join('\n')]
    case 'etapes':
      return [...head, b.steps.join(' → ')]
    case 'plan':
      return [...head, ...b.parts.flatMap((p, i) => [`${ROMAN[i] ?? i + 1}. ${p.title}`, ...p.points.map((x, k) => `   ${String.fromCharCode(65 + k)}. ${x}`)])]
    case 'carte':
      return [`### ${b.center || 'Carte mentale'}`, ...b.branches.flatMap((br) => [`- **${br.title}**`, ...br.items.map((x) => `  - ${x}`)])]
    case 'code':
      return [...head, `\`\`\`${b.language.toLowerCase()}\n${b.code}\n\`\`\``, ...(b.explanation ? [b.explanation] : [])]
    case 'encadre':
      return [`**${b.label || 'À savoir'} :** ${b.text}`]
    case 'exercices':
      return [...head, ...b.items.map((q, i) => `${start + i}. ${q.question}`)]
    case 'figure':
      return b.legende ? [`*Illustration : ${b.legende}*`] : []
  }
}

/** Parties I, II, III… des plans. */
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']

/** Fiche → Markdown (pour la copier dans un autre logiciel, et pour faire un quiz à partir de la fiche). */
export function ficheToMarkdown(doc: Pick<RevisionDoc, 'title' | 'fiche' | 'markdown'>): string {
  const f = doc.fiche
  if (!f) return doc.markdown ?? ''
  const blocks = ficheBlocks(f)
  const starts = exerciseStarts(blocks)
  const out: string[] = [`# ${doc.title}`]
  blocks.forEach((b, i) => out.push(...blockMarkdown(b, starts[i]!)))
  const answers = blocks.flatMap((b) => (b.type === 'exercices' ? b.items.map((q) => q.answer) : []))
  if (answers.some(Boolean)) out.push('## Corrigé', ...answers.map((a, i) => `${i + 1}. ${a || '—'}`))
  if (f.beyondSources) out.push(`> Hors des documents fournis : ${f.beyondSources}`)
  return out.join('\n\n').replace(/\n\n(- |\d+\. |\| |   [A-Z]\. |  - )/g, '\n$1')
}
