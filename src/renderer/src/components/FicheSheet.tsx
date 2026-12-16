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
  Plus,
  X,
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
import { blockTitle, defaultTitle, exerciseStarts, ficheBlocks, ROMAN, splitMarkdown } from '../../../shared/fiche'
import type { FicheBlock, FicheContent, RevisionDoc } from '../../../shared/types'
import logo from '../assets/logo.png'
import { longDay } from '../lib/format'
import { mediaUrl } from '../lib/media'
import { Add, Del, T, useBlockEdit, type EditPath } from './ficheEdit'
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
function Box({ tone, title, kicker, edit, children }: { tone: Tone; title?: string; kicker?: ReactNode; edit?: { v: string; at: EditPath; ph: string }; children: ReactNode }): ReactNode {
  const ed = useBlockEdit()
  const editable = !!ed && !!edit
  return (
    <section className={`fs-block fs-${tone}`}>
      {(title || editable) && (
        <h2 className="fs-block-title">
          <span className="fs-icon">{ICON[tone]}</span>
          <span className="fs-block-names">
            {kicker && <span className="fs-block-kicker">{kicker}</span>}
            {editable ? <T v={edit.v} at={edit.at} ph={edit.ph} /> : <Md text={title!} />}
          </span>
        </h2>
      )}
      {children}
    </section>
  )
}

/** Titre d'un encadré : celui de la fiche, sinon le titre par défaut du type (affiché en aide dans l'éditeur). */
function titled(b: FicheBlock & { title: string }): { title: string; edit: { v: string; at: EditPath; ph: string } } {
  return { title: blockTitle(b), edit: { v: b.title, at: ['title'], ph: defaultTitle(b.type) || 'Titre (facultatif)' } }
}

