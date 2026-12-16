// Bibliothèque de fiches modifiable depuis le site par un compte administrateur (page /admin du portail).
//
// - Les fiches livrées avec le site (web-public/bibliotheque/, index fabriqué au build) restent la base.
//   Chaque modification faite en ligne est rangée dans la table lib_edits (migration 0007) et passe par-dessus :
//   matière ajoutée, renommée, recolorée, avec ses catégories et l'ordre de ses chapitres ; fiche ajoutée,
//   modifiée (texte, mise en page, quiz, vidéos) ou supprimée. Rien à republier : c'est en ligne tout de suite.
// - « Revenir à l'original » efface la ligne : la version livrée avec le site revient.
// - Administrateurs : les adresses de la variable ADMIN_EMAILS (secret du Worker, séparées par des virgules),
//   seulement si l'adresse du compte a été confirmée par le code envoyé par e-mail ; elles le restent toujours.
//   npx wrangler@4 secret put ADMIN_EMAILS
//   Et les comptes choisis depuis la page /admin/comptes (colonne users.admin, migration 0008).
// - Banque d'illustrations (table lib_media, migration 0008) : images envoyées et schémas dessinés sur la page
//   /admin, servis à /bibliotheque/medias/<id> ; une fiche les cite par leur identifiant (bloc « figure »).
// - Le Worker sert l'index et les fiches avec ces modifications (serveLibrary) ; les fiches restent réservées aux
//   élèves connectés.

import { normalizeFiche } from '../src/shared/fiche.ts'
import { SCHEMA_MAX_CHARS, cleanSchema, schemaToSvg } from '../src/shared/schema.ts'
import { ApiError, clip, json, list, rec } from './common.mjs'

const NIVEAUX = ['6e', '5e', '4e', '3e', '2nde', '1re', 'tle']
const NOMS = { '6e': 'Sixième', '5e': 'Cinquième', '4e': 'Quatrième', '3e': 'Troisième', '2nde': 'Seconde', '1re': 'Première', tle: 'Terminale' }
const VOIES = ['generale', 'technologique', 'professionnelle']
const CATEGORIES = ['tronc-commun', 'specialite', 'option']
const COULEURS = ['mint', 'sky', 'pink', 'lemon', 'lilac', 'peach']
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** Image d'icône : PNG, JPEG, WebP ou SVG, affichée avec <img> (un SVG n'y exécute rien). ~30 Ko au plus. */
const IMAGE = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/
const IMAGE_MAX = 40_000

/** Image de la banque : PNG ou JPEG (lisibles aussi par le PDF), réduite par la page avant l'envoi. ~1 Mo au plus. */
const MEDIA_IMAGE = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+=*)$/
const MEDIA_IMAGE_MAX = 1_450_000
const MEDIA_ID = /^[a-z0-9]{6,32}$/

export const ADMIN_BODY_LIMITS = { '/admin/fiche': 900_000, '/admin/matiere': 120_000, '/admin/ranger': 120_000, '/admin/media': 1_600_000 }

