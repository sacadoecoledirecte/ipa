// Fiche de révision Sacado, mise en page « manuel scolaire » pensée pour les élèves dys :
// une seule colonne, police Lexend aérée, pas de majuscules continues ni d'italique, mots-clés
// surlignés, lignes alternées pour suivre le texte, et un code couleur fixe par type de bloc.
//
// La fiche est une suite de blocs choisis par l'IA (partie, définitions, analyse de texte,
// frise, texte à apprendre…) ; chaque type de bloc est toujours dessiné de la même façon.
// Le PDF (lib/fichePdf.ts) reprend exactement les mêmes blocs.

import type { ReactNode } from 'react'
import {
  BookA,
  Brain,
  CalendarClock,
  CheckCheck,
  ClipboardCheck,
  CodeXml,
  Feather,
  Lightbulb,
  ListOrdered,
  ListTree,
  Network,
  NotebookText,
  PencilLine,
  Pin,
  ScrollText,
  Sigma,
  Sparkles,
  TriangleAlert,
  Workflow
} from 'lucide-react'
import { blockTitle, exerciseStarts, ficheBlocks, ROMAN, splitMarkdown } from '../../../shared/fiche'
import type { FicheBlock, FicheContent, RevisionDoc } from '../../../shared/types'
import logo from '../assets/logo.png'
import { longDay } from '../lib/format'
import { Markdown, Md } from './Markdown'
import { subjectVars } from './ui'

export type SheetDoc = Pick<RevisionDoc, 'title' | 'subject' | 'subjectCode' | 'topic' | 'testDate' | 'createdAt' | 'sources' | 'fiche' | 'markdown' | 'from'>

type Tone =
  | 'key'
  | 'lesson'
  | 'def'
  | 'method'
  | 'memo'
  | 'warn'
  | 'train'
  | 'answers'
  | 'formula'
  | 'time'
  | 'analyse'
  | 'extrait'
  | 'chain'
  | 'plan'
  | 'map'
  | 'code'
  | 'tip'
  | 'callout'

const ICON: Record<Tone, ReactNode> = {
  key: <Lightbulb size={17} />,
  lesson: <NotebookText size={17} />,
  def: <BookA size={17} />,
  method: <ListOrdered size={17} />,
  memo: <Brain size={17} />,
  warn: <TriangleAlert size={17} />,
  train: <PencilLine size={17} />,
  answers: <CheckCheck size={17} />,
  formula: <Sigma size={17} />,
  time: <CalendarClock size={17} />,
  analyse: <Feather size={17} />,
  extrait: <ScrollText size={17} />,
  chain: <Workflow size={17} />,
  plan: <ListTree size={17} />,
  map: <Network size={17} />,
  code: <CodeXml size={17} />,
  tip: <Sparkles size={17} />,
  callout: <Pin size={17} />
}

/** Un encadré : pictogramme + nom (même couleur pour le même type, sur toutes les fiches). */
function Box({ tone, title, kicker, children }: { tone: Tone; title?: string; kicker?: string; children: ReactNode }): ReactNode {
  return (
    <section className={`fs-block fs-${tone}`}>
      {title && (
        <h2 className="fs-block-title">
          <span className="fs-icon">{ICON[tone]}</span>
          <span className="fs-block-names">
            {kicker && <span className="fs-block-kicker">{kicker}</span>}
            <Md text={title} />
          </span>
        </h2>
      )}
      {children}
    </section>
  )
}

function Points({ items }: { items: string[] }): ReactNode {
  return (
    <ul className="fs-points">
      {items.map((p, k) => (
        <li key={k}>
          <Md text={p} />
        </li>
      ))}
    </ul>
  )
}

/** Lignes pointillées pour écrire sa réponse (seulement sur la feuille imprimée). */
function WriteLines({ n }: { n: number }): ReactNode {
  return (
    <span className="fs-write" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  )
}

