// Onglet Cloud : dossiers, fichiers et révisions de l'élève rangés sur le serveur de Sacado (lié à son
// compte Sacado Cloud), et dossiers partagés par code. Voir server/drive.mjs.

import type { DriveListing, DriveNode, FileContent, RevisionDoc } from '../shared/types'
import { CloudError, cloudFile, cloudRequest } from './cloud'
import { library } from './library'
import type { PickedFile } from './platform'
import { revisions, type StoredRevision } from './store'
import { bytesToBase64, extname, uuid } from './util'

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.zip': 'application/zip',
  '.py': 'text/x-python'
}

export function mimeOf(name: string, given = ''): string {
  if (given && given !== 'application/octet-stream') return given
  return MIME_BY_EXT[extname(name)] ?? 'application/octet-stream'
}

/** Requête du Cloud : relie l'appareil au compte d'abord si besoin (et à nouveau s'il a été oublié). */
async function req<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, timeoutMs?: number): Promise<T> {
  await library.ready()
  try {
    return await cloudRequest<T>(method, path, body, timeoutMs)
  } catch (e) {
    if (e instanceof CloudError && e.status === 401 && e.body?.reason === 'account') {
      await library.relink()
      return cloudRequest<T>(method, path, body, timeoutMs)
    }
    throw e
  }
}

/** Ce qui part dans un dossier : le contenu de la révision, sans rien de personnel. */
function payload(d: StoredRevision): Partial<RevisionDoc> {
  return {
    kind: d.kind,
    title: d.title,
    subject: d.subject,
    subjectCode: d.subjectCode,
    topic: d.topic,
    testDate: d.testDate,
    model: d.model,
    sources: d.sources,
    createdAt: d.createdAt,
    fiche: d.fiche,
    markdown: d.fiche ? undefined : d.markdown,
    quiz: d.quiz,
    flashcards: d.flashcards
  }
}

async function uploadOne(parentId: string | null, f: PickedFile, chunk: number): Promise<DriveNode> {
  if (!f.bytes.length && (f.size ?? 0) > 0) throw new Error('trop lourd (20 Mo maximum).')
  const mime = mimeOf(f.name, f.mime)
  const start = await req<{ id: string; chunk: number; parts: number }>('POST', '/drive/upload/start', { parentId, name: f.name, mime, size: f.bytes.length })
  const size = start.chunk || chunk
  for (let part = 0; part < start.parts; part++) {
    const data = bytesToBase64(f.bytes.subarray(part * size, (part + 1) * size))
    await req('POST', '/drive/upload/part', { id: start.id, part, data }, 90_000)
  }
  return req<DriveNode>('POST', '/drive/upload/finish', { id: start.id })
}

export const drive = {
  list(folderId?: string): Promise<DriveListing> {
    return req<DriveListing>('GET', folderId ? `/drive?folder=${encodeURIComponent(folderId)}` : '/drive')
  },

  createFolder(parentId: string | null, name: string): Promise<DriveNode> {
    return req<DriveNode>('POST', '/drive/folder', { parentId, name })
  },

  rename(id: string, name: string): Promise<DriveNode> {
    return req<DriveNode>('POST', '/drive/rename', { id, name })
  },

  move(id: string, parentId: string | null): Promise<DriveNode> {
    return req<DriveNode>('POST', '/drive/move', { id, parentId })
  },

  async remove(id: string): Promise<void> {
    await req('POST', '/drive/delete', { id })
  },

  /** Envoie des fichiers, un par un, par morceaux de 1 Mo. */
  async upload(parentId: string | null, files: PickedFile[]): Promise<DriveNode[]> {
    const out: DriveNode[] = []
    const problems: string[] = []
    for (const f of files) {
      try {
        out.push(await uploadOne(parentId, f, 1024 * 1024))
      } catch (e) {
        problems.push(`${f.name} : ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    // Les autres fichiers sont bien envoyés : l'interface rafraîchit la liste dans tous les cas.
    if (problems.length) throw new Error(problems.join(' · '))
    return out
  },

  /** Contenu d'un fichier (le nom est connu de l'interface, qui l'a affiché dans la liste). */
  async file(id: string): Promise<FileContent> {
    await library.ready()
    const { bytes, mime } = await cloudFile(`/drive/file/${encodeURIComponent(id)}`)
    return { name: '', mime, bytes }
  },

  addRevision(parentId: string | null, docId: string): Promise<DriveNode> {
    const doc = revisions.get(docId)
    if (!doc) throw new Error('Révision introuvable.')
    if (doc.kind === 'chat') throw new Error('Les discussions restent sur ton appareil : ajoute plutôt une fiche, un quiz ou des flashcards.')
    return req<DriveNode>('POST', '/drive/revision', { parentId, doc: payload(doc) })
  },

  async revision(id: string): Promise<RevisionDoc> {
    const r = await req<{ node: DriveNode; doc: RevisionDoc }>('GET', `/drive/revision/${encodeURIComponent(id)}`)
    return { ...r.doc, id: r.node.id, from: r.node.mine ? undefined : { author: r.node.author } }
  },

  /** Copie une révision d'un dossier dans ses propres révisions. */
  async keep(id: string): Promise<RevisionDoc> {
    const r = await req<{ node: DriveNode; doc: RevisionDoc; path: Array<{ name: string }> }>('GET', `/drive/revision/${encodeURIComponent(id)}`)
    const kept: StoredRevision = {
      ...r.doc,
      id: uuid(),
      shares: undefined,
      from: r.node.mine ? undefined : { author: r.node.author, folderName: r.path[r.path.length - 1]?.name }
    }
    revisions.save(kept)
    return kept
  },

  share(id: string): Promise<DriveNode> {
    return req<DriveNode>('POST', '/drive/share', { id })
  },

  unshare(id: string): Promise<DriveNode> {
    return req<DriveNode>('POST', '/drive/unshare', { id })
  },

  join(code: string): Promise<DriveNode> {
    return req<DriveNode>('POST', '/drive/join', { code })
  },

  async leave(id: string): Promise<void> {
    await req('POST', '/drive/leave', { id })
  },

  async setPseudo(pseudo: string): Promise<string> {
    const clean = pseudo.trim().slice(0, 24)
    if (!clean) throw new Error('Choisis un pseudo.')
    return (await req<{ pseudo: string }>('POST', '/account/pseudo', { pseudo: clean })).pseudo
  }
}
