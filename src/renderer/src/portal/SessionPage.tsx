// Séance de révision d'un chapitre : des étapes adaptées à « Ma façon de réviser » (découvrir,
// s'approprier, se tester), un minuteur, puis « trop court / bien / trop long » pour ajuster les
// prochaines durées. Le chapitre est reproposé 1, 3 puis 7 jours après (répétition espacée).

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, Eye, EyeOff, Headphones, Pause, Play, SkipForward, Square } from 'lucide-react'
import { nextReview, sessionSteps, type SessionStep } from '../../../shared/library'
import { FicheSheet, type SheetDoc } from '../components/FicheSheet'
import { MethodeBanner, findChapter, Link, Loading, NotFound, timeFor } from './Portal'
import { Quiz } from './Quiz'
import { speechText, useSpeech } from './speech'
import { adjustFactor, getMethode, getProgress, loadFiche, loadIndex, paths, updateProgress, useLoad } from './store'

const RING = 2 * Math.PI * 88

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
    g.gain.setValueAtTime(0.18, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.6)
    setTimeout(() => void ctx.close(), 1000)
  } catch {
    /* pas de son : tant pis */
  }
}

export function SessionPage({ niveau, matiere, chapitre }: { niveau: string; matiere: string; chapitre: string }): ReactNode {
  const index = useLoad(loadIndex, [])
  const fiche = useLoad(() => loadFiche(niveau, matiere, chapitre), [niveau, matiere, chapitre])
  const key = `${niveau}/${matiere}/${chapitre}`
  // La séance est calculée une fois à l'ouverture (elle ne change pas pendant qu'on la fait).
  const [methode] = useState(getMethode)
  const [progress] = useState(() => getProgress(key))
  const found = index.data ? findChapter(index.data, niveau, matiere, chapitre) : null
  const plan = useMemo(() => {
    if (!found?.c) return null
    const t = timeFor(found.c, methode, progress)
    const seance = (progress?.seances ?? 0) % t.count
    const last = seance === t.count - 1
    return { ...t, seance, last, steps: sessionSteps(t.each, methode, seance, last) }
  }, [found?.c, methode, progress])

  const [step, setStep] = useState(0)
  const [left, setLeft] = useState<number | null>(null)
  const [running, setRunning] = useState(false)
  const [ended, setEnded] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [showFiche, setShowFiche] = useState(false)
  const speech = useSpeech()
  const current: SessionStep | undefined = plan?.steps[step]
  const total = (current?.minutes ?? 0) * 60
  const remaining = left ?? total

  // Le minuteur.
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => {
      setLeft((l) => {
        const v = (l ?? total) - 1
        if (v <= 0) {
          setRunning(false)
          ding()
          return 0
        }
        return v
      })
    }, 1000)
    return () => clearInterval(id)
  }, [running, total])

  // L'écran ne s'éteint pas pendant que le minuteur tourne (si le navigateur le permet).
  useEffect(() => {
    if (!running || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    navigator.wakeLock
      .request('screen')
      .then((l) => (lock = l))
      .catch(() => undefined)
    return () => void lock?.release().catch(() => undefined)
  }, [running])

  useEffect(() => {
    if (fiche.data) document.title = running ? `${clock(remaining)} · ${fiche.data.titre}` : `Réviser · ${fiche.data.titre}`
  }, [running, remaining, fiche.data])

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

  if (index.error || fiche.error) return fiche.error?.includes('existe pas') ? <NotFound /> : <Loading error={index.error ?? fiche.error} />
  if (!index.data || !fiche.data) return <Loading error={null} />
  if (!found?.c || !plan || !doc || !current) return <NotFound />
  const f = fiche.data
  const { m } = found

  const goStep = (i: number): void => {
    speech.stop()
    setStep(i)
    setLeft(null)
    setShowFiche(false)
  }

  const finish = (fb: 'court' | 'bien' | 'long'): void => {
    adjustFactor(fb)
    const now = Date.now()
    updateProgress(key, (p) => {
      const seances = p.seances + 1
      return { ...p, seances, finiLe: now, prochaine: plan.last ? nextReview({ ...p, seances }, now) : now + 86_400_000 }
    })
    setFeedback(fb)
  }

  if (ended) {
    return (
      <section className="pt-narrow">
        <span className="pt-kicker">{f.titre}</span>
        <h1>Séance finie, bravo !</h1>
        {!feedback ? (
          <>
            <p className="pt-sub">Cette séance de {plan.each} minutes était…</p>
            <div className="pt-row" role="group" aria-label="Avis sur la durée">
              <button type="button" className="pt-btn pt-btn-big" onClick={() => finish('court')}>
                Trop courte
              </button>
              <button type="button" className="pt-btn pt-btn-big pt-btn-primary" onClick={() => finish('bien')}>
                Bien
              </button>
              <button type="button" className="pt-btn pt-btn-big" onClick={() => finish('long')}>
                Trop longue
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="pt-sub">
              {feedback === 'bien' ? 'Noté.' : 'Noté : les prochaines durées sont ajustées.'}{' '}
              {plan.last
                ? 'Sacado te reproposera ce chapitre dans quelques jours : c’est ce qui le fait rester.'
                : `Il te reste ${plan.count - plan.seance - 1} séance${plan.count - plan.seance - 1 > 1 ? 's' : ''} pour ce chapitre : idéalement demain.`}
            </p>
            <div className="pt-row">
              <Link to={paths.subject(niveau, m.id)} className="pt-btn pt-btn-primary pt-btn-big">
                Autres chapitres de {m.nom}
              </Link>
              <Link to={paths.fiche(niveau, m.id, found.c.id)} className="pt-btn pt-btn-big">
                Revoir la fiche
              </Link>
            </div>
          </>
        )}
      </section>
    )
  }

  const hideByDefault = current.id === 'reecrire' || current.id === 'schema' || current.id === 'reciter' || current.id === 'quiz' || current.id === 'pretest'
  const ficheVisible = hideByDefault ? showFiche : current.id !== 'pause'

  return (
    <>
      <nav className="pt-crumbs" aria-label="Fil d’Ariane">
        <Link to={paths.subject(niveau, m.id)}>
          {m.nom} · {niveau}
        </Link>
        <span aria-hidden="true">›</span>
        <Link to={paths.fiche(niveau, m.id, found.c.id)}>{f.titre}</Link>
        <span aria-hidden="true">›</span>
        <span>Réviser</span>
      </nav>

      <div className="pt-session">
        <div className="pt-timer">
          <span className="pt-timer-tag">
            Séance {plan.seance + 1} sur {plan.count} · étape {step + 1} sur {plan.steps.length}
          </span>
          <div className="pt-ring">
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="88" className="pt-ring-track" />
              <circle cx="100" cy="100" r="88" className="pt-ring-fill" style={{ strokeDasharray: RING, strokeDashoffset: RING * (1 - remaining / Math.max(1, total)) }} />
            </svg>
            <div className="pt-ring-text">
              <span role="timer" className="pt-clock">
                {clock(remaining)}
              </span>
              <span>{remaining === 0 ? 'temps écoulé' : running ? 'en cours' : left === null ? 'prêt' : 'en pause'}</span>
            </div>
          </div>
          <b className="pt-timer-step">{current.titre}</b>
          <span className="pt-timer-detail">{current.detail}</span>
          <div className="pt-timer-btns">
            {remaining > 0 && (
              <button type="button" className={`pt-btn pt-btn-big ${running ? 'pt-btn-light' : 'pt-btn-primary'}`} onClick={() => setRunning((r) => !r)}>
                {running ? <Pause size={18} /> : <Play size={18} />}
                {running ? 'Pause' : left === null ? 'Démarrer' : 'Reprendre'}
              </button>
            )}
            {step + 1 < plan.steps.length ? (
              <button type="button" className={`pt-btn pt-btn-big ${remaining === 0 ? 'pt-btn-primary' : 'pt-btn-ghost'}`} onClick={() => goStep(step + 1)}>
                <SkipForward size={18} /> Étape suivante
              </button>
            ) : (
              <button type="button" className={`pt-btn pt-btn-big ${remaining === 0 ? 'pt-btn-primary' : 'pt-btn-ghost'}`} onClick={() => setEnded(true)}>
                <Check size={18} /> J’ai fini la séance
              </button>
            )}
          </div>
        </div>

        <ol className="pt-steps">
          {plan.steps.map((s, i) => (
            <li key={`${s.id}-${i}`} className={i < step ? 'done' : i === step ? 'current' : ''}>
              <button type="button" onClick={() => goStep(i)} aria-current={i === step ? 'step' : undefined}>
                <span className="pt-step-mark">{i < step ? <Check size={14} /> : i + 1}</span>
                <span className="pt-step-title">{s.titre}</span>
                <span className="pt-step-min">{s.minutes} min</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      {!methode && <MethodeBanner />}

      {current.id === 'ecouter' && speech.supported && (
        <div className="pt-card pt-row">
          {speech.state === 'idle' ? (
            <button type="button" className="pt-btn pt-btn-primary" onClick={() => speech.play(speechText(f.titre, f.fiche))}>
              <Headphones size={16} /> Écouter la fiche
            </button>
          ) : (
            <>
              <button type="button" className="pt-btn" onClick={speech.state === 'playing' ? speech.pause : speech.resume}>
                {speech.state === 'playing' ? <Pause size={16} /> : <Play size={16} />}
                {speech.state === 'playing' ? 'Pause' : 'Reprendre'}
              </button>
              <button type="button" className="pt-btn" onClick={speech.stop}>
                <Square size={14} /> Arrêter
              </button>
            </>
          )}
          <span className="pt-sub">La voix est celle de ton appareil.</span>
        </div>
      )}

      {current.id === 'pretest' && <Quiz key="pretest" title="Mini-test de départ" questions={f.quiz.slice(0, 2)} />}
      {current.id === 'quiz' && (
        <Quiz key="quiz" questions={f.quiz} onDone={(ok, n) => updateProgress(key, (p) => ({ ...p, quiz: { ok, total: n, at: Date.now() } }))} />
      )}
      {current.id === 'pause' && (
        <div className="pt-card pt-pause">
          <b>Pause</b> : lève-toi, bois de l’eau, regarde au loin. Pas de réseaux sociaux : ton cerveau range ce que tu viens d’apprendre.
        </div>
      )}

      {hideByDefault && (
        <button type="button" className="pt-btn" onClick={() => setShowFiche((v) => !v)}>
          {showFiche ? <EyeOff size={16} /> : <Eye size={16} />} {showFiche ? 'Cacher la fiche' : current.id === 'quiz' ? 'Revoir la fiche' : 'Afficher la fiche pour comparer'}
        </button>
      )}
      {ficheVisible && (
        <div className="pt-sheet">
          <FicheSheet doc={doc} foot={<span />} />
        </div>
      )}
    </>
  )
}
