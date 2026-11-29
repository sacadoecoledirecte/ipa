// Connexion à Pronote par l'ENT (EduConnect, MonLycée.net, Atrium…), dans une fenêtre de Sacado.
//
// Les ENT ont chacun leur page de connexion (parfois avec CAPTCHA ou double authentification) : plutôt
// que de les imiter, on affiche la vraie page dans une fenêtre, comme le fait l'appli mobile Pronote.
// Avant, on dépose les cookies de « validation par l'appli mobile » ; une fois l'élève connecté, la page
// Pronote mobile expose `loginState` avec un identifiant et un jeton, qui servent ensuite à se connecter
// par pawnote (loginToken). La fenêtre a sa propre session, effacée à la fermeture : Sacado ne voit ni
// ne garde le mot de passe de l'ENT.

import { BrowserWindow } from 'electron'

const PRONOTE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 PRONOTE Mobile APP Version/2.0.11'
const INFO_ID = '0D264427-EEFC-4810-A9E9-346942A862A4'
/** Au-delà, on abandonne (l'élève a laissé la fenêtre ouverte). */
const MAX_MS = 15 * 60_000

function injectInfo(instanceUrl: string, deviceUUID: string): string {
  const expired = new Date(0).toUTCString()
  const validation = new Date(Date.now() + 5 * 60_000).toUTCString()
  const lang = new Date(Date.now() + 365 * 86_400_000).toUTCString()
  return `(function () {
    try {
      var json = JSON.parse(document.body.innerText);
      var jeton = json && json.CAS && json.CAS.jetonCAS;
      document.cookie = "appliMobile=; expires=${expired}";
      if (jeton) {
        document.cookie = "validationAppliMobile=" + jeton + "; expires=${validation}";
        document.cookie = "uuidAppliMobile=${deviceUUID}; expires=${validation}";
        document.cookie = "ielang=1036; expires=${lang}";
      }
      window.location.assign(${JSON.stringify(`${instanceUrl}/mobile.eleve.html?fd=1`)});
    } catch (e) {}
  })();`
}

function injectHook(deviceUUID: string): string {
  return `(function () {
    window.hookAccesDepuisAppli = function () { this.passerEnModeValidationAppliMobile('', ${JSON.stringify(deviceUUID)}); };
  })();`
}

const READ_STATE = '(function () { try { return window.loginState ? JSON.stringify(window.loginState) : null } catch (e) { return null } })()'

export function pronoteEntLogin(instanceUrl: string, deviceUUID: string): Promise<{ username: string; token: string } | null> {
  return new Promise((resolve) => {
    const parent = BrowserWindow.getFocusedWindow() ?? undefined
    const win = new BrowserWindow({
      width: 480,
      height: 780,
      parent,
      title: 'Connexion à Pronote par l’ENT',
      autoHideMenuBar: true,
      webPreferences: {
        // Session à part, en mémoire seulement (pas de « persist: ») : rien ne reste après la fermeture.
        partition: `pronote-ent-${Date.now()}`,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    win.webContents.setUserAgent(PRONOTE_UA)
    let finished = false
    const started = Date.now()
    const timer = setInterval(() => void poll(), 1_000)

    const finish = (v: { username: string; token: string } | null): void => {
      if (finished) return
      finished = true
      clearInterval(timer)
      resolve(v)
      if (!win.isDestroyed()) win.close()
    }

    const inject = (): void => {
      if (win.isDestroyed()) return
      const url = win.webContents.getURL()
      if (/infoMobileApp\.json/i.test(url)) void win.webContents.executeJavaScript(injectInfo(instanceUrl, deviceUUID)).catch(() => undefined)
      else if (/mobile\.eleve\.html/i.test(url)) void win.webContents.executeJavaScript(injectHook(deviceUUID)).catch(() => undefined)
    }

    async function poll(): Promise<void> {
      if (win.isDestroyed()) return finish(null)
      if (Date.now() - started > MAX_MS) return finish(null)
      if (!/mobile\.eleve\.html/i.test(win.webContents.getURL())) return
      try {
        const raw = (await win.webContents.executeJavaScript(READ_STATE)) as string | null
        if (!raw) return
        const s = JSON.parse(raw) as { status?: number; login?: string; mdp?: string }
        if (s.status === 0 && s.login && s.mdp) finish({ username: s.login, token: s.mdp })
      } catch {
        /* page en cours de chargement */
      }
    }

    // Le crochet doit exister avant que Pronote démarre (au chargement de la page) : on le pose tôt.
    win.webContents.on('dom-ready', inject)
    win.webContents.on('did-finish-load', inject)
    // Fenêtres ouvertes par l'ENT : dans la même fenêtre.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url)) void win.loadURL(url)
      return { action: 'deny' }
    })
    win.on('closed', () => finish(null))
    void win.loadURL(`${instanceUrl}/infoMobileApp.json?id=${INFO_ID}`)
  })
}
