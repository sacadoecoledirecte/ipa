// Portail de révision (ed-sacado.com) : des fiches toutes prêtes du programme officiel, une méthode
// adaptée à chaque élève et le temps qu'il lui faut. Le catalogue est public ; lire une fiche, réviser
// et « Ma méthode » demandent un compte Sacado (e-mail + mot de passe, auth.ts). L'appli EcoleDirecte /
// Pronote (« Mon école », /ecole) est un plus, sans lien avec le compte Sacado.
//
//   /                                   Accueil
//   /fiches(?voie=…)                    Toutes les fiches (par classe et par voie)
//   /fiches/<niveau>/<matiere>          Les chapitres d'une matière
//   /fiches/<niveau>/<matiere>/<chap>   Une fiche (et son quiz)
//   /reviser/<niveau>/<matiere>/<chap>  Séance de révision (étapes et minuteur)
//   /ma-methode                         Questionnaire « Ma façon de réviser »
//   /connexion, /inscription (?suite=…), /mot-de-passe-oublie, /compte, /confidentialite

import { flushSync } from 'react-dom'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { ArrowRight, BookOpen, BookOpenCheck, Home as HomeIcon, Timer, CalendarCheck, Clapperboard, Clock, GraduationCap, Search, TrendingDown, UserRound } from 'lucide-react'
import {
  durationFor,
  filterIndex,
  formatMinutes,
  NIVEAUX,
  searchLibrary,
  sessionLength,
  SPECIALITES,
  sessionsFor,
  VOIES,
  type ChapterProgress,
  type LibChapitre,
  type LibMatiere,
  type LibraryIndex,
  type Methode,
  type Voie
} from '../../../shared/library'
import logo from '../assets/logo.png'
import { AccountPage, AuthGate, ForgotPage, LoginPage, PrivacyPage, SignupPage } from './AccountPages'
import { profilOf, refreshAccount, useAccount } from './auth'
import { conseils, type Conseil, type Conseils } from './conseils'
import { HeroArt, Spot, SubjectArt, SubjectBanner, subjectColor } from './Illustrations'
import { FichePage } from './FichePage'
import { MethodePage } from './MethodePage'
import { getNotes, type NotesResume } from './notes'
import { prefetchSchoolApp, reconnectSchool, startSchoolInBackground } from './school'
import { isNativeApp } from '../../../web/siteHttp'
import { AppSwitch } from '../components/AppSwitch'
import { pageUrl } from '../lib/routes'
import { SessionPage } from './SessionPage'
import { allProgress, getMethode, getProgress, getRecent, getSchool, loadIndex, parseRoute, paths, useLoad, useStored, type Route } from './store'
import './portal.css'

// ------------------------------------------------------------ Navigation

const GoContext = createContext<(to: string) => void>(() => undefined)

export function useGo(): (to: string) => void {
  return useContext(GoContext)
}

/** Lien interne : change de page sans recharger (sauf vers l'appli « Mon école » ou /installer). */
export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>): ReactNode {
  const go = useGo()
  return (
    <a
      href={to}
      {...rest}
      onClick={(e) => {
        rest.onClick?.(e)
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        if (to.startsWith(paths.ecole) || to.startsWith('/installer')) return
        e.preventDefault()
        go(to)
      }}
    >
      {children}
    </a>
  )
}

/** Ordre des pages, comme les onglets du menu : aller vers la droite = avancer, vers la gauche = revenir. */
const PAGE_RANK: Record<Route['name'], number> = {
  home: 0,
  catalog: 1,
  subject: 2,
  fiche: 3,
  session: 4,
  methode: 5,
  connexion: 6,
  inscription: 6,
  oubli: 7,
  compte: 8,
  confidentialite: 9
}
function pageRank(r: Route): number {
  // Une rubrique de « Mon compte » est « plus loin » que la liste : on y entre en avançant, on en sort en reculant.
  return (PAGE_RANK[r.name] ?? 10) + (r.name === 'compte' && r.section ? 0.5 : 0)
}

/** Mêmes règles que l'appli : View Transitions du navigateur, sauf si le mouvement est réduit dans le système. */
function canAnimate(): boolean {
  return typeof document.startViewTransition === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches && document.visibilityState === 'visible'
}

