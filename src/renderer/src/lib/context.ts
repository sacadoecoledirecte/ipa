import { createContext, useContext } from 'react'
import type { Account, Page, Settings } from '../../../shared/types'

export interface AppContextValue {
  account: Account
  photo: string | null
  page: Page
  navigate: (page: Page, params?: Record<string, string>) => void
  /**
   * Bouton « ← Retour » d'une sous-page : revient en arrière dans l'historique si l'on vient bien de
   * cette page (comme le bouton retour du téléphone), sinon l'ouvre (lien direct, page rechargée).
   */
  back: (page: Page, params?: Record<string, string>) => void
  /** Paramètres optionnels de la page (ex. date ciblée pour l'emploi du temps). */
  params: Record<string, string>
  hasModule: (code: string) => boolean
  settings: Settings | null
  openPalette: () => void
}

export const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const v = useContext(AppContext)
  if (!v) throw new Error('AppContext manquant')
  return v
}
