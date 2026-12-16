// Vérifie les fiches de la bibliothèque Sacado (web-public/bibliotheque/<niveau>/<matiere>/).
// Format et règles de rédaction : docs/bibliotheque.md.
//
//   node scripts/library/check.mts                 → toutes les matières
//   node scripts/library/check.mts 1re/francais    → une seule matière (ou plusieurs)
//   node scripts/library/check.mts --balises       → la liste des balises et de leurs champs
//
// Sort avec le code 1 s'il y a au moins une erreur.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLOCK_FIELDS, BLOCK_USES, normalizeFiche } from '../../src/shared/fiche.ts'

// BIBLIO_ROOT : un autre dossier (pour essayer le vérificateur sur des fiches de test).
const ROOT = process.env.BIBLIO_ROOT ? resolve(process.env.BIBLIO_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), '../../web-public/bibliotheque')

const VOIES = ['generale', 'technologique', 'professionnelle']
const CATEGORIES = ['tronc-commun', 'specialite', 'option']
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const FICHE_KEYS = ['format', 'id', 'titre', 'theme', 'resume', 'dureeMin', 'motsCles', 'fiche', 'quiz', 'sources', 'redaction', 'date']
const MATIERE_KEYS = ['format', 'id', 'nom', 'court', 'niveau', 'voies', 'categorie', 'series', 'programme', 'chapitres']

