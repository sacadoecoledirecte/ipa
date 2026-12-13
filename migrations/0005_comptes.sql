-- Comptes Sacado (portail de révision) : une adresse e-mail et un mot de passe, sans EcoleDirecte ni
-- Pronote. Ouvrir une fiche, réviser et se tester demandent un compte ; le catalogue reste public.
-- Appliquer : npx wrangler@4 d1 migrations apply sacado-partage --remote

-- Le mot de passe n'arrive jamais ici : la page en tire une clé (PBKDF2, 300 000 tours), et le serveur
-- n'en garde qu'une empreinte salée avec le secret CLOUD_PEPPER.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  pass_salt TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  prenom TEXT,
  niveau TEXT,
  voie TEXT,
  -- Spécialités, série techno et langues vivantes (JSON / texte) : le portail n'affiche que ces fiches.
  specialites TEXT,
  serie TEXT,
  langues TEXT,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  verified_at INTEGER
);

-- Une session = un navigateur connecté (cookie). Seule l'empreinte du jeton est gardée.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires_at);

-- Codes à 6 chiffres envoyés par e-mail (confirmer l'adresse, mot de passe oublié).
CREATE TABLE IF NOT EXISTS email_codes (
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, purpose)
);

-- Ce que le portail garde pour l'élève (« Ma façon de réviser », progression, fiches récentes),
-- retrouvé sur tous ses appareils.
CREATE TABLE IF NOT EXISTS user_state (
  user_id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Connexion EcoleDirecte / Pronote reliée au compte, pour la retrouver sur tous les appareils.
-- « body » est chiffré dans la page (AES-GCM) avec une clé tirée du mot de passe Sacado, qui n'est jamais
-- envoyée : le serveur ne peut pas lire ces identifiants. Effacé si le mot de passe est réinitialisé.
CREATE TABLE IF NOT EXISTS user_ecole (
  user_id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
