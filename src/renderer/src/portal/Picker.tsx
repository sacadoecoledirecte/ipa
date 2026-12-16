// Sélecteur de Sacado : remplace les listes déroulantes du navigateur (<select>) dans tout le portail.
// - Ordinateur : un bouton ; au clic, les choix se déroulent DANS la page (cartes avec icône), avec une animation.
// - Téléphone (≤ 760 px) : les mêmes cartes dans un panneau qui monte du bas, sur un fond noir à 50 %.
// - `inline` : peu de choix (la voie…) → les cartes directement, sans bouton.
// - `multiple` : plusieurs choix (les spécialités), avec un compteur « 2/3 ».

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, X } from 'lucide-react'
import './picker.css'

export interface PickOption {
  id: string
  label: string
  /** Pictogramme (lucide, emoji…) posé sur une pastille de couleur. */
  icon?: ReactNode
  /** Couleur de la pastille (une variable CSS : var(--pt-mint)…). */
  tint?: string
  /** Petit texte sous le nom (« bientôt »…). */
  hint?: string
  disabled?: boolean
}

interface Common {
  /** Titre du panneau (et nom du sélecteur pour les lecteurs d'écran). */
  label: string
  options: PickOption[]
  placeholder?: string
  /** Cartes directement dans la page (pas de bouton à ouvrir). */
  inline?: boolean
  /** Petites cartes (page /admin, listes longues). */
  compact?: boolean
  /** Pastilles rondes sur une ligne (les classes). */
  pills?: boolean
  className?: string
  id?: string
  invalid?: boolean
}

type Props =
  | (Common & { multiple?: undefined; value: string; onChange: (v: string) => void })
  | (Common & { multiple: { max: number }; value: string[]; onChange: (v: string[]) => void })

const MOBILE = '(max-width: 760px)'

function useMobile(): boolean {
  const [m, setM] = useState(() => typeof matchMedia === 'function' && matchMedia(MOBILE).matches)
  useEffect(() => {
    const q = matchMedia(MOBILE)
    const on = (): void => setM(q.matches)
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  return m
}

/** Pastille de couleur avec un pictogramme (aussi utilisée ailleurs : exercices…). */
export function PickIcon({ icon, tint }: { icon?: ReactNode; tint?: string }): ReactNode {
  if (!icon) return null
  return (
    <span className="pk-icon" style={tint ? { background: tint } : undefined} aria-hidden="true">
      {icon}
    </span>
  )
}

export function Picker(props: Props): ReactNode {
  const { label, options, placeholder = 'Choisis…', inline, compact, pills, className = '', invalid } = props
  const mobile = useMobile()
  const autoId = useId()
  const id = props.id ?? autoId
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const selected = props.multiple ? props.value : props.value ? [props.value] : []
  const max = props.multiple?.max ?? 1

  const close = (): void => {
    if (!open) return
    if (mobile) {
      setClosing(true)
      window.setTimeout(() => {
        setClosing(false)
        setOpen(false)
        trigger.current?.focus()
      }, reduced() ? 0 : 220)
    } else setOpen(false)
  }

  // Échap ferme ; un clic ailleurs dans la page aussi (ordinateur).
  useEffect(() => {
    if (!open || inline) return
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    const down = (e: PointerEvent): void => {
      if (!mobile && root.current && !root.current.contains(e.target as Node)) close()
    }
    document.addEventListener('keydown', key, true)
    document.addEventListener('pointerdown', down)
    return () => {
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('pointerdown', down)
    }
  })

  // Téléphone : le panneau va dans le portail (ses couleurs), et la page derrière ne défile plus.
  const host = (): HTMLElement => (root.current?.closest('.portal') as HTMLElement | null) ?? document.body
  useEffect(() => {
    if (!open || !mobile) return
    const el = host()
    const prev = el.style.overflow
    el.style.overflow = 'hidden'
    return () => {
      el.style.overflow = prev
    }
  }, [open, mobile])

  const choose = (o: PickOption): void => {
    if (o.disabled) return
    if (props.multiple) {
      const on = props.value.includes(o.id)
      if (!on && props.value.length >= max) return
      props.onChange(on ? props.value.filter((x) => x !== o.id) : [...props.value, o.id])
    } else {
      props.onChange(o.id)
      if (!inline) close()
    }
  }

  const list = (
    <div className={`pk-options ${compact ? 'compact' : ''} ${pills ? 'pills' : ''}`} role="group" aria-label={label}>
      {options.map((o, i) => {
        const on = selected.includes(o.id)
        const full = !!props.multiple && !on && selected.length >= max
        return (
          <button
            key={o.id}
            type="button"
            className={`pk-opt ${on ? 'on' : ''}`}
            aria-pressed={on}
            disabled={o.disabled || full}
            onClick={() => choose(o)}
            style={{ animationDelay: `${Math.min(i, 14) * 22}ms` }}
          >
            <PickIcon icon={o.icon} tint={o.tint} />
            <span className="pk-opt-text">
              <span className="pk-opt-label">{o.label}</span>
              {o.hint && <small>{o.hint}</small>}
            </span>
            <span className="pk-check" aria-hidden="true">
              <Check size={14} strokeWidth={3} />
            </span>
          </button>
        )
      })}
    </div>
  )

  if (inline) return <div className={`pk pk-inline ${className} ${invalid ? 'invalid' : ''}`}>{list}</div>

  const current = options.filter((o) => selected.includes(o.id))
  const summary = props.multiple ? (
    current.length ? (
      <span className="pk-chosen">
        {current.map((o) => (
          <span key={o.id} className="pk-mini">
            {o.label}
          </span>
        ))}
      </span>
    ) : (
      <span className="pk-placeholder">{placeholder}</span>
    )
  ) : current[0] ? (
    <>
      <PickIcon icon={current[0].icon} tint={current[0].tint} />
      <span className="pk-value">{current[0].label}</span>
    </>
  ) : (
    <span className="pk-placeholder">{placeholder}</span>
  )

  const multiFoot = props.multiple && (
    <div className="pk-foot">
      <span className="pk-count">
        {selected.length}/{max}
      </span>
      <button type="button" className="pt-btn pt-btn-dark" onClick={close}>
        Valider
      </button>
    </div>
  )

  return (
    <div ref={root} className={`pk ${open && !mobile ? 'open' : ''} ${className} ${invalid ? 'invalid' : ''}`}>
      <button
        ref={trigger}
        id={id}
        type="button"
        className="pk-trigger"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? close() : setOpen(true))}
      >
        {summary}
        {props.multiple && <span className="pk-count">{selected.length}/{max}</span>}
        <ChevronDown className="pk-chevron" size={18} aria-hidden="true" />
      </button>
      {!mobile && (
        <div className="pk-panel" inert={!open || undefined}>
          <div className="pk-panel-inner">
            {open && list}
            {open && multiFoot}
          </div>
        </div>
      )}
      {mobile &&
        open &&
        createPortal(
          <div className={`pk-sheet-wrap ${closing ? 'closing' : ''}`} onClick={close}>
            <div className="pk-sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
              <div className="pk-sheet-head">
                <b>{label}</b>
                <button type="button" className="pk-close" onClick={close} aria-label="Fermer">
                  <X size={20} />
                </button>
              </div>
              <div className="pk-sheet-body">{list}</div>
              {multiFoot}
            </div>
          </div>,
          host()
        )}
    </div>
  )
}

function reduced(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}
