// Aperçu EcoleDirecte : la copie de la dernière synchro, pour les appareils où EcoleDirecte ne marche pas
// (iPhone dans Safari, navigateur sans l'extension). Écrite par le cœur (core/apercu.ts) sur l'appareil qui a
// EcoleDirecte, compressée et chiffrée avec la clé de l'école liée au compte (core/linkCrypto.ts), affichée
// en lecture seule par l'interface habituelle de l'appli, à /apercu (renderer/src/apercuApi.ts). Le serveur ne
// garde que le texte chiffré. Jamais de messages ni de pièces jointes (seulement leurs noms).

import type { Account, DayEntry, GradesData, HomeworkSummary, Lesson, SchoolLifeEvent } from './types'

/** D'où vient la copie. */
export type ApercuSource = 'windows' | 'extension' | 'android' | 'ios' | 'web'

export const APERCU_SOURCES: readonly ApercuSource[] = ['windows', 'extension', 'android', 'ios', 'web']

/** « Mis à jour il y a 2 h depuis … » */
export const APERCU_SOURCE_LABEL: Record<ApercuSource, string> = {
  windows: 'ton PC (appli Windows)',
  extension: 'ton ordinateur (extension Sacado)',
  android: 'ton téléphone Android',
  ios: 'ton iPhone (appli Sacado)',
  web: 'ton ordinateur'
}

/** Au-delà, l'aperçu est signalé comme ancien. */
export const APERCU_OLD_MS = 3 * 86_400_000

/** Pas plus d'une copie (et d'une vérification) toutes les 15 minutes par appareil. */
export const APERCU_EVERY_MS = 15 * 60_000

/** Taille maximale du texte chiffré (le serveur refuse au-delà : server/accounts.mjs, APERCU_MAX). */
export const APERCU_MAX_CHARS = 400_000

export interface Apercu {
  v: 1
  /** Date de la synchro qui a produit la copie. */
  at: number
  source: ApercuSource
  /** Le compte tel que l'appli l'affiche (sans l'identifiant de connexion ni la photo). */
  compte: Account
  /** Liste des devoirs (avec « fait »), comme dans l'appli. */
  devoirs: HomeworkSummary[] | null
  /** Contenu des jours à venir qui ont des devoirs (texte des devoirs, séances ; fichiers joints : noms seulement). */
  jours: Record<string, DayEntry[]>
  /** Semaine en cours et suivante (le week-end : les deux semaines qui viennent). */
  edt: { du: string; au: string; cours: Lesson[] } | null
  notes: GradesData | null
  vieScolaire: SchoolLifeEvent[] | null
  /** Couleurs des matières choisies dans l'appli. */
  couleurs: Record<string, number>
}

/** Résultat d'un envoi demandé (core/apercu.ts). */
export type ApercuPushResult = 'sent' | 'same' | 'off' | 'skip' | 'error'
