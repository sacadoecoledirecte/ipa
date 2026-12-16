// Illustrations du portail (style « Couleurs ») : dessinées en SVG ici même, sans image à télécharger.
// - HeroArt : la grande scène de l'accueil (le sac Sacado, des livres, un crayon) ;
// - Spot : petites illustrations des sections (idée, cible, minuteur, cadenas, livres, notes, calendrier, vidéo) ;
// - SubjectArt : le visuel d'une matière (sa couleur, son pictogramme), et subjectColor pour ses cartes.
//   Couleur et icônes peuvent être choisies depuis la page /admin (une icône de la liste ICONES, un emoji ou
//   une image) ; sinon, celles prévues ici pour chaque matière.

import type { ReactNode } from 'react'
import {
  Activity,
  Atom,
  Award,
  Banknote,
  Binary,
  Bird,
  BookMarked,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  Brush,
  Bug,
  Building2,
  Calculator,
  Camera,
  Castle,
  ChartLine,
  ChefHat,
  Church,
  Clapperboard,
  Code2,
  Coins,
  Compass,
  Cpu,
  Crown,
  Database,
  Dna,
  Drama,
  Droplets,
  Dumbbell,
  Earth,
  Factory,
  Feather,
  Film,
  Flag,
  FlaskConical,
  Gavel,
  Globe2,
  GraduationCap,
  Guitar,
  Handshake,
  Headphones,
  Heart,
  HeartPulse,
  Hourglass,
  Infinity as InfinityIcon,
  Landmark,
  Languages,
  Leaf,
  Library,
  Lightbulb,
  type LucideIcon,
  Magnet,
  Map as MapIcon,
  Medal,
  Megaphone,
  MessageCircle,
  Mic,
  Microscope,
  Monitor,
  Mountain,
  Music,
  Network,
  Newspaper,
  NotebookPen,
  Orbit,
  Palette,
  Percent,
  PenLine,
  Pi,
  Plane,
  Puzzle,
  Pyramid,
  Recycle,
  Rocket,
  Ruler,
  Scale,
  Scroll,
  Shapes,
  Shield,
  Sigma,
  Sparkles,
  Sprout,
  Star,
  Stethoscope,
  Sun,
  Swords,
  Telescope,
  Terminal,
  Thermometer,
  TreePine,
  Trophy,
  Users,
  Variable,
  Vote,
  Wind,
  Wrench,
  Zap
} from 'lucide-react'
import type { LibIcone, LibMatiere } from '../../../shared/library'

const INK = '#18120c'
const CREAM = '#fff8ef'
const ORANGE = '#ff6b2c'
const YELLOW = '#ffb020'

export const PASTELS = {
  mint: '#c8f0d6',
  sky: '#cfe2ff',
  pink: '#ffd9e6',
  lemon: '#fff0a8',
  lilac: '#e6dcff',
  peach: '#ffe1cc'
} as const
export type Pastel = keyof typeof PASTELS

/** Les pictogrammes qu'on peut choisir pour une matière (page /admin), par leur nom. */
export const ICONES: Record<string, LucideIcon> = {
  Sigma, Calculator, Pi, Percent, Variable, InfinityIcon, Shapes, Ruler, Compass, ChartLine,
  FlaskConical, Atom, Microscope, Dna, Leaf, Sprout, TreePine, Bug, Bird, Magnet, Zap, Thermometer, Droplets, Wind, Sun, Orbit, Telescope, Rocket,
  Globe2, Earth, MapIcon, Mountain, Landmark, Scroll, Castle, Pyramid, Crown, Swords, Shield, Flag, Hourglass,
  Scale, Gavel, Vote, Handshake, Users, Newspaper, Megaphone, Church,
  Feather, PenLine, NotebookPen, BookOpen, BookMarked, Library, Drama, Languages, MessageCircle, Mic,
  Code2, Terminal, Binary, Cpu, Database, Network, Bot, Monitor, Wrench, Factory,
  Coins, Banknote, Briefcase, Building2,
  Palette, Brush, Camera, Film, Clapperboard, Music, Guitar, Headphones,
  Dumbbell, Trophy, Medal, Activity, HeartPulse, Stethoscope, Heart, ChefHat, Plane,
  GraduationCap, Lightbulb, Brain, Puzzle, Star, Award, Sparkles, Recycle
}

