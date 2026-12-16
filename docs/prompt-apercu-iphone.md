# Prompt : aperçu EcoleDirecte sur iPhone (à coller dans une nouvelle conversation)

> Copie tout ce qui est sous la ligne dans une nouvelle conversation avec Claude, dans le dossier du projet.

---

Dans Sacado (ce dossier), je veux un **aperçu EcoleDirecte sur iPhone, dans Safari**, à partir de la dernière
synchro faite sur un de mes autres appareils. Lis d'abord le code cité ci-dessous avant de changer quoi que ce soit.

## Le contexte

- Sur iPhone, Sacado s'utilise seulement dans Safari (ed-sacado.com) : pas d'appli iPhone proposée
  (sans l'App Store, AltStore/SideStore, c'est trop long). Pronote marche déjà en direct sur le site.
- **EcoleDirecte bloque les connexions qui passent par le serveur du site.** Ça marche seulement depuis l'appareil
  de l'élève : extension navigateur sur PC, appli Windows, appli Android. **Ne pas contourner ce blocage**
  (pas de relais ailleurs, pas de script sur le site d'EcoleDirecte, pas de bookmarklet, ne pas sonder leurs protections).
- On a déjà un mécanisme pour **relier l'école au compte Sacado** : la connexion est chiffrée dans l'appareil avec
  une clé tirée du mot de passe Sacado, que le serveur ne connaît pas. Code à réutiliser :
  - `src/core/linkCrypto.ts` : `seal` / `unseal` (AES-GCM) ;
  - `src/web/schoolLinkKey.ts` : la clé (PBKDF2, sel `sacado-ecole:<email>`), gardée en localStorage `sacado:lien-ecole` ;
  - `src/core/schoolLink.ts` : envoi et reprise, avec une interface `SchoolLinkIO` par plateforme ;
  - `src/main/site.ts` : la version appli Windows (clé gardée par Windows, `net.fetch` vers le site) ;
  - `server/accounts.mjs` : routes `/api/auth/ecole`, table `user_ecole` (migration `0005_comptes.sql`) ;
  - `src/web/siteHttp.ts` : appels au site depuis le site, l'appli Android (requêtes natives) ou l'appli Windows.
- Les notes, devoirs et emploi du temps sont lus par le cœur (`src/core/`, `window.ed.data`) ;
  le portail en garde déjà un petit résumé pour ses conseils (`src/renderer/src/portal/notes.ts`).

## Ce que je veux

1. **Envoi depuis les appareils qui ont EcoleDirecte** (extension sur PC, appli Windows, appli Android) : après
   chaque synchro réussie, une copie **chiffrée** (même clé que l'école liée) de :
   notes, devoirs (avec « fait »), emploi du temps de la semaine en cours et de la suivante, vie scolaire.
   **Pas les messages ni les pièces jointes.** Pas plus d'un envoi toutes les ~15 min, et seulement si ça a changé.
2. **Serveur** : une nouvelle table (nouvelle migration `0006_…`), par exemple `user_apercu (user_id, body, updated_at, source)`,
   et des routes `GET/POST /api/auth/apercu` comme `/api/auth/ecole` : texte chiffré seulement, taille limitée
   (vérifier la limite de D1, compresser si besoin), limite d'envois.
   À effacer avec le compte, à la réinitialisation du mot de passe (illisible ensuite), et dans le ménage `purgeAuth`.
3. **Sur iPhone (et tout appareil sans EcoleDirecte)** : sur le site, si le compte a un aperçu, l'onglet / le
   sélecteur « EcoleDirecte » ouvre une **vue en lecture seule** : notes, devoirs, emploi du temps, avec
   « Mis à jour il y a … depuis ton PC / ton téléphone Android ». Rien de modifiable (pas de case « fait »),
   et un message clair si l'aperçu est vieux (plus de 3 jours, par exemple).
4. **Confidentialité** :
   - **désactivé par défaut** : un interrupteur « Voir mes notes sur mes autres appareils » dans
     Mon compte → EcoleDirecte · Pronote, à activer soi-même ;
   - le couper efface l'aperçu sur le serveur ; « Déconnecter EcoleDirecte » et « Supprimer mon compte » aussi ;
   - mettre à jour la page « Ce que Sacado garde sur toi » (`PrivacyPage` dans `src/renderer/src/portal/AccountPages.tsx`)
     et le petit texte sous la connexion école (`Login.tsx`) : ce qui est gardé, chiffré comment, effacé quand ;
   - le serveur ne doit jamais pouvoir lire l'aperçu (vérifier dans la base locale qu'il n'y a que du texte illisible).
5. **Changement de mot de passe** : rechiffrer l'aperçu avec la nouvelle clé, comme `changePassword` le fait
   déjà pour l'école liée (`src/renderer/src/portal/auth.ts`).

## Comment tester (en local, sans vrai compte)

- `npm run dev:web` (port 5174) et `npx wrangler@4 dev --port 8787 --var MAIL_DEV:log-local-test --var ED_CHECK:off-local-test`,
  migrations locales : `npx wrangler@4 d1 migrations apply sacado-partage --local`.
- Compte Sacado de test local (créé sur localhost), et le **compte de démonstration Pronote intégré**
  (« Léa Martin », fictif) pour avoir des données. Ne jamais utiliser de vrais identifiants EcoleDirecte.
- Simuler « deux appareils » : vider les données du navigateur entre les deux, puis se reconnecter au compte Sacado.
- Vérifier : type check (`npm run typecheck`), `npm run build:web`, la vue iPhone en taille téléphone, le mode sombre.

## Règles

- Ne rien publier (site, migration en ligne) et ne rien commiter sans mon accord explicite.
- Réponds-moi en français et tutoie-moi.
- À la fin : explique ce qui a été fait, ce qui a été testé et ce qui ne l'a pas été, puis demande-moi si on publie.
