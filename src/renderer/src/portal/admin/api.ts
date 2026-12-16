// Page /admin : appels à l'API d'administration de la bibliothèque (server/contenu.mjs).
// Chaque modification est en ligne tout de suite ; la bibliothèque gardée dans la page est relue.

import type { LibChapitre, LibFiche, LibMatiere, LibNiveau } from '../../../../shared/library'
import type { SchemaDoc } from '../../../../shared/schema'
import { siteRequest } from '../../../../web/siteHttp'
import { reloadLibrary } from '../store'

export interface AdminChapitre extends LibChapitre {
  /** Date de la modification faite en ligne (absent : version livrée avec le site). */
  modifiee?: number
  /** Fiche d'origine supprimée (on peut la remettre). */
  supprimee?: boolean
}

export interface AdminMatiere extends Omit<LibMatiere, 'chapitres'> {
  chapitres: AdminChapitre[]
  modifiee?: number
  /** Matière créée en ligne (pas de version d'origine). */
  ajoutee?: boolean
  supprimee?: boolean
}

export interface AdminNiveau extends Omit<LibNiveau, 'matieres'> {
  matieres: AdminMatiere[]
}

export interface AdminIndex {
  niveaux: AdminNiveau[]
}

/** La fiche de matière telle qu'on l'envoie (les chapitres : leur ordre, par identifiant). */
export type MatiereInput = Omit<LibMatiere, 'chapitres' | 'id' | 'niveau'> & { chapitres: string[] }

/** Rangement d'une matière (explorateur) : catégories dans l'ordre, fiches dans l'ordre, catégorie de chaque fiche. */
export interface Rangement {
  categories: string[]
  chapitres: string[]
  themes: Record<string, string>
}

/** Une image ou un schéma de la banque. */
export interface Media {
  id: string
  kind: 'image' | 'schema'
  nom: string
  width: number
  height: number
  size: number
  modifie: number
  /** Les fiches qui l'utilisent (« 1re/nsi/… »). */
  fiches: string[]
}

export interface MediaFull extends Omit<Media, 'size' | 'fiches'> {
  schema?: SchemaDoc
  /** Image : data:image/… */
  data?: string
}

/** Un compte Sacado (liste de la page /admin/comptes). */
export interface Compte {
  id: string
  email: string
  prenom: string
  niveau: string
  voie: string
  creeLe: number
  vuLe: number
  verifie: boolean
  /** « site » : adresse de la configuration (toujours administrateur) ; « compte » : choisi ici. */
  admin: 'site' | 'site-a-confirmer' | 'compte' | null
  moi: boolean
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let r
  try {
    r = await siteRequest<T & { error?: string }>(`/api/admin/${path}`, body === undefined ? {} : { body })
  } catch {
    throw new Error('Pas de connexion à internet : réessaie dans un moment.')
  }
  if (!r.ok) throw new Error(r.data?.error ?? `Le serveur ne répond pas (${r.status}).`)
  if (body !== undefined) reloadLibrary()
  return r.data
}

export const adminApi = {
  index: (): Promise<AdminIndex> => call<AdminIndex>('bibliotheque'),
  saveMatiere: (niveau: string, id: string, matiere: MatiereInput, nouvelle = false): Promise<{ matiere: MatiereInput }> =>
    call('matiere', { niveau, id, matiere, nouvelle }),
  deleteMatiere: (niveau: string, id: string): Promise<unknown> => call('matiere/supprimer', { niveau, id }),
  saveFiche: (niveau: string, matiere: string, id: string, fiche: LibFiche, nouvelle = false): Promise<{ fiche: LibFiche }> =>
    call('fiche', { niveau, matiere, id, fiche, nouvelle }),
  deleteFiche: (niveau: string, matiere: string, id: string): Promise<unknown> => call('fiche/supprimer', { niveau, matiere, id }),
  renameCategorie: (niveau: string, matiere: string, ancien: string, nouveau: string): Promise<{ fiches: number }> =>
    call('categorie', { niveau, matiere, ancien, nouveau }),
  /** Revenir à la version livrée avec le site (« 1re/francais » ou « 1re/francais/zola-pot-bouille »). */
  restore: (path: string): Promise<unknown> => call('restaurer', { path }),
  ranger: (niveau: string, matiere: string, r: Rangement): Promise<{ matiere: MatiereInput & { themes?: Record<string, string> } }> =>
    call('ranger', { niveau, matiere, ...r }),

  medias: (): Promise<{ medias: Media[] }> => call('medias'),
  media: (id: string): Promise<MediaFull> => call(`media?id=${encodeURIComponent(id)}`),
  saveImage: (o: { id?: string; nom: string; data: string; width: number; height: number }): Promise<{ media: Media }> => call('media', o),
  saveSchema: (o: { id?: string; nom: string; schema: SchemaDoc }): Promise<{ media: Media }> => call('media', o),
  renameMedia: (id: string, nom: string): Promise<unknown> => call('media/nom', { id, nom }),
  deleteMedia: (id: string): Promise<unknown> => call('media/supprimer', { id }),

  comptes: (): Promise<{ comptes: Compte[] }> => call('comptes'),
  setAdmin: (id: string, admin: boolean): Promise<unknown> => call('compte/admin', { id, admin }),
  deleteCompte: (id: string): Promise<unknown> => call('compte/supprimer', { id })
}

/** La fiche telle qu'elle est en ligne maintenant (sans cache). */
export async function fetchFiche(niveau: string, matiere: string, chapitre: string): Promise<LibFiche> {
  const r = await siteRequest<LibFiche & { error?: string }>(`/bibliotheque/${niveau}/${matiere}/${chapitre}.json?t=${Date.now()}`)
  if (!r.ok) throw new Error(r.data?.error ?? `Fiche introuvable (${r.status}).`)
  return r.data
}

/** « Théâtre du XVIIe siècle » → « theatre-du-xviie-siecle ». */
export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
    .replace(/-+$/g, '')
}
