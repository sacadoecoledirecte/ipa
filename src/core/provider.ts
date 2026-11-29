// Couche d'abstraction (« adaptateur ») entre les logiciels de vie scolaire et le reste de Sacado.
//
// EcoleDirecte (ed/provider.ts) et Pronote (pronote/provider.ts) renvoient exactement les mêmes types
// (src/shared/types.ts) : l'interface, la synchro, les alertes, l'IA, le simulateur de moyenne… ne
// savent pas d'où viennent les données. Le cache, la file d'attente et la reconnexion automatique
// sont communs (data.ts, session.ts).

import type {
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
  ProviderKind,
  SchoolLifeEvent
} from '../shared/types'

export interface DownloadedFile {
  bytes: Uint8Array
  mime: string
  filename?: string
}

export interface SchoolProvider {
  readonly kind: ProviderKind

  /** Devoirs à venir (à partir d'aujourd'hui). */
  homework(): Promise<HomeworkSummary[]>
  /** Cahier de textes d'une journée : devoirs pour ce jour et contenu des cours de ce jour. */
  homeworkDay(date: string): Promise<DayEntry[]>
  setHomeworkDone(id: number, done: boolean): Promise<void>
  timetable(from: string, to: string): Promise<Lesson[]>
  grades(): Promise<GradesData>
  messages(folder: MessageFolder): Promise<MessageSummary[]>
  /** Ouvrir un message le marque comme lu. */
  message(id: number, folder: MessageFolder): Promise<MessageDetail>
  contacts(): Promise<Contact[]>
  sendMessage(m: OutgoingMessage): Promise<void>
  schoolLife(): Promise<SchoolLifeEvent[]>
  download(file: Attachment, context: DownloadContext): Promise<DownloadedFile>
  /** Photo de l'élève en data: URL (null si aucune). */
  photo(): Promise<string | null>

  /** Erreur qui veut dire « session expirée » : on se reconnecte et on réessaie une fois. */
  isSessionError(e: unknown): boolean

  /**
   * Sacado Cloud : relie l'appareil au compte. `send` envoie au serveur la preuve que l'appareil est bien
   * connecté à ce compte (le serveur la vérifie auprès d'EcoleDirecte ou de Pronote) ; l'adaptateur
   * reprend ensuite ce qu'il faut de la réponse (jeton renouvelé), même en cas d'erreur.
   */
  cloudLink(send: CloudSend): Promise<Record<string, unknown>>
}

export type CloudSend = (proof: Record<string, unknown>) => Promise<Record<string, unknown>>

/** Corps de la réponse d'erreur du serveur (CloudError.body), s'il y en a un. */
export function errorBody(e: unknown): Record<string, unknown> | null {
  const body = (e as { body?: unknown } | null)?.body
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
}

// Les erreurs passent toutes par EdError (ed/client.ts) : un message lisible et un code
// (0 = réseau, 401/520/525 = session, 505 = identifiants…), que l'interface reçoit tel quel.