export function Portal(): ReactNode {
  const [loc, setLoc] = useState(() => ({ path: location.pathname, search: location.search }))
  const scroller = useRef<HTMLDivElement>(null)
  const route = useMemo(() => parseRoute(loc.path, loc.search), [loc])
  const routeRef = useRef(route)
  routeRef.current = route
  const transitionRef = useRef(0)

  /** Change de page comme dans l'appli : la nouvelle glisse du côté où l'on va, la pastille du menu suit. */
  const show = useCallback((scrollTop: boolean) => {
    const next = { path: location.pathname, search: location.search }
    const update = (): void => {
      flushSync(() => setLoc(next))
      if (scrollTop) scroller.current?.scrollTo({ top: 0, behavior: 'instant' })
    }
    if (!canAnimate()) return update()
    const root = document.documentElement
    const id = ++transitionRef.current
    root.dataset.navDir = pageRank(parseRoute(next.path, next.search)) < pageRank(routeRef.current) ? 'back' : 'forward'
    root.dataset.vtRunning = '1'
    const t = document.startViewTransition(update)
    t.ready.catch(() => undefined)
    void t.finished
      .catch(() => undefined)
      .finally(() => {
        if (id !== transitionRef.current) return
        delete root.dataset.vtRunning
        delete root.dataset.navDir
      })
  }, [])

  const go = useCallback(
    (to: string) => {
      if (to !== `${location.pathname}${location.search}${location.hash}`) history.pushState({ portal: true }, '', to)
      show(true)
    },
    [show]
  )

  useEffect(() => {
    // Qui est connecté ? Puis, si son compte a une école reliée (depuis un autre appareil), on la reprend.
    void refreshAccount().then(() => reconnectSchool())
    prefetchSchoolApp()
    // Applis mobiles : EcoleDirecte / Pronote tourne aussi depuis les fiches (synchro, alertes), et une
    // connexion faite avec une ancienne version de l'appli est retrouvée.
    if (isNativeApp() || !__WEB__) void startSchoolInBackground()
  }, [])

  // Appli Windows : une alerte cliquée (devoir, note…) ouvre sa page dans l'appli EcoleDirecte / Pronote.
  useEffect(() => {
    if (__WEB__ || !window.ed) return
    return window.ed.on('navigate', (t) => location.assign(pageUrl(t.page, t.params ?? {})))
  }, [])

  // Bouton « retour » d'Android : page précédente des fiches, sinon l'accueil, et depuis l'accueil on réduit l'appli.
  useEffect(() => {
    if (!isNativeApp()) return
    let remove: (() => void) | null = null
    let cancelled = false
    void import('@capacitor/app').then(async ({ App: NativeApp }) => {
      const handle = await NativeApp.addListener('backButton', ({ canGoBack }) => {
        if (routeRef.current.name === 'home') void NativeApp.minimizeApp()
        else if (canGoBack && history.state?.portal) history.back()
        else go(paths.home)
      })
      if (cancelled) void handle.remove()
      else remove = () => void handle.remove()
    })
    return () => {
      cancelled = true
      remove?.()
    }
  }, [go])

  useEffect(() => {
    const onPop = (): void => show(false)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [show])

  return (
    <GoContext.Provider value={go}>
      <div className="portal" ref={scroller}>
        {/* Appli Windows : la bande du haut sert à déplacer la fenêtre (boutons de Windows à droite). */}
        {!__WEB__ && <div className="titlebar drag pt-titlebar" />}
        <MobileTopBar route={route} />
        <div className="pt-wrap">
          <Header route={route} />
          <main className="pt-main" key={`${loc.path}${loc.search}`}>
            {route.name === 'home' && <Home />}
            {route.name === 'catalog' && <Catalog voie={route.voie} toutes={route.toutes} />}
            {route.name === 'subject' && <Subject niveau={route.niveau} matiere={route.matiere} />}
            {route.name === 'fiche' && (
              <Gated what="lire cette fiche" route={route}>
                <FichePage niveau={route.niveau} matiere={route.matiere} chapitre={route.chapitre} />
              </Gated>
            )}
            {route.name === 'session' && (
              <Gated what="réviser ce chapitre" route={route}>
                <SessionPage niveau={route.niveau} matiere={route.matiere} chapitre={route.chapitre} />
              </Gated>
            )}
            {route.name === 'methode' && (
              <Gated what="trouver ta façon de réviser" route={route}>
                <MethodePage />
              </Gated>
            )}
            {route.name === 'connexion' && <LoginPage suite={route.suite} />}
            {route.name === 'inscription' && <SignupPage suite={route.suite} />}
            {route.name === 'oubli' && <ForgotPage />}
            {route.name === 'compte' && <AccountPage section={route.section} />}
            {route.name === 'confidentialite' && <PrivacyPage />}
          </main>
          <footer className="pt-footer">
            <span>Sacado · gratuit, sans pub</span>
            <span className="pt-footer-links">
              <Link to={paths.catalog()}>Toutes les fiches</Link>
              <Link to={paths.confidentialite}>Confidentialité</Link>
              {__WEB__ && !isNativeApp() && <a href="/installer">Installer l’appli</a>}
              <Link to={paths.compteEcole}>EcoleDirecte et Pronote</Link>
            </span>
          </footer>
        </div>
        <MobileTabBar route={route} />
      </div>
    </GoContext.Provider>
  )
}

// ------------------------------------------------------------ Téléphone : les barres de l'appli (mobile.css, bento.css)

/** Barre du haut, comme dans l'appli : le logo, et ta pastille qui ouvre « Mon compte ». */
function MobileTopBar({ route }: { route: Route }): ReactNode {
  const auth = useAccount()
  const go = useGo()
  useStored()
  const school = getSchool()
  const user = auth.status === 'in' ? auth.user : null
  return (
    <header className="m-topbar pt-mtop">
      {school ? (
        <div className="m-switch-brand">
          <img src={logo} alt="" width={28} height={28} />
          <AppSwitch side="fiches" school={school} onSame={() => go(paths.home)} />
        </div>
      ) : (
        <button type="button" className="m-brand" onClick={() => go(paths.home)} aria-label="Accueil">
          <img src={logo} alt="" width={28} height={28} />
          <span>Sacado</span>
        </button>
      )}
      <div className="m-top-actions">
        {user ? (
          <button
            type="button"
            className={`m-avatar-btn ${route.name === 'compte' ? 'active' : ''}`}
            onClick={() => go(paths.compte)}
            aria-label="Mon compte et réglages"
          >
            <span className="avatar">{(user.prenom || user.email).charAt(0).toUpperCase()}</span>
          </button>
        ) : (
          auth.status !== 'loading' &&
          !['connexion', 'inscription'].includes(route.name) && (
            <button type="button" className="pt-btn pt-btn-dark" onClick={() => go(paths.connexion(`${location.pathname}${location.search}`))}>
              Se connecter
            </button>
          )
        )}
      </div>
    </header>
  )
}

/** Onglets du bas, comme dans l'appli : l'onglet actif en pastille orange avec son nom. */
function MobileTabBar({ route }: { route: Route }): ReactNode {
  const go = useGo()
  const tabs: { id: string; label: string; icon: ReactNode; to: string; active: boolean }[] = [
    { id: 'home', label: 'Accueil', icon: <HomeIcon />, to: paths.home, active: route.name === 'home' },
    { id: 'fiches', label: 'Fiches', icon: <BookOpen />, to: paths.catalog(), active: ['catalog', 'subject', 'fiche', 'session'].includes(route.name) },
    { id: 'methode', label: 'Méthode', icon: <Timer />, to: paths.methode, active: route.name === 'methode' }
  ]
  return (
    <nav className="m-tabbar pt-mtabs" aria-label="Menu principal">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`m-tab ${t.active ? 'active' : ''}`}
          aria-current={t.active ? 'page' : undefined}
          aria-label={t.label}
          onClick={() => go(t.to)}
        >
          <span className="m-tab-icon">{t.icon}</span>
          <span className="m-tab-label">{t.label}</span>
        </button>
      ))}
    </nav>
  )
}

