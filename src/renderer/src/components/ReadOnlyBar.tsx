// Aperçu EcoleDirecte (/apercu) : en haut de chaque page, ce qu'on regarde est une copie, en lecture seule,
// avec sa date et l'appareil qui l'a envoyée. Plus de 3 jours : on le signale.

import { useEffect, useState, type ReactNode } from 'react'
import { Lock, TriangleAlert } from 'lucide-react'
import { APERCU_OLD_MS } from '../../../shared/apercu'
import { fmtAgo } from '../lib/format'
import { api, useNow } from '../lib/hooks'

export function ReadOnlyBar(): ReactNode {
  const ro = api().readOnly
  const [, redraw] = useState(0)
  useNow(60_000)
  // « Synchroniser » relit la copie : sa date peut changer.
  useEffect(() => api().on('sync-updated', () => redraw((n) => n + 1)), [])
  if (!ro) return null
  const old = Date.now() - ro.at > APERCU_OLD_MS
  return (
    <div className={`ro-bar ${old ? 'old' : ''}`} role="status">
      <div className="ro-bar-inner">
        {old ? <TriangleAlert size={16} /> : <Lock size={15} />}
        <p>
          <strong>Lecture seule</strong>
          <span>
            {old
              ? `Copie ${fmtAgo(ro.at).replace(/^le /, 'du ')}, vieille de plus de 3 jours : ouvre Sacado sur ${ro.from} pour la mettre à jour.`
              : `Mis à jour ${fmtAgo(ro.at)} depuis ${ro.from}.`}
          </span>
        </p>
        <a href="/compte/ecole">Réglages</a>
      </div>
    </div>
  )
}
