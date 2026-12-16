// Portail de révision : chargement de la bibliothèque, adresses des pages, et ce qui est gardé sur
// l'appareil (« Ma façon de réviser », progression de chaque chapitre, fiches récentes).
// Quand l'élève est connecté à son compte, auth.ts envoie ces données au serveur à chaque changement
// (et les fusionne à la connexion) : il les retrouve sur tous ses appareils.

import { useEffect, useState, useSyncExternalStore } from 'react'
import type { ExFile, ExIndex } from '../../../shared/exercices'
import type { ChapterProgress, LibFiche, LibraryIndex, Methode, Voie } from '../../../shared/library'
import { isNativeApp, siteRequest } from '../../../web/siteHttp'

// ------------------------------------------------------------ Bibliothèque

let indexPromise: Promise<LibraryIndex> | null = null

/**
 * Un fichier de la bibliothèque. Applis mobiles : la version en ligne (fiches à jour sans nouvelle appli),
 * sinon (pas de réseau) celle livrée avec l'appli ; site : la même adresse.
 */
async function libFile<T>(path: string, what: string, init?: RequestInit): Promise<T> {
  if (isNativeApp()) {
    try {
      const r = await siteRequest<T>(path, { timeoutMs: 6000 })
      if (r.ok) return r.data
    } catch {
      /* hors ligne : la copie de l'appli */
    }
  }
  const r = await fetch(path, init)
  if (!r.ok) throw new Error(r.status === 404 && what === 'fiche' ? 'cette fiche n’existe pas (ou plus)' : `la ${what} n'a pas pu être chargée (${r.status})`)
  return (await r.json()) as T
}

/** Après une modification depuis la page /admin : la bibliothèque est relue. */
export function reloadLibrary(): void {
  indexPromise = null
  fiches.clear()
}

export function loadIndex(): Promise<LibraryIndex> {
  if (!indexPromise) {
    indexPromise = libFile<LibraryIndex>('/bibliotheque/index.json', 'bibliothèque', { cache: 'no-cache' })
    indexPromise.catch(() => {
      indexPromise = null
    })
  }
  return indexPromise
}

const fiches = new Map<string, Promise<LibFiche>>()

export function loadFiche(niveau: string, matiere: string, chapitre: string): Promise<LibFiche> {
  const key = `${niveau}/${matiere}/${chapitre}`
  let p = fiches.get(key)
  if (!p) {
    p = libFile<LibFiche>(`/bibliotheque/${key}.json`, 'fiche')
    p.catch(() => fiches.delete(key))
    fiches.set(key, p)
  }
  return p
}

// ------------------------------------------------------------ Exercices

let exIndexPromise: Promise<ExIndex> | null = null

/** Ce qui existe comme exercices (public). */
export function loadExIndex(): Promise<ExIndex> {
  if (!exIndexPromise) {
    exIndexPromise = libFile<ExIndex>('/bibliotheque/exercices/index.json', 'liste des exercices', { cache: 'no-cache' })
    exIndexPromise.catch(() => {
      exIndexPromise = null
    })
  }
  return exIndexPromise
}

const exFiles = new Map<string, Promise<ExFile>>()

/** Les exercices d'une matière (élèves connectés). */
export function loadExercices(niveau: string, matiere: string): Promise<ExFile> {
  const key = `${niveau}/${matiere}`
  let p = exFiles.get(key)
  if (!p) {
    p = libFile<ExFile>(`/bibliotheque/exercices/${key}.json`, 'liste des exercices')
    p.catch(() => exFiles.delete(key))
    exFiles.set(key, p)
  }
  return p
}

/** Ce chapitre a-t-il des exercices à part ? (ses exercices ne sont alors plus à la fin de la fiche) */
export function chapterExercises(index: ExIndex | null, niveau: string, matiere: string, chapitre: string): number {
  return index?.matieres.find((m) => m.niveau === niveau && m.matiere === matiere)?.chapitres[chapitre] ?? 0
}

