// Séance de révision en « mode concentration » : une page à part, sans le menu du site, en plein écran si
// possible (pas de barre des tâches ni de notifications de Windows par-dessus). Les étapes s'enchaînent une
// par une, comme des cartes : vidéo (on passe à la suite dès qu'elle est finie), lecture de la fiche,
// travail sans la fiche, quiz, pause. Un petit minuteur discret par étape. À la fin : « trop court / bien /
// trop long » ajuste les prochaines durées ; le chapitre revient 1, 3 puis 7 jours après (répétition espacée).

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Brain, Check, Coffee, Expand, Eye, EyeOff, Lightbulb, ListChecks, Map as MapIcon, Mic, Minimize, Pause, PenLine, Play, Rocket, RotateCw, X } from 'lucide-react'
import { nextReview, sessionSteps, type LibFiche, type LibVideo, type SessionStep } from '../../../shared/library'
import { FicheSheet, type SheetDoc } from '../components/FicheSheet'
import { findChapter, Loading, NotFound, timeFor, useGo } from './Portal'
import { Quiz, QuizSets } from './Quiz'
import { adjustFactor, getMethode, getProgress, loadFiche, loadIndex, paths, updateProgress, useLoad } from './store'
import './focus.css'

function clock(s: number): string {
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Petit « ding » quand le temps d'une étape est écoulé. */
function ding(): void {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = 880
    g.gain.setValueAtTime(0.12, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.6)
    setTimeout(() => void ctx.close(), 1000)
  } catch {
    /* pas de son : tant pis */
  }
}

const STEP_ICONS: Record<SessionStep['id'], ReactNode> = {
  facile: <Rocket />,
  pretest: <ListChecks />,
  video: <Play />,
  lire: <Eye />,
  reecrire: <PenLine />,
  schema: <MapIcon />,
  reciter: <Mic />,
  quiz: <Brain />,
  pause: <Coffee />
}

const isPhone = (): boolean => matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)').matches

// ------------------------------------------------------------ Plein écran

function useFullscreen(): { on: boolean; enter: () => void; exit: () => void; supported: boolean } {
  const [on, setOn] = useState(() => !!document.fullscreenElement)
  useEffect(() => {
    const f = (): void => setOn(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', f)
    return () => document.removeEventListener('fullscreenchange', f)
  }, [])
  const supported = typeof document.documentElement.requestFullscreen === 'function'
  const enter = useCallback(() => {
    if (supported && !document.fullscreenElement) void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined)
  }, [supported])
  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
  }, [])
  return { on, enter, exit, supported }
}

/** Téléphone : la vidéo passe en paysage (Android ; l'iPhone ne le permet pas à un site). */
function useLandscape(want: boolean): void {
  useEffect(() => {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }
    if (!want || !isPhone() || typeof o?.lock !== 'function') return
    o.lock('landscape').catch(() => undefined)
    return () => {
      try {
        o.unlock()
      } catch {
        /* rien */
      }
    }
  }, [want])
}

// ------------------------------------------------------------ La séance

