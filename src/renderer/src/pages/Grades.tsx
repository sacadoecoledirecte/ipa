import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react'
import { ArrowDownWideNarrow, Calculator, FlaskConical, GraduationCap, Info, LineChart, List, Plus, RefreshCw, Table2, Target, X } from 'lucide-react'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import { averageParts, weightedAverage } from '../../../shared/average'
import { CacheKeys, type Grade, type GradesData, type Period } from '../../../shared/types'
import { subjectHue } from '../../../shared/subjects'
import { Empty, ErrorNote, gradeTone, OfflineNote, PageHeader, Segmented, Spinner, SubjectDot, subjectVars } from '../components/ui'
import { capitalize, fmtNum, longDay, parseYmd, plural, ymd } from '../lib/format'
import { useApp } from '../lib/context'
import { api, useLocalStorage, useResource, useBackClose } from '../lib/hooks'
import { providerName } from '../lib/provider'
import { uuid } from '../../../core/util'

interface SubjectRow {
  code: string
  name: string
  teachers: string[]
  coef: number
  average: number | null
  computed: boolean
  classAverage: number | null
  grades: Grade[]
}

interface SimGrade {
  id: string
  value: number
  outOf: number
  coef: number
}

// Moyenne pondérée sur 20 : même calcul pour EcoleDirecte et Pronote (bonus, facultatives… voir shared/average.ts).
export { weightedAverage }

/** Moyenne générale : moyennes de matières pondérées par leur coefficient (1 si aucun n'est renseigné). */
function generalOf(rows: Array<{ average: number | null; coef: number }>): number | null {
  const withAvg = rows.filter((r) => r.average !== null)
  const useCoefs = withAvg.some((r) => r.coef > 0)
  let sum = 0
  let w = 0
  for (const r of withAvg) {
    const c = useCoefs ? r.coef : 1
    if (c <= 0) continue
    sum += r.average! * c
    w += c
  }
  return w > 0 ? sum / w : null
}

/** Notes d'une période. Les « relevés » (ex. A001R001) prennent les notes du trimestre sur leurs dates. */
function gradesOf(data: GradesData, p: Period): Grade[] {
  const own = data.grades.filter((g) => g.period === p.code)
  if (own.length > 0) return own
  if (p.annual) return data.grades
  const parent = data.periods.find((x) => x.code !== p.code && p.code.startsWith(x.code))
  if (parent) return data.grades.filter((g) => g.period === parent.code && g.date >= p.start && g.date <= p.end)
  return own
}

function defaultPeriod(data: GradesData): string | null {
  const today = ymd(new Date())
  const isRelease = (p: Period): boolean => data.periods.some((x) => x.code !== p.code && p.code.startsWith(x.code))
  const main = data.periods.filter((p) => !p.annual && !isRelease(p))
  const current = main.find((p) => p.start <= today && today <= p.end)
  if (current) return current.code
  const withGrades = main.filter((p) => data.grades.some((g) => g.period === p.code))
  return withGrades.at(-1)?.code ?? data.periods[0]?.code ?? null
}

function buildRows(data: GradesData, p: Period, forceComputed: boolean): SubjectRow[] {
  const grades = gradesOf(data, p)
  const subjects = p.subjects.length > 0 ? p.subjects : (data.periods.find((x) => x.subjects.length > 0)?.subjects ?? [])
  const rows: SubjectRow[] = subjects.map((s) => {
    const own = grades.filter((g) => g.subjectCode === s.code)
    const computed = weightedAverage(own)
    const usePublished = !forceComputed && data.averagesPublished && s.average !== null && p.subjects.length > 0
    return {
      code: s.code,
      name: s.name,
      teachers: s.teachers,
      coef: s.coef,
      average: usePublished ? s.average : computed,
      computed: !usePublished && computed !== null,
      classAverage: p.subjects.length > 0 ? s.classAverage : null,
      grades: own
    }
  })
  // Notes dans des matières absentes de la liste officielle (ça arrive) : on les ajoute quand même.
  const known = new Set(rows.map((r) => r.code))
  for (const g of grades) {
    if (known.has(g.subjectCode)) continue
    known.add(g.subjectCode)
    const own = grades.filter((x) => x.subjectCode === g.subjectCode)
    rows.push({ code: g.subjectCode, name: g.subject, teachers: [], coef: 1, average: weightedAverage(own), computed: true, classAverage: null, grades: own })
  }
  for (const r of rows) r.grades.sort((a, b) => a.date.localeCompare(b.date))
  return rows
}

