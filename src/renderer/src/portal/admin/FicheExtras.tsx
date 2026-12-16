// Page /admin, éditeur d'une fiche : les onglets de la fin (quiz, vidéos, sources, et la fiche en code JSON).

import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Check, Copy, Eye, EyeOff, FileJson, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import type { LibFiche, LibQuiz, LibQuizQuestion, LibSource, LibVideo } from '../../../../shared/library'
import { Quiz } from '../Quiz'
import { errorText } from './common'

// ------------------------------------------------------------ Quiz

function emptyQuestion(): LibQuizQuestion {
  return { question: '', choix: ['', '', '', ''], reponse: 0, explication: '' }
}

export function QuizzesEditor({ quizzes, onChange }: { quizzes: LibQuiz[]; onChange: (q: LibQuiz[]) => void }): ReactNode {
  const [trying, setTrying] = useState<number | null>(null)
  const setQuiz = (i: number, q: LibQuiz): void => onChange(quizzes.map((x, j) => (j === i ? q : x)))
  return (
    <div className="edit-quizzes">
      <p className="pt-sub">
        Plusieurs quiz : les élèves n’ont pas toujours les mêmes questions (le suivant leur est proposé à chaque fois, et ils peuvent choisir). 4
        réponses par question en général (2 à 6), une seule bonne.
      </p>
      {quizzes.map((quiz, qi) => (
        <section key={qi} className="pt-card edit-card">
          <div className="edit-level-head">
            {qi === 0 ? (
              <h2>Quiz 1</h2>
            ) : (
              <input
                className="edit-input edit-quiz-title"
                value={quiz.titre}
                aria-label="Nom du quiz"
                onChange={(e) => setQuiz(qi, { ...quiz, titre: e.target.value })}
              />
            )}
            <span className="edit-row">
              <button type="button" className="pt-btn edit-small" onClick={() => setTrying(trying === qi ? null : qi)} disabled={!quiz.questions.length}>
                {trying === qi ? <EyeOff size={15} /> : <Eye size={15} />} {trying === qi ? 'Fermer' : 'Essayer'}
              </button>
              {quizzes.length > 1 && (
                <button
                  type="button"
                  className="pt-btn edit-small edit-danger"
                  onClick={() => {
                    if (!confirm(`Supprimer « ${qi === 0 ? 'Quiz 1' : quiz.titre} » et ses ${quiz.questions.length} questions ?`)) return
                    const next = quizzes.filter((_, j) => j !== qi)
                    onChange(next.map((q, j) => (j === 0 ? { ...q, titre: 'Quiz 1' } : q)))
                  }}
                >
                  <Trash2 size={15} /> Supprimer ce quiz
                </button>
              )}
            </span>
          </div>
          {trying === qi && (
            <div className="edit-try">
              <Quiz key={JSON.stringify(quiz.questions)} questions={quiz.questions.filter((q) => q.question.trim() && q.choix.filter(Boolean).length >= 2)} title="Essai" />
            </div>
          )}
          <ol className="edit-questions">
            {quiz.questions.map((q, i) => (
              <QuestionEditor
                key={i}
                q={q}
                n={i}
                count={quiz.questions.length}
                onChange={(nq) => setQuiz(qi, { ...quiz, questions: quiz.questions.map((x, j) => (j === i ? nq : x)) })}
                onMove={(d) => {
                  const j = i + d
                  if (j < 0 || j >= quiz.questions.length) return
                  const next = [...quiz.questions]
                  ;[next[i], next[j]] = [next[j]!, next[i]!]
                  setQuiz(qi, { ...quiz, questions: next })
                }}
                onDelete={() => setQuiz(qi, { ...quiz, questions: quiz.questions.filter((_, j) => j !== i) })}
              />
            ))}
          </ol>
          <button type="button" className="pt-btn edit-small" onClick={() => setQuiz(qi, { ...quiz, questions: [...quiz.questions, emptyQuestion()] })}>
            <Plus size={15} /> Ajouter une question
          </button>
        </section>
      ))}
      <button type="button" className="pt-btn pt-btn-dark" onClick={() => onChange([...quizzes, { titre: `Quiz ${quizzes.length + 1}`, questions: [emptyQuestion()] }])}>
        <Plus size={16} /> Ajouter un quiz
      </button>
    </div>
  )
}

