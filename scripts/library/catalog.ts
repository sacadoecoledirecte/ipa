// Index de la bibliothèque de fiches (web-public/bibliotheque/) : la liste des matières et des chapitres,
// lue par le portail. Fabriqué au build et servi à la volée en développement (vite.web.config.ts).
// Les fiches invalides (JSON illisible) sont ignorées ici : scripts/library/check.mts les signale.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { LibChapitre, LibMatiere, LibNiveau, LibPrevu, LibraryIndex } from '../../src/shared/library'

const NOMS: Record<string, string> = { '6e': 'Sixième', '5e': 'Cinquième', '4e': 'Quatrième', '3e': 'Troisième', '2nde': 'Seconde', '1re': 'Première', tle: 'Terminale' }

/** Ce qui est prévu et pas encore écrit (affiché « bientôt » tant qu'aucune matière de ce groupe n'existe). */
const PREVU: Record<string, (LibPrevu & { ids: string[] })[]> = {
  '1re': [
    { nom: 'Allemand', detail: 'Langue vivante', voies: ['generale', 'technologique'], ids: ['allemand'] },
    {
      nom: 'Spécialités de la voie générale',
      detail: 'Maths, physique-chimie, SVT, SES, HGGSP, HLP, NSI, SI, LLCER, LLCA, arts…',
      voies: ['generale'],
      ids: ['maths', 'physique-chimie', 'svt', 'ses', 'hggsp', 'hlp', 'nsi', 'si']
    },
    {
      nom: 'Séries technologiques',
      detail: 'STMG, STI2D, STL, ST2S, STD2A, STHR, S2TMD, STAV',
      voies: ['technologique'],
      ids: ['stmg-management', 'stmg-sgn', 'stmg-droit-eco', 'sti2d-i2d', 'stl-biochimie-biologie', 'st2s-sts']
    },
    {
      nom: 'Matières générales du bac pro',
      detail: 'Français, histoire-géo-EMC, maths, physique-chimie, éco-gestion, éco-droit, PSE, arts appliqués',
      voies: ['professionnelle'],
      ids: ['francais-pro', 'histoire-geo-pro', 'maths-pro', 'pse']
    }
  ]
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

const dirs = (p: string): string[] => (existsSync(p) ? readdirSync(p).filter((d) => statSync(join(p, d)).isDirectory()) : [])

export function buildLibraryIndex(root: string): LibraryIndex {
  const niveaux: LibNiveau[] = []
  for (const niveau of dirs(root)) {
    const matieres: LibMatiere[] = []
    for (const id of dirs(join(root, niveau))) {
      const m = readJson(join(root, niveau, id, '_matiere.json')) as (Omit<LibMatiere, 'chapitres'> & { chapitres: string[] }) | null
      if (!m || !Array.isArray(m.chapitres)) continue
      const chapitres: LibChapitre[] = []
      for (const c of m.chapitres) {
        const f = readJson(join(root, niveau, id, `${c}.json`)) as (Partial<Omit<LibChapitre, 'videos'>> & { videos?: unknown[] }) | null
        if (!f || typeof f.titre !== 'string') continue
        chapitres.push({
          id: c,
          titre: f.titre,
          theme: typeof f.theme === 'string' ? f.theme : '',
          resume: typeof f.resume === 'string' ? f.resume : '',
          dureeMin: typeof f.dureeMin === 'number' ? f.dureeMin : 30,
          motsCles: Array.isArray(f.motsCles) ? f.motsCles : [],
          ...(Array.isArray(f.videos) && f.videos.length ? { videos: f.videos.length } : {})
        })
      }
      if (!chapitres.length) continue
      matieres.push({
        id,
        nom: m.nom,
        court: m.court,
        niveau,
        voies: m.voies,
        categorie: m.categorie,
        series: m.series ?? [],
        programme: m.programme,
        chapitres
      })
    }
    const have = new Set(matieres.map((m) => m.id))
    const prevu = (PREVU[niveau] ?? []).filter((p) => !p.ids.some((i) => have.has(i))).map(({ ids: _ids, ...p }) => p)
    if (matieres.length) niveaux.push({ id: niveau, nom: NOMS[niveau] ?? niveau, matieres, prevu })
  }
  return { format: 1, niveaux }
}
