// Page /admin/schemas : la banque d'illustrations. Des images envoyées depuis l'ordinateur (réduites avant l'envoi)
// et des schémas dessinés ici (cadres, ronds, flèches, textes, images), réutilisables sur toutes les fiches : un
// schéma modifié change partout où il est placé. Les fiches les citent par leur identifiant (bloc « figure »).
//   MediaPicker : la fenêtre « Image ou schéma » de l'éditeur de fiche (choisir, envoyer, ou dessiner).

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  ArrowUpRight,
  Bold,
  Circle,
  Copy,
  ImagePlus,
  Minus,
  MousePointer2,
  MoveHorizontal,
  Pencil,
  Plus,
  Redo2,
  Save,
  Shapes,
  Square,
  Trash2,
  Type,
  Undo2
} from 'lucide-react'
import { cleanSchema, emptySchema, SCHEMA_COLORS, shapeBox, shapeSvg, type SchemaDoc, type SchemaShape, type SchemaShapeType } from '../../../../shared/schema'
import { mediaUrl } from '../../lib/media'
import { Link, Loading, useGo } from '../Portal'
import { paths } from '../store'
import { adminApi, type Media } from './api'
import { AdminTabs, Crumbs, Dialog, errorText, useUndoToast } from './common'

const NOUVEAU = 'nouveau'

// ------------------------------------------------------------ Images envoyées

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image illisible (formats : PNG, JPEG, WebP, GIF, SVG).'))
    img.src = url
  })
}

/**
 * Image choisie → PNG ou JPEG (les seuls que le PDF sait lire), au plus `max` pixels de côté et `limit` caractères.
 * Le PNG est gardé pour les images transparentes ou légères (schémas, captures) ; sinon JPEG.
 */
export async function prepareImage(file: File, max = 1600, limit = 1_400_000): Promise<{ data: string; width: number; height: number }> {
  const img = await loadImage(file)
  let k = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
  for (let attempt = 0; attempt < 6; attempt++) {
    const w = Math.max(1, Math.round((img.naturalWidth || 800) * k))
    const h = Math.max(1, Math.round((img.naturalHeight || 600) * k))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0, w, h)
    const png = c.toDataURL('image/png')
    if (png.length <= limit * 0.6) return { data: png, width: w, height: h }
    // JPEG : fond blanc sous les parties transparentes.
    const j = document.createElement('canvas')
    j.width = w
    j.height = h
    const jc = j.getContext('2d')!
    jc.fillStyle = '#ffffff'
    jc.fillRect(0, 0, w, h)
    jc.drawImage(c, 0, 0)
    for (const q of [0.86, 0.78, 0.68]) {
      const jpg = j.toDataURL('image/jpeg', q)
      if (jpg.length <= limit) return { data: jpg, width: w, height: h }
    }
    k *= 0.75
  }
  throw new Error('Image trop lourde, même réduite : choisis-en une plus petite.')
}

const nameOf = (file: File): string => file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || 'Image'

// ------------------------------------------------------------ La banque

