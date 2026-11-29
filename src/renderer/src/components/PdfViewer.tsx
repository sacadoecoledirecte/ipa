// Lecteur de PDF intégré : affiche les pages du vrai fichier (celui qu'on télécharge), net à tous les
// zooms. Zoom : pincer avec deux doigts (téléphone), Ctrl + molette, ou les boutons − / +.
// Les pages sont dessinées quand elles approchent de l'écran (rapide même pour une fiche longue).

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Minus, Plus, Scan } from 'lucide-react'
import { Spinner } from './ui'

interface PdfPageProxy {
  getViewport(o: { scale: number }): { width: number; height: number }
  render(o: { canvasContext: CanvasRenderingContext2D; canvas: HTMLCanvasElement; viewport: unknown }): { promise: Promise<void>; cancel(): void }
}
interface PdfDocProxy {
  numPages: number
  getPage(n: number): Promise<PdfPageProxy>
  destroy?(): Promise<void>
  cleanup?(): Promise<void>
}

/** Libère la mémoire du document (selon la version de pdf.js, destroy ou cleanup). */
function release(doc: PdfDocProxy | null): void {
  try {
    void (doc?.destroy ?? doc?.cleanup)?.call(doc)?.catch?.(() => undefined)
  } catch {
    /* déjà libéré */
  }
}

const MIN_ZOOM = 1
const MAX_ZOOM = 4

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100))
}

export function PdfViewer({ data }: { data: Uint8Array }): ReactNode {
  const [pdf, setPdf] = useState<PdfDocProxy | null>(null)
  const [ratio, setRatio] = useState(297 / 210)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)

  // Ouverture du fichier (pdf.js, déjà inclus pour lire les PDF des profs).
  useEffect(() => {
    let cancelled = false
    let opened: PdfDocProxy | null = null
    setPdf(null)
    setError(null)
    void (async () => {
      try {
        const { getDocumentProxy } = await import('unpdf')
        // Copie : pdf.js garde (et vide) le tableau qu'on lui donne.
        opened = (await getDocumentProxy(data.slice())) as unknown as PdfDocProxy
        const first = await opened.getPage(1)
        const vp = first.getViewport({ scale: 1 })
        if (cancelled) return release(opened)
        setRatio(vp.height / vp.width)
        setPdf(opened)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      cancelled = true
      release(opened)
    }
  }, [data])

  // Largeur « page entière » : celle de la zone d'affichage.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = (): void => setFit(Math.max(200, Math.min(el.clientWidth - 2, 900)))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Ctrl + molette (ordinateur) et pincement à deux doigts (téléphone).
  useEffect(() => {
    const el = scroller.current
    const inner = pages.current
    if (!el || !inner) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoom((z) => clampZoom(z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))
    }
    const touches = new Map<number, { x: number; y: number }>()
    let startDist = 0
    let live = 1
    const dist = (): number => {
      const [a, b] = [...touches.values()]
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    }
    const onDown = (e: PointerEvent): void => {
      if (e.pointerType !== 'touch') return
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.size === 2) {
        startDist = dist()
        live = 1
        const [a, b] = [...touches.values()]
        const r = inner.getBoundingClientRect()
        inner.style.transformOrigin = `${(a!.x + b!.x) / 2 - r.left}px ${(a!.y + b!.y) / 2 - r.top}px`
      }
    }
    const onMove = (e: PointerEvent): void => {
      if (!touches.has(e.pointerId)) return
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.size === 2 && startDist > 0) {
        live = dist() / startDist
        inner.style.transform = `scale(${live})`
      }
    }
    const onUp = (e: PointerEvent): void => {
      if (!touches.delete(e.pointerId)) return
      if (touches.size < 2 && startDist > 0) {
        startDist = 0
        inner.style.transform = ''
        if (Math.abs(live - 1) > 0.03) setZoom((z) => clampZoom(z * live))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
    }
  }, [])

  const width = Math.round(fit * zoom)

  return (
    <div className="pdfv">
      <div className="pdfv-bar">
        <span className="pdfv-pages">{pdf ? `${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''}` : ''}</span>
        <div className="pdfv-zoom">
          <button className="icon-btn" onClick={() => setZoom((z) => clampZoom(z / 1.25))} disabled={zoom <= MIN_ZOOM} aria-label="Dézoomer">
            <Minus size={16} />
          </button>
          <span className="pdfv-percent">{Math.round(zoom * 100)} %</span>
          <button className="icon-btn" onClick={() => setZoom((z) => clampZoom(z * 1.25))} disabled={zoom >= MAX_ZOOM} aria-label="Zoomer">
            <Plus size={16} />
          </button>
          <button className="icon-btn" onClick={() => setZoom(1)} disabled={zoom === 1} aria-label="Page entière" title="Page entière">
            <Scan size={16} />
          </button>
        </div>
      </div>
      <div className="pdfv-scroll" ref={scroller}>
        <div className="pdfv-pages-list" ref={pages} style={{ width: width || undefined }}>
          {error ? (
            <div className="form-error">Impossible d’afficher le PDF : {error}</div>
          ) : !pdf || !fit ? (
            <div className="pdfv-loading">
              <Spinner size={20} />
            </div>
          ) : (
            Array.from({ length: pdf.numPages }, (_, i) => <PdfPage key={i} pdf={pdf} n={i + 1} width={width} ratio={ratio} root={scroller} />)
          )}
        </div>
      </div>
    </div>
  )
}

function PdfPage({
  pdf,
  n,
  width,
  ratio,
  root
}: {
  pdf: PdfDocProxy
  n: number
  width: number
  ratio: number
  root: RefObject<HTMLDivElement | null>
}): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(n <= 2)

  // Dessiner seulement les pages proches de l'écran.
  useEffect(() => {
    const el = box.current
    if (!el || near) return
    // Par rapport à l'écran quand c'est la page entière qui défile (fiche), ou par rapport à la zone du PDF
    // quand c'est elle qui défile (fenêtre d'aperçu) : sinon les pages suivantes ne seraient dessinées
    // qu'une fois déjà à l'écran.
    const zone = root.current
    const own = zone && getComputedStyle(zone).overflowY !== 'hidden' ? zone : null
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { root: own, rootMargin: '800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [near, root])

  useEffect(() => {
    if (!near || !width) return
    let task: { promise: Promise<void>; cancel(): void } | null = null
    let cancelled = false
    // Laisser le zoom se stabiliser avant de redessiner (molette, boutons).
    const t = setTimeout(() => {
      void (async () => {
        const page = await pdf.getPage(n)
        const c = canvas.current
        if (cancelled || !c) return
        const base = page.getViewport({ scale: 1 })
        const dpr = Math.min(window.devicePixelRatio || 1, 3)
        // Taille maximale d'une image sur téléphone : on ne la dépasse jamais.
        const scale = Math.min((width / base.width) * dpr, Math.sqrt(16_000_000 / (base.width * base.height)))
        const vp = page.getViewport({ scale })
        c.width = Math.floor(vp.width)
        c.height = Math.floor(vp.height)
        const ctx = c.getContext('2d')
        if (!ctx) return
        task = page.render({ canvasContext: ctx, canvas: c, viewport: vp })
        await task.promise.catch(() => undefined)
      })()
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(t)
      task?.cancel()
    }
  }, [pdf, n, width, near])

  return (
    <div className="pdfv-page" ref={box} style={{ height: Math.round(width * ratio) }}>
      <canvas ref={canvas} aria-label={`Page ${n}`} />
    </div>
  )
}
