// Page /admin/<niveau>/<matiere>/<fiche> : l'éditeur d'une fiche, telle que les élèves la voient. On clique dans
// un texte pour le modifier (gras et italique : la petite barre qui apparaît, ou Ctrl+B / Ctrl+I) ; on glisse un
// encadré de la palette à l'endroit voulu de la fiche ; chaque encadré a sa poignée (pour le déplacer), « dupliquer »
// et « supprimer ». Les réglages (catégorie, résumé, mots-clés, durée) sont derrière le crayon ; quiz, vidéos,
// sources et code (JSON) dans les onglets de la fin. Enregistrer (ou Ctrl+S) met la fiche en ligne.

import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  BookA,
  Bold,
  CalendarClock,
  ClipboardCheck,
  Code,
  CodeXml,
  Copy,
  Eye,
  Feather,
  GripVertical,
  Heading,
  Image as ImageIcon,
  Italic,
  Lightbulb,
  List,
  ListOrdered,
  ListTree,
  Network,
  NotebookText,
  Pencil,
  Pin,
  Quote,
  RotateCcw,
  Save,
  ScrollText,
  Sigma,
  Sparkles,
  Table,
  Trash2,
  TriangleAlert,
  Workflow,
  PencilLine,
  Folder,
  FolderOpen,
  Plus,
  X
} from 'lucide-react'
import { exerciseStarts, normalizeFiche } from '../../../../shared/fiche'
import { themesOf, type LibFiche, type LibQuiz } from '../../../../shared/library'
import type { FicheBlock, FicheBlockType, FigureTaille } from '../../../../shared/types'
import logo from '../../assets/logo.png'
import { FicheBlockView } from '../../components/FicheSheet'
import { BlockEditProvider, T, type BlockEdit, type EditPath } from '../../components/ficheEdit'
import { subjectVars } from '../../components/ui'
import { Link, Loading, useGo } from '../Portal'
import { paths } from '../store'
import { adminApi, fetchFiche, slugify } from './api'
import { Crumbs, Dialog, errorText, NEW, useAdminIndex, useNotice, useUndoToast } from './common'
import { JsonEditor, QuizzesEditor, SourcesEditor, VideosEditor } from './FicheExtras'
import { MediaPicker } from './Schemas'
import { Picker } from '../Picker'

const CAT_TINTS = ['var(--pt-mint)', 'var(--pt-sky)', 'var(--pt-pink)', 'var(--pt-lemon)', 'var(--pt-lilac)', 'var(--pt-peach)']

// ------------------------------------------------------------ Les encadrés de la palette

interface PaletteItem {
  type: FicheBlockType
  name: string
  icon: ReactNode
  hint: string
}

const PALETTE: Array<{ group: string; items: PaletteItem[] }> = [
  {
    group: 'L’essentiel',
    items: [
      { type: 'retenir', name: 'À retenir', icon: <Lightbulb size={17} />, hint: 'Les points clés, en liste' },
      { type: 'definitions', name: 'Définitions', icon: <BookA size={17} />, hint: 'Un mot, sa définition' },
      { type: 'texte', name: 'Texte rédigé', icon: <NotebookText size={17} />, hint: 'Des paragraphes de cours' },
      { type: 'liste', name: 'Liste', icon: <List size={17} />, hint: 'Une liste simple' },
      { type: 'encadre', name: 'Encadré', icon: <Pin size={17} />, hint: 'Une idée mise en avant' },
      { type: 'propriete', name: 'Propriété', icon: <Sigma size={17} />, hint: 'Théorème, règle, loi' }
    ]
  },
  {
    group: 'Méthodes et exemples',
    items: [
      { type: 'methode', name: 'Méthode', icon: <ListOrdered size={17} />, hint: 'Les étapes à suivre' },
      { type: 'exemple', name: 'Exemple', icon: <ClipboardCheck size={17} />, hint: 'Un énoncé et sa solution' },
      { type: 'etapes', name: 'Étapes', icon: <Workflow size={17} />, hint: 'Processus, causes → effets' },
      { type: 'exercices', name: 'Exercices', icon: <PencilLine size={17} />, hint: 'Questions et corrigé' }
    ]
  },
  {
    group: 'Tableaux et repères',
    items: [
      { type: 'tableau', name: 'Tableau', icon: <Table size={17} />, hint: 'Lignes et colonnes' },
      { type: 'chronologie', name: 'Chronologie', icon: <CalendarClock size={17} />, hint: 'Des dates' },
      { type: 'formules', name: 'Formules', icon: <Sigma size={17} />, hint: 'Formule et légende' },
      { type: 'carte', name: 'Carte mentale', icon: <Network size={17} />, hint: 'Un thème, des branches' },
      { type: 'plan', name: 'Plan', icon: <ListTree size={17} />, hint: 'I, II, A, B…' }
    ]
  },
  {
    group: 'Textes',
    items: [
      { type: 'citation', name: 'Citation', icon: <Quote size={17} />, hint: 'À connaître' },
      { type: 'analyse', name: 'Analyse de texte', icon: <Feather size={17} />, hint: 'Citation, procédé, sens' },
      { type: 'extrait', name: 'Texte à apprendre', icon: <ScrollText size={17} />, hint: 'Un vers par ligne' }
    ]
  },
  {
    group: 'Autres',
    items: [
      { type: 'figure', name: 'Image ou schéma', icon: <ImageIcon size={17} />, hint: 'De la banque, ou envoyée' },
      { type: 'partie', name: 'Grande partie', icon: <Heading size={17} />, hint: 'Un titre de partie' },
      { type: 'attention', name: 'Attention', icon: <TriangleAlert size={17} />, hint: 'Les pièges' },
      { type: 'astuce', name: 'Astuces', icon: <Sparkles size={17} />, hint: 'Pour retenir' },
      { type: 'code', name: 'Programme', icon: <CodeXml size={17} />, hint: 'Du code' }
    ]
  }
]

