// Adaptateur EcoleDirecte : les appels de l'API (non officielle) d'EcoleDirecte, convertis vers les
// types communs (shared/types.ts) par normalize.ts. Le cache et la reconnexion sont dans data.ts / session.ts.

import type {
  Account,
  Attachment,
  Contact,
  DayEntry,
  DownloadContext,
  GradesData,
  HomeworkSummary,
  Lesson,
  MessageDetail,
  MessageFolder,
  MessageSummary,
  OutgoingMessage,
  SchoolLifeEvent
} from '../../shared/types'
import { platform } from '../platform'
import { errorBody, type CloudSend, type DownloadedFile, type SchoolProvider } from '../provider'
import { bytesToBase64, utf8 } from '../util'
import { API_VERSION, EdError, isTokenError, type EdClient } from './client'
import {
  normalizeContacts,
  normalizeDay,
  normalizeGrades,
  normalizeLessons,
  normalizeMessage,
  normalizeMessages,
  normalizeSchoolLife,
  normalizeUpcoming
} from './normalize'

export class EdProvider implements SchoolProvider {
  readonly kind = 'ecoledirecte' as const

  constructor(
    readonly client: EdClient,
    private readonly account: () => Account
  ) {}

  private get a(): Account {
    return this.account()
  }

  async homework(): Promise<HomeworkSummary[]> {
    return normalizeUpcoming(await this.client.call(`Eleves/${this.a.id}/cahierdetexte`, { verbe: 'get' }))
  }

  async homeworkDay(date: string): Promise<DayEntry[]> {
    return normalizeDay(await this.client.call(`Eleves/${this.a.id}/cahierdetexte/${date}`, { verbe: 'get' }), date)
  }

  async setHomeworkDone(id: number, done: boolean): Promise<void> {
    await this.client.call(
      `Eleves/${this.a.id}/cahierdetexte`,
      { verbe: 'put' },
      { idDevoirsEffectues: done ? [id] : [], idDevoirsNonEffectues: done ? [] : [id] }
    )
  }

  async timetable(from: string, to: string): Promise<Lesson[]> {
    return normalizeLessons(await this.client.call(`E/${this.a.id}/emploidutemps`, { verbe: 'get' }, { dateDebut: from, dateFin: to, avecTrous: false }))
  }

  async grades(): Promise<GradesData> {
    return normalizeGrades(await this.client.call(`eleves/${this.a.id}/notes`, { verbe: 'get' }, { anneeScolaire: '' }))
  }

  async messages(folder: MessageFolder): Promise<MessageSummary[]> {
    const raw = await this.client.call(
      `eleves/${this.a.id}/messages`,
      {
        force: false,
        typeRecuperation: folder,
        idClasseur: 0,
        orderBy: 'date',
        order: 'desc',
        query: '',
        onlyRead: '',
        page: 0,
        itemsPerPage: 100,
        getAll: 0,
        verbe: 'get'
      },
      { anneeMessages: this.a.anneeScolaire }
    )
    return normalizeMessages(raw, folder)
  }

  async message(id: number, folder: MessageFolder): Promise<MessageDetail> {
    const raw = await this.client.call(
      `eleves/${this.a.id}/messages/${id}`,
      { verbe: 'get', mode: folder === 'sent' ? 'expediteur' : 'destinataire' },
      { anneeMessages: this.a.anneeScolaire }
    )
    return normalizeMessage(raw, folder)
  }

  async contacts(): Promise<Contact[]> {
    const profs = await this.client.call('messagerie/contacts/professeurs', { nom: '', idClasse: this.a.classeId ?? 0, verbe: 'get' })
    let list = normalizeContacts(profs, 'P')
    try {
      const staff = await this.client.call('messagerie/contacts/personnels', { verbe: 'get' })
      list = list.concat(normalizeContacts(staff, 'A'))
    } catch (e) {
      if (isTokenError(e)) throw e
      /* certains établissements ne permettent pas d'écrire au personnel */
    }
    return list
  }

