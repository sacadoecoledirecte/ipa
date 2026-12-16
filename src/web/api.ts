// window.ed pour le site web et l'appli mobile : la même API que dans l'appli Windows,
// mais le cœur (src/core) tourne directement dans la page au lieu du processus principal.

import { ai, setAiEmitter } from '../core/ai'
import { buildCalendar } from '../core/calendar'
import { cloud } from '../core/cloud'
import { drive } from '../core/drive'
import { library } from '../core/library'
import { data } from '../core/data'
import { EdError } from '../core/ed/client'
import { cancelPull, isValidModelName, ollamaDelete, ollamaPull, ollamaStatus } from '../core/ollama'
import { setPlatform } from '../core/platform'
import { checkInstance, nearbySchools, searchSchools } from '../core/pronote/search'
import { session } from '../core/session'
import { cache, initStore, settings, tasks } from '../core/store'
import { sync } from '../core/sync'
import { downloadSiteFile } from '../core/teacherSite'
import { Emitter, utf8 } from '../core/util'
import type {
  AiStreamEvent,
  AuthStatus,
  EdApi,
  Page,
  PersonalTask,
  PullProgress,
  Settings,
  SyncStatus
} from '../shared/types'
import { pushApercu, startApercu } from './apercu'
import { pullSchoolLink, watchSchoolLink } from './schoolLink'
import { createWebPlatform, handleNotificationClick, pickFiles, requestNotifications } from './platform'

type Events = {
  'auth-changed': AuthStatus
  'sync-updated': SyncStatus
  navigate: { page: Page; params?: Record<string, string> }
  'ai-stream': AiStreamEvent
  'ai-pull': PullProgress
  'settings-changed': Settings
  'data-changed': 'tasks' | 'revisions' | 'keys'
}

/** Les pages reçoivent des copies, comme à travers l'IPC d'Electron (le cache n'est jamais modifié par erreur). */
function copy<T>(v: T): T {
  return v === undefined ? v : structuredClone(v)
}

/** Erreurs au même format que dans l'appli Windows (nom « EdError<code> »). */
async function wrap<T>(fn: () => T | Promise<T>): Promise<T> {
  try {
    return copy(await fn())
  } catch (e) {
    const err = new Error(e instanceof Error ? e.message : String(e))
    if (e instanceof EdError) err.name = `EdError${e.code}`
    throw err
  }
}

function applyTheme(s: Settings): void {
  const root = document.documentElement
  if (s.theme === 'system') delete root.dataset.theme
  else root.dataset.theme = s.theme
}

