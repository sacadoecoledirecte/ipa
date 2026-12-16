// Compte Sacado du portail (adresse e-mail + mot de passe) : qui est connecté, les appels à
// /api/auth/… (server/accounts.mjs), et la synchro de ce que le portail garde (méthode, progression,
// fiches récentes) pour que l'élève le retrouve sur tous ses appareils.
//
// Le mot de passe ne quitte jamais la page : on en tire une clé (PBKDF2-SHA256, 300 000 tours, sel =
// l'adresse), et c'est elle qu'on envoie. Le serveur n'en garde qu'une empreinte.

import { useSyncExternalStore } from 'react'
import type { ChapterProgress, Methode, ProfilScolaire, Voie } from '../../../shared/library'
import { siteRequest, type SiteResponse } from '../../../web/siteHttp'
import { deriveLinkKey, fetchLinked, readLinkKey, seal, sendLinked, unseal, writeLinkKey } from '../../../web/schoolLinkKey'
import { forgetApercu, reencryptApercu, refreshApercu } from './apercu'
import { reconnectSchool, schoolLogout } from './school'
import { clearLocal, exportLocal, importLocal, onLocalChange, type LocalState } from './store'

export interface Account {
  id: string
  email: string
  prenom: string
  niveau: string
  voie: Voie | ''
  specialites: string[]
  serie: string
  langues: string[]
  verifie: boolean
  creeLe: number
  /** Administrateur : peut modifier la bibliothèque de fiches (page /admin). */
  admin?: boolean
}

export type AuthState = { status: 'loading' } | { status: 'out' } | { status: 'offline' } | { status: 'in'; user: Account }

export const PASSWORD_MIN = 8

/** Erreur du serveur, avec le champ du formulaire concerné. */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly field?: string,
    readonly reason?: string
  ) {
    super(message)
  }
}

// ------------------------------------------------------------ État

let state: AuthState = { status: 'loading' }
const listeners = new Set<() => void>()

function setState(s: AuthState): void {
  state = s
  for (const l of listeners) l()
}

export function useAccount(): AuthState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state
  )
}

function signedIn(user: Account): void {
  setState({ status: 'in', user })
  void pullState()
  // Aperçu EcoleDirecte envoyé par un autre appareil ? (pour le sélecteur « EcoleDirecte » de l'iPhone)
  void refreshApercu()
}

// ------------------------------------------------------------ Appels

async function call<T>(path: string, body?: unknown): Promise<T> {
  // Site : même adresse ; applis mobiles : requête native vers ed-sacado.com (web/siteHttp.ts).
  let res: SiteResponse<{ error?: string; field?: string; reason?: string }>
  try {
    res = await siteRequest(`/api/auth/${path}`, { body })
  } catch {
    throw new AuthError('Pas de connexion à internet : réessaie dans un moment.', undefined, 'network')
  }
  const data = res.data ?? {}
  if (!res.ok) {
    if (res.status === 401 && data.reason === 'login') setState({ status: 'out' })
    throw new AuthError(data.error ?? `Le serveur ne répond pas (${res.status}) : réessaie dans un moment.`, data.field, data.reason)
  }
  return data as T
}