/** Une page réservée aux élèves connectés : sinon, l'encadré « crée ton compte ». */
function Gated({ what, route, children }: { what: string; route: Route; children: ReactNode }): ReactNode {
  const auth = useAccount()
  if (auth.status === 'in') return children
  if (auth.status === 'loading') return <Loading error={null} />
  const c = 'chapitre' in route ? route : null
  return <AuthGate what={what} niveau={c?.niveau} matiere={c?.matiere} chapitre={c?.chapitre} />
}

function Header({ route }: { route: Route }): ReactNode {
  useStored()
  const auth = useAccount()
  const school = getSchool()
  const go = useGo()
  const active = (names: Route['name'][]): string => (names.includes(route.name) ? 'active' : '')
  return (
    <header className="pt-header">
      <Link to={paths.home} className="pt-brand" aria-label="Sacado, accueil">
        <img src={logo} alt="" width={40} height={40} />
        <span>Sacado</span>
      </Link>
      {/* École reliée (dans « Mon compte ») : on passe des fiches à Pronote / EcoleDirecte d'un clic. */}
      {school && <AppSwitch side="fiches" school={school} onSame={() => go(paths.home)} />}
      <nav className="pt-nav" aria-label="Menu principal">
        <Link to={paths.home} className={active(['home'])}>
          Accueil
        </Link>
        <Link to={paths.catalog()} className={active(['catalog', 'subject', 'fiche', 'session'])}>
          Fiches
        </Link>
        <Link to={paths.methode} className={active(['methode'])}>
          Ma méthode
        </Link>
        {auth.status === 'in' ? (
          <Link to={paths.compte} className={`pt-nav-account ${active(['compte'])}`} aria-label="Mon compte">
            <UserRound size={18} />
            <span>{auth.user.prenom || 'Mon compte'}</span>
          </Link>
        ) : (
          auth.status !== 'loading' &&
          !['connexion', 'inscription'].includes(route.name) && (
            <Link to={paths.connexion(`${location.pathname}${location.search}`)} className="pt-nav-login">
              Se connecter
            </Link>
          )
        )}
      </nav>
    </header>
  )
}

