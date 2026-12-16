// Page « Exercices » : choisir sa matière, son chapitre et le type d'exercice, et Sacado en tire un au hasard.
// Pour chaque question, l'élève écrit sa réponse : Sacado la compare aux mots-clés attendus (trouvé / il
// manque), donne des indices, puis la correction. Le meilleur score est gardé (synchronisé avec le compte).
//
//   /exercices                                  choix de la matière (classe de l'élève, ou ?classe)
//   /exercices/<niveau>/<matiere>(?chapitre&type) choix du chapitre et du type
//   /exercices/<niveau>/<matiere>/<id>          un exercice

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CalendarClock, Check, CircleHelp, Dices, Eye, FileText, Lightbulb, MessageCircleQuestion, Shuffle, Sparkles, X } from 'lucide-react'
import { checkAnswer, type ExCheck, type ExDocument, type ExFile, type ExIndex, type ExQuestion, type Exercice } from '../../../shared/exercices'
import { NIVEAUX, type LibMatiere, type LibraryIndex } from '../../../shared/library'
import { profilOf, useAccount } from './auth'
import { SubjectArt, subjectColor } from './Illustrations'
import { PickIcon, Picker, type PickOption } from './Picker'
import { findChapter, Link, Loading, NotFound, useGo } from './Portal'
import { allExos, loadExercices, loadExIndex, loadIndex, paths, saveExo, useLoad, useStored } from './store'
import './exercices.css'

const TYPE_ICONS: Record<string, ReactNode> = {
  MessageCircleQuestion: <MessageCircleQuestion />,
  FileText: <FileText />,
  CalendarClock: <CalendarClock />
}
const TYPE_TINTS = ['var(--pt-sky)', 'var(--pt-peach)', 'var(--pt-lemon)', 'var(--pt-mint)', 'var(--pt-lilac)', 'var(--pt-pink)']

const ANY = '*'

type Route = { niveau: string | null; matiere: string | null; exercice: string | null; chapitre: string | null; type: string | null }

export function ExercicesPage(r: Route & { classe?: string | null }): ReactNode {
  const ex = useLoad(loadExIndex, [])
  const lib = useLoad(loadIndex, [])
  useEffect(() => {
    document.title = 'Sacado · exercices'
  }, [])
  if (ex.error || lib.error) return <Loading error={ex.error ?? lib.error} />
  if (!ex.data || !lib.data) return <Loading error={null} />
  if (!r.niveau || !r.matiere) return <Chooser exIndex={ex.data} lib={lib.data} classe={r.niveau} />
  const found = findChapter(lib.data, r.niveau, r.matiere)
  const entry = ex.data.matieres.find((m) => m.niveau === r.niveau && m.matiere === r.matiere)
  if (!found || !entry) return <NotFound />
  return <SubjectExercises lib={lib.data} m={found.m} niveau={r.niveau} route={r} />
}

// ------------------------------------------------------------ 1. La matière

function Chooser({ exIndex, lib, classe }: { exIndex: ExIndex; lib: LibraryIndex; classe: string | null }): ReactNode {
  const go = useGo()
  const auth = useAccount()
  const own = profilOf(auth)?.niveau || null
  const withEx = new Set(exIndex.matieres.map((m) => m.niveau))
  const current = classe ?? (own && withEx.has(own) ? own : own ?? [...withEx][0] ?? '1re')
  const subjects = exIndex.matieres
    .filter((m) => m.niveau === current)
    .map((e) => ({ e, m: findChapter(lib, e.niveau, e.matiere)?.m }))
    .filter((x): x is { e: ExIndex['matieres'][number]; m: LibMatiere } => !!x.m)
  const levels: PickOption[] = NIVEAUX.map((n) => ({ id: n.id, label: n.id, hint: n.id === own ? 'ma classe' : withEx.has(n.id) ? undefined : 'bientôt', disabled: !withEx.has(n.id) && n.id !== own }))
  return (
    <>
      <section className="pt-page-head ex-head">
        <h1>Exercices</h1>
        <p>Choisis ta matière : Sacado te donne un exercice.</p>
      </section>
      <div className="pt-class-switch">
        <Picker inline pills label="Classe" options={levels} value={current} onChange={(id) => go(paths.exercices(id))} />
      </div>
      {subjects.length ? (
        <div className="ex-subjects">
          {subjects.map(({ e, m }, i) => {
            const n = Object.values(e.chapitres).reduce((a, b) => a + b, 0)
            return (
              <Link key={m.id} to={paths.exercices(current, m.id)} className="ex-subject" style={{ background: subjectColor(m), animationDelay: `${i * 40}ms` }}>
                <SubjectArt id={m.id} m={m} size={64} />
                <span>
                  <b>{m.nom}</b>
                  <small>
                    {n} exercices · {e.types.map((t) => t.nom.toLowerCase()).join(', ')}
                  </small>
                </span>
                <ArrowRight size={20} />
              </Link>
            )
          })}
        </div>
      ) : (
        <p className="pt-sub">Pas encore d’exercices pour cette classe.</p>
      )}
      <p className="pt-fineprint">Pour l’instant : l’histoire. Les autres matières arrivent.</p>
    </>
  )
}