/** Adresses des administrateurs. @param {any} env @returns {Set<string>} */
export function adminEmails(env) {
  return new Set(
    String(env?.ADMIN_EMAILS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  )
}

/**
 * Administrateur : une adresse de ADMIN_EMAILS confirmée par e-mail, ou un compte choisi depuis la page /admin.
 * @param {Set<string>} emails @param {Record<string, any> | null | undefined} row (ligne de la table users)
 */
export function isAdminWith(emails, row) {
  if (!row) return false
  if (Number(row.admin) === 1) return true
  return !!row.verified_at && emails.has(String(row.email).toLowerCase())
}

/** @param {any} env @param {Record<string, any> | null | undefined} row */
export function isAdmin(env, row) {
  return isAdminWith(adminEmails(env), row)
}

// ------------------------------------------------------------ Lecture

/** Un fichier du site (dist-web), lu par le Worker. @param {any} env @param {string} origin @param {string} path */
async function asset(env, origin, path) {
  const res = await env.ASSETS.fetch(new Request(new URL(path, origin)))
  if (!res.ok) return null
  try {
    return await res.json()
  } catch {
    return null
  }
}

/** @param {any} env @param {string} origin @returns {Promise<{ format: 1, niveaux: any[] }>} */
async function baseIndex(env, origin) {
  const idx = await asset(env, origin, '/bibliotheque/index.json')
  return idx && Array.isArray(idx.niveaux) ? idx : { format: 1, niveaux: [] }
}

/** @param {D1Database} db */
async function allEdits(db) {
  const { results } = await db.prepare('SELECT path, kind, summary, updated_at FROM lib_edits').all()
  /** @type {Map<string, any>} */ const fiches = new Map()
  /** @type {Map<string, any>} */ const matieres = new Map()
  /** @type {Map<string, number>} */ const dates = new Map()
  for (const r of results ?? []) {
    let s = null
    try {
      s = r.summary ? JSON.parse(String(r.summary)) : null
    } catch {
      s = null
    }
    ;(r.kind === 'fiche' ? fiches : matieres).set(String(r.path), s)
    dates.set(String(r.path), Number(r.updated_at))
  }
  return { fiches, matieres, dates }
}

/** Ce qu'une matière garde dans l'index (sans ses chapitres), d'après sa fiche de matière. @param {any} m */
function matiereFields(m) {
  return {
    nom: m.nom,
    court: m.court,
    voies: m.voies,
    categorie: m.categorie,
    series: m.series ?? [],
    programme: m.programme,
    ...(m.categories?.length ? { categories: m.categories } : {}),
    ...(m.couleur ? { couleur: m.couleur } : {}),
    ...(m.icone ? { icone: m.icone } : {}),
    ...(m.icone2 ? { icone2: m.icone2 } : {})
  }
}

/**
 * L'index de la bibliothèque avec les modifications. `admin` : aussi les matières sans chapitre (une matière
 * qu'on vient de créer), et ce qui a été modifié en ligne (pour la page /admin).
 * @param {any} env @param {string} origin @param {boolean} [admin]
 */
export async function mergedIndex(env, origin, admin = false) {
  const [base, edits] = await Promise.all([baseIndex(env, origin), env.DB ? allEdits(env.DB) : null])
  if (!edits || (!edits.fiches.size && !edits.matieres.size)) {
    if (!admin) return base
  }
  const { fiches, matieres, dates } = edits ?? { fiches: new Map(), matieres: new Map(), dates: new Map() }
  /** @type {Map<string, any>} */ const baseByKey = new Map()
  /** @type {Map<string, any[]>} */ const prevu = new Map()
  for (const n of base.niveaux) {
    prevu.set(n.id, n.prevu ?? [])
    for (const m of n.matieres) baseByKey.set(`${n.id}/${m.id}`, m)
  }
  const keys = [...new Set([...baseByKey.keys(), ...matieres.keys()])]
  /** @type {Map<string, any[]>} */ const byNiveau = new Map()
  for (const key of keys) {
    const [niveau, id] = key.split('/')
    const baseM = baseByKey.get(key)
    const edit = matieres.get(key)
    if (matieres.has(key) && edit === null) {
      if (admin && baseM) (byNiveau.get(niveau) ?? byNiveau.set(niveau, []).get(niveau)).push({ id, niveau, ...matiereFields(baseM), chapitres: [], supprimee: true })
      continue
    }
    const m = edit ?? baseM
    if (!m) continue
    const ids = edit ? list(edit.chapitres) : baseM.chapitres.map((/** @type {any} */ c) => c.id)
    // Catégorie choisie dans l'explorateur de la page /admin (sans recopier la fiche).
    const themes = rec(edit?.themes)
    /** @param {any} c */
    const withTheme = (c) => (typeof themes[c.id] === 'string' ? { ...c, theme: themes[c.id] } : c)
    const chapitres = []
    for (const cid of ids) {
      const fp = `${key}/${cid}`
      if (fiches.has(fp)) {
        const s = fiches.get(fp)
        if (s) chapitres.push(withTheme({ id: cid, ...s, ...(admin ? { modifiee: dates.get(fp) } : {}) }))
        continue
      }
      const c = baseM?.chapitres.find((/** @type {any} */ x) => x.id === cid)
      if (c) chapitres.push(withTheme(c))
    }
    // Fiches ajoutées en ligne qui ne sont pas (plus) dans la liste de la matière : à la fin.
    for (const [fp, s] of fiches) {
      const cid = fp.slice(key.length + 1)
      if (s && fp.startsWith(`${key}/`) && !cid.includes('/') && !ids.includes(cid)) chapitres.push(withTheme({ id: cid, ...s, ...(admin ? { modifiee: dates.get(fp) } : {}) }))
    }
    // Page /admin : les fiches d'origine supprimées, pour pouvoir les remettre.
    if (admin && baseM) {
      for (const c of baseM.chapitres) if (fiches.has(`${key}/${c.id}`) && fiches.get(`${key}/${c.id}`) === null) chapitres.push({ ...c, supprimee: true })
    }
    if (!chapitres.some((c) => !c.supprimee) && !admin) continue
    const out = { id, niveau, ...matiereFields(m), chapitres, ...(admin ? { modifiee: matieres.has(key) ? dates.get(key) : undefined, ajoutee: !baseM } : {}) }
    ;(byNiveau.get(niveau) ?? byNiveau.set(niveau, []).get(niveau)).push(out)
  }
  const niveaux = NIVEAUX.filter((n) => admin || byNiveau.get(n)?.length).map((n) => {
    const ms = byNiveau.get(n) ?? []
    const have = new Set(ms.map((m) => m.id))
    return { id: n, nom: NOMS[/** @type {keyof typeof NOMS} */ (n)], matieres: ms, prevu: (prevu.get(n) ?? []).filter((p) => !list(p.ids).some((i) => have.has(i))) }
  })
  return { format: 1, niveaux }
}

/** Fiche de matière d'origine (livrée avec le site), refaite à partir de l'index. @param {any} env @param {string} origin @param {string} key */
async function baseMatiere(env, origin, key) {
  const [niveau, id] = key.split('/')
  const idx = await baseIndex(env, origin)
  const m = idx.niveaux.find((n) => n.id === niveau)?.matieres.find((/** @type {any} */ x) => x.id === id)
  if (!m) return null
  return { format: 1, id, niveau, ...matiereFields(m), chapitres: m.chapitres.map((/** @type {any} */ c) => c.id) }
}

/** La matière telle qu'elle est maintenant (modifiée ou d'origine), ou null. @param {any} env @param {string} origin @param {string} key */
async function currentMatiere(env, origin, key) {
  const row = await env.DB.prepare('SELECT body FROM lib_edits WHERE path = ?').bind(key).first()
  if (row) return row.body ? JSON.parse(String(row.body)) : null
  return baseMatiere(env, origin, key)
}

/** La fiche telle qu'elle est maintenant, ou null. @param {any} env @param {string} origin @param {string} path */
async function currentFiche(env, origin, path) {
  const row = await env.DB.prepare('SELECT body FROM lib_edits WHERE path = ?').bind(path).first()
  if (row) return row.body ? JSON.parse(String(row.body)) : null
  return asset(env, origin, `/bibliotheque/${path}.json`)
}

/**
 * Le Worker : index, fiches de matière et fiches, avec les modifications faites en ligne.
 * @param {Request} request @param {any} env @param {URL} url @returns {Promise<Response | null>}
 */
export async function serveLibrary(request, env, url) {
  if (!env.DB || request.method !== 'GET') return null
  const p = url.pathname
  const media = /^\/bibliotheque\/medias\/([a-z0-9]{6,32})$/.exec(p)
  if (media) return serveMedia(request, env, media[1])
  try {
    if (p === '/bibliotheque/index.json') {
      return noCache(json(200, await mergedIndex(env, url.origin)))
    }
    const m = /^\/bibliotheque\/([^/]+)\/([^/]+)\/([^/]+)\.json$/.exec(p)
    if (!m) return null
    const key = `${m[1]}/${m[2]}`
    const path = m[3] === '_matiere' ? key : `${key}/${m[3]}`
    const rows = await env.DB.prepare('SELECT path, body FROM lib_edits WHERE path IN (?1, ?2)').bind(key, path).all()
    const byPath = new Map((rows.results ?? []).map((r) => [String(r.path), r.body]))
    if (byPath.has(key) && !byPath.get(key)) return json(404, { error: 'Cette matière n’existe plus.' })
    // Catégorie choisie dans l'explorateur (gardée avec la matière) : elle passe avant celle de la fiche.
    let theme
    if (path !== key && byPath.get(key)) {
      const t = rec(JSON.parse(String(byPath.get(key))).themes)[m[3]]
      if (typeof t === 'string') theme = t
    }
    if (!byPath.has(path)) {
      if (theme === undefined) return null
      const base = await asset(env, url.origin, `/bibliotheque/${path}.json`)
      if (!base) return null
      return noCache(json(200, { ...base, theme }))
    }
    const body = byPath.get(path)
    if (!body) return json(404, { error: 'Cette fiche n’existe plus.' })
    if (theme !== undefined) return noCache(json(200, { ...JSON.parse(String(body)), theme }))
    return noCache(new Response(String(body), { headers: { 'content-type': 'application/json; charset=utf-8' } }))
  } catch {
    // Table pas encore créée (migration 0007 pas appliquée) : la bibliothèque d'origine.
    return null
  }
}

/**
 * Une image ou un schéma de la banque (public : on ne le trouve qu'avec son identifiant, tiré au hasard).
 * Relu à chaque affichage (réponse 304 si rien n'a changé) : un schéma modifié change sur toutes les fiches.
 * @param {Request} request @param {any} env @param {string} id
 */
async function serveMedia(request, env, id) {
  let row
  try {
    row = await env.DB.prepare('SELECT kind, mime, body, updated_at FROM lib_media WHERE id = ?').bind(id).first()
  } catch {
    row = null
  }
  const headers = {
    'access-control-allow-origin': '*',
    'cache-control': 'public, no-cache',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"
  }
  if (!row) return new Response('Illustration introuvable.', { status: 404, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } })
  const etag = `"${id}-${row.updated_at}"`
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ...headers, etag } })
  if (row.kind === 'schema') {
    let doc
    try {
      doc = cleanSchema(JSON.parse(String(row.body)))
    } catch {
      doc = cleanSchema({})
    }
    return new Response(schemaToSvg(doc), { headers: { ...headers, etag, 'content-type': 'image/svg+xml; charset=utf-8' } })
  }
  const bin = atob(String(row.body))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Response(bytes, { headers: { ...headers, etag, 'content-type': String(row.mime || 'image/jpeg') } })
}