export function SessionPage({ niveau, matiere, chapitre }: { niveau: string; matiere: string; chapitre: string }): ReactNode {
  const go = useGo()
  const index = useLoad(loadIndex, [])
  const fiche = useLoad(() => loadFiche(niveau, matiere, chapitre), [niveau, matiere, chapitre])
  const key = `${niveau}/${matiere}/${chapitre}`
  const videoMinutes = useMemo(() => (fiche.data?.videos ?? []).map((v) => v.minutes), [fiche.data])
  // La séance est calculée une fois à l'ouverture (elle ne change pas pendant qu'on la fait).
  const [methode] = useState(getMethode)
  const [progress] = useState(() => getProgress(key))
  const found = index.data ? findChapter(index.data, niveau, matiere, chapitre) : null
  const plan = useMemo(() => {
    if (!found?.c) return null
    const t = timeFor(found.c, methode, progress)
    const seance = (progress?.seances ?? 0) % t.count
    const last = seance === t.count - 1
    return { ...t, seance, last, steps: sessionSteps(t.each, methode, seance, last, videoMinutes) }
  }, [found?.c, methode, progress, videoMinutes])

  const fs = useFullscreen()
  const [started, setStarted] = useState(false)
  const [step, setStep] = useState(0)
  const [dir, setDir] = useState<'next' | 'back'>('next')
  const [ended, setEnded] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const current: SessionStep | undefined = plan?.steps[step]
  useLandscape(started && !ended && current?.id === 'video')

  // En quittant la page : on sort du plein écran.
  useEffect(() => () => void (document.fullscreenElement && document.exitFullscreen().catch(() => undefined)), [])

  const doc = useMemo<SheetDoc | null>(
    () =>
      fiche.data && found
        ? {
            title: fiche.data.titre,
            topic: fiche.data.titre,
            subject: found.m.nom,
            subjectCode: found.m.id,
            createdAt: Date.parse(fiche.data.date) || Date.now(),
            sources: fiche.data.sources.map((s) => s.titre),
            fiche: fiche.data.fiche
          }
        : null,
    [fiche.data, found]
  )

  useEffect(() => {
    if (fiche.data) document.title = `Réviser · ${fiche.data.titre}`
  }, [fiche.data])

  const leave = (): void => {
    fs.exit()
    if (history.state?.portal) history.back()
    else go(paths.fiche(niveau, matiere, chapitre))
  }

  if (index.error || fiche.error) return <div className="focus">{fiche.error?.includes('existe pas') ? <NotFound /> : <Loading error={index.error ?? fiche.error} />}</div>
  if (!index.data || !fiche.data) return <div className="focus focus-loading">Chargement…</div>
  if (!found?.c || !plan || !doc || !current) return <NotFound />
  const f = fiche.data
  const { m } = found
  const total = plan.steps.reduce((t, s) => t + s.minutes, 0)

  const goStep = (i: number): void => {
    setDir(i < step ? 'back' : 'next')
    setStep(i)
  }
  const next = (): void => (step + 1 < plan.steps.length ? goStep(step + 1) : setEnded(true))

  const finish = (fb: 'court' | 'bien' | 'long'): void => {
    adjustFactor(fb)
    const now = Date.now()
    updateProgress(key, (p) => {
      const seances = p.seances + 1
      return { ...p, seances, finiLe: now, prochaine: plan.last ? nextReview({ ...p, seances }, now) : now + 86_400_000 }
    })
    setFeedback(fb)
  }

  const bar = (
    <header className="focus-bar">
      <button type="button" className="focus-icon" onClick={leave} aria-label="Quitter la séance">
        <X size={20} />
      </button>
      <div className="focus-progress" aria-label={`Étape ${step + 1} sur ${plan.steps.length}`}>
        {plan.steps.map((s, i) => (
          <button
            key={`${s.id}-${i}`}
            type="button"
            className={i < step || ended ? 'done' : i === step && started ? 'on' : ''}
            onClick={() => started && !ended && goStep(i)}
            aria-label={s.titre}
            title={s.titre}
          />
        ))}
      </div>
      {fs.supported && (
        <button type="button" className="focus-icon" onClick={fs.on ? fs.exit : fs.enter} aria-label={fs.on ? 'Quitter le plein écran' : 'Plein écran'}>
          {fs.on ? <Minimize size={18} /> : <Expand size={18} />}
        </button>
      )}
    </header>
  )

  // Écran d'accueil : le programme, et le bouton qui passe en plein écran (il faut un clic pour ça).
  if (!started) {
    return (
      <div className="focus">
        {bar}
        <main className="focus-stage">
          <section className="focus-card focus-intro">
            <span className="focus-kicker">
              {m.nom} · séance {plan.seance + 1}/{plan.count}
            </span>
            <h1>{f.titre}</h1>
            <ol className="focus-plan">
              {plan.steps.map((s, i) => (
                <li key={`${s.id}-${i}`} style={{ animationDelay: `${120 + i * 60}ms` }}>
                  <span className="focus-plan-icon">{STEP_ICONS[s.id]}</span>
                  <b>{s.titre}</b>
                  <span>{s.minutes} min</span>
                </li>
              ))}
            </ol>
            <p className="focus-tip">≈ {total} min. Coupe ton téléphone, on y va.</p>
            <div className="focus-actions">
              <button
                type="button"
                className="focus-btn primary big"
                onClick={() => {
                  fs.enter()
                  setStarted(true)
                }}
              >
                <Play size={20} fill="currentColor" /> C’est parti
              </button>
              {fs.supported && (
                <button type="button" className="focus-btn ghost" onClick={() => setStarted(true)}>
                  Sans plein écran
                </button>
              )}
            </div>
          </section>
        </main>
      </div>
    )
  }

  if (ended) {
    return (
      <div className="focus">
        {bar}
        <main className="focus-stage">
          <section className="focus-card focus-end">
            <span className="focus-confetti" aria-hidden="true">
              {Array.from({ length: 14 }, (_, i) => (
                <i key={i} style={{ ['--i' as string]: i }} />
              ))}
            </span>
            <h1>Séance finie, bravo !</h1>
            {!feedback ? (
              <>
                <p>Cette séance était…</p>
                <div className="focus-actions">
                  <button type="button" className="focus-btn" onClick={() => finish('court')}>
                    Trop courte
                  </button>
                  <button type="button" className="focus-btn primary" onClick={() => finish('bien')}>
                    Bien
                  </button>
                  <button type="button" className="focus-btn" onClick={() => finish('long')}>
                    Trop longue
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  {plan.last
                    ? 'Sacado te reproposera ce chapitre dans quelques jours.'
                    : `Encore ${plan.count - plan.seance - 1} séance${plan.count - plan.seance - 1 > 1 ? 's' : ''} : idéalement demain.`}
                </p>
                <div className="focus-actions">
                  <button type="button" className="focus-btn primary" onClick={leave}>
                    Terminer
                  </button>
                  <button
                    type="button"
                    className="focus-btn ghost"
                    onClick={() => {
                      fs.exit()
                      go(paths.exercices(niveau, matiere, { chapitre }))
                    }}
                  >
                    Faire un exercice
                  </button>
                </div>
              </>
            )}
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className="focus">
      {bar}
      <main className="focus-stage">
        <StepView
          key={`${current.id}-${step}`}
          dir={dir}
          step={current}
          last={step + 1 === plan.steps.length}
          doc={doc}
          f={f}
          chapterKey={key}
          video={current.video !== undefined ? f.videos?.[current.video] : undefined}
          onNext={next}
        />
      </main>
    </div>
  )
}

// ------------------------------------------------------------ Une étape

function StepView({
  step,
  dir,
  last,
  doc,
  f,
  chapterKey,
  video,
  onNext
}: {
  step: SessionStep
  dir: 'next' | 'back'
  last: boolean
  doc: SheetDoc
  f: LibFiche
  chapterKey: string
  video?: LibVideo
  onNext: () => void
}): ReactNode {
  const [over, setOver] = useState(false)
  const [showFiche, setShowFiche] = useState(false)
  const [notes, setNotes] = useState('')
  const [videoDone, setVideoDone] = useState(false)
  const onOver = useCallback(() => {
    setOver(true)
    ding()
    if (step.id === 'pause') onNext()
  }, [step.id, onNext])

  // L'écran ne s'éteint pas pendant la séance (si le navigateur le permet).
  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    navigator.wakeLock
      .request('screen')
      .then((l) => (lock = l))
      .catch(() => undefined)
    return () => void lock?.release().catch(() => undefined)
  }, [])

  const facile = useMemo<SheetDoc>(() => ({ ...doc, fiche: doc.fiche ? { ...doc.fiche, blocks: (doc.fiche.blocks ?? []).filter((b) => b.type === 'retenir') } : doc.fiche }), [doc])
  const hidden = step.id === 'reecrire' || step.id === 'schema' || step.id === 'reciter'
  const timer = <StepTimer seconds={step.minutes * 60} onOver={onOver} />

  const nextBtn = (label?: string, strong = true): ReactNode => (
    <button type="button" className={`focus-btn ${strong ? 'primary' : ''} ${over || videoDone ? 'pulse' : ''}`} onClick={onNext}>
      {label ?? (last ? 'Terminer' : 'Suivant')} <ArrowRight size={18} />
    </button>
  )

  return (
    <section className={`focus-step focus-step-${dir} focus-${step.id}`}>
      <div className="focus-step-head">
        <span className="focus-step-icon">{STEP_ICONS[step.id]}</span>
        <div>
          <h2>{step.titre}</h2>
          <p>{step.detail}</p>
        </div>
        {timer}
      </div>

      {step.id === 'facile' && (
        <div className="focus-sheet">
          <FicheSheet doc={facile} foot={<span />} />
        </div>
      )}

      {step.id === 'video' &&
        (video ? (
          <VideoPlayer v={video} onEnd={() => setVideoDone(true)} />
        ) : (
          <p className="focus-tip">Pas de vidéo pour ce chapitre.</p>
        ))}
      {step.id === 'video' && videoDone && (
        <p className="focus-done">
          <Check size={18} /> Vidéo terminée !
        </p>
      )}

      {step.id === 'lire' && (
        <div className="focus-sheet">
          <FicheSheet doc={doc} foot={<span />} />
        </div>
      )}

      {hidden && (
        <div className="focus-card focus-task">
          {step.id === 'reecrire' && (
            <textarea className="focus-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Écris ici ce que tu as retenu, sans regarder…" rows={8} autoFocus />
          )}
          {step.id === 'schema' && (
            <p className="focus-big-tip">
              <MapIcon size={28} /> Prends une feuille. Titre au centre, une branche par partie.
            </p>
          )}
          {step.id === 'reciter' && (
            <p className="focus-big-tip">
              <Mic size={28} /> Explique le chapitre à voix haute, sans regarder. Comme si tu faisais cours.
            </p>
          )}
          <button type="button" className="focus-btn ghost" onClick={() => setShowFiche((v) => !v)}>
            {showFiche ? <EyeOff size={16} /> : <Lightbulb size={16} />} {showFiche ? 'Cacher la fiche' : 'Comparer avec la fiche'}
          </button>
          {showFiche && (
            <div className="focus-sheet">
              <FicheSheet doc={doc} foot={<span />} />
            </div>
          )}
        </div>
      )}

      {step.id === 'pretest' && <Quiz key="pretest" title="Mini-test" questions={f.quiz.slice(0, 2)} />}
      {step.id === 'quiz' && (
        <QuizSets key="quiz" f={f} chapterKey={chapterKey} onDone={(ok, n) => updateProgress(chapterKey, (p) => ({ ...p, quiz: { ok, total: n, at: Date.now() } }))} />
      )}

      {step.id === 'pause' && (
        <div className="focus-breathe" aria-hidden="true">
          <span />
          <b>Respire</b>
        </div>
      )}

      <div className="focus-actions focus-step-foot">
        {step.id === 'pause' ? nextBtn('Passer la pause', false) : nextBtn()}
        {step.id === 'video' && !videoDone && (
          <button type="button" className="focus-btn ghost" onClick={() => setVideoDone(true)}>
            <RotateCw size={16} /> Je l’ai déjà vue
          </button>
        )}
      </div>
    </section>
  )
}

