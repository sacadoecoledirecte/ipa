import DOMPurify from 'dompurify'
import { useMemo, type MouseEvent, type ReactNode } from 'react'
import { api } from '../lib/hooks'

// Le contenu des devoirs et des messages est du HTML écrit dans l'éditeur d'EcoleDirecte.
// On le nettoie (scripts, formulaires, styles inline qui cassent le thème sombre…).
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

const CONFIG = {
  FORBID_TAGS: ['style', 'script', 'iframe', 'form', 'input', 'button', 'textarea', 'select', 'object', 'embed', 'link', 'meta'],
  FORBID_ATTR: ['style', 'class', 'id', 'color', 'bgcolor', 'face', 'size', 'width', 'height', 'align'],
  ALLOW_DATA_ATTR: false
}

export function sanitize(html: string): string {
  return DOMPurify.sanitize(html, CONFIG)
}

export function isBlankHtml(html: string | undefined): boolean {
  if (!html) return true
  return sanitize(html).replace(/<[^>]+>/g, '').replace(/&nbsp;|\s/g, '') === ''
}

export function Html({ html, className = '' }: { html: string; className?: string }): ReactNode {
  const clean = useMemo(() => sanitize(html), [html])
  const onClick = (e: MouseEvent<HTMLDivElement>): void => {
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    e.preventDefault()
    const href = a.getAttribute('href')
    if (href) void api().app.openExternal(href).catch(() => undefined)
  }
  return <div className={`rich ${className}`} onClick={onClick} dangerouslySetInnerHTML={{ __html: clean }} />
}
