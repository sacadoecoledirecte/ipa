// Trouver l'espace Pronote de son établissement :
//  - autour de soi : géolocalisation d'Index Éducation (via pawnote), triée par distance ;
//  - par nom, ville ou code postal : on cherche d'abord où se trouve l'établissement (annuaire de
//    l'Éducation nationale) ou la ville (API Géo de l'État), puis les espaces Pronote autour ;
//  - par adresse collée (« https://0920000a.index-education.net/pronote/eleve.html »).
// Toutes les requêtes passent par la plateforme (relais du site : server/proxy.mjs).

import * as pronote from 'pawnote'
import type { PronoteInstanceInfo, PronoteSchool } from '../../shared/types'
import { EdError } from '../ed/client'
import { platform } from '../platform'
import { pronoteFetcher } from './fetcher'
import { DEMO_URL } from './demo'
import { pronoteError } from './errors'

const ANNUAIRE =
  'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/records'
const GEO = 'https://geo.api.gouv.fr/communes'

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const STOP = new Set(['lycee', 'college', 'prive', 'public', 'general', 'technologique', 'professionnel', 'polyvalent', 'de', 'du', 'des', 'la', 'le', 'les', 'et', 'l', 'd', 'st', 'saint', 'sainte', 'lgt', 'lpo', 'lp', 'cite', 'scolaire', 'ensemble', 'etablissement'])

function tokens(s: string): string[] {
  return fold(s)
    .split(' ')
    .filter((t) => t.length > 1 && !STOP.has(t))
}

/** Part des mots de la recherche retrouvés dans le nom (0 à 1). */
function matchScore(query: string, name: string): number {
  const q = tokens(query)
  if (q.length === 0) return 0
  const n = tokens(name)
  return q.filter((t) => n.some((x) => x === t || (t.length >= 4 && x.startsWith(t)))).length / q.length
}

/** « COLLÈGE JULES VERNE » → « Collège Jules Verne ». */
function prettyName(raw: string): string {
  const small = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'sur', 'aux', 'à'])
  return raw
    .trim()
    .toLowerCase()
    .split(/(\s+|-|')/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join('')
    .replace(/\bLp\b/g, 'LP')
    .replace(/\bLgt\b/g, 'LGT')
    .replace(/\bLpo\b/g, 'LPO')
}

/**
 * Adresse d'un espace Pronote telle que pawnote l'attend (sans « eleve.html », sans paramètres) ;
 * null si ce n'est pas une adresse web.
 */
export function cleanPronoteUrl(input: string): string | null {
  let s = input.trim()
  if (!s) return null
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (!u.hostname.includes('.')) return null
  const parts = u.pathname.split('/').filter(Boolean)
  const i = parts.findIndex((p) => p.toLowerCase() === 'pronote')
  let path: string[]
  if (i >= 0) path = parts.slice(0, i + 1)
  else {
    path = parts.filter((p) => !/\.html?$/i.test(p))
    // Espace hébergé par Index Éducation : toujours /pronote.
    if (path.length === 0 && /\.index-education\.net$/i.test(u.hostname)) path = ['pronote']
  }
  return `https://${u.host.toLowerCase()}${path.length ? `/${path.join('/')}` : ''}`
}

function looksLikeUrl(q: string): boolean {
  return /^https?:\/\//i.test(q) || /\.(net|fr|com|org|eu)(\/|$)/i.test(q) || /index-education/i.test(q)
}

async function getJson<T>(url: string): Promise<T> {
  let res
  try {
    res = await platform().http({ url, method: 'GET', headers: { Accept: 'application/json' }, timeoutMs: 15_000 })
  } catch {
    throw new EdError('Recherche impossible : vérifie ta connexion internet.', 0)
  }
  if (res.status !== 200) throw new EdError(`Recherche impossible (HTTP ${res.status}).`, res.status)
  return JSON.parse(res.text) as T
}

async function around(latitude: number, longitude: number): Promise<pronote.GeolocatedInstance[]> {
  try {
    return await pronote.geolocation({ latitude, longitude }, pronoteFetcher())
  } catch (e) {
    throw pronoteError(e)
  }
}

function toSchool(g: pronote.GeolocatedInstance, city?: string): PronoteSchool {
  return {
    name: prettyName(g.name),
    url: cleanPronoteUrl(g.url) ?? g.url,
    city,
    postalCode: g.postalCode ? String(g.postalCode).padStart(5, '0') : undefined,
    distance: Number.isFinite(g.distance) ? Math.round(g.distance) : undefined
  }
}

export async function nearbySchools(latitude: number, longitude: number): Promise<PronoteSchool[]> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new EdError('Position invalide.', 400)
  }
  const list = await around(latitude, longitude)
  return list
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 40)
    .map((g) => toSchool(g))
}

interface Commune {
  nom: string
  centre?: { coordinates: [number, number] }
}

