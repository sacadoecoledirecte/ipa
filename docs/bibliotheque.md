# Bibliothèque de fiches Sacado

Fiches de révision toutes prêtes, publiées avec le site (pas d'IA ni de clé pour les lire). Elles
utilisent les mêmes « balises » que les fiches faites par l'IA dans l'appli : Sacado les dessine de la
même façon, à l'écran comme en PDF.

## Où sont les fichiers

```
web-public/bibliotheque/
  1re/
    francais/
      _matiere.json                       la matière et l'ordre des chapitres
      poesie-du-xixe-au-xxie-siecle.json  une fiche = un chapitre
      …
```

Le site les sert à l'adresse `/bibliotheque/1re/francais/poesie-du-xixe-au-xxie-siecle.json`.

## `_matiere.json`

```json
{
  "format": 1,
  "id": "francais",
  "nom": "Français",
  "court": "Fr",
  "niveau": "1re",
  "voies": ["generale", "technologique"],
  "categorie": "tronc-commun",
  "series": [],
  "programme": { "titre": "Programme de français de 1re (BO spécial n° 1 du 22 janvier 2019)", "url": "https://…" },
  "chapitres": ["poesie-du-xixe-au-xxie-siecle", "…"]
}
```

- `id` = nom du dossier ; `niveau` = nom du dossier parent.
- `court` : abréviation de 1 à 4 caractères pour la pastille (« Fr », « HG », « NSI »).
- `voies` : parmi `generale`, `technologique`, `professionnelle` (une matière commune aux deux premières
  voies n'existe qu'une fois).
- `categorie` : `tronc-commun`, `specialite` ou `option`.
- `series` : vide, sauf pour une spécialité d'une série technologique (`["STMG"]`, `["STI2D", "STL"]`…).
- `programme` : le texte officiel (Bulletin officiel ou Eduscol).
- `chapitres` : les identifiants des fiches, dans l'ordre du programme. Chaque fichier doit y être, et
  inversement.

## Une fiche

```json
{
  "format": 1,
  "id": "maths/second-degre",
  "titre": "Le second degré",
  "theme": "Algèbre",
  "resume": "Forme canonique, discriminant, racines, signe et factorisation d'un polynôme du second degré.",
  "dureeMin": 45,
  "motsCles": ["second degré", "discriminant", "trinôme", "racines", "forme canonique"],
  "fiche": {
    "label": "Fiche de cours",
    "blocks": [
      { "type": "retenir", "title": "", "items": ["Le **discriminant** Δ = b² − 4ac donne le nombre de racines de ax² + bx + c."] },
      { "type": "propriete", "label": "Propriété", "title": "Racines", "text": "Si Δ > 0, deux racines : x₁ = (−b − √Δ)/(2a) et x₂ = (−b + √Δ)/(2a).", "example": "" },
      { "type": "methode", "title": "Résoudre ax² + bx + c = 0", "steps": ["Je calcule Δ.", "Je regarde son signe.", "J'applique la formule."], "example": "x² − 3x + 2 = 0 : Δ = 9 − 8 = 1, donc x₁ = 1 et x₂ = 2." },
      { "type": "exercices", "title": "", "items": [{ "question": "Résoudre x² − 4 = 0.", "answer": "x² = 4 donc x = −2 ou x = 2." }] }
    ],
    "beyondSources": ""
  },
  "quiz": [
    { "question": "Que vaut Δ pour x² + x + 1 ?", "choix": ["−3", "3", "1", "5"], "reponse": 0, "explication": "Δ = 1² − 4 × 1 × 1 = −3." }
  ],
  "sources": [
    { "titre": "Programme de mathématiques de 1re, spécialité (Eduscol)", "url": "https://…" }
  ],
  "redaction": "Rédigée avec l'IA d'après le programme officiel",
  "date": "2026-12-01"
}
```

(Exemple raccourci : une vraie fiche a plus de blocs et 5 à 10 questions de quiz.)

- `id` = `<matiere>/<nom du fichier sans .json>`. Nom de fichier : minuscules sans accents, chiffres
  et tirets, 60 caractères au plus.
- `theme` : la partie du programme qui regroupe plusieurs chapitres (« Objet d'étude 1 : la poésie »,
  « Thème 2 »), ou `""`.
- `resume` : une ou deux phrases qui disent ce que contient la fiche (20 à 300 caractères).
- `dureeMin` : temps moyen pour qu'un élève révise la fiche une fois en entier, quiz compris (10 à 120).
  Sacado l'ajuste ensuite à chaque élève.
- `motsCles` : 3 à 15 mots qu'un professeur écrirait dans le cahier de textes (titre du chapitre, notions,
  auteurs, œuvres). Ils servent à la recherche et à proposer la bonne fiche à un élève qui a relié
  EcoleDirecte ou Pronote.
- `fiche` : `{ label, blocks, beyondSources: "" }`, avec les balises ci-dessous.
- `quiz` : 5 à 10 QCM de 4 choix, une seule bonne réponse (`reponse` = son indice, de 0 à 3, à varier),
  `explication` courte. C'est le « je me teste » de fin de séance : il marche sans IA.
