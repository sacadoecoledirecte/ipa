// Affichage du site de M. Didrit avec ses lignes reformulées (src/shared/siteClarify.ts) :
// pièces jointes (fiche de TP, cours…), cartes de devoirs pour la page Devoirs, lignes d'une séance.

import { useState, type ReactNode } from 'react'
import {
  BookOpen,
  CalendarOff,
  ExternalLink,
  FileArchive,
  FileText,
  Globe,
  ImageIcon,
  Info,
  NotebookPen,
  Paperclip,
  PencilLine,
  PlayCircle,
  RotateCcw,
  Sparkles,
  Users
} from 'lucide-react'
import { chapterLabel, CLEAR_KIND_LABEL, clarifyLine, fileType, type ClearKind, type ClearLine, type SiteFile } from '../../../shared/siteClarify'
import type { SiteTest, TeacherSiteData } from '../../../shared/types'
import { useApp } from '../lib/context'
import { capitalize, countdown, daysUntil, errorMessage, longDay, relativeDay } from '../lib/format'
import { openSiteFile, revisionParams, testLabel, type SiteTodo } from '../lib/teacherSite'
import { useToast } from './Toasts'
import { DoneCheck, Spinner, subjectVars } from './ui'

const FILE_ICON: Record<SiteFile['type'], ReactNode> = {
  pdf: <FileText size={16} />,
  zip: <FileArchive size={16} />,
  image: <ImageIcon size={16} />,
  video: <PlayCircle size={16} />,
  site: <Globe size={16} />
}

export const KIND_ICON: Record<ClearKind, ReactNode> = {
  devoir: <PencilLine size={14} />,
  afinir: <PencilLine size={14} />,
  chapitre: <BookOpen size={14} />,
  cours: <BookOpen size={14} />,
  correction: <RotateCcw size={14} />,
  classe: <Users size={14} />,
  interro: <NotebookPen size={14} />,
  evenement: <CalendarOff size={14} />
}

