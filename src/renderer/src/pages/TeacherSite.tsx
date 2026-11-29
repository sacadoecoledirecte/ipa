// Site de M. Didrit (didrit.fr) : le cahier de texte réécrit en clair, les interros, les cours et TP en PDF.
// C'est un onglet de l'espace « Devoirs » ; les exercices à faire apparaissent aussi dans « À faire ».

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, BookOpen, ExternalLink, Globe, Library, ListChecks, NotebookPen, RefreshCw, Settings as SettingsIcon, Sparkles } from 'lucide-react'
import { chapterDocs, chapterLabel, clarifySession, CLEAR_KIND_LABEL, isReworded, type ClearGroup } from '../../../shared/siteClarify'
import type { SiteSession, TeacherSiteData } from '../../../shared/types'
import { ClearLineRow, KIND_ICON, SiteFiles } from '../components/SiteCards'
import { Card, Empty, ErrorNote, OfflineNote, PageHeader, Segmented, Spinner, subjectVars } from '../components/ui'
import { useApp } from '../lib/context'
import { capitalize, countdown, daysUntil, longDay, plural, relativeDay, ymd } from '../lib/format'
import { api } from '../lib/hooks'
import {
  lineKey,
  revisionParams,
  siteConcerned,
  siteTodos,
  sitesTitle,
  testLabel,
  upcomingSiteTests,
  useSiteDetection,
  useSiteDone,
  useTeacherSiteEnabled,
  useTeacherSites
} from '../lib/teacherSite'

function open(url: string): void {
  void api().app.openExternal(url).catch(() => undefined)
}

/** Plusieurs parties de cours d'un même chapitre, vues dans la même séance : un seul bloc. */
function CoursGroup({ group }: { group: ClearGroup }): ReactNode {
  const first = group.lines[0]!.clear
  const parts = group.lines.filter((l) => l.clear.kind === 'cours')
  const seen = new Set<string>()
  const files = group.lines.flatMap((l) => l.clear.files).filter((f) => !seen.has(f.url) && !!seen.add(f.url))
  return (
    <li className={`site-line kind-${first.kind}`} title={group.lines.map((l) => l.line.text).join('\n')}>
      <span className="site-line-icon">{KIND_ICON[first.kind]}</span>
      <div className="site-line-body">
        <div className="site-line-text">
          <span className={`pill pill-small kind-pill kind-${first.kind}`}>{CLEAR_KIND_LABEL[first.kind]}</span>
          <span className="site-line-title">{first.kind === 'chapitre' ? first.title : chapterLabel(first) || 'Cours'}</span>
        </div>
        <ul className="site-parts">
          {parts.map(({ line, clear }) => (
            <li key={line.id}>{clear.title}</li>
          ))}
        </ul>
        <SiteFiles files={files} heading={false} />
      </div>
    </li>
  )
}

function SessionItem({
  site,
  s,
  done,
  setDone,
  highlight
}: {
  site: TeacherSiteData
  s: SiteSession
  done: Set<string>
  setDone: (id: string, v: boolean) => void
  highlight: boolean
}): ReactNode {
  const groups = useMemo(() => clarifySession(site, s), [site, s])
  return (
    <li className={`site-session ${highlight ? 'flash' : ''}`} id={`seance-${s.date}`}>
      <div className="site-session-head">
        <span className="site-session-date">{capitalize(longDay(s.date))}</span>
        {daysUntil(s.date) >= -1 && <span className="pill pill-small pill-accent">{relativeDay(s.date)}</span>}
      </div>
      <ul className="site-lines">
        {groups.map((g) =>
          g.lines.length > 1 && (g.kind === 'cours' || g.kind === 'chapitre') ? (
            <CoursGroup key={g.lines[0]!.line.id} group={g} />
          ) : (
            g.lines.map(({ line, clear }) => {
              const key = lineKey(site, line)
              return (
                <ClearLineRow
                  key={line.id}
                  clear={clear}
                  original={isReworded(clear, line.text) ? line.text : ''}
                  done={done.has(key)}
                  onDone={(v) => setDone(key, v)}
                  due={line.due ?? s.nextClass ?? s.date}
                />
              )
            })
          )
        )}
      </ul>
    </li>
  )
}

