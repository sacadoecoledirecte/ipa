// Aperçu EcoleDirecte (/apercu) quand la copie ne peut pas être lue : pas connecté au compte, aperçu coupé,
// pas encore de copie, mot de passe changé, pas de réseau, navigateur trop ancien. Quand elle se lit, c'est
// l'interface habituelle de l'appli qui l'affiche, en lecture seule (main.tsx, apercuApi.ts).

import { useEffect, useState, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { loadApercu, takeApercuFailure, type ApercuLoad } from './apercu'
import { Spot } from './Illustrations'
import { Link, Loading } from './Portal'
import { paths } from './store'

type Reason = Exclude<ApercuLoad, { ok: true }>['reason']

/** Copie lisible (on vient de se connecter, par exemple) : on recharge pour l'ouvrir dans l'interface de l'appli. */
function open(): void {
  location.assign(paths.apercu)
}

export function ApercuPage(): ReactNode {
  const [reason, setReason] = useState<Reason | null>(() => {
    const f = takeApercuFailure()
    return f && !f.ok ? f.reason : null
  })
  const load = (): void => {
    setReason(null)
    void loadApercu().then((r) => (r.ok ? open() : setReason(r.reason)))
  }
  useEffect(() => {
    document.title = 'Mon EcoleDirecte · Sacado'
    if (!reason) load()
  }, [])

  if (!reason) return <Loading error={null} />
  return <Unavailable reason={reason} onRetry={load} />
}

function Unavailable({ reason, onRetry }: { reason: Reason; onRetry: () => void }): ReactNode {
  const text: Record<Reason, { title: string; body: string }> = {
    off: {
      title: 'L’aperçu EcoleDirecte est désactivé',
      body: 'Active « Voir mes notes sur mes autres appareils » dans ton compte : ton PC ou ton téléphone Android enverra ensuite une copie chiffrée de tes notes, devoirs et emploi du temps après chaque synchro.'
    },
    none: {
      title: 'Pas encore d’aperçu',
      body: 'L’aperçu est activé, mais aucun appareil n’a encore envoyé de copie. Ouvre Sacado sur ton PC (appli Windows ou extension) ou ton téléphone Android, connecté à EcoleDirecte : la copie part à la prochaine synchro (en général moins de 30 minutes).'
    },
    key: {
      title: 'Cet aperçu a été chiffré avec un autre mot de passe',
      body: 'Ton mot de passe Sacado a changé depuis la dernière copie. Reconnecte-toi à Sacado sur ton PC ou ton téléphone Android avec ton nouveau mot de passe : il renverra une copie lisible à sa prochaine synchro.'
    },
    network: { title: 'Pas de connexion', body: 'L’aperçu n’a pas pu être chargé. Vérifie ta connexion à internet, puis réessaie.' },
    browser: {
      title: 'Navigateur trop ancien',
      body: 'Ce navigateur ne sait pas ouvrir l’aperçu. Mets à jour ton iPhone (iOS 16.4 ou plus récent) ou ton navigateur, puis réessaie.'
    },
    login: { title: 'Reconnecte-toi à ton compte', body: 'Connecte-toi à ton compte Sacado sur cet appareil pour voir ton aperçu EcoleDirecte.' }
  }
  const t = text[reason]
  return (
    <section className="pt-card pt-apercu-none">
      <Spot name="notes" />
      <div>
        <h1>{t.title}</h1>
        <p className="pt-sub">{t.body}</p>
        <div className="pt-row">
          {reason === 'network' || reason === 'none' ? (
            <button type="button" className="pt-btn pt-btn-dark" onClick={onRetry}>
              <RefreshCw size={16} /> Réessayer
            </button>
          ) : null}
          {reason === 'login' ? (
            <Link to={paths.connexion(paths.apercu)} className="pt-btn pt-btn-dark">
              Se connecter
            </Link>
          ) : (
            <Link to={paths.compteEcole} className="pt-btn">
              Réglages de l’aperçu
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}