interface SubjectLook {
  color: Pastel
  icon: LucideIcon
  icon2: LucideIcon
  /** Icônes choisies depuis la page /admin (emoji ou image, ou un pictogramme de la liste). */
  custom?: LibIcone
  custom2?: LibIcone
}

const LOOKS: Record<string, SubjectLook> = {
  maths: { color: 'sky', icon: Sigma, icon2: Calculator },
  'maths-commun': { color: 'sky', icon: Calculator, icon2: Sigma },
  'maths-techno': { color: 'sky', icon: Calculator, icon2: ChartLine },
  'physique-chimie': { color: 'mint', icon: FlaskConical, icon2: Atom },
  svt: { color: 'mint', icon: Leaf, icon2: Dna },
  'enseignement-scientifique': { color: 'lemon', icon: Telescope, icon2: Atom },
  ses: { color: 'lemon', icon: ChartLine, icon2: Scale },
  hggsp: { color: 'peach', icon: Globe2, icon2: Landmark },
  histoire: { color: 'peach', icon: Landmark, icon2: Scroll },
  geographie: { color: 'mint', icon: Globe2, icon2: MapIcon },
  'histoire-geo-techno': { color: 'peach', icon: MapIcon, icon2: Landmark },
  nsi: { color: 'lilac', icon: Code2, icon2: Sparkles },
  francais: { color: 'pink', icon: Feather, icon2: BookOpen },
  'francais-bac': { color: 'pink', icon: PenLine, icon2: BookOpen },
  anglais: { color: 'lilac', icon: Languages, icon2: MessageCircle },
  espagnol: { color: 'pink', icon: MessageCircle, icon2: Languages },
  allemand: { color: 'lemon', icon: Languages, icon2: MessageCircle },
  emc: { color: 'sky', icon: Scale, icon2: Landmark },
  hlp: { color: 'lilac', icon: Brain, icon2: Feather },
  si: { color: 'sky', icon: Wrench, icon2: Cpu },
  llcer: { color: 'pink', icon: Languages, icon2: BookOpen },
  llca: { color: 'lemon', icon: Scroll, icon2: Landmark },
  arts: { color: 'pink', icon: Palette, icon2: Music },
  'biologie-ecologie': { color: 'mint', icon: Sprout, icon2: Bird },
  eppcs: { color: 'peach', icon: Dumbbell, icon2: Trophy }
}

const FALLBACK: SubjectLook = { color: 'peach', icon: BookOpen, icon2: Sparkles }

/** Ce qu'il faut pour dessiner une matière : son identifiant, et ce qui a été choisi pour elle en ligne. */
type MatiereLook = Pick<LibMatiere, 'id'> & Partial<Pick<LibMatiere, 'couleur' | 'icone' | 'icone2'>>

export function subjectLook(m: string | MatiereLook): SubjectLook {
  const o = typeof m === 'string' ? { id: m } : m
  const base = LOOKS[o.id] ?? FALLBACK
  const lucide = (i: LibIcone | undefined): LucideIcon | undefined => (i && 'lucide' in i ? ICONES[i.lucide] : undefined)
  return {
    color: o.couleur && o.couleur in PASTELS ? o.couleur : base.color,
    icon: lucide(o.icone) ?? base.icon,
    icon2: lucide(o.icone2) ?? base.icon2,
    custom: o.icone && !('lucide' in o.icone) ? o.icone : undefined,
    custom2: o.icone2 && !('lucide' in o.icone2) ? o.icone2 : undefined
  }
}

/** Couleur d'une matière pour le fond de ses cartes : une variable CSS (pastel en clair, teinte sombre en sombre). */
export function subjectColor(m: string | MatiereLook): string {
  return `var(--pt-${subjectLook(m).color})`
}

/** Une icône choisie en ligne : emoji ou image (les pictogrammes de la liste sont dessinés directement). */
export function CustomIcon({ icone, size, className = '' }: { icone: LibIcone; size: number; className?: string }): ReactNode {
  if ('emoji' in icone)
    return (
      <span className={`pt-custom-icon ${className}`} style={{ fontSize: size * 0.82, lineHeight: 1, width: size, height: size }} aria-hidden="true">
        {icone.emoji}
      </span>
    )
  if ('image' in icone) return <img className={`pt-custom-icon ${className}`} src={icone.image} width={size} height={size} alt="" aria-hidden="true" />
  const Icon = ICONES[icone.lucide] ?? BookOpen
  return <Icon className={className} size={size} />
}

