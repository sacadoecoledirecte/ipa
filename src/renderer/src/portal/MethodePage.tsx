// « Ma façon de réviser » : 4 questions, puis la méthode de l'élève (durée des séances, ce qu'il fait
// pendant, son point à travailler, son planning). Gardé sur l'appareil seulement.
//
// Pas de « style d'apprentissage » (auditif, visuel…) : adapter les cours à un style ne fait pas mieux
// apprendre. On adapte ce qui compte vraiment (durée de concentration, activités préférées, difficulté)
// et toutes les méthodes finissent par se tester.

import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Check } from 'lucide-react'
import { sessionLength, type Methode } from '../../../shared/library'
import { Link, useGo } from './Portal'
import { getMethode, paths, setMethode } from './store'

interface Question {
  q: string
  hint: string
  choix: string[]
  multi?: boolean
}

const QUESTIONS: Question[] = [
  { q: 'Combien de temps tu arrives à rester concentré d’affilée ?', hint: 'Sois honnête, personne ne juge.', choix: ['10 à 15 min', '20 à 30 min', '45 min ou plus', 'Je ne sais pas'] },
  {
    q: 'Pour retenir un cours, tu aimes…',
    hint: 'Plusieurs réponses possibles.',
    choix: ['L’écouter', 'Le réécrire à ma façon', 'En faire un schéma', 'Me faire interroger'],
    multi: true
  },
  { q: 'Quand tu révises, le plus dur c’est…', hint: 'Une seule réponse.', choix: ['M’y mettre', 'Rester concentré', 'Savoir si je sais vraiment', 'Retenir longtemps'] },
  { q: 'D’habitude, tu révises…', hint: 'Une seule réponse.', choix: ['La veille du contrôle', '2 ou 3 jours avant', 'Un peu chaque semaine'] }
]

const ACTIVITES = ['tu écoutes la fiche lue à voix haute', 'tu la réécris en version courte', 'tu en fais un schéma', 'tu récites sans regarder']
const CONSEILS = [
  'Chaque séance commence par 2 minutes faciles, pour se lancer sans se forcer.',
  'Un minuteur bien visible, le téléphone en mode avion, et de vraies pauses.',
  'Un mini-test au début et un quiz à la fin : tu vois ce que tu sais vraiment.',
  'Sacado te refait passer chaque chapitre 1 jour, 3 jours puis 7 jours après.'
]
const PLANNINGS = [
  'Plutôt que tout la veille, découpe en séances sur plusieurs jours : tu retiendras beaucoup mieux.',
  'Sacado répartit les séances sur les jours qui restent avant ton contrôle.',
  'Garde ce rythme : Sacado ajoute juste une révision rapide avant le contrôle.'
]

export function MethodSummary({ m }: { m: Methode }): ReactNode {
  const { work, pause } = sessionLength(m)
  const acts = m.preferences.length ? m.preferences.map((p) => ACTIVITES[p]).join(', ') : 'tu lis la fiche'
  const rows = [
    { t: 'Tes séances', d: `${work} min de travail, puis ${pause} min de pause.`, tone: 'peach' },
    { t: 'Pendant la séance', d: `${acts[0]!.toUpperCase()}${acts.slice(1)}, et tu finis toujours par te tester.`, tone: 'sky' },
    { t: 'Ton point à travailler', d: CONSEILS[m.difficulte] ?? CONSEILS[0]!, tone: 'mint' },
    { t: 'Ton planning', d: PLANNINGS[m.habitude] ?? PLANNINGS[0]!, tone: 'lilac' }
  ]
  return (
    <div className="pt-summary">
      {rows.map((r) => (
        <div key={r.t} className={`pt-summary-row ${r.tone}`}>
          <b>{r.t}</b>
          <span>{r.d}</span>
        </div>
      ))}
    </div>
  )
}

export function MethodePage(): ReactNode {
  const go = useGo()
  const existing = getMethode()
  const [step, setStep] = useState(existing ? QUESTIONS.length : 0)
  const [answers, setAnswers] = useState<(number | number[] | undefined)[]>(() =>
    existing ? [existing.concentration, existing.preferences, existing.difficulte, existing.habitude] : []
  )

  useEffect(() => {
    document.title = 'Sacado · ma façon de réviser'
  }, [])

  const finish = (a: typeof answers): void => {
    setMethode({
      concentration: (a[0] as number) ?? 1,
      preferences: (a[1] as number[]) ?? [],
      difficulte: (a[2] as number) ?? 0,
      habitude: (a[3] as number) ?? 0,
      facteur: existing?.facteur ?? 1,
      faitLe: Date.now()
    })
    setStep(QUESTIONS.length)
  }

  if (step >= QUESTIONS.length) {
    const m = getMethode()
    return (
      <section className="pt-narrow">
        <span className="pt-kicker">Ta façon de réviser</span>
        <h1>Voilà ta méthode</h1>
        <p className="pt-sub">Elle reste sur cet appareil. Le temps de chaque chapitre s’ajuste aussi quand tu dis « trop court » ou « trop long » après une séance.</p>
        {m && <MethodSummary m={m} />}
        <div className="pt-row">
          <Link to={paths.catalog()} className="pt-btn pt-btn-primary pt-btn-big">
            Choisir un chapitre
          </Link>
          <button
            type="button"
            className="pt-btn"
            onClick={() => {
              setAnswers([])
              setStep(0)
            }}
          >
            Refaire le questionnaire
          </button>
        </div>
      </section>
    )
  }

  const q = QUESTIONS[step]!
  const cur = answers[step]
  const answered = q.multi ? Array.isArray(cur) && cur.length > 0 : typeof cur === 'number'

  const pick = (k: number): void =>
    setAnswers((prev) => {
      const next = [...prev]
      if (q.multi) {
        const was = prev[step]
        const list = Array.isArray(was) ? [...was] : []
        const at = list.indexOf(k)
        if (at >= 0) list.splice(at, 1)
        else list.push(k)
        next[step] = list.sort()
      } else next[step] = k
      return next
    })

  return (
    <section className="pt-narrow">
      <div className="pt-q-top">
        <button
          type="button"
          className="pt-icon-btn"
          aria-label={step ? 'Question précédente' : 'Retour'}
          onClick={() => (step ? setStep(step - 1) : go(paths.home))}
        >
          <ArrowLeft size={18} />
        </button>
        <div className="pt-q-bar" aria-hidden="true">
          <span style={{ width: `${((step + 1) / QUESTIONS.length) * 100}%` }} />
        </div>
        <span className="pt-q-count">
          {step + 1}/{QUESTIONS.length}
        </span>
      </div>
      <span className="pt-kicker">Ma façon de réviser</span>
      <h1 className="pt-q-title">{q.q}</h1>
      <p className="pt-sub">{q.hint}</p>
      <div className="pt-q-choices" role="group" aria-label="Réponses">
        {q.choix.map((c, k) => {
          const on = q.multi ? Array.isArray(cur) && cur.includes(k) : cur === k
          return (
            <button key={c} type="button" className={`pt-q-choice ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => pick(k)}>
              <span className="pt-q-box" aria-hidden="true">
                {on && <Check size={15} />}
              </span>
              {c}
            </button>
          )
        })}
      </div>
      <button
        type="button"
        className="pt-btn pt-btn-primary pt-btn-big pt-btn-wide"
        disabled={!answered}
        onClick={() => (step === QUESTIONS.length - 1 ? finish(answers) : setStep(step + 1))}
      >
        {!answered ? 'Choisis une réponse' : step === QUESTIONS.length - 1 ? 'Voir ma méthode' : 'Suivant'}
      </button>
    </section>
  )
}