if (process.argv.includes('--balises')) {
  for (const [type, fields] of Object.entries(BLOCK_FIELDS)) {
    console.log(`- ${type} { ${fields.join(', ')} } : ${BLOCK_USES[type as keyof typeof BLOCK_USES]}`)
  }
  process.exit(0)
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const isStr = (v: unknown, min = 0, max = Infinity): boolean => typeof v === 'string' && v.trim().length >= min && v.length <= max

let errors = 0
let warnings = 0
let fiches = 0
let matieres = 0

function report(file: string, problems: string[], level: 'ERREUR' | 'attention'): void {
  for (const p of problems) {
    console.log(`  ${level} ${file} : ${p}`)
    if (level === 'ERREUR') errors++
    else warnings++
  }
}

/** Premier endroit où deux valeurs JSON diffèrent (« blocks[3].items[1] »), ou null si identiques. */
function firstDiff(a: unknown, b: unknown, path: string): string | null {
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b)) return path || '(racine)'
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path} (${a.length} éléments écrits, ${b.length} gardés)`
    for (let i = 0; i < a.length; i++) {
      const d = firstDiff(a[i], b[i], `${path}[${i}]`)
      if (d) return d
    }
    return null
  }
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const k of keys) {
      const d = firstDiff(a[k], b[k], path ? `${path}.${k}` : k)
      if (d) return d
    }
    return null
  }
  return a === b ? null : path || '(racine)'
}

/** Tous les textes d'un bloc (pour les vérifications de forme). */
function texts(v: unknown): string[] {
  if (typeof v === 'string') return [v]
  if (Array.isArray(v)) return v.flatMap(texts)
  if (isObj(v)) return Object.entries(v).flatMap(([k, x]) => (k === 'type' || k === 'code' ? [] : texts(x)))
  return []
}

function checkFiche(niveau: string, matiere: string, file: string): void {
  const rel = `${niveau}/${matiere}/${file}`
  const chapitre = file.replace(/\.json$/, '')
  const errs: string[] = []
  const warns: string[] = []
  let data: unknown
  try {
    data = JSON.parse(readFileSync(join(ROOT, niveau, matiere, file), 'utf8'))
  } catch (e) {
    report(rel, [`JSON illisible (${(e as Error).message})`], 'ERREUR')
    return
  }
  fiches++
  if (!isObj(data)) return report(rel, ['le fichier doit contenir un objet'], 'ERREUR')

  for (const k of Object.keys(data)) if (!FICHE_KEYS.includes(k) && k !== 'videos') errs.push(`champ inconnu « ${k} »`)
  for (const k of FICHE_KEYS) if (!(k in data)) errs.push(`champ manquant « ${k} »`)
  // Vidéos (facultatives) : 1 à 3, { youtube, titre, chaine, minutes }.
  if ('videos' in data) {
    if (!Array.isArray(data.videos) || data.videos.length < 1 || data.videos.length > 3) errs.push('videos : 1 à 3 vidéos (ou pas de champ)')
    else
      data.videos.forEach((v, i) => {
        if (!isObj(v) || Object.keys(v).sort().join() !== 'chaine,minutes,titre,youtube') return errs.push(`videos[${i}] : { youtube, titre, chaine, minutes } seulement`)
        if (typeof v.youtube !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(v.youtube)) errs.push(`videos[${i}].youtube : identifiant YouTube de 11 caractères`)
        if (!isStr(v.titre, 5, 120)) errs.push(`videos[${i}].titre : 5 à 120 caractères`)
        if (!isStr(v.chaine, 2, 60)) errs.push(`videos[${i}].chaine : 2 à 60 caractères`)
        if (!Number.isInteger(v.minutes) || (v.minutes as number) < 1 || (v.minutes as number) > 60) errs.push(`videos[${i}].minutes : 1 à 60`)
      })
  }
  if (!ID.test(chapitre) || chapitre.length > 60) errs.push('nom de fichier : minuscules sans accents, chiffres et tirets (60 caractères au plus)')
  if (data.format !== 1) errs.push('format doit valoir 1')
  if (data.id !== `${matiere}/${chapitre}`) errs.push(`id doit valoir « ${matiere}/${chapitre} »`)
  if (!isStr(data.titre, 3, 120)) errs.push('titre : 3 à 120 caractères')
  if (!isStr(data.theme, 0, 80)) errs.push('theme : texte de 80 caractères au plus ("" si aucun)')
  if (!isStr(data.resume, 20, 300)) errs.push('resume : 20 à 300 caractères')
  if (!Number.isInteger(data.dureeMin) || (data.dureeMin as number) < 10 || (data.dureeMin as number) > 120) errs.push('dureeMin : nombre entier de minutes entre 10 et 120')
  if (!Array.isArray(data.motsCles) || data.motsCles.length < 3 || data.motsCles.length > 15 || !data.motsCles.every((m) => isStr(m, 2, 40))) {
    errs.push('motsCles : 3 à 15 mots-clés (2 à 40 caractères chacun)')
  }
  if (!isStr(data.redaction, 5, 200)) errs.push('redaction : texte court obligatoire')
  if (typeof data.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) errs.push('date : AAAA-MM-JJ')

  // Sources : 1 à 3, courtes, en https.
  if (!Array.isArray(data.sources) || data.sources.length < 1 || data.sources.length > 3) errs.push('sources : 1 à 3 sources')
  else
    data.sources.forEach((s, i) => {
      if (!isObj(s) || Object.keys(s).sort().join() !== 'titre,url') errs.push(`sources[${i}] : { titre, url } seulement`)
      else {
        if (!isStr(s.titre, 5, 140)) errs.push(`sources[${i}].titre : 5 à 140 caractères`)
        if (typeof s.url !== 'string' || !/^https:\/\/[^\s]+$/.test(s.url)) errs.push(`sources[${i}].url : adresse https complète`)
      }
    })

  // Quiz : 5 à 10 QCM à 4 choix.
  if (!Array.isArray(data.quiz) || data.quiz.length < 5 || data.quiz.length > 10) errs.push('quiz : 5 à 10 questions')
  else
    data.quiz.forEach((q, i) => {
      if (!isObj(q) || Object.keys(q).sort().join() !== 'choix,explication,question,reponse') return errs.push(`quiz[${i}] : { question, choix, reponse, explication } seulement`)
      if (!isStr(q.question, 5, 400)) errs.push(`quiz[${i}].question : 5 à 400 caractères`)
      if (!Array.isArray(q.choix) || q.choix.length !== 4 || !q.choix.every((c) => isStr(c, 1, 200))) errs.push(`quiz[${i}].choix : exactement 4 réponses non vides`)
      else if (new Set(q.choix.map((c) => String(c).trim().toLowerCase())).size !== 4) errs.push(`quiz[${i}].choix : 4 réponses différentes`)
      if (!Number.isInteger(q.reponse) || (q.reponse as number) < 0 || (q.reponse as number) > 3) errs.push(`quiz[${i}].reponse : indice 0 à 3 de la bonne réponse`)
      if (!isStr(q.explication, 5, 600)) errs.push(`quiz[${i}].explication : 5 à 600 caractères`)
    })
  if (Array.isArray(data.quiz) && data.quiz.length >= 5) {
    const answers = new Set(data.quiz.map((q) => (isObj(q) ? q.reponse : null)))
    if (answers.size === 1) warns.push('quiz : la bonne réponse est toujours à la même place, varie-la')
  }

  // La fiche elle-même : mêmes balises que les fiches faites par l'IA dans l'appli.
  const f = data.fiche
  if (!isObj(f) || Object.keys(f).sort().join() !== 'beyondSources,blocks,label') errs.push('fiche : { label, blocks, beyondSources } seulement')
  else {
    if (!isStr(f.label, 3, 60)) errs.push('fiche.label : 3 à 60 caractères')
    if (f.beyondSources !== '') errs.push('fiche.beyondSources doit valoir ""')
    if (!Array.isArray(f.blocks) || f.blocks.length < 4) errs.push('fiche.blocks : au moins 4 blocs')
    else {
      f.blocks.forEach((b, i) => {
        if (!isObj(b) || typeof b.type !== 'string' || !(b.type in BLOCK_FIELDS)) return errs.push(`fiche.blocks[${i}] : type inconnu (voir --balises)`)
        const want = ['type', ...BLOCK_FIELDS[b.type as keyof typeof BLOCK_FIELDS]].sort().join()
        if (Object.keys(b).sort().join() !== want) errs.push(`fiche.blocks[${i}] (${b.type}) : champs attendus ${want}`)
        for (const t of texts(b)) {
          if (/^\s*#{1,6}\s/m.test(t)) errs.push(`fiche.blocks[${i}] (${b.type}) : pas de titre Markdown (#)`)
          if (/\\(?:frac|sqrt|times|leq|geq|mathbb|text)\b|\$[^$\s][^$]*\$/.test(t)) errs.push(`fiche.blocks[${i}] (${b.type}) : pas de LaTeX, écris les formules en texte (x², √2, a/b)`)
        }
      })
      // Le nettoyage de l'appli ne doit rien changer : sinon un texte est trop long, une puce ou du LaTeX traîne…
      const clean = normalizeFiche(f)
      const d = firstDiff({ label: f.label, blocks: f.blocks }, { label: clean.label, blocks: clean.blocks }, '')
      if (d) errs.push(`fiche.${d} : modifié par le nettoyage de Sacado (texte trop long, puce ou numéro en début d'élément, LaTeX, espaces au bord, bloc vide…)`)
      const types = new Set(f.blocks.map((b) => (isObj(b) ? b.type : '')))
      if (!types.has('retenir')) warns.push('pas de bloc « retenir » : l\'essentiel devrait être résumé')
    }
  }

  report(rel, errs, 'ERREUR')
  report(rel, warns, 'attention')
}