/** Minuteur discret d'une étape : il part tout seul ; à zéro, onOver (une fois). À part pour ne pas redessiner la fiche chaque seconde. */
function StepTimer({ seconds, onOver }: { seconds: number; onOver: () => void }): ReactNode {
  const [left, setLeft] = useState(seconds)
  const [paused, setPaused] = useState(false)
  const done = useRef(false)
  useEffect(() => {
    if (paused || left <= 0) return
    const id = setTimeout(() => setLeft((l) => Math.max(0, l - 1)), 1000)
    return () => clearTimeout(id)
  }, [paused, left])
  useEffect(() => {
    if (left === 0 && !done.current) {
      done.current = true
      onOver()
    }
  }, [left, onOver])
  const ratio = seconds ? left / seconds : 0
  return (
    <div className={`focus-timer ${left === 0 ? 'over' : ''}`}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15.5" className="track" />
        <circle cx="18" cy="18" r="15.5" className="fill" style={{ strokeDasharray: 97.4, strokeDashoffset: 97.4 * (1 - ratio) }} />
      </svg>
      <span role="timer">{left === 0 ? 'fini' : clock(left)}</span>
      {left > 0 && (
        <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Reprendre le minuteur' : 'Mettre le minuteur en pause'}>
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
      )}
    </div>
  )
}