function useMedias(): { medias: Media[] | null; error: string | null; reload: () => void; setMedias: (f: (m: Media[]) => Media[]) => void } {
  const [medias, set] = useState<Media[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(() => {
    adminApi
      .medias()
      .then((r) => set(r.medias))
      .catch((e: unknown) => setError(errorText(e)))
  }, [])
  useEffect(reload, [reload])
  return { medias, error, reload, setMedias: (f) => set((m) => (m ? f(m) : m)) }
}

const thumb = (m: Media): string => `${mediaUrl(m.id)}?v=${m.modifie}`
const kilo = (n: number): string => (n > 900_000 ? `${(n / 1_000_000).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1000))} Ko`)

export function SchemaBank({ open }: { open: string | null }): ReactNode {
  if (open) return <SchemaPage id={open === NOUVEAU ? null : open} />
  return <Bank />
}

function Bank(): ReactNode {
  const { medias, error, setMedias } = useMedias()
  const [toast, showToast] = useUndoToast()
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'tout' | 'schema' | 'image'>('tout')
  const [renaming, setRenaming] = useState<string | null>(null)
  if (!medias) return <Loading error={error} />
  const shown = medias.filter((m) => (kind === 'tout' || m.kind === kind) && m.nom.toLowerCase().includes(q.trim().toLowerCase()))

  const upload = async (files: FileList | null): Promise<void> => {
    if (!files?.length) return
    setBusy(true)
    try {
      for (const file of [...files]) {
        const img = await prepareImage(file)
        const { media } = await adminApi.saveImage({ nom: nameOf(file), ...img })
        setMedias((l) => [media, ...l])
      }
      showToast(files.length > 1 ? `${files.length} images ajoutées.` : 'Image ajoutée.')
    } catch (e) {
      showToast(errorText(e), undefined, true)
    } finally {
      setBusy(false)
    }
  }

  const rename = async (m: Media, nom: string): Promise<void> => {
    setRenaming(null)
    const n = nom.trim()
    if (!n || n === m.nom) return
    try {
      await adminApi.renameMedia(m.id, n)
      setMedias((l) => l.map((x) => (x.id === m.id ? { ...x, nom: n } : x)))
    } catch (e) {
      showToast(errorText(e), undefined, true)
    }
  }

  const remove = async (m: Media): Promise<void> => {
    if (!confirm(`Supprimer « ${m.nom} » de la banque ? C’est définitif.`)) return
    try {
      await adminApi.deleteMedia(m.id)
      setMedias((l) => l.filter((x) => x.id !== m.id))
      showToast(`« ${m.nom} » supprimé.`)
    } catch (e) {
      showToast(errorText(e), undefined, true)
    }
  }

  return (
    <div className="edit-page">
      <AdminTabs active="schemas" />
      <section className="pt-page-head edit-head">
        <h1>Schémas et images</h1>
        <p>
          Dessine un schéma ou envoie une image une fois, puis place-le sur autant de fiches que tu veux (encadré « Image ou schéma » de l’éditeur). Un
          schéma modifié change sur toutes les fiches qui l’utilisent.
        </p>
      </section>
      <div className="edit-accounts-bar">
        <Link to={`${paths.adminSchemas}/${NOUVEAU}`} className="pt-btn pt-btn-dark edit-small">
          <Shapes size={15} /> Nouveau schéma
        </Link>
        <label className={`pt-btn edit-small edit-file ${busy ? 'busy' : ''}`}>
          <ImagePlus size={15} /> {busy ? 'Envoi…' : 'Envoyer des images'}
          <input type="file" accept="image/*" multiple disabled={busy} onChange={(e) => void upload(e.target.files).finally(() => (e.target.value = ''))} />
        </label>
        <span className="edit-grow" />
        <input className="edit-input edit-bank-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher par nom" aria-label="Chercher une illustration" />
        <div className="pt-chips" role="group" aria-label="Filtrer">
          {(
            [
              ['tout', 'Tout'],
              ['schema', 'Schémas'],
              ['image', 'Images']
            ] as const
          ).map(([k, n]) => (
            <button key={k} type="button" className={`pt-chip ${kind === k ? 'active' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      {shown.length ? (
        <div className="edit-bank">
          {shown.map((m) => (
            <figure key={m.id} className="edit-media">
              <Link to={m.kind === 'schema' ? `${paths.adminSchemas}/${m.id}` : thumb(m)} className="edit-media-thumb" aria-label={m.kind === 'schema' ? `Modifier ${m.nom}` : `Voir ${m.nom}`}>
                <img src={thumb(m)} alt="" loading="lazy" />
              </Link>
              <figcaption>
                {renaming === m.id ? (
                  <input
                    autoFocus
                    className="edit-input"
                    defaultValue={m.nom}
                    aria-label="Nouveau nom"
                    onBlur={(e) => void rename(m, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void rename(m, e.currentTarget.value)
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                  />
                ) : (
                  <b title={m.nom}>{m.nom}</b>
                )}
                <span className="edit-media-meta">
                  <span className={`edit-badge ${m.kind === 'schema' ? 'add' : 'mod'}`}>{m.kind === 'schema' ? 'Schéma' : 'Image'}</span>
                  {m.width}×{m.height} · {kilo(m.size)}
                </span>
                <span className="edit-media-meta" title={m.fiches.join('\n')}>
                  {m.fiches.length ? `Sur ${m.fiches.length} fiche${m.fiches.length > 1 ? 's' : ''}` : 'Sur aucune fiche'}
                </span>
                <span className="edit-row-actions always">
                  {m.kind === 'schema' && (
                    <Link to={`${paths.adminSchemas}/${m.id}`} className="edit-icon" title="Modifier le schéma" aria-label={`Modifier ${m.nom}`}>
                      <Shapes size={15} />
                    </Link>
                  )}
                  <button type="button" className="edit-icon" title="Renommer" aria-label={`Renommer ${m.nom}`} onClick={() => setRenaming(m.id)}>
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="edit-icon danger"
                    title={m.fiches.length ? 'Retire-la d’abord des fiches qui l’utilisent' : 'Supprimer'}
                    aria-label={`Supprimer ${m.nom}`}
                    disabled={m.fiches.length > 0}
                    onClick={() => void remove(m)}
                  >
                    <Trash2 size={15} />
                  </button>
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <p className="pt-sub edit-empty">{medias.length ? 'Rien ne correspond.' : 'La banque est vide : dessine un schéma ou envoie une image.'}</p>
      )}
      {toast}
    </div>
  )
}

/** /admin/schemas/<id> (ou /nouveau) : le schéma en grand. */
function SchemaPage({ id }: { id: string | null }): ReactNode {
  const go = useGo()
  return (
    <div className="edit-page edit-schema-page">
      <Crumbs>
        <span aria-hidden="true">›</span>
        <Link to={paths.adminSchemas}>Schémas et images</Link>
        <span aria-hidden="true">›</span>
        <span>{id ? 'Modifier le schéma' : 'Nouveau schéma'}</span>
      </Crumbs>
      <SchemaEditor id={id} onSaved={(m) => !id && go(`${paths.adminSchemas}/${m.id}`)} onClose={() => go(paths.adminSchemas)} />
    </div>
  )
}

// ------------------------------------------------------------ Choisir une illustration (éditeur de fiche)

export function MediaPicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }): ReactNode {
  const { medias, error, setMedias } = useMedias()
  const [drawing, setDrawing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [q, setQ] = useState('')

  if (drawing)
    return (
      <Dialog title="Nouveau schéma" onClose={() => setDrawing(false)} wide>
        <SchemaEditor id={null} onSaved={(m) => onPick(m.id)} onClose={() => setDrawing(false)} compact />
      </Dialog>
    )

  const upload = async (file: File | undefined): Promise<void> => {
    if (!file) return
    setBusy(true)
    setErr(null)
    try {
      const { media } = await adminApi.saveImage({ nom: nameOf(file), ...(await prepareImage(file)) })
      setMedias((l) => [media, ...l])
      onPick(media.id)
    } catch (e) {
      setErr(errorText(e))
      setBusy(false)
    }
  }
  const shown = (medias ?? []).filter((m) => m.nom.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <Dialog title="Image ou schéma" onClose={onClose} wide>
      <div className="edit-row">
        <label className={`pt-btn pt-btn-dark edit-small edit-file ${busy ? 'busy' : ''}`}>
          <ImagePlus size={15} /> {busy ? 'Envoi…' : 'Envoyer une image de l’ordinateur'}
          <input type="file" accept="image/*" disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} />
        </label>
        <button type="button" className="pt-btn edit-small" onClick={() => setDrawing(true)}>
          <Shapes size={15} /> Dessiner un schéma
        </button>
        <span className="edit-grow" />
        <input className="edit-input edit-bank-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher dans la banque" aria-label="Chercher dans la banque" />
      </div>
      {err && (
        <p className="edit-notice error" role="alert">
          {err}
        </p>
      )}
      {!medias ? (
        <Loading error={error} />
      ) : shown.length ? (
        <div className="edit-bank small">
          {shown.map((m) => (
            <button key={m.id} type="button" className="edit-media pick" onClick={() => onPick(m.id)}>
              <span className="edit-media-thumb">
                <img src={thumb(m)} alt="" loading="lazy" />
              </span>
              <b title={m.nom}>{m.nom}</b>
              <span className="edit-media-meta">{m.kind === 'schema' ? 'Schéma' : 'Image'}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="pt-sub">{medias.length ? 'Rien ne correspond.' : 'La banque est vide : envoie une image ou dessine un schéma.'}</p>
      )}
    </Dialog>
  )
}

// ------------------------------------------------------------ L'outil de dessin

type Tool = 'select' | SchemaShapeType
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'p1' | 'p2'

const TOOLS: Array<{ id: Tool; name: string; key: string; icon: ReactNode }> = [
  { id: 'select', name: 'Sélection', key: 'v', icon: <MousePointer2 size={18} /> },
  { id: 'rect', name: 'Cadre', key: 'r', icon: <Square size={18} /> },
  { id: 'ellipse', name: 'Rond', key: 'o', icon: <Circle size={18} /> },
  { id: 'arrow', name: 'Flèche', key: 'a', icon: <ArrowUpRight size={18} /> },
  { id: 'line', name: 'Trait', key: 'l', icon: <Minus size={18} /> },
  { id: 'text', name: 'Texte', key: 't', icon: <Type size={18} /> }
]

const SIZES: Array<{ name: string; w: number; h: number }> = [
  { name: 'Large 16:9', w: 800, h: 450 },
  { name: '4:3', w: 800, h: 600 },
  { name: 'Carré', w: 600, h: 600 },
  { name: 'Bandeau', w: 900, h: 300 },
  { name: 'Haut', w: 600, h: 800 }
]

const SNAP = 5
const snap = (v: number, on: boolean): number => (on ? Math.round(v / SNAP) * SNAP : Math.round(v * 10) / 10)
let shapeN = 0
const sid = (): string => `s${Date.now().toString(36)}${(++shapeN).toString(36)}`

function newShape(type: SchemaShapeType, x: number, y: number): SchemaShape {
  const base = { id: sid(), type, x, y, w: 0, h: 0 }
  switch (type) {
    case 'rect':
      return { ...base, fill: '#e8f1ff', stroke: '#1d6fd8', strokeWidth: 2, radius: 12, text: '', color: '#1d2130', fontSize: 20, align: 'center' }
    case 'ellipse':
      return { ...base, fill: '#e6f5ec', stroke: '#2f9e5b', strokeWidth: 2, text: '', color: '#1d2130', fontSize: 20, align: 'center' }
    case 'arrow':
      return { ...base, stroke: '#1d2130', strokeWidth: 3, heads: 'end' }
    case 'line':
      return { ...base, stroke: '#1d2130', strokeWidth: 2 }
    case 'text':
      return { ...base, w: 220, h: 40, text: 'Texte', color: '#1d2130', fontSize: 22, align: 'left' }
    case 'image':
      return { ...base }
  }
}

function SchemaEditor({ id, onSaved, onClose, compact = false }: { id: string | null; onSaved: (m: Media) => void; onClose: () => void; compact?: boolean }): ReactNode {
  const [doc, setDocRaw] = useState<SchemaDoc | null>(id ? null : emptySchema())
  const [nom, setNom] = useState('Nouveau schéma')
  const [mediaId, setMediaId] = useState<string | null>(id)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [sel, setSel] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<string>(() => (id ? '' : JSON.stringify([emptySchema(), 'Nouveau schéma'])))
  const [toast, showToast] = useUndoToast()
  const past = useRef<SchemaDoc[]>([])
  const future = useRef<SchemaDoc[]>([])
  const svgRef = useRef<SVGSVGElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const action = useRef<
    | { kind: 'create'; shape: SchemaShape; x0: number; y0: number }
    | { kind: 'move'; x0: number; y0: number; start: SchemaShape[]; moved: boolean }
    | { kind: 'resize'; handle: Handle; x0: number; y0: number; start: SchemaShape }
    | null
  >(null)

  useEffect(() => {
    if (!id) return
    adminApi
      .media(id)
      .then((m) => {
        if (m.kind !== 'schema' || !m.schema) throw new Error('Ce n’est pas un schéma.')
        setDocRaw(cleanSchema(m.schema))
        setNom(m.nom)
        setSaved(JSON.stringify([cleanSchema(m.schema), m.nom]))
      })
      .catch((e: unknown) => setLoadError(errorText(e)))
  }, [id])

  /** Modifier le dessin ; `record` : une étape d'annulation (pas pendant un glissé, seulement au début). */
  const setDoc = useCallback((fn: (d: SchemaDoc) => SchemaDoc, record = true): void => {
    setDocRaw((d) => {
      if (!d) return d
      if (record) {
        past.current = [...past.current.slice(-80), d]
        future.current = []
      }
      return fn(d)
    })
  }, [])
  const undo = useCallback((): void => {
    setDocRaw((d) => {
      const prev = past.current.pop()
      if (!d || !prev) return d
      future.current.push(d)
      return prev
    })
  }, [])
  const redo = useCallback((): void => {
    setDocRaw((d) => {
      const next = future.current.pop()
      if (!d || !next) return d
      past.current.push(d)
      return next
    })
  }, [])

  const patchSel = (patch: Partial<SchemaShape>): void => setDoc((d) => ({ ...d, shapes: d.shapes.map((s) => (sel.includes(s.id) ? { ...s, ...patch } : s)) }))
  const removeSel = (): void => {
    if (!sel.length) return
    setDoc((d) => ({ ...d, shapes: d.shapes.filter((s) => !sel.includes(s.id)) }))
    setSel([])
  }
  const duplicateSel = (): void => {
    if (!doc || !sel.length) return
    const copies = doc.shapes.filter((s) => sel.includes(s.id)).map((s) => ({ ...s, id: sid(), x: s.x + 20, y: s.y + 20 }))
    setDoc((d) => ({ ...d, shapes: [...d.shapes, ...copies] }))
    setSel(copies.map((c) => c.id))
  }
  const reorder = (front: boolean): void =>
    setDoc((d) => {
      const picked = d.shapes.filter((s) => sel.includes(s.id))
      const rest = d.shapes.filter((s) => !sel.includes(s.id))
      return { ...d, shapes: front ? [...rest, ...picked] : [...picked, ...rest] }
    })

  // Clavier : outils, Suppr, Ctrl+Z / Ctrl+Y, Ctrl+D, flèches.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return
      const k = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault()
        redo()
        return
      }
      if ((e.ctrlKey || e.metaKey) && k === 'd') {
        e.preventDefault()
        duplicateSel()
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
        e.preventDefault()
        removeSel()
        return
      }
      if (e.key.startsWith('Arrow') && sel.length) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        setDoc((d) => ({ ...d, shapes: d.shapes.map((s) => (sel.includes(s.id) ? { ...s, x: s.x + dx, y: s.y + dy } : s)) }))
        return
      }
      if (e.key === 'Escape') {
        setSel([])
        setTool('select')
        return
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const tl = TOOLS.find((x) => x.key === k)
        if (tl) setTool(tl.id)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const dirty = !!doc && JSON.stringify([doc, nom]) !== saved
  const svgInner = useMemo(() => (doc ? doc.shapes.map((s) => ({ id: s.id, html: shapeSvg(s) })) : []), [doc])

  if (loadError) return <Loading error={loadError} />
  if (!doc) return <Loading error={null} />

  const point = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) * doc.w) / r.width, y: ((e.clientY - r.top) * doc.h) / r.height }
  }

  const onDown = (e: RPointerEvent<SVGSVGElement>): void => {
    if (e.button !== 0) return
    const p = point(e)
    const target = (e.target as Element).closest<SVGElement>('[data-shape],[data-handle]')
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    if (target?.dataset.handle && sel.length === 1) {
      const s = doc.shapes.find((x) => x.id === sel[0])!
      setDoc((d) => d)
      action.current = { kind: 'resize', handle: target.dataset.handle as Handle, x0: p.x, y0: p.y, start: s }
      return
    }
    if (tool === 'select') {
      const hit = target?.dataset.shape
      if (hit) {
        const next = e.shiftKey ? (sel.includes(hit) ? sel.filter((x) => x !== hit) : [...sel, hit]) : sel.includes(hit) ? sel : [hit]
        setSel(next)
        action.current = { kind: 'move', x0: p.x, y0: p.y, start: doc.shapes.filter((s) => next.includes(s.id)), moved: false }
      } else setSel([])
      return
    }
    if (tool === 'text') {
      const s = newShape('text', snap(p.x, !e.altKey), snap(p.y, !e.altKey))
      setDoc((d) => ({ ...d, shapes: [...d.shapes, s] }))
      setSel([s.id])
      setTool('select')
      requestAnimationFrame(() => textRef.current?.select())
      return
    }
    if (tool === 'image') return
    const s = newShape(tool, snap(p.x, !e.altKey), snap(p.y, !e.altKey))
    setDoc((d) => ({ ...d, shapes: [...d.shapes, s] }))
    setSel([s.id])
    action.current = { kind: 'create', shape: s, x0: s.x, y0: s.y }
  }

  const onMove = (e: RPointerEvent<SVGSVGElement>): void => {
    const a = action.current
    if (!a) return
    const p = point(e)
    const on = !e.altKey
    if (a.kind === 'create') {
      let w = snap(p.x - a.x0, on)
      let h = snap(p.y - a.y0, on)
      const line = a.shape.type === 'line' || a.shape.type === 'arrow'
      // Maj : carré / rond parfait, ou trait horizontal, vertical ou à 45°.
      if (e.shiftKey && !line) w = h = Math.max(Math.abs(w), Math.abs(h)) * (w < 0 ? -1 : 1)
      if (e.shiftKey && line) {
        const ang = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4)
        const len = Math.hypot(w, h)
        w = Math.round(Math.cos(ang) * len)
        h = Math.round(Math.sin(ang) * len)
      }
      const id = a.shape.id
      setDoc(
        (d) => ({
          ...d,
          shapes: d.shapes.map((s) => {
            if (s.id !== id) return s
            if (line) return { ...s, w, h }
            return { ...s, x: w < 0 ? a.x0 + w : a.x0, y: h < 0 ? a.y0 + h : a.y0, w: Math.abs(w), h: Math.abs(h) }
          })
        }),
        false
      )
      return
    }
    if (a.kind === 'move') {
      const dx = snap(p.x - a.x0, on)
      const dy = snap(p.y - a.y0, on)
      if (!dx && !dy && !a.moved) return
      const first = !a.moved
      a.moved = true
      const start = new Map(a.start.map((s) => [s.id, s]))
      setDoc((d) => ({ ...d, shapes: d.shapes.map((s) => (start.has(s.id) ? { ...s, x: start.get(s.id)!.x + dx, y: start.get(s.id)!.y + dy } : s)) }), first)
      return
    }
    if (a.kind === 'resize') {
      const s0 = a.start
      const dx = snap(p.x - a.x0, on)
      const dy = snap(p.y - a.y0, on)
      let next: SchemaShape
      if (a.handle === 'p1') next = { ...s0, x: s0.x + dx, y: s0.y + dy, w: s0.w - dx, h: s0.h - dy }
      else if (a.handle === 'p2') next = { ...s0, w: s0.w + dx, h: s0.h + dy }
      else {
        let { x, y, w, h } = s0
        if (a.handle.includes('w')) {
          x = s0.x + dx
          w = s0.w - dx
        }
        if (a.handle.includes('e')) w = s0.w + dx
        if (a.handle.includes('n')) {
          y = s0.y + dy
          h = s0.h - dy
        }
        if (a.handle.includes('s')) h = s0.h + dy
        // Image : garde ses proportions (sauf avec Maj).
        if (s0.type === 'image' && !e.shiftKey && a.handle.length === 2) {
          const ratio = s0.h / Math.max(1, s0.w)
          h = w * ratio
          if (a.handle.includes('n')) y = s0.y + s0.h - h
        }
        next = { ...s0, x: w < 0 ? x + w : x, y: h < 0 ? y + h : y, w: Math.max(4, Math.abs(w)), h: Math.max(4, Math.abs(h)) }
      }
      setDoc((d) => ({ ...d, shapes: d.shapes.map((s) => (s.id === s0.id ? next : s)) }), false)
    }
  }

  const onUp = (): void => {
    const a = action.current
    action.current = null
    if (a?.kind === 'create') {
      // Simple clic : une forme de taille normale.
      setDoc(
        (d) => ({
          ...d,
          shapes: d.shapes.map((s) => {
            if (s.id !== a.shape.id) return s
            const line = s.type === 'line' || s.type === 'arrow'
            if (line && Math.hypot(s.w, s.h) < 8) return { ...s, w: 160, h: 0 }
            if (!line && (s.w < 8 || s.h < 8)) return { ...s, w: 180, h: 90 }
            return s
          })
        }),
        false
      )
      setTool('select')
    }
  }

  const addImage = async (file: File | undefined): Promise<void> => {
    if (!file) return
    try {
      const img = await prepareImage(file, 1000, 600_000)
      const k = Math.min(1, (doc.w * 0.45) / img.width, (doc.h * 0.6) / img.height)
      const w = Math.round(img.width * k)
      const h = Math.round(img.height * k)
      const s: SchemaShape = { id: sid(), type: 'image', x: Math.round((doc.w - w) / 2), y: Math.round((doc.h - h) / 2), w, h, href: img.data }
      setDoc((d) => ({ ...d, shapes: [...d.shapes, s] }))
      setSel([s.id])
      setTool('select')
    } catch (e) {
      showToast(errorText(e), undefined, true)
    }
  }

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const { media } = await adminApi.saveSchema({ id: mediaId ?? undefined, nom: nom.trim() || 'Schéma', schema: doc })
      setMediaId(media.id)
      setSaved(JSON.stringify([doc, nom]))
      showToast(media.fiches.length ? `Schéma enregistré : il change sur ${media.fiches.length} fiche${media.fiches.length > 1 ? 's' : ''}.` : 'Schéma enregistré.')
      onSaved(media)
    } catch (e) {
      showToast(errorText(e), undefined, true)
    } finally {
      setBusy(false)
    }
  }

  const selected = doc.shapes.filter((s) => sel.includes(s.id))
  const one = selected.length === 1 ? selected[0]! : null
  const hasText = selected.some((s) => s.type === 'rect' || s.type === 'ellipse' || s.type === 'text')
  const hasStroke = selected.some((s) => s.type !== 'text' && s.type !== 'image')
  const hasFill = selected.some((s) => s.type === 'rect' || s.type === 'ellipse')
  const first = selected[0]
  const scale = 1

  return (
    <div className={`edit-draw ${compact ? 'compact' : ''}`}>
      <div className="edit-draw-top">
        <input className="edit-input edit-draw-name" value={nom} onChange={(e) => setNom(e.target.value)} aria-label="Nom du schéma" maxLength={120} />
        <button type="button" className="edit-icon" title="Annuler (Ctrl+Z)" aria-label="Annuler" onClick={undo}>
          <Undo2 size={17} />
        </button>
        <button type="button" className="edit-icon" title="Rétablir (Ctrl+Y)" aria-label="Rétablir" onClick={redo}>
          <Redo2 size={17} />
        </button>
        <span className="edit-grow" />
        <button type="button" className="pt-btn edit-small" onClick={() => (!dirty || confirm('Fermer sans enregistrer ?')) && onClose()}>
          Fermer
        </button>
        <button type="button" className="pt-btn pt-btn-dark edit-small" disabled={busy || (!dirty && !!mediaId)} onClick={() => void save()}>
          <Save size={15} /> {compact && !mediaId ? 'Enregistrer et placer' : dirty || !mediaId ? 'Enregistrer' : 'Enregistré'}
        </button>
      </div>

      <div className="edit-draw-main">
        <div className="edit-draw-tools" role="toolbar" aria-label="Outils">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`edit-draw-tool ${tool === t.id ? 'on' : ''}`}
              title={`${t.name} (${t.key.toUpperCase()})`}
              aria-label={t.name}
              aria-pressed={tool === t.id}
              onClick={() => setTool(t.id)}
            >
              {t.icon}
            </button>
          ))}
          <label className="edit-draw-tool" title="Image (depuis l’ordinateur)" aria-label="Ajouter une image">
            <ImagePlus size={18} />
            <input type="file" accept="image/*" onChange={(e) => void addImage(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
          </label>
        </div>

        <div className="edit-draw-stage">
          <svg
            ref={svgRef}
            className={`edit-draw-svg tool-${tool}`}
            viewBox={`0 0 ${doc.w} ${doc.h}`}
            style={{ aspectRatio: `${doc.w} / ${doc.h}` }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onDoubleClick={(e) => {
              if ((e.target as Element).closest('[data-shape]') && hasText) textRef.current?.select()
            }}
            fontFamily="Lexend, Arial, Helvetica, sans-serif"
          >
            <defs>
              <pattern id="edit-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#dfe3ea" strokeWidth="0.6" />
              </pattern>
            </defs>
            <rect width={doc.w} height={doc.h} fill={doc.bg === 'none' ? '#ffffff' : doc.bg} />
            <rect width={doc.w} height={doc.h} fill="url(#edit-grid)" pointerEvents="none" />
            {svgInner.map(({ id: sId, html }) => {
              const s = doc.shapes.find((x) => x.id === sId)!
              const b = shapeBox(s)
              const line = s.type === 'line' || s.type === 'arrow'
              return (
                <g key={sId} data-shape={sId} className="edit-shape">
                  <g dangerouslySetInnerHTML={{ __html: html }} />
                  {line ? (
                    <line x1={s.x} y1={s.y} x2={s.x + s.w} y2={s.y + s.h} stroke="transparent" strokeWidth={Math.max(14, (s.strokeWidth ?? 2) + 10)} />
                  ) : (
                    <rect x={b.x} y={b.y} width={Math.max(b.w, 6)} height={Math.max(b.h, 6)} fill="transparent" />
                  )}
                </g>
              )
            })}
            {selected.map((s) => (
              <SelectionFrame key={s.id} s={s} handles={selected.length === 1} k={scale * (doc.w / 800)} />
            ))}
          </svg>
          <p className="pt-sub edit-draw-help">
            Choisis un outil puis glisse sur le dessin. Maj : carré, rond ou trait droit. Alt : sans aimanter. Double-clic sur une forme : écrire dedans.
          </p>
        </div>

        <aside className="edit-draw-panel" aria-label="Réglages">
          {!selected.length ? (
            <>
              <h3>Le schéma</h3>
              <span className="edit-field">
                <span>Taille</span>
                <span className="edit-row">
                  {SIZES.map((z) => (
                    <button
                      key={z.name}
                      type="button"
                      className={`pt-chip ${doc.w === z.w && doc.h === z.h ? 'active' : ''}`}
                      onClick={() => setDoc((d) => ({ ...d, w: z.w, h: z.h }))}
                    >
                      {z.name}
                    </button>
                  ))}
                </span>
              </span>
              <span className="edit-grid2">
                <label className="edit-field">
                  <span>Largeur</span>
                  <input type="number" min={100} max={2400} value={doc.w} onChange={(e) => setDoc((d) => ({ ...d, w: Math.max(100, Math.min(2400, Number(e.target.value) || 100)) }))} />
                </label>
                <label className="edit-field">
                  <span>Hauteur</span>
                  <input type="number" min={60} max={2400} value={doc.h} onChange={(e) => setDoc((d) => ({ ...d, h: Math.max(60, Math.min(2400, Number(e.target.value) || 60)) }))} />
                </label>
              </span>
              <Colors label="Fond" value={doc.bg} none="Transparent" onChange={(bg) => setDoc((d) => ({ ...d, bg }))} />
              <p className="pt-sub">Clique sur une forme pour changer ses couleurs, son texte ou sa taille.</p>
            </>
          ) : (
            <>
              <h3>{selected.length > 1 ? `${selected.length} formes` : TOOLS.find((t) => t.id === one?.type)?.name ?? 'Image'}</h3>
              {hasText && (
                <label className="edit-field">
                  <span>Texte</span>
                  <textarea
                    ref={textRef}
                    rows={3}
                    value={first?.text ?? ''}
                    onFocus={() => setDoc((d) => d)}
                    onChange={(e) => setDoc((d) => ({ ...d, shapes: d.shapes.map((s) => (sel.includes(s.id) && s.type !== 'line' && s.type !== 'arrow' && s.type !== 'image' ? { ...s, text: e.target.value } : s)) }), false)}
                  />
                </label>
              )}
              {hasText && (
                <div className="edit-row">
                  <label className="edit-field edit-mini">
                    <span>Taille</span>
                    <input type="number" min={8} max={120} value={first?.fontSize ?? 20} onChange={(e) => patchSel({ fontSize: Math.max(8, Math.min(120, Number(e.target.value) || 20)) })} />
                  </label>
                  <button type="button" className={`edit-icon ${first?.bold ? 'on' : ''}`} title="Gras" aria-pressed={!!first?.bold} onClick={() => patchSel({ bold: !first?.bold })}>
                    <Bold size={16} />
                  </button>
                  {(['left', 'center', 'right'] as const).map((al) => (
                    <button key={al} type="button" className={`edit-icon ${first?.align === al ? 'on' : ''}`} title={al === 'left' ? 'À gauche' : al === 'center' ? 'Centré' : 'À droite'} onClick={() => patchSel({ align: al })}>
                      {al === 'left' ? <AlignLeft size={16} /> : al === 'center' ? <AlignCenter size={16} /> : <AlignRight size={16} />}
                    </button>
                  ))}
                </div>
              )}
              {hasText && <Colors label="Couleur du texte" value={first?.color ?? '#1d2130'} onChange={(color) => patchSel({ color })} />}
              {hasFill && <Colors label="Fond" value={first?.fill ?? 'none'} none="Sans" onChange={(fill) => patchSel({ fill })} />}
              {hasStroke && <Colors label="Trait" value={first?.stroke ?? '#1d2130'} none="Sans" onChange={(stroke) => patchSel({ stroke })} />}
              {hasStroke && (
                <div className="edit-row">
                  <label className="edit-field edit-mini">
                    <span>Épaisseur</span>
                    <input type="range" min={0} max={12} value={first?.strokeWidth ?? 2} onChange={(e) => patchSel({ strokeWidth: Number(e.target.value) })} />
                  </label>
                  <label className="edit-check">
                    <input type="checkbox" checked={!!first?.dashed} onChange={(e) => patchSel({ dashed: e.target.checked })} /> Pointillés
                  </label>
                </div>
              )}
              {one?.type === 'rect' && (
                <label className="edit-field">
                  <span>Coins arrondis</span>
                  <input type="range" min={0} max={60} value={one.radius ?? 10} onChange={(e) => patchSel({ radius: Number(e.target.value) })} />
                </label>
              )}
              {one?.type === 'arrow' && (
                <button type="button" className="pt-btn edit-small" onClick={() => patchSel({ heads: one.heads === 'both' ? 'end' : 'both' })}>
                  <MoveHorizontal size={15} /> {one.heads === 'both' ? 'Une seule pointe' : 'Pointes des deux côtés'}
                </button>
              )}
              <div className="edit-row edit-draw-actions">
                <button type="button" className="edit-icon" title="Premier plan" aria-label="Premier plan" onClick={() => reorder(true)}>
                  <ArrowUpToLine size={16} />
                </button>
                <button type="button" className="edit-icon" title="Arrière-plan" aria-label="Arrière-plan" onClick={() => reorder(false)}>
                  <ArrowDownToLine size={16} />
                </button>
                <button type="button" className="edit-icon" title="Dupliquer (Ctrl+D)" aria-label="Dupliquer" onClick={duplicateSel}>
                  <Copy size={16} />
                </button>
                <button type="button" className="edit-icon danger" title="Supprimer (Suppr)" aria-label="Supprimer" onClick={removeSel}>
                  <Trash2 size={16} />
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
      {toast}
    </div>
  )
}

function Colors({ label, value, onChange, none }: { label: string; value: string; onChange: (v: string) => void; none?: string }): ReactNode {
  return (
    <div className="edit-field">
      <span>{label}</span>
      <span className="edit-colors" role="radiogroup" aria-label={label}>
        {none && (
          <button type="button" role="radio" aria-checked={value === 'none'} className={`edit-color none ${value === 'none' ? 'on' : ''}`} title={none} onClick={() => onChange('none')}>
            <span className="edit-sr">{none}</span>
          </button>
        )}
        {SCHEMA_COLORS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={value === c} className={`edit-color ${value === c ? 'on' : ''}`} style={{ background: c }} title={c} onClick={() => onChange(c)}>
            <span className="edit-sr">{c}</span>
          </button>
        ))}
        <label className="edit-color custom" title="Autre couleur">
          <Plus size={12} />
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#1d2130'} onChange={(e) => onChange(e.target.value)} />
        </label>
      </span>
    </div>
  )
}

/** Cadre de sélection et poignées (taille : `k` suit la taille du dessin). */
function SelectionFrame({ s, handles, k }: { s: SchemaShape; handles: boolean; k: number }): ReactNode {
  const r = 5 * k
  if (s.type === 'line' || s.type === 'arrow') {
    const ends: Array<[Handle, number, number]> = [
      ['p1', s.x, s.y],
      ['p2', s.x + s.w, s.y + s.h]
    ]
    return (
      <g className="edit-sel">
        <line x1={s.x} y1={s.y} x2={s.x + s.w} y2={s.y + s.h} stroke="#ff6b2c" strokeWidth={1.5 * k} strokeDasharray={`${4 * k} ${3 * k}`} pointerEvents="none" />
        {handles && ends.map(([h, x, y]) => <circle key={h} data-handle={h} cx={x} cy={y} r={r * 1.2} fill="#fff" stroke="#ff6b2c" strokeWidth={1.5 * k} className="edit-handle-dot" />)}
      </g>
    )
  }
  const b = shapeBox(s)
  const pts: Array<[Handle, number, number]> = [
    ['nw', b.x, b.y],
    ['n', b.x + b.w / 2, b.y],
    ['ne', b.x + b.w, b.y],
    ['e', b.x + b.w, b.y + b.h / 2],
    ['se', b.x + b.w, b.y + b.h],
    ['s', b.x + b.w / 2, b.y + b.h],
    ['sw', b.x, b.y + b.h],
    ['w', b.x, b.y + b.h / 2]
  ]
  return (
    <g className="edit-sel">
      <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="#ff6b2c" strokeWidth={1.5 * k} strokeDasharray={`${4 * k} ${3 * k}`} pointerEvents="none" />
      {handles &&
        pts.map(([h, x, y]) => (
          <rect key={h} data-handle={h} x={x - r} y={y - r} width={r * 2} height={r * 2} rx={r / 2} fill="#fff" stroke="#ff6b2c" strokeWidth={1.5 * k} className={`edit-handle-dot h-${h}`} />
        ))}
    </g>
  )
}
