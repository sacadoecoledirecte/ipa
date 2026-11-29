// Accès aux données de l'élève (EcoleDirecte ou Pronote), avec mise en cache.
// Chaque fonction renvoie un Fetched<T> : en cas d'échec réseau, on renvoie la dernière
// version connue (stale: true) plutôt qu'une erreur. Les appels eux-mêmes passent par l'adaptateur
// du logiciel connecté (provider.ts), qui renvoie toujours les mêmes types.

import {
  CacheKeys,
  type Account,
  type Attachment,
  type Contact,
  type DayEntry,
  type DownloadContext,
  type Fetched,
  type GradesData,
  type HomeworkSummary,
  type Lesson,
  type MessageDetail,
  type MessageFolder,
  type MessageSummary,
  type OutgoingMessage,
  type SchoolLifeEvent,
  type SiteDetection,
  type TeacherSiteData
} from '../shared/types'
import { platform } from './platform'
import type { SchoolProvider } from './provider'
import { session } from './session'
import { cache } from './store'
import { activeSiteUrls, cachedSites, updateDetection } from './teacherDetect'
import { fetchTeacherSite } from './teacherSite'

async function cached<T>(key: string, load: () => Promise<T>): Promise<Fetched<T>> {
  try {
    const data = await load()
    const updatedAt = cache.set(key, data)
    return { data, updatedAt, stale: false }
  } catch (e) {
    const old = cache.get<T>(key)
    if (old) return { ...old, stale: true, error: e instanceof Error ? e.message : String(e) }
    throw e
  }
}

/** Petite file d'attente : jamais plus de 2 requêtes simultanées vers le logiciel de l'établissement. */
let active = 0
const waiting: Array<() => void> = []
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((resolve) => waiting.push(resolve))
  active++
  try {
    return await fn()
  } finally {
    active--
    waiting.shift()?.()
  }
}

function req<T>(fn: (p: SchoolProvider, account: Account) => Promise<T>): Promise<T> {
  return limited(() => session.run(fn))
}