function checkMatiere(niveau: string, matiere: string): void {
  const dir = join(ROOT, niveau, matiere)
  const rel = `${niveau}/${matiere}/_matiere.json`
  matieres++
  const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== '_matiere.json')
  const errs: string[] = []
  if (!ID.test(matiere)) errs.push('nom du dossier : minuscules sans accents, chiffres et tirets')
  if (!existsSync(join(dir, '_matiere.json'))) errs.push('fichier _matiere.json manquant')
  else {
    let m: unknown
    try {
      m = JSON.parse(readFileSync(join(dir, '_matiere.json'), 'utf8'))
    } catch (e) {
      errs.push(`JSON illisible (${(e as Error).message})`)
    }
    if (isObj(m)) {
      for (const k of Object.keys(m)) if (!MATIERE_KEYS.includes(k)) errs.push(`champ inconnu « ${k} »`)
      for (const k of MATIERE_KEYS) if (!(k in m)) errs.push(`champ manquant « ${k} »`)
      if (m.format !== 1) errs.push('format doit valoir 1')
      if (m.id !== matiere) errs.push(`id doit valoir « ${matiere} »`)
      if (m.niveau !== niveau) errs.push(`niveau doit valoir « ${niveau} »`)
      if (!isStr(m.nom, 2, 60)) errs.push('nom : 2 à 60 caractères')
      if (!isStr(m.court, 1, 4)) errs.push('court : abréviation de 1 à 4 caractères')
      if (!Array.isArray(m.voies) || !m.voies.length || !m.voies.every((v) => VOIES.includes(v as string))) errs.push(`voies : liste parmi ${VOIES.join(', ')}`)
      if (!CATEGORIES.includes(m.categorie as string)) errs.push(`categorie : ${CATEGORIES.join(' ou ')}`)
      if (!Array.isArray(m.series) || !m.series.every((s) => isStr(s, 2, 12))) errs.push('series : liste (vide sauf spécialité d\'une série technologique, ex. ["STMG"])')
      if (!isObj(m.programme) || !isStr(m.programme.titre, 5, 160) || typeof m.programme.url !== 'string' || !m.programme.url.startsWith('https://')) {
        errs.push('programme : { titre, url } du programme officiel')
      }
      if (!Array.isArray(m.chapitres)) errs.push('chapitres : liste des identifiants dans l\'ordre')
      else {
        const listed = new Set(m.chapitres as string[])
        for (const c of listed) if (!files.includes(`${c}.json`)) errs.push(`chapitre « ${c} » listé mais fichier absent`)
        for (const f of files) if (!listed.has(f.replace(/\.json$/, ''))) errs.push(`fichier ${f} absent de « chapitres »`)
        if (listed.size !== (m.chapitres as string[]).length) errs.push('chapitres : un identifiant est en double')
      }
    }
  }
  report(rel, errs, 'ERREUR')
  for (const f of files) checkFiche(niveau, matiere, f)
}

const targets = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const all: [string, string][] = []
if (existsSync(ROOT))
  // « exercices » : les exercices corrigés (autre format, page /exercices), pas des fiches.
  for (const niveau of readdirSync(ROOT).filter((d) => d !== 'exercices' && statSync(join(ROOT, d)).isDirectory()))
    for (const matiere of readdirSync(join(ROOT, niveau)).filter((d) => statSync(join(ROOT, niveau, d)).isDirectory())) all.push([niveau, matiere])
const chosen = targets.length ? all.filter(([n, m]) => targets.includes(`${n}/${m}`)) : all
for (const t of targets) if (!all.some(([n, m]) => `${n}/${m}` === t)) console.log(`  ERREUR ${t} : dossier introuvable dans web-public/bibliotheque/`), errors++

for (const [n, m] of chosen) checkMatiere(n, m)
console.log(`\n${matieres} matière(s), ${fiches} fiche(s) : ${errors} erreur(s), ${warnings} remarque(s).`)
process.exit(errors ? 1 : 0)
