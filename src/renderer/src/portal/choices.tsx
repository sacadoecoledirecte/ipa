// Les choix du portail avec leur icône, pour le sélecteur (Picker.tsx) : classes, voies, séries,
// spécialités, langues.

import type { ReactNode } from 'react'
import { Briefcase, ChefHat, Cpu, FlaskConical, GraduationCap, HeartPulse, Music, Palette, Sprout, Wrench } from 'lucide-react'
import { LANGUES, NIVEAUX, SERIES, SPECIALITES, VOIES, type Voie } from '../../../shared/library'
import { subjectColor, subjectLook } from './Illustrations'
import type { PickOption } from './Picker'

const TINTS = ['var(--pt-mint)', 'var(--pt-sky)', 'var(--pt-pink)', 'var(--pt-lemon)', 'var(--pt-lilac)', 'var(--pt-peach)']

/** Les classes, de la 6e à la terminale. `ready` : celles qui ont des fiches (les autres : « bientôt »). */
export function niveauOptions(ready?: Set<string>, long = false): PickOption[] {
  return NIVEAUX.map((n) => ({
    id: n.id,
    label: long ? n.nom : n.id,
    hint: long ? undefined : ready && !ready.has(n.id) ? 'bientôt' : undefined
  }))
}

const VOIE_ICONS: Record<Voie, ReactNode> = {
  generale: <GraduationCap />,
  technologique: <Cpu />,
  professionnelle: <Wrench />
}

export function voieOptions(): PickOption[] {
  return (Object.keys(VOIES) as Voie[]).map((v, i) => ({ id: v, label: VOIES[v].replace('Voie ', ''), icon: VOIE_ICONS[v], tint: TINTS[i + 1] }))
}

const SERIE_ICONS: Record<string, ReactNode> = {
  STMG: <Briefcase />,
  STI2D: <Cpu />,
  STL: <FlaskConical />,
  ST2S: <HeartPulse />,
  STD2A: <Palette />,
  STHR: <ChefHat />,
  S2TMD: <Music />,
  STAV: <Sprout />
}

export function serieOptions(): PickOption[] {
  return SERIES.map((s, i) => ({ id: s.id, label: s.nom, icon: SERIE_ICONS[s.id], tint: TINTS[i % TINTS.length] }))
}

/** Une matière : son pictogramme et sa couleur (les mêmes que sur ses cartes). */
export function subjectIcon(id: string): { icon: ReactNode; tint: string } {
  const Icon = subjectLook(id).icon
  return { icon: <Icon />, tint: subjectColor(id) }
}

export function specialiteOptions(written?: Set<string>): PickOption[] {
  return SPECIALITES.map((s) => ({ id: s.id, label: s.nom, ...subjectIcon(s.id), hint: written && !written.has(s.id) ? 'fiches bientôt' : undefined }))
}

const LANGUE_TAGS: Record<string, string> = { anglais: 'EN', espagnol: 'ES', allemand: 'DE', italien: 'IT', portugais: 'PT', chinois: '中', arabe: 'ع', autre: '…' }

export function langueOptions(): PickOption[] {
  return LANGUES.map((l, i) => ({
    id: l.id,
    label: l.nom,
    icon: <b className="pk-tag">{LANGUE_TAGS[l.id] ?? l.nom.slice(0, 2)}</b>,
    tint: TINTS[i % TINTS.length]
  }))
}
