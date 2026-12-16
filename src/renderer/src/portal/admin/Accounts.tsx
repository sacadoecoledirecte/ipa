// Page /admin/comptes : tous les comptes Sacado, avec une recherche. Rendre un compte administrateur (ou plus),
// ou le supprimer avec tout ce qui va avec (définitif). Les adresses de la configuration du site (ADMIN_EMAILS)
// restent toujours administratrices et ne se suppriment pas d'ici ; on ne peut ni se supprimer ni changer son rôle.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { BadgeCheck, MailWarning, Search, ShieldCheck, ShieldOff, Trash2, UserRound } from 'lucide-react'
import { NIVEAUX } from '../../../../shared/library'
import { Loading } from '../Portal'
import { adminApi, type Compte } from './api'
import { AdminTabs, errorText, useUndoToast } from './common'

const day = (t: number): string => (t ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

function ago(t: number): string {
  if (!t) return 'jamais'
  const d = Math.floor((Date.now() - t) / 86_400_000)
  if (d <= 0) return 'aujourd’hui'
  if (d === 1) return 'hier'
  if (d < 31) return `il y a ${d} jours`
  return day(t)
}

type Filtre = 'tous' | 'admins' | 'a-confirmer'

export function Accounts(): ReactNode {
  const [list, setList] = useState<Compte[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [filtre, setFiltre] = useState<Filtre>('tous')
  const [busy, setBusy] = useState<string | null>(null)
  const [toast, showToast] = useUndoToast()

  const load = (): void => {
    adminApi
      .comptes()
      .then((r) => setList(r.comptes))
      .catch((e: unknown) => setError(errorText(e)))
  }
  useEffect(load, [])

  const shown = useMemo(() => {
    const words = q
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/\s+/)
      .filter(Boolean)
    return (list ?? []).filter((c) => {
      if (filtre === 'admins' && !c.admin) return false
      if (filtre === 'a-confirmer' && c.verifie) return false
      const hay = `${c.prenom} ${c.email} ${c.niveau} ${NIVEAUX.find((n) => n.id === c.niveau)?.nom ?? ''}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
      return words.every((w) => hay.includes(w))
    })
  }, [list, q, filtre])

  if (!list) return <Loading error={error} />

  const setAdmin = async (c: Compte, admin: boolean): Promise<void> => {
    setBusy(c.id)
    try {
      await adminApi.setAdmin(c.id, admin)
      setList((l) => l?.map((x) => (x.id === c.id ? { ...x, admin: admin ? 'compte' : null } : x)) ?? null)
      showToast(admin ? `${c.prenom || c.email} est administrateur.` : `${c.prenom || c.email} n’est plus administrateur.`, async () => {
        await adminApi.setAdmin(c.id, !admin)
        setList((l) => l?.map((x) => (x.id === c.id ? { ...x, admin: admin ? null : 'compte' } : x)) ?? null)
      })
    } catch (e) {
      showToast(errorText(e), undefined, true)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (c: Compte): Promise<void> => {
    if (!confirm(`Supprimer le compte ${c.email}${c.prenom ? ` (${c.prenom})` : ''} ?\n\nSa progression, sa méthode, son école reliée et ses sessions sont effacées. C’est définitif : on ne peut pas l’annuler.`)) return
    setBusy(c.id)
    try {
      await adminApi.deleteCompte(c.id)
      setList((l) => l?.filter((x) => x.id !== c.id) ?? null)
      showToast(`Compte ${c.email} supprimé.`)
    } catch (e) {
      showToast(errorText(e), undefined, true)
    } finally {
      setBusy(null)
    }
  }

  const admins = list.filter((c) => c.admin).length
  const pending = list.filter((c) => !c.verifie).length

  return (
    <div className="edit-page">
      <AdminTabs active="comptes" />
      <section className="pt-page-head edit-head">
        <h1>Comptes</h1>
        <p>
          {list.length} compte{list.length > 1 ? 's' : ''} · {admins} administrateur{admins > 1 ? 's' : ''} · {pending} adresse{pending > 1 ? 's' : ''} à confirmer. Les
          adresses de la configuration du site restent toujours administratrices.
        </p>
      </section>

      <div className="edit-accounts-bar">
        <label className="edit-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un prénom, une adresse, une classe…" aria-label="Chercher un compte" />
        </label>
        <div className="pt-chips" role="group" aria-label="Filtrer">
          {(
            [
              ['tous', 'Tous'],
              ['admins', 'Administrateurs'],
              ['a-confirmer', 'À confirmer']
            ] as const
          ).map(([f, name]) => (
            <button key={f} type="button" className={`pt-chip ${filtre === f ? 'active' : ''}`} aria-pressed={filtre === f} onClick={() => setFiltre(f)}>
              {name}
            </button>
          ))}
        </div>
      </div>

      <div className="edit-accounts" role="table" aria-label="Comptes Sacado">
        <div className="edit-account head" role="row">
          <span role="columnheader">Élève</span>
          <span role="columnheader">Classe</span>
          <span role="columnheader">Créé le</span>
          <span role="columnheader">Vu</span>
          <span role="columnheader">Rôle</span>
          <span role="columnheader" className="edit-sr">
            Actions
          </span>
        </div>
        {shown.map((c) => {
          const fixe = c.admin === 'site' || c.admin === 'site-a-confirmer'
          return (
            <div key={c.id} className={`edit-account ${c.moi ? 'me' : ''}`} role="row">
              <span role="cell" className="edit-account-who">
                <span className="edit-avatar" aria-hidden="true">
                  {(c.prenom || c.email).charAt(0).toUpperCase()}
                </span>
                <span>
                  <b>
                    {c.prenom || <em>Sans prénom</em>}
                    {c.moi && <span className="edit-badge add">Toi</span>}
                  </b>
                  <span className="edit-account-mail">
                    {c.email}{' '}
                    {c.verifie ? (
                      <BadgeCheck size={14} className="ok" aria-label="Adresse confirmée" />
                    ) : (
                      <MailWarning size={14} className="warn" aria-label="Adresse pas encore confirmée" />
                    )}
                  </span>
                </span>
              </span>
              <span role="cell">{NIVEAUX.find((n) => n.id === c.niveau)?.nom ?? (c.niveau || '—')}</span>
              <span role="cell">{day(c.creeLe)}</span>
              <span role="cell">{ago(c.vuLe)}</span>
              <span role="cell">
                {c.admin === 'site' ? (
                  <span className="edit-role site" title="Adresse de la configuration du site (ADMIN_EMAILS)">
                    <ShieldCheck size={14} /> Admin (site)
                  </span>
                ) : c.admin === 'site-a-confirmer' ? (
                  <span className="edit-role pending" title="Admin dès que l’adresse sera confirmée">
                    <ShieldCheck size={14} /> Admin après confirmation
                  </span>
                ) : c.admin === 'compte' ? (
                  <span className="edit-role">
                    <ShieldCheck size={14} /> Admin
                  </span>
                ) : (
                  <span className="edit-role none">
                    <UserRound size={14} /> Élève
                  </span>
                )}
              </span>
              <span role="cell" className="edit-row-actions always">
                {!fixe && !c.moi && (
                  <button type="button" className="pt-btn edit-small" disabled={busy === c.id} onClick={() => void setAdmin(c, c.admin !== 'compte')}>
                    {c.admin === 'compte' ? <ShieldOff size={14} /> : <ShieldCheck size={14} />}
                    {c.admin === 'compte' ? 'Retirer admin' : 'Rendre admin'}
                  </button>
                )}
                {!fixe && !c.moi && (
                  <button
                    type="button"
                    className="edit-icon danger"
                    disabled={busy === c.id || c.admin === 'compte'}
                    title={c.admin === 'compte' ? 'Retire-lui d’abord le rôle d’administrateur' : 'Supprimer le compte'}
                    aria-label={`Supprimer le compte ${c.email}`}
                    onClick={() => void remove(c)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </span>
            </div>
          )
        })}
        {!shown.length && <p className="pt-sub edit-empty">Aucun compte ne correspond.</p>}
      </div>
      {toast}
    </div>
  )
}
