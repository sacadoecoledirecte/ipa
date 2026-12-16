import { createRoot } from 'react-dom/client'
import App from './App'
import { PORTAL_PATH, portalEnabled } from './portal/site'
import './styles.css'
import './features.css'
import './mobile.css'
// Police du style Bento, incluse dans l'appli (marche hors connexion, aucun appel à Google Fonts).
import '@fontsource-variable/plus-jakarta-sans/wght.css'
// Police des fiches de révision (Lexend : conçue pour faciliter la lecture, utile aux élèves dys).
import '@fontsource-variable/lexend/wght.css'
import './theme.css'
import './bento.css'
import './fiche.css'
import './cloud.css'

// Style Bento pour tout le monde (bento.css : html[data-style='nouveau']), avant même le premier affichage.
document.documentElement.dataset.style = 'nouveau'

async function boot(): Promise<void> {
  // Site : page « Installer Sacado » (extension, applis), ouverte sans connexion ni démarrage du cœur.
  if (__WEB__ && /^\/installer\/?$/.test(location.pathname)) {
    const { InstallPage } = await import('./pages/Install')
    document.documentElement.dataset.platform = 'web'
    document.title = 'Installer Sacado'
    createRoot(document.getElementById('root')!).render(<InstallPage />)
    return
  }
  // Site : aperçu EcoleDirecte (iPhone, navigateur sans l'extension) : l'interface habituelle, en lecture seule,
  // sur la copie envoyée par un autre appareil de l'élève. Sans copie lisible, le portail explique pourquoi.
  if (__WEB__ && /^\/apercu(?:\/|$)/.test(location.pathname) && location.hash !== '#mini') {
    const { createApercuApi } = await import('./apercuApi')
    const readOnly = await createApercuApi()
    if (readOnly) {
      window.ed = readOnly
      document.documentElement.dataset.platform = 'web'
      document.title = 'Mon EcoleDirecte · Sacado'
      createRoot(document.getElementById('root')!).render(<App />)
      registerSiteWorker()
      return
    }
  }
  // Site : le portail de révision (accueil, fiches, séances), sans connexion ni démarrage du cœur.
  // L'appli EcoleDirecte / Pronote est à /ecole (et aux adresses de ses pages : /devoirs, /notes…).
  if (portalEnabled() && PORTAL_PATH.test(location.pathname) && location.hash !== '#mini') {
    const { Portal } = await import('./portal/Portal')
    // Applis mobiles : les marges du téléphone (encoche, barre du bas) comme dans l'appli.
    const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor
    const native = !!cap?.isNativePlatform?.()
    document.documentElement.dataset.platform = !__WEB__ ? 'desktop' : native ? (cap?.getPlatform?.() ?? 'android') : 'web'
    createRoot(document.getElementById('root')!).render(<Portal />)
    if (__WEB__ && !native) registerSiteWorker()
    return
  }
  if (!window.ed) {
    if (__WEB__) {
      // Site web et appli mobile : le cœur de Sacado tourne directement dans la page.
      const { createWebApi } = await import('../../web/api')
      window.ed = await createWebApi()
      registerServiceWorker()
    } else if (import.meta.env.DEV) {
      // Aperçu de l'interface dans un navigateur (npm run dev:ui) : fausse API avec des données
      // de démonstration. Ce code n'est pas inclus au build.
      const { createMockApi } = await import('./mock')
      window.ed = createMockApi()
    }
  }
  document.documentElement.dataset.platform = window.ed.platform
  createRoot(document.getElementById('root')!).render(<App />)
}

/** Hors-ligne et notifications pour le site installé (pas dans l'appli Android, ni en développement). */
function registerServiceWorker(): void {
  if (window.ed.platform !== 'web') return
  registerSiteWorker()
}

function registerSiteWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined)
}

void boot()
