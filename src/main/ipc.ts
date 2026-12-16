// Canaux IPC entre l'interface (renderer) et le processus principal.
// Chaque réponse est enveloppée ({ ok, value } ou { ok: false, error }) pour que
// les messages d'erreur arrivent intacts côté interface.

import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type {
  AiKeyProvider,
  Attachment,
  CalendarExportOptions,
  Contact,
  MessageFolder,
  OutgoingMessage,
  PersonalTask,
  RevisionKind,
  RevisionTarget,
  Settings
} from '../shared/types'
import { ai } from '../core/ai'
import { buildCalendar } from '../core/calendar'
import { cloud } from '../core/cloud'
import { drive } from '../core/drive'
import { library } from '../core/library'
import { data } from '../core/data'
import { EdError } from '../core/ed/client'
import { cancelPull, isValidModelName, ollamaDelete, ollamaPull, ollamaStatus } from '../core/ollama'
import { platform, type PickedFile } from '../core/platform'
import { checkInstance, nearbySchools, searchSchools } from '../core/pronote/search'
import { session } from '../core/session'
import { cache, settings, tasks } from '../core/store'
import { pushApercu, setSchoolLinkKey } from './site'
import { sync } from '../core/sync'

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown'
}

/** Fenêtre « Ouvrir » pour ajouter des documents de cours aux révisions. */
async function pickFiles(win: BrowserWindow | null): Promise<PickedFile[]> {
  const opts: Electron.OpenDialogOptions = {
    title: 'Ajouter des documents de cours',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Photos, PDF et textes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf', 'txt', 'md'] }]
  }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const files: PickedFile[] = []
  for (const path of r.filePaths.slice(0, 12)) {
    const name = basename(path)
    if (statSync(path).size > 40 * 1024 * 1024) throw new Error(`« ${name} » est trop lourd.`)
    files.push({ name, mime: MIME[extname(path).toLowerCase()] ?? 'application/octet-stream', bytes: new Uint8Array(readFileSync(path)) })
  }
  return files
}

/** Fenêtre « Ouvrir » pour envoyer des fichiers dans le Cloud (tous types ; trop lourd : pas lu, refusé ensuite). */
async function pickAnyFiles(win: BrowserWindow | null): Promise<PickedFile[]> {
  const opts: Electron.OpenDialogOptions = { title: 'Envoyer dans Sacado Cloud', properties: ['openFile', 'multiSelections'] }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return r.filePaths.slice(0, 20).map((path) => {
    const size = statSync(path).size
    const ext = extname(path).toLowerCase()
    return { name: basename(path), mime: MIME[ext] ?? '', size, bytes: size > 40 * 1024 * 1024 ? new Uint8Array(0) : new Uint8Array(readFileSync(path)) }
  })
}

async function exportCalendar(win: BrowserWindow | null, options: CalendarExportOptions): Promise<string | null> {
  const ics = await buildCalendar(options)
  const opts: Electron.SaveDialogOptions = {
    title: 'Exporter l’emploi du temps',
    defaultPath: join(app.getPath('downloads'), 'emploi-du-temps.ics'),
    filters: [{ name: 'Calendrier', extensions: ['ics'] }]
  }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return null
  writeFileSync(r.filePath, ics, 'utf8')
  shell.showItemInFolder(r.filePath)
  return r.filePath
}

