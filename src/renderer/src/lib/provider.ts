// Nom du logiciel de l'établissement, pour les textes de l'interface (« sur Pronote », « d'EcoleDirecte »).

import type { Account } from '../../../shared/types'

export function providerName(account?: Account | null): 'Pronote' | 'EcoleDirecte' {
  return account?.provider === 'pronote' ? 'Pronote' : 'EcoleDirecte'
}

/** « de Pronote » / « d’EcoleDirecte ». */
export function ofProvider(account?: Account | null): string {
  return account?.provider === 'pronote' ? 'de Pronote' : 'd’EcoleDirecte'
}

export function isPronote(account?: Account | null): boolean {
  return account?.provider === 'pronote'
}
