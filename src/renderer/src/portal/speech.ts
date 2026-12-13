// « Écouter la fiche » : lecture à voix haute par la synthèse vocale du navigateur (gratuite, rien
// n'est envoyé nulle part par Sacado). Le texte est découpé en petites phrases : certains navigateurs
// coupent une lecture trop longue au bout de quelques secondes.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ficheToMarkdown } from '../../../shared/fiche'
import type { FicheContent } from '../../../shared/types'

/** Texte à lire : la fiche sans le corrigé, sans la mise en forme Markdown. */
export function speechText(titre: string, fiche: FicheContent): string {
  const md = ficheToMarkdown({ title: titre, fiche, markdown: undefined })
  return md
    .split(/\n## Corrigé\b/)[0]!
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*\|?\s*-{3}.*$/gm, '')
    .replace(/[#>*`|_]/g, ' ')
    .replace(/^\s*-\s+/gm, '')
    .replace(/→/g, ', puis ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

function chunks(text: string): string[] {
  const out: string[] = []
  for (const line of text.split('\n')) {
    const sentences = line.match(/[^.!?;:]+[.!?;:]*/g) ?? [line]
    let cur = ''
    for (const s of sentences) {
      if ((cur + s).length > 180 && cur) {
        out.push(cur.trim())
        cur = ''
      }
      cur += s
    }
    if (cur.trim()) out.push(cur.trim())
  }
  return out
}

function frenchVoice(): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices()
  return voices.find((v) => v.lang === 'fr-FR' && v.localService) ?? voices.find((v) => v.lang.startsWith('fr')) ?? null
}

export type SpeechState = 'idle' | 'playing' | 'paused'

export function useSpeech(): { supported: boolean; state: SpeechState; play: (text: string) => void; pause: () => void; resume: () => void; stop: () => void } {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [state, setState] = useState<SpeechState>('idle')
  const run = useRef(0)

  const stop = useCallback(() => {
    run.current++
    if (supported) speechSynthesis.cancel()
    setState('idle')
  }, [supported])

  const play = useCallback(
    (text: string) => {
      if (!supported) return
      speechSynthesis.cancel()
      const id = ++run.current
      const parts = chunks(text)
      const voice = frenchVoice()
      let i = 0
      const next = (): void => {
        if (id !== run.current) return
        if (i >= parts.length) {
          setState('idle')
          return
        }
        const u = new SpeechSynthesisUtterance(parts[i++])
        u.lang = 'fr-FR'
        if (voice) u.voice = voice
        u.rate = 1
        u.onend = next
        u.onerror = () => id === run.current && setState('idle')
        speechSynthesis.speak(u)
      }
      setState('playing')
      next()
    },
    [supported]
  )

  const pause = useCallback(() => {
    if (!supported) return
    speechSynthesis.pause()
    setState('paused')
  }, [supported])

  const resume = useCallback(() => {
    if (!supported) return
    speechSynthesis.resume()
    setState('playing')
  }, [supported])

  // Quitter la page arrête la lecture.
  useEffect(() => () => stop(), [stop])
  return { supported, state, play, pause, resume, stop }
}
