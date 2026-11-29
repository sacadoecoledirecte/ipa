// Sacado Cloud dans les Paramètres : activé par défaut, désactivable (déconseillé), pseudo, effacement.

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Cloud, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import type { LibraryStatus } from '../../../shared/types'
import { useApp } from '../lib/context'
import { errorMessage, fmtAgo } from '../lib/format'
import { api } from '../lib/hooks'
import { providerName } from '../lib/provider'
import { useToast } from './Toasts'
import { Card, Spinner, Toggle } from './ui'

export function useLibrary(): [LibraryStatus | null, (s: LibraryStatus) => void, () => void] {
  const [status, setStatus] = useState<LibraryStatus | null>(null)
  const refresh = useCallback(() => void api().library.status().then(setStatus).catch(() => undefined), [])
  useEffect(() => {
    refresh()
    return api().on('data-changed', () => refresh())
  }, [refresh])
  return [status, setStatus, refresh]
}

/** Résumé pour la liste des Paramètres. */
export function librarySummary(s: LibraryStatus | null): string {
  if (!s) return ''
  if (!s.enabled) return s.optedOut ? 'Désactivé' : 'Activation…'
  if (s.error) return 'Dernière synchro échouée'
  return s.lastSync ? `Synchro ${fmtAgo(s.lastSync)}` : 'Activé'
}

/** Rubrique « Sacado Cloud » des Paramètres. */
export function CloudLibraryPanel({ status, onStatus }: { status: LibraryStatus | null; onStatus: (s: LibraryStatus) => void }): ReactNode {
  const { account } = useApp()
  const toast = useToast()
  const [busy, setBusy] = useState<'enable' | 'disable' | 'sync' | 'erase' | null>(null)

  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<LibraryStatus>, ok?: string): Promise<void> => {
    setBusy(what)
    try {
      const s = await fn()
      onStatus(s)
      if (s.error) toast(s.error, 'error')
      else if (ok) toast(ok, 'success')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  if (!status) {
    return (
      <div className="card-loading">
        <Spinner />
      </div>
    )
  }

  const on = status.enabled || !status.optedOut
  return (
    <>
      <Card>
        <div className="settings-list">
          <Toggle
            label="Sacado Cloud"
            hint="Révisions, tâches perso et onglet Cloud sur tous tes appareils."
            checked={on}
            disabled={!!busy}
            onChange={(v) => {
              if (v) void run('enable', () => api().library.enable(), 'Sacado Cloud est activé')
              else if (
                confirm(
                  'Désactiver Sacado Cloud sur cet appareil ?\n\nPas conseillé : tes révisions et tâches perso ne seront plus sauvegardées, et l’onglet Cloud ne sera plus disponible ici.'
                )
              )
                void run('disable', () => api().library.disable(), 'Sacado Cloud est désactivé sur cet appareil')
            }}
          />
          {busy === 'enable' && (
            <div className="cloud-busy">
              <Spinner size={14} /> Vérification de ton compte…
            </div>
          )}
          {status.enabled && (
            <div className="cloud-state">
              <Cloud size={18} />
              <div>
                <strong>{librarySummary(status)}</strong>
                {status.error && <div className="form-error">{status.error}</div>}
              </div>
              <button className="btn btn-small" onClick={() => void run('sync', () => api().library.sync())} disabled={!!busy}>
                {busy === 'sync' ? <Spinner size={14} /> : <RefreshCw size={14} />} Synchroniser
              </button>
            </div>
          )}
          {!status.enabled && !status.optedOut && status.error && <div className="form-error">{status.error}</div>}
        </div>
      </Card>

      {status.enabled && <PseudoCard />}

      <Card title="Confidentialité" icon={<ShieldCheck size={17} />}>
        <ul className="cloud-facts">
          <li>
            Pas de compte à créer : {providerName(account)} confirme une fois que c’est bien toi. Le serveur ne garde ni ton identifiant, ni ton mot de
            passe, ni ton nom.
          </li>
          <li>Restent sur l’appareil : discussions avec l’IA, notes, messages.</li>
          <li>Effacé après 6 mois sans connexion, ou quand tu le demandes.</li>
        </ul>
        {status.enabled && (
          <button
            className="btn btn-danger"
            disabled={!!busy}
            onClick={() => {
              if (confirm('Effacer tout ce qui est sur Sacado Cloud (révisions, tâches, dossiers et fichiers) ? Ce qui est sur tes appareils reste. C’est définitif.')) {
                void run('erase', () => api().library.erase(), 'Tes données ont été effacées de Sacado Cloud.')
              }
            }}
          >
            {busy === 'erase' ? <Spinner size={14} /> : <Trash2 size={15} />} Effacer mes données du cloud
          </button>
        )}
      </Card>
    </>
  )
}

/** Nom affiché aux autres dans les dossiers partagés (prénom par défaut). */
function PseudoCard(): ReactNode {
  const toast = useToast()
  const [pseudo, setPseudo] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api()
      .drive.list()
      .then((l) => {
        setPseudo(l.pseudo ?? '')
        setValue(l.pseudo ?? '')
      })
      .catch(() => setPseudo(''))
  }, [])
  if (pseudo === null) return null
  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    try {
      const p = await api().drive.setPseudo(value)
      setPseudo(p)
      setValue(p)
      toast('Pseudo enregistré', 'success')
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card title="Ton nom dans les dossiers partagés">
      <form className="share-row" onSubmit={(e) => void save(e)}>
        <input className="text-input" value={value} onChange={(e) => setValue(e.target.value)} maxLength={24} placeholder="Pseudo" />
        <button className="btn" disabled={busy || !value.trim() || value.trim() === pseudo}>
          {busy && <Spinner size={14} />} Enregistrer
        </button>
      </form>
    </Card>
  )
}