// ------------------------------------------------------------ Outils communs

export function Loading({ error }: { error: string | null }): ReactNode {
  return error ? (
    <div className="pt-card pt-error">
      <b>Oups :</b> {error}. Vérifie ta connexion, puis recharge la page.
    </div>
  ) : (
    <div className="pt-loading" aria-busy="true">
      Chargement…
    </div>
  )
}

export function findChapter(index: LibraryIndex, niveau: string, matiere: string, chapitre?: string): { m: LibMatiere; c?: LibChapitre } | null {
  const m = index.niveaux.find((n) => n.id === niveau)?.matieres.find((x) => x.id === matiere)
  if (!m) return null
  return { m, c: chapitre ? m.chapitres.find((c) => c.id === chapitre) : undefined }
}

/** « ≈ 40 min pour toi » et le découpage en séances. */
export function timeFor(c: LibChapitre, m: Methode | null, p: ChapterProgress | undefined): { total: number; count: number; each: number } {
  const total = durationFor(c.dureeMin, m, p)
  return { total, ...sessionsFor(total, m) }
}

type Status = { label: string; tone: 'todo' | 'doing' | 'done' | 'redo' }

export function chapterStatus(p: ChapterProgress | undefined): Status {
  if (!p || (!p.seances && !p.quiz)) return { label: p?.ouvertLe ? 'Ouverte' : 'Pas commencé', tone: 'todo' }
  if (p.prochaine && p.prochaine <= Date.now()) return { label: 'À revoir', tone: 'redo' }
  if (p.quiz && p.quiz.total && p.quiz.ok / p.quiz.total >= 0.8) return { label: 'Maîtrisé', tone: 'done' }
  if (p.seances) return { label: p.seances > 1 ? `${p.seances} séances faites` : '1 séance faite', tone: 'doing' }
  return { label: `Quiz ${p.quiz!.ok}/${p.quiz!.total}`, tone: 'doing' }
}

export function MethodeBanner(): ReactNode {
  useStored()
  const m = getMethode()
  if (!m)
    return (
      <Link to={paths.methode} className="pt-methode pt-methode-new">
        <Spot name="idee" className="pt-methode-art" />
        <span>
          <b>Ma façon de réviser</b> · 4 questions, 1 minute : Sacado adapte tes séances et le temps de chaque chapitre.
        </span>
        <ArrowRight size={18} />
      </Link>
    )
  const { work, pause } = sessionLength(m)
  return (
    <Link to={paths.methode} className="pt-methode">
      <Spot name="minuteur" className="pt-methode-art" />
      <span>
        <b>Ta méthode</b> · séances de {work} min, {pause} min de pause, et tu finis toujours par te tester.
      </span>
      <span className="pt-methode-edit">Modifier</span>
    </Link>
  )
}

function ChapterCard({ niveau, m, c }: { niveau: string; m: LibMatiere; c: LibChapitre }): ReactNode {
  const methode = getMethode()
  const p = getProgress(`${niveau}/${m.id}/${c.id}`)
  const t = timeFor(c, methode, p)
  const st = chapterStatus(p)
  return (
    <Link to={paths.fiche(niveau, m.id, c.id)} className="pt-chapter" style={{ background: subjectColor(m.id) }}>
      <span className="pt-chapter-top">
        <span className="pt-tag">{c.theme || m.nom}</span>
        <span className={`pt-status ${st.tone}`}>{st.label}</span>
      </span>
      <span className="pt-chapter-title">{c.titre}</span>
      <span className="pt-chapter-resume">{c.resume}</span>
      <span className="pt-chapter-time">
        <Clock size={15} /> ≈ {formatMinutes(t.total)} pour toi{t.count > 1 ? ` · ${t.count} séances` : ''}
        {!!c.videos && (
          <span className="pt-chapter-video">
            <Clapperboard size={14} /> vidéo{c.videos > 1 ? 's' : ''}
          </span>
        )}
      </span>
    </Link>
  )
}