function Points({ items, at = ['items'] }: { items: string[]; at?: EditPath }): ReactNode {
  const ed = useBlockEdit()
  const shown = ed && !items.length ? [''] : items
  return (
    <ul className="fs-points">
      {shown.map((p, k) => (
        <li key={k}>
          <T v={p} at={[...at, k]} ph="Un point à retenir (Entrée : point suivant)" item={{ list: at, i: k }} />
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
  const ed = useBlockEdit()
  const cols = columns.length ? columns : (rows[0] ?? []).map(() => '')
  if (ed) return <EditTable columns={cols} rows={rows} />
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

/** Tableau dans l'éditeur : chaque case se modifie ; + ligne, + colonne, et × pour en enlever. */
function EditTable({ columns, rows }: { columns: string[]; rows: string[][] }): ReactNode {
  const ed = useBlockEdit()!
  const width = Math.max(1, columns.length)
  const addCol = (): void => {
    ed.set(['columns'], [...columns, ''])
    ed.set(['rows'], rows.map((r) => [...r, ...Array(Math.max(0, width - r.length)).fill(''), '']))
  }
  const delCol = (k: number): void => {
    if (width <= 1) return
    ed.set(['columns'], columns.filter((_, i) => i !== k))
    ed.set(['rows'], rows.map((r) => r.filter((_, i) => i !== k)))
  }
  return (
    <div className="fs-table-wrap edit-table">
      <table className="fs-table">
        <thead>
          <tr>
            {Array.from({ length: width }, (_, k) => (
              <th key={k}>
                <T v={columns[k] ?? ''} at={['columns', k]} ph={`Colonne ${k + 1}`} />
                {width > 1 && (
                  <button type="button" className="edit-del" title="Enlever cette colonne" aria-label="Enlever cette colonne" onMouseDown={(e) => e.preventDefault()} onClick={() => delCol(k)}>
                    <X size={13} />
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {Array.from({ length: width }, (_, k) => (
                <td key={k}>
                  <T v={r[k] ?? ''} at={['rows', i, k]} ph="…" />
                  {k === width - 1 && <Del at={['rows']} i={i} label="Enlever cette ligne" />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <span className="edit-adds">
        <Add at={['rows']} make={() => Array(width).fill('')} label="Ligne" />
        <button type="button" className="edit-add" onMouseDown={(e) => e.preventDefault()} onClick={addCol}>
          <Plus size={14} /> Colonne
        </button>
      </span>
    </div>
  )
}

/** Texte à apprendre : une ligne par vers, numéros tous les 5 vers (si le texte est long). */
function Excerpt({ lines }: { lines: string[] }): ReactNode {
  const ed = useBlockEdit()
  const counted = lines.filter(Boolean).length >= 6
  let n = 0
  if (ed)
    return (
      <div className="fs-lines edit-lines">
        {(lines.length ? lines : ['']).map((l, i) => (
          <div key={i} className="fs-line">
            <span>
              <T v={l} at={['lines', i]} ph="Un vers, une ligne (Entrée : ligne suivante ; ligne vide : nouvelle strophe)" item={{ list: ['lines'], i }} />
            </span>
          </div>
        ))}
      </div>
    )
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

/** Illustration de la banque (image ou schéma), avec sa légende et son crédit. */
function Figure({ b }: { b: Extract<FicheBlock, { type: 'figure' }> }): ReactNode {
  const ed = useBlockEdit()
  return (
    <figure className={`fs-figure ${b.taille}`}>
      <img src={mediaUrl(b.media)} alt={b.legende ? b.legende.replace(/[*`]/g, '') : 'Illustration'} loading="lazy" decoding="async" />
      {(b.legende || b.credit || ed) && (
        <figcaption>
          {(b.legende || ed) && (
            <span className="fs-figure-legend">
              <T v={b.legende} at={['legende']} ph="Légende (facultative)" />
            </span>
          )}
          {(b.credit || ed) && (
            <small className="fs-figure-credit">
              <T v={b.credit} at={['credit']} ph="Crédit : source, auteur (facultatif)" plain />
            </small>
          )}
        </figcaption>
      )}
    </figure>
  )
}

function Block({ b, start, compact }: { b: FicheBlock; start: number; compact: boolean }): ReactNode {
  const ed = useBlockEdit()
  switch (b.type) {
    case 'partie':
      return (
        <header className="fs-part">
          {(b.subtitle || ed) && (
            <span className="fs-part-sub">
              <T v={b.subtitle} at={['subtitle']} ph="Sur-titre (Partie 1, Mouvement 2…)" plain />
            </span>
          )}
          <h2 className="fs-part-title">
            <T v={b.title} at={['title']} ph="Titre de la partie" />
          </h2>
        </header>
      )
    case 'retenir':
      return (
        <Box tone="key" {...titled(b)}>
          <Points items={b.items} />
        </Box>
      )
    case 'texte':
      return (
        <section className="fs-prose">
          {(b.title || ed) && (
            <h3 className="fs-prose-title">
              <T v={b.title} at={['title']} ph="Titre (facultatif)" />
            </h3>
          )}
          {ed ? (
            <T v={b.text} at={['text']} ph="Le cours (Entrée : nouveau paragraphe)" multi />
          ) : (
            b.text
              .split(/\n\s*\n/)
              .filter((p) => p.trim())
              .map((p, i) => (
                <p key={i}>
                  <Md text={p.trim()} />
                </p>
              ))
          )}
        </section>
      )
    case 'liste':
      return (
        <Box tone="lesson" title={b.title} edit={{ v: b.title, at: ['title'], ph: 'Titre (facultatif)' }}>
          <Points items={b.items} />
        </Box>
      )
    case 'definitions':
      return (
        <Box tone="def" {...titled(b)}>
          <dl className="fs-defs">
            {(ed && !b.items.length ? [{ term: '', definition: '' }] : b.items).map((n, i) => (
              <div key={i} className="fs-def-item">
                {(n.term || ed) && (
                  <dt>
                    <T v={n.term} at={['items', i, 'term']} ph="Mot" />
                  </dt>
                )}
                <dd>
                  <T v={n.definition} at={['items', i, 'definition']} ph="Sa définition (Entrée : définition suivante)" item={{ list: ['items'], i, field: 'term', make: () => ({ term: '', definition: '' }) }} />
                </dd>
                <Del at={['items']} i={i} />
              </div>
            ))}
          </dl>
          <Add at={['items']} make={() => ({ term: '', definition: '' })} label="Définition" />
        </Box>
      )
    case 'propriete':
      return (
        <section className="fs-prop">
          <div className="fs-prop-head">
            <span className="fs-prop-label">{ed ? <T v={b.label} at={['label']} ph="Propriété" plain /> : b.label || 'Propriété'}</span>
            {(b.title || ed) && <T v={b.title} at={['title']} ph="Nom (facultatif)" />}
          </div>
          {(b.text || ed) && (
            <div className="fs-prop-text">
              <T v={b.text} at={['text']} ph="L’énoncé à connaître" />
            </div>
          )}
          {(b.example || ed) && (
            <div className="fs-example">
              <span className="fs-example-label">Exemple</span>
              <T v={b.example} at={['example']} ph="Un exemple (facultatif)" />
            </div>
          )}
        </section>
      )
    case 'formules':
      return (
        <Box tone="formula" {...titled(b)}>
          <div className={`fs-formula-grid${b.items.length > 1 && b.items.every((f) => f.formula.length <= 34 && f.legend.length <= 110) ? ' two' : ''}`}>
            {(ed && !b.items.length ? [{ formula: '', legend: '' }] : b.items).map((f, i) => (
              <div key={i} className="fs-formula-card">
                <span className="fs-formula-main">
                  <T v={f.formula} at={['items', i, 'formula']} ph="La formule" />
                </span>
                {(f.legend || ed) && (
                  <span className="fs-formula-legend">
                    <T v={f.legend} at={['items', i, 'legend']} ph="Ce que veut dire chaque lettre" item={{ list: ['items'], i, field: 'formula', make: () => ({ formula: '', legend: '' }) }} />
                  </span>
                )}
                <Del at={['items']} i={i} />
              </div>
            ))}
          </div>
          <Add at={['items']} make={() => ({ formula: '', legend: '' })} label="Formule" />
        </Box>
      )
    case 'methode':
      return (
        <Box tone="method" title={b.title || 'Méthode'} kicker={b.title || ed ? 'Méthode' : undefined} edit={{ v: b.title, at: ['title'], ph: 'Nom de la méthode (facultatif)' }}>
          <ol className="fs-steps">
            {(ed && !b.steps.length ? [''] : b.steps).map((s, k) => (
              <li key={k}>
                <span className="fs-n">{k + 1}</span>
                <T v={s} at={['steps', k]} ph="Une étape (Entrée : étape suivante)" item={{ list: ['steps'], i: k }} />
              </li>
            ))}
          </ol>
          {(b.example || ed) && (
            <div className="fs-example">
              <span className="fs-example-label">Exemple</span>
              <T v={b.example} at={['example']} ph="Un exemple (facultatif)" />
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
            {ed ? <T v={b.title} at={['title']} ph="Exemple" /> : <Md text={b.title || 'Exemple'} />}
          </h2>
          {(b.statement || ed) && (
            <div className="fs-solved-q">
              <T v={b.statement} at={['statement']} ph="L’énoncé" />
            </div>
          )}
          {(b.solution || ed) && (
            <div className="fs-solved-a">
              <span className="fs-example-label">Solution</span>
              <T v={b.solution} at={['solution']} ph="La solution rédigée" />
            </div>
          )}
        </section>
      )
    case 'tableau':
      return (
        <Box tone="memo" {...titled(b)}>
          <Table columns={b.columns} rows={b.rows} />
        </Box>
      )
    case 'chronologie':
      return (
        <Box tone="time" {...titled(b)}>
          <ol className="fs-timeline">
            {(ed && !b.items.length ? [{ date: '', event: '' }] : b.items).map((e, i) => (
              <li key={i}>
                <span className="fs-time-date">
                  <T v={e.date} at={['items', i, 'date']} ph="Date" />
                </span>
                <span className="fs-time-event">
                  <T v={e.event} at={['items', i, 'event']} ph="Ce qui s’est passé (Entrée : date suivante)" item={{ list: ['items'], i, field: 'date', make: () => ({ date: '', event: '' }) }} />
                </span>
                <Del at={['items']} i={i} />
              </li>
            ))}
          </ol>
          <Add at={['items']} make={() => ({ date: '', event: '' })} label="Date" />
        </Box>
      )
    case 'analyse':
      return (
        <Box tone="analyse" {...titled(b)}>
          <div className="fs-analysis">
            <div className="fs-analysis-head">
              <span>Citation</span>
              <span>Procédé</span>
              <span>Interprétation</span>
            </div>
            {(ed && !b.items.length ? [{ quote: '', device: '', meaning: '' }] : b.items).map((a, i) => (
              <div key={i} className="fs-analysis-row">
                <span className="fs-quote-text">
                  {ed ? (
                    <T v={a.quote} at={['items', i, 'quote']} ph="Citation" />
                  ) : (
                    a.quote && (
                      <>
                        «&nbsp;
                        <Md text={a.quote} />
                        &nbsp;»
                      </>
                    )
                  )}
                </span>
                <span className="fs-device">
                  <T v={a.device} at={['items', i, 'device']} ph="Procédé" />
                </span>
                <span>
                  <T v={a.meaning} at={['items', i, 'meaning']} ph="Interprétation (Entrée : ligne suivante)" item={{ list: ['items'], i, field: 'quote', make: () => ({ quote: '', device: '', meaning: '' }) }} />
                  <Del at={['items']} i={i} />
                </span>
              </div>
            ))}
          </div>
          <Add at={['items']} make={() => ({ quote: '', device: '', meaning: '' })} label="Ligne" />
        </Box>
      )
    case 'citation':
      return (
        <figure className="fs-citation">
          <blockquote>
            <T v={b.text} at={['text']} ph="La citation" />
          </blockquote>
          {(b.author || ed) && (
            <figcaption>
              — <T v={b.author} at={['author']} ph="Auteur" plain />
            </figcaption>
          )}
          {(b.comment || ed) && (
            <p className="fs-citation-comment">
              <T v={b.comment} at={['comment']} ph="Ce qu’elle montre (facultatif)" />
            </p>
          )}
        </figure>
      )
    case 'extrait':
      return (
        <Box tone="extrait" {...titled(b)}>
          {(b.author || ed) && (
            <p className="fs-extrait-author">
              <T v={b.author} at={['author']} ph="Auteur, œuvre (facultatif)" plain />
            </p>
          )}
          <Excerpt lines={b.lines} />
        </Box>
      )
    case 'etapes': {
      const inline = !ed && b.steps.length >= 2 && b.steps.length <= 4 && b.steps.every((s) => s.length <= 38)
      return (
        <Box tone="chain" {...titled(b)}>
          <ol className={`fs-chain-list${inline ? ' inline' : ''}`}>
            {(ed && !b.steps.length ? [''] : b.steps).map((s, i) => (
              <li key={i}>
                <T v={s} at={['steps', i]} ph="Une étape (Entrée : étape suivante)" item={{ list: ['steps'], i }} />
              </li>
            ))}
          </ol>
        </Box>
      )
    }
    case 'plan':
      return (
        <Box tone="plan" {...titled(b)}>
          <ol className="fs-plan-list">
            {(ed && !b.parts.length ? [{ title: '', points: [] }] : b.parts).map((p, i) => (
              <li key={i}>
                <div className="fs-plan-part">
                  <span className="fs-n fs-roman">{ROMAN[i] ?? i + 1}</span>
                  <T v={p.title} at={['parts', i, 'title']} ph="Grande partie" />
                  <Del at={['parts']} i={i} label="Enlever cette partie" />
                </div>
                {(p.points.length > 0 || ed) && (
                  <ol className="fs-plan-points">
                    {(ed && !p.points.length ? [''] : p.points).map((pt, k) => (
                      <li key={k}>
                        <span className="fs-plan-letter">{String.fromCharCode(65 + k)}.</span>
                        <T v={pt} at={['parts', i, 'points', k]} ph="Sous-partie (Entrée : suivante)" item={{ list: ['parts', i, 'points'], i: k }} />
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ol>
          <Add at={['parts']} make={() => ({ title: '', points: [] })} label="Partie" />
        </Box>
      )
    case 'carte':
      return (
        <Box tone="map" title={b.center || 'Carte mentale'} kicker={b.center || ed ? 'Carte mentale' : undefined} edit={{ v: b.center, at: ['center'], ph: 'Le thème au centre' }}>
          <div className="fs-map-grid">
            {(ed && !b.branches.length ? [{ title: '', items: [] }] : b.branches).map((br, i) => (
              <div key={i} className={`fs-branch fs-branch-${i % 8}`}>
                <span className="fs-branch-title">
                  <T v={br.title} at={['branches', i, 'title']} ph="Branche" />
                  <Del at={['branches']} i={i} label="Enlever cette branche" />
                </span>
                <Points items={br.items} at={['branches', i, 'items']} />
              </div>
            ))}
          </div>
          <Add at={['branches']} make={() => ({ title: '', items: [] })} label="Branche" />
        </Box>
      )
    case 'code':
      return (
        <Box tone="code" {...titled(b)} kicker={ed ? <T v={b.language} at={['language']} ph="Langage" plain /> : b.language || undefined}>
          <pre className="fs-code-pre">
            <code>
              <T v={b.code} at={['code']} ph="Le programme" plain />
            </code>
          </pre>
          {(b.explanation || ed) && (
            <div className="fs-code-explain">
              <T v={b.explanation} at={['explanation']} ph="Ce qu’il fait (facultatif)" />
            </div>
          )}
        </Box>
      )
    case 'attention':
      return (
        <Box tone="warn" {...titled(b)}>
          <Points items={b.items} />
        </Box>
      )
    case 'astuce':
      return (
        <Box tone="tip" {...titled(b)}>
          <Points items={b.items} />
        </Box>
      )
    case 'encadre':
      return (
        <Box tone="callout" title={b.label || 'À savoir'} edit={{ v: b.label, at: ['label'], ph: 'À savoir' }}>
          <div className="fs-callout-text">
            <T v={b.text} at={['text']} ph="L’idée à mettre en avant" />
          </div>
        </Box>
      )
    case 'exercices':
      return (
        <Box tone="train" {...titled(b)}>
          <ol className="fs-questions">
            {(ed && !b.items.length ? [{ question: '', answer: '' }] : b.items).map((q, i) => (
              <li key={i}>
                <span className="fs-n">{start + i}</span>
                <T v={q.question} at={['items', i, 'question']} ph="La question (Entrée : question suivante)" item={{ list: ['items'], i, field: 'question', make: () => ({ question: '', answer: '' }) }} />
                {ed && (
                  <span className="edit-answer">
                    <span className="fs-example-label">Réponse (dans le corrigé)</span>
                    <T v={q.answer} at={['items', i, 'answer']} ph="La réponse attendue" />
                  </span>
                )}
                <Del at={['items']} i={i} />
                {compact && <WriteLines n={2} />}
              </li>
            ))}
          </ol>
          <Add at={['items']} make={() => ({ question: '', answer: '' })} label="Question" />
        </Box>
      )
    case 'figure':
      return <Figure b={b} />
  }
}

/** Un bloc de fiche, dessiné comme pour les élèves (l'éditeur de la page /admin l'entoure de son contexte). */
export { Block as FicheBlockView }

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