- `sources` : 1 à 3 sources fiables, `{ titre, url }`, affichées en tout petit en bas de la fiche.
- `videos` (facultatif) : 1 à 3 vidéos YouTube, `{ youtube, titre, chaine, minutes }` (`youtube` = les 11 caractères
  après `v=`). Montrées sous la fiche (« En vidéo »), lues avec youtube-nocookie.com seulement au clic. Choisir des
  vidéos courtes et vivantes de chaînes sérieuses (Yvan Monka, Nota Bene…), et vérifier qu'elles s'intègrent :
  `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=<id>` doit répondre 200.
- `redaction` : « Rédigée avec l'IA d'après le programme officiel ».

## Les balises (`fiche.blocks`)

Chaque bloc a un `type` et **tous** ses champs (`""` ou `[]` pour un champ qui ne sert pas ; un
`title` vide donne un titre par défaut). La liste à jour, tirée du code (src/shared/fiche.ts) :

```
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/library/check.mts --balises
```

- `partie { title, subtitle }` : ouvre une grande partie de la fiche.
- `retenir { title, items }` : l'essentiel en quelques phrases (en tout premier, ou en bilan).
- `texte { title, text }` : du cours rédigé en paragraphes (séparés par une ligne vide).
- `liste { title, items }` : des points de cours, une idée par élément.
- `definitions { title, items: [{ term, definition }] }` : vocabulaire, notions, personnages.
- `propriete { label, title, text, example }` : théorème, propriété, règle, loi (label = le mot qui convient).
- `formules { title, items: [{ formula, legend }] }` : formules, sens des lettres et unités.
- `methode { title, steps, example }` : un savoir-faire en étapes, avec un exemple résolu.
- `exemple { title, statement, solution }` : un exercice résolu en entier.
- `tableau { title, columns, rows }` : 2 à 4 colonnes, chaque ligne a autant de cases.
- `chronologie { title, items: [{ date, event }] }` : dates dans l'ordre.
- `analyse { title, items: [{ quote, device, meaning }] }` : citation exacte, procédé, interprétation.
- `citation { text, author, comment }` : une citation à connaître.
- `extrait { title, author, lines }` : un texte à avoir sous les yeux (une ligne ou un vers par élément).
- `etapes { title, steps }` : processus, mécanisme, causes et conséquences.
- `plan { title, parts: [{ title, points }] }` : plan de dissertation ou de composition.
- `carte { center, branches: [{ title, items }] }` : carte mentale (3 à 6 branches).
- `code { title, language, code, explanation }` : un programme et son explication.
- `attention { title, items }` : erreurs fréquentes et pièges.
- `astuce { title, items }` : moyens mnémotechniques, conseils pour le contrôle.
- `encadre { label, text }` : une idée mise en avant (« Problématique », « Contexte », « À savoir »).
- `exercices { title, items: [{ question, answer }] }` : questions type contrôle avec corrigé complet.

## Règles de rédaction

1. **Le programme officiel en vigueur** (année 2026-2027) : vérifier sur education.gouv.fr (Bulletin
   officiel) ou eduscol.education.gouv.fr, y compris les œuvres ou thèmes au programme de l'année.
   Une fiche par chapitre, découpage proche des thèmes du programme.
2. **Exact avant tout** : chaque date, formule, définition, citation doit être juste. En cas de doute,
   vérifier ou ne pas l'écrire.
3. **Rédigé par nous** : ne recopier aucun manuel ni site. Les textes du domaine public peuvent être
   cités exactement ; d'une œuvre encore protégée, seulement de très courtes citations.
4. **Complète mais lisible**, niveau 1re : en général 8 à 25 blocs. Commencer par `retenir` ; `partie`
   pour les grandes parties ; `methode` + `exemple` pour les savoir-faire attendus au bac ;
   `attention` pour les pièges ; `exercices` (3 à 6, corrigés complets) à la fin.
5. **Écriture** : français simple et précis, mots importants en `**gras**`. Formules en texte lisible
   (x², √2, ≤, a/b, π, Δ = b² − 4ac), jamais en LaTeX ni avec des `$`. Pas de titres Markdown, pas de
   puces ni de numéros au début des éléments (Sacado met les siens). Le code va dans un bloc `code`.
6. **Langues vivantes** : explications en français, exemples et vocabulaire dans la langue.
7. **Sources** : le programme officiel d'abord, puis au plus deux ressources sérieuses (Lumni, Sésamath,
   Wikipédia, site académique, Gallica pour un texte…), avec une adresse vérifiée.

## Vérifier

```
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/library/check.mts 1re/francais
```

Le vérificateur passe chaque fiche dans le même nettoyage que les fiches de l'IA (normalizeFiche) :
si le nettoyage change quelque chose (texte trop long, puce en début d'élément, LaTeX…), c'est une
erreur à corriger. Sans argument, il vérifie toute la bibliothèque.
