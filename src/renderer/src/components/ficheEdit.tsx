// Fiche modifiable sur place (éditeur de la page /admin) : FicheSheet dessine chaque bloc exactement comme pour
// les élèves ; quand un éditeur fournit le contexte ci-dessous, chaque texte (<T>) devient modifiable là où il
// est affiché, et de petits boutons (<Add>, <Del>) permettent d'ajouter ou d'enlever une ligne, une colonne…
// Sans contexte (élèves, applis, impression), <T> affiche simplement le texte : rien ne change pour eux.
//
// Le texte est gardé en Markdown court (**gras**, *italique*, `code`) : la saisie se fait dans un élément
// contentEditable, converti à chaque frappe.

import { marked } from 'marked'
import { createContext, useContext, useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Plus, X } from 'lucide-react'
import { sanitize } from './Html'
import { Md } from './Markdown'

export type EditPath = Array<string | number>

/** Ce que l'éditeur donne à un bloc : modifier une valeur du bloc, ajouter ou enlever un élément d'une liste. */
export interface BlockEdit {
  /** Identifiant du bloc dans l'éditeur (pour retrouver un champ à remettre au premier plan). */
  id: string
  set(path: EditPath, value: unknown): void
  insert(path: EditPath, at: number, value: unknown): void
  remove(path: EditPath, at: number): void
}

const Ctx = createContext<BlockEdit | null>(null)
export const BlockEditProvider = Ctx.Provider

/** Le bloc est-il en cours de modification ? (montrer aussi les champs vides) */
export function useBlockEdit(): BlockEdit | null {
  return useContext(Ctx)
}

// ------------------------------------------------------------ Markdown ↔ HTML

/** Texte (Markdown court) → HTML affiché dans le champ. `multi` : paragraphes séparés par une ligne vide. */
function toHtml(text: string, multi: boolean): string {
  if (!multi) return sanitize(marked.parseInline(text, { async: false }) as string)
  const paras = text.split(/\n\s*\n/)
  return paras.map((p) => `<p>${sanitize(marked.parseInline(p.trim(), { async: false }) as string) || '<br>'}</p>`).join('')
}

const INLINE: Record<string, [string, string]> = { B: ['**', '**'], STRONG: ['**', '**'], I: ['*', '*'], EM: ['*', '*'], CODE: ['`', '`'] }

/** HTML du champ → Markdown court (gras, italique, code ; le reste devient du texte). */
export function fromHtml(root: HTMLElement, multi: boolean): string {
  const walk = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? '').replace(/ /g, ' ')
    if (n.nodeType !== Node.ELEMENT_NODE) return ''
    const el = n as HTMLElement
    const inner = [...el.childNodes].map(walk).join('')
    if (el.tagName === 'BR') return '\n'
    const mark = INLINE[el.tagName]
    if (mark) {
      // « ** gras ** » ne serait pas reconnu : les espaces restent dehors.
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!
      return m[2] ? `${m[1]}${mark[0]}${m[2]}${mark[1]}${m[3]}` : inner
    }
    if (el.tagName === 'P' || el.tagName === 'DIV') return `\n\n${inner}\n\n`
    return inner
  }
  let out = [...root.childNodes].map(walk).join('')
  if (multi) out = out.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n')
  else out = out.replace(/\s*\n\s*/g, ' ')
  return out.replace(/\*\*\*\*/g, '').replace(/^\s+|\s+$/g, '')
}

// ------------------------------------------------------------ Champ à placer au premier plan

let pendingFocus: { key: string; end: boolean } | null = null

/** Après un ajout (Entrée) ou une suppression (Retour arrière) : le champ à placer au premier plan. */
export function focusLater(blockId: string, path: EditPath, end = false): void {
  pendingFocus = { key: `${blockId}:${path.join('.')}`, end }
}

function placeCaret(el: HTMLElement, end: boolean): void {
  el.focus()
  const sel = window.getSelection()
  if (!sel) return
  const r = document.createRange()
  r.selectNodeContents(el)
  r.collapse(!end)
  sel.removeAllRanges()
  sel.addRange(r)
}

function caretAt(el: HTMLElement, where: 'start' | 'end'): boolean {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return false
  const r = sel.getRangeAt(0)
  const probe = document.createRange()
  probe.selectNodeContents(el)
  if (where === 'start') probe.setEnd(r.startContainer, r.startOffset)
  else probe.setStart(r.endContainer, r.endOffset)
  return probe.toString().length === 0
}

// ------------------------------------------------------------ Un texte

/** Un élément de liste : Entrée en ajoute un après, Retour arrière sur un élément vide l'enlève. */
export interface ListItemOf {
  /** Chemin de la liste dans le bloc. */
  list: EditPath
  i: number
  /** Élément objet ({ term, definition }…) : le champ de ce texte. */
  field?: string
  /** Nouvel élément (sinon : un texte vide). Obligatoire pour une liste d'objets. */
  make?: () => unknown
}

