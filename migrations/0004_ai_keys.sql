-- Clés API d'IA (Gemini, Claude) reliées au compte Sacado Cloud de l'élève : enregistrée sur un
-- appareil, la clé est retrouvée toute seule sur ses autres appareils connectés au même compte.
-- Appliquer : npx wrangler@4 d1 migrations apply sacado-partage --remote
--
-- La clé est chiffrée (AES-GCM, avec une clé tirée du secret CLOUD_PEPPER et propre à chaque compte).
-- data = '' : clé supprimée sur un appareil (les autres appareils la suppriment aussi).
CREATE TABLE IF NOT EXISTS account_keys (
  account_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  iv TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, provider)
);
