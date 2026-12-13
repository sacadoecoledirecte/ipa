// « Je me teste » : le quiz d'une fiche de la bibliothèque, une question à la fois, avec l'explication
// juste après chaque réponse. Se tester fait plus retenir que relire.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, RotateCcw, X } from 'lucide-react'
import type { LibQuizQuestion } from '../../../shared/library'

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
              ? 'Bravo, ce chapitre est bien en place. Sacado te le reproposera dans quelques jours pour ne pas l’oublier.'
              : ratio >= 0.5
                ? 'Pas mal ! Relis les parties où tu t’es trompé, puis refais le quiz.'
                : 'Ce chapitre n’est pas encore en place : relis la fiche, puis refais le quiz. C’est normal, c’est comme ça qu’on apprend.'}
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
