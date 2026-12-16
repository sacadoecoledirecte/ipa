// Page /admin/<niveau>/<matiere> : la matière comme un explorateur de fichiers. Les catégories sont des
// dossiers qu'on ouvre (flèche) ; on glisse les fiches d'une catégorie à l'autre ou pour changer leur ordre,
// et on glisse les catégories pour les ranger. Chaque changement est enregistré tout de suite, avec « Annuler »
// pendant quelques secondes. Clavier : Alt + ↑ / ↓ déplace la fiche ou la catégorie sélectionnée.

import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Clapperboard,
  Clock,
  Eye,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Pencil,
  RotateCcw,
  Trash2
} from 'lucide-react'
import { NIVEAUX, themesOf } from '../../../../shared/library'
import { SubjectBanner, subjectColor } from '../Illustrations'
import { Link, Loading, useGo } from '../Portal'
import { paths } from '../store'
import { adminApi, type AdminChapitre, type AdminMatiere, type Rangement } from './api'
import { Badges, Crumbs, errorText, NEW, useAdminIndex, useUndoToast } from './common'
import { MatiereDialog } from './MatiereDialog'

/** Les fiches sans catégorie (ou d'une catégorie inconnue) : un dossier à part, qu'on ne renomme pas. */
const SANS = '\u0000sans'

function rangementOf(m: AdminMatiere): Rangement {
  const live = m.chapitres.filter((c) => !c.supprimee)
  return {
    categories: themesOf({ categories: m.categories, chapitres: live }),
    chapitres: live.map((c) => c.id),
    themes: Object.fromEntries(live.map((c) => [c.id, c.theme ?? '']))
  }
}

type Drag = { kind: 'fiche'; id: string } | { kind: 'cat'; name: string }
type Drop = { kind: 'fiche'; id: string; after: boolean } | { kind: 'cat'; name: string; after: boolean } | { kind: 'into'; name: string }

