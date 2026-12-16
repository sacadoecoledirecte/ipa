import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { setSubjectHueOverrides } from '../../shared/subjects'
import { CacheKeys, type Account, type AuthStatus, type Page, type Settings } from '../../shared/types'
import logo from './assets/logo.png'
import { CommandPalette } from './components/CommandPalette'
import { InstallBanner } from './components/InstallBanner'
import { MiniWidget } from './components/MiniWidget'
import { MobileTabBar, MobileTopBar } from './components/MobileNav'
import { ReadOnlyBar } from './components/ReadOnlyBar'
import { SectionTabs, Sidebar } from './components/Sidebar'
import { ToastProvider } from './components/Toasts'
import { Spinner } from './components/ui'
import { AppContext, type AppContextValue } from './lib/context'
import { api, warmResources } from './lib/hooks'
import { pageUrl, readLocation } from './lib/routes'
import { clearNotes, refreshNotes, RETOUR_KEY } from './portal/notes'
import { portalEnabled } from './portal/site'
import { setSchool } from './portal/store'
import { NavContext, useNavValue } from './lib/sections'
import { CloudPage } from './pages/Cloud'
import { Dashboard } from './pages/Dashboard'
import { Grades } from './pages/Grades'
import { Homework } from './pages/Homework'
import { Login } from './pages/Login'
import { Messages } from './pages/Messages'
import { Revisions } from './pages/Revisions'
import { SchoolLife } from './pages/SchoolLife'
import { Settings as SettingsPage } from './pages/Settings'
import { TeacherSite } from './pages/TeacherSite'
import { Timetable } from './pages/Timetable'

const isMini = location.hash === '#mini'

/** Thème choisi dans les réglages (« système » = celui de l'appareil). */
function applyTheme(theme: Settings['theme']): void {
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  // Couleur de la barre d'état du téléphone / de l'onglet : celle du fond de l'appli.
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = bg || (dark ? '#14120f' : '#f3eee7')
    meta.removeAttribute('media')
  }
  if (__WEB__ && (api().platform === 'android' || api().platform === 'ios')) {
    void import('@capacitor/core').then(({ SystemBars, SystemBarsStyle }) =>
      SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined)
    )
  }
}