function SearchBox({ index }: { index: LibraryIndex | null }): ReactNode {
  const [q, setQ] = useState('')
  const hits = useMemo(() => (index && q.trim().length > 1 ? searchLibrary(index, q, 8) : []), [index, q])
  return (
    <div className="pt-search" role="search">
      <label htmlFor="pt-q" className="pt-sr">
        Cherche un chapitre
      </label>
      <Search size={18} className="pt-search-icon" aria-hidden="true" />
      <input id="pt-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Un chapitre, une notion, une œuvre…" autoComplete="off" />
      {q.trim().length > 1 && (
        <div className="pt-search-results">
          {hits.length ? (
            hits.map((h) => (
              <Link key={`${h.niveau}/${h.matiere.id}/${h.chapitre.id}`} to={paths.fiche(h.niveau, h.matiere.id, h.chapitre.id)} className="pt-hit">
                <span className="pt-hit-title">{h.chapitre.titre}</span>
                <span className="pt-hit-meta">
                  {h.matiere.nom} · {h.niveau}
                </span>
              </Link>
            ))
          ) : (
            <p className="pt-hit-none">{index ? 'Aucune fiche ne correspond (pour l’instant).' : 'Chargement de la bibliothèque…'}</p>
          )}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------ Pronote / EcoleDirecte

/** Bouton « Relier Pronote ou EcoleDirecte » : ouvre l'appli « Mon école », qui ramène ici ensuite. */
/** Relier son école : ça se fait dans « Mon compte » (carte « EcoleDirecte · Pronote »), après s'être connecté à Sacado. */
export function LinkSchoolButton({ className = 'pt-btn pt-btn-dark', children }: { className?: string; children?: ReactNode }): ReactNode {
  const auth = useAccount()
  return (
    <Link to={auth.status === 'in' ? paths.compteEcole : paths.connexion(paths.compteEcole)} className={className}>
      {children ?? 'Relier Pronote ou EcoleDirecte'}
    </Link>
  )
}

function ConseilCard({ k }: { k: Conseil }): ReactNode {
  const to = k.c ? paths.fiche(k.niveau, k.m.id, k.c.id) : paths.subject(k.niveau, k.m.id)
  return (
    <Link to={to} className="pt-chapter pt-conseil" style={{ background: subjectColor(k.m.id) }}>
      <span className="pt-chapter-top">
        <span className="pt-tag">{k.m.nom}</span>
      </span>
      <span className="pt-chapter-title">{k.c ? k.c.titre : `Les derniers chapitres de ${k.m.nom.toLowerCase()}`}</span>
      <span className="pt-conseil-why">{k.raison}</span>
    </Link>
  )
}

/** Accueil d'un élève connecté : ce que disent ses notes et son cahier de textes. */
function SchoolAdvice({ resume, advice }: { resume: NotesResume | null; advice: Conseils | null }): ReactNode {
  const school = getSchool()
  if (!resume || !advice) {
    return (
      <section className="pt-card pt-link-school">
        <Spot name="notes" className="pt-link-school-art" />
        <div>
          <h2>Sais-tu quoi réviser en priorité ?</h2>
          <p className="pt-sub">
            {school
              ? 'Sacado n’a pas encore lu tes notes : ouvre la carte EcoleDirecte · Pronote de ton compte, il les lit et te dit quels chapitres revoir.'
              : 'Relie Pronote ou EcoleDirecte : Sacado regarde tes notes et ce que tu as vu en classe, et te dit quels chapitres revoir. Tes notes restent sur ton appareil.'}
          </p>
        </div>
        <LinkSchoolButton>{school ? 'Lire mes notes' : undefined}</LinkSchoolButton>
      </section>
    )
  }
  const { aReviser, enCours, faibles } = advice
  return (
    <>
      <section className="pt-section">
        <div className="pt-section-head">
          <h2>À réviser d’après tes notes</h2>
          <span className="pt-fineprint">{resume.provider === 'pronote' ? 'Pronote' : 'EcoleDirecte'}, mis à jour le {new Date(resume.at).toLocaleDateString('fr-FR')}</span>
        </div>
        {aReviser.length ? (
          <div className="pt-grid">
            {aReviser.map((k) => (
              <ConseilCard key={`${k.m.id}/${k.c?.id ?? ''}`} k={k} />
            ))}
          </div>
        ) : (
          <p className="pt-sub">Pas de mauvaise note ces derniers mois : continue comme ça !</p>
        )}
        {faibles.length > 0 && (
          <div className="pt-row pt-faibles">
            <TrendingDown size={18} aria-hidden="true" />
            <span>Moyennes à remonter :</span>
            {faibles.map((f) => (
              <Link key={f.m.id} to={paths.subject(f.niveau, f.m.id)} className="pt-chip">
                {f.m.nom} · {String(f.eleve).replace('.', ',')}
                {f.classe !== null ? ` (classe ${String(f.classe).replace('.', ',')})` : ''}
              </Link>
            ))}
          </div>
        )}
      </section>
      {enCours.length > 0 && (
        <section className="pt-section">
          <h2>
            <CalendarCheck size={22} aria-hidden="true" /> Vu en classe ces derniers jours
          </h2>
          <p className="pt-sub">Le meilleur moment pour réviser un chapitre, c’est juste après l’avoir vu.</p>
          <div className="pt-grid">
            {enCours.map((k) => (
              <ConseilCard key={`${k.m.id}/${k.c?.id ?? ''}`} k={k} />
            ))}
          </div>
        </section>
      )}
    </>
  )
}

// ------------------------------------------------------------ Accueil

function Home(): ReactNode {
  const { data: all, error } = useLoad(loadIndex, [])
  const auth = useAccount()
  const profil = profilOf(auth)
  const index = useMemo(() => (all ? filterIndex(all, profil) : null), [all, profil])
  useStored()
  const school = getSchool()
  const progress = allProgress()
  const now = Date.now()
  const ready = new Set(all?.niveaux.map((n) => n.id) ?? [])

  useEffect(() => {
    document.title = 'Sacado · fiches de révision'
  }, [])

  const resolve = (key: string): { niveau: string; m: LibMatiere; c: LibChapitre } | null => {
    if (!index) return null
    const [niveau, matiere, chapitre] = key.split('/')
    const f = findChapter(index, niveau!, matiere!, chapitre)
    return f?.c ? { niveau: niveau!, m: f.m, c: f.c } : null
  }
  const due = Object.entries(progress)
    .filter(([, p]) => p.prochaine && p.prochaine <= now)
    .map(([k]) => resolve(k))
    .filter((x) => x !== null)
    .slice(0, 6)
  const dueKeys = new Set(due.map((d) => `${d.niveau}/${d.m.id}/${d.c.id}`))
  const recent = getRecent()
    .filter((k) => !dueKeys.has(k))
    .map(resolve)
    .filter((x) => x !== null)
    .slice(0, 3)
  const first = index?.niveaux[0]
  const resume = auth.status === 'in' ? getNotes() : null
  const advice = useMemo(() => (index && resume ? conseils(index, resume) : null), [index, resume?.at])
  const prenom = auth.status === 'in' ? auth.user.prenom : ''
  // Ta prochaine séance : le chapitre de la pire note récente, sinon un chapitre à revoir, sinon le dernier ouvert.
  const nextAdvice = advice?.aReviser.find((k) => k.c)
  const next = nextAdvice?.c
    ? { niveau: nextAdvice.niveau, m: nextAdvice.m, c: nextAdvice.c, why: nextAdvice.raison }
    : due[0]
      ? { ...due[0], why: 'À revoir aujourd’hui' }
      : recent[0]
        ? { ...recent[0], why: 'Là où tu t’étais arrêté' }
        : null

  return (
    <>
      <section className="pt-hero">
        <div className="pt-hero-text">
          <span className="pt-kicker">{prenom ? `Salut ${prenom} !` : 'Gratuit · le programme officiel de 1re'}</span>
          <h1>{auth.status === 'in' ? (next ? 'On s’y met ?' : 'On révise quoi aujourd’hui ?') : 'Révise n’importe quel chapitre, à ta façon.'}</h1>
          <p>
            {auth.status === 'in'
              ? 'Une fiche, une vidéo, un quiz : Sacado te fait réviser ce qui compte, avec le temps qu’il te faut.'
              : 'Des fiches claires qui suivent le programme, des vidéos, des quiz, et une méthode faite pour toi. Gratuit et sans pub.'}
          </p>
          {(auth.status === 'out' || auth.status === 'offline') && (
            <div className="pt-row">
              <Link to={paths.inscription()} className="pt-btn pt-btn-dark pt-btn-big">
                Créer mon compte gratuit
              </Link>
              <Link to={paths.connexion()} className="pt-btn pt-btn-big pt-btn-onhero">
                Se connecter
              </Link>
            </div>
          )}
          <SearchBox index={index} />
          <div className="pt-levels" aria-label="Ta classe">
            {NIVEAUX.map((n) =>
              ready.has(n.id) ? (
                <Link key={n.id} to={paths.catalog()} className="pt-level ready">
                  {n.id}
                </Link>
              ) : (
                <span key={n.id} className="pt-level" title="Bientôt">
                  {n.id}
                  <small>bientôt</small>
                </span>
              )
            )}
          </div>
        </div>
        <div className="pt-hero-art">
          <HeroArt />
          {next && (
            <Link to={paths.session(next.niveau, next.m.id, next.c.id)} className="pt-next">
              <small>Ta prochaine séance</small>
              <b>{next.c.titre}</b>
              <span className="pt-next-why">
                {next.m.nom} · {next.why}
              </span>
              <span className="pt-next-go">
                C’est parti <ArrowRight size={16} />
              </span>
            </Link>
          )}
        </div>
      </section>

      <div className="pt-duo">
        <MethodeBanner />
        {school ? (
          <a href={paths.ecole} className="pt-card pt-school">
            <GraduationCap size={22} />
            <span>
              <b>Mon école</b>
              <span>Devoirs, notes, emploi du temps et messages ({school === 'ed' ? 'EcoleDirecte' : 'Pronote'}).</span>
            </span>
            <ArrowRight size={18} />
          </a>
        ) : (
          <div className="pt-card pt-plus">
            <span>
              <b>Relie Pronote ou EcoleDirecte</b>
              <span>Sacado te dit quoi réviser d’après tes notes.</span>
            </span>
            <LinkSchoolButton>Relier mon école</LinkSchoolButton>
          </div>
        )}
      </div>

      {!index && <Loading error={error} />}

      {index && auth.status === 'in' && <SchoolAdvice resume={resume} advice={advice} />}

      {due.length > 0 && (
        <section className="pt-section">
          <h2>À revoir aujourd’hui</h2>
          <p className="pt-sub">Revoir un chapitre quelques jours après l’avoir appris, c’est ce qui le fait rester.</p>
          <div className="pt-grid">
            {due.map((d) => (
              <ChapterCard key={`${d.niveau}/${d.m.id}/${d.c.id}`} niveau={d.niveau} m={d.m} c={d.c} />
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="pt-section">
          <h2>Reprendre</h2>
          <div className="pt-grid">
            {recent.map((d) => (
              <ChapterCard key={`${d.niveau}/${d.m.id}/${d.c.id}`} niveau={d.niveau} m={d.m} c={d.c} />
            ))}
          </div>
        </section>
      )}

      {first && (
        <section className="pt-section">
          <div className="pt-section-head">
            <h2>{profil?.voie ? `Mes matières · ${first.nom}` : `${first.nom} · les matières`}</h2>
            <Link to={paths.catalog()}>Tout voir</Link>
          </div>
          <div className="pt-subjects">
            {first.matieres.map((m) => (
              <SubjectTile key={m.id} niveau={first.id} m={m} />
            ))}
          </div>
        </section>
      )}

      <section className="pt-section">
        <h2>Comment ça marche</h2>
        <div className="pt-how">
          <div className="pt-how-card mint">
            <Spot name="livres" />
            <span className="pt-num">1</span>
            <h3>Choisis ton chapitre</h3>
            <p>Les fiches suivent le programme officiel, avec leurs sources en bas de page.</p>
          </div>
          <div className="pt-how-card peach">
            <Spot name="minuteur" />
            <span className="pt-num">2</span>
            <h3>Sacado te donne ta méthode</h3>
            <p>Grâce à 4 petites questions : tes séances, tes pauses, et le temps qu’il te faut pour chaque chapitre.</p>
          </div>
          <div className="pt-how-card sky">
            <Spot name="cible" />
            <span className="pt-num">3</span>
            <h3>Tu te testes</h3>
            <p>Se tester fait plus retenir que relire. Chaque séance finit par un quiz, et Sacado te dit quand revoir le chapitre.</p>
          </div>
        </div>
      </section>
    </>
  )
}

function SubjectTile({ niveau, m }: { niveau: string; m: LibMatiere }): ReactNode {
  return (
    <Link to={paths.subject(niveau, m.id)} className="pt-subject" style={{ background: subjectColor(m.id) }}>
      <SubjectArt id={m.id} size={72} />
      <span className="pt-subject-name">{m.nom}</span>
      <span className="pt-subject-count">
        <BookOpenCheck size={14} /> {m.chapitres.length} fiche{m.chapitres.length > 1 ? 's' : ''}
      </span>
    </Link>
  )
}

// ------------------------------------------------------------ Toutes les fiches

function Catalog({ voie, toutes }: { voie: Voie | null; toutes: boolean }): ReactNode {
  const { data: all, error } = useLoad(loadIndex, [])
  const auth = useAccount()
  const profil = profilOf(auth)
  const mine = !!profil?.voie && !toutes
  useEffect(() => {
    document.title = 'Sacado · toutes les fiches'
  }, [])
  if (!all) return <Loading error={error} />
  const index = mine ? filterIndex(all, profil) : all
  const keep = (voies: Voie[]): boolean => mine || !voie || voies.includes(voie)

  return (
    <>
      <section className="pt-page-head">
        <h1>{mine ? 'Mes fiches' : 'Toutes les fiches'}</h1>
        <p>
          {mine
            ? 'Les fiches de tes matières, d’après ta classe et tes spécialités.'
            : 'Rédigées avec l’IA d’après les programmes officiels, avec leurs sources. Les autres classes arrivent.'}
        </p>
      </section>
      <MethodeBanner />
      {mine ? (
        <div className="pt-row">
          <Link to={paths.catalog(null, true)} className="pt-chip">
            Voir toutes les matières
          </Link>
          <Link to={paths.compte} className="pt-chip">
            Changer mes matières
          </Link>
        </div>
      ) : (
        <div className="pt-chips" role="group" aria-label="Voie">
          {profil?.voie && (
            <Link to={paths.catalog()} className="pt-chip">
              ← Mes matières
            </Link>
          )}
          <Link to={paths.catalog(null, toutes)} className={`pt-chip ${voie ? '' : 'active'}`} aria-current={voie ? undefined : 'page'}>
            Toutes les voies
          </Link>
          {(Object.keys(VOIES) as Voie[]).map((v) => (
            <Link key={v} to={paths.catalog(v, toutes)} className={`pt-chip ${voie === v ? 'active' : ''}`} aria-current={voie === v ? 'page' : undefined}>
              {VOIES[v]}
            </Link>
          ))}
        </div>
      )}
      {index.niveaux.map((n) => {
        const ms = n.matieres.filter((m) => keep(m.voies))
        const common = ms.filter((m) => m.categorie === 'tronc-commun')
        const spe = ms.filter((m) => m.categorie !== 'tronc-commun')
        const prevu = mine ? [] : n.prevu.filter((p) => keep(p.voies))
        const missing = mine ? (profil?.specialites ?? []).filter((id) => !n.matieres.some((m) => m.id === id)) : []
        return (
          <section key={n.id} className="pt-section">
            <h2>{n.nom}</h2>
            {common.length > 0 && (
              <>
                <h3 className="pt-group">Tronc commun</h3>
                <div className="pt-subjects">
                  {common.map((m) => (
                    <SubjectTile key={m.id} niveau={n.id} m={m} />
                  ))}
                </div>
              </>
            )}
            {(spe.length > 0 || missing.length > 0) && (
              <>
                <h3 className="pt-group">{mine ? 'Mes spécialités' : 'Spécialités et séries'}</h3>
                <div className="pt-subjects">
                  {spe.map((m) => (
                    <SubjectTile key={m.id} niveau={n.id} m={m} />
                  ))}
                  {missing.map((id) => (
                    <div key={id} className="pt-subject soon">
                      <span className="pt-subject-name">{SPECIALITES.find((x) => x.id === id)?.nom ?? id}</span>
                      <span className="pt-subject-detail">Fiches bientôt</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            {prevu.length > 0 && (
              <>
                <h3 className="pt-group">Bientôt</h3>
                <div className="pt-subjects">
                  {prevu.map((p) => (
                    <div key={p.nom} className="pt-subject soon">
                      <span className="pt-subject-name">{p.nom}</span>
                      <span className="pt-subject-detail">{p.detail}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            {!ms.length && !prevu.length && !missing.length && <p className="pt-sub">Rien pour cette voie pour l’instant.</p>}
          </section>
        )
      })}
      {mine && !index.niveaux.length && <p className="pt-sub">Pas encore de fiches pour ta classe : elles arrivent. En attendant, regarde toutes les matières.</p>}
    </>
  )
}

// ------------------------------------------------------------ Une matière

function Subject({ niveau, matiere }: { niveau: string; matiere: string }): ReactNode {
  const { data: index, error } = useLoad(loadIndex, [])
  const [theme, setTheme] = useState<string | null>(null)
  useStored()
  const found = index ? findChapter(index, niveau, matiere) : null
  useEffect(() => {
    if (found) document.title = `Sacado · ${found.m.nom} (${niveau})`
  }, [found, niveau])
  if (!index) return <Loading error={error} />
  if (!found) return <NotFound />
  const { m } = found
  const themes = [...new Set(m.chapitres.map((c) => c.theme).filter(Boolean))]
  const list = theme ? m.chapitres.filter((c) => c.theme === theme) : m.chapitres

  return (
    <>
      <nav className="pt-crumbs" aria-label="Fil d’Ariane">
        <Link to={paths.catalog()}>Fiches</Link>
        <span aria-hidden="true">›</span>
        <span>
          {m.nom} · {niveau}
        </span>
      </nav>
      <section className="pt-page-head pt-subject-head" style={{ background: subjectColor(m.id) }}>
        <SubjectBanner id={m.id} />
        <h1>{m.nom}</h1>
        <p>
          {m.chapitres.length} fiches · {m.voies.map((v) => VOIES[v]).join(', ')}
          {m.series.length ? ` · ${m.series.join(', ')}` : ''}
        </p>
      </section>
      <MethodeBanner />
      {themes.length > 1 && (
        <div className="pt-chips" role="group" aria-label="Parties du programme">
          <button type="button" className={`pt-chip ${theme ? '' : 'active'}`} aria-pressed={!theme} onClick={() => setTheme(null)}>
            Tout
          </button>
          {themes.map((t) => (
            <button key={t} type="button" className={`pt-chip ${theme === t ? 'active' : ''}`} aria-pressed={theme === t} onClick={() => setTheme(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      <div className="pt-grid">
        {list.map((c) => (
          <ChapterCard key={c.id} niveau={niveau} m={m} c={c} />
        ))}
      </div>
      <p className="pt-fineprint">
        Programme :{' '}
        <a href={m.programme.url} target="_blank" rel="noopener noreferrer">
          {m.programme.titre}
        </a>
      </p>
    </>
  )
}

export function NotFound(): ReactNode {
  return (
    <div className="pt-card pt-error">
      <b>Cette page n’existe pas (ou plus).</b> <Link to={paths.catalog()}>Voir toutes les fiches</Link>
    </div>
  )
}
