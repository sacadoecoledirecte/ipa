-- Onglet Cloud : dossiers, sous-dossiers, fichiers et révisions de chaque élève (lié à son compte
-- Sacado Cloud), partage de dossiers par code, et tâches perso synchronisées.
-- Appliquer : npx wrangler@4 d1 migrations apply sacado-partage --remote

-- Pseudo affiché aux autres dans les dossiers partagés (prénom par défaut, modifiable).
ALTER TABLE accounts ADD COLUMN pseudo TEXT;

-- Un élément du Cloud. account_id = propriétaire de l'arborescence (c'est sa place qui compte),
-- author_id = compte qui l'a ajouté (un membre d'un dossier partagé). parent_id = '' : à la racine.
-- kind : folder, file (contenu dans R2 ou dans drive_blobs), revision (copie d'une fiche/quiz/flashcards, dans body).
-- body d'un fichier : 'uploading' tant que l'envoi n'est pas terminé (invisible), puis NULL.
-- hash : empreinte du contenu d'une révision (la même ne peut pas être rangée 2 fois dans un dossier).
CREATE TABLE IF NOT EXISTS drive_nodes (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  parent_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT,
  hash TEXT,
  storage TEXT,
  share_code TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS drive_parent ON drive_nodes (parent_id);
CREATE INDEX IF NOT EXISTS drive_account ON drive_nodes (account_id, parent_id);

-- Contenu des fichiers quand R2 n'est pas activé : morceaux de 1 Mo en base64 (une ligne D1 ≤ 2 Mo).
-- Avec R2, une ligne vide par morceau reçu (pour savoir quand l'envoi est complet).
CREATE TABLE IF NOT EXISTS drive_blobs (
  node_id TEXT NOT NULL,
  part INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (node_id, part)
);

-- Membres d'un dossier partagé (rejoint avec son code).
CREATE TABLE IF NOT EXISTS drive_members (
  folder_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (folder_id, account_id)
);
CREATE INDEX IF NOT EXISTS drive_members_account ON drive_members (account_id);

-- Tâches perso, synchronisées comme les révisions (la modification la plus récente gagne).
CREATE TABLE IF NOT EXISTS account_tasks (
  account_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  body TEXT,
  PRIMARY KEY (account_id, task_id)
);
CREATE INDEX IF NOT EXISTS account_tasks_updated ON account_tasks (account_id, updated_at);
