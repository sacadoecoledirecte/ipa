import type { CSSProperties, ReactNode } from 'react'
import { Check, CloudOff, Loader2 } from 'lucide-react'
import { subjectHue } from '../../../shared/subjects'
import { fmtAgo } from '../lib/format'
import { isReadOnly } from '../lib/hooks'

/** Variables CSS de couleur pour une matière (--h = teinte). */
export function subjectVars(name: string, code?: string): CSSProperties {
  return { '--h': subjectHue(name, code) } as CSSProperties
}

export function SubjectDot({ name, code, size = 10 }: { name: string; code?: string; size?: number }): ReactNode {
  return <span className="subject-dot" style={{ ...subjectVars(name, code), width: size, height: size }} />
}

export function SubjectTag({ name, code }: { name: string; code?: string }): ReactNode {
  return (
    <span className="subject-tag" style={subjectVars(name, code)}>
      {name}
    </span>
  )
}

export function Spinner({ size = 18 }: { size?: number }): ReactNode {
  return <Loader2 className="spin" size={size} aria-label="Chargement" />
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }): ReactNode {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {children && <div className="empty-text">{children}</div>}
    </div>
  )
}

export function PageHeader({
  title,
  subtitle,
  children
}: {
  title: string
  subtitle?: ReactNode
  children?: ReactNode
}): ReactNode {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <div className="page-subtitle">{subtitle}</div>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  )
}

export function Card({
  title,
  icon,
  action,
  children,
  className = ''
}: {
  title?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}): ReactNode {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="card-head">
          <h2>
            {icon}
            {title}
          </h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function OfflineNote({ error, updatedAt }: { error: string | null; updatedAt: number | null }): ReactNode {
  if (!error) return null
  return (
    <div className="offline-note" title={error}>
      <CloudOff size={15} />
      <span>{updatedAt ? `Hors-ligne · dernière mise à jour ${fmtAgo(updatedAt)}` : error}</span>
    </div>
  )
}

export function ErrorNote({ error, onRetry }: { error: string; onRetry?: () => void }): ReactNode {
  return (
    <div className="error-note">
      <span>{error}</span>
      {onRetry && (
        <button className="btn btn-small" onClick={onRetry}>
          Réessayer
        </button>
      )}
    </div>
  )
}

export function DoneCheck({
  done,
  onChange,
  disabled,
  label
}: {
  done: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label: string
}): ReactNode {
  // Aperçu en lecture seule : on voit ce qui est fait, on le coche sur l'appareil qui a EcoleDirecte.
  const readOnly = isReadOnly()
  return (
    <button
      type="button"
      className={`done-check ${done ? 'is-done' : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!done)
      }}
      disabled={disabled || readOnly}
      aria-pressed={done}
      title={readOnly ? 'Lecture seule' : done ? 'Marquer comme non fait' : 'Marquer comme fait'}
      aria-label={label}
    >
      <Check size={13} strokeWidth={3} />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: Array<{ value: T; label: ReactNode }>
  onChange: (v: T) => void
}): ReactNode {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: ReactNode
  hint?: ReactNode
  disabled?: boolean
}): ReactNode {
  return (
    <label className={`toggle-row ${disabled ? 'disabled' : ''}`}>
      <div>
        <div className="toggle-label">{label}</div>
        {hint && <div className="toggle-hint">{hint}</div>}
      </div>
      <input
        type="checkbox"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}

/** Couleur d'une note sur 20 : rouge < 10, orange < 12, vert sinon. */
export function gradeTone(value: number | null, outOf = 20): 'bad' | 'mid' | 'good' | 'none' {
  if (value === null) return 'none'
  const v = (value / outOf) * 20
  if (v < 10) return 'bad'
  if (v < 12) return 'mid'
  return 'good'
}
