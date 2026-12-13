// Page « Installer Sacado » du site (ed-sacado.com/installer), ouverte sans être connecté.
//
// Depuis novembre 2026, EcoleDirecte refuse les connexions qui passent par le serveur du site : il faut
// que la connexion parte de l'appareil de l'élève. D'où :
//  - ordinateur : l'extension Sacado pour le navigateur (le site reste le même) ou l'appli Windows ;
//  - Android : l'appli (APK), ou Firefox + l'extension ;
//  - iPhone : l'appli, installée avec AltStore ou SideStore (identifiant Apple gratuit).

import { useState, type ReactNode } from 'react'
import { ArrowLeft, Check, Download, Monitor, Puzzle, Smartphone } from 'lucide-react'
import logo from '../assets/logo.png'
import { detectDevice, DOWNLOADS } from '../components/InstallBanner'

function extensionVersion(): string | null {
  return document.documentElement.dataset.sacadoExtension || null
}

export function InstallPage(): ReactNode {
  const [device] = useState(detectDevice)
  const ext = extensionVersion()

  return (
    <div className="install-page">
      <header className="install-head">
        <img src={logo} alt="" width={48} height={48} />
        <div>
          <h1>Installer Sacado</h1>
          <p>
            EcoleDirecte n’accepte plus les connexions qui passent par le serveur du site. L’extension et les applis se connectent directement
            depuis ton appareil, comme le site officiel. Pronote, lui, marche sur le site sans rien installer.
          </p>
        </div>
      </header>

      <section id="extension" className={`install-card ${device === 'windows' || device === null ? 'current' : ''}`}>
        <h2>
          <Puzzle size={18} /> Sur ordinateur : l’extension
        </h2>
        {ext ? (
          <p className="install-ok">
            <Check size={15} /> L’extension Sacado est installée sur ce navigateur (version {ext}).{' '}
            <a href="/">Retour à Sacado</a>
          </p>
        ) : (
          <p>Pour Chrome, Edge et Firefox. Elle permet seulement au site Sacado de joindre EcoleDirecte depuis ton navigateur.</p>
        )}
        <h3>Chrome ou Edge</h3>
        <ol className="install-steps">
          <li>
            <a className="btn btn-small btn-primary" href={DOWNLOADS.extension} target="_blank" rel="noopener">
              <Puzzle size={14} /> Ajouter Sacado depuis le Chrome Web Store
            </a>
          </li>
          <li>
            Clique sur <b>Ajouter à Chrome</b>. Dans Edge, accepte d’abord <b>Autoriser les extensions provenant d’autres stores</b>.
          </li>
          <li>Reviens sur ed-sacado.com et actualise la page.</li>
        </ol>
        <p className="install-note">
          Pas d’accès au Chrome Web Store (ordinateur du lycée) ?{' '}
          <a href={DOWNLOADS.extensionZip} download>
            Télécharge le fichier .zip
          </a>
          , décompresse-le, puis dans <code>chrome://extensions</code> active le Mode développeur et clique sur « Charger l’extension non empaquetée ».
        </p>
        <h3>Firefox</h3>
        <p className="install-note">Bientôt sur addons.mozilla.org.</p>
        <p className="install-alt">
          <Monitor size={15} /> Tu préfères une vraie appli ?{' '}
          <a href={DOWNLOADS.windows} rel="noopener">
            Sacado pour Windows
          </a>
          .
        </p>
      </section>

      <section id="android" className={`install-card ${device === 'android' ? 'current' : ''}`}>
        <h2>
          <Smartphone size={18} /> Android
        </h2>
        <ol className="install-steps">
          <li>
            <a className="btn btn-small btn-primary" href={DOWNLOADS.android} rel="noopener">
              <Download size={14} /> Télécharger l’appli (APK)
            </a>
          </li>
          <li>Ouvre le fichier téléchargé et autorise « Installer des applis inconnues ».</li>
        </ol>
        <p className="install-note">Ou, dans Firefox pour Android, l’extension Sacado (bientôt sur addons.mozilla.org).</p>
      </section>

      <section id="iphone" className={`install-card ${device === 'ios' ? 'current' : ''}`}>
        <h2>
          <Smartphone size={18} /> iPhone
        </h2>
        <p>
          Apple ne permet pas d’installer une appli hors de l’App Store sans passer par un outil comme <b>AltStore</b> ou <b>SideStore</b>. Ils
          utilisent ton identifiant Apple (gratuit) pour installer Sacado sur ton iPhone.
        </p>
        <ol className="install-steps">
          <li>
            Installe <a href="https://altstore.io" rel="noopener">AltStore</a> (il faut un PC ou un Mac allumé sur le même Wi-Fi) ou{' '}
            <a href="https://sidestore.io" rel="noopener">SideStore</a> (sans ordinateur une fois installé). Suis leur guide : il faut un
            ordinateur la première fois.
          </li>
          <li>
            Sur l’iPhone, active le <b>mode développeur</b> : Réglages → Confidentialité et sécurité → Mode développeur.
          </li>
          <li>
            {DOWNLOADS.ios ? (
              <a className="btn btn-small btn-primary" href={DOWNLOADS.ios} rel="noopener">
                <Download size={14} /> Télécharger Sacado (.ipa)
              </a>
            ) : (
              <span>
                Télécharge Sacado (.ipa) : <b>bientôt disponible</b>.
              </span>
            )}
          </li>
          <li>
            Dans AltStore ou SideStore : onglet <b>Mes applis</b> → <b>+</b> → choisis le fichier Sacado.
          </li>
        </ol>
        <p className="install-note">
          Avec un identifiant Apple gratuit, l’appli doit être renouvelée tous les 7 jours : AltStore le fait tout seul quand ton ordinateur est
          allumé sur le même Wi-Fi, SideStore depuis l’iPhone. Trois applis au maximum peuvent être installées ainsi.
        </p>
      </section>

      <p className="install-back">
        <a href="/">
          <ArrowLeft size={14} /> Retour à Sacado
        </a>
      </p>
    </div>
  )
}