// ------------------------------------------------------------ 2. Chapitre et type, puis l'exercice

function SubjectExercises({ lib, m, niveau, route }: { lib: LibraryIndex; m: LibMatiere; niveau: string; route: Route }): ReactNode {
  const auth = useAccount()
  const file = useLoad(() => (auth.status === 'in' ? loadExercices(niveau, m.id) : Promise.resolve(null)), [niveau, m.id, auth.status])
  if (auth.status === 'loading') return <Loading error={null} />
  if (auth.status !== 'in')
    return (
      <section className="pt-card pt-gate">
        <h1>Crée ton compte pour faire les exercices</h1>
        <p className="pt-sub">Gratuit, sans pub.</p>
        <div className="pt-row">
          <Link to={paths.inscription(`${location.pathname}${location.search}`)} className="pt-btn pt-btn-primary pt-btn-big">
            Créer mon compte
          </Link>
          <Link to={paths.connexion(`${location.pathname}${location.search}`)} className="pt-btn pt-btn-big">
            J’ai déjà un compte
          </Link>
        </div>
      </section>
    )
  if (file.error) return <Loading error={file.error} />
  if (!file.data) return <Loading error={null} />
  const f = file.data
  if (route.exercice) {
    const e = f.exercices.find((x) => x.id === route.exercice)
    if (!e) return <NotFound />
    return <ExerciseView key={e.id} f={f} e={e} m={m} niveau={niveau} lib={lib} filters={{ chapitre: route.chapitre, type: route.type }} />
  }
  return <Setup f={f} m={m} niveau={niveau} chapitre={route.chapitre} type={route.type} />
}

/** Un exercice au hasard parmi ceux qui correspondent, en évitant ceux déjà faits (puis les plus anciens). */
function pickExercise(f: ExFile, niveau: string, chapitre: string | null, type: string | null, not?: string): Exercice | null {
  const done = allExos()
  const pool = f.exercices.filter((e) => (!chapitre || e.chapitre === chapitre) && (!type || e.type === type) && e.id !== not)
  if (!pool.length) return null
  const key = (e: Exercice): string => `${niveau}/${f.matiere}/${e.id}`
  const fresh = pool.filter((e) => !done[key(e)])
  const from = fresh.length ? fresh : [...pool].sort((a, b) => (done[key(a)]?.at ?? 0) - (done[key(b)]?.at ?? 0)).slice(0, Math.max(1, Math.ceil(pool.length / 2)))
  return from[Math.floor(Math.random() * from.length)] ?? null
}

