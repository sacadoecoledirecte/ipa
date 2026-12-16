// Portail : la connexion EcoleDirecte / Pronote se fait depuis « Mon compte ». Le cœur de Sacado (le même que
// celui de l'appli /ecole) n'est chargé que sur cette page, ou pour se déconnecter ; une fois connecté, l'onglet
// de l'école apparaît dans le menu et ouvre l'appli (notes, cahier de textes, messagerie…).

import { useEffect, useState } from 'react'
import type { AuthStatus } from '../../../shared/types'
import { clearNotes, refreshNotes } from './notes'
import { desktopKeySynced, fetchLinked, readLinkKey } from '../../../web/schoolLinkKey'
import { isNativeApp } from '../../../web/siteHttp'
import { extensionVersion } from '../../../web/extension'
import { APERCU_EVERY_MS } from '../../../shared/apercu'
import { refreshApercu } from './apercu'
import { getSchool, setSchool } from './store'

let loading: Promise<void> | null = null

/** Charge le cœur de Sacado dans la page (une seule fois). */
export function loadCore(): Promise<void> {
  if (window.ed) return Promise.resolve()
  loading ??= import('../../../web/api').then(async ({ createWebApi }) => {
    window.ed = await createWebApi()
  })
  return loading
}

/** Après chaque changement : le menu du portail et le résumé des notes suivent l'état de la connexion. */
function follow(s: AuthStatus): void {
  if (s.state === 'logged-in') {
    const provider = s.account.provider === 'pronote' ? 'pronote' : 'ed'
    const first = getSchool() !== provider
    setSchool(provider)
    void refreshNotes(window.ed.data, provider, first)
  } else if (s.state === 'logged-out') {
    setSchool(null)
    clearNotes()
  }
}

/** État de la connexion à l'école (null pendant le chargement du cœur). */
export function useSchoolAuth(): [AuthStatus | null, (s: AuthStatus) => void] {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  useEffect(() => {
    let off: (() => void) | undefined
    let alive = true
    void loadCore().then(async () => {
      if (!alive) return
      const apply = (s: AuthStatus): void => {
        if (!alive) return
        follow(s)
        setStatus(s)
      }
      off = window.ed.on('auth-changed', apply)
      apply(await window.ed.auth.status())
    })
    return () => {
      alive = false
      off?.()
    }
  }, [])
  const set = (s: AuthStatus): void => {
    follow(s)
    setStatus(s)
  }
  return [status, set]
}

/** Se déconnecter de l'école (rien ne reste sur l'appareil). */
export async function schoolLogout(): Promise<void> {
  if (!getSchool() && !window.ed) return
  await loadCore()
  // La reconnexion automatique d'abord : sinon elle pourrait finir après la déconnexion et reconnecter.
  await settled()
  follow(await window.ed.auth.logout())
}

/** Attend la fin de la reconnexion automatique du cœur (20 s au plus). */
async function settled(): Promise<AuthStatus> {
  const now = await window.ed.auth.status()
  if (now.state !== 'loading') return now
  return new Promise((resolve) => {
    const off = window.ed.on('auth-changed', (s) => {
      if (s.state === 'loading') return
      off()
      clearTimeout(t)
      resolve(s)
    })
    const t = setTimeout(() => {
      off()
      resolve({ state: 'loading' })
    }, 20_000)
  })
}

/**
 * Nouvel appareil (ou école reliée ailleurs entre-temps) : si le compte Sacado a une école reliée, on charge
 * le cœur, qui reprend la connexion chiffrée gardée avec le compte et se reconnecte ; l'onglet de l'école
 * apparaît alors dans le menu, et les conseils d'après les notes sur l'accueil.
 */
export async function reconnectSchool(): Promise<void> {
  if (!readLinkKey()) return
  // Appli Windows : le processus principal reprend l'école du compte en recevant la clé (main/site.ts).
  if (window.ed?.schoolLink) {
    await desktopKeySynced()
    follow(await settled())
    return
  }
  const r = await fetchLinked()
  if (!r || r === 'out') return
  // École reliée au compte mais pas ici : on la reprend. Reliée ici mais pas au compte (reliée avant de se
  // connecter au compte) : le cœur l'envoie au démarrage (web/schoolLink.ts). Sinon, rien à faire.
  if (!!r.body === !!getSchool()) return
  await loadCore()
  follow(await settled())
}

/** École reliée : le code de l'appli est préchargé, pour que l'onglet de l'école s'ouvre vite. */
export function prefetchSchoolApp(): void {
  if (!getSchool() || isNativeApp()) return
  const idle = (window as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500))
  idle(() => void import('../../../web/api').catch(() => undefined))
}

/** Applis mobiles : le cœur démarre derrière les fiches (synchro et alertes d'EcoleDirecte / Pronote). */
export async function startSchoolInBackground(): Promise<void> {
  await loadCore()
  follow(await settled())
}

const BACKGROUND_AT = 'sacado:apercu-fond'

/**
 * Site sur ordinateur, avec l'extension : si « Voir mes notes sur mes autres appareils » est activé et
 * qu'EcoleDirecte est relié ici, le cœur démarre derrière les fiches (au plus une fois par quart d'heure) :
 * la synchro a lieu et la copie part vers l'iPhone sans qu'il faille ouvrir l'onglet EcoleDirecte.
 */
export async function syncApercuInBackground(): Promise<void> {
  if (!__WEB__ || isNativeApp() || window.ed || getSchool() !== 'ed' || !extensionVersion()) return
  const meta = await refreshApercu()
  if (!meta?.enabled) return
  try {
    const last = Number(localStorage.getItem(BACKGROUND_AT)) || 0
    if (Date.now() - last < APERCU_EVERY_MS) return
    localStorage.setItem(BACKGROUND_AT, String(Date.now()))
  } catch {
    return
  }
  await startSchoolInBackground()
}
