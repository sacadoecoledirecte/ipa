// Fiches de démonstration au format en blocs (choisis par l'IA) : une par grand type de révision,
// pour vérifier que chaque balise se dessine bien, à l'écran comme dans le PDF.

import type { FicheContent } from '../../shared/types'

export const DEMO_MATHS: FicheContent = {
  label: 'Fiche de cours',
  blocks: [
    {
      type: 'retenir',
      title: '',
      items: [
        'Un trinôme s’écrit **f(x) = ax² + bx + c** avec a ≠ 0 : sa courbe est une parabole.',
        'Le **discriminant Δ = b² − 4ac** donne le nombre de racines (2, 1 ou 0).',
        'La parabole est tournée vers le haut si **a > 0**, vers le bas si **a < 0**.'
      ]
    },
    { type: 'partie', title: 'Fonction polynôme du second degré', subtitle: 'Partie 1' },
    {
      type: 'definitions',
      title: '',
      items: [
        { term: 'Trinôme', definition: 'Fonction f définie sur ℝ par f(x) = ax² + bx + c, avec a, b, c réels et **a ≠ 0**.' },
        { term: 'Racine', definition: 'Nombre x tel que f(x) = 0 : là où la parabole coupe l’axe des abscisses.' }
      ]
    },
    {
      type: 'texte',
      title: 'Sens de variation',
      text: 'Si a > 0, la parabole est « tournée vers le haut » : f est **décroissante puis croissante**, et admet un minimum en α.\n\nSi a < 0, c’est l’inverse : f est croissante puis décroissante, et admet un **maximum** en α.'
    },
    { type: 'partie', title: 'Discriminant et racines', subtitle: 'Partie 2' },
    {
      type: 'propriete',
      label: 'Théorème',
      title: 'Racines d’un trinôme',
      text: 'Si Δ > 0, l’équation ax² + bx + c = 0 a deux solutions ; si Δ = 0, une seule ; si Δ < 0, aucune solution réelle.',
      example: 'x² − 5x + 6 = 0 : Δ = 1 > 0, donc deux solutions.'
    },
    {
      type: 'formules',
      title: '',
      items: [
        { formula: 'Δ = b² − 4ac', legend: 'le discriminant' },
        { formula: 'x₁,₂ = (−b ± √Δ)/(2a)', legend: 'les deux racines si Δ > 0' },
        { formula: 'x₀ = −b/(2a)', legend: 'racine double si Δ = 0' },
        { formula: 'α = −b/(2a), β = f(α)', legend: 'sommet S(α ; β)' }
      ]
    },
    {
      type: 'methode',
      title: 'Résoudre ax² + bx + c = 0',
      steps: ['Calculer Δ = b² − 4ac.', 'Regarder le signe de Δ.', 'Appliquer la formule qui correspond.'],
      example: 'x² − 5x + 6 = 0 → Δ = 25 − 24 = 1 → x₁ = 2 et x₂ = 3.'
    },
    {
      type: 'exemple',
      title: 'Signe de f(x) = −x² + 4',
      statement: 'Étudier le signe de f(x) = −x² + 4 sur ℝ.',
      solution: 'Racines −2 et 2 ; a = −1 < 0, donc f(x) > 0 entre les racines : sur ]−2 ; 2[, et f(x) < 0 ailleurs.'
    },
    {
      type: 'tableau',
      title: 'Selon le signe de Δ',
      columns: ['Signe de Δ', 'Racines', 'Factorisation'],
      rows: [
        ['Δ > 0', '2 racines x₁ et x₂', 'a(x − x₁)(x − x₂)'],
        ['Δ = 0', '1 racine x₀', 'a(x − x₀)²'],
        ['Δ < 0', 'aucune', 'impossible']
      ]
    },
    { type: 'attention', title: '', items: ['Oublier le signe de **a** dans le tableau de signes.', 'Confondre −b/(2a) et b/(2a).'] },
    {
      type: 'exercices',
      title: '',
      items: [
        { question: 'Combien de racines a x² + 1 = 0 ?', answer: 'Aucune : Δ = −4 < 0.' },
        { question: 'Factorise x² − 5x + 6.', answer: '(x − 2)(x − 3).' }
      ]
    }
  ],
  beyondSources: ''
}

const HUGO = [
  'Demain, dès l’aube, à l’heure où blanchit la campagne,',
  'Je partirai. Vois-tu, je sais que tu m’attends.',
  'J’irai par la forêt, j’irai par la montagne.',
  'Je ne puis demeurer loin de toi plus longtemps.',
  '',
  'Je marcherai les yeux fixés sur mes pensées,',
  'Sans rien voir au dehors, sans entendre aucun bruit,',
  'Seul, inconnu, le dos courbé, les mains croisées,',
  'Triste, et le jour pour moi sera comme la nuit.',
  '',
  'Je ne regarderai ni l’or du soir qui tombe,',
  'Ni les voiles au loin descendant vers Harfleur,',
  'Et quand j’arriverai, je mettrai sur ta tombe',
  'Un bouquet de houx vert et de bruyère en fleur.'
]

