// Site de M. Didrit (didrit.fr) côté interface : cahiers de texte de l'élève, exercices cochés « fait »,
// ce qui reste à faire, interros à venir. Plusieurs pages possibles (NSI, Maths spé, Maths expertes…).

import { useCallback, useEffect, useState } from 'react'
import { fileType, isSiteTodo } from '../../../shared/siteClarify'
import {
  CacheKeys,
  type Settings,
  type SiteDetection,
  type SiteLine,
  type SiteSession,
  type SiteTest,
  type TeacherSiteData
} from '../../../shared/types'
import { useApp } from './context'
import { addDays, ymd } from './format'
import { api, useResource, type Resource } from './hooks'

/**
 * L'élève est-il concerné par le site de M. Didrit ? Oui s'il l'a comme prof (trouvé dans son emploi du
 * temps, ses notes, son cahier de textes ou sa messagerie), ou s'il a déjà choisi des cahiers à la main.
 * Sinon, rien ne parle du site dans l'appli (ni rubrique des Paramètres, ni alerte).
 */
export function siteConcerned(detection: SiteDetection | null, ts: Settings['teacherSite'] | undefined): boolean {
  return (detection?.subjects.length ?? 0) > 0 || (!!ts && !ts.auto && ts.urls.length > 0)
}

/** Le site est-il activé dans les réglages ? */
export function useTeacherSiteEnabled(): boolean {
  const { settings } = useApp()
  return settings?.teacherSite.enabled ?? true
}

/** Cahiers de texte qui concernent l'élève (liste vide s'il n'a pas M. Didrit). */
export function useTeacherSites(): Resource<TeacherSiteData[]> {
  const enabled = useTeacherSiteEnabled()
  const { settings } = useApp()
  const res = useResource(enabled ? CacheKeys.teacherSite : null, () => api().data.teacherSites())
  // Réglages changés (mode, pages choisies) : on relit.
  const key = JSON.stringify(settings?.teacherSite ?? null)
  const { reload } = res
  const [lastKey, setLastKey] = useState(key)
  useEffect(() => {
    if (key === lastKey) return
    setLastKey(key)
    void reload()
  }, [key, lastKey, reload])
  // Ancien format en cache (un seul site) : ignoré.
  return Array.isArray(res.data) ? res : { ...res, data: res.data === null ? null : [] }
}

/** Résultat de la détection (établissement, classe, M. Didrit trouvé…), tenu à jour après chaque synchro. */
export function useSiteDetection(): [SiteDetection | null, () => Promise<void>, boolean] {
  const [detection, setDetection] = useState<SiteDetection | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const read = (): void => {
      void api()
        .cache.get<SiteDetection>(CacheKeys.siteDetection)
        .then((c) => setDetection(c?.data ?? null))
    }
    read()
    return api().on('sync-updated', read)
  }, [])
  const recheck = useCallback(async () => {
    setBusy(true)
    try {
      setDetection(await api().data.detectTeacherSites())
    } finally {
      setBusy(false)
    }
  }, [])
  return [detection, recheck, busy]
}

// ---------------------------------------------------------- Exercices faits

const DONE_KEY = 'sacado:site-done'
const EVENT = 'sacado-site-done'

function readDone(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

/** Exercices du site cochés « fait » (gardés sur cet appareil). */
export function useSiteDone(): [Set<string>, (id: string, done: boolean) => void] {
  const [done, setDone] = useState(readDone)
  useEffect(() => {
    const refresh = (): void => setDone(readDone())
    window.addEventListener(EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  const set = useCallback((id: string, value: boolean) => {
    const next = readDone()
    if (value) next.add(id)
    else next.delete(id)
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify([...next].slice(-2000)))
    } catch {
      /* stockage indisponible */
    }
    setDone(next)
    window.dispatchEvent(new Event(EVENT))
  }, [])
  return [done, set]
}

// ------------------------------------------------------------- À faire

/** Identifiant d'une ligne, unique même si deux pages ont une séance le même jour. */
export function lineKey(site: TeacherSiteData, line: SiteLine): string {
  return `${site.url}|${line.id}`
}

export interface SiteTodo {
  site: TeacherSiteData
  line: SiteLine
  session: SiteSession
  /** Pour quand : date écrite par le prof, sinon le cours suivant la séance. */
  due: string
}

/** Exercices des séances récentes à faire pour un prochain cours (ou depuis hier au plus). */
export function siteTodos(sites: TeacherSiteData[] | null, done: Set<string>, today = ymd(new Date())): SiteTodo[] {
  const since = ymd(addDays(new Date(), -1))
  const out: SiteTodo[] = []
  for (const site of sites ?? []) {
    for (const session of site.sessions) {
      for (const line of session.lines) {
        if (done.has(lineKey(site, line)) || !isSiteTodo(site, line)) continue
        const due = line.due ?? session.nextClass ?? session.date
        if (due < since && due < today) continue
        out.push({ site, line, session, due })
      }
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due))
}

export interface SiteTestItem {
  site: TeacherSiteData
  test: SiteTest
}

export function upcomingSiteTests(sites: TeacherSiteData[] | null, today = ymd(new Date())): SiteTestItem[] {
  return (sites ?? [])
    .flatMap((site) => site.tests.filter((t) => t.date >= today).map((test) => ({ site, test })))
    .sort((a, b) => a.test.date.localeCompare(b.test.date))
}

/** Libellé court d'une interro : « Interrogation » (sans « - 1h »). */
export function testLabel(t: SiteTest): string {
  return t.title.split(' - ')[0]?.trim() || 'Interro'
}

/** Paramètres pour ouvrir les révisions sur une interro du site. */
export function revisionParams(site: TeacherSiteData, t: SiteTest): Record<string, string> {
  return { subject: site.subject, topic: t.topic || `${testLabel(t)} de ${site.label}`, testDate: t.date }
}

/**
 * Ouvre un document du site (fiche de TP, cours…). Sur téléphone, les PDF et ZIP sont téléchargés puis
 * ouverts avec l'appli du téléphone (lecteur PDF) ; ailleurs, ils s'ouvrent dans le navigateur.
 */
export async function openSiteFile(url: string): Promise<void> {
  const a = api()
  const type = fileType(url)
  if ((a.platform === 'android' || a.platform === 'ios') && a.data.openSiteFile && (type === 'pdf' || type === 'zip')) {
    await a.data.openSiteFile(url)
    return
  }
  await a.app.openExternal(url)
}

/** « NSI · M. Didrit », ou « M. Didrit » s'il y a plusieurs matières. */
export function sitesTitle(sites: TeacherSiteData[]): string {
  if (sites.length === 1) return `${sites[0]!.label} · ${sites[0]!.teacher}`
  return sites[0]?.teacher ?? 'Site du prof'
}
