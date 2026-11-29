import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowLeft, Inbox, Mail, MailOpen, Paperclip, PenSquare, RefreshCw, Reply, Search, X } from 'lucide-react'
import { CacheKeys, type MessageDetail, type MessageFolder } from '../../../shared/types'
import { subjectHue } from '../../../shared/subjects'
import { Attachments } from '../components/Attachments'
import { Compose } from '../components/Compose'
import { Html, isBlankHtml } from '../components/Html'
import { Empty, ErrorNote, OfflineNote, Segmented, Spinner } from '../components/ui'
import { useApp } from '../lib/context'
import { capitalize, errorMessage, fullDateTime, messageDate } from '../lib/format'
import { api, useBackClose, useIsNarrow, useResource } from '../lib/hooks'

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function initials(name: string): string {
  const parts = name
    .replace(/^(M\.|Mme|Mlle|Mr|Monsieur|Madame)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?'
}

function Avatar({ name }: { name: string }): ReactNode {
  return (
    <span className="msg-avatar" style={{ '--h': subjectHue(name) } as CSSProperties}>
      {initials(name)}
    </span>
  )
}

export function Messages(): ReactNode {
  const { params, account } = useApp()
  const [folder, setFolder] = useState<MessageFolder>(
    params.folder === 'sent' || params.folder === 'archived' ? params.folder : 'received'
  )
  const [compose, setCompose] = useState<'new' | 'reply' | null>(params.compose === '1' ? 'new' : null)
  const res = useResource(CacheKeys.messages(folder), () => api().data.messages(folder))
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(params.id ? Number(params.id) : null)
  const [detail, setDetail] = useState<MessageDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const messages = res.data ?? []
  const filtered = useMemo(() => {
    const q = fold(query.trim())
    return messages.filter((m) => {
      if (unreadOnly && m.read) return false
      if (!q) return true
      return fold(`${m.subject} ${m.from} ${m.to.join(' ')}`).includes(q)
    })
  }, [messages, query, unreadOnly])

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    setDetailError(null)
    api()
      .data.message(selectedId, folder)
      .then((d) => {
        if (cancelled) return
        setDetail(d)
        res.mutate((list) => list.map((m) => (m.id === selectedId ? { ...m, read: true } : m)))
      })
      .catch((e) => !cancelled && setDetailError(errorMessage(e)))
      .finally(() => !cancelled && setDetailLoading(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, folder])

  const move = (delta: number): void => {
    if (filtered.length === 0) return
    const i = filtered.findIndex((m) => m.id === selectedId)
    const next = filtered[Math.min(filtered.length - 1, Math.max(0, i + delta))]
    if (next) {
      setSelectedId(next.id)
      listRef.current?.querySelector(`[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' })
    }
  }

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault()
      move(1)
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault()
      move(-1)
    } else if (e.key === 'Escape') {
      setSelectedId(null)
    }
  }

  const unreadCount = folder === 'received' ? messages.filter((m) => !m.read).length : 0
  // Téléphone : la liste, puis le message en plein écran (« retour » revient à la liste).
  const narrow = useIsNarrow()
  useBackClose(() => setSelectedId(null), narrow && selectedId !== null)

  return (
    <div className={`page-messages ${selectedId !== null ? 'reading' : ''}`}>
      <div className="mail">
        <div className="mail-list-pane" onKeyDown={onKey}>
          <div className="mail-list-head">
            <div className="mail-title-row">
              <h1>Messagerie</h1>
              <div className="page-actions">
                <button className="btn btn-icon" onClick={() => void res.reload()} title="Actualiser" disabled={res.loading}>
                  <RefreshCw size={16} className={res.loading ? 'spin' : ''} />
                </button>
                <button className="btn btn-primary" onClick={() => setCompose('new')} title="Écrire un message">
                  <PenSquare size={15} /> Écrire
                </button>
              </div>
            </div>
            <Segmented<MessageFolder>
              value={folder}
              onChange={(f) => {
                setFolder(f)
                setSelectedId(null)
              }}
              options={[
                { value: 'received', label: unreadCount ? `Reçus · ${unreadCount}` : 'Reçus' },
                { value: 'sent', label: 'Envoyés' },
                { value: 'archived', label: 'Archivés' }
              ]}
            />
            <div className="search">
              <Search size={15} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un message, un prof…" />
              {query && (
                <button className="icon-btn" onClick={() => setQuery('')} aria-label="Effacer">
                  <X size={14} />
                </button>
              )}
            </div>
            {folder === 'received' && (
              <label className="checkbox small">
                <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
                <span>Non lus uniquement</span>
              </label>
            )}
            <OfflineNote error={res.offline ? res.error : null} updatedAt={res.updatedAt} />
          </div>

          <div className="mail-list" ref={listRef} tabIndex={0}>
            {res.error && !res.data && <ErrorNote error={res.error} onRetry={() => void res.reload()} />}
            {!res.data && res.loading && (
              <div className="page-loading">
                <Spinner />
              </div>
            )}
            {res.data && filtered.length === 0 && (
              <div className="muted-line center">{query || unreadOnly ? 'Aucun message ne correspond.' : 'Aucun message.'}</div>
            )}
            {filtered.map((m) => {
              const who = folder === 'sent' ? m.to.join(', ') || '—' : m.from || '—'
              return (
                <button
                  key={m.id}
                  data-id={m.id}
                  className={`mail-item ${m.read ? '' : 'unread'} ${m.id === selectedId ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedId(m.id)
                    if (narrow) document.querySelector('.main')?.scrollTo({ top: 0 })
                  }}
                >
                  <Avatar name={who} />
                  <div className="mail-item-text">
                    <div className="mail-item-top">
                      <span className="mail-item-from">{who}</span>
                      <span className="mail-item-date">{messageDate(m.date)}</span>
                    </div>
                    <div className="mail-item-subject">
                      {m.subject}
                      {m.hasFiles && <Paperclip size={12} />}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="mail-reader">
          {selectedId === null ? (
            <Empty icon={<Inbox size={28} />} title="Sélectionne un message" />
          ) : detailLoading && !detail ? (
            <div className="page-loading">
              <Spinner size={22} />
            </div>
          ) : detailError ? (
            <ErrorNote error={detailError} />
          ) : detail ? (
            <article className="mail-article">
              <button className="btn mail-back" onClick={() => setSelectedId(null)}>
                <ArrowLeft size={16} /> Messages
              </button>
              <div className="mail-article-head">
                <h2>{detail.subject}</h2>
                {detail.canReply && (
                  <button className="btn" onClick={() => setCompose('reply')}>
                    <Reply size={15} /> Répondre
                  </button>
                )}
              </div>
              <div className="mail-meta">
                <Avatar name={folder === 'sent' ? detail.to[0] ?? '?' : detail.from} />
                <div>
                  <div className="mail-meta-from">{folder === 'sent' ? `À ${detail.to.join(', ')}` : detail.from}</div>
                  <div className="mail-meta-date">{capitalize(fullDateTime(detail.date))}</div>
                  {folder !== 'sent' && detail.to.length > 0 && detail.to.length <= 6 && (
                    <div className="mail-meta-to">À : {detail.to.join(', ')}</div>
                  )}
                </div>
                {detailLoading && <Spinner size={16} />}
              </div>
              {isBlankHtml(detail.html) ? (
                <p className="muted">
                  <MailOpen size={14} /> Message vide.
                </p>
              ) : (
                <Html html={detail.html} className="mail-body" />
              )}
              {detail.attachments.length > 0 && (
                <div className="mail-files">
                  <div className="mail-files-title">
                    <Paperclip size={14} /> {detail.attachments.length} pièce{detail.attachments.length > 1 ? 's' : ''} jointe
                    {detail.attachments.length > 1 ? 's' : ''}
                  </div>
                  <Attachments files={detail.attachments} context={{ anneeMessages: account.anneeScolaire }} />
                </div>
              )}
            </article>
          ) : (
            <Empty icon={<Mail size={28} />} title="Message introuvable" />
          )}
        </div>
      </div>
      {compose && (
        <Compose
          replyTo={compose === 'reply' && detail ? detail : undefined}
          onClose={() => setCompose(null)}
          onSent={() => {
            setCompose(null)
            if (folder === 'sent') void res.reload()
          }}
        />
      )}
    </div>
  )
}
