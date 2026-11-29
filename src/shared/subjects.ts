// Noms de matières lisibles et couleurs stables.
// EcoleDirecte renvoie des libellés en majuscules sans accents (« HISTOIRE-GEOGRAPHIE »).

const KNOWN: Array<[RegExp, string, number]> = [
  // [motif sur le libellé brut, libellé propre, teinte HSL]
  [/MATH.*EXPERT/, 'Maths expertes', 240],
  [/MATH.*COMPL/, 'Maths complémentaires', 232],
  [/^MATH/, 'Mathématiques', 222],
  [/^FRAN/, 'Français', 0],
  [/HIST.*GEO|^HIST/, 'Histoire-Géographie', 32],
  [/^GEO/, 'Géographie', 38],
  [/ANGLAIS/, 'Anglais', 265],
  [/ESPAGNOL/, 'Espagnol', 330],
  [/ALLEMAND/, 'Allemand', 300],
  [/ITALIEN/, 'Italien', 150],
  [/PHYSIQUE.?CHIMIE|PHYS.*CHIM|^PH-?CH/, 'Physique-Chimie', 190],
  [/S\.?V\.?T|SCIENCES? (DE LA )?VIE/, 'SVT', 130],
  [/ED\.? ?PHYSIQUE|^E\.?P\.?S|EDUCATION PHYSIQUE/, 'EPS', 20],
  // SNT et NSI avant « Technologie » : « SCIENCES NUMERIQUES ET TECHNOLOGIE » = SNT.
  [/^SNT|NUMERIQUES? (ET )?TECHNO/, 'SNT', 205],
  [/NUMERIQUE.*INFORM|^NSI/, 'NSI', 210],
  [/TECHNO/, 'Technologie', 175],
  [/ARTS? PLAST/, 'Arts plastiques', 310],
  [/MUSIC/, 'Éducation musicale', 280],
  [/ECONO.*SOC|^S\.?E\.?S\.?$/, 'SES', 95],
  [/MORAL.*CIVI|^E\.?M\.?C/, 'EMC', 45],
  [/PHILO/, 'Philosophie', 250],
  [/^LATIN|LANGUES? ET CULT.*ANTIQ/, 'Latin', 55],
  [/^GREC/, 'Grec', 60],
  [/^ENS[A-Z]*\.? ?SCIENTIF/, 'Enseignement scientifique', 160],
  [/ORIEN/, 'Orientation', 185],
  [/^PASTO/, 'Pastorale', 290],
  [/VIE DE CLASSE/, 'Vie de classe', 220],
  [/ACCOMPAGN/, 'Accompagnement perso.', 200],
  [/HUMANITES|HLP/, 'HLP', 15],
  [/^HGGSP|GEOPOLITIQUE/, 'HGGSP', 28],
  [/LLCER|LITT.*ETRANG/, 'LLCER', 270]
]

const SMALL_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'à', 'a', 'au', 'aux', 'par'])

function normalize(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim()
    // « SPE NSI », « SPECIALITE MATHEMATIQUES », « ENS. SPE PHYSIQUE… » : on ignore le préfixe.
    .replace(/^(ENS(EIGNEMENT)?\.?\s+(DE\s+)?)?SPE(CIALITE|\.)?\s+(DE\s+|EN\s+)?/, '')
}

function titleCase(raw: string): string {
  return raw
    .toLowerCase()
    .split(/(\s+|-|\/)/)
    .map((word, i) => {
      if (/^\s+$|^-$|^\/$/.test(word) || word === '') return word
      // Garder les sigles (LV1, LV2…) en majuscules.
      if (/^lv\d$/i.test(word) || /^[a-z]{1,3}\d$/i.test(word)) return word.toUpperCase()
      if (i > 0 && SMALL_WORDS.has(word)) return word
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join('')
}

export function prettySubject(raw: string | undefined | null): string {
  if (!raw || !raw.trim()) return 'Autre'
  const n = normalize(raw)
  for (const [re, label] of KNOWN) {
    if (re.test(n)) {
      // Conserver la précision de langue (« Anglais LV1 »).
      const lv = n.match(/\bLV ?(\d)\b/)
      return lv && !label.includes('LV') ? `${label} LV${lv[1]}` : label
    }
  }
  return titleCase(raw.trim())
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

let overrides: Record<string, number> = {}

/** Couleurs choisies par l'utilisateur (nom de matière → teinte). */
export function setSubjectHueOverrides(map: Record<string, number>): void {
  overrides = { ...map }
}

/** Teinte automatique (sans tenir compte des choix de l'utilisateur). */
export function defaultSubjectHue(name: string, code?: string): number {
  const n = normalize(name)
  for (const [re, , hue] of KNOWN) if (re.test(n)) return hue
  return hash(code || n) % 360
}

/** Teinte (0-360) stable pour une matière, pour colorer pastilles et cours. */
export function subjectHue(name: string, code?: string): number {
  return overrides[name] ?? defaultSubjectHue(name, code)
}

/** « de Mathématiques », « d’Histoire-Géographie », « d’EPS ». */
export function ofSubject(name: string): string {
  return /^[aeiouyhàâéèêëîïôöûüAEIOUYHÀÂÉÈÊËÎÏÔÖÛÜ]/.test(name) ? `d’${name}` : `de ${name}`
}

/** « claude-opus-5-5 » → « Claude Opus 5.5 », « gemini-3.5-flash-lite » → « Gemini 3.5 Flash-Lite ». */
export function modelLabel(id: string): string {
  const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1)
  if (id.startsWith('gemini-')) {
    const [version = '', ...rest] = id.slice('gemini-'.length).split('-')
    return `Gemini ${version} ${rest.map(cap).join('-')}`.trim()
  }
  if (!id.startsWith('claude-')) return id
  const [family = '', ...version] = id.replace(/^claude-/, '').split('-')
  return `Claude ${cap(family)} ${version.filter((v) => /^\d+$/.test(v)).join('.')}`.trim()
}