export const DEMO_LECTURE: FicheContent = {
  label: 'Lecture linéaire',
  blocks: [
    {
      type: 'encadre',
      label: 'Contexte',
      text: 'Poème des **Contemplations** (1856) de Victor Hugo, écrit pour l’anniversaire de la mort de sa fille Léopoldine, noyée en 1843.'
    },
    { type: 'encadre', label: 'Problématique', text: 'Comment ce voyage, qui ressemble d’abord à un rendez-vous amoureux, se révèle-t-il être un pèlerinage de deuil ?' },
    { type: 'extrait', title: '« Demain, dès l’aube… »', author: 'Victor Hugo, Les Contemplations, livre IV (1856)', lines: HUGO },
    { type: 'partie', title: 'Un départ plein d’impatience', subtitle: 'Mouvement 1 · vers 1 à 4' },
    {
      type: 'analyse',
      title: '',
      items: [
        { quote: 'Demain, dès l’aube', device: 'Compléments de temps en gradation', meaning: 'Le départ est **immédiat** et décidé : impatience du poète.' },
        { quote: 'Vois-tu, je sais que tu m’attends', device: 'Apostrophe, tutoiement', meaning: 'Le destinataire semble vivant : on croit à un rendez-vous **amoureux**.' },
        { quote: 'J’irai par la forêt, j’irai par la montagne', device: 'Anaphore, futur', meaning: 'Rien n’arrêtera le poète : sa **détermination**.' }
      ]
    },
    { type: 'partie', title: 'Une marche coupée du monde', subtitle: 'Mouvement 2 · vers 5 à 8' },
    {
      type: 'analyse',
      title: '',
      items: [
        { quote: 'les yeux fixés sur mes pensées', device: 'Métaphore', meaning: 'Le poète est tourné vers l’intérieur : il ne voit rien du paysage.' },
        { quote: 'Seul, inconnu, le dos courbé, les mains croisées', device: 'Accumulation, rythme ralenti', meaning: 'Posture du **deuil** et de la prière.' },
        { quote: 'le jour pour moi sera comme la nuit', device: 'Antithèse, comparaison', meaning: 'Sa tristesse efface tout : le monde n’a plus de lumière.' }
      ]
    },
    { type: 'partie', title: 'La révélation finale', subtitle: 'Mouvement 3 · vers 9 à 12' },
    {
      type: 'analyse',
      title: '',
      items: [
        { quote: 'ni l’or du soir qui tombe', device: 'Métaphore, négation', meaning: 'Il refuse la beauté du paysage.' },
        { quote: 'je mettrai sur ta tombe', device: 'Chute (effet de surprise)', meaning: 'Le mot « tombe » révèle que la destinataire est **morte** : le rendez-vous était un recueillement.' }
      ]
    },
    {
      type: 'retenir',
      title: 'Bilan',
      items: ['Un poème construit sur une **chute** : le voyage amoureux devient un pèlerinage.', 'Le lyrisme du deuil : la douleur intime devient universelle.']
    },
    { type: 'encadre', label: 'Ouverture', text: 'On peut rapprocher ce poème de « À Villequier », autre poème du deuil dans le même recueil.' }
  ],
  beyondSources: ''
}

export const DEMO_HISTOIRE: FicheContent = {
  label: 'Fiche de cours',
  blocks: [
    {
      type: 'retenir',
      title: '',
      items: ['En 1789, la Révolution met fin à la **monarchie absolue** et à la société d’ordres.', 'Elle affirme des principes nouveaux : **liberté, égalité, souveraineté de la nation**.']
    },
    {
      type: 'chronologie',
      title: 'Les dates clés',
      items: [
        { date: '5 mai 1789', event: 'Ouverture des **États généraux** à Versailles.' },
        { date: '14 juillet 1789', event: 'Prise de la **Bastille** à Paris.' },
        { date: '4 août 1789', event: 'Abolition des **privilèges**.' },
        { date: '26 août 1789', event: '**Déclaration des droits de l’homme et du citoyen**.' },
        { date: '21 sept. 1792', event: 'Abolition de la monarchie : la **République** est proclamée le lendemain.' }
      ]
    },
    { type: 'partie', title: 'La fin de l’Ancien Régime', subtitle: '1789' },
    {
      type: 'etapes',
      title: 'Des causes à la révolution',
      steps: ['Crise financière', 'Convocation des États généraux', 'Le tiers état se proclame Assemblée nationale', 'Prise de la Bastille']
    },
    {
      type: 'definitions',
      title: 'Personnages clés',
      items: [
        { term: 'Louis XVI', definition: 'Roi de France de 1774 à 1792, guillotiné en janvier 1793.' },
        { term: 'Sieyès', definition: 'Député du tiers état, auteur de « Qu’est-ce que le tiers état ? ».' }
      ]
    },
    {
      type: 'citation',
      text: 'Les hommes naissent et demeurent libres et égaux en droits.',
      author: 'Déclaration des droits de l’homme et du citoyen, article 1er (1789)',
      comment: 'Elle affirme l’égalité de tous devant la loi : c’est la fin des privilèges.'
    },
    {
      type: 'carte',
      center: 'La Révolution française',
      branches: [
        { title: 'Causes', items: ['crise financière', 'idées des Lumières'] },
        { title: 'Événements', items: ['États généraux', 'prise de la Bastille'] },
        { title: 'Acteurs', items: ['tiers état', 'Louis XVI'] },
        { title: 'Héritage', items: ['DDHC', 'République'] }
      ]
    },
    {
      type: 'plan',
      title: 'Plan de composition possible',
      parts: [
        { title: 'Une révolution politique', points: ['La fin de la monarchie absolue', 'La souveraineté de la nation'] },
        { title: 'Une révolution sociale', points: ['La fin des privilèges', 'L’égalité devant la loi'] }
      ]
    },
    { type: 'astuce', title: '', items: ['« **5-14-4-26** » : mai, juillet, août, août — l’été 1789 dans l’ordre.'] }
  ],
  beyondSources: ''
}

