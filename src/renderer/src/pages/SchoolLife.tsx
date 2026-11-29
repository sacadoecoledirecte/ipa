import { useMemo, type ReactNode } from 'react'
import { Award, Clock3, RefreshCw, ShieldAlert, ShieldCheck, UserX } from 'lucide-react'
import { CacheKeys, type SchoolLifeEvent, type SchoolLifeKind } from '../../../shared/types'
import { Empty, ErrorNote, OfflineNote, PageHeader, Spinner } from '../components/ui'
import { capitalize, longDay } from '../lib/format'
import { api, useResource } from '../lib/hooks'

const KINDS: Record<SchoolLifeKind, { label: string; plural: string; icon: ReactNode; tone: string }> = {
  absence: { label: 'Absence', plural: 'Absences', icon: <UserX size={16} />, tone: 'warn' },
  retard: { label: 'Retard', plural: 'Retards', icon: <Clock3 size={16} />, tone: 'warn' },
  sanction: { label: 'Sanction', plural: 'Sanctions', icon: <ShieldAlert size={16} />, tone: 'danger' },
  encouragement: { label: 'Encouragement', plural: 'Encouragements', icon: <Award size={16} />, tone: 'ok' },
  dispense: { label: 'Dispense', plural: 'Dispenses', icon: <ShieldCheck size={16} />, tone: 'accent' },
  autre: { label: 'Autre', plural: 'Autres', icon: <ShieldCheck size={16} />, tone: 'accent' }
}

export function SchoolLife(): ReactNode {
  const res = useResource(CacheKeys.schoolLife, () => api().data.schoolLife())
  const events = res.data ?? []

  const counts = useMemo(() => {
    const c: Partial<Record<SchoolLifeKind, number>> = {}
    for (const e of events) c[e.kind] = (c[e.kind] ?? 0) + 1
    return c
  }, [events])

  const unjustified = events.filter((e) => (e.kind === 'absence' || e.kind === 'retard') && e.justified === false).length

  return (
    <div className="page-schoollife">
      <PageHeader title="Vie scolaire" subtitle={unjustified ? `${unjustified} à justifier` : undefined}>
        <OfflineNote error={res.offline ? res.error : null} updatedAt={res.updatedAt} />
        <button className="btn btn-icon" onClick={() => void res.reload()} title="Actualiser" disabled={res.loading}>
          <RefreshCw size={16} className={res.loading ? 'spin' : ''} />
        </button>
      </PageHeader>

      {res.error && !res.data && <ErrorNote error={res.error} onRetry={() => void res.reload()} />}
      {!res.data && res.loading && (
        <div className="page-loading">
          <Spinner size={22} />
        </div>
      )}

      {res.data && (
        <div className="stats">
          {(['absence', 'retard', 'sanction', 'encouragement'] as SchoolLifeKind[]).map((k) => (
            <div key={k} className={`stat stat-${KINDS[k].tone}`}>
              <div className="stat-label">
                {KINDS[k].icon} {KINDS[k].plural}
              </div>
              <div className="stat-value">{counts[k] ?? 0}</div>
            </div>
          ))}
        </div>
      )}

      {res.data && events.length === 0 && (
        <Empty icon={<ShieldCheck size={26} />} title="Rien à signaler" />
      )}

      {events.length > 0 && (
        <div className="sl-list">
          {events.map((e) => (
            <EventRow key={e.id} e={e} />
          ))}
        </div>
      )}
    </div>
  )
}

function EventRow({ e }: { e: SchoolLifeEvent }): ReactNode {
  const k = KINDS[e.kind]
  return (
    <div className={`sl-row tone-${k.tone}`}>
      <span className="sl-icon">{k.icon}</span>
      <div className="sl-main">
        <div className="sl-title">
          {k.label}
          {e.label && e.label.toLowerCase() !== k.label.toLowerCase() && <span className="sl-label"> · {e.label}</span>}
        </div>
        <div className="sl-when">{e.when ? capitalize(e.when) : e.date ? capitalize(longDay(e.date)) : ''}</div>
        {(e.reason || e.comment) && <div className="sl-reason">{[e.reason, e.comment].filter(Boolean).join(' — ')}</div>}
      </div>
      {e.justified !== null && (e.kind === 'absence' || e.kind === 'retard') && (
        <span className={`pill ${e.justified ? 'pill-ok' : 'pill-warn'}`}>{e.justified ? 'Justifié' : 'À justifier'}</span>
      )}
    </div>
  )
}
