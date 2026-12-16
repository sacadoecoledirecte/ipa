# Sacado

*(anciennement Cartable)* — en ligne sur **[ed-sacado.com](https://ed-sacado.com)**.

EcoleDirecte **ou Pronote** en plus clair, avec des alertes et des révisions assistées par IA. Trois versions,
une seule base de code :

- **Windows** : l'appli de bureau (installateur `.exe`) ;
- **site web** : sur PC, téléphone et iPhone, installable comme une appli (écran d'accueil) ;
- **Android** : une vraie appli (`.apk`).

> Application indépendante, non affiliée à EcoleDirecte (Aplim) ni à Pronote (Index Éducation). Elle utilise
> leurs API non officielles : si l'un d'eux change quelque chose, il faudra peut-être l'adapter.

## EcoleDirecte ou Pronote

L'écran de connexion propose les deux. Toute l'appli (alertes, révisions, simulateur, Cloud…) marche de la même
façon : chaque logiciel a son « adaptateur » (`src/core/ed/provider.ts`, `src/core/pronote/provider.ts`) qui
renvoie les mêmes données (`src/shared/types.ts`).

Pour Pronote (librairie [pawnote](https://github.com/LiterateInk/Pawnote.js), licence GPL-3.0) :

- **trouver son établissement** par nom, ville, code postal, autour de soi, ou en collant l'adresse de son Pronote ;
- **se connecter** avec ses identifiants Pronote, avec le **QR code** de Pronote + code à 4 chiffres (marche avec
  tous les ENT : caméra, image importée ou Ctrl+V d'une capture), ou par l'**ENT** dans une fenêtre (appli Windows) ;
- le mot de passe n'est jamais gardé : seulement le dernier **jeton** de Pronote (chiffré), renouvelé à chaque connexion ;
- notes **bonus**, **facultatives**, **non ramenées sur 20** prises en compte dans les moyennes et le simulateur ;
  statuts de l'emploi du temps (« Prof. absent », « Changement de salle »…) ; contrôles de l'emploi du temps ajoutés
  aux devoirs ; discussions Pronote dans la messagerie.

**Compte de démonstration** (pour tester sans compte Pronote) : onglet Pronote → « Compte de démonstration ».
Données fictives, calées sur la date du jour, rien n'est envoyé (`src/core/pronote/demo.ts`).

Pronote 2026 a changé sa page de démarrage **et son calcul de connexion** (défi, clé) : pawnote 1.6.2 répondait
faux, et Pronote disait « mauvais code » même avec le bon. Sacado utilise donc le fork maintenu par l'équipe de
Papillon, [Pawnote-LTS](https://github.com/BlocksHub/Pawnote-LTS) 1.6.4 (même licence GPL-3.0), installé sous le nom
`pawnote` (`"pawnote": "npm:@blockshub/pawnote-lts@1.6.4"`) : aucun import à changer. `fixStartPage` (dans
`src/core/pronote/fetcher.ts` et `server/pronote.mjs`) reste en filet de sécurité.

**EcoleDirecte et le site** : depuis novembre 2026, EcoleDirecte refuse les requêtes qui passent par un relais
(HTTP 403 « Acces par relais non autorise »), donc le relais `/proxy` du site ne peut plus ouvrir EcoleDirecte
(on ne le contourne pas). La connexion doit partir de l'appareil de l'élève :

| Appareil | EcoleDirecte |
|---|---|
| PC | **extension Sacado** pour Chrome / Edge / Firefox (le site reste le même), ou l'appli Windows |
| Android | appli (APK), ou Firefox + l'extension |
| iPhone | pas encore : le site dans Safari (fiches, compte, Pronote), appli iOS non proposée |

La page **ed-sacado.com/installer** explique tout ça ; l'écran de connexion du site y renvoie quand l'extension
n'est pas là (`src/shared/edRelay.ts`). Le serveur ne peut plus vérifier un compte EcoleDirecte pour relier un
**nouvel** appareil à Sacado Cloud (les appareils déjà reliés continuent de marcher). Pronote marche toujours sur le site.

### Extension pour navigateur (`extension/`)

Manifest V3, même code pour Chrome, Edge et Firefox. Le script de contenu (`content.js`, seulement sur
ed-sacado.com et localhost) marque la page (`<html data-sacado-extension>`) et relaie les demandes du site
(`src/web/extension.ts`) à l'arrière-plan (`background.js`), qui contacte **seulement** `api.ecoledirecte.com`
et `docN.ecoledirecte.com` depuis le navigateur. Les cookies d'EcoleDirecte restent dans le navigateur ; seul le
cookie GTK est renvoyé au site (en-tête X-GTK). Rien n'est gardé ni envoyé ailleurs.

- `npm run extension` → `release/Sacado-extension-<version>.zip` (pour les boutiques), `release/extension/`
  (pour l'essayer : `chrome://extensions` → Mode développeur → « Charger l'extension non empaquetée ») et une
  copie dans le site (`/telechargements/Sacado-extension.zip`, publiée par `npm run web:deploy`).
- Boutiques : Microsoft Edge Add-ons (gratuit), addons.mozilla.org (gratuit), Chrome Web Store (5 $ une fois).

### Appli iPhone (`ios/`)

**Plus proposée sur le site** (décembre 2026) : sans l'App Store, l'installer avec AltStore / SideStore est trop
long. Sur iPhone, Sacado s'utilise dans Safari (fiches, compte, Pronote). Le code et le workflow restent :

Le même site dans une WebView (Capacitor iOS, Swift Package Manager), avec des requêtes natives comme sur
Android. Le .ipa est fabriqué **sans signature** sur un Mac de GitHub : onglet *Actions* → « Appli iPhone » →
*Run workflow* (`.github/workflows/ios.yml`), puis *Artifacts* → `Sacado-ipa`. AltStore ou SideStore le signent
sur l'iPhone avec l'identifiant Apple de l'élève (renouvellement tous les 7 jours, 3 applis maximum). Lien du
.ipa à mettre dans `DOWNLOADS.ios` (`InstallBanner.tsx`). Différences avec Android : pas de plugin
d'impression (les fiches passent par le PDF enregistré), redirections toujours suivies par les requêtes natives.

## Fonctions

- **Accueil** : cours du jour, contrôles à venir, devoirs et tâches à faire, dernières notes, messages.
- **Devoirs** : consignes complètes, pièces jointes, case « fait » synchronisée, **tâches perso**,
  vue **jour par jour** pour rattraper un cours manqué.
- **Emploi du temps** : grille de la semaine (un jour à la fois sur téléphone, en glissant),
  cours annulés/modifiés, **export .ics** (Google Agenda, téléphone).
- **Notes** : moyennes (calculées si non publiées), **simulateur** (« et si j'avais 14 ? », note à viser),
  **courbes d'évolution**.
- **Messagerie** : lecture, recherche, **écrire / répondre**, brouillons.
- **Site de M. Didrit (La Salle Passy Buzenval)** : ses cahiers de texte publiés sur [didrit.fr](https://didrit.fr)
  — séances, **exercices à cocher** (pour la date qu'il indique ou le cours suivant), **interros annoncées**, cours et TP
  en PDF — dans l'accueil, les devoirs, la recherche, l'agenda exporté, les alertes et les révisions (l'IA lit les PDF
  des chapitres de l'interro). **Seulement pour ses élèves** : après la connexion, Sacado regarde l'établissement,
  la classe et les profs (emploi du temps, notes, cahier de textes) et choisit tout seul les bons cahiers : SNT en
  Seconde, NSI en Première ou en Terminale, Maths spé et Maths expertes en Terminale. Le diagnostic et le choix
  manuel sont dans Paramètres → Site de M. Didrit.
- **Révisions (IA)** : à partir du cahier de textes, des documents des profs et de tes photos de cours :
  fiche de révision, quiz, flashcards, questions à un « prof particulier ». Une fiche s'affiche en **vrai PDF**
  (fabriqué par Sacado, `src/renderer/src/lib/fichePdf.ts` : le même fichier sur PC, site et téléphone, zoomable) ;
  à la fin d'une fiche, **quiz et flashcards tirés de la fiche** (sans renvoyer les cours), autant de séries qu'on veut.
- **Sacado Cloud** (Paramètres → Sacado Cloud) : fiches, quiz et flashcards sauvegardés et retrouvés sur tous les
  appareils, liés au compte EcoleDirecte (vérifié une fois par le serveur ; seule une empreinte du compte est gardée).
- **Adresses** : chaque page a la sienne (`/devoirs`, `/notes/vie-scolaire`, `/parametres/alertes`…) ; un
  rechargement reste sur la page.
- **Alertes** : devoirs, contrôles, notes, messages, cours annulés, rappel la veille, nouveautés du site du prof,
  **rappels de révision** (J-3, J-1…).
- **Recherche globale** (Ctrl+K ou loupe), **mini-fenêtre** « prochain cours » (Windows),
  **couleurs des matières**, thème clair/sombre.

## Installer

Sur le site, un bandeau propose automatiquement la bonne version selon l'appareil (liens dans
`src/renderer/src/components/InstallBanner.tsx`, à mettre à jour à chaque nouvelle version) :
[Windows](https://www.dropbox.com/scl/fi/wko4460fqbjympkzxhq7m/Sacado-Setup-0.10.0.exe?rlkey=vdjvgle9g631iyw3o0ae2a2dq&st=4xs3kn3u&dl=1)
· [Android](https://www.dropbox.com/scl/fi/nvzfludqnnkse9axp0mlh/Sacado-0.10.0.apk?rlkey=tmp3jxpbtswqwnsflx559hsou&st=cam351r0&dl=1)
· iPhone : Partager → Sur l'écran d'accueil.

- **Windows** : lancer `release/Sacado-Setup-<version>.exe`. L'installateur n'est pas signé : Windows peut
  afficher « Windows a protégé votre ordinateur » → *Informations complémentaires* → *Exécuter quand même*.
- **Android** : copier `release/Sacado-<version>.apk` sur le téléphone (câble, Drive, mail à toi-même…), l'ouvrir
  et autoriser « Installer des applis inconnues » pour l'appli qui l'ouvre (Fichiers, Chrome…). Pour mettre à jour :
  installer la nouvelle APK par-dessus (même clé de signature : **garde le dossier `android-signing/`**).
- **iPhone** (et n'importe quel appareil) : ouvrir le site dans Safari → bouton Partager → **Sur l'écran d'accueil**.
  Il faut que le site soit en ligne (voir plus bas).

## Le site web

Un navigateur n'a pas le droit d'appeler EcoleDirecte directement (sécurité CORS) : le site passe donc par un
petit **relais** (`server/proxy.mjs`, route `/proxy`) qui transmet les requêtes à EcoleDirecte et à didrit.fr
— et à rien d'autre — sans rien garder (ni identifiants, ni jetons, ni journal). Les données restent dans le
navigateur (IndexedDB), les identifiants y sont chiffrés (AES, clé non exportable).

**Tester tout de suite chez toi** (PC allumé, téléphone sur le même Wi-Fi) :

```bash
npm run web:serve
```

puis ouvrir sur le téléphone l'adresse affichée (`http://192.168.x.x:8787`). Sans HTTPS, pas de mode hors-ligne
et le navigateur ne peut pas chiffrer les identifiants : c'est pour essayer.

**Mettre en ligne, gratuitement** (Cloudflare Workers : HTTPS, accessible partout, gratuit jusqu'à
100 000 requêtes par jour) :

1. Créer un compte sur [dash.cloudflare.com](https://dash.cloudflare.com/sign-up) (gratuit, sans carte bancaire).
   Les conditions de Cloudflare demandent d'avoir l'âge légal : si tu es mineur, fais créer le compte par un parent.
2. Relier ce dossier au compte (ouvre le navigateur pour autoriser Wrangler, une seule fois) :

   ```bash
   npm run web:login
   ```

3. Publier (et republier après chaque modification) :

   ```bash
   npm run web:deploy
   ```

Le site est alors sur **https://ed-sacado.com** (domaine acheté sur le même compte Cloudflare ; `routes` dans
`wrangler.jsonc` : Cloudflare crée les DNS et le certificat HTTPS, et `www.` redirige vers l'adresse sans `www`).
Il fonctionne ensuite hors-ligne (données en cache) et s'installe
comme une appli. Pour tester la version Cloudflare sur ton PC avant de publier : `npx wrangler@4 dev`.

### Partage des révisions (base D1)

Les fiches, quiz et flashcards partagés (codes, dossiers) passent par l'API `/api` du même Worker
(`server/api.mjs`), avec une base **D1** gratuite de Cloudflare. Pas de compte : chaque appareil reçoit un
identifiant secret et un pseudo. Le serveur ne garde qu'une copie, **supprimée automatiquement 3 jours après le
contrôle** (ou au bout d'une semaine) par un ménage qui tourne toutes les heures ; une même révision ne peut être
déposée qu'une fois par dossier, et chaque appareil a des limites par jour (30 partages, 5 dossiers).

Mise en place (une seule fois) :

```bash
npx wrangler@4 d1 create sacado-partage
```

Recopier l'identifiant affiché (`database_id`) dans `wrangler.jsonc`, puis créer les tables et publier. Sacado
Cloud a aussi besoin d'un secret du serveur (`CLOUD_PEPPER`, une longue suite de caractères au hasard, à ne
**jamais changer** ensuite : il relie chaque élève à ses révisions) : `npx wrangler@4 secret put CLOUD_PEPPER`.

```bash
npx wrangler@4 d1 migrations apply sacado-partage --remote
```

```bash
npm run web:deploy
```

En développement : `npx wrangler@4 d1 migrations apply sacado-partage --local`, puis `npx wrangler@4 dev`
(port 8787) ; `npm run dev:web` envoie `/api` vers ce serveur local. Pour l'appli Windows de test :
variable `SACADO_CLOUD_URL=http://127.0.0.1:8787`.

### Comptes Sacado du portail de révision

Le catalogue des fiches est public ; lire une fiche, réviser et « Ma méthode » demandent un **compte Sacado**
(adresse e-mail + mot de passe, `server/accounts.mjs`, migration `0005_comptes.sql`). Le mot de passe ne
quitte pas la page (PBKDF2 côté navigateur) ; la session est un cookie HttpOnly ; le Worker ne sert les
fichiers `/bibliotheque/<niveau>/<matiere>/<chapitre>.json` qu'aux élèves connectés. La méthode, la
progression et les fiches récentes suivent l'élève sur tous ses appareils.

Les codes par e-mail (confirmer l'adresse, mot de passe oublié) partent par **Resend** (gratuit : 3 000
e-mails par mois) : créer un compte sur resend.com, y ajouter le domaine `ed-sacado.com` (enregistrements DNS
dans Cloudflare), créer une clé « envoi seulement », puis `npx wrangler@4 secret put RESEND_API_KEY`. Sans
clé, l'inscription et la connexion marchent, mais pas « mot de passe oublié ».

En local : `npx wrangler@4 dev --var MAIL_DEV:log-local-test` écrit les e-mails dans le terminal et affiche
le code dans la page.

## L'appli Android

```bash
npm run android
```

Construit la version web, la copie dans le projet Android (Capacitor) et fabrique
`release/Sacado-<version>.apk`. Il faut Android Studio (son SDK et son JDK) ; la première fois, Gradle télécharge
ce qui manque, et une clé de signature est créée dans `android-signing/` (à sauvegarder, à ne jamais publier).
Dans l'appli, les requêtes vers EcoleDirecte sont natives : pas besoin du relais. `npm run android:open` ouvre le
projet dans Android Studio (pour l'émulateur, le débogage…).

## IA de révision

Deux moteurs au choix (Paramètres → IA de révision) :

- **Gratuite, sur ton PC** (par défaut) : un modèle open source (Gemma 4, Qwen 3.5…) qui tourne
  grâce à [Ollama](https://ollama.com). Sans compte ni limite, rien ne sort de l'ordinateur.
  Installer Ollama, le lancer, puis télécharger un modèle depuis Sacado (3,5 à 8 Go).
  Les PDF des profs sont convertis en texte (unpdf) ; les photos sont lues par les modèles « vision ».
  Sur téléphone, elle n'est pas disponible (il faut la puissance d'un PC).
- **Claude (payante)** : meilleure qualité, avec **ta propre clé API** Anthropic
  ([console.anthropic.com](https://console.anthropic.com), compte réservé aux adultes).
  Seules les sources cochées dans l'écran de révision sont envoyées. Marche aussi sur le site et sur Android.

## Développer

```bash
npm install
npm run dev        # appli Windows en mode développement
npm run dev:ui     # interface seule dans un navigateur, données de démo (?login, ?ia, ?platform=android)
npm run dev:web    # vraie version web (http://localhost:5174, relais inclus)
npm run typecheck
npm run dist       # installateur Windows dans release/
npm run build:web  # site dans dist-web/
npm run android    # APK dans release/
npm run icons      # régénère toutes les icônes (Windows, site, Android)
```

> npm 11 bloque les scripts d'installation : après un `npm install` neuf, lancer
> `node node_modules/electron/install.js` pour télécharger Electron.

## Où sont les données ?

Appli Windows : dans `%APPDATA%\Sacado`. Site et Android : dans le stockage du navigateur / de l'appli
(IndexedDB), mêmes noms.

| Fichier | Contenu |
|---|---|
| `secrets.bin` | identifiant, mot de passe (si « Rester connecté ») et confiance de l'appareil, chiffrés |
| `ai-key.bin` | clé API Anthropic, chiffrée |
| `cache.json` | dernières données reçues (affichage instantané, hors-ligne) |
| `state.json` | ce qui a déjà été vu, pour ne notifier que les nouveautés |
| `tasks.json` | tâches perso |
| `revisions.json` | fiches, quiz, flashcards et discussions générés |
| `cloud-<compte>.bin` | identifiant secret et pseudo pour le partage des révisions, chiffrés |
| `settings.json` | réglages |
| `logs/sacado.log` | journal technique (chemins appelés, codes de réponse : aucun contenu personnel) |

Seules les révisions que l'élève **partage** quittent l'appareil : une copie (sans ses notes ni le texte de ses
cours) va sur la base D1 du site, avec son pseudo, et en est effacée automatiquement à l'échéance.

## Architecture

```
src/
  core/              le « cœur », identique partout (Windows, site, Android)
    ed/client.ts     requêtes vers api.ecoledirecte.com (GTK, jetons, double authentification)
    ed/normalize.ts  conversion des réponses brutes en modèles propres
    session.ts       connexion, question de sécurité, reconnexion automatique
    data.ts          récupération + cache, envoi de messages
    sync.ts          synchro en arrière-plan + alertes + rappels
    teacherSite.ts   lecture du cahier de texte de didrit.fr
    ai.ts, ollama.ts révisions par IA (Ollama ou Claude)
    calendar.ts      export iCalendar
    store.ts         données locales (réglages, cache, tâches, révisions, secrets)
    platform.ts      ce que chaque plateforme fournit (HTTP, stockage, notifications, fichiers)
  main/              appli Windows : Electron (fenêtres, IPC, plateforme Node)
  preload/           pont sécurisé (window.ed) pour Electron
  web/               site et Android : plateforme navigateur/Capacitor + window.ed
  renderer/          interface React (pages/, components/), commune aux trois versions
  shared/            types et utilitaires communs
server/              relais /proxy (Cloudflare Worker, serveur local, serveur de dev)
android/             projet Android (Capacitor)
web-public/          manifeste et icônes du site
```
