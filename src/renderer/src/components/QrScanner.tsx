// Lecture du QR code de Pronote (« Code QR pour l'appli mobile ») :
//  - avec la caméra (téléphone : on vise l'écran de l'ordinateur où Pronote est ouvert) ;
//  - avec une image : capture d'écran importée, ou collée avec Ctrl+V (pratique sur ordinateur) ;
//  - ou le texte du QR code collé directement.
// Le décodage se fait dans l'appareil (jsQR) : l'image n'est envoyée nulle part.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, ClipboardPaste, ImageUp, ScanLine, X } from 'lucide-react'
import { Spinner } from './ui'

type Decode = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null

let decoder: Promise<Decode> | null = null
function loadDecoder(): Promise<Decode> {
  decoder ??= import('jsqr').then((m) => ((m as unknown as { default: Decode }).default ?? (m as unknown as Decode)))
  return decoder
}

/** Cherche un QR code dans une image (en essayant plusieurs tailles : les captures d'écran sont grandes). */
async function decodeImage(blob: Blob): Promise<string | null> {
  const decode = await loadDecoder()
  const bmp = await createImageBitmap(blob)
  try {
    for (const max of [1600, 2400, 900]) {
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
      const w = Math.max(1, Math.round(bmp.width * scale))
      const h = Math.max(1, Math.round(bmp.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(bmp, 0, 0, w, h)
      const found = decode(ctx.getImageData(0, 0, w, h).data, w, h)
      if (found?.data) return found.data
    }
    return null
  } finally {
    bmp.close()
  }
}

/** Le contenu d'un QR code Pronote est un petit JSON avec « jeton », « login » et « url ». */
export function isPronoteQr(text: string): boolean {
  try {
    const v = JSON.parse(text) as Record<string, unknown>
    return typeof v.jeton === 'string' && typeof v.login === 'string' && typeof v.url === 'string'
  } catch {
    return false
  }
}

export function QrScanner({ onResult }: { onResult: (text: string) => void }): ReactNode {
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const resultRef = useRef(onResult)
  resultRef.current = onResult

  const accept = (text: string | null, from: string): void => {
    if (!text) {
      setError(`Aucun QR code trouvé ${from}. Le QR code doit être entier et net.`)
      return
    }
    if (!isPronoteQr(text)) {
      setError('Ce QR code n’est pas celui de Pronote (« Code QR pour l’appli mobile »).')
      return
    }
    setError(null)
    resultRef.current(text)
  }

  const fromBlob = async (blob: Blob, from: string): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      accept(await decodeImage(blob), from)
    } catch {
      setError('Image illisible.')
    } finally {
      setBusy(false)
    }
  }

  // Ctrl+V d'une capture d'écran (ou du texte du QR code) n'importe où sur l'écran de connexion.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      const items = [...(e.clipboardData?.items ?? [])]
      const image = items.find((i) => i.type.startsWith('image/'))?.getAsFile()
      if (image) {
        e.preventDefault()
        void fromBlob(image, 'dans l’image collée')
        return
      }
      const text = e.clipboardData?.getData('text') ?? ''
      if (isPronoteQr(text.trim())) {
        e.preventDefault()
        accept(text.trim(), '')
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Caméra : on lit l'image plusieurs fois par seconde jusqu'à trouver le QR code.
  useEffect(() => {
    if (!camera) return
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let stopped = false
    void (async () => {
      try {
        const decode = await loadDecoder()
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
        if (stopped) return stream.getTracks().forEach((t) => t.stop())
        const video = videoRef.current!
        video.srcObject = stream
        await video.play()
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        timer = setInterval(() => {
          if (!video.videoWidth) return
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
          ctx.drawImage(video, 0, 0)
          const found = decode(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
          if (found?.data && isPronoteQr(found.data)) {
            setCamera(false)
            resultRef.current(found.data)
          }
        }, 250)
      } catch (e) {
        setCamera(false)
        const name = (e as Error)?.name
        setError(
          name === 'NotAllowedError'
            ? 'Accès à la caméra refusé : autorise-le, ou importe une capture d’écran du QR code.'
            : 'Pas de caméra disponible : importe une capture d’écran du QR code (ou colle-la avec Ctrl+V).'
        )
      }
    })()
    return () => {
      stopped = true
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [camera])

  const hasCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

  return (
    <div className="qr-scanner">
      {camera ? (
        <div className="qr-video">
          <video ref={videoRef} playsInline muted />
          <span className="qr-frame" aria-hidden />
          <button type="button" className="icon-btn qr-close" onClick={() => setCamera(false)} aria-label="Arrêter la caméra">
            <X size={18} />
          </button>
        </div>
      ) : (
        <div className="qr-actions">
          {hasCamera && (
            <button type="button" className="btn" onClick={() => setCamera(true)} disabled={busy}>
              <Camera size={16} /> Scanner
            </button>
          )}
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? <Spinner size={14} /> : <ImageUp size={16} />} Importer une image
          </button>
        </div>
      )}
      {!camera && (
        <p className="qr-paste">
          <ClipboardPaste size={13} /> Sur ordinateur : capture le QR code (Windows + Maj + S), puis <kbd>Ctrl</kbd> + <kbd>V</kbd> ici.
        </p>
      )}
      {camera && (
        <p className="qr-paste">
          <ScanLine size={13} /> Vise le QR code affiché par Pronote.
        </p>
      )}
      {error && <div className="form-error">{error}</div>}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void fromBlob(f, 'dans cette image')
        }}
      />
    </div>
  )
}
