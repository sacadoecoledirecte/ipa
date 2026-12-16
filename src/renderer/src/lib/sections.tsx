// Les 6 espaces de l'appli. Chaque page appartient à un espace ; les espaces qui regroupent plusieurs pages
// les affichent en onglets en haut (« Devoirs » : à faire · site de M. Didrit · réviser).
//
//   Accueil · Devoirs · Emploi du temps · Notes · Messages · Cloud     (+ Paramètres, par la photo de profil)

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { BookOpenCheck, CalendarDays, Cloud, Globe, GraduationCap, Home, ListChecks, Mail, ShieldCheck, Sparkles } from 'lucide-react'
import { CacheKeys, type HomeworkSummary, type MessageSummary, type Page, type TeacherSiteData } from '../../../shared/types'
import { useApp } from './context'
import { ymd } from './format'
import { api, isReadOnly } from './hooks'
import { siteTodos, sitesTitle, useSiteDone, useTeacherSiteEnabled } from './teacherSite'

export type Section = 'accueil' | 'devoirs' | 'edt' | 'notes' | 'messages' | 'cloud'

export interface SectionTab {
  page: Page
  label: string
  /** Libellé plus court pour le téléphone. */
  short?: string
  icon: ReactNode
  badge?: number
}

export interface SectionItem {
  id: Section
  /** Nom complet (barre latérale). */
  label: string
  /** Nom court (onglets du téléphone). */
  short: string
  icon: ReactNode
  badge?: number
  /** Pastille de couleur vive (messages non lus). */
  accent?: boolean
  tabs: SectionTab[]
}

const SECTION_OF: Record<Page, Section | null> = {
  accueil: 'accueil',
  devoirs: 'devoirs',
  site: 'devoirs',
  revisions: 'devoirs',
  edt: 'edt',
  notes: 'notes',
  viescolaire: 'notes',
  messages: 'messages',
  cloud: 'cloud',
  parametres: null
}

export function sectionOf(page: Page): Section | null {
  return SECTION_OF[page]
}

export interface Counts {
  /** Devoirs, tâches perso et exercices du site pas encore faits. */
  todo: number
  unread: number
  /** « NSI · M. Didrit » (ou « M. Didrit » si plusieurs matières) ; null si l'élève n'est pas concerné. */
  siteLabel: string | null
}

export function useCounts(): Counts {
  const [counts, setCounts] = useState<Counts>({ todo: 0, unread: 0, siteLabel: null })
  const [done] = useSiteDone()
  useEffect(() => {
    const refresh = async (): Promise<void> => {
      const [hw, msgs, mine, site] = await Promise.all([
        api().cache.get<HomeworkSummary[]>(CacheKeys.homework),
        api().cache.get<MessageSummary[]>(CacheKeys.messages('received')),
        api().tasks.list(),
        api().cache.get<TeacherSiteData[]>(CacheKeys.teacherSite)
      ])
      const sites = Array.isArray(site?.data) ? site.data : []
      const today = ymd(new Date())
      setCounts({
        todo:
          (hw?.data.filter((h) => !h.done && h.date >= today).length ?? 0) +
          mine.filter((t) => !t.done && (!t.date || t.date >= today)).length +
          siteTodos(sites, done, today).length,
        unread: msgs?.data.filter((m) => !m.read).length ?? 0,
        siteLabel: sites.length ? sitesTitle(sites) : null
      })
    }
    void refresh()
    const off = api().on('sync-updated', () => void refresh())
    const offTasks = api().on('data-changed', () => void refresh())
    // Les pages modifient aussi le cache (devoir coché, message lu) : on rafraîchit régulièrement.
    const t = setInterval(() => void refresh(), 4000)
    return () => {
      off()
      offTasks()
      clearInterval(t)
    }
  }, [done])
  return counts
}

/** Espaces disponibles (selon les modules ouverts par l'établissement). */
export function useSections(counts: Counts): SectionItem[] {
  const { hasModule } = useApp()
  const siteEnabled = useTeacherSiteEnabled()
  // Aperçu en lecture seule : ni révisions, ni messages, ni Cloud (rien de tout ça n'est copié).
  const ro = isReadOnly()
  const tab = (page: Page, label: string, icon: ReactNode, show = true, badge?: number, short?: string): SectionTab[] =>
    show ? [{ page, label, icon, badge, short }] : []
  const all: SectionItem[] = [
    { id: 'accueil', label: 'Accueil', short: 'Accueil', icon: <Home size={19} />, tabs: tab('accueil', 'Accueil', <Home size={15} />) },
    {
      id: 'devoirs',
      label: 'Devoirs',
      short: 'Devoirs',
      icon: <BookOpenCheck size={19} />,
      badge: counts.todo,
      tabs: [
        ...tab('devoirs', 'À faire', <ListChecks size={15} />, hasModule('CAHIER_DE_TEXTES'), counts.todo),
        // Seulement pour les élèves concernés (M. Didrit, La Salle Passy Buzenval).
        ...tab(
          'site',
          counts.siteLabel ?? 'Site du prof',
          <Globe size={15} />,
          siteEnabled && !!counts.siteLabel,
          undefined,
          counts.siteLabel?.split(' · ').pop()
        ),
        ...tab('revisions', 'Réviser', <Sparkles size={15} />, !ro)
      ]
    },
    {
      id: 'edt',
      label: 'Emploi du temps',
      short: 'EDT',
      icon: <CalendarDays size={19} />,
      tabs: tab('edt', 'Emploi du temps', <CalendarDays size={15} />, hasModule('EDT'))
    },
    {
      id: 'notes',
      label: 'Notes',
      short: 'Notes',
      icon: <GraduationCap size={19} />,
      tabs: [
        ...tab('notes', 'Notes', <GraduationCap size={15} />, hasModule('NOTES')),
        ...tab('viescolaire', 'Vie scolaire', <ShieldCheck size={15} />, hasModule('VIE_SCOLAIRE'))
      ]
    },
    {
      id: 'messages',
      label: 'Messages',
      short: 'Messages',
      icon: <Mail size={19} />,
      badge: counts.unread,
      accent: true,
      tabs: tab('messages', 'Messages', <Mail size={15} />, hasModule('MESSAGERIE') && !ro)
    },
    { id: 'cloud', label: 'Cloud', short: 'Cloud', icon: <Cloud size={19} />, tabs: tab('cloud', 'Cloud', <Cloud size={15} />, !ro) }
  ]
  return all.filter((s) => s.tabs.length > 0)
}

export interface NavValue {
  counts: Counts
  sections: SectionItem[]
  /** Espace de la page affichée (null : Paramètres). */
  current: SectionItem | null
}

export const NavContext = createContext<NavValue | null>(null)

/** Comptes et espaces, calculés une fois pour toute l'interface (barre latérale, onglets). */
export function useNavValue(): NavValue {
  const { page } = useApp()
  const counts = useCounts()
  const sections = useSections(counts)
  const id = sectionOf(page)
  return { counts, sections, current: sections.find((s) => s.id === id) ?? null }
}

export function useNav(): NavValue {
  const v = useContext(NavContext)
  if (!v) throw new Error('NavContext manquant')
  return v
}