/** Résultat d'un chargement (null tant qu'il n'est pas fini). */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null })
  useEffect(() => {
    let alive = true
    setState({ data: null, error: null })
    load()
      .then((data) => alive && setState({ data, error: null }))
      .catch((e: unknown) => alive && setState({ data: null, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

// ------------------------------------------------------------ Adresses

export type Route =
  | { name: 'home' }
  /** `classe` : une autre classe que celle de l'élève (sélecteur de classe). */
  | { name: 'catalog'; voie: Voie | null; toutes: boolean; classe: string | null }
  /** Une matière : ses catégories ; `categorie` : les fiches d'une catégorie (?categorie=…). */
  | { name: 'subject'; niveau: string; matiere: string; categorie: string | null }
  | { name: 'fiche'; niveau: string; matiere: string; chapitre: string }
  | { name: 'session'; niveau: string; matiere: string; chapitre: string }
  | { name: 'methode' }
  /** Exercices : le choix (?classe, matière, ?chapitre, ?type) ou un exercice (/exercices/<niveau>/<matiere>/<id>). */
  | { name: 'exercices'; niveau: string | null; matiere: string | null; exercice: string | null; chapitre: string | null; type: string | null }
  | { name: 'connexion'; suite: string }
  | { name: 'inscription'; suite: string }
  | { name: 'oubli' }
  | { name: 'compte'; section: CompteSection | null }
  | { name: 'confidentialite' }
  | { name: 'apercu' }
  /** Administration de la bibliothèque : /admin, /admin/<niveau>/<matiere>, /admin/<niveau>/<matiere>/<chapitre>. */
  | { name: 'admin'; niveau: string | null; matiere: string | null; chapitre: string | null }

const VOIE_IDS: Voie[] = ['generale', 'technologique', 'professionnelle']
const NIVEAU_IDS = ['6e', '5e', '4e', '3e', '2nde', '1re', 'tle']

/** Les rubriques de « Mon compte » (/compte/<rubrique>), comme les Paramètres de l'appli. */
export const COMPTE_SECTIONS = ['ecole', 'classe', 'email', 'mot-de-passe', 'supprimer'] as const
export type CompteSection = (typeof COMPTE_SECTIONS)[number]

export function parseRoute(pathname: string, search: string): Route {
  const parts = pathname
    .split('/')
    .filter(Boolean)
    .map((p) => decodeURIComponent(p))
  if (parts[0] === 'ma-methode') return { name: 'methode' }
  if (parts[0] === 'exercices') {
    const q = new URLSearchParams(search)
    return { name: 'exercices', niveau: parts[1] ?? null, matiere: parts[2] ?? null, exercice: parts[3] ?? null, chapitre: q.get('chapitre'), type: q.get('type') }
  }
  // « suite » : où revenir après la connexion (une adresse du portail seulement).
  const suite = new URLSearchParams(search).get('suite') ?? ''
  const back = /^\/(?!\/)/.test(suite) ? suite : '/'
  if (parts[0] === 'connexion') return { name: 'connexion', suite: back }
  if (parts[0] === 'inscription') return { name: 'inscription', suite: back }
  if (parts[0] === 'mot-de-passe-oublie') return { name: 'oubli' }
  if (parts[0] === 'compte') return { name: 'compte', section: (COMPTE_SECTIONS as readonly string[]).includes(parts[1] ?? '') ? (parts[1] as CompteSection) : null }
  if (parts[0] === 'confidentialite') return { name: 'confidentialite' }
  if (parts[0] === 'apercu') return { name: 'apercu' }
  if (parts[0] === 'admin') return { name: 'admin', niveau: parts[1] ?? null, matiere: parts[2] ?? null, chapitre: parts[3] ?? null }
  if (parts[0] === 'reviser' && parts.length === 4) return { name: 'session', niveau: parts[1]!, matiere: parts[2]!, chapitre: parts[3]! }
  if (parts[0] === 'fiches') {
    if (parts.length === 4) return { name: 'fiche', niveau: parts[1]!, matiere: parts[2]!, chapitre: parts[3]! }
    if (parts.length === 3) return { name: 'subject', niveau: parts[1]!, matiere: parts[2]!, categorie: new URLSearchParams(search).get('categorie') || null }
    const q = new URLSearchParams(search)
    const voie = q.get('voie') as Voie | null
    const classe = q.get('classe')
    return { name: 'catalog', voie: voie && VOIE_IDS.includes(voie) ? voie : null, toutes: q.get('toutes') === '1', classe: classe && NIVEAU_IDS.includes(classe) ? classe : null }
  }
  return { name: 'home' }
}

export const paths = {
  home: '/',
  catalog: (voie?: Voie | null, toutes = false, classe?: string | null): string => {
    const q = new URLSearchParams()
    if (classe) q.set('classe', classe)
    if (voie) q.set('voie', voie)
    if (toutes) q.set('toutes', '1')
    const t = q.toString()
    return t ? `/fiches?${t}` : '/fiches'
  },
  subject: (niveau: string, matiere: string, categorie?: string | null): string =>
    `/fiches/${niveau}/${matiere}${categorie ? `?categorie=${encodeURIComponent(categorie)}` : ''}`,
  fiche: (niveau: string, matiere: string, chapitre: string): string => `/fiches/${niveau}/${matiere}/${chapitre}`,
  session: (niveau: string, matiere: string, chapitre: string): string => `/reviser/${niveau}/${matiere}/${chapitre}`,
  methode: '/ma-methode',
  exercices: (niveau?: string | null, matiere?: string | null, opts: { chapitre?: string | null; type?: string | null } = {}): string => {
    const q = new URLSearchParams()
    if (opts.chapitre) q.set('chapitre', opts.chapitre)
    if (opts.type) q.set('type', opts.type)
    const t = q.toString()
    return `/exercices${niveau ? `/${niveau}` : ''}${niveau && matiere ? `/${matiere}` : ''}${t ? `?${t}` : ''}`
  },
  exercice: (niveau: string, matiere: string, id: string, opts: { chapitre?: string | null; type?: string | null } = {}): string => {
    const q = new URLSearchParams()
    if (opts.chapitre) q.set('chapitre', opts.chapitre)
    if (opts.type) q.set('type', opts.type)
    const t = q.toString()
    return `/exercices/${niveau}/${matiere}/${id}${t ? `?${t}` : ''}`
  },
  connexion: (suite?: string): string => (suite && suite !== '/' ? `/connexion?suite=${encodeURIComponent(suite)}` : '/connexion'),
  inscription: (suite?: string): string => (suite && suite !== '/' ? `/inscription?suite=${encodeURIComponent(suite)}` : '/inscription'),
  oubli: '/mot-de-passe-oublie',
  compte: '/compte',
  compteSection: (s: CompteSection): string => `/compte/${s}`,
  /** La rubrique « EcoleDirecte · Pronote » de « Mon compte », où l'on relie son école. */
  compteEcole: '/compte/ecole',
  confidentialite: '/confidentialite',
  /** L'appli EcoleDirecte / Pronote. */
  ecole: '/ecole',
  /** Aperçu EcoleDirecte en lecture seule (iPhone…), d'après la dernière synchro d'un autre appareil. */
  apercu: '/apercu',
  /** Administration de la bibliothèque (comptes administrateurs). */
  admin: (niveau?: string, matiere?: string, chapitre?: string): string => ['/admin', niveau, matiere, chapitre].filter(Boolean).map((p, i) => (i ? encodeURIComponent(p!) : p)).join('/'),
  /** Onglets de l'administration : comptes et banque de schémas. */
  adminComptes: '/admin/comptes',
  adminSchemas: '/admin/schemas'
}

// ------------------------------------------------------- Gardé sur l'appareil

const KEYS = {
  methode: 'sacado:methode',
  progres: 'sacado:progres',
  recent: 'sacado:recent',
  exos: 'sacado:exos',
  /** Posé par l'appli EcoleDirecte / Pronote quand l'élève est connecté : « ed » ou « pronote ». */
  ecole: 'sacado:ecole'
}

function read<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key)
    return s ? (JSON.parse(s) as T) : fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* navigation privée, stockage plein : tant pis, rien n'est gardé */
  }
  version++
  for (const l of listeners) l()
  if (key !== KEYS.ecole) for (const l of localListeners) l()
}

const localListeners = new Set<() => void>()

/** Appelé quand la méthode, la progression ou les fiches récentes changent (synchro du compte). */
export function onLocalChange(l: () => void): void {
  localListeners.add(l)
}

/** Ce qui est synchronisé avec le compte. */
export interface LocalState {
  methode: Methode | null
  progres: Record<string, ChapterProgress>
  recent: string[]
  /** Exercices faits : « niveau/matiere/id » → meilleur score (0 à 1) et date. */
  exos: Record<string, ExResult>
}

export interface ExResult {
  score: number
  at: number
}

export function exportLocal(): LocalState {
  return { methode: getMethode(), progres: allProgress(), recent: getRecent(), exos: allExos() }
}

export function importLocal(s: LocalState): void {
  write(KEYS.methode, s.methode)
  write(KEYS.progres, s.progres)
  write(KEYS.recent, s.recent)
  write(KEYS.exos, s.exos)
}

/** À la déconnexion : rien ne reste sur l'appareil (ordinateur partagé, au CDI…). */
export function clearLocal(): void {
  write(KEYS.methode, null)
  write(KEYS.progres, null)
  write(KEYS.recent, null)
  write(KEYS.exos, null)
}

let version = 0
const listeners = new Set<() => void>()
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Redessine le composant quand quelque chose de gardé sur l'appareil change. */
export function useStored(): number {
  return useSyncExternalStore(subscribe, () => version)
}

export function getMethode(): Methode | null {
  const m = read<Methode | null>(KEYS.methode, null)
  return m && typeof m.concentration === 'number' ? m : null
}

export function setMethode(m: Methode): void {
  write(KEYS.methode, m)
}

/** « Trop court » / « trop long » à la fin d'une séance : les prochaines durées s'ajustent. */
export function adjustFactor(feedback: 'court' | 'bien' | 'long'): void {
  const m = getMethode()
  if (!m || feedback === 'bien') return
  const f = (m.facteur || 1) * (feedback === 'court' ? 1.15 : 0.87)
  setMethode({ ...m, facteur: Math.min(1.8, Math.max(0.6, Math.round(f * 100) / 100)) })
}

type ProgressMap = Record<string, ChapterProgress>

export function getProgress(key: string): ChapterProgress | undefined {
  return read<ProgressMap>(KEYS.progres, {})[key]
}

export function allProgress(): ProgressMap {
  return read<ProgressMap>(KEYS.progres, {})
}

export function updateProgress(key: string, change: (p: ChapterProgress) => ChapterProgress): void {
  const all = read<ProgressMap>(KEYS.progres, {})
  all[key] = change(all[key] ?? { seances: 0 })
  write(KEYS.progres, all)
}

/** Fiches ouvertes récemment (« niveau/matiere/chapitre »), la plus récente d'abord. */
export function getRecent(): string[] {
  const r = read<string[]>(KEYS.recent, [])
  return Array.isArray(r) ? r : []
}

export function markOpened(key: string): void {
  write(KEYS.recent, [key, ...getRecent().filter((k) => k !== key)].slice(0, 8))
  updateProgress(key, (p) => ({ ...p, ouvertLe: Date.now() }))
}

/** L'élève a relié EcoleDirecte ou Pronote sur cet appareil. */
export function getSchool(): 'ed' | 'pronote' | null {
  const s = read<string | null>(KEYS.ecole, null)
  return s === 'ed' || s === 'pronote' ? s : null
}

export function setSchool(provider: 'ed' | 'pronote' | null): void {
  if (getSchool() !== provider) write(KEYS.ecole, provider)
}

export function allExos(): Record<string, ExResult> {
  const r = read<Record<string, ExResult>>(KEYS.exos, {})
  return r && typeof r === 'object' ? r : {}
}

/** Un exercice fini : on garde le meilleur score (les 300 derniers exercices). */
export function saveExo(key: string, score: number): void {
  const all = allExos()
  const before = all[key]
  all[key] = { score: Math.max(score, before?.score ?? 0), at: Date.now() }
  const keep = Object.entries(all)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, 300)
  write(KEYS.exos, Object.fromEntries(keep))
}