function Chapters({ site, highlight }: { site: TeacherSiteData; highlight: string }): ReactNode {
  const [all, setAll] = useState(false)
  // Les chapitres déjà commencés (cités dans le cahier de texte) d'abord ; les suivants sur demande.
  const started = new Set<number>()
  for (const s of site.sessions) for (const l of s.lines) for (const m of l.text.matchAll(/\bch\.?\s*(\d+)/gi)) started.add(Number(m[1]))
  const max = Math.max(0, ...started)
  const list = all || max === 0 ? site.chapters : site.chapters.filter((c) => c.number <= max)
  const words = highlight
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
  return (
    <>
      <ol className="site-chapters">
        {list.map((c) => {
          const key = c.title
            .toLowerCase()
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
          const hot = !!words && key.split(/[^a-z0-9]+/).some((w) => w.length >= 3 && words.includes(w))
          return (
            <li key={c.number} className={hot ? 'hot' : ''}>
              <span className="site-chapter-num">{c.number}</span>
              <div className="site-chapter-body">
                <div className="site-chapter-title">
                  {c.title}
                  {hot && <span className="pill pill-danger pill-small">Interro</span>}
                </div>
                <SiteFiles files={chapterDocs(c)} heading={false} />
              </div>
            </li>
          )
        })}
      </ol>
      {max > 0 && max < site.chapters.length && (
        <button className="link-btn site-more" onClick={() => setAll((v) => !v)}>
          {all ? 'Seulement les chapitres commencés' : `Voir les ${site.chapters.length - max} chapitres suivants`}
        </button>
      )}
    </>
  )
}

