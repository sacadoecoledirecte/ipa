import { useEffect, useState, type ReactNode } from 'react'
import { PictureInPicture2, RefreshCw, Search, Settings as SettingsIcon } from 'lucide-react'
import { portalEnabled } from '../portal/site'
import { AppSwitch } from './AppSwitch'
import type { SyncStatus } from '../../../shared/types'
import logo from '../assets/logo.png'
import { useApp } from '../lib/context'
import { fmtAgo } from '../lib/format'
import { api, useNow } from '../lib/hooks'
import { useNav } from '../lib/sections'

export function useSyncStatus(): [SyncStatus, () => void] {
  const [sync, setSync] = useState<SyncStatus>({ running: false })
  useEffect(() => {
    void api().sync.status().then(setSync)
    return api().on('sync-updated', setSync)
  }, [])
  const run = (): void => {
    setSync((s) => ({ ...s, running: true }))
    void api().sync.now().then(setSync)
  }
  return [sync, run]
}

export function syncLabel(sync: SyncStatus): string {
  return sync.running ? 'Synchronisation…' : sync.lastError ? 'Synchro en échec' : `Synchro ${fmtAgo(sync.lastSync)}`
}

/** Barre latérale (ordinateur, tablette) : les 5 espaces, puis la synchro, les paramètres et le compte. */
export function Sidebar(): ReactNode {
  const { account, photo, page, navigate, openPalette, settings } = useApp()
  const { sections, current } = useNav()
  const [sync, runSync] = useSyncStatus()
  useNow(30_000) // rafraîchit « il y a X min »

  const initials = `${account.prenom.charAt(0)}${account.nom.charAt(0)}`.toUpperCase()
  const desktop = api().platform === 'desktop'

  return (
    <aside className="sidebar">
      <div className="brand drag">
        <img src={logo} alt="" width={26} height={26} />
        <span>Sacado</span>
      </div>

      {/* Site : retour aux fiches de révision (portail) d'un clic, au même endroit que de l'autre côté. */}
      {portalEnabled() && <AppSwitch
            side="ecole"
            school={account.provider === 'pronote' ? 'pronote' : 'ed'}
            ecoleHref={api().readOnly ? '/apercu' : undefined}
            onSame={() => navigate('accueil')}
          />}

      <button className="search-trigger" onClick={openPalette}>
        <Search size={15} />
        <span>Rechercher…</span>
        <kbd>Ctrl K</kbd>
      </button>

      <nav className="nav" aria-label="Espaces">
        {sections.map((s) => (
          <button
            key={s.id}
            className={`nav-item ${current?.id === s.id ? 'active' : ''}`}
            onClick={() => navigate(s.tabs[0]!.page)}
            aria-current={current?.id === s.id ? 'page' : undefined}
          >
            {s.icon}
            <span className="nav-label">{s.label}</span>
            {s.badge ? <span className={`nav-badge ${s.accent ? 'accent' : ''}`}>{s.badge}</span> : null}
          </button>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <button
          className="sync-status"
          onClick={runSync}
          disabled={sync.running}
          title={sync.lastError ? `Dernière erreur : ${sync.lastError}` : 'Synchroniser maintenant'}
        >
          <RefreshCw size={14} className={sync.running ? 'spin' : ''} />
          <span>{syncLabel(sync)}</span>
          {sync.lastError && !sync.running && <span className="dot-warn" />}
        </button>

        {desktop && (
          <button
            className={`sync-status ${settings?.mini.visible ? 'on' : ''}`}
            onClick={() => void api().app.toggleMini()}
            title="Petite fenêtre toujours visible avec le prochain cours"
          >
            <PictureInPicture2 size={14} />
            <span>{settings?.mini.visible ? 'Masquer la mini-fenêtre' : 'Mini-fenêtre'}</span>
          </button>
        )}

        <button
          className={`account account-btn ${page === 'parametres' ? 'active' : ''}`}
          onClick={() => navigate('parametres')}
          title="Paramètres et compte"
        >
          {photo ? <img className="avatar" src={photo} alt="" /> : <div className="avatar">{initials}</div>}
          <div className="account-text">
            <div className="account-name">
              {account.prenom} {account.nom}
            </div>
            <div className="account-sub">{account.classe || account.etablissement}</div>
          </div>
          <SettingsIcon size={17} className="account-gear" />
        </button>
      </div>
    </aside>
  )
}

/** Onglets d'un espace qui regroupe plusieurs pages (Devoirs : à faire · site du prof · réviser). */
export function SectionTabs(): ReactNode {
  const { page, navigate } = useApp()
  const { current } = useNav()
  if (!current || current.tabs.length < 2) return null
  return (
    <nav className="section-tabs" aria-label={current.label}>
      <div className="section-tabs-inner" role="tablist">
        {current.tabs.map((t) => (
          <button
            key={t.page}
            role="tab"
            aria-selected={page === t.page}
            className={`section-tab ${page === t.page ? 'active' : ''}`}
            onClick={() => page !== t.page && navigate(t.page)}
          >
            {t.icon}
            {t.short && t.short !== t.label ? (
              <>
                <span className="tab-long">{t.label}</span>
                <span className="tab-short">{t.short}</span>
              </>
            ) : (
              <span>{t.label}</span>
            )}
            {t.badge ? <span className="section-tab-badge">{t.badge > 99 ? '99+' : t.badge}</span> : null}
          </button>
        ))}
      </div>
    </nav>
  )
}