// ------------------------------------------------------------ Vidéo : on sait quand elle est finie

/**
 * Lecteur YouTube « sans cookies ». Avec enablejsapi=1, le lecteur envoie son état à la page (postMessage) :
 * état 0 = vidéo terminée. Pas de script YouTube à charger.
 */
function VideoPlayer({ v, onEnd }: { v: LibVideo; onEnd: () => void }): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null)
  const ended = useRef(false)
  const origin = /^https?:/.test(location.origin) ? `&origin=${encodeURIComponent(location.origin)}` : ''
  useEffect(() => {
    const onMsg = (e: MessageEvent): void => {
      if (!/youtube(-nocookie)?\.com$/.test(new URL(e.origin || 'http://x').hostname)) return
      let data: { event?: string; info?: unknown } | null = null
      try {
        data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
      } catch {
        return
      }
      const state = data?.event === 'onStateChange' ? data.info : data?.event === 'infoDelivery' ? (data.info as { playerState?: number } | null)?.playerState : undefined
      if (state === 0 && !ended.current) {
        ended.current = true
        onEnd()
      }
    }
    window.addEventListener('message', onMsg)
    // Le lecteur ne parle qu'après qu'on l'a « écouté ».
    const listen = (): void => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'sacado', channel: 'widget' }), '*')
    const t = setInterval(listen, 1000)
    return () => {
      window.removeEventListener('message', onMsg)
      clearInterval(t)
    }
  }, [onEnd])
  return (
    <div className="focus-video">
      <iframe
        ref={frame}
        src={`https://www.youtube-nocookie.com/embed/${v.youtube}?autoplay=1&rel=0&hl=fr&enablejsapi=1${origin}`}
        title={v.titre}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <span className="focus-video-meta">
        {v.titre} · {v.chaine}
      </span>
    </div>
  )
}
