-- Aperçu EcoleDirecte pour les appareils où EcoleDirecte ne marche pas (iPhone, navigateur sans extension).
-- Après chaque synchro, l'appli Windows, l'extension ou l'appli Android envoie une copie de ses notes, devoirs,
-- emploi du temps et vie scolaire (jamais les messages ni les pièces jointes), compressée puis chiffrée DANS
-- L'APPAREIL (AES-GCM) avec la même clé que user_ecole, tirée du mot de passe Sacado et jamais envoyée :
-- le serveur ne peut pas la lire. Il sait seulement quand elle a été envoyée, d'où (type d'appareil) et sa taille.
--
-- Une ligne = l'élève a activé « Voir mes notes sur mes autres appareils » (désactivé par défaut) ; body reste
-- NULL tant qu'aucun appareil n'a rien envoyé. Couper l'interrupteur, « Déconnecter EcoleDirecte » ou supprimer
-- le compte efface la ligne ; une réinitialisation du mot de passe efface la copie (illisible ensuite) ;
-- une copie sans mise à jour depuis 90 jours est effacée par le ménage horaire.
-- Appliquer : npx wrangler@4 d1 migrations apply sacado-partage --remote
CREATE TABLE IF NOT EXISTS user_apercu (
  user_id TEXT PRIMARY KEY,
  body TEXT,
  -- windows | extension | android | ios | web
  source TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  -- Date de la synchro qui a produit la copie (0 : pas de copie).
  updated_at INTEGER NOT NULL DEFAULT 0,
  enabled_at INTEGER NOT NULL
);
