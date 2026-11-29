// Rédaction d'un message (nouveau ou réponse).

import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Reply, Search, Send, Star, X } from 'lucide-react'
import type { Contact, MessageDetail } from '../../../shared/types'
import { useApp } from '../lib/context'
import { errorMessage } from '../lib/format'
import { api, useBackClose } from '../lib/hooks'
import { isPronote } from '../lib/provider'
import { useToast } from './Toasts'
import { Spinner } from './ui'

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const TYPE_LABEL: Record<string, string> = { P: 'Professeur', A: 'Personnel', E: 'Élève', '1': 'Famille', '2': 'Famille' }

export function Compose({
  replyTo,
  onClose,
  onSent
}: {
  replyTo?: MessageDetail
  onClose: () => void
  onSent: () => void
}): ReactNode {
  const toast = useToast()
  const pronote = isPronote(useApp().account)
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [contactsError, setContactsError] = useState<string | null>(null)
  const [to, setTo] = useState<Contact[]>(replyTo?.sender ? [replyTo.sender] : [])
  const [search, setSearch] = useState('')
  const [subject, setSubject] = useState(replyTo ? (/^re ?:/i.test(replyTo.subject) ? replyTo.subject : `Re: ${replyTo.subject}`) : '')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'send' | 'draft' | null>(null)

  useEffect(() => {
    if (replyTo) return
    api()
      .data.contacts()
      .then(setContacts)
      .catch((e) => setContactsError(errorMessage(e)))
  }, [replyTo])

  const matches = useMemo(() => {
    if (!contacts) return []
    const q = fold(search.trim())
    return contacts
      .filter((c) => !to.some((t) => t.id === c.id && t.type === c.type))
      .filter((c) => !q || fold(`${c.name} ${c.subject ?? ''}`).includes(q))
      .slice(0, 30)
  }, [contacts, search, to])

  const submit = async (draft: boolean): Promise<void> => {
    setBusy(draft ? 'draft' : 'send')
    try {
      await api().data.sendMessage({
        to,
        subject,
        text,
        draft,
        replyTo: replyTo ? { id: replyTo.id, date: replyTo.date, from: replyTo.from, html: replyTo.html } : undefined
      })
      toast(draft ? 'Brouillon enregistré sur EcoleDirecte' : replyTo && pronote ? 'Réponse ajoutée à la discussion ✔' : 'Message envoyé ✔', 'success')
      onSent()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const canSend = to.length > 0 && subject.trim() !== '' && text.trim() !== '' && !busy
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') onClose()
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && canSend) void submit(false)
  }

  useBackClose(onClose)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal compose" onClick={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Fermer">
          <X size={18} />
        </button>
        <h2>{replyTo ? 'Répondre' : 'Nouveau message'}</h2>

        <div className="compose-field">
          <span className="compose-label">À</span>
          <div className="compose-to">
            {to.map((c) => (
              <span key={`${c.type}-${c.id}`} className="recipient">
                {c.name}
                {!replyTo && (
                  <button onClick={() => setTo(to.filter((x) => x !== c))} aria-label={`Retirer ${c.name}`}>
                    <X size={12} />
                  </button>
                )}
              </span>
            ))}
            {!replyTo && (
              <div className="compose-search">
                <Search size={14} />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={to.length ? 'Ajouter…' : 'Chercher un prof, la vie scolaire…'} autoFocus />
              </div>
            )}
          </div>
        </div>

        {!replyTo && (search || to.length === 0) && (
          <div className="contact-list">
            {!contacts && !contactsError && (
              <div className="card-loading">
                <Spinner />
              </div>
            )}
            {contactsError && <div className="form-error">{contactsError}</div>}
            {contacts && matches.length === 0 && <div className="muted-line">Personne ne correspond.</div>}
            {matches.map((c) => (
              <button
                key={`${c.type}-${c.id}`}
                className="contact"
                onClick={() => {
                  setTo([...to, c])
                  setSearch('')
                }}
              >
                <span className="contact-name">
                  {c.name}
                  {c.isPP && (
                    <span className="pill pill-accent pill-small" title="Professeur principal">
                      <Star size={10} /> PP
                    </span>
                  )}
                </span>
                <span className="contact-sub">{c.subject || TYPE_LABEL[c.type] || ''}</span>
              </button>
            ))}
          </div>
        )}

        <div className="compose-field">
          <span className="compose-label">Objet</span>
          <input className="compose-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Objet du message" />
        </div>

        <textarea
          className="compose-body"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={replyTo ? `Ta réponse à ${replyTo.from}…` : 'Bonjour Madame, Monsieur,\n\n…'}
          autoFocus={!!replyTo}
        />

        {replyTo && (
          <div className="compose-quote">
            <Reply size={13} /> {pronote ? 'Ta réponse s’ajoutera à la discussion sur Pronote.' : 'Le message d’origine sera cité sous ta réponse.'}
          </div>
        )}

        <div className="modal-actions">
          <span className="compose-hint">Ctrl + Entrée pour envoyer</span>
          {/* Pronote : pas de brouillons depuis Sacado. */}
          {!pronote && (
            <button className="btn" onClick={() => void submit(true)} disabled={!canSend} title="Enregistre le message dans les brouillons d’EcoleDirecte, sans l’envoyer">
              {busy === 'draft' ? <Spinner size={14} /> : null} Brouillon
            </button>
          )}
          <button className="btn btn-primary" onClick={() => void submit(false)} disabled={!canSend}>
            {busy === 'send' ? <Spinner size={14} /> : <Send size={15} />} Envoyer
          </button>
        </div>
      </div>
    </div>
  )
}
