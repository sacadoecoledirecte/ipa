// Recherche globale (Ctrl+K) : pages, actions, devoirs, messages, notes, tâches, fiches.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  CalendarDays,
  CheckSquare,
  FileText,
  Globe,
  GraduationCap,
  Home,
  Mail,
  PictureInPicture2,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles
} from 'lucide-react'
import {
  CacheKeys,
  type DayEntry,
  type GradesData,
  type HomeworkSummary,
  type MessageSummary,
  type Page,
  type RevisionDoc,
  type TeacherSiteData
} from '../../../shared/types'
import { ofSubject } from '../../../shared/subjects'
import { useApp } from '../lib/context'
import { fmtNum, messageDate, relativeDay } from '../lib/format'
import { api, isReadOnly, useBackClose } from '../lib/hooks'

interface Item {
  id: string
  group: string
  title: string
  subtitle?: string
  icon: ReactNode
  /** Texte dans lequel chercher (titre + contenu). */
  haystack: string
  run: () => void
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Abréviations que les élèves tapent vraiment (« maths », « HG », « PC »…). */
const ALIASES: Array<[RegExp, string]> = [
  [/math/i, 'maths math'],
  [/histoire|geograph/i, 'histoire geo hg hist'],
  [/physique|chimie/i, 'physique chimie pc'],
  [/svt|vie et de la terre/i, 'svt bio'],
  [/eps|physique et sportive|sport/i, 'eps sport'],
  [/anglais/i, 'anglais english lv1'],
  [/espagnol/i, 'espagnol espa lv2'],
  [/allemand/i, 'allemand all'],
  [/fran/i, 'francais franc'],
  [/ses|econom/i, 'ses eco'],
  [/philo/i, 'philo'],
  [/scientifique/i, 'es ens sci enseignement scientifique'],
  [/nsi|informatique/i, 'nsi info']
]

function aliases(subject: string): string {
  return ALIASES.filter(([re]) => re.test(fold(subject)))
    .map(([, a]) => a)
    .join(' ')
}

function plain(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim()
}

export function CommandPalette({ onClose }: { onClose: () => void }): ReactNode {
  const { navigate } = useApp()
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const go = (page: Page, params?: Record<string, string>) => () => {
      navigate(page, params)
      onClose()
    }
    const pages: Item[] = [
      ['accueil', 'Accueil', <Home size={16} />],
      ['devoirs', 'Devoirs', <BookOpenCheck size={16} />],
      ['edt', 'Emploi du temps', <CalendarDays size={16} />],
      ['notes', 'Notes', <GraduationCap size={16} />],
      ['messages', 'Messagerie', <Mail size={16} />],
      ['revisions', 'Révisions', <Sparkles size={16} />],
      ['viescolaire', 'Vie scolaire', <ShieldCheck size={16} />],
      ['parametres', 'Paramètres', <Settings size={16} />]
    ].map(([page, title, icon]) => ({
      id: `page-${page}`,
      group: 'Aller à',
      title: title as string,
      icon: icon as ReactNode,
      haystack: fold(title as string),
      run: go(page as Page)
    }))
    const actions: Item[] = [
      { id: 'a-msg', group: 'Actions', title: 'Écrire un message', icon: <Mail size={16} />, haystack: 'ecrire nouveau message envoyer', run: go('messages', { compose: '1' }) },
      { id: 'a-task', group: 'Actions', title: 'Ajouter une tâche perso', icon: <CheckSquare size={16} />, haystack: 'ajouter nouvelle tache perso todo', run: go('devoirs', { newTask: '1' }) },
      { id: 'a-fiche', group: 'Actions', title: 'Préparer une révision avec l’IA', icon: <Sparkles size={16} />, haystack: 'fiche revision ia quiz flashcards reviser', run: go('revisions') },
      { id: 'a-day', group: 'Actions', title: 'Rattraper un cours (jour par jour)', icon: <BookOpenCheck size={16} />, haystack: 'rattraper cours passe absence cahier de textes jour', run: go('devoirs', { view: 'jour' }) },
      { id: 'a-export', group: 'Actions', title: 'Exporter l’emploi du temps (Google Agenda…)', icon: <CalendarDays size={16} />, haystack: 'exporter agenda google calendrier ics telephone', run: go('edt', { export: '1' }) },
      ...(api().platform !== 'desktop' ? [] : [{
        id: 'a-mini',
        group: 'Actions',
        title: 'Afficher / masquer la mini-fenêtre',
        icon: <PictureInPicture2 size={16} />,
        haystack: 'mini fenetre widget prochain cours',
        run: () => {
          void api().app.toggleMini()
          onClose()
        }
      }]),
      {
        id: 'a-sync',
        group: 'Actions',
        title: 'Synchroniser maintenant',
        icon: <RefreshCw size={16} />,
        haystack: 'synchroniser actualiser rafraichir',
        run: () => {
          void api().sync.now()
          onClose()
        }
      }
    ]
    // Aperçu en lecture seule : ni messages, ni tâches, ni révisions, ni export.
    const hidden = isReadOnly() ? new Set(['page-messages', 'page-revisions', 'a-msg', 'a-task', 'a-fiche', 'a-export']) : null
    setItems([...pages, ...actions].filter((x) => !hidden?.has(x.id)))

    // Données en cache (aucune requête réseau).
    void (async () => {
      const [hw, received, sent, grades, mine, docs, dayKeys, site] = await Promise.all([
        api().cache.get<HomeworkSummary[]>(CacheKeys.homework),
        api().cache.get<MessageSummary[]>(CacheKeys.messages('received')),
        api().cache.get<MessageSummary[]>(CacheKeys.messages('sent')),
        api().cache.get<GradesData>(CacheKeys.grades),
        api().tasks.list(),
        api().ai.list(),
        api().cache.keys('day:'),
        api().cache.get<TeacherSiteData[]>(CacheKeys.teacherSite)
      ])
      const days = await Promise.all(dayKeys.map((k) => api().cache.get<DayEntry[]>(k)))
      const texts = new Map<number, string>()
      for (const d of days) for (const e of d?.data ?? []) if (e.homework) texts.set(e.homework.id, plain(e.homework.html))

      const more: Item[] = []
      for (const h of hw?.data ?? []) {
        const text = texts.get(h.id) ?? ''
        more.push({
          id: `hw-${h.id}`,
          group: 'Devoirs',
          title: `${h.isTest ? 'Contrôle' : 'Devoir'} ${ofSubject(h.subject)}`,
          subtitle: `${relativeDay(h.date)}${text ? ` · ${text.slice(0, 90)}` : ''}`,
          icon: <BookOpenCheck size={16} />,
          haystack: fold(`${h.subject} ${aliases(h.subject)} ${h.isTest ? 'controle interro evaluation' : 'devoir'} ${text}`),
          run: go('devoirs', { focus: String(h.id) })
        })
      }
      for (const t of mine) {
        more.push({
          id: `task-${t.id}`,
          group: 'Tâches perso',
          title: t.title,
          subtitle: t.date ? relativeDay(t.date) : undefined,
          icon: <CheckSquare size={16} />,
          haystack: fold(`${t.title} ${t.subject ?? ''} ${aliases(t.subject ?? '')} tache`),
          run: go('devoirs')
        })
      }
      for (const m of [...(received?.data ?? []), ...(sent?.data ?? [])]) {
        more.push({
          id: `msg-${m.folder}-${m.id}`,
          group: 'Messages',
          title: m.subject,
          subtitle: `${m.folder === 'sent' ? `À ${m.to.join(', ')}` : m.from} · ${messageDate(m.date)}`,
          icon: <Mail size={16} />,
          haystack: fold(`${m.subject} ${m.from} ${m.to.join(' ')}`),
          run: go('messages', { id: String(m.id), folder: m.folder })
        })
      }
      for (const g of grades?.data.grades ?? []) {
        more.push({
          id: `grade-${g.id}`,
          group: 'Notes',
          title: `${g.subject} : ${g.title}`,
          subtitle: g.value !== null ? `${fmtNum(g.value)}/${fmtNum(g.outOf)}` : g.raw,
          icon: <GraduationCap size={16} />,
          haystack: fold(`${g.subject} ${aliases(g.subject)} ${g.title} note`),
          run: go('notes')
        })
      }
      for (const d of docs as RevisionDoc[]) {
        more.push({
          id: `rev-${d.id}`,
          group: 'Révisions',
          title: d.title,
          subtitle: d.subject,
          icon: <Sparkles size={16} />,
          haystack: fold(`${d.title} ${d.subject} ${aliases(d.subject)} ${d.markdown?.slice(0, 2000) ?? ''}`),
          run: go('revisions', { doc: d.id })
        })
      }
      // Site du prof : la page, ses séances (cours, exercices) et ses chapitres (cours et TP en PDF).
      const sites = Array.isArray(site?.data) ? site.data : []
      if (sites.length) {
        more.push({
          id: 'page-site',
          group: 'Aller à',
          title: `Site de ${sites[0]!.teacher} (${sites.map((x) => x.label).join(', ')})`,
          icon: <Globe size={16} />,
          haystack: fold(`site prof didrit cahier de texte ${sites.map((x) => `${x.label} ${aliases(x.subject)}`).join(' ')}`),
          run: go('site')
        })
      }
      for (const data of sites) {
        const name = `${data.label} · ${data.teacher}`
        for (const sess of data.sessions) {
          const text = sess.lines.map((l) => l.text).join(' · ')
          more.push({
            id: `site-${data.url}-${sess.date}`,
            group: name,
            title: `Séance ${relativeDay(sess.date).toLowerCase()}`,
            subtitle: text.slice(0, 110),
            icon: <Globe size={16} />,
            haystack: fold(`${data.subject} ${data.label} ${aliases(data.subject)} seance cours ${text}`),
            run: go('site', { site: data.url })
          })
        }
        for (const c of data.chapters) {
          more.push({
            id: `site-ch-${data.url}-${c.number}`,
            group: name,
            title: `Ch.${c.number} ${c.title}`,
            subtitle: c.links.map((l) => l.label).join(', '),
            icon: <FileText size={16} />,
            haystack: fold(`${data.subject} ${data.label} chapitre ch${c.number} ch ${c.number} ${c.title} cours tp pdf`),
            run: () => {
              const pdf = c.links.find((l) => /cours/i.test(l.label)) ?? c.links[0]
              if (pdf) void api().app.openExternal(pdf.url).catch(() => undefined)
              onClose()
            }
          })
        }
      }
      setItems((prev) => [...prev, ...more])
    })()
  }, [navigate, onClose])

  const results = useMemo(() => {
    const q = fold(query.trim())
    if (!q) return items.filter((i) => i.group === 'Aller à' || i.group === 'Actions')
    const words = q.split(/\s+/)
    return items
      .filter((i) => words.every((w) => i.haystack.includes(w) || fold(i.title).includes(w)))
      .sort((a, b) => Number(fold(b.title).startsWith(q)) - Number(fold(a.title).startsWith(q)))
      .slice(0, 40)
  }, [items, query])

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current?.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(results.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      results[active]?.run()
    }
  }

  useBackClose(onClose)

  let lastGroup = ''
  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <div className="palette-input">
          <Search size={17} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chercher un devoir, un message, une note, une page…"
          />
          <kbd>Échap</kbd>
        </div>
        <div className="palette-list" ref={listRef}>
          {results.length === 0 && <div className="muted-line center">Rien trouvé pour « {query} ».</div>}
          {results.map((r, i) => {
            const header = r.group !== lastGroup ? r.group : null
            lastGroup = r.group
            return (
              <div key={r.id}>
                {header && <div className="palette-group">{header}</div>}
                <button
                  className={`palette-item ${i === active ? 'active' : ''}`}
                  onMouseMove={() => setActive(i)}
                  onClick={r.run}
                >
                  <span className="palette-icon">{r.icon}</span>
                  <span className="palette-text">
                    <span className="palette-title">{r.title}</span>
                    {r.subtitle && <span className="palette-sub">{r.subtitle}</span>}
                  </span>
                  {i === active && <ArrowRight size={14} className="muted-icon" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
