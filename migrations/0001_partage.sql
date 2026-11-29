-- Partage des révisions entre élèves (base D1 de Cloudflare, binding DB).
-- Appliquer : npx wrangler@4 d1 migrations apply sacado-partage --remote

-- Un appareil = un élève (pas de compte, pas de nom EcoleDirecte : juste un pseudo).
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  pseudo TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);

-- Dossiers partagés, rejoints avec un code d'invitation.
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  active_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  folder_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (folder_id, device_id)
);
CREATE INDEX IF NOT EXISTS members_device ON members (device_id);

-- Révisions déposées (fiches, quiz, flashcards). folder_id = '' : partage par code, sans dossier.
-- Une même révision (même contenu) ne peut être déposée qu'une fois par dossier : index unique.
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  folder_id TEXT NOT NULL DEFAULT '',
  code TEXT UNIQUE,
  author_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  topic TEXT NOT NULL,
  test_date TEXT,
  body TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS items_folder_hash ON items (folder_id, hash);
CREATE INDEX IF NOT EXISTS items_expires ON items (expires_at);
CREATE INDEX IF NOT EXISTS items_author ON items (author_id);

-- Compteurs anti-abus (nombre d'actions par appareil ou par adresse, sur une période).
CREATE TABLE IF NOT EXISTS limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
