-- Bibliothèque de fiches modifiée depuis le site par un compte administrateur (server/contenu.mjs).
-- Les fiches livrées avec le site (web-public/bibliotheque/) restent la base ; chaque ligne ici la remplace :
-- une matière (« 1re/francais ») ou une fiche (« 1re/francais/zola-pot-bouille »), ajoutée, modifiée ou supprimée.
CREATE TABLE IF NOT EXISTS lib_edits (
  path TEXT PRIMARY KEY,
  -- 'matiere' ou 'fiche'
  kind TEXT NOT NULL,
  -- Le fichier complet (JSON) ; NULL : supprimé.
  body TEXT,
  -- Ce que l'index de la bibliothèque montre (JSON, sans le contenu de la fiche) ; NULL : supprimé.
  summary TEXT,
  updated_at INTEGER NOT NULL,
  -- Le compte qui l'a modifié (identifiant, pas l'adresse).
  updated_by TEXT
);