/** Une page du site (une matière). */
function SiteView({ site, focusSession }: { site: TeacherSiteData; focusSession?: string }): ReactNode {
  const { navigate } = useApp()
  const [done, setDone] = useSiteDone()
  const [showAll, setShowAll] = useState(() => !!focusSession && site.sessions.findIndex((s) => s.date === focusSession) >= 6)
  const today = ymd(new Date())
  const todos = siteTodos([site], done, today)
  const lateCount = todos.filter((t) => t.due < today).length
  const tests = upcomingSiteTests([site], today).map((t) => t.test)
  const past = site.tests.filter((t) => t.date < today)
  const sessions = showAll ? site.sessions : site.sessions.slice(0, 6)

  // Arrivée depuis un devoir (« Voir la séance ») : on fait défiler jusqu'à elle.
  useEffect(() => {
    if (!focusSession) return
    document.getElementById(`seance-${focusSession}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [focusSession])

  return (
    <div className="site-grid" style={subjectVars(site.subject)}>
      <div className="site-col">
        <p className="site-subtitle">{[site.title, site.schedule.join(' · ')].filter(Boolean).join(' — ')}</p>

        {todos.length > 0 && (
          <button className="card site-todo-link" onClick={() => navigate('devoirs')}>
            <ListChecks size={18} />
            <span>
              <strong>{plural(todos.length, 'exercice')} à faire</strong>
              {lateCount > 0
                ? ` · ${lateCount} en retard`
                : ` · le prochain pour ${relativeDay(todos[0]!.due).toLowerCase()}`}
            </span>
            <ArrowRight size={16} />
          </button>
        )}

        <Card title="Cahier de texte, en clair" icon={<BookOpen size={17} />}>
          {site.sessions.length === 0 ? (
            <div className="muted-line">Rien n’a encore été publié.</div>
          ) : (
            <ol className="site-sessions">
              {sessions.map((s) => (
                <SessionItem key={s.date} site={site} s={s} done={done} setDone={setDone} highlight={s.date === focusSession} />
              ))}
            </ol>
          )}
          {site.sessions.length > 6 && (
            <button className="link-btn site-more" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Voir moins' : `Voir les ${site.sessions.length - 6} séances plus anciennes`}
            </button>
          )}
        </Card>
      </div>

      <div className="site-col">
        {tests.length > 0 && (
          <Card title="Interros à venir" icon={<NotebookPen size={17} />} className="card-tests">
            <ul className="test-list">
              {tests.map((t) => {
                const n = daysUntil(t.date)
                return (
                  <li key={t.id} style={subjectVars(site.subject)}>
                    <span className="test-bar" />
                    <div className="test-main">
                      <div className="test-subject">
                        {testLabel(t)}
                        {t.topic ? ` · ${t.topic}` : ''}
                      </div>
                      <div className="test-date">{relativeDay(t.date)}</div>
                    </div>
                    <span className={`pill ${n <= 1 ? 'pill-danger' : n <= 3 ? 'pill-warn' : ''}`}>{countdown(t.date)}</span>
                    <button className="btn btn-small test-revise" onClick={() => navigate('revisions', revisionParams(site, t))}>
                      <Sparkles size={13} /> Réviser
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>
        )}

        <Card title="Cours et fiches de TP" icon={<Library size={17} />}>
          {site.chapters.length === 0 ? (
            <div className="muted-line">Aucun document.</div>
          ) : (
            <Chapters site={site} highlight={tests.map((t) => t.topic).join(' ')} />
          )}
        </Card>

        {past.length > 0 && (
          <Card title="Interros passées" icon={<NotebookPen size={17} />}>
            <ul className="site-past">
              {past.map((t) => (
                <li key={t.id}>
                  <div>
                    <div className="site-past-title">
                      {testLabel(t)}
                      {t.topic ? ` · ${t.topic}` : ''}
                    </div>
                    <div className="muted">{relativeDay(t.date)}</div>
                  </div>
                  <SiteFiles
                    heading={false}
                    files={t.links.map((l) => ({
                      label: /interro|devoir/i.test(l.label) ? 'Sujet' : /histo/i.test(l.label) ? 'Histogramme des notes' : l.label,
                      url: l.url,
                      type: /\.pdf$/i.test(l.url) ? 'pdf' : /\.(gif|png|jpe?g)$/i.test(l.url) ? 'image' : 'site'
                    }))}
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  )
}

export function TeacherSite(): ReactNode {
  const { navigate, params, settings } = useApp()
  const enabled = useTeacherSiteEnabled()
  const res = useTeacherSites()
  const [detection] = useSiteDetection()
  const sites = res.data ?? []
  const [tab, setTab] = useState<string>(params.site ?? '')
  const current = sites.find((s) => s.url === tab) ?? sites[0]
  // Pas élève de M. Didrit (ou pas encore vérifié) : pas de lien vers une rubrique qu'il ne voit pas.
  const concerned = siteConcerned(detection, settings?.teacherSite)

  if (!enabled || (res.data && sites.length === 0)) {
    return (
      <div className="page-site">
        <PageHeader title="Site de M. Didrit" />
        <Card>
          <Empty icon={<Globe size={22} />} title={enabled || !concerned ? 'Rien pour toi ici' : 'Le site du prof est désactivé'}>
            {!concerned
              ? detection
                ? 'Ce site ne concerne que les élèves de La Salle Passy Buzenval qui ont M. Didrit comme prof.'
                : 'Sacado vérifie après la première synchronisation si tu as M. Didrit (La Salle Passy Buzenval).'
              : enabled
                ? (detection?.reason ?? 'Aucun cahier de texte à afficher pour l’instant.')
                : 'Active-le dans les Paramètres pour voir les cahiers de texte publiés sur didrit.fr.'}
          </Empty>
          <div className="center">
            {concerned ? (
              <button className="btn" onClick={() => navigate('parametres', { section: 'site' })}>
                <SettingsIcon size={15} /> Paramètres
              </button>
            ) : (
              <button className="btn" onClick={() => navigate('devoirs')}>
                Retour aux devoirs
              </button>
            )}
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="page-site">
      <PageHeader
        title={sites.length ? sitesTitle(sites) : 'Site de M. Didrit'}
      >
        <button className="btn" onClick={() => void res.reload()} disabled={res.loading} title="Relire le site">
          <RefreshCw size={15} className={res.loading ? 'spin' : ''} />
          <span className="hide-narrow">Actualiser</span>
        </button>
        {current && (
          <button className="btn" onClick={() => open(current.url)} title="Ouvrir didrit.fr">
            <ExternalLink size={15} />
            <span className="hide-narrow">Ouvrir le site</span>
          </button>
        )}
      </PageHeader>

      <OfflineNote error={res.offline ? res.error : null} updatedAt={res.updatedAt} />
      {!res.data && res.error && <ErrorNote error={res.error} onRetry={() => void res.reload()} />}
      {!res.data && !res.error && (
        <div className="page-loading">
          <Spinner size={22} />
        </div>
      )}

      {sites.length > 1 && current && (
        <div className="toolbar">
          <Segmented<string> value={current.url} onChange={setTab} options={sites.map((s) => ({ value: s.url, label: s.label }))} />
        </div>
      )}

      {current && <SiteView key={current.url} site={current} focusSession={current.url === (params.site ?? current.url) ? params.seance : undefined} />}
    </div>
  )
}