interface AnnuaireRecord {
  nom_etablissement?: string
  nom_commune?: string
  code_postal?: string
  latitude?: number
  longitude?: number
}

export async function searchSchools(query: string): Promise<PronoteSchool[]> {
  const q = query.trim().slice(0, 120)
  if (q.length < 2) return []
  if (q.toLowerCase() === 'demo' || q.toLowerCase() === 'démo') {
    return [{ name: 'Lycée de démonstration Sacado (compte de démonstration)', url: DEMO_URL, city: 'Sacado' }]
  }
  if (looksLikeUrl(q)) {
    const info = await checkInstance(q)
    return [{ name: info.name, url: info.url }]
  }

  // Où chercher : la ville (ou le code postal), et l'établissement lui-même dans l'annuaire de l'Éducation.
  const places: Array<{ lat: number; lon: number; city?: string; radius: number; byName: boolean }> = []
  const postal = q.match(/\b\d{5}\b/)?.[0]
  const words = q.replace(/\b\d{5}\b/, '').trim()
  const [communes, schools] = await Promise.all([
    getJson<Commune[]>(
      postal ? `${GEO}?codePostal=${postal}&fields=nom,centre&limit=3` : `${GEO}?nom=${encodeURIComponent(words)}&fields=nom,centre&boost=population&limit=2`
    ).catch(() => [] as Commune[]),
    words.length >= 3
      ? getJson<{ results?: AnnuaireRecord[] }>(
          // Recherche plein texte (nom, ville…) : « lycée richelieu rueil » trouve le Lycée Richelieu de Rueil.
          `${ANNUAIRE}?select=nom_etablissement,nom_commune,code_postal,latitude,longitude&limit=6&where=${encodeURIComponent(
            `"${words.replace(/"/g, ' ')}"${postal ? ` and code_postal="${postal}"` : ''}`
          )}`
        )
          .then((r) => r.results ?? [])
          .catch(() => [] as AnnuaireRecord[])
      : Promise.resolve([] as AnnuaireRecord[])
  ])
  // La ville d'abord (tout ce qui est autour), puis les établissements trouvés par leur nom.
  for (const c of communes.slice(0, 2)) {
    const [lon, lat] = c.centre?.coordinates ?? []
    if (typeof lat === 'number' && typeof lon === 'number') places.push({ lat, lon, city: c.nom, radius: 8_000, byName: false })
  }
  for (const s of schools) {
    if (typeof s.latitude === 'number' && typeof s.longitude === 'number') places.push({ lat: s.latitude, lon: s.longitude, city: s.nom_commune, radius: 1_500, byName: true })
  }
  if (places.length === 0) return []

  // Un appel par endroit (les établissements à moins d'un kilomètre partagent le même).
  const unique = places.filter((p, i) => places.findIndex((x) => Math.abs(x.lat - p.lat) < 0.01 && Math.abs(x.lon - p.lon) < 0.01) === i).slice(0, 3)
  const found = new Map<string, { school: PronoteSchool; score: number }>()
  const results = await Promise.allSettled(unique.map((p) => around(p.lat, p.lon).then((list) => ({ p, list }))))
  let failure: unknown = null
  for (const r of results) {
    if (r.status === 'rejected') {
      failure ??= r.reason
      continue
    }
    const { p, list } = r.value
    for (const g of list) {
      if (g.distance > p.radius) continue
      const name = matchScore(words || q, g.name)
      // Recherche par ville : tout ce qui est dans la ville ; par nom : seulement ce qui ressemble.
      if (p.byName && name === 0) continue
      const score = name * 10 + (p.byName ? 2 : 0) - g.distance / 10_000
      const school = toSchool(g, p.city)
      const prev = found.get(school.url)
      if (!prev || prev.score < score) found.set(school.url, { school, score })
    }
  }
  if (found.size === 0 && failure) throw pronoteError(failure)
  return [...found.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map((x) => x.school)
}

/** Vérifie une adresse Pronote (nom de l'établissement, ENT…). */
export async function checkInstance(input: string): Promise<PronoteInstanceInfo> {
  const url = cleanPronoteUrl(input)
  if (!url) throw new EdError('Cette adresse ne ressemble pas à une adresse Pronote.', 400)
  if (url === DEMO_URL) return { url, name: 'Lycée de démonstration Sacado', version: 'démo', ent: false, students: true }
  let info
  try {
    info = await pronote.instance(url, pronoteFetcher())
  } catch (e) {
    const err = pronoteError(e)
    if (err instanceof EdError) throw err
    throw new EdError('Aucun espace Pronote ne répond à cette adresse. Copie-la depuis la page de connexion de Pronote.', 404)
  }
  return {
    url,
    name: prettyName(info.name || 'Établissement'),
    version: info.version.join('.'),
    ent: !!info.casURL,
    students: info.accounts.length === 0 || info.accounts.some((a) => /eleve/i.test(a.path))
  }
}