  /** Envoie un message (ou l'enregistre en brouillon), comme le formulaire du site officiel. */
  async sendMessage(m: OutgoingMessage): Promise<void> {
    let html = textToHtml(m.text)
    if (m.replyTo) {
      html += `<br/><br/><b>De ${escapeHtml(m.replyTo.from)}</b><br/><i>(le ${escapeHtml(m.replyTo.date.replace('T', ' à ').slice(0, 19))})</i><br/><br/><blockquote>${m.replyTo.html}</blockquote>`
    }
    const groups = new Map<string, Record<string, unknown>[]>()
    for (const c of m.to) {
      const dest = { ...c.raw, id: c.id, type: c.type, isSelected: true, to_cc_cci: 'to' }
      groups.set(c.type, [...(groups.get(c.type) ?? []), dest])
    }
    const groupesDestinataires = [...groups].map(([type, destinataires]) => ({ destinataires, selection: { type } }))
    await this.client.call(
      `eleves/${this.a.id}/messages`,
      { verbe: 'post' },
      {
        message: {
          content: bytesToBase64(utf8(encodeEntities(html))),
          groupesDestinataires,
          subject: m.subject.trim(),
          files: [],
          transfertFiles: [],
          date: nowString(),
          read: true,
          from: { role: 'E', id: this.a.id, read: true },
          brouillon: !!m.draft,
          ...(m.replyTo ? { responseId: m.replyTo.id } : {})
        },
        anneeMessages: ''
      }
    )
  }

  async schoolLife(): Promise<SchoolLifeEvent[]> {
    return normalizeSchoolLife(await this.client.call(`eleves/${this.a.id}/viescolaire`, { verbe: 'get' }))
  }

  async download(file: Attachment, context: DownloadContext): Promise<DownloadedFile> {
    const extra: Record<string, unknown> = {}
    if (context.anneeMessages) extra.anneeMessages = context.anneeMessages
    else if (file.type === 'PIECE_JOINTE') extra.anneeMessages = this.a.anneeScolaire
    const res = await this.client.download(file.id, file.type, extra)
    return { bytes: res.bytes, mime: res.mime, filename: res.filename }
  }

  async photo(): Promise<string | null> {
    const url = this.a.photoUrl
    return url ? this.client.photo(url) : null
  }

  isSessionError(e: unknown): boolean {
    return isTokenError(e)
  }

  /**
   * Le serveur de Sacado Cloud vérifie le compte auprès d'EcoleDirecte avec les mêmes en-têtes que cette
   * session (jeton, cookies, navigateur annoncé), sans quoi EcoleDirecte refuse. EcoleDirecte renouvelle
   * le jeton à chaque réponse : on continue avec celui que le serveur a reçu.
   */
  async cloudLink(send: CloudSend): Promise<Record<string, unknown>> {
    const headers = this.client.sessionHeaders()
    if (!headers.Cookie) {
      const cookie = await platform().cookieHeader?.('https://api.ecoledirecte.com')
      if (cookie) headers.Cookie = cookie
    }
    const absorb = (r: Record<string, unknown> | null): void => {
      const fresh = r?.edToken
      if (typeof fresh === 'string' && fresh) this.client.token = fresh
    }
    try {
      const res = await send({ edId: this.a.id, token: this.client.token, gtk: this.client.gtk(), headers, v: API_VERSION })
      absorb(res)
      return res
    } catch (e) {
      absorb(errorBody(e))
      throw e
    }
  }
}

export { EdError }

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Texte saisi → HTML : paragraphes séparés par une ligne vide, retours à la ligne en <br/>. */
export function textToHtml(text: string): string {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`)
    .join('')
}

/** Comme le site officiel : $, %, @ et les caractères non ASCII deviennent des entités HTML. */
function encodeEntities(html: string): string {
  let out = ''
  for (const ch of html) {
    const code = ch.codePointAt(0)!
    out += code > 127 || ch === '$' || ch === '%' || ch === '@' ? `&#${code};` : ch
  }
  return out
}

function nowString(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
