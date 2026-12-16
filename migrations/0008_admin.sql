-- Page /admin : des administrateurs choisis depuis la liste des comptes, et la banque d'images et de schémas
-- qu'on place sur les fiches (server/contenu.mjs).

-- 1 : administrateur (en plus des adresses du secret ADMIN_EMAILS, qui le restent toujours).
ALTER TABLE users ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;

-- Images envoyées depuis l'éditeur de fiches, et schémas dessinés dans la page /admin/schemas.
-- Une fiche les cite par leur identifiant : un schéma modifié change sur toutes les fiches qui l'utilisent.
CREATE TABLE IF NOT EXISTS lib_media (
  id TEXT PRIMARY KEY,
  -- 'image' ou 'schema'
  kind TEXT NOT NULL,
  nom TEXT NOT NULL,
  -- Image : image/jpeg, image/png ou image/webp ; schéma : NULL (le SVG est fabriqué à partir du dessin).
  mime TEXT,
  -- Image : son contenu en base64 ; schéma : le dessin (JSON, voir src/shared/schema.ts).
  body TEXT NOT NULL,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  -- Le compte qui l'a modifié (identifiant, pas l'adresse).
  updated_by TEXT
);
