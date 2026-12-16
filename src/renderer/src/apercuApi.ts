// Aperçu EcoleDirecte (site, /apercu) : l'interface habituelle de l'appli, remplie avec la copie de la dernière
// synchro qu'un autre appareil de l'élève a envoyée (shared/apercu.ts), déchiffrée ici (portal/apercu.ts).
// Pour l'iPhone et les navigateurs sans l'extension, où EcoleDirecte refuse la connexion.
//
// Tout se lit, rien ne se modifie : pas de case « fait », pas de messages, pas de fichiers joints (seulement leurs
// noms), pas de tâches ni de révisions. EcoleDirecte n'est jamais appelé d'ici. « Synchroniser » relit la copie.

import { DEFAULT_SETTINGS } from '../../core/store'
import { APERCU_SOURCE_LABEL, type Apercu } from '../../shared/apercu'
import { setSubjectHueOverrides } from '../../shared/subjects'
import {
  CacheKeys,
  type AiStatus,
  type AuthStatus,
  type DayEntry,
  type EdApi,
  type Fetched,
  type Lesson,
  type Settings,
  type SyncStatus
} from '../../shared/types'
import { APERCU_SETTINGS_KEY as SETTINGS_KEY, loadApercu, setApercuFailure } from './portal/apercu'

type Local = Pick<Settings, 'theme' | 'subjectHues'>

function readLocal(): Partial<Local> {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Local>
    return {
      ...(v.theme === 'light' || v.theme === 'dark' || v.theme === 'system' ? { theme: v.theme } : {}),
      ...(v.subjectHues && typeof v.subjectHues === 'object' ? { subjectHues: v.subjectHues } : {})
    }
  } catch {
    return {}
  }
}