export const data = {
  homework(): Promise<Fetched<HomeworkSummary[]>> {
    return cached(CacheKeys.homework, () => req((p) => p.homework()))
  },

  homeworkDay(date: string): Promise<Fetched<DayEntry[]>> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date invalide')
    return cached(CacheKeys.day(date), () => req((p) => p.homeworkDay(date)))
  },

  async setHomeworkDone(id: number, done: boolean): Promise<void> {
    await req((p) => p.setHomeworkDone(id, done))
    // Mettre à jour le cache tout de suite pour que l'interface reste cohérente.
    const list = cache.get<HomeworkSummary[]>(CacheKeys.homework)
    if (list) {
      const item = list.data.find((h) => h.id === id)
      if (item) {
        item.done = done
        cache.set(CacheKeys.homework, list.data)
        const day = cache.get<DayEntry[]>(CacheKeys.day(item.date))
        const entry = day?.data.find((d) => d.homework?.id === id)
        if (day && entry?.homework) {
          entry.homework.done = done
          cache.set(CacheKeys.day(item.date), day.data)
        }
      }
    }
  },

  timetable(from: string, to: string): Promise<Fetched<Lesson[]>> {
    return cached(CacheKeys.timetable(from, to), () => req((p) => p.timetable(from, to)))
  },

  grades(): Promise<Fetched<GradesData>> {
    return cached(CacheKeys.grades, () => req((p) => p.grades()))
  },

  messages(folder: MessageFolder): Promise<Fetched<MessageSummary[]>> {
    return cached(CacheKeys.messages(folder), () => req((p) => p.messages(folder)))
  },

  async message(id: number, folder: MessageFolder): Promise<MessageDetail> {
    const detail = await req((p) => p.message(id, folder))
    // Ouvrir un message le marque comme lu (EcoleDirecte comme Pronote) : on reflète ça dans le cache.
    const list = cache.get<MessageSummary[]>(CacheKeys.messages(folder))
    const item = list?.data.find((m) => m.id === id)
    if (list && item && !item.read) {
      item.read = true
      cache.set(CacheKeys.messages(folder), list.data)
    }
    return detail
  },

  /** Destinataires possibles : profs de la classe et personnels (gardés 24 h en cache). */
  async contacts(): Promise<Contact[]> {
    const hit = cache.get<Contact[]>('contacts')
    // Pronote : les destinataires doivent venir de cette session (pour pouvoir leur écrire).
    if (hit && session.kind() === 'ecoledirecte' && Date.now() - hit.updatedAt < 24 * 3600_000 && hit.data.length > 0) return hit.data
    let list = await req((p) => p.contacts())
    const seen = new Set<string>()
    list = list
      .filter((c) => {
        const k = `${c.type}-${c.id}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .sort((a, b) => Number(!!b.isPP) - Number(!!a.isPP) || a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
    cache.set('contacts', list)
    return list
  },

  /** Envoie un message (ou l'enregistre en brouillon, sur EcoleDirecte). */
  async sendMessage(m: OutgoingMessage): Promise<void> {
    if (m.to.length === 0) throw new Error('Choisis au moins un destinataire.')
    if (!m.subject.trim()) throw new Error('Ajoute un objet au message.')
    if (!m.text.trim()) throw new Error('Le message est vide.')
    await req((p) => p.sendMessage(m))
    // Rafraîchir les dossiers concernés au prochain affichage.
    await data.messages('sent').catch(() => undefined)
    if (m.replyTo) await data.messages('received').catch(() => undefined)
  },

  /** Récupère un fichier (pièce jointe) en mémoire (pour l'IA), sans l'enregistrer. */
  async fetchFile(file: Attachment): Promise<{ bytes: Uint8Array; mime: string; filename: string }> {
    const res = await req((p) => p.download(file, {}))
    return { bytes: res.bytes, mime: res.mime.split(';')[0]!.trim(), filename: res.filename || file.name }
  },

  schoolLife(): Promise<Fetched<SchoolLifeEvent[]>> {
    return cached(CacheKeys.schoolLife, () => req((p) => p.schoolLife()))
  },

  /**
   * Cahiers de texte de M. Didrit (didrit.fr) qui concernent l'élève : ceux détectés d'après sa classe
   * et ses profs, ou ceux choisis dans les Paramètres. Indépendant d'EcoleDirecte et de Pronote.
   */
  async teacherSites(): Promise<Fetched<TeacherSiteData[]>> {
    const urls = activeSiteUrls()
    if (urls.length === 0) {
      const updatedAt = cache.set(CacheKeys.teacherSite, [])
      return { data: [], updatedAt, stale: false }
    }
    const old = cachedSites()
    const results = await Promise.allSettled(urls.map((u) => fetchTeacherSite(u)))
    const data: TeacherSiteData[] = []
    let error: string | undefined
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') return data.push(r.value)
      error = r.reason instanceof Error ? r.reason.message : String(r.reason)
      // Page injoignable : on garde sa dernière version connue.
      const previous = old.find((d) => d.url === urls[i])
      if (previous) data.push(previous)
    })
    if (data.length === 0 && error) throw new Error(error)
    const updatedAt = cache.set(CacheKeys.teacherSite, data)
    return error ? { data, updatedAt, stale: true, error } : { data, updatedAt, stale: false }
  },

  /** Refait la détection, en rechargeant l'emploi du temps autour d'aujourd'hui (5 semaines) et les notes. */
  async detectTeacherSites(): Promise<SiteDetection> {
    const monday = new Date()
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - 14)
    const until = new Date(monday)
    until.setDate(until.getDate() + 34)
    const day = (d: Date): string =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    await Promise.allSettled([data.timetable(day(monday), day(until)), data.grades()])
    return updateDetection(session.account)
  },

  async photo(): Promise<string | null> {
    const hit = cache.get<string>('photo')
    if (hit) return hit.data
    if (!session.isLoggedIn()) return null
    try {
      const dataUrl = await req((p) => p.photo())
      if (dataUrl) cache.set('photo', dataUrl)
      return dataUrl
    } catch {
      return null
    }
  },

  /** Télécharge une pièce jointe puis l'ouvre (dossier Téléchargements sur PC). */
  async download(file: Attachment, context: DownloadContext = {}): Promise<string> {
    const res = await req((p) => p.download(file, context))
    return platform().saveFile(safeFileName(res.filename || file.name), res.bytes, res.mime.split(';')[0]!.trim())
  }
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim()
  return cleaned || 'fichier'
}