const NAMES = Object.fromEntries(PALETTE.flatMap((g) => g.items.map((i) => [i.type, i.name]))) as Record<FicheBlockType, string>

/** Un encadré tout neuf, prêt à remplir. */
export function newBlock(type: Exclude<FicheBlockType, 'figure'>): FicheBlock {
  const blocks: Record<Exclude<FicheBlockType, 'figure'>, FicheBlock> = {
    partie: { type: 'partie', title: '', subtitle: '' },
    retenir: { type: 'retenir', title: '', items: [''] },
    texte: { type: 'texte', title: '', text: '' },
    liste: { type: 'liste', title: '', items: [''] },
    definitions: { type: 'definitions', title: '', items: [{ term: '', definition: '' }] },
    propriete: { type: 'propriete', label: 'Propriété', title: '', text: '', example: '' },
    formules: { type: 'formules', title: '', items: [{ formula: '', legend: '' }] },
    methode: { type: 'methode', title: '', steps: [''], example: '' },
    exemple: { type: 'exemple', title: '', statement: '', solution: '' },
    tableau: { type: 'tableau', title: '', columns: ['', ''], rows: [['', '']] },
    chronologie: { type: 'chronologie', title: '', items: [{ date: '', event: '' }] },
    analyse: { type: 'analyse', title: '', items: [{ quote: '', device: '', meaning: '' }] },
    citation: { type: 'citation', text: '', author: '', comment: '' },
    extrait: { type: 'extrait', title: '', author: '', lines: [''] },
    etapes: { type: 'etapes', title: '', steps: ['', ''] },
    plan: { type: 'plan', title: '', parts: [{ title: '', points: [''] }] },
    carte: { type: 'carte', center: '', branches: [{ title: '', items: [''] }] },
    code: { type: 'code', title: '', language: 'Python', code: '', explanation: '' },
    attention: { type: 'attention', title: '', items: [''] },
    astuce: { type: 'astuce', title: '', items: [''] },
    encadre: { type: 'encadre', label: 'À savoir', text: '' },
    exercices: { type: 'exercices', title: '', items: [{ question: '', answer: '' }] }
  }
  return structuredClone(blocks[type])
}

// ------------------------------------------------------------ Brouillon

interface Item {
  key: string
  b: FicheBlock
}

interface Draft {
  fiche: LibFiche
  items: Item[]
  quizzes: LibQuiz[]
  motsCles: string
}

let keyN = 0
const newKey = (): string => `b${++keyN}`

function draftOf(f: LibFiche): Draft {
  const content = normalizeFiche(f.fiche, { figures: true })
  return {
    fiche: { ...f, fiche: content },
    items: (content.blocks ?? []).map((b) => ({ key: newKey(), b })),
    quizzes: [{ titre: 'Quiz 1', questions: f.quiz ?? [] }, ...(f.quizzes ?? [])],
    motsCles: f.motsCles.join(', ')
  }
}