export function Explorer({ niveau, matiere }: { niveau: string; matiere: string }): ReactNode {
  const { index, error, reload } = useAdminIndex()
  const go = useGo()
  const m = index?.niveaux.find((n) => n.id === niveau)?.matieres.find((x) => x.id === matiere) ?? null
  const [r, setR] = useState<Rangement | null>(null)
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [drag, setDrag] = useState<Drag | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, showToast] = useUndoToast()
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  // Le rangement vient de la bibliothèque (une fois, puis après chaque rechargement).
  useEffect(() => {
    if (m) setR(rangementOf(m))
  }, [m])
  // Au début, toutes les catégories sont ouvertes s'il y en a peu.
  const firstOpen = useRef(false)
  useEffect(() => {
    if (!r || firstOpen.current) return
    firstOpen.current = true
    if (r.categories.length <= 4) setOpen(new Set([...r.categories, SANS]))
  }, [r])

  const byId = useMemo(() => new Map((m?.chapitres ?? []).map((c) => [c.id, c])), [m])
  // Une fiche glissée au-dessus d'un dossier fermé l'ouvre après un instant.
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    clearTimeout(hoverTimer.current)
    if (drop?.kind === 'into' && !open.has(drop.name)) hoverTimer.current = setTimeout(() => setOpen((o) => new Set([...o, drop.name])), 700)
    return () => clearTimeout(hoverTimer.current)
  }, [drop, open])

  if (!index || !r) return <Loading error={error} />
  if (!m)
    return (
      <div className="pt-card pt-error">
        <b>Cette matière n’existe pas.</b> <Link to={paths.admin()}>Retour</Link>
      </div>
    )
  const nomNiveau = NIVEAUX.find((n) => n.id === niveau)?.nom ?? niveau
  const deleted = m.chapitres.filter((c) => c.supprimee)

  // Les dossiers : chaque catégorie avec ses fiches dans l'ordre, puis « Sans catégorie » s'il en faut.
  const folderOf = (id: string): string => (r.categories.includes(r.themes[id] ?? '') ? r.themes[id]! : SANS)
  const folders = [...r.categories, ...(r.chapitres.some((id) => folderOf(id) === SANS) ? [SANS] : [])].map((name) => ({
    name,
    ids: r.chapitres.filter((id) => folderOf(id) === name)
  }))
  const label = (name: string): string => (name === SANS ? 'Sans catégorie' : name)

  /** Enregistre un nouveau rangement (dans l'ordre des demandes) ; « Annuler » remet le précédent. */
  const apply = (next: Rangement, message: string): void => {
    const before = r
    setR(next)
    const save = (target: Rangement): Promise<unknown> =>
      (queue.current = queue.current
        .catch(() => undefined)
        .then(() => adminApi.ranger(niveau, matiere, target))
        .catch((e: unknown) => {
          setR(before)
          showToast(`Pas enregistré : ${errorText(e)}`, undefined, true)
        }))
    void save(next)
    showToast(message, () => {
      setR(before)
      void save(before)
    })
  }

  const moveFiche = (id: string, to: Drop): void => {
    let target: string
    let order = r.chapitres.filter((x) => x !== id)
    if (to.kind === 'fiche') {
      if (to.id === id) return
      target = folderOf(to.id)
      const at = order.indexOf(to.id) + (to.after ? 1 : 0)
      order = [...order.slice(0, at), id, ...order.slice(at)]
    } else {
      // Dans un dossier : à la fin de ses fiches.
      target = to.name
      const last = order.filter((x) => folderOf(x) === target).pop()
      const at = last ? order.indexOf(last) + 1 : order.length
      order = [...order.slice(0, at), id, ...order.slice(at)]
    }
    const themes = { ...r.themes, [id]: target === SANS ? '' : target }
    const moved = folderOf(id) !== target
    if (!moved && order.join() === r.chapitres.join()) return
    const titre = byId.get(id)?.titre ?? 'La fiche'
    apply({ ...r, chapitres: order, themes }, moved ? `« ${titre} » rangée dans ${target === SANS ? 'Sans catégorie' : `« ${target} »`}.` : `Ordre des fiches enregistré.`)
    if (moved) setOpen((o) => new Set([...o, target]))
  }

  const moveCat = (name: string, to: Drop): void => {
    if (to.kind !== 'cat' || to.name === name || name === SANS || to.name === SANS) return
    const cats = r.categories.filter((c) => c !== name)
    const at = cats.indexOf(to.name) + (to.after ? 1 : 0)
    const next = [...cats.slice(0, at), name, ...cats.slice(at)]
    if (next.join('\u0001') === r.categories.join('\u0001')) return
    apply({ ...r, categories: next }, 'Ordre des catégories enregistré.')
  }

  /** Alt + ↑ / ↓, et les petites flèches : une place plus haut ou plus bas. */
  const nudgeFiche = (id: string, d: -1 | 1): void => {
    const f = folders.find((x) => x.ids.includes(id))!
    const i = f.ids.indexOf(id)
    const j = i + d
    if (j < 0 || j >= f.ids.length) return
    moveFiche(id, { kind: 'fiche', id: f.ids[j]!, after: d > 0 })
    focusLater(`fiche-${id}`)
  }
  const nudgeCat = (name: string, d: -1 | 1): void => {
    const i = r.categories.indexOf(name)
    const j = i + d
    if (i < 0 || j < 0 || j >= r.categories.length) return
    moveCat(name, { kind: 'cat', name: r.categories[j]!, after: d > 0 })
    focusLater(`cat-${name}`)
  }

  const renameCat = (from: string, to: string): void => {
    setRenaming(null)
    const name = to.trim()
    if (!name || name === from) return
    if (r.categories.includes(name)) return showToast(`Une catégorie s’appelle déjà « ${name} ».`, undefined, true)
    const themes = Object.fromEntries(Object.entries(r.themes).map(([id, t]) => [id, t === from ? name : t]))
    apply({ ...r, categories: r.categories.map((c) => (c === from ? name : c)), themes }, `Catégorie renommée en « ${name} ».`)
    setOpen((o) => new Set([...o].map((x) => (x === from ? name : x))))
  }

  const addCat = (raw: string): void => {
    setAdding(false)
    const name = raw.trim()
    if (!name) return
    if (r.categories.includes(name)) return showToast(`Une catégorie s’appelle déjà « ${name} ».`, undefined, true)
    apply({ ...r, categories: [...r.categories, name] }, `Catégorie « ${name} » ajoutée.`)
    setOpen((o) => new Set([...o, name]))
  }

  const deleteCat = (name: string): void => apply({ ...r, categories: r.categories.filter((c) => c !== name) }, `Catégorie « ${name} » supprimée.`)

  const act = async (what: () => Promise<unknown>, done: string): Promise<void> => {
    setBusy(true)
    try {
      await queue.current.catch(() => undefined)
      await what()
      showToast(done)
      reload()
    } catch (e) {
      showToast(errorText(e), undefined, true)
    } finally {
      setBusy(false)
    }
  }

  // ----- Glisser-déposer

  const onDragStart = (e: DragEvent, d: Drag): void => {
    e.stopPropagation()
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', d.kind === 'fiche' ? d.id : d.name)
    setDrag(d)
  }
  const onDragEnd = (): void => {
    setDrag(null)
    setDrop(null)
  }
  const half = (e: DragEvent): boolean => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return e.clientY > box.top + box.height / 2
  }
  const overFiche = (e: DragEvent, id: string): void => {
    if (drag?.kind !== 'fiche') return
    e.preventDefault()
    e.stopPropagation()
    const d: Drop = { kind: 'fiche', id, after: half(e) }
    if (drop?.kind !== 'fiche' || drop.id !== id || drop.after !== d.after) setDrop(d)
  }
  const overFolder = (e: DragEvent, name: string): void => {
    if (!drag) return
    e.preventDefault()
    e.stopPropagation()
    if (drag.kind === 'fiche') {
      if (drop?.kind !== 'into' || drop.name !== name) setDrop({ kind: 'into', name })
    } else if (name !== SANS) {
      const d: Drop = { kind: 'cat', name, after: half(e) }
      if (drop?.kind !== 'cat' || drop.name !== name || drop.after !== d.after) setDrop(d)
    }
  }
  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    if (drag && drop) {
      if (drag.kind === 'fiche') moveFiche(drag.id, drop)
      else moveCat(drag.name, drop)
    }
    onDragEnd()
  }
  const toggle = (name: string): void =>
    setOpen((o) => {
      const n = new Set(o)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      return n
    })
  const allOpen = folders.every((f) => open.has(f.name))

  const look = { id: m.id, couleur: m.couleur, icone: m.icone, icone2: m.icone2 }

  return (
    <div className="edit-page">
      <Crumbs>
        <span aria-hidden="true">›</span>
        <span>
          {m.nom} · {nomNiveau}
        </span>
      </Crumbs>
      <section className="pt-page-head pt-subject-head edit-explorer-head" style={{ background: subjectColor(look) }}>
        <SubjectBanner id={m.id} m={look} />
        <h1>{m.nom}</h1>
        <p>
          {nomNiveau} · {r.chapitres.length} fiche{r.chapitres.length > 1 ? 's' : ''} · {r.categories.length} catégorie{r.categories.length > 1 ? 's' : ''}
          <Badges modifiee={m.modifiee} ajoutee={m.ajoutee} supprimee={m.supprimee} />
        </p>
        <button type="button" className="edit-pencil" title="Modifier la matière" aria-label="Modifier la matière" onClick={() => setEditing(true)}>
          <Pencil size={17} />
        </button>
      </section>

      <div className="edit-explorer-bar">
        <button type="button" className="pt-btn edit-small pt-btn-dark" onClick={() => setAdding(true)}>
          <FolderPlus size={15} /> Catégorie
        </button>
        <Link to={`${paths.admin(niveau, matiere, NEW)}`} className="pt-btn edit-small">
          <FilePlus2 size={15} /> Fiche
        </Link>
        <button type="button" className="pt-btn edit-small" onClick={() => setOpen(allOpen ? new Set() : new Set(folders.map((f) => f.name)))}>
          {allOpen ? <Folder size={15} /> : <FolderOpen size={15} />} {allOpen ? 'Tout fermer' : 'Tout ouvrir'}
        </button>
        <span className="edit-grow" />
        {!m.supprimee && (
          <Link to={paths.subject(niveau, matiere)} className="pt-btn edit-small">
            <Eye size={15} /> Voir comme un élève
          </Link>
        )}
      </div>
      <p className="pt-sub edit-explorer-help">
        Glisse une fiche (<GripVertical size={13} />) dans une autre catégorie ou à une autre place, et une catégorie pour changer leur ordre. Clique sur
        une fiche pour la modifier.
      </p>

      <ul className="edit-tree" role="tree" aria-label={`Catégories et fiches de ${m.nom}`} onDragOver={(e) => drag && e.preventDefault()} onDrop={onDrop}>
        {folders.map((f, fi) => {
          const isOpen = open.has(f.name)
          const dropCls =
            drop?.kind === 'into' && drop.name === f.name ? 'drop-into' : drop?.kind === 'cat' && drop.name === f.name ? (drop.after ? 'drop-after' : 'drop-before') : ''
          return (
            <li key={f.name} role="treeitem" aria-expanded={isOpen} className={`edit-folder ${isOpen ? 'open' : ''} ${drag?.kind === 'cat' && drag.name === f.name ? 'dragging' : ''}`}>
              <div
                className={`edit-folder-row ${dropCls}`}
                draggable={f.name !== SANS && renaming !== f.name}
                onDragStart={(e) => onDragStart(e, { kind: 'cat', name: f.name })}
                onDragEnd={onDragEnd}
                onDragOver={(e) => overFolder(e, f.name)}
                onDrop={onDrop}
              >
                <span className="edit-grip" aria-hidden="true">
                  {f.name !== SANS && <GripVertical size={16} />}
                </span>
                <button
                  type="button"
                  className="edit-folder-toggle"
                  data-focus={`cat-${f.name}`}
                  aria-label={`${isOpen ? 'Fermer' : 'Ouvrir'} ${label(f.name)}`}
                  onClick={() => toggle(f.name)}
                  onKeyDown={(e: KeyboardEvent) => {
                    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                      e.preventDefault()
                      nudgeCat(f.name, e.key === 'ArrowUp' ? -1 : 1)
                    }
                  }}
                >
                  <ChevronRight size={18} className="edit-chevron" />
                  {isOpen ? <FolderOpen size={20} /> : <Folder size={20} />}
                </button>
                {renaming === f.name ? (
                  <NameInput initial={f.name} onDone={(v) => renameCat(f.name, v)} onCancel={() => setRenaming(null)} label="Nouveau nom de la catégorie" />
                ) : (
                  <button type="button" className={`edit-folder-name ${f.name === SANS ? 'sans' : ''}`} onClick={() => toggle(f.name)} onDoubleClick={() => f.name !== SANS && setRenaming(f.name)}>
                    {label(f.name)}
                  </button>
                )}
                <span className="edit-folder-count">
                  {f.ids.length} fiche{f.ids.length > 1 ? 's' : ''}
                </span>
                <span className="edit-row-actions">
                  {f.name !== SANS && (
                    <>
                      <button type="button" className="edit-icon" title="Monter" aria-label="Monter la catégorie" disabled={fi === 0} onClick={() => nudgeCat(f.name, -1)}>
                        <ArrowUp size={15} />
                      </button>
                      <button
                        type="button"
                        className="edit-icon"
                        title="Descendre"
                        aria-label="Descendre la catégorie"
                        disabled={fi >= r.categories.length - 1}
                        onClick={() => nudgeCat(f.name, 1)}
                      >
                        <ArrowDown size={15} />
                      </button>
                    </>
                  )}
                  <Link
                    to={`${paths.admin(niveau, matiere, NEW)}${f.name === SANS ? '' : `?categorie=${encodeURIComponent(f.name)}`}`}
                    className="edit-icon"
                    title="Nouvelle fiche dans cette catégorie"
                    aria-label={`Nouvelle fiche dans ${label(f.name)}`}
                  >
                    <FilePlus2 size={15} />
                  </Link>
                  {f.name !== SANS && (
                    <>
                      <button type="button" className="edit-icon" title="Renommer" aria-label={`Renommer ${f.name}`} onClick={() => setRenaming(f.name)}>
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="edit-icon danger"
                        title={f.ids.length ? 'Range d’abord ses fiches ailleurs' : 'Supprimer la catégorie'}
                        aria-label={`Supprimer ${f.name}`}
                        disabled={f.ids.length > 0}
                        onClick={() => deleteCat(f.name)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </span>
              </div>
              {isOpen && (
                <ul role="group" className="edit-fiches" onDragOver={(e) => overFolder(e, f.name)} onDrop={onDrop}>
                  {f.ids.map((id, i) => {
                    const c = byId.get(id)
                    if (!c) return null
                    const dCls = drop?.kind === 'fiche' && drop.id === id ? (drop.after ? 'drop-after' : 'drop-before') : ''
                    return (
                      <FicheRow
                        key={id}
                        c={c}
                        cls={`${dCls} ${drag?.kind === 'fiche' && drag.id === id ? 'dragging' : ''}`}
                        to={paths.admin(niveau, matiere, id)}
                        first={i === 0}
                        last={i === f.ids.length - 1}
                        busy={busy}
                        onDragStart={(e) => onDragStart(e, { kind: 'fiche', id })}
                        onDragEnd={onDragEnd}
                        onDragOver={(e) => overFiche(e, id)}
                        onDrop={onDrop}
                        onNudge={(d) => nudgeFiche(id, d)}
                        onOpen={() => go(paths.admin(niveau, matiere, id))}
                        onDelete={() => {
                          if (!confirm(`Supprimer la fiche « ${c.titre} » ? Les élèves ne la verront plus.`)) return
                          void act(() => adminApi.deleteFiche(niveau, matiere, id), 'Fiche supprimée.')
                        }}
                      />
                    )
                  })}
                  {!f.ids.length && <li className="edit-empty">{drag?.kind === 'fiche' ? 'Dépose la fiche ici' : 'Aucune fiche : glisses-en une ici, ou crée-en une.'}</li>}
                </ul>
              )}
            </li>
          )
        })}
        {adding ? (
          <li className="edit-folder">
            <div className="edit-folder-row">
              <span className="edit-grip" />
              <FolderPlus size={20} />
              <NameInput initial="" onDone={addCat} onCancel={() => setAdding(false)} label="Nom de la nouvelle catégorie" placeholder="Nom de la catégorie" />
            </div>
          </li>
        ) : (
          <li className="edit-folder-add">
            <button type="button" className="edit-add" onClick={() => setAdding(true)}>
              <FolderPlus size={15} /> Nouvelle catégorie
            </button>
          </li>
        )}
      </ul>

      {deleted.length > 0 && (
        <section className="edit-deleted">
          <h3 className="edit-h3">Fiches supprimées</h3>
          <ul className="edit-list">
            {deleted.map((c) => (
              <li key={c.id} className="edit-list-item gone">
                <span className="edit-fiche-text">
                  <b>{c.titre}</b>
                </span>
                <button type="button" className="pt-btn edit-small" disabled={busy} onClick={() => void act(() => adminApi.restore(`${niveau}/${matiere}/${c.id}`), 'Fiche remise.')}>
                  <RotateCcw size={14} /> Remettre
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing && (
        <MatiereDialog
          niveau={niveau}
          m={m}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            showToast('Matière enregistrée.')
            reload()
          }}
          onDeleted={() => go(paths.admin())}
        />
      )}
      {toast}
    </div>
  )
}

/** Après un déplacement au clavier, le même élément garde la main. */
function focusLater(key: string): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`)?.focus())
}

function NameInput({ initial, onDone, onCancel, label, placeholder }: { initial: string; onDone: (v: string) => void; onCancel: () => void; label: string; placeholder?: string }): ReactNode {
  const [v, setV] = useState(initial)
  const done = useRef(false)
  const finish = (ok: boolean): void => {
    if (done.current) return
    done.current = true
    if (ok) onDone(v)
    else onCancel()
  }
  return (
    <input
      autoFocus
      className="edit-input edit-name-input"
      value={v}
      aria-label={label}
      placeholder={placeholder}
      maxLength={120}
      onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      onBlur={() => finish(true)}
    />
  )
}

function FicheRow({
  c,
  cls,
  to,
  first,
  last,
  busy,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onNudge,
  onOpen,
  onDelete
}: {
  c: AdminChapitre
  cls: string
  to: string
  first: boolean
  last: boolean
  busy: boolean
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
  onDragOver: (e: DragEvent) => void
  onDrop: (e: DragEvent) => void
  onNudge: (d: -1 | 1) => void
  onOpen: () => void
  onDelete: () => void
}): ReactNode {
  return (
    <li role="treeitem" className={`edit-fiche-row ${cls}`} draggable onDragStart={onDragStart} onDragEnd={onDragEnd} onDragOver={onDragOver} onDrop={onDrop}>
      <span className="edit-grip" aria-hidden="true">
        <GripVertical size={16} />
      </span>
      <FileText size={18} className="edit-fiche-icon" aria-hidden="true" />
      <Link
        to={to}
        className="edit-fiche-link"
        data-focus={`fiche-${c.id}`}
        draggable={false}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            onNudge(e.key === 'ArrowUp' ? -1 : 1)
          }
        }}
      >
        <b>{c.titre}</b>
        <span className="edit-fiche-meta">
          <Clock size={13} /> {c.dureeMin} min
          {!!c.videos && (
            <>
              {' '}
              · <Clapperboard size={13} /> {c.videos}
            </>
          )}
          <Badges modifiee={c.modifiee} />
        </span>
      </Link>
      <span className="edit-row-actions">
        <button type="button" className="edit-icon" title="Monter" aria-label="Monter la fiche" disabled={first} onClick={() => onNudge(-1)}>
          <ArrowUp size={15} />
        </button>
        <button type="button" className="edit-icon" title="Descendre" aria-label="Descendre la fiche" disabled={last} onClick={() => onNudge(1)}>
          <ArrowDown size={15} />
        </button>
        <button type="button" className="edit-icon" title="Modifier" aria-label={`Modifier ${c.titre}`} onClick={onOpen}>
          <Pencil size={15} />
        </button>
        <button type="button" className="edit-icon danger" title="Supprimer la fiche" aria-label={`Supprimer ${c.titre}`} disabled={busy} onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      </span>
    </li>
  )
}