/** Fiche affichée → vrai PDF A4 (styles d'impression de la page), enregistré là où l'élève veut. */
async function printPdf(e: IpcMainInvokeEvent, fileName: string): Promise<string | null> {
  const win = BrowserWindow.fromWebContents(e.sender)
  const pdf = await e.sender.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true })
  const safe = fileName.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Fiche Sacado'
  const opts: Electron.SaveDialogOptions = {
    title: 'Enregistrer la fiche en PDF',
    defaultPath: join(app.getPath('documents'), `${safe}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return null
  writeFileSync(r.filePath, pdf)
  const err = await shell.openPath(r.filePath)
  if (err) shell.showItemInFolder(r.filePath)
  return r.filePath
}

type Handler = (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown

function trusted(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? ''
  if (url.startsWith('file://') || url.startsWith('app://sacado/')) return true
  const dev = process.env.ELECTRON_RENDERER_URL
  return !app.isPackaged && !!dev && url.startsWith(dev)
}

function handle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, async (e, ...args) => {
    if (!trusted(e)) return { ok: false, error: 'Origine non autorisée.' }
    try {
      return { ok: true, value: await fn(e, ...args) }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        code: err instanceof EdError ? err.code : undefined
      }
    }
  })
}

const str = (v: unknown, name: string, max = 20_000): string => {
  if (typeof v !== 'string') throw new Error(`Paramètre invalide : ${name}`)
  if (v.length > max) throw new Error(`Texte trop long : ${name}`)
  return v
}
const date = (v: unknown): string => {
  const s = str(v, 'date')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Date invalide')
  return s
}
const optDate = (v: unknown): string | undefined => (v === undefined || v === null || v === '' ? undefined : date(v))
const folder = (v: unknown): MessageFolder => {
  if (v === 'received' || v === 'sent' || v === 'archived') return v
  throw new Error('Dossier invalide')
}
const int = (v: unknown, name: string): number => {
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new Error(`Paramètre invalide : ${name}`)
  return v
}
const obj = (v: unknown, name: string): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`Paramètre invalide : ${name}`)
  return v as Record<string, unknown>
}
const kind = (v: unknown): RevisionKind => {
  if (v === 'fiche' || v === 'quiz' || v === 'flashcards' || v === 'chat') return v
  throw new Error('Type de révision invalide')
}
const keyProvider = (v: unknown): AiKeyProvider => {
  if (v === 'claude' || v === 'gemini') return v
  throw new Error('Moteur d’IA invalide')
}

function contact(v: unknown): Contact {
  const c = obj(v, 'destinataire')
  return {
    id: int(c.id, 'destinataire'),
    type: str(c.type, 'type', 8),
    name: str(c.name, 'nom', 200),
    raw: obj(c.raw, 'destinataire')
  }
}

export interface IpcHooks {
  applySettings: (s: Settings, previous: Settings) => void
  toggleMini: (show?: boolean) => boolean
  broadcast: (channel: string, payload: unknown) => void
}

export function registerIpc(hooks: IpcHooks): void {
  const winOf = (e: IpcMainInvokeEvent): BrowserWindow | null => BrowserWindow.fromWebContents(e.sender)

  handle('auth:status', () => session.status())
  handle('auth:login', (_e, u, p, remember) => session.login(str(u, 'identifiant', 200), str(p, 'mot de passe', 200), remember === true))
  handle('auth:answer', (_e, choice) => session.answer(str(choice, 'réponse', 200)))
  handle('auth:cancel', () => session.cancel())
  handle('auth:logout', () => session.logout())
  // Compte Sacado connecté (ou déconnecté) dans la page : la clé qui chiffre l'école reliée au compte.
  handle('link:setKey', async (_e, v) => {
    const k = v && typeof v === 'object' && typeof (v as { k?: unknown }).k === 'string' ? (v as { k: string; at?: unknown }) : null
    if (k && !/^[A-Za-z0-9_-]{43}$/.test(k.k)) throw new Error('Clé invalide.')
    const pulled = await setSchoolLinkKey(k ? { k: k.k, at: typeof k.at === 'number' ? k.at : 0 } : null)
    // Une école reliée depuis un autre appareil vient d'arriver : on s'y connecte.
    if (pulled) await session.restore()
    return session.status()
  })

  // Aperçu EcoleDirecte (iPhone…) : l'élève vient de l'activer dans « Mon compte ».
  handle('apercu:push', () => pushApercu())

  handle('pronote:search', (_e, q) => searchSchools(str(q, 'recherche', 200)))
  handle('pronote:nearby', (_e, lat, lon) => {
    if (typeof lat !== 'number' || typeof lon !== 'number') throw new Error('Position invalide.')
    return nearbySchools(lat, lon)
  })
  handle('pronote:check', (_e, url) => checkInstance(str(url, 'adresse', 500)))
  handle('pronote:login', (_e, r) => {
    const o = obj(r, 'connexion')
    if (o.method === 'demo') return session.pronoteLogin({ method: 'demo' })
    if (o.method === 'qr') return session.pronoteLogin({ method: 'qr', qr: str(o.qr, 'QR code', 4000), pin: str(o.pin, 'code', 10), remember: o.remember === true })
    if (o.method === 'credentials') {
      return session.pronoteLogin({
        method: 'credentials',
        url: str(o.url, 'adresse', 500),
        username: str(o.username, 'identifiant', 200),
        password: str(o.password, 'mot de passe', 200),
        remember: o.remember === true
      })
    }
    throw new Error('Méthode de connexion inconnue.')
  })
  handle('pronote:security', (_e, a) => {
    const o = obj(a, 'réponse')
    return session.pronoteSecurity({
      pin: typeof o.pin === 'string' ? str(o.pin, 'code', 10) : undefined,
      deviceName: typeof o.deviceName === 'string' ? str(o.deviceName, 'appareil', 60) : undefined
    })
  })
  handle('pronote:ent', (_e, url, remember) => session.pronoteEnt(str(url, 'adresse', 500), remember === true))

  handle('data:homework', () => data.homework())
  handle('data:homeworkDay', (_e, d) => data.homeworkDay(date(d)))
  handle('data:setHomeworkDone', (_e, id, done) => data.setHomeworkDone(int(id, 'id'), done === true))
  handle('data:timetable', (_e, from, to) => data.timetable(date(from), date(to)))
  handle('data:grades', () => data.grades())
  handle('data:messages', (_e, f) => data.messages(folder(f)))
  handle('data:message', (_e, id, f) => data.message(int(id, 'id'), folder(f)))
  handle('data:contacts', () => data.contacts())
  handle('data:sendMessage', (_e, m) => {
    const o = obj(m, 'message')
    const to = Array.isArray(o.to) ? o.to.slice(0, 50).map(contact) : []
    const replyTo = o.replyTo ? obj(o.replyTo, 'réponse') : undefined
    const msg: OutgoingMessage = {
      to,
      subject: str(o.subject, 'objet', 300),
      text: str(o.text, 'message', 50_000),
      draft: o.draft === true,
      replyTo: replyTo
        ? {
            id: int(replyTo.id, 'réponse'),
            date: str(replyTo.date, 'date', 40),
            from: str(replyTo.from, 'expéditeur', 300),
            html: str(replyTo.html, 'contenu', 200_000)
          }
        : undefined
    }
    return data.sendMessage(msg)
  })
  handle('data:schoolLife', () => data.schoolLife())
  handle('data:teacherSites', () => data.teacherSites())
  handle('data:detectTeacherSites', () => data.detectTeacherSites())
  handle('data:photo', () => data.photo())
  handle('data:download', (_e, file, ctx) => {
    const f = obj(file, 'fichier') as unknown as Attachment
    const att: Attachment = {
      id: int(f.id, 'id'),
      name: str(f.name, 'nom', 500),
      type: str(f.type, 'type', 50),
      // Pronote : adresse directe du fichier (seulement en https).
      url: typeof f.url === 'string' && /^https:\/\//i.test(f.url) ? str(f.url, 'adresse', 4000) : undefined,
      link: f.link === true || undefined
    }
    const anneeMessages = (ctx as { anneeMessages?: unknown } | undefined)?.anneeMessages
    return data.download(att, typeof anneeMessages === 'string' ? { anneeMessages } : {})
  })

  handle('tasks:list', () => tasks.list())
  handle('tasks:save', (_e, t) => {
    const o = obj(t, 'tâche')
    const task: PersonalTask = {
      id: str(o.id, 'id', 80),
      title: str(o.title, 'titre', 500).trim(),
      date: optDate(o.date),
      subject: typeof o.subject === 'string' && o.subject ? str(o.subject, 'matière', 100) : undefined,
      done: o.done === true,
      createdAt: typeof o.createdAt === 'number' ? o.createdAt : Date.now()
    }
    if (!task.title) throw new Error('La tâche n’a pas de titre.')
    const list = tasks.save(task)
    hooks.broadcast('evt:data-changed', 'tasks')
    return list
  })
  handle('tasks:remove', (_e, id) => {
    const list = tasks.remove(str(id, 'id', 80))
    hooks.broadcast('evt:data-changed', 'tasks')
    return list
  })

  handle('ai:status', () => ai.status())
  handle('ai:setKey', (_e, provider, key) => ai.setKey(keyProvider(provider), str(key, 'clé', 500)))
  handle('ai:clearKey', (_e, provider) => ai.clearKey(keyProvider(provider)))
  handle('ai:prepare', (_e, t) => {
    const o = obj(t, 'révision')
    const target: RevisionTarget = {
      subject: str(o.subject, 'matière', 100),
      subjectCode: typeof o.subjectCode === 'string' ? o.subjectCode.slice(0, 40) : '',
      topic: str(o.topic, 'sujet', 300).trim() || str(o.subject, 'matière', 100),
      testId: typeof o.testId === 'number' ? o.testId : undefined,
      testDate: optDate(o.testDate)
    }
    return ai.prepare(target)
  })
  handle('ai:addFiles', async (e, id) => {
    const contextId = str(id, 'contexte', 80)
    const files = await pickFiles(winOf(e))
    return ai.addFiles(contextId, files)
  })
  handle('ai:source', (_e, ctx, id) => ai.source(str(ctx, 'contexte', 80), str(id, 'source', 200)))
  handle('ai:generate', async (_e, r) => {
    const o = obj(r, 'demande')
    const doc = await ai.generate({
      contextId: str(o.contextId, 'contexte', 80),
      kind: kind(o.kind),
      selected: Array.isArray(o.selected) ? o.selected.filter((x): x is string => typeof x === 'string') : [],
      notes: typeof o.notes === 'string' ? str(o.notes, 'notes', 60_000) : '',
      topic: typeof o.topic === 'string' ? str(o.topic, 'sujet', 300) : undefined,
      jobId: str(o.jobId, 'tâche', 80)
    })
    hooks.broadcast('evt:data-changed', 'revisions')
    return doc
  })
  handle('ai:chat', (_e, r) => {
    const o = obj(r, 'demande')
    return ai.chat({ docId: str(o.docId, 'document', 80), message: str(o.message, 'question', 8_000), jobId: str(o.jobId, 'tâche', 80) })
  })
  handle('ai:practice', async (_e, r) => {
    const o = obj(r, 'demande')
    if (o.kind !== 'quiz' && o.kind !== 'flashcards') throw new Error('Type de révision inconnu.')
    const doc = await ai.practice({ docId: str(o.docId, 'fiche', 80), kind: o.kind, jobId: str(o.jobId, 'tâche', 80) })
    hooks.broadcast('evt:data-changed', 'revisions')
    return doc
  })
  handle('ai:cancel', (_e, id) => ai.cancel(str(id, 'tâche', 80)))
  handle('ai:localStatus', () => ollamaStatus())
  handle('ai:pull', (_e, m) => {
    const model = str(m, 'modèle', 100)
    if (!isValidModelName(model)) throw new Error('Nom de modèle invalide.')
    // Le téléchargement peut durer longtemps : on le lance et on suit la progression par événements.
    void ollamaPull(model, (p) => hooks.broadcast('evt:ai-pull', p)).catch(() => undefined)
  })
  handle('ai:cancelPull', (_e, m) => cancelPull(str(m, 'modèle', 100)))
  handle('ai:deleteModel', async (_e, m) => {
    await ollamaDelete(str(m, 'modèle', 100))
    return ollamaStatus()
  })
  handle('ai:list', () => ai.list())
  handle('ai:remove', (_e, id) => {
    const list = ai.remove(str(id, 'document', 80))
    hooks.broadcast('evt:data-changed', 'revisions')
    return list
  })

  handle('cloud:me', () => cloud.me())
  handle('cloud:setPseudo', (_e, p) => cloud.setPseudo(str(p, 'pseudo', 60)))
  handle('cloud:folders', () => cloud.folders())
  handle('cloud:createFolder', (_e, name) => cloud.createFolder(str(name, 'nom', 80)))
  handle('cloud:folder', (_e, id) => cloud.folder(str(id, 'dossier', 80)))
  handle('cloud:leaveFolder', (_e, id) => cloud.leaveFolder(str(id, 'dossier', 80)))
  handle('cloud:redeem', (_e, code) => cloud.redeem(str(code, 'code', 40)))
  handle('cloud:share', async (_e, docId, folderId) => {
    try {
      return await cloud.share(str(docId, 'révision', 80), folderId === undefined || folderId === null ? undefined : str(folderId, 'dossier', 80))
    } finally {
      hooks.broadcast('evt:data-changed', 'revisions')
    }
  })
  handle('cloud:open', (_e, id) => cloud.open(str(id, 'révision', 80)))
  handle('cloud:unshare', async (_e, id) => {
    await cloud.unshare(str(id, 'révision', 80))
    hooks.broadcast('evt:data-changed', 'revisions')
  })
  handle('cloud:keep', async (_e, id) => {
    const doc = await cloud.keep(str(id, 'révision', 80))
    hooks.broadcast('evt:data-changed', 'revisions')
    return doc
  })

  // Sacado Cloud : révisions ou tâches reçues d'un autre appareil → l'interface se met à jour.
  library.onChanged((what) => hooks.broadcast('evt:data-changed', what))
  handle('library:status', () => library.status())
  handle('library:enable', () => library.enable())
  handle('library:disable', () => library.disable())
  handle('library:sync', () => library.sync())
  handle('library:erase', () => library.erase())

  const optId = (v: unknown, name: string): string | null => (v === undefined || v === null || v === '' ? null : str(v, name, 80))
  handle('drive:list', (_e, id) => drive.list(optId(id, 'dossier') ?? undefined))
  handle('drive:createFolder', (_e, parent, name) => drive.createFolder(optId(parent, 'dossier'), str(name, 'nom', 300)))
  handle('drive:rename', (_e, id, name) => drive.rename(str(id, 'élément', 80), str(name, 'nom', 300)))
  handle('drive:move', (_e, id, parent) => drive.move(str(id, 'élément', 80), optId(parent, 'dossier')))
  handle('drive:remove', (_e, id) => drive.remove(str(id, 'élément', 80)))
  handle('drive:upload', async (e, parent) => drive.upload(optId(parent, 'dossier'), await pickAnyFiles(winOf(e))))
  handle('drive:file', (_e, id) => drive.file(str(id, 'fichier', 80)))
  handle('drive:addRevision', (_e, parent, docId) => drive.addRevision(optId(parent, 'dossier'), str(docId, 'révision', 80)))
  handle('drive:revision', (_e, id) => drive.revision(str(id, 'révision', 80)))
  handle('drive:keep', async (_e, id) => {
    const doc = await drive.keep(str(id, 'révision', 80))
    hooks.broadcast('evt:data-changed', 'revisions')
    return doc
  })
  handle('drive:share', (_e, id) => drive.share(str(id, 'dossier', 80)))
  handle('drive:unshare', (_e, id) => drive.unshare(str(id, 'dossier', 80)))
  handle('drive:join', (_e, code) => drive.join(str(code, 'code', 40)))
  handle('drive:leave', (_e, id) => drive.leave(str(id, 'dossier', 80)))
  handle('drive:setPseudo', (_e, p) => drive.setPseudo(str(p, 'pseudo', 60)))

  handle('cache:get', (_e, key) => cache.get(str(key, 'clé', 200)))
  handle('cache:keys', (_e, prefix) => cache.keys(str(prefix, 'préfixe', 50)))

  handle('settings:get', () => settings.get())
  handle('settings:set', (_e, patch) => {
    const previous = structuredClone(settings.get())
    const next = settings.set(obj(patch, 'réglages') as Partial<Settings>)
    hooks.applySettings(next, previous)
    hooks.broadcast('evt:settings-changed', next)
    return next
  })

  handle('sync:now', () => sync.run())
  handle('sync:status', () => sync.status())

  handle('app:openExternal', async (_e, url) => {
    const u = new URL(str(url, 'url', 4000))
    if (u.protocol !== 'https:' && u.protocol !== 'http:' && u.protocol !== 'mailto:') {
      throw new Error('Lien non autorisé')
    }
    await shell.openExternal(u.toString())
  })
  handle('app:testNotification', () => {
    sync.notify('🔔 Les alertes fonctionnent !', 'Tu seras prévenu des nouveaux devoirs, notes et messages.', 'accueil')
  })
  handle('app:version', () => app.getVersion())
  handle('app:exportCalendar', (e, o) => {
    const opts = obj(o, 'options')
    const options: CalendarExportOptions = {
      weeks: typeof opts.weeks === 'number' ? opts.weeks : 4,
      includeTests: opts.includeTests !== false,
      includeHomework: opts.includeHomework === true
    }
    return exportCalendar(winOf(e), options)
  })
  handle('app:printPdf', (e, name) => printPdf(e, str(name, 'nom', 300)))
  handle('app:saveFile', (_e, name, data, mime) => {
    if (!(data instanceof Uint8Array) || data.length > 60 * 1024 * 1024) throw new Error('Fichier invalide.')
    const safe = str(name, 'nom', 300).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'fichier'
    return platform().saveFile(safe, data, str(mime, 'type', 100))
  })
  handle('app:toggleMini', (_e, show) => hooks.toggleMini(typeof show === 'boolean' ? show : undefined))
  handle('app:closeMini', () => {
    hooks.toggleMini(false)
  })
}
