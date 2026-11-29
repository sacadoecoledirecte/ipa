import { marked } from 'marked'
import { useMemo, type ReactNode } from 'react'
import { Html, sanitize } from './Html'

marked.setOptions({ gfm: true, breaks: false })

/** Affiche du Markdown (fiches générées par l'IA), nettoyé comme le reste du HTML. */
export function Markdown({ text, className = '' }: { text: string; className?: string }): ReactNode {
  const html = useMemo(() => marked.parse(text, { async: false }) as string, [text])
  return <Html html={html} className={`markdown ${className}`} />
}

/**
 * Petit texte d'un bloc de fiche : **gras**, *italique*, `code` sur la ligne ; un bloc de code
 * (```) ou plusieurs paragraphes passent en Markdown complet. Toujours nettoyé (DOMPurify).
 */
export function Md({ text }: { text: string }): ReactNode {
  const block = text.includes('```') || /\n\s*\n|\n\s*[-*\d]/.test(text)
  const html = useMemo(
    () => sanitize(block ? (marked.parse(text, { async: false }) as string) : (marked.parseInline(text, { async: false }) as string)),
    [text, block]
  )
  return block ? <div className="md-block" dangerouslySetInnerHTML={{ __html: html }} /> : <span dangerouslySetInnerHTML={{ __html: html }} />
}