interface TProps {
  /** La valeur affichée. */
  v: string
  /** Son chemin dans le bloc (sans chemin : jamais modifiable). */
  at?: EditPath
  /** Texte d'aide quand le champ est vide (éditeur seulement). */
  ph?: string
  /** Plusieurs paragraphes (Entrée = nouveau paragraphe). */
  multi?: boolean
  /** Texte brut, sans mise en forme (code, langue…). */
  plain?: boolean
  item?: ListItemOf
}

/** Un texte de la fiche : affiché (élèves), ou modifiable sur place (éditeur). */
export function T({ v, at, ph, multi = false, plain = false, item }: TProps): ReactNode {
  const ed = useBlockEdit()
  if (!ed || !at) return plain ? v : <Md text={v} />
  return <EditableText ed={ed} v={v} at={at} ph={ph} multi={multi} plain={plain} item={item} />
}

function isBlank(v: unknown): boolean {
  if (typeof v === 'string') return !v.trim()
  if (Array.isArray(v)) return v.every(isBlank)
  if (v && typeof v === 'object') return Object.values(v).every(isBlank)
  return true
}

function EditableText({ ed, v, at, ph, multi = false, plain = false, item }: TProps & { ed: BlockEdit; at: EditPath }): ReactNode {
  const ref = useRef<HTMLElement>(null)
  const last = useRef<string | null>(null)
  const key = `${ed.id}:${at.join('.')}`

  // Le contenu n'est réécrit que si la valeur a changé ailleurs (annuler, autre champ) : le curseur reste en place.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (last.current !== v) {
      if (plain) el.textContent = v
      else el.innerHTML = toHtml(v, multi)
      last.current = v
    }
    if (pendingFocus?.key === key) {
      const end = pendingFocus.end
      pendingFocus = null
      placeCaret(el, end)
    }
  })

  const read = (): string => {
    const el = ref.current!
    return plain ? (el.innerText ?? '').replace(/\n$/, '') : fromHtml(el, multi)
  }

  const onInput = (): void => {
    const next = read()
    last.current = next
    ed.set(at, next)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const el = ref.current!
    // Pas de souligné ni d'autre mise en forme que gras / italique.
    if ((e.ctrlKey || e.metaKey) && ['u', 'U'].includes(e.key)) {
      e.preventDefault()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !multi && !plain) {
      e.preventDefault()
      if (!item) return
      // Nouvel élément après celui-ci, avec la suite du texte si le curseur est au milieu.
      const list = item.list
      const blank = item.make ? item.make() : ''
      ed.insert(list, item.i + 1, blank)
      focusLater(ed.id, [...list, item.i + 1, ...(item.field ? [item.field] : [])])
      return
    }
    if (e.key === 'Enter' && e.shiftKey && !multi && !plain) {
      // Pas de retour à la ligne dans un texte d'une ligne.
      e.preventDefault()
      return
    }
    if (e.key === 'Backspace' && item && !read() && caretAt(el, 'start')) {
      e.preventDefault()
      ed.remove(item.list, item.i)
      if (item.i > 0) focusLater(ed.id, [...item.list, item.i - 1, ...(item.field ? [item.field] : [])], true)
      return
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLElement>): void => {
    // Texte seul : pas de styles ni d'images venus d'ailleurs.
    e.preventDefault()
    let text = e.clipboardData.getData('text/plain')
    if (!multi && !plain) text = text.replace(/\s*\n\s*/g, ' ')
    document.execCommand('insertText', false, text)
  }

  const Tag = multi ? 'div' : 'span'
  return (
    <Tag
      ref={ref as never}
      className={`edit-text${multi ? ' multi' : ''}${plain ? ' plain' : ''}`}
      contentEditable={plain ? ('plaintext-only' as never) : true}
      suppressContentEditableWarning
      spellCheck
      data-ph={ph ?? 'Écris ici…'}
      data-empty={v.trim() ? undefined : ''}
      data-edit-key={key}
      onInput={onInput}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      role="textbox"
      aria-multiline={multi || plain}
      aria-label={ph ?? 'Texte'}
    />
  )
}

// ------------------------------------------------------------ Ajouter, enlever

/** Bouton « + ligne » (éditeur seulement). */
export function Add({ at, make, label, index }: { at: EditPath; make: () => unknown; label: string; index?: number }): ReactNode {
  const ed = useBlockEdit()
  if (!ed) return null
  return (
    <button
      type="button"
      className="edit-add"
      contentEditable={false}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => ed.insert(at, index ?? Number.MAX_SAFE_INTEGER, make())}
    >
      <Plus size={14} /> {label}
    </button>
  )
}

/** Petit × pour enlever un élément d'une liste (éditeur seulement). */
export function Del({ at, i, label = 'Enlever' }: { at: EditPath; i: number; label?: string }): ReactNode {
  const ed = useBlockEdit()
  if (!ed) return null
  return (
    <button type="button" className="edit-del" contentEditable={false} title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={() => ed.remove(at, i)}>
      <X size={13} />
    </button>
  )
}

export { isBlank }