function ficheOf(d: Draft, id: string, matiere: string): LibFiche {
  const [first, ...rest] = d.quizzes
  const others = rest.filter((q) => q.questions.length)
  return {
    ...d.fiche,
    id: `${matiere}/${id}`,
    fiche: { ...d.fiche.fiche, blocks: d.items.map((i) => i.b) },
    motsCles: d.motsCles
      .split(/[,;\n]/)
      .map((k) => k.trim())
      .filter(Boolean),
    quiz: first?.questions ?? [],
    ...(others.length ? { quizzes: others } : { quizzes: undefined })
  }
}

/** Pour savoir s'il reste des modifications à enregistrer (sans les clés internes). */
const snapshot = (d: Draft): string => JSON.stringify([d.fiche, d.items.map((i) => i.b), d.quizzes, d.motsCles])

function blankFiche(matiere: string, theme: string): LibFiche {
  return {
    format: 1,
    id: `${matiere}/`,
    titre: '',
    theme,
    resume: '',
    dureeMin: 30,
    motsCles: [],
    fiche: { label: 'Fiche de cours', blocks: [newBlock('retenir')], beyondSources: '' },
    quiz: [],
    sources: [],
    redaction: '',
    date: new Date().toISOString().slice(0, 10)
  }
}

// ------------------------------------------------------------ Chemins dans un bloc

function getIn(o: unknown, path: EditPath): unknown {
  return path.reduce<unknown>((x, k) => (x == null ? undefined : (x as Record<string | number, unknown>)[k]), o)
}

function setIn<T>(o: T, path: EditPath, v: unknown): T {
  if (!path.length) return v as T
  const [k, ...rest] = path
  const copy = (Array.isArray(o) ? [...o] : { ...(o as object) }) as Record<string | number, unknown>
  copy[k!] = setIn(copy[k!], rest, v)
  return copy as T
}

// ------------------------------------------------------------ L'éditeur

type Tab = 'fiche' | 'quiz' | 'videos' | 'sources' | 'code'

