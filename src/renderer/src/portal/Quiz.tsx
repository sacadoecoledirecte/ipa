// « Je me teste » : le quiz d'une fiche de la bibliothèque, une question à la fois, avec l'explication
// juste après chaque réponse. Se tester fait plus retenir que relire.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, RotateCcw, X } from 'lucide-react'
import { quizSets, type LibFiche, type LibQuizQuestion } from '../../../shared/library'

export function Quiz({ questions, onDone, title = 'Je me teste' }: { questions: LibQuizQuestion[]; onDone?: (ok: number, total: number) => void; title?: string }): ReactNode {
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [ok, setOk] = useState(0)
  const [round, setRound] = useState(0)
  const reported = useRef(-1)
  const done = i >= questions.length
  const q = questions[i]

  useEffect(() => {
    if (done && reported.current !== round) {
      reported.current = round
      onDone?.(ok, questions.length)
    }
  }, [done, ok, questions.length, onDone, round])

  if (!questions.length) return null

  if (done) {
    const ratio = ok / questions.length
    return (
      <section className="pt-quiz" aria-live="polite">
        <h2 className="pt-quiz-title">{title}</h2>
        <div className="pt-quiz-score">
          <span className="pt-quiz-big">
            {ok}/{questions.length}
          </span>
          <span>
            {ratio >= 0.8
              ? 'Bravo, c’est en place ! On le revoit dans quelques jours.'
              : ratio >= 0.5
                ? 'Pas mal ! Relis les parties où tu t’es trompé, puis refais le quiz.'
                : 'Pas encore en place : relis la fiche, puis refais le quiz.'}
          </span>
        </div>
        <button
          type="button"
          className="pt-btn"
          onClick={() => {
            setI(0)
            setOk(0)
            setPicked(null)
            setRound((r) => r + 1)
          }}
        >
          <RotateCcw size={16} /> Refaire le quiz
        </button>
      </section>
    )
  }

  return (
    <section className="pt-quiz">
      <div className="pt-quiz-head">
        <h2 className="pt-quiz-title">{title}</h2>
        <span className="pt-quiz-count">
          Question {i + 1} sur {questions.length}
        </span>
      </div>
      <div className="pt-quiz-bar" aria-hidden="true">
        <span style={{ width: `${(i / questions.length) * 100}%` }} />
      </div>
      <p className="pt-quiz-q">{q!.question}</p>
      <div className="pt-quiz-choices" role="group" aria-label="Réponses">
        {q!.choix.map((c, k) => {
          const state = picked === null ? '' : k === q!.reponse ? 'good' : k === picked ? 'bad' : 'off'
          return (
            <button
              key={k}
              type="button"
              className={`pt-choice ${state}`}
              disabled={picked !== null}
              onClick={() => {
                setPicked(k)
                if (k === q!.reponse) setOk((n) => n + 1)
              }}
            >
              <span className="pt-choice-mark" aria-hidden="true">
                {state === 'good' ? <Check size={16} /> : state === 'bad' ? <X size={16} /> : String.fromCharCode(65 + k)}
              </span>
              {c}
            </button>
          )
        })}
      </div>
      {picked !== null && (
        <div className={`pt-quiz-expl ${picked === q!.reponse ? 'good' : 'bad'}`} aria-live="polite">
          <b>{picked === q!.reponse ? 'Bonne réponse.' : `Réponse : ${q!.choix[q!.reponse]}.`}</b> {q!.explication}
        </div>
      )}
      {picked !== null && (
        <button
          type="button"
          className="pt-btn pt-btn-primary"
          onClick={() => {
            setPicked(null)
            setI((n) => n + 1)
          }}
        >
          {i + 1 < questions.length ? 'Question suivante' : 'Voir mon score'}
        </button>
      )}
    </section>
  )
}

// ------------------------------------------------- Plusieurs quiz

const TOUR = 'sacado:quiz-tour'

function tours(): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(TOUR) ?? '{}') as Record<string, number>) ?? {}
  } catch {
    return {}
  }
}

/** Le quiz à proposer cette fois-ci pour ce chapitre (à tour de rôle : pas toujours les mêmes questions). */
export function nextQuizIndex(key: string, count: number): number {
  return count ? (tours()[key] ?? 0) % count : 0
}

/** Ce quiz a été fait : la prochaine fois, ce sera le suivant. */
function advance(key: string, done: number, count: number): void {
  try {
    localStorage.setItem(TOUR, JSON.stringify({ ...tours(), [key]: (done + 1) % count }))
  } catch {
    /* stockage indisponible : toujours le premier */
  }
}

/**
 * Les quiz d'une fiche : un seul, ou plusieurs au choix (le suivant est proposé d'office, à tour de rôle).
 * `key` : « niveau/matiere/chapitre ».
 */
export function QuizSets({
  f,
  chapterKey,
  onDone,
  title
}: {
  f: Pick<LibFiche, 'quiz' | 'quizzes'>
  chapterKey: string
  onDone?: (ok: number, total: number) => void
  title?: string
}): ReactNode {
  const sets = quizSets(f)
  const [pick, setPick] = useState(() => nextQuizIndex(chapterKey, sets.length))
  if (!sets.length) return null
  const cur = Math.min(pick, sets.length - 1)
  const done = (ok: number, total: number): void => {
    if (sets.length > 1) advance(chapterKey, cur, sets.length)
    onDone?.(ok, total)
  }
  return (
    <>
      {sets.length > 1 && (
        <div className="pt-chips pt-quiz-sets" role="group" aria-label="Choisir un quiz">
          {sets.map((q, i) => (
            <button key={i} type="button" className={`pt-chip ${i === cur ? 'active' : ''}`} aria-pressed={i === cur} onClick={() => setPick(i)}>
              {q.titre}
            </button>
          ))}
        </div>
      )}
      <Quiz key={cur} questions={sets[cur]!.questions} onDone={done} title={title} />
    </>
  )
}
