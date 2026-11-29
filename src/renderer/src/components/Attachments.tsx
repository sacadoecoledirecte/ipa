import { useState, type ReactNode } from 'react'
import { FileText, FileImage, FileSpreadsheet, FileArchive, File, Download, ExternalLink, Link2 } from 'lucide-react'
import type { Attachment, DownloadContext } from '../../../shared/types'
import { errorMessage } from '../lib/format'
import { api } from '../lib/hooks'
import { useToast } from './Toasts'
import { Spinner } from './ui'

function iconFor(f: Attachment): ReactNode {
  if (f.link) return <Link2 size={16} />
  const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'bmp'].includes(ext)) return <FileImage size={16} />
  if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) return <FileSpreadsheet size={16} />
  if (['zip', 'rar', '7z'].includes(ext)) return <FileArchive size={16} />
  if (['pdf', 'doc', 'docx', 'odt', 'txt', 'ppt', 'pptx', 'odp'].includes(ext)) return <FileText size={16} />
  return <File size={16} />
}

function fmtSize(bytes?: number): string {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`
}

export function Attachments({ files, context }: { files: Attachment[]; context?: DownloadContext }): ReactNode {
  const toast = useToast()
  const [busy, setBusy] = useState<number | null>(null)
  if (files.length === 0) return null

  const open = async (f: Attachment): Promise<void> => {
    // Lien vers un site (Pronote) : il s'ouvre dans le navigateur.
    if (f.link && f.url) {
      await api().app.openExternal(f.url).catch((e: unknown) => toast(errorMessage(e), 'error'))
      return
    }
    setBusy(f.id)
    try {
      await api().data.download(f, context)
      toast(api().platform === 'desktop' ? `« ${f.name} » enregistré dans Téléchargements` : `« ${f.name} » téléchargé`, 'success')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="attachments">
      {files.map((f) => (
        <button key={`${f.type}-${f.id}`} className="attachment" onClick={() => void open(f)} disabled={busy !== null} title={f.link ? f.url : undefined}>
          <span className="attachment-icon">{iconFor(f)}</span>
          <span className="attachment-name">{f.name}</span>
          {f.size ? <span className="attachment-size">{fmtSize(f.size)}</span> : null}
          <span className="attachment-action">{busy === f.id ? <Spinner size={14} /> : f.link ? <ExternalLink size={14} /> : <Download size={14} />}</span>
        </button>
      ))}
    </div>
  )
}