export function FicheEditor({ niveau, matiere, chapitre }: { niveau: string; matiere: string; chapitre: string }): ReactNode {
  const isNew = chapitre === NEW
  const go = useGo()
  const { index, error: indexError } = useAdminIndex()
  const m = index?.niveaux.find((n) => n.id === niveau)?.matieres.find((x) => x.id === matiere) ?? null
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saved, setSaved] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [newId, setNewId] = useState('')
  const [tab, setTab] = useState<Tab>('fiche')
  const [settings, setSettings] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, notify] = useNotice()
  const [toast, showToast] = useUndoToast()
  const [picker, setPicker] = useState<{ at: number; replace?: string } | null>(null)
  const focused = useRef<string | null>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft

  useEffect(() => {
    if (isNew) {
      if (!index || draft) return
      const wanted = new URLSearchParams(location.search).get('categorie') ?? ''
      const d = draftOf(blankFiche(matiere, wanted || (m ? (themesOf(m)[0] ?? '') : '')))
      setDraft(d)
      setSaved(snapshot(d))
      return
    }
    let alive = true
    fetchFiche(niveau, matiere, chapitre)
      .then((f) => {
        if (!alive) return
        // La catégorie rangée dans l'explorateur (gardée avec la matière) passe avant celle du fichier.
        const c = index?.niveaux.find((n) => n.id === niveau)?.matieres.find((x) => x.id === matiere)?.chapitres.find((x) => x.id === chapitre)
        const d = draftOf(c && typeof c.theme === 'string' ? { ...f, theme: c.theme } : f)
        setDraft(d)
        setSaved(snapshot(d))
      })
      .catch((e: unknown) => alive && setLoadError(errorText(e)))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [niveau, matiere, chapitre, isNew, !!index])

  const dirty = !!draft && snapshot(draft) !== saved
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent): void => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])

  const id = isNew ? newId || slugify(draft?.fiche.titre ?? '') : chapitre

  const save = async (): Promise<void> => {
    if (!draft) return
    if (!draft.fiche.titre.trim()) {
      notify(null, 'Donne un titre à la fiche (en haut de la fiche).')
      return
    }
    if (!id) return notify(null, 'Donne un identifiant à la fiche (crayon « Réglages »).')
    setBusy(true)
    try {
      const { fiche } = await adminApi.saveFiche(niveau, matiere, id, ficheOf(draft, id, matiere), isNew)
      const d = draftOf(fiche)
      setDraft(d)
      setSaved(snapshot(d))
      notify('Fiche enregistrée : elle est en ligne.')
      if (isNew) go(paths.admin(niveau, matiere, id))
    } catch (e) {
      notify(null, errorText(e))
    } finally {
      setBusy(false)
    }
  }
  // Ctrl+S (Cmd+S) : enregistrer.
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void saveRef.current()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  // ----- Modifier les blocs (toujours à partir de l'état le plus récent)

  const updateBlock = useCallback((key: string, fn: (b: FicheBlock) => FicheBlock): void => {
    setDraft((d) => (d ? { ...d, items: d.items.map((it) => (it.key === key ? { ...it, b: fn(it.b) } : it)) } : d))
  }, [])

  /** Changement de la mise en page (ajout, déplacement, suppression) : « Annuler » remet la fiche d'avant. */
  const restructure = useCallback(
    (fn: (items: Item[]) => Item[], message: string): void => {
      const before = draftRef.current?.items
      if (!before) return
      setDraft((d) => (d ? { ...d, items: fn(d.items) } : d))
      showToast(message, () => setDraft((now) => (now ? { ...now, items: before } : now)))
    },
    [showToast]
  )

  const ctxCache = useRef(new Map<string, BlockEdit>())
  const ctxFor = useCallback(
    (key: string): BlockEdit => {
      let c = ctxCache.current.get(key)
      if (!c) {
        c = {
          id: key,
          set: (path, value) => updateBlock(key, (b) => setIn(b, path, value)),
          insert: (path, at, value) =>
            updateBlock(key, (b) => {
              const list = [...((getIn(b, path) as unknown[]) ?? [])]
              list.splice(Math.min(at, list.length), 0, value)
              return setIn(b, path, list)
            }),
          remove: (path, at) =>
            updateBlock(key, (b) => {
              const list = [...((getIn(b, path) as unknown[]) ?? [])]
              list.splice(at, 1)
              return setIn(b, path, list)
            })
        }
        ctxCache.current.set(key, c)
      }
      return c
    },
    [updateBlock]
  )

  const insertAt = useCallback(
    (at: number, b: FicheBlock): void => {
      const item = { key: newKey(), b }
      restructure((items) => [...items.slice(0, at), item, ...items.slice(at)], `${NAMES[b.type]} ajouté.`)
      // Le premier texte du nouvel encadré prend la main.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`.edit-blk[data-key="${item.key}"] .edit-text`)?.focus())
    },
    [restructure]
  )

  const addFromPalette = (type: FicheBlockType, at?: number): void => {
    const pos = at ?? (draft ? afterFocused(draft.items) : 0)
    if (type === 'figure') setPicker({ at: pos })
    else insertAt(pos, newBlock(type))
  }
  const afterFocused = (items: Item[]): number => {
    const i = items.findIndex((it) => it.key === focused.current)
    return i >= 0 ? i + 1 : items.length
  }

  // ----- Glisser-déposer (palette → fiche, et poignée d'un encadré)

  const [armed, setArmed] = useState<string | null>(null)
  const [dragging, setDragging] = useState<{ from: 'palette'; type: FicheBlockType } | { from: 'block'; key: string } | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  const dropIndex = (e: DragEvent): number => {
    const blocks = [...(canvasRef.current?.querySelectorAll<HTMLElement>(':scope > .edit-blk') ?? [])]
    for (let i = 0; i < blocks.length; i++) {
      const r = blocks[i]!.getBoundingClientRect()
      if (e.clientY < r.top + r.height / 2) return i
    }
    return blocks.length
  }
  const onCanvasOver = (e: DragEvent): void => {
    if (!dragging) return
    e.preventDefault()
    e.dataTransfer.dropEffect = dragging.from === 'palette' ? 'copy' : 'move'
    const at = dropIndex(e)
    if (at !== dropAt) setDropAt(at)
  }
  const onCanvasDrop = (e: DragEvent): void => {
    e.preventDefault()
    const at = dropAt ?? dropIndex(e)
    const d = dragging
    endDrag()
    if (!d || !draft) return
    if (d.from === 'palette') addFromPalette(d.type, at)
    else {
      const from = draft.items.findIndex((it) => it.key === d.key)
      if (from < 0 || at === from || at === from + 1) return
      restructure((items) => {
        const moving = items[from]!
        const rest = items.filter((_, i) => i !== from)
        const to = at > from ? at - 1 : at
        return [...rest.slice(0, to), moving, ...rest.slice(to)]
      }, 'Encadré déplacé.')
    }
  }
  const endDrag = (): void => {
    setDragging(null)
    setDropAt(null)
    setArmed(null)
  }

  const deferredLook = useMemo(() => (m ? { subject: m.nom, code: m.id } : null), [m])

  if (loadError) return <Loading error={loadError} />
  if (!index || !draft || !deferredLook) return <Loading error={indexError} />
  if (!m)
    return (
      <div className="pt-card pt-error">
        <b>Cette matière n’existe pas.</b> <Link to={paths.admin()}>Retour</Link>
      </div>
    )
  const c = m.chapitres.find((x) => x.id === chapitre)
  const f = draft.fiche
  const setFiche = (patch: Partial<LibFiche>): void => setDraft((d) => (d ? { ...d, fiche: { ...d.fiche, ...patch } } : d))
  const starts = exerciseStarts(draft.items.map((i) => i.b))
  const headCtx: BlockEdit = {
    id: 'head',
    set: (path, v) => {
      if (path[0] === 'titre') setFiche({ titre: String(v) })
      if (path[0] === 'label') setDraft((d) => (d ? { ...d, fiche: { ...d.fiche, fiche: { ...d.fiche.fiche, label: String(v) } } } : d))
    },
    insert: () => undefined,
    remove: () => undefined
  }
  const quizCount = draft.quizzes.filter((q) => q.questions.length).length

  return (
    <div className="edit-page edit-fiche-page">
      <Crumbs>
        <span aria-hidden="true">›</span>
        <Link to={paths.admin(niveau, matiere)}>
          {m.nom} · {niveau}
        </Link>
        {f.theme && (
          <>
            <span aria-hidden="true">›</span>
            <span>{f.theme}</span>
          </>
        )}
        <span aria-hidden="true">›</span>
        <span>{isNew ? 'Nouvelle fiche' : f.titre}</span>
      </Crumbs>

      <div className="edit-toolbar">
        <div className="edit-subtabs" role="tablist" aria-label="Parties de la fiche">
          {(
            [
              ['fiche', 'Fiche'],
              ['quiz', `Quiz${quizCount ? ` (${quizCount})` : ''}`],
              ['videos', `Vidéos${f.videos?.length ? ` (${f.videos.length})` : ''}`],
              ['sources', 'Sources'],
              ['code', 'Code']
            ] as const
          ).map(([t, name]) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={`edit-subtab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
              {name}
            </button>
          ))}
        </div>
        <span className="edit-grow" />
        <button type="button" className="pt-btn edit-small" onClick={() => setSettings(true)}>
          <Pencil size={15} /> Réglages
        </button>
        <button type="button" className="pt-btn edit-small pt-btn-dark" disabled={busy || (!dirty && !isNew)} onClick={() => void save()}>
          <Save size={15} /> {isNew ? 'Créer la fiche' : dirty ? 'Enregistrer' : 'Enregistré'}
        </button>
      </div>

      {tab === 'fiche' && (
        <div className="edit-fiche-layout">
          <aside className="edit-palette" aria-label="Encadrés à ajouter">
            <p className="edit-palette-help">Glisse un encadré dans la fiche, ou clique dessus pour l’ajouter après celui où tu écris.</p>
            {PALETTE.map((g) => (
              <div key={g.group} className="edit-palette-group">
                <h3>{g.group}</h3>
                {g.items.map((it) => (
                  <button
                    key={it.type}
                    type="button"
                    className={`edit-tile tone-${it.type}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'copy'
                      e.dataTransfer.setData('text/plain', it.type)
                      setDragging({ from: 'palette', type: it.type })
                    }}
                    onDragEnd={endDrag}
                    onClick={() => addFromPalette(it.type)}
                    title={it.hint}
                  >
                    <span className="edit-tile-icon">{it.icon}</span>
                    <span className="edit-tile-text">
                      <b>{it.name}</b>
                      <small>{it.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </aside>

          <div className="edit-canvas-wrap">
            <article className="fsheet edit-canvas" style={subjectVars(deferredLook.subject, deferredLook.code)}>
              <header className="fs-head">
                <img className="fs-logo" src={logo} alt="" />
                <span className="fs-brand">Sacado</span>
                <span className="fs-pill fs-subject">{m.nom}</span>
              </header>
              <BlockEditProvider value={headCtx}>
                <div className="fs-title-wrap">
                  <span className="fs-doc-kicker">
                    <T v={f.fiche.label ?? ''} at={['label']} ph="Fiche de cours" plain />
                  </span>
                  <h1 className="fs-title">
                    <T v={f.titre} at={['titre']} ph="Titre de la fiche" plain />
                  </h1>
                </div>
              </BlockEditProvider>
              <div ref={canvasRef} className={`fs-grid edit-blocks ${dragging ? 'is-dragging' : ''}`} onDragOver={onCanvasOver} onDrop={onCanvasDrop} onDragLeave={(e) => e.currentTarget === e.target && setDropAt(null)}>
                {draft.items.map((it, i) => (
                  <BlockFrame
                    key={it.key}
                    item={it}
                    start={starts[i]!}
                    ctx={ctxFor(it.key)}
                    dropBefore={dropAt === i}
                    armed={armed === it.key}
                    beingDragged={dragging?.from === 'block' && dragging.key === it.key}
                    onArm={setArmed}
                    onFocusBlock={(k) => (focused.current = k)}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', it.key)
                      setDragging({ from: 'block', key: it.key })
                    }}
                    onDragEnd={endDrag}
                    onDuplicate={() => insertAt(i + 1, structuredClone(it.b))}
                    onDelete={() => restructure((items) => items.filter((x) => x.key !== it.key), `${NAMES[it.b.type]} supprimé.`)}
                    onFigure={(patch) => updateBlock(it.key, (b) => ({ ...b, ...patch }) as FicheBlock)}
                    onChangeMedia={() => setPicker({ at: i, replace: it.key })}
                  />
                ))}
                {dropAt === draft.items.length && <div className="edit-drop-line" />}
                {!draft.items.length && <p className="edit-canvas-empty">Glisse ici un encadré de la palette.</p>}
              </div>
              {draft.items.some((it) => it.b.type === 'exercices' && it.b.items.some((q) => q.answer.trim())) && (
                <p className="edit-canvas-note">Les réponses des exercices sont rassemblées dans un « Corrigé » à la fin de la fiche des élèves.</p>
              )}
            </article>
          </div>
          <FormatBar />
        </div>
      )}
      {tab === 'quiz' && <QuizzesEditor quizzes={draft.quizzes} onChange={(quizzes) => setDraft({ ...draft, quizzes })} />}
      {tab === 'videos' && <VideosEditor videos={f.videos ?? []} onChange={(videos) => setFiche({ videos: videos.length ? videos : undefined })} />}
      {tab === 'sources' && <SourcesEditor sources={f.sources} redaction={f.redaction} onChange={(sources, redaction) => setFiche({ sources, redaction })} />}
      {tab === 'code' && <JsonEditor fiche={ficheOf(draft, id, matiere)} onApply={(fiche) => setDraft(draftOf(fiche))} />}

      {notice}
      <div className="edit-savebar">
        <button type="button" className="pt-btn pt-btn-dark" disabled={busy || (!dirty && !isNew)} onClick={() => void save()}>
          <Save size={16} /> {isNew ? 'Créer la fiche' : dirty ? 'Enregistrer' : 'Enregistré'}
        </button>
        {!isNew && (
          <Link to={paths.fiche(niveau, matiere, chapitre)} className="pt-btn">
            <Eye size={16} /> Voir comme un élève
          </Link>
        )}
        <Link to={paths.admin(niveau, matiere)} className="pt-btn">
          <ArrowLeft size={16} /> {m.nom}
        </Link>
        {!isNew && c?.modifiee && !m.ajoutee && (
          <button
            type="button"
            className="pt-btn"
            disabled={busy}
            onClick={async () => {
              if (!confirm('Revenir à la version d’origine de cette fiche ? Tes modifications seront perdues.')) return
              setBusy(true)
              try {
                await adminApi.restore(`${niveau}/${matiere}/${chapitre}`)
                const fresh = draftOf(await fetchFiche(niveau, matiere, chapitre))
                setDraft(fresh)
                setSaved(snapshot(fresh))
                notify('Fiche remise comme à l’origine.')
              } catch (e) {
                notify(null, errorText(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            <RotateCcw size={16} /> Revenir à l’original
          </button>
        )}
        {!isNew && (
          <button
            type="button"
            className="pt-btn edit-danger"
            disabled={busy}
            onClick={async () => {
              if (!confirm(`Supprimer la fiche « ${f.titre} » ? Les élèves ne la verront plus.`)) return
              setBusy(true)
              try {
                await adminApi.deleteFiche(niveau, matiere, chapitre)
                setSaved(snapshot(draft))
                go(paths.admin(niveau, matiere))
              } catch (e) {
                notify(null, errorText(e))
                setBusy(false)
              }
            }}
          >
            <Trash2 size={16} /> Supprimer
          </button>
        )}
        {dirty && <span className="pt-sub">Modifications pas encore enregistrées (Ctrl+S)</span>}
      </div>

      {settings && (
        <SettingsDialog
          f={f}
          motsCles={draft.motsCles}
          isNew={isNew}
          id={id}
          cats={themesOf(m)}
          onId={(v) => setNewId(slugify(v))}
          onChange={(patch, motsCles) => setDraft((d) => (d ? { ...d, fiche: { ...d.fiche, ...patch }, motsCles: motsCles ?? d.motsCles } : d))}
          onClose={() => setSettings(false)}
        />
      )}
      {picker && (
        <MediaPicker
          onClose={() => setPicker(null)}
          onPick={(media) => {
            const p = picker
            setPicker(null)
            if (p.replace) updateBlock(p.replace, (b) => ({ ...b, media }) as FicheBlock)
            else insertAt(p.at, { type: 'figure', media, legende: '', credit: '', taille: 'moyenne' })
          }}
        />
      )}
      {toast}
    </div>
  )
}

// ------------------------------------------------------------ Un encadré dans l'éditeur

const BlockFrame = memo(function BlockFrame({
  item,
  start,
  ctx,
  dropBefore,
  armed,
  beingDragged,
  onArm,
  onFocusBlock,
  onDragStart,
  onDragEnd,
  onDuplicate,
  onDelete,
  onFigure,
  onChangeMedia
}: {
  item: Item
  start: number
  ctx: BlockEdit
  dropBefore: boolean
  armed: boolean
  beingDragged: boolean
  onArm: (k: string | null) => void
  onFocusBlock: (k: string) => void
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
  onDuplicate: () => void
  onDelete: () => void
  onFigure: (patch: { taille: FigureTaille }) => void
  onChangeMedia: () => void
}): ReactNode {
  const b = item.b
  return (
    <>
      {dropBefore && <div className="edit-drop-line" />}
      <div
        className={`edit-blk ${beingDragged ? 'dragging' : ''}`}
        data-key={item.key}
        // Seule la poignée fait glisser l'encadré (sinon on ne pourrait plus sélectionner le texte).
        draggable={armed}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onFocus={() => onFocusBlock(item.key)}
      >
        <div className="edit-blk-tools" contentEditable={false}>
          <button
            type="button"
            className="edit-handle"
            title="Glisser pour déplacer"
            aria-label={`Déplacer : ${NAMES[b.type]}`}
            onMouseDown={() => onArm(item.key)}
            onMouseUp={() => onArm(null)}
            onTouchStart={() => onArm(item.key)}
          >
            <GripVertical size={16} />
          </button>
          <span className="edit-blk-name">{NAMES[b.type]}</span>
          {b.type === 'figure' && (
            <>
              <Picker
                inline
                pills
                className="pk-tiny"
                label="Taille de l’illustration"
                options={[
                  { id: 'petite', label: 'Petite' },
                  { id: 'moyenne', label: 'Moyenne' },
                  { id: 'grande', label: 'Large' }
                ]}
                value={b.taille}
                onChange={(v) => onFigure({ taille: v as FigureTaille })}
              />
              <button type="button" className="edit-icon" title="Changer l’illustration" aria-label="Changer l’illustration" onClick={onChangeMedia}>
                <ImageIcon size={15} />
              </button>
            </>
          )}
          <button type="button" className="edit-icon" title="Dupliquer" aria-label={`Dupliquer : ${NAMES[b.type]}`} onClick={onDuplicate}>
            <Copy size={15} />
          </button>
          <button type="button" className="edit-icon danger" title="Supprimer" aria-label={`Supprimer : ${NAMES[b.type]}`} onClick={onDelete}>
            <X size={16} />
          </button>
        </div>
        <BlockEditProvider value={ctx}>
          <FicheBlockView b={b} start={start} compact={false} />
        </BlockEditProvider>
      </div>
    </>
  )
})

// ------------------------------------------------------------ Gras, italique, code

/** Petite barre au-dessus du texte sélectionné dans la fiche. */
function FormatBar(): ReactNode {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const onSel = (): void => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) return setPos(null)
      const node = sel.anchorNode
      const el = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('.edit-canvas .edit-text')
      if (!el || el.classList.contains('plain')) return setPos(null)
      const r = sel.getRangeAt(0).getBoundingClientRect()
      if (!r.width && !r.height) return setPos(null)
      setPos({ x: r.left + r.width / 2, y: r.top })
    }
    document.addEventListener('selectionchange', onSel)
    addEventListener('scroll', onSel, true)
    return () => {
      document.removeEventListener('selectionchange', onSel)
      removeEventListener('scroll', onSel, true)
    }
  }, [])
  if (!pos) return null
  const cmd = (c: 'bold' | 'italic'): void => {
    document.execCommand(c)
  }
  const code = (): void => {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    const field = (range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest('.edit-text')
    if (!field) return
    const inCode = (range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest('code')
    if (inCode && field.contains(inCode)) inCode.replaceWith(...inCode.childNodes)
    else {
      const el = document.createElement('code')
      el.append(range.extractContents())
      range.insertNode(el)
    }
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  return (
    <div className="edit-formatbar" style={{ left: pos.x, top: pos.y }} role="toolbar" aria-label="Mise en forme" onMouseDown={(e) => e.preventDefault()}>
      <button type="button" title="Gras (Ctrl+B)" aria-label="Gras" onClick={() => cmd('bold')}>
        <Bold size={16} />
      </button>
      <button type="button" title="Italique (Ctrl+I)" aria-label="Italique" onClick={() => cmd('italic')}>
        <Italic size={16} />
      </button>
      <button type="button" title="Code" aria-label="Code" onClick={code}>
        <Code size={16} />
      </button>
    </div>
  )
}

// ------------------------------------------------------------ Réglages

function SettingsDialog({
  f,
  motsCles,
  isNew,
  id,
  cats,
  onId,
  onChange,
  onClose
}: {
  f: LibFiche
  motsCles: string
  isNew: boolean
  id: string
  cats: string[]
  onId: (v: string) => void
  onChange: (patch: Partial<LibFiche>, motsCles?: string) => void
  onClose: () => void
}): ReactNode {
  const [newCat, setNewCat] = useState<string | null>(null)
  return (
    <Dialog
      title="Réglages de la fiche"
      onClose={onClose}
      foot={
        <button type="button" className="pt-btn pt-btn-dark" onClick={onClose}>
          OK
        </button>
      }
    >
      <p className="pt-sub">Rien n’est en ligne tant que la fiche n’est pas enregistrée.</p>
      <div className="edit-grid2">
        {isNew && (
          <label className="edit-field edit-span2">
            <span>Identifiant dans l’adresse (ne change plus ensuite)</span>
            <input value={id} onChange={(e) => onId(e.target.value)} placeholder="d’après le titre" />
          </label>
        )}
        <div className="edit-field">
          <span>Catégorie</span>
          {newCat === null ? (
            <Picker
              compact
              label="Catégorie"
              options={[
                { id: '', label: 'Sans catégorie', icon: <FolderOpen />, tint: 'var(--pt-cream)' },
                ...[...new Set([...cats, f.theme].filter(Boolean))].map((t, i) => ({ id: t, label: t, icon: <Folder />, tint: CAT_TINTS[i % CAT_TINTS.length] })),
                { id: '\u0000', label: 'Nouvelle catégorie…', icon: <Plus />, tint: 'var(--pt-cream)' }
              ]}
              value={f.theme}
              onChange={(v) => {
                if (v === '\u0000') setNewCat('')
                else onChange({ theme: v })
              }}
            />
          ) : (
            <span className="edit-row">
              <input
                autoFocus
                className="edit-input"
                value={newCat}
                placeholder="Nom de la catégorie"
                onChange={(e) => {
                  setNewCat(e.target.value)
                  onChange({ theme: e.target.value })
                }}
              />
              <button type="button" className="edit-icon" onClick={() => setNewCat(null)} aria-label="Choisir dans la liste">
                <X size={15} />
              </button>
            </span>
          )}
        </div>
        <label className="edit-field">
          <span>Durée de révision conseillée (minutes)</span>
          <input type="number" min={5} max={600} value={f.dureeMin} onChange={(e) => onChange({ dureeMin: Number(e.target.value) || 0 })} />
        </label>
        <label className="edit-field edit-span2">
          <span>Résumé (sous le titre, dans les listes)</span>
          <textarea rows={3} value={f.resume} onChange={(e) => onChange({ resume: e.target.value })} />
        </label>
        <label className="edit-field edit-span2">
          <span>Mots-clés pour la recherche (séparés par des virgules)</span>
          <input value={motsCles} onChange={(e) => onChange({}, e.target.value)} />
        </label>
      </div>
    </Dialog>
  )
}