/** @param {Response} res */
function noCache(res) {
  res.headers.set('cache-control', 'private, no-cache')
  return res
}

// ------------------------------------------------------------ Nettoyage

/** @param {unknown} v @param {string} what */
function idOf(v, what) {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!ID.test(s) || s.length > 80) throw new ApiError(400, `${what} : identifiant invalide (lettres minuscules, chiffres et tirets).`)
  return s
}

/** @param {unknown} v */
function niveauOf(v) {
  if (!NIVEAUX.includes(String(v))) throw new ApiError(400, 'Niveau inconnu.')
  return String(v)
}

/** Icône : un pictogramme de la liste, un emoji, ou une image. @param {unknown} v */
function iconeOf(v) {
  const o = rec(v)
  if (typeof o.lucide === 'string' && /^[A-Za-z0-9]{2,40}$/.test(o.lucide)) return { lucide: o.lucide }
  if (typeof o.emoji === 'string' && o.emoji.trim() && [...o.emoji.trim()].length <= 8) return { emoji: o.emoji.trim() }
  if (typeof o.image === 'string') {
    if (o.image.length > IMAGE_MAX || !IMAGE.test(o.image)) throw new ApiError(400, 'Image d’icône trop lourde (30 Ko au plus) ou d’un format non pris en charge (PNG, JPEG, WebP, SVG).')
    return { image: o.image }
  }
  return undefined
}