/** L'API de l'appli sur la copie ; null si elle ne peut pas être lue (pas connecté, coupé, pas de copie…). */
export async function createApercuApi(): Promise<EdApi | null> {
  const first = await loadApercu()
  if (!first.ok) {
    // Le portail l'explique à /apercu (pas connecté, aperçu coupé, pas encore de copie…).
    setApercuFailure(first)
    return null
  }
  let apercu: Apercu = first.apercu
  const listeners = new Map<string, Set<(p: unknown) => void>>()
  const emit = (event: string, payload: unknown): void => listeners.get(event)?.forEach((cb) => cb(payload))
  const from = (): string => APERCU_SOURCE_LABEL[apercu.source] ?? 'ton ordinateur'
  const readOnly = { at: apercu.at, from: from() }
  const refused = (): Promise<never> => Promise.reject(new Error(`Aperçu en lecture seule : fais-le dans Sacado sur ${from()}.`))
  const fetched = <T>(data: T, extra: Partial<Fetched<T>> = {}): Fetched<T> => ({ data, updatedAt: apercu.at, stale: false, ...extra })
  const missing = (what: string): Promise<never> => Promise.reject(new Error(`${what} : pas dans la copie envoyée par ${from()}.`))

  const settings = (): Settings => {
    const local = readLocal()
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      theme: local.theme ?? 'system',
      subjectHues: { ...apercu.couleurs, ...(local.subjectHues ?? {}) }
    }
  }

  /** Cours de la copie entre deux dates ; hors des deux semaines copiées : vide, avec l'explication. */
  const lessons = (fromDay: string, to: string): Fetched<Lesson[]> | null => {
    const edt = apercu.edt
    if (!edt) return null
    const list = edt.cours.filter((l) => l.start.slice(0, 10) >= fromDay && l.start.slice(0, 10) <= to)
    if (to < edt.du || fromDay > edt.au) {
      // Sans date : la page affiche l'explication au lieu de « Hors-ligne ».
      return fetched(list, { stale: true, updatedAt: 0, error: 'Pas dans la copie : seules cette semaine et la suivante sont copiées.' })
    }
    return fetched(list)
  }

  /** Jour sans contenu copié (au-delà de 3 semaines, ou pas encore relu) : les devoirs de la liste, sans leur texte. */
  const day = (date: string): DayEntry[] =>
    apercu.jours[date] ??
    (apercu.devoirs ?? [])
      .filter((h) => h.date === date)
      .map((h) => ({
        date,
        subject: h.subject,
        subjectCode: h.subjectCode,
        teacher: '',
        isTest: h.isTest,
        homework: {
          id: h.id,
          html: `<p><em>Le texte de ce devoir n’est pas encore dans la copie : il y sera après une synchro de ${from()} dans les jours qui précèdent.</em></p>`,
          givenOn: h.givenOn,
          done: h.done,
          onlineSubmission: h.onlineSubmission,
          attachments: []
        }
      }))

  const cached = (key: string): Fetched<unknown> | null => {
    if (key === CacheKeys.homework) return apercu.devoirs ? fetched(apercu.devoirs) : null
    if (key === CacheKeys.grades) return apercu.notes ? fetched(apercu.notes) : null
    if (key === CacheKeys.schoolLife) return apercu.vieScolaire ? fetched(apercu.vieScolaire) : null
    if (key === CacheKeys.teacherSite) return fetched([])
    if (key.startsWith('day:')) return apercu.jours[key.slice(4)] ? fetched(apercu.jours[key.slice(4)]) : null
    const edt = /^edt:(\d{4}-\d\d-\d\d):(\d{4}-\d\d-\d\d)$/.exec(key)
    if (edt) return lessons(edt[1]!, edt[2]!)
    return null
  }

  const status = (): SyncStatus => ({ running: false, lastSync: apercu.at })
  /** Seuls les modules copiés : ni messagerie ni le reste (vide = tous ouverts par l'établissement). */
  const COPIED = ['CAHIER_DE_TEXTES', 'EDT', 'NOTES', 'VIE_SCOLAIRE']
  const authStatus = (): AuthStatus => {
    const open = apercu.compte.modules?.length ? apercu.compte.modules : COPIED
    return { state: 'logged-in', account: { ...apercu.compte, modules: COPIED.filter((m) => open.includes(m)) } }
  }

  /** « Synchroniser » : relit la copie (un autre appareil a pu en envoyer une plus récente). */
  async function reload(): Promise<SyncStatus> {
    emit('sync-updated', { ...status(), running: true })
    const r = await loadApercu()
    if (r.ok) {
      apercu = r.apercu
      readOnly.at = apercu.at
      readOnly.from = from()
      setSubjectHueOverrides(settings().subjectHues)
      emit('sync-updated', status())
      return status()
    }
    const lastError =
      !r.ok && r.reason === 'network' ? 'Pas de connexion à internet' : 'Copie indisponible : ouvre « Mon compte » → EcoleDirecte · Pronote'
    const st = { ...status(), lastError }
    emit('sync-updated', st)
    return st
  }

  const ai: AiStatus = {
    provider: 'local',
    configured: false,
    model: DEFAULT_SETTINGS.ai.model,
    geminiModel: DEFAULT_SETTINGS.ai.geminiModel,
    localModel: DEFAULT_SETTINGS.ai.localModel,
    keys: { claude: false, gemini: false }
  }

  return {
    platform: 'web',
    readOnly,
    auth: {
      status: async () => authStatus(),
      login: async () => authStatus(),
      answer: async () => authStatus(),
      cancel: async () => authStatus(),
      // Quitter l'aperçu : retour aux fiches de révision (rien n'est gardé sur l'appareil, à part la clé du compte).
      logout: async () => {
        location.assign('/')
        return authStatus()
      }
    },
    pronote: {
      search: async () => [],
      nearby: async () => [],
      check: refused,
      login: refused,
      security: refused
    },
    data: {
      homework: async () => (apercu.devoirs ? fetched(apercu.devoirs) : missing('Les devoirs')),
      homeworkDay: async (date) => fetched(day(date)),
      setHomeworkDone: refused,
      timetable: async (fromDay, to) => lessons(fromDay, to) ?? missing('L’emploi du temps'),
      grades: async () => (apercu.notes ? fetched(apercu.notes) : missing('Les notes')),
      messages: async () => fetched([]),
      message: refused,
      contacts: async () => [],
      sendMessage: refused,
      schoolLife: async () => (apercu.vieScolaire ? fetched(apercu.vieScolaire) : missing('La vie scolaire')),
      teacherSites: async () => fetched([]),
      detectTeacherSites: refused,
      photo: async () => null,
      download: async (file) => {
        if (file.link && file.url) {
          window.open(new URL(file.url).toString(), '_blank', 'noopener')
          return file.name
        }
        throw new Error(`Les fichiers joints ne sont pas copiés : ouvre « ${file.name} » dans Sacado sur ${from()}.`)
      }
    },
    tasks: { list: async () => [], save: refused, remove: refused },
    ai: {
      status: async () => ai,
      setKey: refused,
      clearKey: refused,
      prepare: refused,
      addFiles: refused,
      source: refused,
      generate: refused,
      chat: refused,
      practice: refused,
      cancel: async () => undefined,
      localStatus: async () => ({ running: false, models: [] }),
      pull: refused,
      cancelPull: async () => undefined,
      deleteModel: refused,
      list: async () => [],
      remove: refused
    },
    cloud: {
      me: async () => null,
      setPseudo: refused,
      folders: async () => [],
      createFolder: refused,
      folder: refused,
      leaveFolder: refused,
      redeem: refused,
      share: refused,
      open: refused,
      unshare: refused,
      keep: refused
    },
    library: {
      status: async () => ({ enabled: false, syncing: false, count: 0 }),
      enable: refused,
      disable: refused,
      sync: refused,
      erase: refused
    },
    drive: {
      list: refused,
      createFolder: refused,
      rename: refused,
      move: refused,
      remove: refused,
      upload: refused,
      file: refused,
      addRevision: refused,
      revision: refused,
      keep: refused,
      share: refused,
      unshare: refused,
      join: refused,
      leave: refused,
      setPseudo: refused
    },
    cache: {
      get: async <T>(key: string) => cached(key) as Fetched<T> | null,
      keys: async (prefix: string) => {
        const all = [
          ...Object.keys(apercu.jours).map((d) => CacheKeys.day(d)),
          ...(apercu.edt ? [CacheKeys.timetable(apercu.edt.du, apercu.edt.au)] : [])
        ]
        return all.filter((k) => k.startsWith(prefix))
      }
    },
    settings: {
      get: async () => settings(),
      set: async (patch) => {
        const local = readLocal()
        const next: Partial<Local> = {
          ...local,
          ...(patch.theme ? { theme: patch.theme } : {}),
          ...(patch.subjectHues ? { subjectHues: patch.subjectHues } : {})
        }
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
        } catch {
          /* stockage indisponible : réglage gardé jusqu'à la fermeture */
        }
        const s = settings()
        emit('settings-changed', s)
        return s
      }
    },
    sync: { now: reload, status: async () => status() },
    app: {
      openExternal: async (raw) => {
        const u = new URL(raw)
        if (u.protocol !== 'https:' && u.protocol !== 'http:' && u.protocol !== 'mailto:') throw new Error('Lien non autorisé')
        window.open(u.toString(), '_blank', 'noopener')
      },
      testNotification: refused,
      version: async () => __APP_VERSION__,
      exportCalendar: refused,
      toggleMini: async () => false,
      closeMini: async () => undefined,
      printPdf: async () => {
        window.print()
        return null
      },
      saveFile: async (name, bytes, mime) => {
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime || 'application/octet-stream' }))
        const a = document.createElement('a')
        a.href = url
        a.download = name
        a.rel = 'noopener'
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
        return name
      }
    },
    on(event: string, cb: (p: never) => void) {
      const set = listeners.get(event) ?? new Set()
      set.add(cb as (p: unknown) => void)
      listeners.set(event, set)
      return () => set.delete(cb as (p: unknown) => void)
    }
  } as EdApi
}
