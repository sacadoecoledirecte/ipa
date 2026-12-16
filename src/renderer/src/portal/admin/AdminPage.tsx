// Page /admin (comptes administrateurs) : modifier toute la bibliothèque de fiches depuis le site.
//   /admin                              Bibliothèque : les niveaux et leurs matières (crayon : modifier la matière)
//   /admin/<niveau>/<matiere>           Explorateur de la matière : catégories (dossiers) et fiches, à ranger
//   /admin/<niveau>/<matiere>/<fiche>   Éditeur de la fiche, telle que les élèves la voient (+ quiz, vidéos, sources, code)
//   /admin/comptes                      Les comptes Sacado (administrateur ou pas, supprimer)
//   /admin/schemas[/<id>]               Banque de schémas et d'images, à placer sur les fiches
// Tout est enregistré sur le serveur (server/contenu.mjs) et en ligne tout de suite, sans republier le site.

import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { useAccount } from '../auth'
import { SubjectArt, subjectColor } from '../Illustrations'
import { Link, Loading, useGo } from '../Portal'
import { paths } from '../store'
import type { AdminMatiere } from './api'
import { AdminTabs, Badges, CATEGORIE_NAMES, NEW, useAdminIndex, useUndoToast } from './common'
import { Explorer } from './Explorer'
import { MatiereDialog } from './MatiereDialog'
import './admin.css'

const FicheEditor = lazy(() => import('./FicheEditor').then((m) => ({ default: m.FicheEditor })))
const Accounts = lazy(() => import('./Accounts').then((m) => ({ default: m.Accounts })))
const SchemaBank = lazy(() => import('./Schemas').then((m) => ({ default: m.SchemaBank })))

export function AdminPage({ niveau, matiere, chapitre }: { niveau: string | null; matiere: string | null; chapitre: string | null }): ReactNode {
  const auth = useAccount()
  useEffect(() => {
    document.title = 'Sacado · Administration'
  }, [])
  if (auth.status !== 'in') return <Loading error={null} />
  if (!auth.user.admin)
    return (
      <div className="pt-card pt-error">
        <b>Réservé aux administrateurs de Sacado.</b> Ton compte n’a pas ce droit (ou ton adresse e-mail n’est pas encore confirmée).
      </div>
    )
  let page: ReactNode
  if (niveau === 'comptes') page = <Accounts />
  else if (niveau === 'schemas') page = <SchemaBank key={matiere ?? ''} open={matiere} />
  else if (niveau && matiere && chapitre) page = <FicheEditor key={`${niveau}/${matiere}/${chapitre}`} niveau={niveau} matiere={matiere} chapitre={chapitre} />
  else if (niveau && matiere && matiere !== NEW) page = <Explorer key={`${niveau}/${matiere}`} niveau={niveau} matiere={matiere} />
  else page = <Library newIn={niveau && matiere === NEW ? niveau : null} />
  return <Suspense fallback={<Loading error={null} />}>{page}</Suspense>
}

// ------------------------------------------------------------ La bibliothèque

function Library({ newIn }: { newIn: string | null }): ReactNode {
  const { index, error, reload } = useAdminIndex()
  const go = useGo()
  const [dialog, setDialog] = useState<{ niveau: string; m: AdminMatiere | null } | null>(newIn ? { niveau: newIn, m: null } : null)
  const [toast, showToast] = useUndoToast()
  if (!index) return <Loading error={error} />
  return (
    <div className="edit-page">
      <AdminTabs active="bibliotheque" />
      <section className="pt-page-head edit-head">
        <h1>Bibliothèque</h1>
        <p>
          Clique sur une matière pour ranger ses catégories et ses fiches, ou sur le crayon pour la renommer, changer sa couleur et ses icônes. Tout est
          en ligne dès que c’est enregistré.
        </p>
      </section>
      {index.niveaux.map((n) => (
        <section key={n.id} className="edit-level" aria-labelledby={`edit-n-${n.id}`}>
          <div className="edit-level-head">
            <h2 id={`edit-n-${n.id}`}>{n.nom}</h2>
            <button type="button" className="pt-btn edit-small" onClick={() => setDialog({ niveau: n.id, m: null })}>
              <Plus size={15} /> Nouvelle matière
            </button>
          </div>
          {n.matieres.length ? (
            <div className="edit-subjects">
              {n.matieres.map((m) => {
                const count = m.chapitres.filter((c) => !c.supprimee).length
                return (
                  <div key={m.id} className={`edit-subject-wrap ${m.supprimee ? 'gone' : ''}`}>
                    <Link to={paths.admin(n.id, m.id)} className="edit-subject" style={{ background: subjectColor(m) }}>
                      <SubjectArt id={m.id} m={m} size={52} />
                      <span className="edit-subject-text">
                        <b>{m.nom}</b>
                        <span>
                          {count} fiche{count > 1 ? 's' : ''} · {CATEGORIE_NAMES[m.categorie] ?? m.categorie}
                        </span>
                        <span className="edit-badges">
                          <Badges modifiee={m.modifiee} ajoutee={m.ajoutee} supprimee={m.supprimee} />
                        </span>
                      </span>
                    </Link>
                    <button type="button" className="edit-pencil" title={`Modifier ${m.nom}`} aria-label={`Modifier ${m.nom}`} onClick={() => setDialog({ niveau: n.id, m })}>
                      <Pencil size={16} />
                    </button>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="pt-sub">Pas encore de matière.</p>
          )}
        </section>
      ))}
      {dialog && (
        <MatiereDialog
          niveau={dialog.niveau}
          m={dialog.m}
          onClose={() => {
            setDialog(null)
            if (newIn) go(paths.admin())
          }}
          onSaved={(id, created) => {
            setDialog(null)
            if (created) go(paths.admin(dialog.niveau, id))
            else {
              showToast('Matière enregistrée.')
              reload()
            }
          }}
          onDeleted={() => {
            setDialog(null)
            showToast('Matière supprimée.')
            reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}