function QuestionEditor({
  q,
  n,
  count,
  onChange,
  onMove,
  onDelete
}: {
  q: LibQuizQuestion
  n: number
  count: number
  onChange: (q: LibQuizQuestion) => void
  onMove: (d: number) => void
  onDelete: () => void
}): ReactNode {
  const name = useMemo(() => `q-${Math.random().toString(36).slice(2)}`, [])
  return (
    <li className="edit-question">
      <div className="edit-level-head">
        <b>Question {n + 1}</b>
        <span className="edit-mini-actions">
          <button type="button" className="edit-icon" onClick={() => onMove(-1)} disabled={n === 0} aria-label="Monter">
            <ArrowUp size={15} />
          </button>
          <button type="button" className="edit-icon" onClick={() => onMove(1)} disabled={n === count - 1} aria-label="Descendre">
            <ArrowDown size={15} />
          </button>
          <button type="button" className="edit-icon danger" onClick={onDelete} aria-label="Supprimer la question">
            <Trash2 size={15} />
          </button>
        </span>
      </div>
      <label className="edit-field">
        <span>Question</span>
        <textarea rows={2} value={q.question} onChange={(e) => onChange({ ...q, question: e.target.value })} />
      </label>
      <fieldset className="edit-choices">
        <legend>Réponses (coche la bonne)</legend>
        {q.choix.map((c, i) => (
          <div key={i} className={`edit-choice ${q.reponse === i ? 'right' : ''}`}>
            <input type="radio" name={name} checked={q.reponse === i} onChange={() => onChange({ ...q, reponse: i })} aria-label={`Réponse ${i + 1} : la bonne`} />
            <input
              className="edit-input"
              value={c}
              placeholder={`Réponse ${i + 1}`}
              onChange={(e) => onChange({ ...q, choix: q.choix.map((x, j) => (j === i ? e.target.value : x)) })}
            />
            <button
              type="button"
              className="edit-icon danger"
              disabled={q.choix.length <= 2}
              aria-label="Enlever cette réponse"
              onClick={() =>
                onChange({ ...q, choix: q.choix.filter((_, j) => j !== i), reponse: q.reponse === i ? 0 : q.reponse > i ? q.reponse - 1 : q.reponse })
              }
            >
              <X size={15} />
            </button>
          </div>
        ))}
        {q.choix.length < 6 && (
          <button type="button" className="pt-btn edit-small" onClick={() => onChange({ ...q, choix: [...q.choix, ''] })}>
            <Plus size={15} /> Une réponse de plus
          </button>
        )}
      </fieldset>
      <label className="edit-field">
        <span>Explication (montrée après la réponse)</span>
        <textarea rows={2} value={q.explication} onChange={(e) => onChange({ ...q, explication: e.target.value })} />
      </label>
    </li>
  )
}

// ------------------------------------------------------------ Vidéos, sources, JSON

/** Lien YouTube (ou identifiant) → l'identifiant de 11 caractères, ou null. */
export function youtubeId(s: string): string | null {
  const t = s.trim()
  if (/^[\w-]{11}$/.test(t)) return t
  const m = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(t)
  return m ? m[1]! : null
}

export function VideosEditor({ videos, onChange }: { videos: LibVideo[]; onChange: (v: LibVideo[]) => void }): ReactNode {
  const [links, setLinks] = useState<string[]>(() => videos.map((v) => `https://www.youtube.com/watch?v=${v.youtube}`))
  const set = (i: number, v: LibVideo): void => onChange(videos.map((x, j) => (j === i ? v : x)))
  return (
    <div className="edit-quizzes">
      <p className="pt-sub">Des vidéos YouTube sous la fiche. Rien n’est chargé depuis YouTube tant que l’élève n’a pas cliqué.</p>
      {videos.map((v, i) => (
        <section key={i} className="pt-card edit-card edit-grid2">
          <label className="edit-field edit-span2">
            <span>Lien YouTube</span>
            <input
              value={links[i] ?? ''}
              placeholder="https://www.youtube.com/watch?v=…"
              onChange={(e) => {
                const l = [...links]
                l[i] = e.target.value
                setLinks(l)
                const yid = youtubeId(e.target.value)
                if (yid) set(i, { ...v, youtube: yid })
              }}
            />
            {!youtubeId(links[i] ?? '') && <small className="edit-error">Lien YouTube pas reconnu.</small>}
          </label>
          <label className="edit-field edit-span2">
            <span>Titre</span>
            <input value={v.titre} onChange={(e) => set(i, { ...v, titre: e.target.value })} />
          </label>
          <label className="edit-field">
            <span>Chaîne</span>
            <input value={v.chaine} onChange={(e) => set(i, { ...v, chaine: e.target.value })} />
          </label>
          <label className="edit-field">
            <span>Durée (minutes)</span>
            <input type="number" min={1} value={v.minutes} onChange={(e) => set(i, { ...v, minutes: Number(e.target.value) || 1 })} />
          </label>
          <div className="edit-row edit-span2">
            <a className="pt-btn edit-small" href={`https://www.youtube.com/watch?v=${v.youtube}`} target="_blank" rel="noopener noreferrer">
              <Eye size={15} /> Voir sur YouTube
            </a>
            <button
              type="button"
              className="pt-btn edit-small edit-danger"
              onClick={() => {
                onChange(videos.filter((_, j) => j !== i))
                setLinks(links.filter((_, j) => j !== i))
              }}
            >
              <Trash2 size={15} /> Enlever
            </button>
          </div>
        </section>
      ))}
      <button
        type="button"
        className="pt-btn pt-btn-dark"
        onClick={() => {
          onChange([...videos, { youtube: '', titre: '', chaine: '', minutes: 5 }])
          setLinks([...links, ''])
        }}
      >
        <Plus size={16} /> Ajouter une vidéo
      </button>
    </div>
  )
}

