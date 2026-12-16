// Site : passer des fiches de révision (portail) à EcoleDirecte / Pronote (l'appli) et revenir, d'un clic.
// Le même sélecteur, au même endroit en haut, des deux côtés ; entre les deux pages, la pastille glisse
// d'un côté à l'autre (View Transitions entre documents : theme.css, « @view-transition »).

import type { MouseEvent, ReactNode } from 'react'
import { BookOpen, GraduationCap } from 'lucide-react'

export function AppSwitch({
  side,
  school,
  onSame,
  ecoleHref = '/ecole'
}: {
  /** Le côté affiché. */
  side: 'fiches' | 'ecole'
  school: 'ed' | 'pronote'
  /** Clic sur le côté déjà affiché (revenir à son accueil sans recharger). */
  onSame?: () => void
  /** Adresse du côté « école » : l'appli (/ecole), ou l'aperçu EcoleDirecte en lecture seule (/apercu). */
  ecoleHref?: string
}): ReactNode {
  const same = (target: 'fiches' | 'ecole') => (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (target === side && onSame) {
      e.preventDefault()
      onSame()
    }
  }
  return (
    <nav className="app-switch" aria-label="Fiches de révision ou mon école">
      <a href="/" className={side === 'fiches' ? 'on' : ''} aria-current={side === 'fiches' ? 'page' : undefined} onClick={same('fiches')}>
        <BookOpen size={16} />
        <span>Révisions</span>
      </a>
      <a href={ecoleHref} className={side === 'ecole' ? 'on' : ''} aria-current={side === 'ecole' ? 'page' : undefined} onClick={same('ecole')}>
        <GraduationCap size={16} />
        <span>{school === 'pronote' ? 'Pronote' : 'EcoleDirecte'}</span>
      </a>
    </nav>
  )
}
