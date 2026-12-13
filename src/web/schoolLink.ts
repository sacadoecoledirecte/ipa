// Site et applis mobiles : la connexion à l'école suit le compte Sacado (core/schoolLink.ts), avec la clé
// gardée dans la page et les appels au site (web/schoolLinkKey.ts).

import { createSchoolLink } from '../core/schoolLink'
import { fetchLinked, readLinkKey, sendLinked, writeLinkKey } from './schoolLinkKey'

const link = createSchoolLink({ readKey: readLinkKey, writeKey: writeLinkKey, fetchLinked, sendLinked })

/** Au démarrage du cœur, avant la reconnexion automatique. */
export async function pullSchoolLink(): Promise<void> {
  await link.pull()
}

/** Après le démarrage : chaque changement de la connexion part vers le compte. */
export function watchSchoolLink(): void {
  link.watch()
}
