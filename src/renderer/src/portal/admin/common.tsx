// Page /admin : petits outils communs (bibliothèque chargée, messages, « Annuler », fenêtres, onglets).

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Images, LibraryBig, Undo2, Users, X } from 'lucide-react'
import type { Categorie, CouleurMatiere } from '../../../../shared/library'
import { Link } from '../Portal'
import { paths } from '../store'
import { adminApi, type AdminIndex } from './api'

export const NEW = 'nouvelle'
export const CATEGORIE_NAMES: Record<Categorie, string> = { 'tronc-commun': 'Tronc commun', specialite: 'Spécialité', option: 'Option' }
export const COULEUR_NAMES: Record<CouleurMatiere, string> = { mint: 'Menthe', sky: 'Ciel', pink: 'Rose', lemon: 'Citron', lilac: 'Lilas', peach: 'Pêche' }

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function useAdminIndex(): { index: AdminIndex | null; error: string | null; reload: () => void; setIndex: (i: AdminIndex) => void } {
  const [state, setState] = useState<{ index: AdminIndex | null; error: string | null }>({ index: null, error: null })
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    adminApi
      .index()
      .then((index) => alive && setState({ index, error: null }))
      .catch((e: unknown) => alive && setState((s) => ({ index: s.index, error: errorText(e) })))
    return () => {
      alive = false
    }
  }, [n])
  return { ...state, reload: useCallback(() => setN((x) => x + 1), []), setIndex: useCallback((index: AdminIndex) => setState({ index, error: null }), []) }
}

/** Message après une action (« Enregistré », ou l'erreur). */
export function useNotice(): [ReactNode, (ok: string | null, error?: string | null) => void] {
  const [n, setN] = useState<{ ok: string | null; error: string | null }>({ ok: null, error: null })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const show = useCallback((ok: string | null, error: string | null = null): void => {
    setN({ ok, error })
    clearTimeout(timer.current)
    if (ok) timer.current = setTimeout(() => setN({ ok: null, error: null }), 4000)
  }, [])
  const node = n.error ? (
    <p className="edit-notice error" role="alert">
      {n.error}
    </p>
  ) : n.ok ? (
    <p className="edit-notice ok" role="status">
      <Check size={16} /> {n.ok}
    </p>
  ) : null
  return [node, show]
}

/**
 * Petit message en bas de l'écran après une modification enregistrée tout de suite, avec « Annuler » pendant
 * quelques secondes. `undo` refait l'état d'avant (et l'enregistre).
 */
export function useUndoToast(): [ReactNode, (text: string, undo?: () => Promise<unknown> | void, error?: boolean) => void] {
  const [t, setT] = useState<{ text: string; undo?: () => Promise<unknown> | void; error?: boolean; n: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const show = useCallback((text: string, undo?: () => Promise<unknown> | void, error = false): void => {
    clearTimeout(timer.current)
    setT((old) => ({ text, undo, error, n: (old?.n ?? 0) + 1 }))
    timer.current = setTimeout(() => setT(null), error ? 9000 : 6500)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  const node = t ? (
    <div key={t.n} className={`edit-toast ${t.error ? 'error' : ''}`} role={t.error ? 'alert' : 'status'}>
      {!t.error && <Check size={16} />}
      <span>{t.text}</span>
      {t.undo && (
        <button
          type="button"
          className="edit-toast-undo"
          onClick={() => {
            const u = t.undo!
            setT(null)
            void u()
          }}
        >
          <Undo2 size={15} /> Annuler
        </button>
      )}
      <button type="button" className="edit-toast-close" aria-label="Fermer" onClick={() => setT(null)}>
        <X size={14} />
      </button>
    </div>
  ) : null
  return [node, show]
}

export function Badges({ modifiee, ajoutee, supprimee }: { modifiee?: number; ajoutee?: boolean; supprimee?: boolean }): ReactNode {
  return (
    <>
      {supprimee && <span className="edit-badge del">Supprimée</span>}
      {!supprimee && ajoutee && <span className="edit-badge add">Ajoutée</span>}
      {!supprimee && !ajoutee && !!modifiee && (
        <span className="edit-badge mod" title={`Modifiée le ${new Date(modifiee).toLocaleString('fr-FR')}`}>
          Modifiée
        </span>
      )}
    </>
  )
}

export function Crumbs({ children }: { children?: ReactNode }): ReactNode {
  return (
    <nav className="pt-crumbs" aria-label="Fil d’Ariane">
      <Link to={paths.admin()}>Administration</Link>
      {children}
    </nav>
  )
}

/** Les onglets de l'administration : bibliothèque, comptes, schémas. */
export function AdminTabs({ active }: { active: 'bibliotheque' | 'comptes' | 'schemas' }): ReactNode {
  const tabs = [
    { id: 'bibliotheque', label: 'Bibliothèque', icon: <LibraryBig size={17} />, to: paths.admin() },
    { id: 'comptes', label: 'Comptes', icon: <Users size={17} />, to: paths.adminComptes },
    { id: 'schemas', label: 'Schémas et images', icon: <Images size={17} />, to: paths.adminSchemas }
  ] as const
  return (
    <nav className="edit-tabs" aria-label="Administration">
      {tabs.map((t) => (
        <Link key={t.id} to={t.to} className={`edit-tab ${active === t.id ? 'active' : ''}`} aria-current={active === t.id ? 'page' : undefined}>
          {t.icon}
          {t.label}
        </Link>
      ))}
    </nav>
  )
}

/** Fenêtre par-dessus la page (Échap ou clic à côté : fermer). */
export function Dialog({ title, onClose, children, wide = false, foot }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    addEventListener('keydown', onKey)
    const before = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus()
    document.body.classList.add('edit-dialog-open')
    return () => {
      removeEventListener('keydown', onKey)
      document.body.classList.remove('edit-dialog-open')
      before?.focus?.()
    }
  }, [onClose])
  return (
    <div className="edit-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`edit-dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <header className="edit-dialog-head">
          <h2>{title}</h2>
          <button type="button" className="edit-icon" aria-label="Fermer" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="edit-dialog-body">{children}</div>
        {foot && <footer className="edit-dialog-foot">{foot}</footer>}
      </div>
    </div>
  )
}
