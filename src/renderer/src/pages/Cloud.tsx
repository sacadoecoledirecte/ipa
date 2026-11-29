// Onglet Cloud : « Révisions » (les fiches, quiz et flashcards de l'élève, rangés par matière), ses
// dossiers et fichiers, et les dossiers que d'autres lui ont partagés.
//
//   /cloud                      racine          /cloud?folder=<id>      un dossier
//   /cloud?folder=rev           Révisions       /cloud?folder=rev:<matière>
//   /cloud?doc=<id>             une de ses révisions
//   /cloud?item=<id>            une révision rangée dans un dossier (la sienne ou celle d'un autre)

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  BookmarkPlus,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  Download,
  File,
  FileCode2,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  ImageIcon,
  KeyRound,
  LogOut,
  MoreVertical,
  Pencil,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X
} from 'lucide-react'
import type { DriveListing, DriveNode, RevisionDoc } from '../../../shared/types'
import { useLibrary } from '../components/CloudLibrary'
import { FileViewer, FolderPicker, NameDialog, fmtSize, isImage, isPdf, isText } from '../components/FileViewer'
import { useToast } from '../components/Toasts'
import { Card, Empty, PageHeader, Spinner, SubjectDot, subjectVars } from '../components/ui'
import { useApp } from '../lib/context'
import { errorMessage } from '../lib/format'
import { api, useBackClose } from '../lib/hooks'
import { DocView, KIND_ICON, useDocs, withChildren } from './Revisions'

const REV = 'rev'

function shortDate(ts: number): string {
  return new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

function nodeIcon(n: DriveNode): ReactNode {
  if (n.kind === 'folder') return n.shared ? <Users size={17} /> : <Folder size={17} />
  if (n.kind === 'revision') {
    const k = n.mime.replace('revision/', '') as keyof typeof KIND_ICON
    return KIND_ICON[k] ?? <FileText size={17} />
  }
  if (isPdf(n.name, n.mime)) return <FileText size={17} />
  if (isImage(n.name, n.mime)) return <ImageIcon size={17} />
  if (isText(n.name, n.mime)) return <FileCode2 size={17} />
  return <File size={17} />
}

function nodeSub(n: DriveNode): string {
  const by = n.mine ? '' : ` · ${n.author}`
  if (n.kind === 'folder') return n.shared ? `Partagé · ${n.shared.members + 1} personne${n.shared.members ? 's' : ''}` : ''
  if (n.kind === 'revision') return `${n.subject ?? 'Révision'}${by}`
  return `${fmtSize(n.size)} · ${shortDate(n.updatedAt)}${by}`
}

/** Peut-on modifier cet élément ? (dans son Cloud, ou ajouté par soi dans un dossier partagé) */
const canEdit = (n: DriveNode): boolean => n.ownedByMe || n.mine

export function CloudPage(): ReactNode {
  const { params } = useApp()
  if (params.doc) return <OwnRevision id={params.doc} from={params.from} />
  if (params.item) return <FolderRevision id={params.item} from={params.from} />
  if (params.folder === REV || params.folder?.startsWith(`${REV}:`)) return <RevisionsFolder subject={params.folder.slice(REV.length + 1) || null} />
  if (params.folder) return <FolderView key={params.folder} id={params.folder} />
  return <CloudHome />
}

// ====================================================== Révisions

function OwnRevision({ id, from }: { id: string; from?: string }): ReactNode {
  const { navigate, back } = useApp()
  const docs = useDocs()
  const doc = docs.find((d) => d.id === id)
  const parent = doc?.parentId ? docs.find((d) => d.id === doc.parentId) : undefined
  if (!doc) {
    return (
      <div className="page-loading">
        <Spinner size={22} />
      </div>
    )
  }
  const folder = from ?? `${REV}:${doc.subject}`
  return (
    <DocView
      doc={doc}
      parent={parent}
      related={docs.filter((d) => d.parentId === doc.id)}
      onOpen={(d) => navigate('cloud', { doc: d, from: folder })}
      onBack={() => (parent ? back('cloud', { doc: parent.id, from: folder }) : back('cloud', { folder }))}
      backLabel={parent ? `Fiche : ${parent.topic}` : doc.subject}
    />
  )
}

function FolderRevision({ id, from }: { id: string; from?: string }): ReactNode {
  const { navigate, back } = useApp()
  const [doc, setDoc] = useState<RevisionDoc | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    api()
      .drive.revision(id)
      .then(setDoc)
      .catch((e: unknown) => setError(errorMessage(e)))
  }, [id])
  const goBack = (): void => back('cloud', from ? { folder: from } : {})
  if (error) {
    return (
      <div className="page-cloud">
        <button className="link-btn back" onClick={goBack}>
          ← Retour
        </button>
        <div className="form-error">{error}</div>
      </div>
    )
  }
  if (!doc) {
    return (
      <div className="page-loading">
        <Spinner size={22} />
      </div>
    )
  }
  return <DocView doc={doc} copyId={id} onOpen={(d) => navigate('cloud', { doc: d })} onBack={goBack} onKept={(d) => navigate('cloud', { doc: d.id })} />
}