function signed(n: number): string {
  const s = fmtNum(Math.abs(n))
  return n > 0.005 ? `+${s}` : n < -0.005 ? `−${s}` : '±0'
}

type Tab = 'matieres' | 'evolution'

export function Grades(): ReactNode {
  const { account } = useApp()
  const res = useResource(CacheKeys.grades, () => api().data.grades())
  const data = res.data
  const [periodCode, setPeriodCode] = useState<string | null>(null)
  const [tab, setTab] = useLocalStorage<Tab>('grades-tab', 'matieres')
  const [sort, setSort] = useLocalStorage<'name' | 'avg'>('grades-sort', 'name')
  const [selected, setSelected] = useState<Grade | null>(null)
  const [simulating, setSimulating] = useState(false)
  const [sims, setSims] = useState<Record<string, SimGrade[]>>({})
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    if (data && (!periodCode || !data.periods.some((p) => p.code === periodCode))) setPeriodCode(defaultPeriod(data))
  }, [data, periodCode])

  const period = data?.periods.find((p) => p.code === periodCode) ?? null
  // En simulation, toutes les moyennes sont recalculées pour que les écarts soient cohérents.
  const rows = useMemo(() => (data && period ? buildRows(data, period, simulating) : []), [data, period, simulating])
  const simRows = useMemo(
    () =>
      rows.map((r) => {
        const extra = sims[r.code] ?? []
        if (extra.length === 0) return r
        return {
          ...r,
          average: weightedAverage([...r.grades, ...extra.map((s) => ({ value: s.value, outOf: s.outOf, coef: s.coef, notSignificant: false }))]),
          computed: true
        }
      }),
    [rows, sims]
  )
  const sorted = useMemo(
    () => [...(simulating ? simRows : rows)].sort((a, b) => (sort === 'avg' ? (b.average ?? -1) - (a.average ?? -1) : a.name.localeCompare(b.name))),
    [rows, simRows, simulating, sort]
  )

  const general = useMemo(() => {
    if (!period) return { value: null as number | null, computed: false }
    if (!simulating && data?.averagesPublished && period.generalAverage !== null) return { value: period.generalAverage, computed: false }
    return { value: generalOf(rows), computed: true }
  }, [rows, period, data, simulating])
  const simGeneral = useMemo(() => generalOf(simRows), [simRows])
  const simCount = Object.values(sims).reduce((n, l) => n + l.length, 0)

  const periodGrades = data && period ? gradesOf(data, period) : []
  const recentLimit = ymd(new Date(Date.now() - 7 * 86_400_000))
  const best = [...rows].filter((r) => r.average !== null).sort((a, b) => b.average! - a.average!)[0]

  return (
    <div className="page-grades">
      <PageHeader title="Notes" subtitle={period ? period.name.trim() : undefined}>
        <OfflineNote error={res.offline ? res.error : null} updatedAt={res.updatedAt} />
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'matieres', label: <><List size={14} /> Matières</> },
            { value: 'evolution', label: <><LineChart size={14} /> Évolution</> }
          ]}
        />
        <button className="btn btn-icon" onClick={() => void res.reload()} title="Actualiser" disabled={res.loading}>
          <RefreshCw size={16} className={res.loading ? 'spin' : ''} />
        </button>
      </PageHeader>

      {res.error && !data && <ErrorNote error={res.error} onRetry={() => void res.reload()} />}
      {!data && res.loading && (
        <div className="page-loading">
          <Spinner size={22} />
        </div>
      )}

      {data && tab === 'evolution' && <Evolution data={data} />}

      {data && tab === 'matieres' && data.periods.length > 0 && (
        <div className="toolbar">
          <Segmented<string>
            value={periodCode ?? ''}
            onChange={(c) => {
              setPeriodCode(c)
              setSims({})
            }}
            options={data.periods.map((p) => ({ value: p.code, label: p.name.trim() }))}
          />
          <button className="btn" onClick={() => setSort(sort === 'name' ? 'avg' : 'name')}>
            <ArrowDownWideNarrow size={15} /> {sort === 'name' ? 'Tri : matière' : 'Tri : moyenne'}
          </button>
          <button
            className={`btn ${simulating ? 'btn-primary' : ''}`}
            onClick={() => {
              setSimulating((v) => !v)
              setSims({})
              setOpen(null)
            }}
          >
            <FlaskConical size={15} /> {simulating ? 'Quitter le simulateur' : 'Simulateur'}
          </button>
        </div>
      )}

      {data && tab === 'matieres' && period && (
        <>
          {simulating && (
            <div className="sim-banner">
              <Calculator size={16} />
              <span>
                Clique sur une matière pour ajouter des notes « et si… » ou calculer la note à viser. Rien n’est envoyé à{' '}
                {providerName(account)}.
              </span>
            </div>
          )}
          <div className="stats">
            <div className="stat stat-main">
              <div className="stat-label">{simulating && simCount ? 'Moyenne générale simulée' : 'Moyenne générale'}</div>
              <div className={`stat-value tone-${gradeTone(simulating ? simGeneral : general.value)}`}>
                {fmtNum(simulating ? simGeneral : general.value)}
                {simulating && simCount > 0 && general.value !== null && simGeneral !== null && (
                  <span className={`delta ${simGeneral >= general.value ? 'up' : 'down'}`}>{signed(simGeneral - general.value)}</span>
                )}
              </div>
              <div className="stat-sub">
                {period.classGeneralAverage !== null && `Classe : ${fmtNum(period.classGeneralAverage)}`}
                {(general.computed || simulating) && general.value !== null && (
                  <span
                    className="computed-hint"
                    title="Calculée par Sacado à partir des notes et coefficients. Elle peut différer légèrement de la moyenne officielle."
                  >
                    <Info size={12} /> estimée
                  </span>
                )}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">Notes</div>
              <div className="stat-value">{periodGrades.length}</div>
              <div className="stat-sub">{plural(periodGrades.filter((g) => g.enteredOn >= recentLimit).length, 'nouvelle')} cette semaine</div>
            </div>
            {best && (
              <div className="stat">
                <div className="stat-label">Meilleure matière</div>
                <div className="stat-value stat-text">{best.name}</div>
                <div className="stat-sub">{fmtNum(best.average)} de moyenne</div>
              </div>
            )}
          </div>

          {rows.length === 0 ? (
            <Empty icon={<GraduationCap size={26} />} title="Pas encore de notes" />
          ) : (
            <div className="subjects">
              {sorted.map((r) => {
                const base = rows.find((x) => x.code === r.code)
                const extra = sims[r.code] ?? []
                const isOpen = simulating && open === r.code
                return (
                  <div key={r.code || r.name} className={`subject-block ${isOpen ? 'open' : ''}`} style={subjectVars(r.name, r.code)}>
                    <div
                      className={`subject-row ${simulating ? 'clickable' : ''}`}
                      onClick={() => simulating && setOpen(isOpen ? null : r.code)}
                    >
                      <div className="subject-info">
                        <div className="subject-name">
                          <SubjectDot name={r.name} code={r.code} /> {r.name}
                        </div>
                        <div className="subject-teachers">
                          {r.teachers.join(', ')}
                          {r.coef !== 1 && r.coef > 0 && <span className="coef">coef. {fmtNum(r.coef)}</span>}
                        </div>
                      </div>
                      <div className="subject-grades">
                        {r.grades.length === 0 && extra.length === 0 && <span className="muted">Aucune note</span>}
                        {r.grades.map((g) => (
                          <button
                            key={g.id}
                            className={`grade-chip tone-${gradeTone(g.value, g.outOf)} ${g.notSignificant ? 'ns' : ''} ${g.optional ? 'optional' : ''} ${g.enteredOn >= recentLimit ? 'recent' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelected(g)
                            }}
                            title={`${g.title}${g.bonus ? ' (bonus)' : g.optional ? ' (facultative)' : ''}`}
                          >
                            {g.bonus && g.value !== null && '+'}
                            {g.value !== null ? fmtNum(g.value) : g.raw || '–'}
                            {g.value !== null && g.outOf !== 20 && <small>/{fmtNum(g.outOf)}</small>}
                            {g.coef !== 1 && <sup>×{fmtNum(g.coef)}</sup>}
                          </button>
                        ))}
                        {extra.map((s) => (
                          <button
                            key={s.id}
                            className={`grade-chip sim tone-${gradeTone(s.value, s.outOf)}`}
                            title="Note simulée : cliquer pour la retirer"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSims((m) => ({ ...m, [r.code]: (m[r.code] ?? []).filter((x) => x.id !== s.id) }))
                            }}
                          >
                            {fmtNum(s.value)}
                            {s.outOf !== 20 && <small>/{fmtNum(s.outOf)}</small>}
                            {s.coef !== 1 && <sup>×{fmtNum(s.coef)}</sup>}
                            <X size={10} />
                          </button>
                        ))}
                        {simulating && !isOpen && (
                          <span className="grade-chip add">
                            <Plus size={12} />
                          </span>
                        )}
                      </div>
                      <div className="subject-avg">
                        <strong className={`tone-${gradeTone(r.average)}`}>{fmtNum(r.average)}</strong>
                        <small>
                          {extra.length > 0 && base?.average !== null && base?.average !== undefined && r.average !== null
                            ? `${signed(r.average - base.average)} simulé`
                            : r.classAverage !== null
                              ? `classe ${fmtNum(r.classAverage)}`
                              : r.computed
                                ? 'estimée'
                                : ''}
                        </small>
                      </div>
                    </div>
                    {isOpen && (
                      <SimPanel
                        row={base ?? r}
                        sims={extra}
                        onAdd={(s) => setSims((m) => ({ ...m, [r.code]: [...(m[r.code] ?? []), s] }))}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {data && data.periods.length === 0 && tab === 'matieres' && (
        <Empty icon={<GraduationCap size={26} />} title="Aucune période" />
      )}

      {selected && <GradeDrawer grade={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

// ---------------------------------------------------------- Simulateur

function SimPanel({ row, sims, onAdd }: { row: SubjectRow; sims: SimGrade[]; onAdd: (s: SimGrade) => void }): ReactNode {
  const [value, setValue] = useState('')
  const [outOf, setOutOf] = useState('20')
  const [coef, setCoef] = useState('1')
  const [target, setTarget] = useState(() => String(Math.min(20, Math.ceil((row.average ?? 12) + 1))))
  const [targetCoef, setTargetCoef] = useState('1')

  const num = (s: string): number => Number(s.replace(',', '.'))
  const v = num(value)
  const o = num(outOf)
  const c = num(coef)
  const valid = value.trim() !== '' && Number.isFinite(v) && v >= 0 && o > 0 && v <= o && c > 0

  // Note à viser : (somme + x·c) / (poids + c) = objectif  →  x = (objectif·(poids + c) − somme) / c
  const { sum, weight } = averageParts([...row.grades, ...sims.map((s) => ({ value: s.value, outOf: s.outOf, coef: s.coef }))])
  const t = num(target)
  const tc = num(targetCoef)
  const needed = Number.isFinite(t) && tc > 0 ? (t * (weight + tc) - sum) / tc : null

  return (
    <div className="sim-panel" onClick={(e) => e.stopPropagation()}>
      <form
        className="sim-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) {
            onAdd({ id: uuid(), value: v, outOf: o, coef: c })
            setValue('')
          }
        }}
      >
        <span className="sim-title">
          <FlaskConical size={14} /> Et si j’avais…
        </span>
        <input className="num-input" inputMode="decimal" placeholder="14" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        <span>/</span>
        <input className="num-input" inputMode="decimal" value={outOf} onChange={(e) => setOutOf(e.target.value)} />
        <span>coef.</span>
        <input className="num-input" inputMode="decimal" value={coef} onChange={(e) => setCoef(e.target.value)} />
        <button className="btn btn-small btn-primary" disabled={!valid}>
          Ajouter
        </button>
      </form>
      <div className="sim-form">
        <span className="sim-title">
          <Target size={14} /> Pour avoir
        </span>
        <input className="num-input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        <span>de moyenne, avec un contrôle coef.</span>
        <input className="num-input" inputMode="decimal" value={targetCoef} onChange={(e) => setTargetCoef(e.target.value)} />
        <span className="sim-result">
          {needed === null ? null : weight === 0 ? (
            <>il te faut <strong>{fmtNum(t)}/20</strong></>
          ) : needed > 20 ? (
            <span className="tone-bad">impossible en un seul contrôle (il faudrait {fmtNum(needed, 1)}/20)</span>
          ) : needed <= 0 ? (
            <span className="tone-good">c’est déjà gagné, même avec 0 🎉</span>
          ) : (
            <>il te faut au moins <strong className={`tone-${gradeTone(needed)}`}>{fmtNum(Math.ceil(needed * 4) / 4)}/20</strong></>
          )}
        </span>
      </div>
    </div>
  )
}

// ------------------------------------------------------------ Évolution

interface Series {
  key: string
  name: string
  color: string
  points: Array<{ date: string; value: number }>
}

const INK = 'var(--text)'

function evolution(data: GradesData): { dates: string[]; general: Series; subjects: Series[] } {
  // Toutes les notes de l'année (on écarte les doublons des relevés et de l'année).
  const grades = [...data.grades].filter((g) => g.value !== null && !g.notSignificant).sort((a, b) => a.date.localeCompare(b.date))
  const dates = [...new Set(grades.map((g) => g.date))]
  const coefs = new Map<string, number>()
  for (const p of data.periods) for (const s of p.subjects) if (!coefs.has(s.code)) coefs.set(s.code, s.coef)
  const subjectNames = new Map<string, string>()
  for (const g of grades) subjectNames.set(g.subjectCode, g.subject)

  const general: Series = { key: 'general', name: 'Moyenne générale', color: INK, points: [] }
  const bySubject = new Map<string, Series>()
  for (const [code, name] of subjectNames) {
    bySubject.set(code, { key: code, name, color: `hsl(${subjectHue(name, code)} 65% var(--sl))`, points: [] })
  }
  for (const d of dates) {
    const upTo = grades.filter((g) => g.date <= d)
    const rows: Array<{ average: number | null; coef: number }> = []
    for (const [code] of subjectNames) {
      const own = upTo.filter((g) => g.subjectCode === code)
      const avg = weightedAverage(own)
      rows.push({ average: avg, coef: coefs.get(code) ?? 1 })
      if (avg !== null && own.some((g) => g.date === d)) bySubject.get(code)!.points.push({ date: d, value: avg })
    }
    const gen = generalOf(rows)
    if (gen !== null) general.points.push({ date: d, value: gen })
  }
  return { dates, general, subjects: [...bySubject.values()].filter((s) => s.points.length > 0).sort((a, b) => a.name.localeCompare(b.name)) }
}

function Evolution({ data }: { data: GradesData }): ReactNode {
  const { dates, general, subjects } = useMemo(() => evolution(data), [data])
  const [picked, setPicked] = useLocalStorage<string[]>('evolution-subjects', [])
  const [asTable, setAsTable] = useState(false)
  const shown = subjects.filter((s) => picked.includes(s.key)).slice(0, 4)
  const series = [general, ...shown]

  if (dates.length < 2) {
    return (
      <Empty icon={<LineChart size={26} />} title="Pas encore assez de notes" />
    )
  }

  const toggle = (key: string): void => {
    if (picked.includes(key)) setPicked(picked.filter((k) => k !== key))
    else if (shown.length < 4) setPicked([...picked, key])
  }

  return (
    <div className="card evolution">
      <div className="evo-head">
        <div className="evo-legend">
          {series.map((s) => (
            <span key={s.key} className="evo-key">
              <span className="evo-swatch" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
        <button className="btn btn-small" onClick={() => setAsTable((v) => !v)}>
          {asTable ? <LineChart size={14} /> : <Table2 size={14} />} {asTable ? 'Graphique' : 'Tableau'}
        </button>
      </div>

      {asTable ? <EvolutionTable dates={dates} series={series} /> : <EvolutionChart dates={dates} series={series} />}

      <div className="evo-pick">
        <span className="evo-pick-label">Comparer avec (4 max.) :</span>
        {subjects.map((s) => (
          <button
            key={s.key}
            className={`evo-chip ${picked.includes(s.key) ? 'on' : ''}`}
            style={subjectVars(s.name, s.key)}
            onClick={() => toggle(s.key)}
            disabled={!picked.includes(s.key) && shown.length >= 4}
          >
            <SubjectDot name={s.name} code={s.key} size={8} /> {s.name}
          </button>
        ))}
      </div>
    </div>
  )
}

function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(800)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

function valueAt(s: Series, date: string): number | null {
  let v: number | null = null
  for (const p of s.points) {
    if (p.date <= date) v = p.value
    else break
  }
  return v
}

function EvolutionChart({ dates, series }: { dates: string[]; series: Series[] }): ReactNode {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState<string | null>(null)
  const height = 300
  const pad = { l: 36, r: 64, t: 14, b: 28 }
  const all = series.flatMap((s) => s.points.map((p) => p.value))
  const lo = Math.max(0, Math.floor(Math.min(...all) / 2) * 2 - 2)
  const hi = Math.min(20, Math.ceil(Math.max(...all) / 2) * 2 + 2)
  const t0 = parseYmd(dates[0]!).getTime()
  const t1 = Math.max(parseYmd(dates.at(-1)!).getTime(), t0 + 86_400_000)
  const x = (d: string): number => pad.l + ((parseYmd(d).getTime() - t0) / (t1 - t0)) * (width - pad.l - pad.r)
  const y = (v: number): number => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b)
  const ticks: number[] = []
  for (let v = lo; v <= hi; v += 2) ticks.push(v)
  const months: string[] = []
  for (const d of dates) {
    const m = d.slice(0, 7)
    if (!months.includes(m)) months.push(m)
  }

  const onMove = (e: ReactMouseEvent<SVGRectElement>): void => {
    const rect = (e.target as SVGRectElement).getBoundingClientRect()
    const px = e.clientX - rect.left + pad.l
    let best = dates[0]!
    for (const d of dates) if (Math.abs(x(d) - px) < Math.abs(x(best) - px)) best = d
    setHover(best)
  }

  return (
    <div className="evo-chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label="Évolution des moyennes">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} className="evo-grid" />
            <text x={pad.l - 8} y={y(v) + 4} className="evo-axis" textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {lo <= 10 && hi >= 10 && <line x1={pad.l} x2={width - pad.r} y1={y(10)} y2={y(10)} className="evo-ten" />}
        {months.map((m) => {
          const first = dates.find((d) => d.startsWith(m))!
          return (
            <text key={m} x={x(first)} y={height - 8} className="evo-axis" textAnchor="middle">
              {format(parseYmd(first), 'MMM', { locale: fr })}
            </text>
          )
        })}
        {series.map((s) => (
          <g key={s.key}>
            <polyline
              points={s.points.map((p) => `${x(p.date)},${y(p.value)}`).join(' ')}
              fill="none"
              style={{ stroke: s.color }}
              strokeWidth={s.key === 'general' ? 2.5 : 2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {s.points.length > 0 && (
              <>
                <circle cx={x(s.points.at(-1)!.date)} cy={y(s.points.at(-1)!.value)} r={4.5} style={{ fill: s.color }} className="evo-dot" />
                <text x={x(s.points.at(-1)!.date) + 9} y={y(s.points.at(-1)!.value) + 4} className="evo-end">
                  {fmtNum(s.points.at(-1)!.value, 1)}
                </text>
              </>
            )}
          </g>
        ))}
        {hover && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} className="evo-cross" />
            {series.map((s) => {
              const v = valueAt(s, hover)
              return v === null ? null : <circle key={s.key} cx={x(hover)} cy={y(v)} r={4.5} style={{ fill: s.color }} className="evo-dot" />
            })}
          </g>
        )}
        <rect
          x={pad.l}
          y={0}
          width={Math.max(0, width - pad.l - pad.r)}
          height={height}
          fill="transparent"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        />
      </svg>
      {hover && (
        <div className="evo-tooltip" style={{ left: Math.min(width - 210, x(hover) + 12) }}>
          <div className="evo-tooltip-date">{capitalize(longDay(hover))}</div>
          {series.map((s) => {
            const v = valueAt(s, hover)
            return (
              <div key={s.key} className="evo-tooltip-row">
                <span className="evo-swatch" style={{ background: s.color }} />
                <span>{s.name}</span>
                <strong>{fmtNum(v)}</strong>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function EvolutionTable({ dates, series }: { dates: string[]; series: Series[] }): ReactNode {
  return (
    <div className="evo-table-wrap">
      <table className="evo-table">
        <thead>
          <tr>
            <th>Date</th>
            {series.map((s) => (
              <th key={s.key}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...dates].reverse().map((d) => (
            <tr key={d}>
              <td>{format(parseYmd(d), 'd MMM yyyy', { locale: fr })}</td>
              {series.map((s) => (
                <td key={s.key}>{fmtNum(valueAt(s, d))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ------------------------------------------------------ Détail d'une note

function GradeDrawer({ grade: g, onClose }: { grade: Grade; onClose: () => void }): ReactNode {
  const scale = (v: number | null): number | null => (v === null ? null : Math.min(100, Math.max(0, (v / g.outOf) * 100)))
  const me = scale(g.value)
  const min = scale(g.classMin)
  const max = scale(g.classMax)
  const avg = scale(g.classAvg)
  useBackClose(onClose)
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" style={subjectVars(g.subject, g.subjectCode)} onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn drawer-close" onClick={onClose} aria-label="Fermer">
          <X size={18} />
        </button>
        <div className="drawer-color" />
        <div className="drawer-kicker">{g.subject}</div>
        <h2>{g.title}</h2>
        <div className="drawer-when">
          {capitalize(longDay(g.date))}
          {g.type && ` · ${capitalize(g.type.toLowerCase())}`}
        </div>

        <div className={`big-grade tone-${gradeTone(g.value, g.outOf)}`}>
          {g.value !== null ? fmtNum(g.value) : g.raw || '–'}
          <span>/{fmtNum(g.outOf)}</span>
        </div>
        <div className="drawer-tags">
          {g.coef !== 1 && <span className="pill">Coefficient {fmtNum(g.coef)}</span>}
          {g.notSignificant && <span className="pill pill-warn">Non significative</span>}
          {g.bonus && (
            <span className="pill pill-ok" title="Seuls les points au-dessus de 10/20 comptent dans la moyenne.">
              Bonus
            </span>
          )}
          {g.optional && (
            <span className="pill" title="Elle ne compte que si elle fait monter ta moyenne.">
              Facultative
            </span>
          )}
          {g.scaled === false && g.outOf !== 20 && (
            <span className="pill" title={`Elle pèse comme une note sur ${fmtNum(g.outOf)}, pas comme une note sur 20.`}>
              Non ramenée sur 20
            </span>
          )}
        </div>

        {(g.classAvg !== null || g.classMin !== null) && (
          <div className="range">
            <div className="range-title">Dans la classe</div>
            <div className="range-track">
              {min !== null && max !== null && <span className="range-band" style={{ left: `${min}%`, width: `${max - min}%` }} />}
              {avg !== null && <span className="range-avg" style={{ left: `${avg}%` }} title="Moyenne de la classe" />}
              {me !== null && <span className="range-me" style={{ left: `${me}%` }} title="Ta note" />}
            </div>
            <div className="range-legend">
              <span>Min {fmtNum(g.classMin)}</span>
              <span>Moy. {fmtNum(g.classAvg)}</span>
              <span>Max {fmtNum(g.classMax)}</span>
            </div>
          </div>
        )}
        {g.comment && <p className="drawer-comment">{g.comment}</p>}
        <div className="drawer-foot">Saisie le {longDay(g.enteredOn)}</div>
      </aside>
    </div>
  )
}