/** @param {unknown} v */
function sourceOf(v) {
  const o = rec(v)
  const url = clip(o.url, 500)
  return { titre: clip(o.titre, 300), url: /^https?:\/\//i.test(url) ? url : '' }
}

/** Liste des catégories d'une matière, dans l'ordre. @param {unknown} v */
const categoriesOf = (v) => [...new Set(list(v).map((c) => clip(c, 120)).filter(Boolean))].slice(0, 60)

/** Catégorie de chaque fiche, rangée depuis l'explorateur. @param {unknown} v @param {string[]} chapitres */
function themesOf(v, chapitres) {
  const o = rec(v)
  /** @type {Record<string, string>} */ const out = {}
  for (const c of chapitres) if (typeof o[c] === 'string') out[c] = clip(o[c], 120)
  return out
}

/** @param {unknown} raw @param {string} niveau @param {string} id */
function cleanMatiere(raw, niveau, id) {
  const o = rec(raw)
  const nom = clip(o.nom, 80)
  if (!nom) throw new ApiError(400, 'Donne un nom à la matière.')
  const voies = list(o.voies).filter((v) => VOIES.includes(v))
  const categories = categoriesOf(o.categories)
  const chapitres = [...new Set(list(o.chapitres).filter((c) => typeof c === 'string' && ID.test(c)))].slice(0, 300)
  const icone = iconeOf(o.icone)
  const icone2 = iconeOf(o.icone2)
  return {
    format: 1,
    id,
    nom,
    court: clip(o.court, 12) || nom.slice(0, 3),
    niveau,
    voies: voies.length ? voies : ['generale'],
    categorie: CATEGORIES.includes(o.categorie) ? o.categorie : 'tronc-commun',
    series: list(o.series).filter((s) => typeof s === 'string').slice(0, 20),
    programme: sourceOf(o.programme),
    chapitres,
    ...(categories.length ? { categories } : {}),
    ...(Object.keys(rec(o.themes)).length ? { themes: themesOf(o.themes, chapitres) } : {}),
    ...(COULEURS.includes(o.couleur) ? { couleur: o.couleur } : {}),
    ...(icone ? { icone } : {}),
    ...(icone2 ? { icone2 } : {})
  }
}

/** @param {unknown} raw */
function questionsOf(raw) {
  return list(raw)
    .slice(0, 60)
    .map((q) => {
      const o = rec(q)
      const choix = list(o.choix).map((c) => clip(c, 300)).filter(Boolean).slice(0, 6)
      const reponse = Number(o.reponse)
      return { question: clip(o.question, 600), choix, reponse: Number.isInteger(reponse) ? reponse : -1, explication: clip(o.explication, 1000) }
    })
    .filter((q) => q.question && q.choix.length >= 2 && q.reponse >= 0 && q.reponse < q.choix.length)
}

/** @param {unknown} raw @param {string} matiere @param {string} id */
function cleanFiche(raw, matiere, id) {
  const o = rec(raw)
  const titre = clip(o.titre, 200)
  if (!titre) throw new ApiError(400, 'Donne un titre à la fiche.')
  const dureeMin = Math.round(Number(o.dureeMin))
  const quizzes = list(o.quizzes)
    .slice(0, 12)
    .map((q, i) => ({ titre: clip(rec(q).titre, 80) || `Quiz ${i + 2}`, questions: questionsOf(rec(q).questions) }))
    .filter((q) => q.questions.length)
  const videos = list(o.videos)
    .slice(0, 10)
    .map((v) => {
      const x = rec(v)
      return { youtube: typeof x.youtube === 'string' && /^[\w-]{11}$/.test(x.youtube) ? x.youtube : '', titre: clip(x.titre, 200), chaine: clip(x.chaine, 100), minutes: Math.max(1, Math.min(600, Math.round(Number(x.minutes) || 1))) }
    })
    .filter((v) => v.youtube && v.titre)
  return {
    format: 1,
    id: `${matiere}/${id}`,
    titre,
    theme: clip(o.theme, 120),
    resume: clip(o.resume, 800),
    dureeMin: Number.isFinite(dureeMin) ? Math.max(5, Math.min(600, dureeMin)) : 30,
    motsCles: list(o.motsCles).map((k) => clip(k, 80)).filter(Boolean).slice(0, 30),
    fiche: normalizeFiche(o.fiche, { figures: true }),
    quiz: questionsOf(o.quiz),
    ...(quizzes.length ? { quizzes } : {}),
    sources: list(o.sources).slice(0, 30).map(sourceOf).filter((s) => s.titre),
    ...(videos.length ? { videos } : {}),
    redaction: clip(o.redaction, 400),
    date: new Date().toISOString().slice(0, 10)
  }
}

/** Ce que l'index montre d'une fiche. @param {any} f */
function ficheSummary(f) {
  return {
    titre: f.titre,
    theme: f.theme,
    resume: f.resume,
    dureeMin: f.dureeMin,
    motsCles: f.motsCles,
    ...(f.videos?.length ? { videos: f.videos.length } : {})
  }
}

// ------------------------------------------------------------ Écriture

/** @param {D1Database} db @param {string} path @param {'matiere' | 'fiche'} kind @param {any} body @param {any} summary @param {number} now @param {string} by */
function put(db, path, kind, body, summary, now, by) {
  return db
    .prepare(
      `INSERT INTO lib_edits (path, kind, body, summary, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(path) DO UPDATE SET kind = ?2, body = ?3, summary = ?4, updated_at = ?5, updated_by = ?6`
    )
    .bind(path, kind, body === null ? null : JSON.stringify(body), summary === null ? null : JSON.stringify(summary), now, by)
}

/** Matière enregistrée (son résumé : la même chose sans le format). @param {any} m */
const matiereSummary = (m) => m

/**
 * /api/admin/… : réservé aux administrateurs. `me` : la session (accounts.mjs → sessionUser).
 * @param {Request} request @param {any} env @param {string} path @param {Record<string, any>} body @param {number} now
 * @param {{ row: Record<string, any> } | null} me
 */
export async function handleAdmin(request, env, path, body, now, me) {
  if (!path.startsWith('/admin/')) return null
  if (!me) throw new ApiError(401, 'Connecte-toi pour continuer.', { reason: 'login' })
  if (!isAdmin(env, me.row)) throw new ApiError(403, 'Réservé aux administrateurs de Sacado.')
  const db = /** @type {D1Database} */ (env.DB)
  const origin = new URL(request.url).origin
  const by = String(me.row.id)
  const method = request.method

  if (method === 'POST') {
    // Seulement depuis les pages de Sacado, avec un corps JSON (comme /api/auth).
    const o = request.headers.get('origin')
    const host = request.headers.get('host')
    const fromDev = o && new URL(request.url).protocol === 'http:' && /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(new URL(o).host)
    if (o && host && new URL(o).host !== host && !fromDev) throw new ApiError(403, 'Requête refusée.')
    if (!(request.headers.get('content-type') ?? '').includes('application/json')) throw new ApiError(415, 'Requête refusée.')
  }

  // Tout le contenu, y compris les matières vides et ce qui a été modifié en ligne.
  if (path === '/admin/bibliotheque' && method === 'GET') {
    return json(200, await mergedIndex(env, origin, true))
  }

  // Une matière (nouvelle ou modifiée). `nouvelle` : refusé si l'identifiant existe déjà.
  if (path === '/admin/matiere' && method === 'POST') {
    const niveau = niveauOf(body.niveau)
    const id = idOf(body.id, 'Matière')
    const key = `${niveau}/${id}`
    const before = await currentMatiere(env, origin, key)
    if (body.nouvelle === true && before) throw new ApiError(409, 'Une matière a déjà cet identifiant dans ce niveau.')
    const sent = rec(body.matiere)
    /** @type {Record<string, any>} */ const m = cleanMatiere(sent, niveau, id)
    // Nouvelle matière : pas de chapitre ; sinon, l'ordre envoyé (seulement des chapitres qui existent).
    if (before) {
      const known = new Set(list(before.chapitres))
      const order = m.chapitres.filter((/** @type {string} */ c) => known.has(c))
      m.chapitres = [...order, ...list(before.chapitres).filter((c) => !order.includes(c))]
      // Fenêtre « Modifier la matière » : ses catégories et le rangement des fiches restent comme ils sont.
      if (sent.categories === undefined && list(before.categories).length) m.categories = list(before.categories)
      const themes = sent.themes === undefined ? themesOf(before.themes, m.chapitres) : themesOf(sent.themes, m.chapitres)
      if (Object.keys(themes).length) m.themes = themes
      else delete m.themes
    } else {
      m.chapitres = []
      delete m.themes
    }
    await put(db, key, 'matiere', m, matiereSummary(m), now, by).run()
    return json(200, { matiere: m })
  }

  if (path === '/admin/matiere/supprimer' && method === 'POST') {
    const key = `${niveauOf(body.niveau)}/${idOf(body.id, 'Matière')}`
    const base = await baseMatiere(env, origin, key)
    // Une matière ajoutée en ligne disparaît complètement ; une matière d'origine est masquée.
    if (base) await put(db, key, 'matiere', null, null, now, by).run()
    else await db.batch([db.prepare('DELETE FROM lib_edits WHERE path = ?').bind(key), db.prepare("DELETE FROM lib_edits WHERE path LIKE ?1 || '/%'").bind(key)])
    return json(200, { ok: true })
  }

  // Une fiche (nouvelle ou modifiée) ; elle est ajoutée à la fin de sa matière si elle n'y est pas.
  if (path === '/admin/fiche' && method === 'POST') {
    const niveau = niveauOf(body.niveau)
    const matiere = idOf(body.matiere, 'Matière')
    const id = idOf(body.id, 'Fiche')
    const key = `${niveau}/${matiere}`
    const fp = `${key}/${id}`
    const m = await currentMatiere(env, origin, key)
    if (!m) throw new ApiError(404, 'Cette matière n’existe pas (ou plus).')
    if (body.nouvelle === true && (await currentFiche(env, origin, fp))) throw new ApiError(409, 'Une fiche a déjà cet identifiant dans cette matière.')
    const f = cleanFiche(body.fiche, matiere, id)
    const ops = [put(db, fp, 'fiche', f, ficheSummary(f), now, by)]
    const cats = list(m.categories)
    const needCat = f.theme && cats.length && !cats.includes(f.theme)
    // La catégorie choisie dans l'explorateur suit celle de la fiche enregistrée.
    const themes = rec(m.themes)
    const needTheme = id in themes && themes[id] !== f.theme
    if (!list(m.chapitres).includes(id) || needCat || needTheme) {
      const next = {
        ...m,
        chapitres: list(m.chapitres).includes(id) ? m.chapitres : [...list(m.chapitres), id],
        ...(needCat ? { categories: [...cats, f.theme] } : {}),
        ...(needTheme ? { themes: { ...themes, [id]: f.theme } } : {})
      }
      ops.push(put(db, key, 'matiere', next, matiereSummary(next), now, by))
    }
    await db.batch(ops)
    return json(200, { fiche: f })
  }

  if (path === '/admin/fiche/supprimer' && method === 'POST') {
    const niveau = niveauOf(body.niveau)
    const matiere = idOf(body.matiere, 'Matière')
    const id = idOf(body.id, 'Fiche')
    const key = `${niveau}/${matiere}`
    const fp = `${key}/${id}`
    const m = await currentMatiere(env, origin, key)
    const isBase = !!(await asset(env, origin, `/bibliotheque/${fp}.json`).catch(() => null))
    const ops = [isBase ? put(db, fp, 'fiche', null, null, now, by) : db.prepare('DELETE FROM lib_edits WHERE path = ?').bind(fp)]
    if (m && list(m.chapitres).includes(id)) {
      const themes = { ...rec(m.themes) }
      delete themes[id]
      const next = { ...m, chapitres: list(m.chapitres).filter((c) => c !== id), themes }
      if (!Object.keys(themes).length) delete next.themes
      ops.push(put(db, key, 'matiere', next, matiereSummary(next), now, by))
    }
    await db.batch(ops)
    return json(200, { ok: true })
  }

  // Ranger une matière depuis l'explorateur : ordre des catégories (vides comprises), ordre des fiches, et
  // catégorie de chaque fiche. Rien n'est recopié : la catégorie est gardée avec la matière.
  if (path === '/admin/ranger' && method === 'POST') {
    const niveau = niveauOf(body.niveau)
    const matiere = idOf(body.matiere, 'Matière')
    const key = `${niveau}/${matiere}`
    const m = await currentMatiere(env, origin, key)
    if (!m) throw new ApiError(404, 'Cette matière n’existe pas (ou plus).')
    const known = list(m.chapitres)
    const order = list(body.chapitres).filter((c, i, a) => known.includes(c) && a.indexOf(c) === i)
    const chapitres = [...order, ...known.filter((c) => !order.includes(c))]
    const themes = themesOf(body.themes, chapitres)
    const categories = categoriesOf(body.categories)
    for (const t of Object.values(themes)) if (t && !categories.includes(t)) categories.push(t)
    /** @type {Record<string, any>} */ const next = { ...m, chapitres, categories, themes }
    if (!categories.length) delete next.categories
    if (!Object.keys(themes).length) delete next.themes
    await put(db, key, 'matiere', next, matiereSummary(next), now, by).run()
    return json(200, { matiere: next })
  }

  // Renommer une catégorie d'une matière (toutes ses fiches la suivent).
  if (path === '/admin/categorie' && method === 'POST') {
    const niveau = niveauOf(body.niveau)
    const matiere = idOf(body.matiere, 'Matière')
    const key = `${niveau}/${matiere}`
    const ancien = clip(body.ancien, 120)
    const nouveau = clip(body.nouveau, 120)
    if (!ancien || !nouveau) throw new ApiError(400, 'Donne un nom à la catégorie.')
    const m = await currentMatiere(env, origin, key)
    if (!m) throw new ApiError(404, 'Cette matière n’existe pas (ou plus).')
    const index = await mergedIndex(env, origin, true)
    const chapters = index.niveaux.find((n) => n.id === niveau)?.matieres.find((/** @type {any} */ x) => x.id === matiere)?.chapitres ?? []
    const themes = themesOf(m.themes, list(m.chapitres))
    let changed = 0
    for (const c of chapters) {
      if (c.supprimee || c.theme !== ancien) continue
      themes[c.id] = nouveau
      changed++
    }
    const cats = list(m.categories)
    const next = { ...m, categories: cats.includes(ancien) ? cats.map((c) => (c === ancien ? nouveau : c)) : [...cats, nouveau].filter((c, i, a) => a.indexOf(c) === i), themes }
    await put(db, key, 'matiere', next, matiereSummary(next), now, by).run()
    return json(200, { fiches: changed, matiere: next })
  }

  // Revenir à la version livrée avec le site (efface la modification en ligne).
  if (path === '/admin/restaurer' && method === 'POST') {
    const p = clip(body.path, 300)
    if (!/^[a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(p)) throw new ApiError(400, 'Requête incomplète.')
    await db.prepare('DELETE FROM lib_edits WHERE path = ?').bind(p).run()
    return json(200, { ok: true })
  }

  // ---------------------------------------------- Banque d'images et de schémas

  if (path === '/admin/medias' && method === 'GET') {
    const [{ results }, used] = await Promise.all([
      db.prepare('SELECT id, kind, nom, width, height, size, updated_at FROM lib_media ORDER BY updated_at DESC').all(),
      mediaUses(db)
    ])
    return json(200, {
      medias: (results ?? []).map((r) => ({
        id: String(r.id),
        kind: String(r.kind),
        nom: String(r.nom),
        width: Number(r.width),
        height: Number(r.height),
        size: Number(r.size),
        modifie: Number(r.updated_at),
        fiches: used.get(String(r.id)) ?? []
      }))
    })
  }

  // Une illustration, avec son contenu (pour la modifier).
  if (path === '/admin/media' && method === 'GET') {
    const id = new URL(request.url).searchParams.get('id') ?? ''
    if (!MEDIA_ID.test(id)) throw new ApiError(400, 'Requête incomplète.')
    const r = await db.prepare('SELECT id, kind, nom, mime, body, width, height, updated_at FROM lib_media WHERE id = ?').bind(id).first()
    if (!r) throw new ApiError(404, 'Cette illustration n’existe pas (ou plus).')
    const out = { id, kind: String(r.kind), nom: String(r.nom), width: Number(r.width), height: Number(r.height), modifie: Number(r.updated_at) }
    if (r.kind === 'schema') return json(200, { ...out, schema: cleanSchema(JSON.parse(String(r.body))) })
    return json(200, { ...out, data: `data:${r.mime};base64,${r.body}` })
  }

  // Nouvelle illustration (sans id) ou modifiée : une image (data:…) ou un schéma (le dessin).
  if (path === '/admin/media' && method === 'POST') {
    const nom = clip(body.nom, 120) || 'Sans titre'
    const exists = typeof body.id === 'string' && MEDIA_ID.test(body.id) ? await db.prepare('SELECT kind FROM lib_media WHERE id = ?').bind(body.id).first() : null
    if (body.id && !exists) throw new ApiError(404, 'Cette illustration n’existe pas (ou plus).')
    const id = exists ? String(body.id) : randomMediaId()
    /** @type {{ kind: string, mime: string | null, data: string, width: number, height: number }} */ let m
    if (body.schema !== undefined) {
      if (exists && exists.kind !== 'schema') throw new ApiError(400, 'Cette illustration est une image, pas un schéma.')
      const doc = cleanSchema(body.schema)
      const data = JSON.stringify(doc)
      if (data.length > SCHEMA_MAX_CHARS) throw new ApiError(413, 'Ce schéma est trop lourd (allège ses images).')
      m = { kind: 'schema', mime: null, data, width: doc.w, height: doc.h }
    } else {
      if (exists && exists.kind !== 'image') throw new ApiError(400, 'Cette illustration est un schéma, pas une image.')
      const img = typeof body.data === 'string' && body.data.length <= MEDIA_IMAGE_MAX ? MEDIA_IMAGE.exec(body.data) : null
      if (!img) throw new ApiError(400, 'Image trop lourde (1 Mo au plus) ou d’un format non pris en charge (PNG ou JPEG).')
      const dim = (/** @type {unknown} */ v) => Math.max(1, Math.min(10_000, Math.round(Number(v)) || 1))
      m = { kind: 'image', mime: img[1], data: img[2], width: dim(body.width), height: dim(body.height) }
    }
    const size = m.kind === 'image' ? Math.floor((m.data.length * 3) / 4) : m.data.length
    await db
      .prepare(
        `INSERT INTO lib_media (id, kind, nom, mime, body, width, height, size, created_at, updated_at, updated_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET nom = ?3, mime = ?4, body = ?5, width = ?6, height = ?7, size = ?8, updated_at = ?9, updated_by = ?10`
      )
      .bind(id, m.kind, nom, m.mime, m.data, m.width, m.height, size, now, by)
      .run()
    return json(200, { media: { id, kind: m.kind, nom, width: m.width, height: m.height, size, modifie: now, fiches: (await mediaUses(db, id)).get(id) ?? [] } })
  }

  // Renommer seulement.
  if (path === '/admin/media/nom' && method === 'POST') {
    const id = String(body.id ?? '')
    if (!MEDIA_ID.test(id)) throw new ApiError(400, 'Requête incomplète.')
    await db.prepare('UPDATE lib_media SET nom = ?1 WHERE id = ?2').bind(clip(body.nom, 120) || 'Sans titre', id).run()
    return json(200, { ok: true })
  }

  // Supprimer : refusé tant qu'une fiche l'utilise (la liste est renvoyée).
  if (path === '/admin/media/supprimer' && method === 'POST') {
    const id = String(body.id ?? '')
    if (!MEDIA_ID.test(id)) throw new ApiError(400, 'Requête incomplète.')
    const fiches = (await mediaUses(db, id)).get(id) ?? []
    if (fiches.length) throw new ApiError(409, `Cette illustration est sur ${fiches.length > 1 ? `${fiches.length} fiches` : 'une fiche'} : retire-la d’abord.`, { fiches })
    await db.prepare('DELETE FROM lib_media WHERE id = ?').bind(id).run()
    return json(200, { ok: true })
  }

  // ---------------------------------------------- Comptes

  if (path === '/admin/comptes' && method === 'GET') {
    const fixed = adminEmails(env)
    const { results } = await db
      .prepare('SELECT id, email, prenom, niveau, voie, created_at, seen_at, verified_at, admin FROM users ORDER BY created_at DESC LIMIT 5000')
      .all()
    return json(200, {
      comptes: (results ?? []).map((r) => {
        const email = String(r.email)
        const parFichier = fixed.has(email.toLowerCase())
        return {
          id: String(r.id),
          email,
          prenom: r.prenom ? String(r.prenom) : '',
          niveau: r.niveau ? String(r.niveau) : '',
          voie: r.voie ? String(r.voie) : '',
          creeLe: Number(r.created_at),
          vuLe: Number(r.seen_at),
          verifie: !!r.verified_at,
          // « site » : adresse de ADMIN_EMAILS (toujours administrateur) ; « compte » : choisi ici.
          admin: parFichier && r.verified_at ? 'site' : Number(r.admin) === 1 ? 'compte' : parFichier ? 'site-a-confirmer' : null,
          moi: String(r.id) === by
        }
      })
    })
  }

  if (path === '/admin/compte/admin' && method === 'POST') {
    const target = await accountOf(db, body.id)
    if (String(target.id) === by) throw new ApiError(400, 'Tu ne peux pas changer ton propre rôle.')
    if (adminEmails(env).has(String(target.email).toLowerCase())) throw new ApiError(400, 'Cette adresse est administratrice dans la configuration du site : elle le reste toujours.')
    await db.prepare('UPDATE users SET admin = ?1 WHERE id = ?2').bind(body.admin === true ? 1 : 0, target.id).run()
    return json(200, { ok: true })
  }

  // Supprimer un compte et tout ce qui va avec (comme « Supprimer mon compte »). Définitif.
  if (path === '/admin/compte/supprimer' && method === 'POST') {
    const target = await accountOf(db, body.id)
    if (String(target.id) === by) throw new ApiError(400, 'Tu ne peux pas supprimer ton propre compte d’ici (va dans « Mon compte »).')
    if (adminEmails(env).has(String(target.email).toLowerCase())) throw new ApiError(400, 'Cette adresse est administratrice dans la configuration du site : elle ne peut pas être supprimée d’ici.')
    if (Number(target.admin) === 1) throw new ApiError(400, 'Ce compte est administrateur : retire-lui ce rôle avant de le supprimer.')
    const uid = String(target.id)
    await db.batch([
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid),
      db.prepare('DELETE FROM user_state WHERE user_id = ?').bind(uid),
      db.prepare('DELETE FROM user_ecole WHERE user_id = ?').bind(uid),
      db.prepare('DELETE FROM user_apercu WHERE user_id = ?').bind(uid),
      db.prepare('DELETE FROM email_codes WHERE email = ?').bind(target.email),
      db.prepare('DELETE FROM users WHERE id = ?').bind(uid)
    ])
    return json(200, { ok: true })
  }

  throw new ApiError(404, 'Adresse inconnue.')
}

/** @param {D1Database} db @param {unknown} id */
async function accountOf(db, id) {
  const row = typeof id === 'string' && id.length <= 80 ? await db.prepare('SELECT id, email, admin FROM users WHERE id = ?').bind(id).first() : null
  if (!row) throw new ApiError(404, 'Ce compte n’existe pas (ou plus).')
  return row
}

function randomMediaId() {
  const b = crypto.getRandomValues(new Uint8Array(12))
  return [...b].map((x) => (x % 36).toString(36)).join('') + Date.now().toString(36).slice(-4)
}

/**
 * Les fiches (modifiées en ligne : les seules qui peuvent en avoir) qui montrent chaque illustration.
 * @param {D1Database} db @param {string} [only] @returns {Promise<Map<string, string[]>>}
 */
async function mediaUses(db, only) {
  const like = only ? `%"media":"${only}"%` : '%"type":"figure"%'
  const { results } = await db.prepare("SELECT path, body FROM lib_edits WHERE kind = 'fiche' AND body LIKE ?").bind(like).all()
  /** @type {Map<string, string[]>} */ const out = new Map()
  for (const r of results ?? []) {
    for (const m of String(r.body).matchAll(/"type":"figure","media":"([a-z0-9]+)"/g)) {
      const l = out.get(m[1]) ?? out.set(m[1], []).get(m[1])
      if (!l.includes(String(r.path))) l.push(String(r.path))
    }
  }
  return out
}