/** Visuel d'une matière : une pastille de couleur, une forme, et son pictogramme. */
export function SubjectArt({ id, m, size = 64 }: { id: string; m?: MatiereLook; size?: number }): ReactNode {
  const look = subjectLook(m ?? id)
  const Icon = look.icon
  return (
    <span className="pt-art-subject" style={{ width: size, height: size, background: INK }} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <circle cx="50" cy="13" r="9" fill={YELLOW} />
        <path d="M6 46c6-10 18-12 26-6s20 6 26-2v26H6z" fill={PASTELS[look.color]} opacity=".9" />
        <path d="M13 13l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill={CREAM} />
      </svg>
      {look.custom ? (
        <CustomIcon icone={look.custom} size={size * 0.46} className="pt-art-icon" />
      ) : (
        <Icon className="pt-art-icon" size={size * 0.42} strokeWidth={2.2} color={CREAM} />
      )}
    </span>
  )
}

/** Grand pictogramme de matière pour une page (en-tête de la matière). */
export function SubjectBanner({ id, m }: { id: string; m?: MatiereLook }): ReactNode {
  const look = subjectLook(m ?? id)
  const A = look.icon
  const B = look.icon2
  return (
    <svg className="pt-art-banner" viewBox="0 0 220 160" aria-hidden="true">
      <circle cx="160" cy="58" r="48" fill={YELLOW} />
      <rect x="36" y="36" width="110" height="110" rx="34" fill={INK} transform="rotate(-6 91 91)" />
      <rect x="120" y="92" width="72" height="56" rx="20" fill={CREAM} stroke={INK} strokeWidth="4" transform="rotate(8 156 120)" />
      {look.custom ? (
        <foreignObject x={56} y={54} width={70} height={70}>
          <CustomIcon icone={look.custom} size={70} />
        </foreignObject>
      ) : (
        <A x={58} y={56} size={66} color={CREAM} strokeWidth={2} />
      )}
      {look.custom2 ? (
        <foreignObject x={136} y={100} width={40} height={40}>
          <CustomIcon icone={look.custom2} size={40} />
        </foreignObject>
      ) : (
        <B x={137} y={101} size={38} color={INK} strokeWidth={2.4} />
      )}
      <path d="M28 24l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill={INK} />
      <circle cx="204" cy="140" r="6" fill={INK} />
    </svg>
  )
}