export async function createWebApi(): Promise<EdApi> {
  const platform = createWebPlatform()
  setPlatform(platform)
  await initStore()
  applyTheme(settings.get())

  const events = new Emitter<Events>()
  session.on('changed', (s) => events.emit('auth-changed', copy(s)))
  sync.on('updated', (s) => events.emit('sync-updated', copy(s)))
  sync.on('navigate', (t) => events.emit('navigate', t))
  // Sacado Cloud : révisions ou tâches reçues d'un autre appareil → l'interface se met à jour.
  library.onChanged((what) => events.emit('data-changed', what))
  setAiEmitter((e) => events.emit('ai-stream', e))

  // Site : la connexion à l'école suit le compte Sacado (reprise ici si un autre appareil l'a changée).
  await pullSchoolLink().catch(() => undefined)
  watchSchoolLink()
  // Aperçu EcoleDirecte pour les autres appareils (iPhone…), si l'élève l'a activé : après chaque synchro.
  startApercu()

  // Connexion automatique en arrière-plan : l'interface affiche l'écran de chargement en attendant.
  void session
    .restore()
    .catch(() => undefined)
    .finally(() => sync.start())

  // Appli Android : demander une fois l'autorisation d'afficher les alertes, dès la connexion.
  if (platform.kind === 'android' || platform.kind === 'ios') {
    const ASKED = 'sacado:notifications-asked'
    session.on('changed', (s) => {
      if (s.state !== 'logged-in') return
      try {
        if (localStorage.getItem(ASKED)) return
        localStorage.setItem(ASKED, '1')
      } catch {
        return
      }
      void requestNotifications().catch(() => undefined)
    })
  }

  // Appli rouverte ou onglet de nouveau visible : synchroniser si besoin.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync.wake(1_500)
    else cache.flush()
  })
  window.addEventListener('pagehide', () => cache.flush())
  navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data as { type?: string; tag?: string } | null
    if (msg?.type === 'notification-click' && msg.tag) handleNotificationClick(msg.tag)
  })

  const broadcastSettings = (s: Settings): Settings => {
    applyTheme(s)
    events.emit('settings-changed', copy(s))
    return s
  }

  const api: EdApi = {
    platform: platform.kind,
    apercu: {
      push: () => wrap(() => pushApercu(true))
    },
    auth: {
      status: () => wrap(() => session.status()),
      login: (username, password, remember) => wrap(() => session.login(username, password, remember)),
      answer: (choice) => wrap(() => session.answer(choice)),
      cancel: () => wrap(() => session.cancel()),
      logout: () => wrap(() => session.logout())
    },
    pronote: {
      search: (query) => wrap(() => searchSchools(query)),
      nearby: (latitude, longitude) => wrap(() => nearbySchools(latitude, longitude)),
      check: (url) => wrap(() => checkInstance(url)),
      login: (req) => wrap(() => session.pronoteLogin(req)),
      security: (answer) => wrap(() => session.pronoteSecurity(answer))
      // Pas de fenêtre ENT dans un navigateur : le QR code marche avec tous les ENT.
    },
    data: {
      homework: () => wrap(() => data.homework()),
      homeworkDay: (date) => wrap(() => data.homeworkDay(date)),
      setHomeworkDone: (id, done) => wrap(() => data.setHomeworkDone(id, done)),
      timetable: (from, to) => wrap(() => data.timetable(from, to)),
      grades: () => wrap(() => data.grades()),
      messages: (folder) => wrap(() => data.messages(folder)),
      message: (id, folder) => wrap(() => data.message(id, folder)),
      contacts: () => wrap(() => data.contacts()),
      sendMessage: (msg) => wrap(() => data.sendMessage(msg)),
      schoolLife: () => wrap(() => data.schoolLife()),
      teacherSites: () => wrap(() => data.teacherSites()),
      detectTeacherSites: () => wrap(() => data.detectTeacherSites()),
      photo: () => wrap(() => data.photo()),
      download: (file, context) => wrap(() => data.download(file, context)),
      openSiteFile: (url) => wrap(() => downloadSiteFile(url))
    },
    tasks: {
      list: () => wrap(() => tasks.list()),
      save: (task: PersonalTask) =>
        wrap(() => {
          if (!task.title.trim()) throw new Error('La tâche n’a pas de titre.')
          const list = tasks.save({ ...task, title: task.title.trim() })
          events.emit('data-changed', 'tasks')
          return list
        }),
      remove: (id) =>
        wrap(() => {
          const list = tasks.remove(id)
          events.emit('data-changed', 'tasks')
          return list
        })
    },
    ai: {
      status: () => wrap(() => ai.status()),
      setKey: (provider, key) => wrap(() => ai.setKey(provider, key)),
      clearKey: (provider) => wrap(() => ai.clearKey(provider)),
      prepare: (target) => wrap(() => ai.prepare({ ...target, topic: target.topic.trim() || target.subject })),
      // La fenêtre de choix doit s'ouvrir tout de suite, dans le clic de l'élève.
      addFiles: (contextId) => {
        const picked = pickFiles()
        return wrap(async () => ai.addFiles(contextId, await picked))
      },
      source: (contextId, sourceId) => wrap(() => ai.source(contextId, sourceId)),
      generate: (req) =>
        wrap(async () => {
          const doc = await ai.generate(req)
          events.emit('data-changed', 'revisions')
          return doc
        }),
      chat: (req) => wrap(() => ai.chat(req)),
      practice: (req) =>
        wrap(async () => {
          const doc = await ai.practice(req)
          events.emit('data-changed', 'revisions')
          return doc
        }),
      cancel: (jobId) => wrap(() => ai.cancel(jobId)),
      localStatus: () => wrap(() => ollamaStatus()),
      pull: (model) =>
        wrap(() => {
          if (!isValidModelName(model)) throw new Error('Nom de modèle invalide.')
          void ollamaPull(model, (p) => events.emit('ai-pull', p)).catch(() => undefined)
        }),
      cancelPull: (model) => wrap(() => cancelPull(model)),
      deleteModel: (model) =>
        wrap(async () => {
          await ollamaDelete(model)
          return ollamaStatus()
        }),
      list: () => wrap(() => ai.list()),
      remove: (id) =>
        wrap(() => {
          const list = ai.remove(id)
          events.emit('data-changed', 'revisions')
          return list
        })
    },
    cache: {
      get: <T>(key: string) => wrap(() => cache.get<T>(key)),
      keys: (prefix) => wrap(() => cache.keys(prefix))
    },
    settings: {
      get: () => wrap(() => settings.get()),
      set: (patch) =>
        wrap(() => {
          const previous = settings.get()
          const next = settings.set(patch)
          if (next.syncMinutes !== previous.syncMinutes && session.isLoggedIn() && !sync.status().running) sync.schedule()
          return broadcastSettings(next)
        })
    },
    sync: {
      now: () => wrap(() => sync.run()),
      status: () => wrap(() => sync.status())
    },
    app: {
      openExternal: (url) => wrap(() => openExternal(url)),
      testNotification: () =>
        wrap(async () => {
          if (!(await requestNotifications())) {
            throw new Error('Les notifications sont bloquées : autorise-les dans les réglages du navigateur ou du téléphone.')
          }
          sync.notify('🔔 Les alertes fonctionnent !', 'Tu seras prévenu des nouveaux devoirs, notes et messages quand Sacado est ouvert.', 'accueil')
        }),
      version: () => wrap(() => __APP_VERSION__),
      exportCalendar: (options) =>
        wrap(async () => {
          const ics = await buildCalendar(options)
          return platform.saveFile('emploi-du-temps.ics', utf8(ics), 'text/calendar')
        }),
      // La mini-fenêtre n'existe que dans l'appli Windows.
      toggleMini: () => wrap(() => false),
      closeMini: () => wrap(() => undefined),
      printPdf: (fileName) => wrap(() => printPdf(fileName)),
      saveFile: (name, data, mime) => wrap(() => platform.saveFile(name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'fichier', data, mime))
    },
    cloud: {
      me: () => wrap(() => cloud.me()),
      setPseudo: (pseudo) => wrap(() => cloud.setPseudo(pseudo)),
      folders: () => wrap(() => cloud.folders()),
      createFolder: (name) => wrap(() => cloud.createFolder(name)),
      folder: (id) => wrap(() => cloud.folder(id)),
      leaveFolder: (id) => wrap(() => cloud.leaveFolder(id)),
      redeem: (code) => wrap(() => cloud.redeem(code)),
      share: (docId, folderId) =>
        wrap(async () => {
          try {
            return await cloud.share(docId, folderId)
          } finally {
            events.emit('data-changed', 'revisions')
          }
        }),
      open: (id) => wrap(() => cloud.open(id)),
      unshare: (id) =>
        wrap(async () => {
          await cloud.unshare(id)
          events.emit('data-changed', 'revisions')
        }),
      keep: (id) =>
        wrap(async () => {
          const doc = await cloud.keep(id)
          events.emit('data-changed', 'revisions')
          return doc
        })
    },
    library: {
      status: () => wrap(() => library.status()),
      enable: () => wrap(() => library.enable()),
      disable: () => wrap(() => library.disable()),
      sync: () => wrap(() => library.sync()),
      erase: () => wrap(() => library.erase())
    },
    drive: {
      list: (folderId) => wrap(() => drive.list(folderId)),
      createFolder: (parentId, name) => wrap(() => drive.createFolder(parentId, name)),
      rename: (id, name) => wrap(() => drive.rename(id, name)),
      move: (id, parentId) => wrap(() => drive.move(id, parentId)),
      remove: (id) => wrap(() => drive.remove(id)),
      // La fenêtre de choix doit s'ouvrir tout de suite, dans le clic de l'élève.
      upload: (parentId) => {
        const picked = pickFiles('*/*', 20)
        return wrap(async () => drive.upload(parentId, await picked))
      },
      file: (id) => wrap(() => drive.file(id)),
      addRevision: (parentId, docId) => wrap(() => drive.addRevision(parentId, docId)),
      revision: (id) => wrap(() => drive.revision(id)),
      keep: (id) =>
        wrap(async () => {
          const doc = await drive.keep(id)
          events.emit('data-changed', 'revisions')
          return doc
        }),
      share: (id) => wrap(() => drive.share(id)),
      unshare: (id) => wrap(() => drive.unshare(id)),
      join: (code) => wrap(() => drive.join(code)),
      leave: (id) => wrap(() => drive.leave(id)),
      setPseudo: (pseudo) => wrap(() => drive.setPseudo(pseudo))
    },
    on(event: string, cb: (payload: never) => void): () => void {
      return events.on(event as keyof Events, cb as (payload: Events[keyof Events]) => void)
    }
  } as EdApi
  return api
}

