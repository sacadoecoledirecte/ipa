import { useCallback, useEffect, useRef, useState } from 'react'
import type { Fetched } from '../../../shared/types'
import { errorMessage } from './format'

export function api(): Window['ed'] {
  return window.ed
}

/** Aperçu EcoleDirecte (/apercu) : la copie d'un autre appareil, rien ne se modifie (apercuApi.ts). */
export function isReadOnly(): boolean {
  return !!window.ed?.readOnly
}

export interface Resource<T> {
  data: T | null
  loading: boolean
  error: string | null
  /** Données issues du cache parce que le réseau a échoué. */
  offline: boolean
  updatedAt: number | null
  reload: () => Promise<void>
  mutate: (fn: (data: T) => T) => void
}

interface State<T> {
  data: T | null
  loading: boolean
  error: string | null
  offline: boolean
  updatedAt: number | null
}

const INITIAL = { data: null, loading: true, error: null, offline: false, updatedAt: null }

/**
 * Données déjà affichées une fois, gardées en mémoire pendant que l'appli est ouverte : en revenant
 * sur une page, elle s'affiche remplie dès la première image (pas de rond de chargement ni de saut).
 */
const memory = new Map<string, { data: unknown; updatedAt: number }>()
/** Données assez récentes pour ne pas redemander à EcoleDirecte en changeant de page. */
const FRESH_MS = 2 * 60_000

function remember(key: string, data: unknown, updatedAt: number): void {
  const m = memory.get(key)
  if (!m || updatedAt >= m.updatedAt) memory.set(key, { data, updatedAt })
}

/** Lit d'avance le cache des pages principales (à l'ouverture de l'appli). */
export async function warmResources(keys: string[]): Promise<void> {
  await Promise.all(
    keys.map(async (k) => {
      if (memory.has(k)) return
      const c = await api()
        .cache.get<unknown>(k)
        .catch(() => null)
      if (c) remember(k, c.data, c.updatedAt)
    })
  )
}

function fromMemory<T>(key: string | null): State<T> {
  const m = key ? memory.get(key) : undefined
  if (!m) return INITIAL
  return { data: m.data as T, loading: Date.now() - m.updatedAt >= FRESH_MS, error: null, offline: false, updatedAt: m.updatedAt }
}

/**
 * Charge une ressource : affiche d'abord ce qui est déjà connu (mémoire, puis cache), puis la version
 * fraîche. Se met à jour tout seul quand la synchro en arrière-plan a rapporté du nouveau.
 */
export function useResource<T>(key: string | null, fetcher: () => Promise<Fetched<T>>): Resource<T> {
  const [state, setState] = useState<State<T>>(() => fromMemory<T>(key))
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const keyRef = useRef(key)
  keyRef.current = key

  const load = useCallback(async () => {
    const k = keyRef.current
    if (!k) return
    setState((s) => ({ ...s, loading: true }))
    try {
      const r = await fetcherRef.current()
      if (keyRef.current !== k) return
      remember(k, r.data, r.updatedAt)
      setState({
        data: r.data,
        loading: false,
        error: r.stale ? (r.error ?? null) : null,
        offline: r.stale,
        updatedAt: r.updatedAt
      })
    } catch (e) {
      if (keyRef.current !== k) return
      setState((s) => ({ ...s, loading: false, error: errorMessage(e) }))
    }
  }, [])

  useEffect(() => {
    if (!key) {
      setState({ ...INITIAL, loading: false })
      return
    }
    const known = fromMemory<T>(key)
    setState((s) => (s.data !== null && s.data === known.data ? { ...s, loading: known.loading } : known))
    // Déjà à jour (synchro récente, ou page quittée il y a un instant) : rien à redemander.
    if (known.data !== null && !known.loading) return
    if (known.data === null) {
      api()
        .cache.get<T>(key)
        .then((c) => {
          if (!c || keyRef.current !== key) return
          remember(key, c.data, c.updatedAt)
          setState((s) => (s.data === null ? { ...s, data: c.data, updatedAt: c.updatedAt } : s))
        })
        .catch(() => undefined)
    }
    void load()
  }, [key, load])

  // Quand la synchro d'arrière-plan termine, relire le cache (pas de nouvelle requête réseau).
  useEffect(() => {
    if (!key) return
    return api().on('sync-updated', (st) => {
      if (st.running) return
      api()
        .cache.get<T>(key)
        .then((c) => {
          if (!c || keyRef.current !== key) return
          remember(key, c.data, c.updatedAt)
          setState((s) =>
            c.updatedAt > (s.updatedAt ?? 0)
              ? { data: c.data, loading: s.loading, error: null, offline: false, updatedAt: c.updatedAt }
              : s
          )
        })
        .catch(() => undefined)
    })
  }, [key])

  const mutate = useCallback((fn: (data: T) => T) => {
    setState((s) => {
      if (s.data === null) return s
      const data = fn(s.data)
      const k = keyRef.current
      if (k) memory.set(k, { data, updatedAt: s.updatedAt ?? Date.now() })
      return { ...s, data }
    })
  }, [])

  return { ...state, reload: load, mutate }
}

/** Heure courante, rafraîchie à intervalle régulier. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export function useLocalStorage<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`sacado:${key}`)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  const set = useCallback(
    (v: T) => {
      setValue(v)
      try {
        localStorage.setItem(`sacado:${key}`, JSON.stringify(v))
      } catch {
        /* stockage indisponible : on garde la valeur en mémoire */
      }
    },
    [key]
  )
  return [value, set]
}

// ------------------------------------------------- Bouton « retour » (Android)

/** Fenêtres ouvertes (menu, recherche, tiroirs…), la plus récente en dernier. */
const backStack: Array<{ current: () => void }> = []

if (typeof window !== 'undefined') {
  window.addEventListener('sacado-back', (e) => {
    const top = backStack[backStack.length - 1]
    if (top) {
      e.preventDefault()
      top.current()
    }
  })
}

/** Ferme cette fenêtre quand on appuie sur « retour » (au lieu de quitter la page). */
export function useBackClose(onClose: () => void, active = true): void {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    if (!active) return
    const entry = { current: () => ref.current() }
    backStack.push(entry)
    return () => {
      const i = backStack.lastIndexOf(entry)
      if (i >= 0) backStack.splice(i, 1)
    }
  }, [active])
}

/** Écran de téléphone (même seuil que mobile.css). */
export function useIsNarrow(maxWidth = 760): boolean {
  const query = `(max-width: ${maxWidth}px)`
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query)
    const onChange = (): void => setNarrow(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return narrow
}
