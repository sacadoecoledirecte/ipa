// Appli mobile (Android) : la version web de Sacado (dist-web) dans une WebView, avec des
// requêtes natives vers EcoleDirecte (pas besoin du relais). Voir scripts/build-apk.mjs.

import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'fr.sacado.app',
  appName: 'Sacado',
  webDir: 'dist-web',
  android: {
    allowMixedContent: false,
    backgroundColor: '#14120f'
  },
  // iPhone : fabriqué sur un Mac de GitHub (.github/workflows/ios.yml), installé avec AltStore ou SideStore.
  // Les marges (encoche, barre du bas) sont gérées en CSS (viewport-fit=cover), comme sur Android.
  ios: {
    backgroundColor: '#14120f',
    contentInset: 'never',
    scheme: 'Sacado'
  },
  plugins: {
    // Les requêtes natives passent par CapacitorHttp.request (src/web/platform.ts) : inutile de
    // remplacer fetch dans toute la page (l'IA Claude, par exemple, garde le fetch du navigateur).
    CapacitorHttp: { enabled: false },
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover' },
    LocalNotifications: { smallIcon: 'ic_stat_sacado', iconColor: '#ff6b2c' }
  }
}

export default config
