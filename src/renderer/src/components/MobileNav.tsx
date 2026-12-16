// Navigation façon appli de téléphone : barre du haut, et les 6 espaces en onglets en bas.
// Affichée à la place de la barre latérale sur les petits écrans (voir mobile.css).

import type { ReactNode } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import logo from '../assets/logo.png'
import { useApp } from '../lib/context'
import { api, useNow } from '../lib/hooks'
import { useNav } from '../lib/sections'
import { portalEnabled } from '../portal/site'
import { AppSwitch } from './AppSwitch'
import { syncLabel, useSyncStatus } from './Sidebar'

export function MobileTopBar(): ReactNode {
  const { account, photo, page, navigate, openPalette } = useApp()
  const [sync, runSync] = useSyncStatus()
  useNow(30_000)
  const initials = `${account.prenom.charAt(0)}${account.nom.charAt(0)}`.toUpperCase()
  return (
    <header className="m-topbar">
      {portalEnabled() ? (
        // Site : le même sélecteur que sur les fiches, pour y revenir d'un clic.
        <div className="m-switch-brand">
          <img src={logo} alt="" width={28} height={28} />
          <AppSwitch
            side="ecole"
            school={account.provider === 'pronote' ? 'pronote' : 'ed'}
            ecoleHref={api().readOnly ? '/apercu' : undefined}
            onSame={() => navigate('accueil')}
          />
        </div>
      ) : (
        <button className="m-brand" onClick={() => navigate('accueil')} aria-label="Accueil">
          <img src={logo} alt="" width={28} height={28} />
          <span>Sacado</span>
        </button>
      )}
      <div className="m-top-actions">
        <button className="m-icon-btn" onClick={openPalette} aria-label="Rechercher">
          <Search size={20} />
        </button>
        <button className="m-icon-btn" onClick={runSync} disabled={sync.running} aria-label={syncLabel(sync)} title={syncLabel(sync)}>
          <RefreshCw size={19} className={sync.running ? 'spin' : ''} />
          {sync.lastError && !sync.running && <span className="m-dot-warn" />}
        </button>
        <button
          className={`m-avatar-btn ${page === 'parametres' ? 'active' : ''}`}
          onClick={() => navigate('parametres')}
          aria-label="Paramètres et compte"
        >
          {photo ? <img className="avatar" src={photo} alt="" /> : <span className="avatar">{initials}</span>}
        </button>
      </div>
    </header>
  )
}

export function MobileTabBar(): ReactNode {
  const { navigate } = useApp()
  const { sections, current } = useNav()
  return (
    <nav className={`m-tabbar ${sections.length > 5 ? 'many' : ''}`} aria-label="Espaces">
      {sections.map((s) => {
        const active = current?.id === s.id
        return (
          <button
            key={s.id}
            className={`m-tab ${active ? 'active' : ''}`}
            onClick={() => navigate(s.tabs[0]!.page)}
            aria-current={active ? 'page' : undefined}
            aria-label={s.badge ? `${s.label} (${s.badge})` : s.label}
          >
            <span className="m-tab-icon">
              {s.icon}
              {s.badge ? <span className={`m-badge ${s.accent ? 'accent' : ''}`}>{s.badge > 99 ? '99+' : s.badge}</span> : null}
            </span>
            <span className="m-tab-label">{s.short}</span>
          </button>
        )
      })}
    </nav>
  )
}
