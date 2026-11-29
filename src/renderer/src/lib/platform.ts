// Où tourne l'interface : appli Windows, site web, ou appli mobile.

import { api } from './hooks'

export function isDesktop(): boolean {
  return api().platform === 'desktop'
}

/** Appli Android / iPhone (Capacitor). */
export function isPhoneApp(): boolean {
  const p = api().platform
  return p === 'android' || p === 'ios'
}

/** « cet ordinateur » dans l'appli Windows, « cet appareil » ailleurs. */
export function thisDevice(): string {
  return isDesktop() ? 'cet ordinateur' : 'cet appareil'
}