/** Réglages partagés (couleurs des matières notamment), tenus à jour entre fenêtres. */
function useSettings(): Settings | null {
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => {
    const apply = (s: Settings): void => {
      setSubjectHueOverrides(s.subjectHues ?? {})
      applyTheme(s.theme)
      setSettings(s)
    }
    void api().settings.get().then(apply)
    return api().on('settings-changed', apply)
  }, [])
  // Thème « système » : suivre l'appareil quand il passe en sombre.
  useEffect(() => {
    if (settings?.theme !== 'system') return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => applyTheme('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [settings?.theme])
  return settings
}

export default function App(): ReactNode {
  const [auth, setAuth] = useState<AuthStatus>({ state: 'loading' })
  const settings = useSettings()

  useEffect(() => {
    void api().auth.status().then(setAuth)
    return api().on('auth-changed', setAuth)
  }, [])

  // Le portail de révision (site) affiche « Mon école » quand l'élève est connecté sur cet appareil.
  // Il y lit aussi un résumé des notes et du cahier de textes (gardé sur l'appareil) pour ses conseils
  // de révision ; si l'élève est venu du portail pour relier son école, on l'y ramène ensuite.
  useEffect(() => {
    // Aperçu EcoleDirecte (copie en lecture seule) : l'école n'est pas reliée sur cet appareil.
    if (api().readOnly) return
    if (auth.state === 'logged-in') {
      const provider = auth.account.provider === 'pronote' ? 'pronote' : 'ed'
      setSchool(provider)
      if (!portalEnabled()) return
      const retour = sessionStorage.getItem(RETOUR_KEY)
      void refreshNotes(api().data, provider, !!retour).then(() => {
        if (!retour) return
        sessionStorage.removeItem(RETOUR_KEY)
        location.assign(retour)
      })
    } else if (auth.state === 'logged-out') {
      setSchool(null)
      clearNotes()
      // Site : on relie son école depuis « Mon compte » du portail, pas depuis un écran à part.
      if (portalEnabled()) location.replace('/compte/ecole')
    }
  }, [auth])
  const toAccount = portalEnabled() && auth.state === 'logged-out'

  if (isMini) return <MiniWidget auth={auth} key={JSON.stringify(settings?.subjectHues ?? {})} />

  return (
    <ToastProvider>
      {auth.state === 'loading' || toAccount ? (
        <div className="splash drag">
          <img src={logo} alt="" width={64} height={64} />
          <Spinner size={22} />
        </div>
      ) : auth.state === 'logged-in' ? (
        <Shell account={auth.account} settings={settings} />
      ) : (
        <Login status={auth} onStatus={setAuth} />
      )}
      {/* Site web : proposer l'appli Windows / Android, ou l'ajout à l'écran d'accueil sur iPhone.
          Sur l'écran de connexion, le bandeau est placé sous le formulaire (voir Login) pour ne rien cacher. */}
      {api().platform === 'web' && auth.state === 'logged-in' && <InstallBanner aboveTabs />}
    </ToastProvider>
  )
}

interface HistoryState {
  sacado: true
  page: Page
  params: Record<string, string>
  /** Page d'où l'on vient (pour le bouton « ← Retour » des sous-pages). */
  prev?: { page: Page; params: Record<string, string> }
}

const sameParams = (a: Record<string, string> = {}, b: Record<string, string> = {}): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v)

/** Ordre des pages (comme les onglets) : la nouvelle page arrive de la droite en avançant, de la gauche en reculant. */
const PAGE_ORDER: Record<Page, number> = {
  accueil: 0,
  devoirs: 1,
  site: 1.1,
  revisions: 1.2,
  edt: 2,
  notes: 3,
  viescolaire: 3.1,
  messages: 4,
  cloud: 4.5,
  parametres: 5
}

/**
 * Transition possible : View Transitions disponibles et mouvement non réduit dans le système.
 * Elle reste légère : seul le contenu de la page fond et glisse un peu, la pastille de l'onglet actif
 * se déplace ; pas de flou ni de déformation (coûteux sur téléphone).
 */
function canAnimate(): boolean {
  return typeof document.startViewTransition === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Données des pages principales lues dès l'ouverture : chaque page s'affiche remplie du premier coup. */
const WARM_KEYS = [CacheKeys.homework, CacheKeys.grades, CacheKeys.messages('received'), CacheKeys.schoolLife, CacheKeys.teacherSite]

function Shell({ account, settings }: { account: Account; settings: Settings | null }): ReactNode {
  const [initial] = useState(readLocation)
  const [page, setPage] = useState<Page>(initial.page)
  const [params, setParams] = useState<Record<string, string>>(initial.params)
  const [photo, setPhoto] = useState<string | null>(null)
  const [palette, setPalette] = useState(false)
  const closePalette = useCallback(() => setPalette(false), [])
  const pageRef = useRef(page)
  pageRef.current = page
  const paramsRef = useRef(params)
  paramsRef.current = params
  const transitionRef = useRef(0)

  useEffect(() => {
    void api().data.photo().then(setPhoto).catch(() => undefined)
    void warmResources(WARM_KEYS)
  }, [account.id])

  useEffect(() => {
    const root = document.documentElement
    if (canAnimate()) root.dataset.vt = '1'
    return () => {
      delete root.dataset.vt
    }
  }, [])

  /** Affiche une page, avec une courte transition quand le navigateur le permet. */
  const show = useCallback((p: Page, prm: Record<string, string>, back = false) => {
    const update = (): void => {
      flushSync(() => {
        setPage(p)
        setParams(prm)
      })
      document.querySelector('.main')?.scrollTo({ top: 0, behavior: 'instant' })
    }
    if (!canAnimate() || document.visibilityState !== 'visible') {
      update()
      return
    }
    const root = document.documentElement
    const id = ++transitionRef.current
    // Revenir en arrière : vers une page plus à gauche dans les onglets, ou remonter d'un niveau (Paramètres › Alertes → Paramètres).
    const up = p === pageRef.current && Object.keys(prm).length < Object.keys(paramsRef.current).length
    root.dataset.navDir = back || up || PAGE_ORDER[p] < PAGE_ORDER[pageRef.current] ? 'back' : 'forward'
    root.dataset.vtRunning = '1'
    const transition = document.startViewTransition(update)
    // Deux clics rapides : la première transition est abandonnée (normal, pas une erreur).
    transition.ready.catch(() => undefined)
    void transition.finished
      .catch(() => undefined)
      .finally(() => {
        if (id !== transitionRef.current) return
        delete root.dataset.vtRunning
        delete root.dataset.navDir
      })
  }, [])

  // Chaque page entre dans l'historique et dans l'adresse : le bouton « retour » revient à la précédente,
  // et recharger la page reste sur la même page.
  const go = useCallback(
    (p: Page, prm: Record<string, string>, backwards: boolean) => {
      const state: HistoryState = { sacado: true, page: p, params: prm, prev: { page: pageRef.current, params: paramsRef.current } }
      try {
        history.pushState(state, '', pageUrl(p, prm))
      } catch {
        /* historique indisponible */
      }
      show(p, prm, backwards)
    },
    [show]
  )
  const navigate = useCallback((p: Page, prm: Record<string, string> = {}) => go(p, prm, false), [go])
  const back = useCallback(
    (p: Page, prm: Record<string, string> = {}) => {
      const s = history.state as HistoryState | null
      if (s?.sacado && s.prev && s.prev.page === p && sameParams(s.prev.params, prm)) history.back()
      else go(p, prm, true)
    },
    [go]
  )

  useEffect(() => {
    try {
      history.replaceState({ sacado: true, page: pageRef.current, params: paramsRef.current } satisfies HistoryState, '')
    } catch {
      /* idem */
    }
    const onPop = (e: PopStateEvent): void => {
      const s = e.state as HistoryState | null
      if (s?.sacado) show(s.page, s.params ?? {}, true)
      else {
        // Adresse tapée ou modifiée à la main (le « # » de l'appli Windows).
        const at = readLocation()
        show(at.page, at.params, true)
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [show])

  useEffect(() => api().on('navigate', (t) => navigate(t.page, t.params ?? {})), [navigate])

  // Bouton « retour » d'Android : fermer ce qui est ouvert, sinon page précédente, sinon réduire l'appli.
  useEffect(() => {
    if (!__WEB__ || api().platform !== 'android') return
    let remove: (() => void) | null = null
    let cancelled = false
    void import('@capacitor/app').then(async ({ App: NativeApp }) => {
      const handle = await NativeApp.addListener('backButton', ({ canGoBack }) => {
        const ev = new Event('sacado-back', { cancelable: true })
        window.dispatchEvent(ev)
        if (ev.defaultPrevented) return
        if (pageRef.current !== 'accueil' && canGoBack) history.back()
        else if (pageRef.current !== 'accueil') navigate('accueil')
        // Depuis l'accueil de l'école : retour aux fiches de révision (l'appli s'ouvre dessus).
        else if (portalEnabled()) location.assign('/')
        else void NativeApp.minimizeApp()
      })
      if (cancelled) void handle.remove()
      else remove = () => void handle.remove()
    })
    return () => {
      cancelled = true
      remove?.()
    }
  }, [navigate])

  // Ctrl+K (ou Cmd+K) : recherche globale.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const ctx = useMemo<AppContextValue>(
    () => ({
      account,
      photo,
      page,
      params,
      navigate,
      back,
      settings,
      openPalette: () => setPalette(true),
      hasModule: (code) => account.modules.length === 0 || account.modules.includes(code)
    }),
    [account, photo, page, params, navigate, back, settings]
  )

  return (
    <AppContext.Provider value={ctx}>
      <Layout page={page} params={params} settings={settings} />
      {palette && <CommandPalette onClose={closePalette} />}
    </AppContext.Provider>
  )
}

/** Barre latérale (ou barres du téléphone), onglets de l'espace, puis la page. */
function Layout({ page, params, settings }: { page: Page; params: Record<string, string>; settings: Settings | null }): ReactNode {
  const nav = useNavValue()
  // Changer une couleur de matière redessine toute l'interface.
  const colorsKey = JSON.stringify(settings?.subjectHues ?? {})

  return (
    <NavContext.Provider value={nav}>
      <div className="app" key={colorsKey}>
        <Sidebar />
        <main className="main">
          <div className="titlebar drag" />
          <MobileTopBar />
          <ReadOnlyBar />
          <SectionTabs />
          <div className="page" key={`${page}-${JSON.stringify(params)}`}>
            {page === 'accueil' && <Dashboard />}
            {page === 'devoirs' && <Homework />}
            {page === 'edt' && <Timetable />}
            {page === 'notes' && <Grades />}
            {page === 'messages' && <Messages />}
            {page === 'revisions' && <Revisions />}
            {page === 'site' && <TeacherSite />}
            {page === 'viescolaire' && <SchoolLife />}
            {page === 'cloud' && <CloudPage />}
            {page === 'parametres' && <SettingsPage />}
          </div>
        </main>
        <MobileTabBar />
      </div>
    </NavContext.Provider>
  )
}