/** Clé tirée du mot de passe (32 octets en base64url). */
export async function deriveKey(email: string, password: string): Promise<string> {
  const enc = new TextEncoder()
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`sacado-compte:${email.trim().toLowerCase()}`), iterations: 300_000 },
    base,
    256
  )
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** Qui est connecté dans ce navigateur ? (à l'ouverture du portail) */
export async function refreshAccount(): Promise<void> {
  try {
    const { user } = await call<{ user: Account | null }>('me')
    if (user) signedIn(user)
    else setState({ status: 'out' })
  } catch {
    setState({ status: 'offline' })
  }
}

export interface SignupInput extends ProfilScolaire {
  email: string
  password: string
  prenom: string
  accord: boolean
}

/** Crée le compte (et connecte). `mailSent` : le code pour confirmer l'adresse est parti. */
export async function signup(input: SignupInput): Promise<{ mailSent: boolean; devCode?: string }> {
  const [key, linkKey] = await Promise.all([deriveKey(input.email, input.password), deriveLinkKey(input.email, input.password)])
  const r = await call<{ user: Account; mailSent: boolean; devCode?: string }>('signup', {
    email: input.email,
    key,
    prenom: input.prenom,
    niveau: input.niveau,
    voie: input.voie,
    specialites: input.specialites,
    serie: input.serie,
    langues: input.langues,
    accord: input.accord
  })
  keepLinkKey(linkKey)
  signedIn(r.user)
  return { mailSent: r.mailSent, devCode: r.devCode }
}

export async function login(email: string, password: string): Promise<void> {
  const [key, linkKey] = await Promise.all([deriveKey(email, password), deriveLinkKey(email, password)])
  const { user } = await call<{ user: Account }>('login', { email, key })
  keepLinkKey(linkKey)
  signedIn(user)
  // Une école reliée au compte (sur un autre appareil) ? On s'y reconnecte tout de suite.
  void reconnectSchool()
}

/**
 * Garde sur cet appareil la clé qui chiffre la connexion à l'école (voir web/schoolLinkKey.ts).
 * Même clé qu'avant : on garde aussi la date de la dernière version vue.
 */
function keepLinkKey(k: string): void {
  const prev = readLinkKey()
  writeLinkKey({ k, at: prev?.k === k ? prev.at : 0 })
}

export async function logout(): Promise<void> {
  await flushState()
  await call('logout', {})
  // Rien ne reste sur l'appareil : la connexion EcoleDirecte / Pronote, reliée au compte, part avec lui.
  // La clé d'abord : l'école reste reliée au compte (pour les autres appareils), seul cet appareil l'oublie.
  writeLinkKey(null)
  forgetApercu()
  await schoolLogout().catch(() => undefined)
  clearLocal()
  setState({ status: 'out' })
}

export function resetSend(email: string): Promise<{ devCode?: string }> {
  return call('reset/send', { email })
}

export async function resetConfirm(email: string, code: string, password: string): Promise<void> {
  const [key, linkKey] = await Promise.all([deriveKey(email, password), deriveLinkKey(email, password)])
  const { user } = await call<{ user: Account }>('reset/confirm', { email, code, key })
  // Le serveur a oublié la connexion à l'école (chiffrée avec l'ancien mot de passe) : on repart de zéro.
  writeLinkKey({ k: linkKey, at: 0 })
  signedIn(user)
}

export function sendVerifyCode(): Promise<{ mailSent: boolean; devCode?: string }> {
  return call('email/send', {})
}

export async function confirmEmail(code: string): Promise<void> {
  const { user } = await call<{ user: Account }>('email/confirm', { code })
  setState({ status: 'in', user })
}

export async function updateProfile(p: ProfilScolaire & { prenom: string }): Promise<void> {
  const { user } = await call<{ user: Account }>('profile', p)
  setState({ status: 'in', user: { ...user, verifie: state.status === 'in' ? state.user.verifie : user.verifie } })
}

export async function changePassword(email: string, current: string, next: string): Promise<void> {
  const [key, newKey, oldLink, newLink] = await Promise.all([deriveKey(email, current), deriveKey(email, next), deriveLinkKey(email, current), deriveLinkKey(email, next)])
  await call('password', { key, newKey })
  // La connexion à l'école gardée avec le compte est rechiffrée avec le nouveau mot de passe, l'aperçu EcoleDirecte aussi.
  const linked = await fetchLinked()
  const school = linked && linked !== 'out' && linked.body ? await unseal(oldLink, linked.body) : null
  const at = school ? await sendLinked(await seal(newLink, school)) : null
  await reencryptApercu(oldLink, newLink)
  writeLinkKey({ k: newLink, at: at ?? 0 })
}

export async function deleteAccount(email: string, password: string): Promise<void> {
  await call('delete', { key: await deriveKey(email, password) })
  writeLinkKey(null)
  forgetApercu()
  await schoolLogout().catch(() => undefined)
  clearLocal()
  setState({ status: 'out' })
}

// ------------------------------------------------------------ Synchro

let pushTimer: ReturnType<typeof setTimeout> | null = null
let pulling = false

/** Au moment de se connecter : on fusionne ce qui est sur le serveur et ce qui est sur l'appareil. */
async function pullState(): Promise<void> {
  pulling = true
  try {
    const { state: remote } = await call<{ state: Partial<LocalState> }>('state')
    importLocal(mergeState(exportLocal(), remote))
  } catch {
    /* hors ligne : on réessaiera à la prochaine ouverture */
  } finally {
    pulling = false
  }
  schedulePush(0)
}

function schedulePush(delay = 1500): void {
  if (state.status !== 'in') return
  if (pushTimer) clearTimeout(pushTimer)
  pushTimer = setTimeout(() => {
    pushTimer = null
    void call('state', { state: exportLocal() }).catch(() => undefined)
  }, delay)
}

async function flushState(): Promise<void> {
  if (!pushTimer || state.status !== 'in') return
  clearTimeout(pushTimer)
  pushTimer = null
  await call('state', { state: exportLocal() }).catch(() => undefined)
}

onLocalChange(() => {
  if (!pulling) schedulePush()
})

const later = (a?: number, b?: number): number | undefined => (a || b ? Math.max(a ?? 0, b ?? 0) : undefined)

function mergeProgress(a: ChapterProgress | undefined, b: ChapterProgress | undefined): ChapterProgress {
  if (!a) return b!
  if (!b) return a
  const quiz = !a.quiz ? b.quiz : !b.quiz ? a.quiz : a.quiz.at >= b.quiz.at ? a.quiz : b.quiz
  return {
    seances: Math.max(a.seances || 0, b.seances || 0),
    ...(quiz ? { quiz } : {}),
    ouvertLe: later(a.ouvertLe, b.ouvertLe),
    finiLe: later(a.finiLe, b.finiLe),
    prochaine: (a.seances || 0) >= (b.seances || 0) ? a.prochaine : b.prochaine
  }
}

export function mergeState(local: LocalState, remote: Partial<LocalState>): LocalState {
  const rm = remote.methode && typeof remote.methode.concentration === 'number' ? (remote.methode as Methode) : null
  const methode = !local.methode ? rm : !rm ? local.methode : (rm.faitLe ?? 0) > (local.methode.faitLe ?? 0) ? rm : local.methode
  const progres: Record<string, ChapterProgress> = { ...local.progres }
  for (const [k, p] of Object.entries(remote.progres ?? {})) if (p && typeof p === 'object') progres[k] = mergeProgress(progres[k], p)
  const recent = [...new Set([...local.recent, ...(Array.isArray(remote.recent) ? remote.recent : [])])].slice(0, 8)
  const exos = { ...(local.exos ?? {}) }
  for (const [k, r] of Object.entries(remote.exos ?? {}))
    if (r && typeof r.score === 'number') {
      const l = exos[k]
      exos[k] = l ? { score: Math.max(l.score, r.score), at: Math.max(l.at, r.at || 0) } : r
    }
  return { methode, progres, recent, exos }
}

/** Le profil scolaire de l'élève connecté (null : pas connecté, tout est affiché). */
export function profilOf(auth: AuthState): ProfilScolaire | null {
  if (auth.status !== 'in') return null
  const u = auth.user
  return { niveau: u.niveau, voie: u.voie, specialites: u.specialites ?? [], serie: u.serie ?? '', langues: u.langues ?? [] }
}
