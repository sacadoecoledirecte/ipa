// La connexion EcoleDirecte / Pronote suit le compte Sacado d'un appareil à l'autre (chiffrée, core/linkCrypto.ts).
// - au démarrage (avant la reconnexion automatique) : si le serveur a une version plus récente, on la prend ;
//   s'il n'a rien mais que cet appareil est relié (relié avant de se connecter au compte), on l'envoie ;
// - à chaque changement (connexion, nouveau jeton Pronote, déconnexion) : on envoie la nouvelle version,
//   ou on délie l'école du compte si elle n'est plus utilisable (déconnexion).
// Rien ne se passe sans clé (élève pas connecté à son compte Sacado sur cet appareil).
// Le stockage de la clé et les appels au serveur dépendent de la plateforme : site et applis mobiles
// (web/schoolLink.ts), appli Windows (main/schoolLink.ts).

import { seal, unseal, type LinkKey } from './linkCrypto'
import { secrets, type Secrets } from './store'

export interface SchoolLinkIO {
  readKey(): LinkKey | null
  writeKey(v: LinkKey | null): void
  /** Ce que le serveur garde ; 'out' : plus connecté au compte ; null : pas de réponse. */
  fetchLinked(timeoutMs?: number): Promise<{ body: string | null; updatedAt: number } | 'out' | null>
  /** Envoie (ou délie avec null) ; la date du serveur, ou null en cas d'échec. */
  sendLinked(body: string | null): Promise<number | null>
}

/** La connexion permet-elle de se reconnecter sans rien retaper ? */
function usable(s: Secrets | null): boolean {
  if (!s) return false
  if (s.provider === 'pronote') return !!s.pronote?.token || !!s.pronote?.demo
  return !!s.username && !!s.password
}

export function createSchoolLink(io: SchoolLinkIO): { pull(): Promise<boolean>; watch(): void } {
  let applying = false
  let timer: ReturnType<typeof setTimeout> | null = null

  async function push(): Promise<void> {
    const link = io.readKey()
    if (!link) return
    const s = secrets.read()
    const at = await io.sendLinked(usable(s) ? await seal(link.k, s) : null)
    if (at !== null) io.writeKey({ ...link, at })
  }

  /** Vrai si une connexion venue du compte a été prise. */
  async function pull(): Promise<boolean> {
    const link = io.readKey()
    if (!link) return false
    const r = await io.fetchLinked(4000)
    if (r === 'out') {
      io.writeKey(null)
      return false
    }
    if (!r) return false
    if (!r.body) {
      if (usable(secrets.read())) await push()
      return false
    }
    if (r.updatedAt <= link.at) return false
    const remote = await unseal<Secrets>(link.k, r.body)
    if (!remote) return false
    applying = true
    try {
      secrets.write(remote)
    } finally {
      applying = false
    }
    io.writeKey({ ...link, at: r.updatedAt })
    return true
  }

  function watch(): void {
    secrets.onChange(() => {
      if (applying || !io.readKey()) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void push(), 1500)
    })
  }

  return { pull, watch }
}
