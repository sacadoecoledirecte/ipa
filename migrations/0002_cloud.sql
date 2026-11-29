-- Sacado Cloud : les révisions de l'élève (fiches, quiz, flashcards) sauvegardées et retrouvées sur
-- tous ses appareils, liées à son compte EcoleDirecte.
-- Appliquer : npx wrangler@4 d1 migrations apply sacado-partage --remote

-- Un compte = un élève. L'identifiant EcoleDirecte n'est jamais gardé : seulement une empreinte
-- (SHA-256 avec un secret du serveur), vérifiée auprès d'EcoleDirecte au moment de relier l'appareil.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);

-- Appareil relié à un compte (NULL : pas de Sacado Cloud sur cet appareil).
ALTER TABLE devices ADD COLUMN account_id TEXT;
CREATE INDEX IF NOT EXISTS devices_account ON devices (account_id);

-- Les révisions sauvegardées. deleted = 1 : supprimée sur un appareil (les autres la suppriment aussi).
CREATE TABLE IF NOT EXISTS library (
  account_id TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  body TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, doc_id)
);
CREATE INDEX IF NOT EXISTS library_updated ON library (account_id, updated_at);