/** « Révisions » : les révisions de l'élève, une ligne par matière, puis la liste d'une matière. */
function RevisionsFolder({ subject }: { subject: string | null }): ReactNode {
  const { navigate } = useApp()
  const docs = useDocs()
  const [adding, setAdding] = useState<RevisionDoc | null>(null)
  const toast = useToast()
  const bySubject = new Map<string, { code: string; n: number }>()
  for (const d of docs) {
    const s = bySubject.get(d.subject) ?? { code: d.subjectCode, n: 0 }
    s.n++
    bySubject.set(d.subject, s)
  }
  const list = subject ? withChildren(docs.filter((d) => d.subject === subject)) : []

  return (
    <div className="page-cloud">
      <Crumbs path={[{ id: REV, name: 'Révisions' }, ...(subject ? [{ id: `${REV}:${subject}`, name: subject }] : [])]} />
      <PageHeader title={subject ?? 'Révisions'} />
      <Card>
        {!subject ? (
          bySubject.size === 0 ? (
            <Empty icon={<Sparkles size={22} />} title="Aucune révision">
              <button className="btn btn-primary" onClick={() => navigate('revisions')}>
                <Sparkles size={15} /> Réviser
              </button>
            </Empty>
          ) : (
            <ul className="drive-list">
              {[...bySubject.entries()]
                .sort((a, b) => a[0].localeCompare(b[0], 'fr'))
                .map(([name, s]) => (
                  <li key={name} style={subjectVars(name, s.code)}>
                    <button className="drive-row" onClick={() => navigate('cloud', { folder: `${REV}:${name}` })}>
                      <span className="drive-icon subject">
                        <Folder size={17} />
                      </span>
                      <span className="drive-text">
                        <span className="drive-name">{name}</span>
                        <span className="drive-sub">
                          {s.n} révision{s.n > 1 ? 's' : ''}
                        </span>
                      </span>
                      <ChevronRight size={16} className="drive-go" />
                    </button>
                  </li>
                ))}
            </ul>
          )
        ) : (
          <ul className="drive-list">
            {list.map(({ doc: d, child }) => (
              <li key={d.id} className={child ? 'drive-child' : ''} style={subjectVars(d.subject, d.subjectCode)}>
                <button className="drive-row" onClick={() => navigate('cloud', { doc: d.id, from: `${REV}:${subject}` })}>
                  <span className="drive-icon subject">{KIND_ICON[d.kind]}</span>
                  <span className="drive-text">
                    <span className="drive-name">{d.title}</span>
                    <span className="drive-sub">
                      {shortDate(d.createdAt)}
                      {d.from && ` · de ${d.from.author}`}
                    </span>
                  </span>
                </button>
                {d.kind !== 'chat' && (
                  <button className="icon-btn" onClick={() => setAdding(d)} aria-label="Ajouter à un dossier" title="Ajouter à un dossier">
                    <FolderInput size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {adding && (
        <FolderPicker
          title="Ajouter à un dossier"
          action="Ajouter"
          shared
          onPick={async (folderId) => {
            await api().drive.addRevision(folderId, adding.id)
            toast('Ajoutée', 'success')
          }}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  )
}

// ========================================================== Racine

function useListing(folderId?: string): { listing: DriveListing | null; error: string | null; reload: () => void } {
  const [listing, setListing] = useState<DriveListing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    setError(null)
    api()
      .drive.list(folderId)
      .then((l) => !cancelled && setListing(l))
      .catch((e: unknown) => !cancelled && setError(errorMessage(e)))
    return () => {
      cancelled = true
    }
  }, [folderId, tick])
  return { listing, error, reload: useCallback(() => setTick((t) => t + 1), []) }
}

function CloudHome(): ReactNode {
  const { navigate } = useApp()
  const toast = useToast()
  const docs = useDocs()
  const [library, setLibrary] = useLibrary()
  const { listing, error, reload } = useListing()
  const [code, setCode] = useState('')
  const [joining, setJoining] = useState(false)
  const off = library?.optedOut

  const join = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setJoining(true)
    try {
      const f = await api().drive.join(code)
      setCode('')
      navigate('cloud', { folder: f.id })
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setJoining(false)
    }
  }

  const reactivate = async (): Promise<void> => {
    try {
      const s = await api().library.enable()
      setLibrary(s)
      if (s.error) toast(s.error, 'error')
      reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <div className="page-cloud">
      <PageHeader title="Cloud">{!off && listing && <FolderActions folderId={null} onChanged={reload} />}</PageHeader>

      {off && (
        <div className="cloud-off">
          <CloudOff size={20} />
          <span>Sacado Cloud est désactivé sur cet appareil.</span>
          <button className="btn btn-primary btn-small" onClick={() => void reactivate()}>
            Réactiver
          </button>
        </div>
      )}
      {listing?.usage && <UsageBar used={listing.usage.used} quota={listing.usage.quota} />}

      <Card title="Mes dossiers" icon={<Cloud size={17} />}>
        <ul className="drive-list">
          <li>
            <button className="drive-row" onClick={() => navigate('cloud', { folder: REV })}>
              <span className="drive-icon rev">
                <Sparkles size={17} />
              </span>
              <span className="drive-text">
                <span className="drive-name">Révisions</span>
                <span className="drive-sub">
                  {docs.length} fiche{docs.length > 1 ? 's' : ''}, quiz et flashcards
                </span>
              </span>
              <ChevronRight size={16} className="drive-go" />
            </button>
          </li>
          {!off && error && <li className="drive-error">{error}</li>}
          {!off && !listing && !error && (
            <li className="card-loading">
              <Spinner />
            </li>
          )}
          {listing?.items.map((n) => <NodeItem key={n.id} node={n} parentId={null} onChanged={reload} />)}
        </ul>
      </Card>

      {!off && (
        <Card title="Partagés avec moi" icon={<Users size={17} />}>
          {listing?.shared && listing.shared.length > 0 && (
            <ul className="drive-list">
              {listing.shared.map((n) => (
                <NodeItem key={n.id} node={n} parentId={null} onChanged={reload} joinedRoot />
              ))}
            </ul>
          )}
          <form className="share-row" onSubmit={(e) => void join(e)}>
            <input
              className="text-input share-code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={9}
              placeholder="Code reçu (ex. K7P 3QX)"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <button className="btn btn-primary" disabled={code.replace(/[^A-Za-z0-9]/g, '').length !== 6 || joining}>
              {joining ? <Spinner size={14} /> : <KeyRound size={15} />} Rejoindre
            </button>
          </form>
        </Card>
      )}
    </div>
  )
}

function UsageBar({ used, quota }: { used: number; quota: number }): ReactNode {
  const ratio = Math.min(1, used / quota)
  return (
    <div className="usage">
      <div className="usage-bar">
        <span className={ratio > 0.9 ? 'full' : ''} style={{ width: `${Math.max(ratio * 100, used > 0 ? 1.5 : 0)}%` }} />
      </div>
      <span className="usage-text">
        {fmtSize(used)} sur {fmtSize(quota)}
      </span>
    </div>
  )
}

// ========================================================= Dossier

function Crumbs({ path }: { path: Array<{ id: string; name: string }> }): ReactNode {
  const { navigate } = useApp()
  return (
    <nav className="crumbs">
      <button className="link-btn" onClick={() => navigate('cloud')}>
        <Cloud size={14} /> Cloud
      </button>
      {path.map((p, i) => (
        <span key={p.id} className="crumb">
          <ChevronRight size={13} />
          {i === path.length - 1 ? (
            <span className="crumb-here">{p.name}</span>
          ) : (
            <button className="link-btn" onClick={() => navigate('cloud', { folder: p.id })}>
              {p.name}
            </button>
          )}
        </span>
      ))}
    </nav>
  )
}

function FolderView({ id }: { id: string }): ReactNode {
  const { listing, error, reload } = useListing(id)
  const folder = listing?.folder

  return (
    <div className="page-cloud">
      <Crumbs path={listing?.path ?? []} />
      {error ? (
        <div className="form-error">{error}</div>
      ) : !listing || !folder ? (
        <div className="page-loading">
          <Spinner size={22} />
        </div>
      ) : (
        <>
          <PageHeader title={folder.name}>
            <FolderActions folderId={folder.id} onChanged={reload} />
          </PageHeader>
          {folder.shared && <SharePanel folder={folder} onChanged={reload} />}
          <Card>
            {listing.items.length === 0 ? (
              <Empty icon={<Folder size={22} />} title="Dossier vide" />
            ) : (
              <ul className="drive-list">
                {listing.items.map((n) => (
                  <NodeItem key={n.id} node={n} parentId={folder.id} onChanged={reload} />
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  )
}

function prettyCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
}

function SharePanel({ folder, onChanged }: { folder: DriveNode; onChanged: () => void }): ReactNode {
  const toast = useToast()
  const { navigate } = useApp()
  const code = folder.shared!.code
  const n = folder.shared!.members + 1
  const stop = async (): Promise<void> => {
    if (!confirm(`Arrêter le partage de « ${folder.name} » ? Les autres n’y auront plus accès.`)) return
    try {
      await api().drive.unshare(folder.id)
      onChanged()
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  const leave = async (): Promise<void> => {
    if (!confirm(`Quitter « ${folder.name} » ?`)) return
    try {
      await api().drive.leave(folder.id)
      navigate('cloud')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  return (
    <div className="share-code-box share-invite">
      <Users size={16} />
      <span className="share-hint">
        {folder.ownedByMe ? `${n} personne${n > 1 ? 's' : ''}` : `De ${folder.owner} · ${n} personnes`}
      </span>
      <span className="share-code">{prettyCode(code)}</span>
      <button
        className="btn btn-small"
        onClick={() =>
          void navigator.clipboard
            .writeText(code)
            .then(() => toast('Code copié', 'success'))
            .catch(() => toast('Copie impossible', 'error'))
        }
      >
        <Copy size={14} /> Copier
      </button>
      {folder.ownedByMe ? (
        <button className="btn btn-small" onClick={() => void stop()}>
          Arrêter le partage
        </button>
      ) : (
        folder.parentId === null && (
          <button className="btn btn-small" onClick={() => void leave()}>
            <LogOut size={14} /> Quitter
          </button>
        )
      )}
    </div>
  )
}

/** Boutons d'un dossier (ou de la racine) : nouveau dossier, envoyer des fichiers, ajouter une révision. */
function FolderActions({ folderId, onChanged }: { folderId: string | null; onChanged: () => void }): ReactNode {
  const toast = useToast()
  const [naming, setNaming] = useState(false)
  const [picking, setPicking] = useState(false)
  const [uploading, setUploading] = useState(false)

  const upload = (): void => {
    setUploading(true)
    api()
      .drive.upload(folderId)
      .then((list) => list.length && toast(list.length > 1 ? `${list.length} fichiers envoyés` : 'Fichier envoyé', 'success'))
      .catch((e: unknown) => toast(errorMessage(e), 'error'))
      .finally(() => {
        setUploading(false)
        onChanged()
      })
  }

  return (
    <>
      <button className="btn btn-primary" onClick={upload} disabled={uploading}>
        {uploading ? <Spinner size={14} /> : <Upload size={15} />} {uploading ? 'Envoi…' : 'Envoyer'}
      </button>
      <button className="btn" onClick={() => setNaming(true)}>
        <FolderPlus size={15} /> <span className="hide-narrow">Dossier</span>
      </button>
      {folderId && (
        <button className="btn" onClick={() => setPicking(true)}>
          <Sparkles size={15} /> <span className="hide-narrow">Révision</span>
        </button>
      )}
      {naming && (
        <NameDialog
          title="Nouveau dossier"
          action="Créer"
          onSubmit={async (name) => {
            await api().drive.createFolder(folderId, name)
            onChanged()
          }}
          onClose={() => setNaming(false)}
        />
      )}
      {picking && folderId && (
        <RevisionPicker
          onPick={async (docId) => {
            await api().drive.addRevision(folderId, docId)
            toast('Ajoutée', 'success')
            onChanged()
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}

/** Choisir une de ses révisions à ranger dans un dossier. */
function RevisionPicker({ onPick, onClose }: { onPick: (docId: string) => Promise<void>; onClose: () => void }): ReactNode {
  const toast = useToast()
  const docs = useDocs().filter((d) => d.kind !== 'chat')
  const [busy, setBusy] = useState<string | null>(null)
  useBackClose(onClose)
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal picker" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Fermer">
          <X size={18} />
        </button>
        <h2>Ajouter une révision</h2>
        <div className="picker-list">
          {docs.length === 0 ? (
            <p className="muted-line">Aucune révision.</p>
          ) : (
            docs.map((d) => (
              <button
                key={d.id}
                className="picker-item"
                style={subjectVars(d.subject, d.subjectCode)}
                disabled={!!busy}
                onClick={() => {
                  setBusy(d.id)
                  onPick(d.id)
                    .then(onClose)
                    .catch((e: unknown) => toast(errorMessage(e), 'error'))
                    .finally(() => setBusy(null))
                }}
              >
                <span className="drive-icon subject small">{busy === d.id ? <Spinner size={14} /> : KIND_ICON[d.kind]}</span>
                <span>{d.title}</span>
                <SubjectDot name={d.subject} code={d.subjectCode} size={8} />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

// ========================================================= Éléments

function NodeItem({ node, parentId, onChanged, joinedRoot = false }: { node: DriveNode; parentId: string | null; onChanged: () => void; joinedRoot?: boolean }): ReactNode {
  const { navigate } = useApp()
  const [viewing, setViewing] = useState(false)
  const [menu, setMenu] = useState(false)
  const open = (): void => {
    if (node.kind === 'folder') navigate('cloud', { folder: node.id })
    else if (node.kind === 'revision') navigate('cloud', { item: node.id, ...(parentId ? { from: parentId } : {}) })
    else setViewing(true)
  }
  return (
    <li style={node.subject ? subjectVars(node.subject) : undefined}>
      <button className="drive-row" onClick={open}>
        <span className={`drive-icon ${node.kind} ${node.subject ? 'subject' : ''}`}>{nodeIcon(node)}</span>
        <span className="drive-text">
          <span className="drive-name">{node.name}</span>
          <span className="drive-sub">{joinedRoot ? `De ${node.owner}` : nodeSub(node)}</span>
        </span>
        {node.kind === 'folder' && <ChevronRight size={16} className="drive-go" />}
      </button>
      <button className="icon-btn" onClick={() => setMenu(true)} aria-label={`Actions : ${node.name}`}>
        <MoreVertical size={17} />
      </button>
      {viewing && <FileViewer name={node.name} mime={node.mime} load={() => api().drive.file(node.id)} onClose={() => setViewing(false)} />}
      {menu && <NodeMenu node={node} joinedRoot={joinedRoot} onOpen={open} onChanged={onChanged} onClose={() => setMenu(false)} />}
    </li>
  )
}

/** Actions sur un élément (fenêtre qui s'ouvre par le bouton « ⋮ »). */
function NodeMenu({
  node,
  joinedRoot,
  onOpen,
  onChanged,
  onClose
}: {
  node: DriveNode
  joinedRoot: boolean
  onOpen: () => void
  onChanged: () => void
  onClose: () => void
}): ReactNode {
  const toast = useToast()
  const { navigate } = useApp()
  const [dialog, setDialog] = useState<'rename' | 'move' | null>(null)
  useBackClose(onClose, !dialog)

  const run = async (fn: () => Promise<unknown>, ok?: string): Promise<void> => {
    try {
      await fn()
      if (ok) toast(ok, 'success')
      onChanged()
      onClose()
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  if (dialog === 'rename') {
    return (
      <NameDialog
        title="Renommer"
        initial={node.name}
        action="Renommer"
        onSubmit={async (name) => {
          await api().drive.rename(node.id, name)
          onChanged()
        }}
        onClose={onClose}
      />
    )
  }
  if (dialog === 'move') {
    return (
      <FolderPicker
        title={`Déplacer « ${node.name} »`}
        action="Déplacer"
        exclude={node.id}
        onPick={async (folderId) => {
          await api().drive.move(node.id, folderId)
          onChanged()
        }}
        onClose={onClose}
      />
    )
  }

  const items: Array<[ReactNode, string, () => void, boolean?]> = []
  items.push([node.kind === 'folder' ? <Folder size={17} /> : <FileText size={17} />, 'Ouvrir', () => (onClose(), onOpen())])
  if (node.kind === 'revision') {
    items.push([<BookmarkPlus size={17} />, 'Garder dans mes révisions', () => void run(() => api().drive.keep(node.id), 'Ajoutée à tes révisions')])
  }
  if (node.kind === 'file') {
    items.push([
      <Download size={17} />,
      'Télécharger',
      () =>
        void run(async () => {
          const c = await api().drive.file(node.id)
          await api().app.saveFile(node.name, c.bytes ?? new TextEncoder().encode(c.text ?? ''), node.mime || c.mime)
        }, 'Fichier enregistré')
    ])
  }
  if (node.kind === 'folder' && node.ownedByMe) {
    items.push(
      node.shared
        ? [<Share2 size={17} />, 'Arrêter le partage', () => void run(() => api().drive.unshare(node.id), 'Partage arrêté')]
        : [
            <Share2 size={17} />,
            'Partager',
            () =>
              void run(async () => {
                await api().drive.share(node.id)
                navigate('cloud', { folder: node.id })
              })
          ]
    )
  }
  if (canEdit(node)) items.push([<Pencil size={17} />, 'Renommer', () => setDialog('rename')])
  if (node.ownedByMe) items.push([<FolderInput size={17} />, 'Déplacer', () => setDialog('move')])
  if (joinedRoot) {
    items.push([<LogOut size={17} />, 'Quitter le dossier', () => confirm(`Quitter « ${node.name} » ?`) && void run(() => api().drive.leave(node.id)), true])
  } else if (canEdit(node)) {
    items.push([
      <Trash2 size={17} />,
      'Supprimer',
      () =>
        confirm(node.kind === 'folder' ? `Supprimer « ${node.name} » et tout ce qu’il contient ?` : `Supprimer « ${node.name} » ?`) &&
        void run(() => api().drive.remove(node.id), 'Supprimé'),
      true
    ])
  }

  return (
    <div className="modal-backdrop sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-title">
          <span className={`drive-icon ${node.kind}`}>{nodeIcon(node)}</span>
          <strong>{node.name}</strong>
        </div>
        {items.map(([icon, label, fn, danger]) => (
          <button key={label} className={`sheet-item ${danger ? 'danger' : ''}`} onClick={fn}>
            {icon} {label}
          </button>
        ))}
      </div>
    </div>
  )
}