export function SourcesEditor({ sources, redaction, onChange }: { sources: LibSource[]; redaction: string; onChange: (s: LibSource[], redaction: string) => void }): ReactNode {
  const set = (i: number, s: LibSource): void => onChange(sources.map((x, j) => (j === i ? s : x)), redaction)
  return (
    <section className="pt-card edit-card">
      <h2>Sources</h2>
      <ul className="edit-list">
        {sources.map((s, i) => (
          <li key={i} className="edit-list-item edit-source">
            <input className="edit-input" value={s.titre} placeholder="Titre" onChange={(e) => set(i, { ...s, titre: e.target.value })} />
            <input className="edit-input" value={s.url} placeholder="https://…" onChange={(e) => set(i, { ...s, url: e.target.value })} />
            <button type="button" className="edit-icon danger" aria-label="Enlever la source" onClick={() => onChange(sources.filter((_, j) => j !== i), redaction)}>
              <X size={15} />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="pt-btn edit-small" onClick={() => onChange([...sources, { titre: '', url: '' }], redaction)}>
        <Plus size={15} /> Ajouter une source
      </button>
      <label className="edit-field">
        <span>Rédaction (qui a écrit la fiche, comment)</span>
        <input value={redaction} onChange={(e) => onChange(sources, e.target.value)} />
      </label>
    </section>
  )
}

/** Toute la fiche en JSON : pour copier une fiche, ou coller une fiche écrite ailleurs (même format). */
export function JsonEditor({ fiche, onApply }: { fiche: LibFiche; onApply: (f: LibFiche) => void }): ReactNode {
  const [text, setText] = useState(() => JSON.stringify(fiche, null, 2))
  const [error, setError] = useState<string | null>(null)
  return (
    <section className="pt-card edit-card">
      <h2>
        <FileJson size={18} /> La fiche en code (JSON)
      </h2>
      <p className="pt-sub">
        Toute la fiche en texte, au format de la bibliothèque (docs/bibliotheque.md) : pour la copier ailleurs, ou coller une fiche écrite ailleurs.
        « Appliquer » remplace ce que tu as dans l’éditeur ; tu n’en as pas besoin pour modifier la fiche.
      </p>
      <textarea className="edit-json mono" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} rows={24} />
      {error && <p className="edit-error">{error}</p>}
      <div className="edit-row">
        <button
          type="button"
          className="pt-btn pt-btn-dark"
          onClick={() => {
            try {
              const o = JSON.parse(text) as Partial<LibFiche>
              if (!o || typeof o !== 'object' || typeof o.titre !== 'string' || !o.fiche || typeof o.fiche !== 'object') throw new Error('Il faut au moins « titre » et « fiche ».')
              onApply({
                ...fiche,
                ...o,
                motsCles: Array.isArray(o.motsCles) ? o.motsCles : [],
                quiz: Array.isArray(o.quiz) ? o.quiz : [],
                sources: Array.isArray(o.sources) ? o.sources : []
              } as LibFiche)
              setError(null)
            } catch (e) {
              setError(`JSON illisible : ${errorText(e)}`)
            }
          }}
        >
          <Check size={16} /> Appliquer
        </button>
        <button type="button" className="pt-btn" onClick={() => setText(JSON.stringify(fiche, null, 2))}>
          <RotateCcw size={16} /> Recharger le brouillon
        </button>
        <button type="button" className="pt-btn" onClick={() => void navigator.clipboard?.writeText(text)}>
          <Copy size={16} /> Copier
        </button>
      </div>
    </section>
  )
}
