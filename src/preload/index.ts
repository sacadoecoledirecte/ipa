// Pont sécurisé entre l'interface et le processus principal : expose window.ed.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EdApi } from '../shared/types'

type Envelope = { ok: true; value: unknown } | { ok: false; error: string; code?: number }

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const r = (await ipcRenderer.invoke(channel, ...args)) as Envelope
  if (!r || !r.ok) {
    const err = new Error(r && !r.ok ? r.error : 'Erreur inconnue')
    if (r && !r.ok && r.code !== undefined) err.name = `EdError${r.code}`
    throw err
  }
  return r.value as T
}

const api: EdApi = {
  platform: 'desktop',
  auth: {
    status: () => invoke('auth:status'),
    login: (username, password, remember) => invoke('auth:login', username, password, remember),
    answer: (choice) => invoke('auth:answer', choice),
    cancel: () => invoke('auth:cancel'),
    logout: () => invoke('auth:logout')
  },
  schoolLink: {
    setKey: (v) => invoke('link:setKey', v)
  },
  apercu: {
    push: () => invoke('apercu:push')
  },
  pronote: {
    search: (query) => invoke('pronote:search', query),
    nearby: (latitude, longitude) => invoke('pronote:nearby', latitude, longitude),
    check: (url) => invoke('pronote:check', url),
    login: (req) => invoke('pronote:login', req),
    security: (answer) => invoke('pronote:security', answer),
    ent: (url, remember) => invoke('pronote:ent', url, remember)
  },
  data: {
    homework: () => invoke('data:homework'),
    homeworkDay: (date) => invoke('data:homeworkDay', date),
    setHomeworkDone: (id, done) => invoke('data:setHomeworkDone', id, done),
    timetable: (from, to) => invoke('data:timetable', from, to),
    grades: () => invoke('data:grades'),
    messages: (folder) => invoke('data:messages', folder),
    message: (id, folder) => invoke('data:message', id, folder),
    contacts: () => invoke('data:contacts'),
    sendMessage: (msg) => invoke('data:sendMessage', msg),
    schoolLife: () => invoke('data:schoolLife'),
    teacherSites: () => invoke('data:teacherSites'),
    detectTeacherSites: () => invoke('data:detectTeacherSites'),
    photo: () => invoke('data:photo'),
    download: (file, context) => invoke('data:download', file, context)
  },
  tasks: {
    list: () => invoke('tasks:list'),
    save: (task) => invoke('tasks:save', task),
    remove: (id) => invoke('tasks:remove', id)
  },
  ai: {
    status: () => invoke('ai:status'),
    setKey: (provider, key) => invoke('ai:setKey', provider, key),
    clearKey: (provider) => invoke('ai:clearKey', provider),
    prepare: (target) => invoke('ai:prepare', target),
    addFiles: (contextId) => invoke('ai:addFiles', contextId),
    source: (contextId, sourceId) => invoke('ai:source', contextId, sourceId),
    generate: (req) => invoke('ai:generate', req),
    chat: (req) => invoke('ai:chat', req),
    practice: (req) => invoke('ai:practice', req),
    cancel: (jobId) => invoke('ai:cancel', jobId),
    localStatus: () => invoke('ai:localStatus'),
    pull: (model) => invoke('ai:pull', model),
    cancelPull: (model) => invoke('ai:cancelPull', model),
    deleteModel: (model) => invoke('ai:deleteModel', model),
    list: () => invoke('ai:list'),
    remove: (id) => invoke('ai:remove', id)
  },
  cache: {
    get: (key) => invoke('cache:get', key),
    keys: (prefix) => invoke('cache:keys', prefix)
  },
  settings: {
    get: () => invoke('settings:get'),
    set: (patch) => invoke('settings:set', patch)
  },
  sync: {
    now: () => invoke('sync:now'),
    status: () => invoke('sync:status')
  },
  app: {
    openExternal: (url) => invoke('app:openExternal', url),
    testNotification: () => invoke('app:testNotification'),
    version: () => invoke('app:version'),
    exportCalendar: (options) => invoke('app:exportCalendar', options),
    toggleMini: (show) => invoke('app:toggleMini', show),
    closeMini: () => invoke('app:closeMini'),
    printPdf: (fileName) => invoke('app:printPdf', fileName),
    saveFile: (name, data, mime) => invoke('app:saveFile', name, data, mime)
  },
  cloud: {
    me: () => invoke('cloud:me'),
    setPseudo: (pseudo) => invoke('cloud:setPseudo', pseudo),
    folders: () => invoke('cloud:folders'),
    createFolder: (name) => invoke('cloud:createFolder', name),
    folder: (id) => invoke('cloud:folder', id),
    leaveFolder: (id) => invoke('cloud:leaveFolder', id),
    redeem: (code) => invoke('cloud:redeem', code),
    share: (docId, folderId) => invoke('cloud:share', docId, folderId),
    open: (id) => invoke('cloud:open', id),
    unshare: (id) => invoke('cloud:unshare', id),
    keep: (id) => invoke('cloud:keep', id)
  },
  library: {
    status: () => invoke('library:status'),
    enable: () => invoke('library:enable'),
    disable: () => invoke('library:disable'),
    sync: () => invoke('library:sync'),
    erase: () => invoke('library:erase')
  },
  drive: {
    list: (folderId) => invoke('drive:list', folderId),
    createFolder: (parentId, name) => invoke('drive:createFolder', parentId, name),
    rename: (id, name) => invoke('drive:rename', id, name),
    move: (id, parentId) => invoke('drive:move', id, parentId),
    remove: (id) => invoke('drive:remove', id),
    upload: (parentId) => invoke('drive:upload', parentId),
    file: (id) => invoke('drive:file', id),
    addRevision: (parentId, docId) => invoke('drive:addRevision', parentId, docId),
    revision: (id) => invoke('drive:revision', id),
    keep: (id) => invoke('drive:keep', id),
    share: (id) => invoke('drive:share', id),
    unshare: (id) => invoke('drive:unshare', id),
    join: (code) => invoke('drive:join', code),
    leave: (id) => invoke('drive:leave', id),
    setPseudo: (pseudo) => invoke('drive:setPseudo', pseudo)
  },
  on(event: string, cb: (payload: unknown) => void): () => void {
    const channel = `evt:${event}`
    const listener = (_e: IpcRendererEvent, payload: unknown): void => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => {
      ipcRenderer.removeListener(channel, listener)
    }
  }
} as EdApi

contextBridge.exposeInMainWorld('ed', api)
