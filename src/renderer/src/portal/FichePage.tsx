// Une fiche de la bibliothèque : la fiche elle-même (même mise en page que les fiches de l'IA dans
// l'appli), le temps qu'il faut à cet élève, le PDF et le quiz.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Clapperboard, FileDown, ListChecks, NotebookPen, Play } from 'lucide-react'
import { formatMinutes } from '../../../shared/library'
import { FicheSheet, type SheetDoc } from '../components/FicheSheet'
import { Videos } from './Videos'
import { AdminEditLink, findChapter, Link, Loading, NotFound, timeFor } from './Portal'
import { QuizSets } from './Quiz'
import { chapterExercises, getMethode, getProgress, loadExIndex, loadFiche, loadIndex, markOpened, paths, updateProgress, useLoad, useStored } from './store'

export function FichePage({ niveau, matiere, chapitre }: { niveau: string; matiere: string; chapitre: string }): ReactNode {
  const index = useLoad(loadIndex, [])
  const exIndex = useLoad(loadExIndex, [])
  const fiche = useLoad(() => loadFiche(niveau, matiere, chapitre), [niveau, matiere, chapitre])
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const quizRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLDivElement>(null)
  const key = `${niveau}/${matiere}/${chapitre}`
  useStored()

  const found = index.data ? findChapter(index.data, niveau, matiere, chapitre) : null
  const f = fiche.data
  // Chapitre avec des exercices à part (page Exercices) : ils ne sont plus à la fin de la fiche (ni du PDF).
  const exCount = chapterExercises(exIndex.data, niveau, matiere, chapitre)

  useEffect(() => {
    if (!f) return
    markOpened(key)
    document.title = `${f.titre} · fiche Sacado`
  }, [f, key])

  const doc = useMemo<SheetDoc | null>(
    () =>
      f && found
        ? {
            title: f.titre,
            topic: f.titre,
            subject: found.m.nom,
            subjectCode: found.m.id,
            createdAt: Date.parse(f.date) || Date.now(),
            sources: f.sources.map((s) => s.titre),
            fiche: exCount ? { ...f.fiche, blocks: (f.fiche.blocks ?? []).filter((b) => b.type !== 'exercices') } : f.fiche
          }
        : null,
    [f, found, exCount]
  )

  if (index.error || fiche.error) return fiche.error?.includes('existe pas') ? <NotFound /> : <Loading error={index.error ?? fiche.error} />
  if (!index.data || !f) return <Loading error={null} />
  if (!found?.c || !doc) return <NotFound />

  const { m, c } = found
  const t = timeFor(c, getMethode(), getProgress(key))

  const pdf = async (): Promise<void> => {
    setPdfBusy(true)
    setPdfError(null)
    try {
      const [{ fichePdf }, { pdfFigures }] = await Promise.all([import('../lib/fichePdf'), import('../lib/media')])
      const bytes = await fichePdf({ ...doc, figures: await pdfFigures(doc.fiche?.blocks ?? []) })
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `Fiche ${f.titre}.pdf`.replace(/[\\/:*?"<>|]+/g, ' ')
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : String(e))
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <>
      <nav className="pt-crumbs" aria-label="Fil d’Ariane">
        <Link to={paths.catalog()}>Fiches</Link>
        <span aria-hidden="true">›</span>
        <Link to={paths.subject(niveau, m.id)}>
          {m.nom} · {niveau}
        </Link>
        <span aria-hidden="true">›</span>
        <span>{f.titre}</span>
      </nav>

      <div className="pt-card pt-actions">
        <div className="pt-actions-time">
          <span>Ta révision de ce chapitre</span>
          <b>
            ≈ {formatMinutes(t.total)}
            {t.count > 1 ? `, en ${t.count} séances de ${t.each} min` : ''}
          </b>
        </div>
        <div className="pt-actions-btns">
          <Link to={paths.session(niveau, m.id, c.id)} className="pt-btn pt-btn-primary">
            <Play size={16} /> Réviser ce chapitre
          </Link>
          <button type="button" className="pt-btn" onClick={() => void pdf()} disabled={pdfBusy}>
            <FileDown size={16} /> {pdfBusy ? 'PDF…' : 'PDF'}
          </button>
          {!!f.videos?.length && (
            <button type="button" className="pt-btn" onClick={() => videoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              <Clapperboard size={16} /> Vidéo{f.videos.length > 1 ? 's' : ''}
            </button>
          )}
          <button type="button" className="pt-btn" onClick={() => quizRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <ListChecks size={16} /> Quiz
          </button>
          {exCount > 0 && (
            <Link to={paths.exercices(niveau, m.id, { chapitre: c.id })} className="pt-btn">
              <NotebookPen size={16} /> Exercices ({exCount})
            </Link>
          )}
        </div>
        {pdfError && <p className="pt-error-line">Le PDF n’a pas pu être fabriqué : {pdfError}</p>}
      </div>

      <div className="pt-sheet">
        <FicheSheet
          doc={doc}
          foot={
            <footer className="fs-foot pt-sources">
              <span>
                Sources :{' '}
                {f.sources.map((s, i) => (
                  <span key={s.url}>
                    {i > 0 && ' · '}
                    <a href={s.url} target="_blank" rel="noopener noreferrer">
                      {s.titre}
                    </a>
                  </span>
                ))}
              </span>
              <span>{f.redaction}. Une erreur ? Dis-le à ton prof… et à nous.</span>
            </footer>
          }
        />
      </div>

      {!!f.videos?.length && (
        <div ref={videoRef}>
          <Videos videos={f.videos} />
        </div>
      )}

      <div ref={quizRef} className="pt-quiz-wrap">
        <QuizSets
          f={f}
          chapterKey={key}
          onDone={(ok, total) => updateProgress(key, (p) => ({ ...p, quiz: { ok, total, at: Date.now() } }))}
        />
      </div>
      <AdminEditLink to={paths.admin(niveau, matiere, chapitre)} label="Modifier cette fiche" />
    </>
  )
}