function Setup({ f, m, niveau, chapitre, type }: { f: ExFile; m: LibMatiere; niveau: string; chapitre: string | null; type: string | null }): ReactNode {
  const go = useGo()
  useStored()
  const done = allExos()
  const [ch, setCh] = useState(chapitre ?? ANY)
  const [ty, setTy] = useState(type ?? ANY)
  const [rolling, setRolling] = useState(false)
  // Les chapitres dans l'ordre de la matière ; ceux qui n'ont pas d'exercice ne sont pas proposés.
  const chapters = m.chapitres.filter((c) => f.exercices.some((e) => e.chapitre === c.id))
  const count = (c: string): number => f.exercices.filter((e) => e.chapitre === c).length
  const doneIn = (c: string): number => f.exercices.filter((e) => e.chapitre === c && done[`${niveau}/${f.matiere}/${e.id}`]).length
  const pool = f.exercices.filter((e) => (ch === ANY || e.chapitre === ch) && (ty === ANY || e.type === ty))
  const chOptions: PickOption[] = [
    { id: ANY, label: 'Tous les chapitres', icon: <Shuffle />, tint: 'var(--pt-cream)', hint: `${f.exercices.length} exercices` },
    ...chapters.map((c, i) => ({ id: c.id, label: c.titre, icon: <b className="pk-tag">{i + 1}</b>, tint: subjectColor(m), hint: `${doneIn(c.id)}/${count(c.id)} faits` }))
  ]
  const tyOptions: PickOption[] = [
    { id: ANY, label: 'Au hasard', icon: <Dices />, tint: 'var(--pt-cream)' },
    ...f.types.map((t, i) => ({ id: t.id, label: t.nom, icon: TYPE_ICONS[t.icone] ?? <CircleHelp />, tint: TYPE_TINTS[i % TYPE_TINTS.length] }))
  ]
  const start = (): void => {
    const c2 = ch === ANY ? null : ch
    const t2 = ty === ANY ? null : ty
    const e = pickExercise(f, niveau, c2, t2)
    if (!e) return
    setRolling(true)
    // Le dé roule un instant (sauf si le mouvement est réduit).
    const wait = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450
    window.setTimeout(() => go(paths.exercice(niveau, f.matiere, e.id, { chapitre: c2, type: t2 })), wait)
  }
  return (
    <>
      <nav className="pt-crumbs" aria-label="Fil d’Ariane">
        <Link to={paths.exercices(niveau)}>Exercices</Link>
        <span aria-hidden="true">›</span>
        <span>
          {m.nom} · {niveau}
        </span>
      </nav>
      <section className="pt-page-head ex-setup-head" style={{ background: subjectColor(m) }}>
        <SubjectArt id={m.id} m={m} size={72} />
        <div>
          <h1>{m.nom}</h1>
          <p>{f.exercices.length} exercices corrigés</p>
        </div>
      </section>
      <div className="ex-setup">
        <div className="pt-field">
          <span className="pt-label">Chapitre</span>
          <Picker compact label="Chapitre" options={chOptions} value={ch} onChange={setCh} />
        </div>
        <div className="pt-field">
          <span className="pt-label">Type d’exercice</span>
          <Picker inline label="Type d’exercice" options={tyOptions} value={ty} onChange={setTy} />
        </div>
        <button type="button" className={`pt-btn pt-btn-primary pt-btn-big ex-go ${rolling ? 'rolling' : ''}`} onClick={start} disabled={!pool.length || rolling}>
          <Dices size={22} className="ex-dice" /> {pool.length ? 'Un exercice au hasard' : 'Aucun exercice ici'}
        </button>
      </div>
    </>
  )
}

// ------------------------------------------------------------ 3. L'exercice

type QState = { answer: string; check: ExCheck | null; hints: number; shown: boolean }