/**
 * Fiche affichée → PDF : fenêtre d'impression du téléphone (Android) ou du navigateur, avec
 * « Enregistrer en PDF ». Le titre de la page sert de nom de fichier proposé.
 */
async function printPdf(fileName: string): Promise<null> {
  await document.fonts?.ready
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  // Plugin natif d'impression : Android seulement (sur iPhone, les fiches passent par le PDF enregistré).
  if (Capacitor.getPlatform() === 'android') {
    const SacadoPrint = registerPlugin<{ print(o: { name: string }): Promise<void> }>('SacadoPrint')
    await SacadoPrint.print({ name: fileName })
    return null
  }
  const title = document.title
  document.title = fileName
  try {
    window.print()
  } finally {
    setTimeout(() => {
      document.title = title
    }, 1_000)
  }
  return null
}

async function openExternal(raw: string): Promise<void> {
  const u = new URL(raw)
  if (u.protocol !== 'https:' && u.protocol !== 'http:' && u.protocol !== 'mailto:') throw new Error('Lien non autorisé')
  const { Capacitor } = await import('@capacitor/core')
  if (Capacitor.isNativePlatform() && u.protocol !== 'mailto:') {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url: u.toString() })
    return
  }
  window.open(u.toString(), '_blank', 'noopener')
}