function Table({ columns, rows }: { columns: string[]; rows: string[][] }): ReactNode {
  const cols = columns.length ? columns : (rows[0] ?? []).map(() => '')
  return (
    <div className="fs-table-wrap">
      <table className="fs-table">
        {cols.some(Boolean) && (
          <thead>
            <tr>
              {cols.map((c, i) => (
                <th key={i}>
                  <Md text={c} />
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map((_, k) => (
                <td key={k}>
                  <Md text={r[k] ?? ''} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Texte à apprendre : une ligne par vers, numéros tous les 5 vers (si le texte est long). */
function Excerpt({ lines }: { lines: string[] }): ReactNode {
  const counted = lines.filter(Boolean).length >= 6
  let n = 0
  return (
    <div className={`fs-lines${counted ? ' counted' : ''}`}>
      {lines.map((l, i) => {
        if (!l) return <div key={i} className="fs-stanza" />
        n++
        return (
          <div key={i} className="fs-line">
            {counted && <span className="fs-line-n">{n % 5 === 0 ? n : ''}</span>}
            <span>
              <Md text={l} />
            </span>
          </div>
        )
      })}
    </div>
  )
}

function Block({ b, start, compact }: { b: FicheBlock; start: number; compact: boolean }): ReactNode {
  switch (b.type) {
    case 'partie':
      return (
        <header className="fs-part">
          {b.subtitle && <span className="fs-part-sub">{b.subtitle}</span>}
          <h2 className="fs-part-title">
            <Md text={b.title} />
          </h2>
        </header>
      )
    case 'retenir':
      return (
        <Box tone="key" title={blockTitle(b)}>
          <Points items={b.items} />
        </Box>
      )
    case 'texte':
      return (
        <section className="fs-prose">
          {b.title && (
            <h3 className="fs-prose-title">
              <Md text={b.title} />
            </h3>
          )}
          {b.text
            .split(/\n\s*\n/)
            .filter((p) => p.trim())
            .map((p, i) => (
              <p key={i}>
                <Md text={p.trim()} />
              </p>
            ))}
        </section>
      )
    case 'liste':
      return (
        <Box tone="lesson" title={b.title}>
          <Points items={b.items} />
        </Box>
      )
    case 'definitions':
      return (
        <Box tone="def" title={blockTitle(b)}>
          <dl className="fs-defs">
            {b.items.map((n, i) => (
              <div key={i} className="fs-def-item">
                {n.term && (
                  <dt>
                    <Md text={n.term} />
                  </dt>
                )}
                <dd>
                  <Md text={n.definition} />
                </dd>
              </div>
            ))}
          </dl>
        </Box>
      )
    case 'propriete':
      return (
        <section className="fs-prop">
          <div className="fs-prop-head">
            <span className="fs-prop-label">{b.label || 'Propriété'}</span>
            {b.title && <Md text={b.title} />}
          </div>
          {b.text && (
            <div className="fs-prop-text">
              <Md text={b.text} />
            </div>
          )}
          {b.example && (
            <div className="fs-example">
              <span className="fs-example-label">Exemple</span>
              <Md text={b.example} />
            </div>
          )}
        </section>
      )
    case 'formules':
      return (
        <Box tone="formula" title={blockTitle(b)}>
          <div className={`fs-formula-grid${b.items.length > 1 && b.items.every((f) => f.formula.length <= 34 && f.legend.length <= 110) ? ' two' : ''}`}>
            {b.items.map((f, i) => (
              <div key={i} className="fs-formula-card">
                <span className="fs-formula-main">
                  <Md text={f.formula} />
                </span>
                {f.legend && (
                  <span className="fs-formula-legend">
                    <Md text={f.legend} />
                  </span>
                )}
              </div>
            ))}
          </div>
        </Box>
      )
    case 'methode':
      return (
        <Box tone="method" title={b.title || 'Méthode'} kicker={b.title ? 'Méthode' : undefined}>
          <ol className="fs-steps">
            {b.steps.map((s, k) => (
              <li key={k}>
                <span className="fs-n">{k + 1}</span>
                <Md text={s} />
              </li>
            ))}
          </ol>
          {b.example && (
            <div className="fs-example">
              <span className="fs-example-label">Exemple</span>
              <Md text={b.example} />
            </div>
          )}
        </Box>
      )
    case 'exemple':
      return (
        <section className="fs-solved">
          <h2 className="fs-block-title">
            <span className="fs-icon">
              <ClipboardCheck size={17} />
            </span>
            <Md text={b.title || 'Exemple'} />
          </h2>
          {b.statement && (
            <div className="fs-solved-q">
              <Md text={b.statement} />
            </div>
          )}
          {b.solution && (
            <div className="fs-solved-a">
              <span className="fs-example-label">Solution</span>
              <Md text={b.solution} />
            </div>
          )}
        </section>
      )
    case 'tableau':
      return (
        <Box tone="memo" title={blockTitle(b)}>
          <Table columns={b.columns} rows={b.rows} />
        </Box>
      )
    case 'chronologie':
      return (
        <Box tone="time" title={blockTitle(b)}>
          <ol className="fs-timeline">
            {b.items.map((e, i) => (
              <li key={i}>
                <span className="fs-time-date">
                  <Md text={e.date} />
                </span>
                <span className="fs-time-event">
                  <Md text={e.event} />
                </span>
              </li>
            ))}
          </ol>
        </Box>
      )
    case 'analyse':
      return (
        <Box tone="analyse" title={blockTitle(b)}>
          <div className="fs-analysis">
            <div className="fs-analysis-head">
              <span>Citation</span>
              <span>Procédé</span>
              <span>Interprétation</span>
            </div>
            {b.items.map((a, i) => (
              <div key={i} className="fs-analysis-row">
                <span className="fs-quote-text">
                  {a.quote && (
                    <>
                      «&nbsp;
                      <Md text={a.quote} />
                      &nbsp;»
                    </>
                  )}
                </span>
                <span className="fs-device">
                  <Md text={a.device} />
                </span>
                <span>
                  <Md text={a.meaning} />
                </span>
              </div>
            ))}
          </div>
        </Box>
      )
    case 'citation':
      return (
        <figure className="fs-citation">
          <blockquote>
            <Md text={b.text} />
          </blockquote>
          {b.author && <figcaption>— {b.author}</figcaption>}
          {b.comment && (
            <p className="fs-citation-comment">
              <Md text={b.comment} />
            </p>
          )}
        </figure>
      )
    case 'extrait':
      return (
        <Box tone="extrait" title={blockTitle(b)}>
          {b.author && <p className="fs-extrait-author">{b.author}</p>}
          <Excerpt lines={b.lines} />
        </Box>
      )
    case 'etapes': {
      const inline = b.steps.length >= 2 && b.steps.length <= 4 && b.steps.every((s) => s.length <= 38)
      return (
        <Box tone="chain" title={blockTitle(b)}>
          <ol className={`fs-chain-list${inline ? ' inline' : ''}`}>
            {b.steps.map((s, i) => (
              <li key={i}>
                <Md text={s} />
              </li>
            ))}
          </ol>
        </Box>
      )
    }
    case 'plan':
      return (
        <Box tone="plan" title={blockTitle(b)}>
          <ol className="fs-plan-list">
            {b.parts.map((p, i) => (
              <li key={i}>
                <div className="fs-plan-part">
                  <span className="fs-n fs-roman">{ROMAN[i] ?? i + 1}</span>
                  <Md text={p.title} />
                </div>
                {p.points.length > 0 && (
                  <ol className="fs-plan-points">
                    {p.points.map((pt, k) => (
                      <li key={k}>
                        <span className="fs-plan-letter">{String.fromCharCode(65 + k)}.</span>
                        <Md text={pt} />
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ol>
        </Box>
      )
    case 'carte':
      return (
        <Box tone="map" title={b.center || 'Carte mentale'} kicker={b.center ? 'Carte mentale' : undefined}>
          <div className="fs-map-grid">
            {b.branches.map((br, i) => (
              <div key={i} className={`fs-branch fs-branch-${i % 8}`}>
                <span className="fs-branch-title">
                  <Md text={br.title} />
                </span>
                <Points items={br.items} />
              </div>
            ))}
          </div>
        </Box>
      )
    case 'code':
      return (
        <Box tone="code" title={blockTitle(b)} kicker={b.language || undefined}>
          <pre className="fs-code-pre">
            <code>{b.code}</code>
          </pre>
          {b.explanation && (
            <div className="fs-code-explain">
              <Md text={b.explanation} />
            </div>
          )}
        </Box>
      )
    case 'attention':
      return (
        <Box tone="warn" title={blockTitle(b)}>
          <Points items={b.items} />
        </Box>
      )
    case 'astuce':
      return (
        <Box tone="tip" title={blockTitle(b)}>
          <Points items={b.items} />
        </Box>
      )
    case 'encadre':
      return (
        <Box tone="callout" title={b.label || 'À savoir'}>
          <div className="fs-callout-text">
            <Md text={b.text} />
          </div>
        </Box>
      )
    case 'exercices':
      return (
        <Box tone="train" title={blockTitle(b)}>
          <ol className="fs-questions">
            {b.items.map((q, i) => (
              <li key={i}>
                <span className="fs-n">{start + i}</span>
                <Md text={q.question} />
                {compact && <WriteLines n={2} />}
              </li>
            ))}
          </ol>
        </Box>
      )
  }
}

function Blocks({ f, compact }: { f: FicheContent; compact: boolean }): ReactNode {
  const list = ficheBlocks(f)
  const starts = exerciseStarts(list)
  const answers = list.flatMap((b) => (b.type === 'exercices' ? b.items.map((q) => q.answer) : []))
  return (
    <>
      {list.map((b, i) => (
        <Block key={i} b={b} start={starts[i]!} compact={compact} />
      ))}
      {answers.some(Boolean) && (
        <Box tone="answers" title="Corrigé">
          <ol className="fs-answers-list">
            {answers.map((a, i) => (
              <li key={i}>
                <span className="fs-n">{i + 1}</span>
                <Md text={a || '—'} />
              </li>
            ))}
          </ol>
        </Box>
      )}
    </>
  )
}

/** Fiches de l'ancien format (Markdown) : chaque section « ## » devient un encadré du même code couleur. */
function MarkdownBlocks({ md }: { md: string }): ReactNode {
  return (
    <>
      {splitMarkdown(md).map((s, i) => {
        const t = s.title.toLowerCase()
        const tone: Tone = /essentiel|retenir/.test(t)
          ? 'key'
          : /notion|d[ée]finition|vocabulaire/.test(t)
            ? 'def'
            : /m[ée]thode/.test(t)
              ? 'method'
              : /pi[eè]ge|attention/.test(t)
                ? 'warn'
                : /teste|question|entra[iî]ne/.test(t)
                  ? 'train'
                  : /r[ée]ponse|corrig/.test(t)
                    ? 'answers'
                    : 'memo'
        return (
          <Box key={i} tone={tone} title={s.title || 'Fiche'}>
            <Markdown text={s.body} className="fs-md" />
          </Box>
        )
      })}
    </>
  )
}

/**
 * `compact` : version feuille A4 (impression). `live` : l'IA est en train d'écrire.
 * `foot` : autre bas de fiche (fiches de la bibliothèque : leurs sources).
 */
export function FicheSheet({ doc, live = false, compact = false, foot }: { doc: SheetDoc; live?: boolean; compact?: boolean; foot?: ReactNode }): ReactNode {
  const made = new Date(doc.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <article className={`fsheet${live ? ' fs-live' : ''}${compact ? ' fs-compact' : ''}`} style={subjectVars(doc.subject, doc.subjectCode)}>
      <header className="fs-head">
        <img className="fs-logo" src={logo} alt="" />
        <span className="fs-brand">Sacado</span>
        <span className="fs-pill fs-subject">{doc.subject}</span>
        {doc.testDate && <span className="fs-pill fs-date">Contrôle du {longDay(doc.testDate)}</span>}
      </header>
      <div className="fs-title-wrap">
        <span className="fs-doc-kicker">{doc.fiche?.label || 'Fiche de révision'}</span>
        <h1 className="fs-title">{doc.topic || doc.title}</h1>
      </div>
      <div className="fs-grid">{doc.fiche ? <Blocks f={doc.fiche} compact={compact} /> : doc.markdown ? <MarkdownBlocks md={doc.markdown} /> : null}</div>
      {doc.fiche?.beyondSources && <p className="fs-note">Hors des documents fournis : {doc.fiche.beyondSources}</p>}
      {!live && foot}
      {!live && !foot && (
        <footer className="fs-foot">
          <span>
            Fiche Sacado du {made}
            {doc.from ? ` · partagée par ${doc.from.author}` : ''}
          </span>
          <span>Écrite par une IA à partir de : {doc.sources.join(', ') || 'le programme'}. Vérifie avec ton cours.</span>
        </footer>
      )}
    </article>
  )
}