function ExerciseView({ f, e, m, niveau, lib, filters }: { f: ExFile; e: Exercice; m: LibMatiere; niveau: string; lib: LibraryIndex; filters: { chapitre: string | null; type: string | null } }): ReactNode {
  const go = useGo()
  const [qs, setQs] = useState<QState[]>(() => e.questions.map(() => ({ answer: '', check: null, hints: 0, shown: false })))
  const saved = useRef(false)
  const type = f.types.find((t) => t.id === e.type)
  const key = `${niveau}/${f.matiere}/${e.id}`
  const chapitre = findChapter(lib, niveau, m.id, e.chapitre)?.c
  const finished = qs.every((q) => q.shown || (q.check && q.check.score === 1))
  // Score : ce qui a été trouvé AVANT de regarder la correction.
  const score = useMemo(() => qs.reduce((t, q) => t + (q.check?.score ?? 0), 0) / Math.max(1, qs.length), [qs])

  useEffect(() => {
    document.title = `${e.titre} · exercice Sacado`
  }, [e.titre])

  useEffect(() => {
    if (finished && !saved.current) {
      saved.current = true
      saveExo(key, score)
    }
  }, [finished, key, score])

  const set = (i: number, patch: Partial<QState>): void => setQs((all) => all.map((q, k) => (k === i ? { ...q, ...patch } : q)))
  const another = (): void => {
    const next = pickExercise(f, niveau, filters.chapitre, filters.type, e.id)
    if (next) go(paths.exercice(niveau, f.matiere, next.id, filters))
  }

  return (
    <>
      <nav className="pt-crumbs" aria-label="Fil d’Ariane">
        <Link to={paths.exercices(niveau)}>Exercices</Link>
        <span aria-hidden="true">›</span>
        <Link to={paths.exercices(niveau, m.id, filters)}>
          {m.nom} · {niveau}
        </Link>
        <span aria-hidden="true">›</span>
        <span>{e.titre}</span>
      </nav>

      <section className="ex-top" style={{ background: subjectColor(m) }}>
        <div className="ex-top-tags">
          {type && (
            <span className="ex-type">
              <PickIcon icon={TYPE_ICONS[type.icone]} tint="var(--pt-card)" /> {type.nom}
            </span>
          )}
          <span className="ex-meta">≈ {e.minutes} min</span>
          <span className="ex-level" aria-label={`Difficulté ${e.niveau} sur 3`}>
            {[1, 2, 3].map((n) => (
              <i key={n} className={n <= e.niveau ? 'on' : ''} />
            ))}
          </span>
        </div>
        <h1>{e.titre}</h1>
        {chapitre && (
          <Link to={paths.fiche(niveau, m.id, chapitre.id)} className="ex-chapter">
            <BookOpen size={15} /> {chapitre.titre}
          </Link>
        )}
        {e.consigne && <p className="ex-consigne">{e.consigne}</p>}
      </section>

      {e.documents?.map((d, i) => (
        <DocumentCard key={i} d={d} n={e.documents!.length > 1 ? i + 1 : null} />
      ))}

      <ol className="ex-questions">
        {e.questions.map((q, i) => (
          <QuestionCard key={i} n={i + 1} q={q} s={qs[i]!} onChange={(p) => set(i, p)} />
        ))}
      </ol>

      <div className={`ex-end ${finished ? 'show' : ''}`}>
        {finished ? (
          <>
            <div className="ex-score">
              <Sparkles size={22} />
              <span>
                <b>{Math.round(score * 100)} %</b> trouvé avant la correction
              </span>
            </div>
            <p className="pt-sub">{score >= 0.8 ? 'Bravo, tu maîtrises !' : score >= 0.5 ? 'Pas mal. Relis la correction, puis refais-le dans quelques jours.' : 'Relis la fiche, puis retente.'}</p>
          </>
        ) : (
          <p className="pt-sub">Vérifie chaque réponse, ou regarde la correction.</p>
        )}
        <div className="pt-row">
          <button type="button" className="pt-btn pt-btn-primary" onClick={another}>
            <Dices size={18} /> Un autre exercice
          </button>
          <Link to={paths.exercices(niveau, m.id, filters)} className="pt-btn">
            <ArrowLeft size={16} /> Changer
          </Link>
          {chapitre && (
            <Link to={paths.fiche(niveau, m.id, chapitre.id)} className="pt-btn">
              <BookOpen size={16} /> Revoir la fiche
            </Link>
          )}
        </div>
      </div>
    </>
  )
}

