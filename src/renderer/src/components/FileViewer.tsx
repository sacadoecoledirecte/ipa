// Visionneuse de fichiers (Cloud, documents d'une révision) : PDF, images, textes ; sinon, téléchargement.
// Fenêtres communes du Cloud : nom (nouveau dossier, renommer) et choix d'un dossier (déplacer, ajouter).

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { ChevronRight, Cloud, Download, FileQuestion, Folder, FolderInput, Users, X } from 'lucide-react'
import type { DriveListing, FileContent } from '../../../shared/types'
import { errorMessage } from '../lib/format'
import { api, useBackClose } from '../lib/hooks'
import { PdfViewer } from './PdfViewer'
import { useToast } from './Toasts'
import { Spinner } from './ui'

const TEXT_EXT = /\.(txt|md|csv|json|py|js|ts|html|css|c|cpp|h|java|sql|xml|yml|yaml)$/i

export function isPdf(name: string, mime: string): boolean {
  return mime === 'application/pdf' || /\.pdf$/i.test(name)
}
export function isImage(name: string, mime: string): boolean {
  return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name)
}
export function isText(name: string, mime: string): boolean {
  return mime.startsWith('text/') || TEXT_EXT.test(name)
}

/** « 1,2 Mo », « 340 Ko ». */
export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`
  const mo = bytes / (1024 * 1024)
  return `${mo < 10 ? mo.toFixed(1).replace('.', ',') : Math.round(mo)} Mo`
}

/** Image affichée depuis ses octets (adresse temporaire libérée ensuite). */
function BlobImage({ bytes, mime, alt }: { bytes: Uint8Array; mime: string; alt: string }): ReactNode {
  const url = useMemo(() => URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime || 'image/jpeg' })), [bytes, mime])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  return <img className="fv-image" src={url} alt={alt} />
}

/**
 * Fenêtre d'aperçu. `load` va chercher le contenu (Cloud, document d'une révision) ; `name` et `mime`
 * sont connus d'avance (affichés dans la liste).
 */
export function FileViewer({
  name,
  mime,
  load,
  onClose,
  actions
}: {
  name: string
  mime: string
  load: () => Promise<FileContent>
  onClose: () => void
  actions?: ReactNode
}): ReactNode {
  const toast = useToast()
  const [content, setContent] = useState<FileContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  useBackClose(onClose)

  useEffect(() => {
    let cancelled = false
    load()
      .then((c) => !cancelled && setContent(c))
      .catch((e: unknown) => !cancelled && setError(errorMessage(e)))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const type = content?.mime && content.mime !== 'application/octet-stream' ? content.mime : mime
  const text = content?.text ?? (content?.bytes && isText(name, type) ? new TextDecoder().decode(content.bytes) : null)

  const download = async (): Promise<void> => {
    if (!content) return
    const bytes = content.bytes ?? new TextEncoder().encode(content.text ?? '')
    try {
      await api().app.saveFile(name, bytes, type || 'application/octet-stream')
      toast(api().platform === 'desktop' ? 'Enregistré dans Téléchargements' : 'Fichier enregistré', 'success')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <div className="modal-backdrop fv-backdrop" onClick={onClose}>
      <div className="fv" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={name}>
        <div className="fv-head">
          <strong className="fv-name">{name}</strong>
          {actions}
          <button className="btn btn-small" onClick={() => void download()} disabled={!content}>
            <Download size={14} /> <span className="hide-narrow">Télécharger</span>
          </button>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <div className="fv-body">
          {error ? (
            <div className="form-error">{error}</div>
          ) : !content ? (
            <div className="fv-loading">
              <Spinner size={22} />
            </div>
          ) : content.bytes && isPdf(name, type) ? (
            <PdfViewer data={content.bytes} />
          ) : content.bytes && isImage(name, type) ? (
            <BlobImage bytes={content.bytes} mime={type} alt={name} />
          ) : text !== null ? (
            <pre className="fv-text">{text || '(vide)'}</pre>
          ) : (
            <div className="fv-none">
              <FileQuestion size={34} />
              <span>Pas d’aperçu pour ce type de fichier.</span>
              <button className="btn btn-primary" onClick={() => void download()}>
                <Download size={15} /> Télécharger
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ============================================================ Nom

export function NameDialog({
  title,
  initial = '',
  action,
  onSubmit,
  onClose
}: {
  title: string
  initial?: string
  action: string
  onSubmit: (name: string) => Promise<void>
  onClose: () => void
}): ReactNode {
  const toast = useToast()
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  useBackClose(onClose)
  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSubmit(name.trim())
      onClose()
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal modal-small" onClick={(e) => e.stopPropagation()} onSubmit={(e) => void submit(e)}>
        <h2>{title}</h2>
        <input
          className="text-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          autoFocus
          onFocus={(e) => {
            // Renommer « cours.pdf » : seul « cours » est sélectionné.
            const dot = e.target.value.lastIndexOf('.')
            e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length)
          }}
        />
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={!name.trim() || busy}>
            {busy && <Spinner size={14} />} {action}
          </button>
        </div>
      </form>
    </div>
  )
}

// =================================================== Choix d'un dossier

/**
 * Choisir un dossier du Cloud (déplacer un élément, y ajouter une révision). `shared` : proposer aussi
 * les dossiers partagés par d'autres ; `exclude` : dossier qu'on déplace (on ne peut pas y entrer).
 */
export function FolderPicker({
  title,
  action,
  shared = false,
  exclude,
  onPick,
  onClose
}: {
  title: string
  action: string
  shared?: boolean
  exclude?: string
  onPick: (folderId: string | null) => Promise<void>
  onClose: () => void
}): ReactNode {
  const toast = useToast()
  const [at, setAt] = useState<string | null>(null)
  const [listing, setListing] = useState<DriveListing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useBackClose(onClose)

  useEffect(() => {
    let cancelled = false
    setListing(null)
    setError(null)
    api()
      .drive.list(at ?? undefined)
      .then((l) => !cancelled && setListing(l))
      .catch((e: unknown) => !cancelled && setError(errorMessage(e)))
    return () => {
      cancelled = true
    }
  }, [at])

  const pick = async (): Promise<void> => {
    setBusy(true)
    try {
      await onPick(at)
      onClose()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const folders = (listing?.items ?? []).filter((n) => n.kind === 'folder' && n.id !== exclude)
  const others = at === null && shared ? (listing?.shared ?? []) : []
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal picker" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Fermer">
          <X size={18} />
        </button>
        <h2>{title}</h2>
        <nav className="crumbs">
          <button className="link-btn" onClick={() => setAt(null)}>
            <Cloud size={14} /> Cloud
          </button>
          {listing?.path.map((p) => (
            <span key={p.id} className="crumb">
              <ChevronRight size={13} />
              <button className="link-btn" onClick={() => setAt(p.id)}>
                {p.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="picker-list">
          {error ? (
            <div className="form-error">{error}</div>
          ) : !listing ? (
            <div className="card-loading">
              <Spinner />
            </div>
          ) : folders.length + others.length === 0 ? (
            <p className="muted-line">Aucun sous-dossier.</p>
          ) : (
            [...folders, ...others].map((f) => (
              <button key={f.id} className="picker-item" onClick={() => setAt(f.id)}>
                {f.ownedByMe ? <Folder size={17} /> : <Users size={17} />}
                <span>{f.name}</span>
                {!f.ownedByMe && <span className="muted">{f.owner}</span>}
                <ChevronRight size={15} className="picker-go" />
              </button>
            ))
          )}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Annuler
          </button>
          <button className="btn btn-primary" onClick={() => void pick()} disabled={busy || !listing}>
            {busy ? <Spinner size={14} /> : <FolderInput size={15} />} {action}
            {listing?.folder ? ` dans « ${listing.folder.name} »` : ' à la racine'}
          </button>
        </div>
      </div>
    </div>
  )
}
