// Illustrations de la banque (images et schémas de la page /admin) : leur adresse, et leur chargement pour le PDF.
// Le site les sert à /bibliotheque/medias/<id> (server/contenu.mjs) ; les applis mobiles les prennent sur le site.

import type { FicheBlock } from '../../../shared/types'
import { isNativeApp, SITE_URL } from '../../../web/siteHttp'
import type { PdfFigure } from './fichePdf'

export function mediaUrl(id: string): string {
  return `${isNativeApp() ? SITE_URL : ''}/bibliotheque/medias/${encodeURIComponent(id)}`
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })
}

function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth || 400, h: img.naturalHeight || 300 })
    img.onerror = () => resolve({ w: 400, h: 300 })
    img.src = src
  })
}

/** Une illustration prête pour le PDF (null si elle ne se charge pas : elle est alors laissée de côté). */
async function pdfFigure(id: string): Promise<PdfFigure | null> {
  try {
    const r = await fetch(mediaUrl(id))
    if (!r.ok) return null
    const type = r.headers.get('content-type') ?? ''
    if (type.includes('svg')) {
      const svg = await r.text()
      const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
      return { svg, w: Number(vb?.[1] ?? 800), h: Number(vb?.[2] ?? 450) }
    }
    const image = await blobToDataUrl(await r.blob())
    return { image, ...(await imageSize(image)) }
  } catch {
    return null
  }
}

/** Toutes les illustrations d'une fiche, pour le PDF. */
export async function pdfFigures(blocks: FicheBlock[]): Promise<Record<string, PdfFigure>> {
  const ids = [...new Set(blocks.flatMap((b) => (b.type === 'figure' ? [b.media] : [])))]
  const out: Record<string, PdfFigure> = {}
  await Promise.all(
    ids.map(async (id) => {
      const f = await pdfFigure(id)
      if (f) out[id] = f
    })
  )
  return out
}