/** Scène de l'accueil : le sac Sacado, une pile de livres, un crayon, des étincelles. */
export function HeroArt(): ReactNode {
  return (
    <svg className="pt-art-hero" viewBox="0 0 440 360" role="img" aria-label="Un sac à dos plein de fiches, une pile de livres et un crayon">
      <circle cx="300" cy="120" r="112" fill={YELLOW} />
      {/* pile de livres */}
      <g stroke={INK} strokeWidth="6" strokeLinejoin="round">
        <rect x="34" y="262" width="170" height="40" rx="10" fill={PASTELS.sky} />
        <rect x="48" y="222" width="150" height="40" rx="10" fill={PASTELS.pink} transform="rotate(-4 123 242)" />
        <rect x="40" y="184" width="140" height="38" rx="10" fill={PASTELS.mint} transform="rotate(3 110 203)" />
      </g>
      <g stroke={INK} strokeWidth="5" strokeLinecap="round">
        <path d="M60 282h90M70 242h84M62 203h70" opacity=".55" />
      </g>
      {/* le sac */}
      <g stroke={INK} strokeWidth="6" strokeLinejoin="round">
        <path d="M232 120c0-34 24-56 58-56s58 22 58 56" fill="none" />
        <rect x="206" y="112" width="168" height="196" rx="46" fill={CREAM} />
        <path d="M206 168c30 18 138 18 168 0" fill="none" />
        <rect x="240" y="214" width="100" height="70" rx="22" fill={ORANGE} />
        <rect x="278" y="152" width="24" height="30" rx="7" fill={YELLOW} />
      </g>
      {/* fiche qui dépasse */}
      <g transform="rotate(-10 250 100)" stroke={INK} strokeWidth="5">
        <rect x="222" y="62" width="70" height="86" rx="10" fill="#fff" />
        <path d="M236 84h40M236 100h30M236 116h36" strokeLinecap="round" />
        <path d="M262 128l8 8 14-18" fill="none" stroke={ORANGE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {/* crayon */}
      <g transform="rotate(38 396 250)" stroke={INK} strokeWidth="5" strokeLinejoin="round">
        <rect x="380" y="170" width="30" height="120" rx="6" fill={YELLOW} />
        <path d="M380 290l15 32 15-32z" fill={CREAM} />
        <rect x="380" y="160" width="30" height="16" rx="5" fill={PASTELS.pink} />
      </g>
      {/* étincelles */}
      <path d="M120 60l7 18 18 7-18 7-7 18-7-18-18-7 18-7z" fill={CREAM} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M400 46l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill={INK} />
      <circle cx="180" cy="120" r="8" fill={INK} />
      <circle cx="420" cy="330" r="7" fill={CREAM} stroke={INK} strokeWidth="4" />
    </svg>
  )
}

export type SpotName = 'idee' | 'cible' | 'minuteur' | 'cadenas' | 'livres' | 'notes' | 'calendrier' | 'video'

/** Petite illustration de section (environ 120 × 100). */
export function Spot({ name, className = '' }: { name: SpotName; className?: string }): ReactNode {
  return (
    <svg className={`pt-art-spot ${className}`} viewBox="0 0 160 130" aria-hidden="true">
      <circle cx="96" cy="58" r="50" fill={YELLOW} opacity=".9" />
      <g stroke={INK} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">{SPOTS[name]}</g>
      <path d="M22 18l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill={INK} stroke="none" />
    </svg>
  )
}

const SPOTS: Record<SpotName, ReactNode> = {
  idee: (
    <>
      <path d="M80 98c0-12-18-20-18-42a26 26 0 0 1 52 0c0 22-18 30-18 42z" fill={CREAM} />
      <rect x="76" y="98" width="24" height="16" rx="5" fill={ORANGE} />
      <path d="M88 26V12M120 40l10-8M56 40l-10-8M128 64h14M34 64h14" />
    </>
  ),
  cible: (
    <>
      <circle cx="80" cy="70" r="44" fill={CREAM} />
      <circle cx="80" cy="70" r="28" fill={ORANGE} />
      <circle cx="80" cy="70" r="12" fill={CREAM} />
      <path d="M80 70l50-40M118 26l14 2-2 14" fill="none" />
    </>
  ),
  minuteur: (
    <>
      <circle cx="80" cy="74" r="44" fill={CREAM} />
      <path d="M80 74V46M80 74l18 12M68 18h24M80 18v12" fill="none" />
      <path d="M80 30a44 44 0 0 1 44 44H80z" fill={ORANGE} opacity=".85" />
    </>
  ),
  cadenas: (
    <>
      <path d="M58 58V42a22 22 0 0 1 44 0v16" fill="none" />
      <rect x="44" y="56" width="72" height="60" rx="16" fill={ORANGE} />
      <circle cx="80" cy="82" r="7" fill={CREAM} />
      <path d="M80 89v10" />
    </>
  ),
  livres: (
    <>
      <rect x="30" y="88" width="100" height="24" rx="7" fill={PASTELS.sky} />
      <rect x="38" y="62" width="88" height="24" rx="7" fill={PASTELS.pink} transform="rotate(-5 82 74)" />
      <rect x="34" y="38" width="80" height="24" rx="7" fill={PASTELS.mint} transform="rotate(4 74 50)" />
    </>
  ),
  notes: (
    <>
      <rect x="34" y="22" width="92" height="96" rx="14" fill={CREAM} />
      <path d="M50 96l20-24 16 12 24-34" fill="none" stroke={ORANGE} strokeWidth="7" />
      <path d="M50 44h28M50 58h18" />
    </>
  ),
  calendrier: (
    <>
      <rect x="32" y="30" width="96" height="86" rx="16" fill={CREAM} />
      <path d="M32 54h96M56 20v20M104 20v20" />
      <path d="M58 84l14 14 28-30" fill="none" stroke={ORANGE} strokeWidth="7" />
    </>
  ),
  video: (
    <>
      <rect x="24" y="30" width="112" height="76" rx="16" fill={CREAM} />
      <path d="M70 52v32l28-16z" fill={ORANGE} />
      <path d="M56 120h48" />
    </>
  )
}