function DocumentCard({ d, n }: { d: ExDocument; n: number | null }): ReactNode {
  return (
    <figure className="ex-doc">
      <figcaption>
        <span className="ex-doc-n">{n ? `Document ${n}` : 'Document'}</span>
        <b>{d.titre}</b>
        {d.presentation && <span className="ex-doc-pres">{d.presentation}</span>}
      </figcaption>
      {d.texte && (
        <blockquote className="ex-doc-text">
          {d.texte.split(/\n\n+/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </blockquote>
      )}
      {d.tableau && (
        <div className="ex-doc-table">
          <table>
            <thead>
              <tr>
                {d.tableau[0]!.map((c, i) => (
                  <th key={i}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.tableau.slice(1).map((row, i) => (
                <tr key={i}>
                  {row.map((c, k) => (k ? <td key={k}>{c}</td> : <th key={k}>{c}</th>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <small className="ex-doc-src">{d.source}</small>
    </figure>
  )
}

function QuestionCard({ n, q, s, onChange }: { n: number; q: ExQuestion; s: QState; onChange: (p: Partial<QState>) => void }): ReactNode {
  const check = (): void => onChange({ check: checkAnswer(s.answer, q.motsCles) })
  const perfect = s.check?.score === 1
  const missing = s.check?.manquants ?? q.motsCles.map((k) => (Array.isArray(k) ? k[0]! : k))
  const state = perfect ? 'good' : s.shown ? 'shown' : s.check ? 'partial' : ''
  return (
    <li className={`ex-q ${state}`}>
      <div className="ex-q-head">
        <span className="ex-q-n">{perfect ? <Check size={16} strokeWidth={3} /> : n}</span>
        <p>{q.question}</p>
      </div>
      {q.courte ? (
        <input
          className="ex-answer short"
          value={s.answer}
          onChange={(ev) => onChange({ answer: ev.target.value, check: null })}
          onKeyDown={(ev) => ev.key === 'Enter' && s.answer.trim() && check()}
          placeholder="Ta réponse"
          aria-label={`Réponse à la question ${n}`}
          disabled={s.shown}
        />
      ) : (
        <textarea
          className="ex-answer"
          value={s.answer}
          onChange={(ev) => onChange({ answer: ev.target.value })}
          placeholder="Écris ta réponse avec tes mots…"
          rows={4}
          aria-label={`Réponse à la question ${n}`}
          disabled={s.shown}
        />
      )}
      {s.check && !s.shown && q.motsCles.length > 0 && (
        <div className="ex-feedback" aria-live="polite">
          {perfect ? (
            <span className="ex-ok">
              <Check size={16} /> {q.courte ? 'Juste !' : 'Tout y est !'}
            </span>
          ) : (
            <>
              {s.check.trouves.length > 0 && (
                <span className="ex-chips">
                  {s.check.trouves.map((k) => (
                    <span key={k} className="ex-chip found">
                      <Check size={13} /> {k}
                    </span>
                  ))}
                </span>
              )}
              <span className="ex-missing">
                {q.courte ? (
                  <>
                    <X size={15} /> Pas tout à fait.
                  </>
                ) : (
                  <>
                    Il manque {missing.length} idée{missing.length > 1 ? 's' : ''}.
                  </>
                )}
                {missing.slice(0, s.hints).map((k) => (
                  <span key={k} className="ex-chip hint">
                    <Lightbulb size={13} /> {k}
                  </span>
                ))}
              </span>
            </>
          )}
        </div>
      )}
      {s.shown && (
        <div className="ex-corrige">
          <b>Correction</b>
          <p>{q.corrige}</p>
          {q.motsCles.length > 0 && !q.courte && (
            <span className="ex-chips">
              {q.motsCles.map((k) => {
                const label = Array.isArray(k) ? k[0]! : k
                const got = s.check?.trouves.includes(label)
                return (
                  <span key={label} className={`ex-chip ${got ? 'found' : ''}`}>
                    {got && <Check size={13} />} {label}
                  </span>
                )
              })}
            </span>
          )}
        </div>
      )}
      {!s.shown && (
        <div className="ex-q-btns">
          {q.motsCles.length > 0 && !perfect && (
            <button type="button" className="pt-btn pt-btn-dark" onClick={check} disabled={!s.answer.trim()}>
              <Check size={16} /> {s.check ? 'Revérifier' : 'Vérifier'}
            </button>
          )}
          {s.check && !perfect && s.hints < missing.length && !q.courte && (
            <button type="button" className="pt-btn" onClick={() => onChange({ hints: s.hints + 1 })}>
              <Lightbulb size={16} /> Un indice
            </button>
          )}
          <button type="button" className="pt-btn" onClick={() => onChange({ shown: true })}>
            <Eye size={16} /> {perfect ? 'Voir la correction' : 'La correction'}
          </button>
        </div>
      )}
    </li>
  )
}