export const DEMO_POEME: FicheContent = {
  label: 'Texte à apprendre',
  blocks: [
    { type: 'extrait', title: 'Demain, dès l’aube…', author: 'Victor Hugo (1856)', lines: HUGO },
    {
      type: 'astuce',
      title: 'Pour le retenir',
      items: [
        'Trois strophes = trois moments : **le départ**, **la marche**, **l’arrivée**.',
        'Chaque strophe commence par un futur : « Je partirai », « Je marcherai », « Je ne regarderai ».',
        'Récite une strophe à la fois, puis enchaîne-les.'
      ]
    }
  ],
  beyondSources: ''
}

export const DEMO_ANGLAIS: FicheContent = {
  label: 'Fiche vocabulaire',
  blocks: [
    {
      type: 'definitions',
      title: 'Vocabulary',
      items: [
        { term: 'to achieve', definition: 'réussir, accomplir' },
        { term: 'a skill', definition: 'une compétence' },
        { term: 'to look forward to + V-ing', definition: 'avoir hâte de' }
      ]
    },
    {
      type: 'propriete',
      label: 'Règle',
      title: 'Present perfect',
      text: 'have / has + participe passé : une action passée qui a un lien avec le présent.',
      example: 'I **have lived** here for ten years.'
    },
    {
      type: 'tableau',
      title: 'Verbes irréguliers',
      columns: ['Base', 'Prétérit', 'Participe passé', 'Traduction'],
      rows: [
        ['be', 'was / were', 'been', 'être'],
        ['go', 'went', 'gone', 'aller'],
        ['take', 'took', 'taken', 'prendre']
      ]
    },
    { type: 'exercices', title: 'Practice', items: [{ question: 'Traduis : « J’ai hâte de te voir. »', answer: 'I’m looking forward to seeing you.' }] }
  ],
  beyondSources: ''
}

export const DEMO_NSI: FicheContent = {
  label: 'Fiche de cours',
  blocks: [
    {
      type: 'definitions',
      title: '',
      items: [{ term: 'Recherche dichotomique', definition: 'Recherche dans une liste **triée** en coupant la zone de recherche en deux à chaque étape.' }]
    },
    {
      type: 'code',
      title: 'Recherche dichotomique',
      language: 'Python',
      code: 'def dichotomie(liste, x):\n    debut, fin = 0, len(liste) - 1\n    while debut <= fin:\n        milieu = (debut + fin) // 2\n        if liste[milieu] == x:\n            return milieu\n        elif liste[milieu] < x:\n            debut = milieu + 1\n        else:\n            fin = milieu - 1\n    return -1',
      explanation: 'À chaque tour, on compare x à l’élément du milieu et on garde la moitié où il peut se trouver. Complexité : **O(log n)**.'
    },
    {
      type: 'etapes',
      title: 'L’algorithme pas à pas',
      steps: [
        'Prendre l’élément du milieu de la zone de recherche.',
        'S’il est égal à x : on a trouvé, on renvoie sa position.',
        'S’il est plus petit que x : on cherche dans la moitié droite.',
        'Sinon on cherche dans la moitié gauche, et on recommence tant que la zone n’est pas vide.'
      ]
    },
    {
      type: 'tableau',
      title: 'Comparer les recherches',
      columns: ['Recherche', 'Liste', 'Complexité'],
      rows: [
        ['Séquentielle', 'quelconque', 'O(n)'],
        ['Dichotomique', 'triée', 'O(log n)']
      ]
    }
  ],
  beyondSources: ''
}