/** Documents joints à une ligne : un appui les ouvre (lecteur PDF du téléphone, navigateur sur PC). */
export function SiteFiles({ files, heading = true }: { files: SiteFile[]; heading?: boolean }): ReactNode {
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  if (files.length === 0) return null
  const open = async (f: SiteFile): Promise<void> => {
    setBusy(f.url)
    try {
      await openSiteFile(f.url)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="site-files">
      {heading && (
        <div className="site-files-title">
          <Paperclip size={13} /> {files.length > 1 ? 'Pièces jointes' : 'Pièce jointe'}
        </div>
      )}
      <div className="attachments">
        {files.map((f) => (
          <button key={f.url} className={`attachment file-${f.type}`} onClick={() => void open(f)} disabled={busy !== null} title={f.url}>
            <span className="attachment-icon">{FILE_ICON[f.type]}</span>
            <span className="attachment-name">{f.label}</span>
            {(f.type === 'pdf' || f.type === 'zip') && <span className="attachment-size">{f.type.toUpperCase()}</span>}
            <span className="attachment-action">{busy === f.url ? <Spinner size={14} /> : <ExternalLink size={14} />}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function givenOn(date: string): string {
  const n = daysUntil(date)
  if (n === 0) return 'Donné aujourd’hui'
  if (n === -1) return 'Donné hier'
  return `Donné le ${longDay(date)}`
}

/** Pour quand : « pour demain », « pour lundi », « pour hier (en retard) ». */
export function dueLabel(due: string): string {
  const n = daysUntil(due)
  if (n < 0) return `pour ${relativeDay(due).toLowerCase()} (en retard)`
  return `pour ${relativeDay(due).toLowerCase()}`
}

/** Un exercice du site, dans la liste des devoirs : phrase claire, chapitre, fiche jointe. */
export function SiteTodoCard({ item, done, onDone }: { item: SiteTodo; done: boolean; onDone: (v: boolean) => void }): ReactNode {
  const { navigate } = useApp()
  const { site, line, session, due } = item
  const clear = clarifyLine(site, line)
  const chapter = chapterLabel(clear)
  return (
    <article id={`site-${line.id}`} className={`hw-card site-card ${done ? 'done' : ''}`} style={subjectVars(site.subject)}>
      <div className="hw-card-bar" />
      <div className="hw-card-body">
        <div className="hw-card-head">
          <DoneCheck done={done} onChange={onDone} label={clear.title} />
          <div className="hw-card-title">
            <span className="hw-subject">{site.label}</span>
            <span className={`pill pill-small kind-pill kind-${clear.kind}`}>{CLEAR_KIND_LABEL[clear.kind]}</span>
            {done && <span className="pill pill-ok">Fait</span>}
          </div>
          <div className="hw-card-meta">
            <span className="site-source">
              <Globe size={12} /> Site de {site.teacher}
            </span>
            <span>{givenOn(session.date)}</span>
          </div>
        </div>

        <div className="hw-content site-clear">
          <p className="site-clear-title">{clear.title}</p>
          {chapter && (
            <p className="site-clear-line">
              <BookOpen size={14} /> {chapter}
            </p>
          )}
          {clear.note && (
            <p className="site-clear-line site-clear-note">
              <Info size={14} /> {clear.note} {dueLabel(due).replace(/^pour/, '— pour')}.
            </p>
          )}
          <p className="site-original" title="Ce que le prof a écrit sur son site">
            Écrit par le prof : « {line.text} »
          </p>
        </div>

        <SiteFiles files={clear.files} />

        <div className="site-card-foot">
          <button className="link-btn" onClick={() => navigate('site', { site: site.url, seance: session.date })}>
            Voir la séance du {longDay(session.date)}
          </button>
        </div>
      </div>
    </article>
  )
}

/** Une interro annoncée sur le site, dans la liste des devoirs. */
export function SiteTestCard({ site, test }: { site: TeacherSiteData; test: SiteTest }): ReactNode {
  const { navigate } = useApp()
  const n = daysUntil(test.date)
  return (
    <article className="hw-card test site-card" style={subjectVars(site.subject)}>
      <div className="hw-card-bar" />
      <div className="hw-card-body">
        <div className="hw-card-head no-check">
          <div className="hw-card-title">
            <span className="hw-subject">{site.label}</span>
            <span className="pill pill-danger">{testLabel(test)}</span>
            <span className={`pill ${n <= 1 ? 'pill-danger' : n <= 3 ? 'pill-warn' : ''}`}>{countdown(test.date)}</span>
            <button className="link-btn hw-revise" onClick={() => navigate('revisions', revisionParams(site, test))}>
              <Sparkles size={13} /> Réviser
            </button>
          </div>
          <div className="hw-card-meta">
            <span className="site-source">
              <Globe size={12} /> Site de {site.teacher}
            </span>
            <span>{capitalize(longDay(test.date))}</span>
          </div>
        </div>
        <div className="hw-content site-clear">
          <p className="site-clear-title">{test.topic ? `Sur : ${test.topic}` : test.title}</p>
        </div>
        <SiteFiles files={test.links.map((l) => ({ label: /interro|devoir/i.test(l.label) ? 'Sujet' : l.label, url: l.url, type: fileType(l.url) }))} />
      </div>
    </article>
  )
}

/** Lignes d'une séance (page du site) : reformulées, avec les parties de cours regroupées. */
export function ClearLineRow({
  clear,
  original,
  done,
  onDone,
  due
}: {
  clear: ClearLine
  original: string
  done?: boolean
  onDone?: (v: boolean) => void
  due?: string
}): ReactNode {
  const chapter = clear.kind !== 'chapitre' ? chapterLabel(clear) : ''
  return (
    <li className={`site-line kind-${clear.kind} ${done ? 'done' : ''}`}>
      {clear.todo && onDone ? (
        <DoneCheck done={!!done} onChange={onDone} label={clear.title} />
      ) : (
        <span className="site-line-icon">{KIND_ICON[clear.kind]}</span>
      )}
      <div className="site-line-body">
        <div className="site-line-text">
          <span className={`pill pill-small kind-pill kind-${clear.kind}`}>{CLEAR_KIND_LABEL[clear.kind]}</span>
          <span className="site-line-title">{clear.title}</span>
          {clear.todo && due && <span className="pill pill-small site-due">{dueLabel(due)}</span>}
        </div>
        {(chapter || clear.note) && (
          <div className="site-line-meta">
            {[chapter, clear.note].filter(Boolean).join(' · ')}
          </div>
        )}
        {original && <div className="site-original">« {original} »</div>}
        <SiteFiles files={clear.files} heading={false} />
      </div>
    </li>
  )
}
