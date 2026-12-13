// Site web : propose l'appli qui correspond à l'appareil (Windows, Android) ou, sur iPhone, l'ajout à
// l'écran d'accueil. Fermé avec la croix, il revient à la prochaine ouverture du site.

import { useState, type ReactNode } from 'react'
import { Download, Monitor, PlusSquare, Share, Smartphone, X } from 'lucide-react'

/** Liens de téléchargement (Dropbox). À mettre à jour quand une nouvelle version est publiée. */
export const DOWNLOADS = {
  windows:
    'https://www.dropbox.com/scl/fi/wko4460fqbjympkzxhq7m/Sacado-Setup-0.10.0.exe?rlkey=vdjvgle9g631iyw3o0ae2a2dq&st=4xs3kn3u&dl=1',
  android:
    'https://www.dropbox.com/scl/fi/nvzfludqnnkse9axp0mlh/Sacado-0.10.0.apk?rlkey=tmp3jxpbtswqwnsflx559hsou&st=cam351r0&dl=1',
  /**
   * Appli iPhone (.ipa non signé, à installer avec AltStore ou SideStore) : dernière Release du dépôt GitHub,
   * publiée par .github/workflows/ios.yml. Lien fixe, toujours la dernière version.
   */
  ios: 'https://github.com/sacadoecoledirecte/ipa/releases/latest/download/Sacado.ipa',
  /** Extension pour Chrome et Edge, sur le Chrome Web Store (installation en un clic). */
  extension: 'https://chromewebstore.google.com/detail/sacado-%E2%80%93-connexion-ecoled/eccjgphjbomnpemimkfbccmicmngigae',
  /** La même extension en fichier (Firefox, ou installation à la main), copiée dans le site par « npm run extension ». */
  extensionZip: '/telechargements/Sacado-extension.zip'
}

/** Page d'aide : installer l'extension (ordinateur) ou l'appli (Android, iPhone). */
export const INSTALL_PAGE = '/installer'

export type Device = 'windows' | 'android' | 'ios' | null

export function detectDevice(): Device {
  // En développement : ?appareil=ios pour voir le bandeau d'un autre appareil.
  const forced = import.meta.env.DEV ? new URLSearchParams(location.search).get('appareil') : null
  if (forced === 'windows' || forced === 'android' || forced === 'ios') return forced
  const ua = navigator.userAgent
  // iPad récent : se présente comme un Mac, mais avec un écran tactile.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  if (/Windows/i.test(ua)) return 'windows'
  return null
}

/** Déjà ajouté à l'écran d'accueil (ouvert comme une appli) : inutile de le reproposer sur iPhone. */
function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/**
 * aboveTabs : fixé en bas de l'écran, au-dessus des onglets du téléphone.
 * inline : dans le flux de la page (écran de connexion), pour ne jamais recouvrir un bouton.
 */
export function InstallBanner({ aboveTabs = false, inline = false }: { aboveTabs?: boolean; inline?: boolean }): ReactNode {
  const [device] = useState(detectDevice)
  const [closed, setClosed] = useState(false)
  if (closed || !device || (device === 'ios' && isStandalone())) return null

  return (
    <aside
      className={`install-banner ${aboveTabs ? 'above-tabs' : ''} ${inline ? 'inline' : ''}`}
      role={inline ? 'complementary' : 'dialog'}
      aria-label="Installer Sacado"
    >
      <button className="icon-btn install-close" onClick={() => setClosed(true)} aria-label="Fermer">
        <X size={17} />
      </button>
      <div className="install-icon">{device === 'windows' ? <Monitor size={20} /> : <Smartphone size={20} />}</div>
      <div className="install-body">
        {device === 'windows' && (
          <>
            <strong>Sacado pour Windows</strong>
            <p>Les alertes même navigateur fermé, l’IA gratuite sur ton PC et la mini-fenêtre « prochain cours ».</p>
            <a className="btn btn-primary btn-small" href={DOWNLOADS.windows} rel="noopener">
              <Download size={14} /> Télécharger pour Windows
            </a>
            <p className="install-note">
              Si Windows affiche « Windows a protégé votre ordinateur » : Informations complémentaires → Exécuter quand même.
            </p>
          </>
        )}
        {device === 'android' && (
          <>
            <strong>L’appli Android</strong>
            <p>Plus rapide, avec les alertes sur ton téléphone.</p>
            <a className="btn btn-primary btn-small" href={DOWNLOADS.android} rel="noopener">
              <Download size={14} /> Télécharger l’appli (APK)
            </a>
            <p className="install-note">Ouvre le fichier téléchargé et autorise « Installer des applis inconnues ».</p>
          </>
        )}
        {device === 'ios' && (
          <>
            <strong>L’appli Sacado pour iPhone</strong>
            <p>Gratuite, avec AltStore ou SideStore. Elle ouvre ton EcoleDirecte directement depuis ton téléphone.</p>
            <a className="btn btn-primary btn-small" href={`${INSTALL_PAGE}#iphone`}>
              <Smartphone size={14} /> Comment l’installer
            </a>
            <p className="install-note">
              Pour Pronote seulement, tu peux aussi toucher <Share size={12} /> Partager → <PlusSquare size={12} /> Sur l’écran d’accueil.
            </p>
          </>
        )}
      </div>
    </aside>
  )
}
