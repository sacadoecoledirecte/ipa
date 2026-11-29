// Génère toutes les icônes de Sacado sans dépendance : formes dessinées par champs de distance,
// anticrénelage par sur-échantillonnage, puis encodage PNG à la main (zlib intégré à Node).
//
// Le logo : un sac à dos crème (bretelles et poche noires, boucle jaune) avec une ombre portée
// nette, sur un carré arrondi orange. Style plat, sans dégradé.
//
//  - resources/icon.png, build/icon.png : appli Windows (512 px)
//  - src/renderer/src/assets/logo.png   : logo de l'interface
//  - web-public/icons/…                 : site installable (PWA, iPhone)
//  - android/app/src/main/res/…         : appli Android (si le projet Android existe)
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SS = 4 // sur-échantillonnage 4×4

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const ORANGE = hex('#ff6b2c')
const SHADOW = hex('#c9400c')
const CREAM = hex('#fff6ea')
const ZIP = hex('#ecdcc9')
const INK = hex('#15171c')
const POCKET = hex('#2e313b')
const YELLOW = hex('#ffd23f')
const WHITE = [1, 1, 1]

// ------------------------------------------------------------ Formes (champs de distance)

/** Rectangle arrondi centré en (cx, cy), demi-tailles hw × hh, rayon différent en haut et en bas. */
function box(x, y, cx, cy, hw, hh, rTop, rBot) {
  const r = y < cy ? rTop : rBot
  const qx = Math.abs(x - cx) - hw + r
  const qy = Math.abs(y - cy) - hh + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

/** Fond de l'icône : carré aux coins très arrondis. */
function roundedSquare(x, y) {
  const h = 0.47
  const r = 0.23
  const qx = Math.abs(x - 0.5) - (h - r)
  const qy = Math.abs(y - 0.5) - (h - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

/** Anse : demi-anneau en haut, dont les deux bouts descendent dans le sac. */
function handle(x, y) {
  const cx = 0.5, cy = 0.3, R = 0.052, t = 0.036
  if (y > cy) {
    const down = Math.max(y - cy - 0.06, 0)
    return Math.min(Math.hypot(x - (cx - R), down), Math.hypot(x - (cx + R), down)) - t / 2
  }
  return Math.abs(Math.hypot(x - cx, y - cy) - R) - t / 2
}

// Le sac : dôme en haut, bretelles qui dépassent sur les côtés, poche basse à rabat.
const BODY = { cx: 0.5, cy: 0.56, hw: 0.2, hh: 0.255 }
const body = (x, y) => box(x, y, BODY.cx, BODY.cy, BODY.hw, BODY.hh, 0.19, 0.075)
const pocket = (x, y) => box(x, y, 0.5, 0.695, 0.145, 0.085, 0.04, 0.045)
const flap = (x, y) => box(x, y, 0.5, 0.63, 0.145, 0.032, 0.04, 0.012)
const buckle = (x, y) => box(x, y, 0.5, 0.661, 0.026, 0.03, 0.01, 0.014)
const straps = (x, y) =>
  Math.min(box(x, y, 0.29, 0.645, 0.035, 0.12, 0.035, 0.035), box(x, y, 0.71, 0.645, 0.035, 0.12, 0.035, 0.035))
/** Fermeture éclair : un trait parallèle au dôme. */
function zip(x, y) {
  if (y > BODY.cy - 0.075) return 1
  return Math.abs(box(x, y, BODY.cx, BODY.cy, BODY.hw - 0.055, BODY.hh - 0.055, 0.135, 0.02)) - 0.011
}
const SHADOW_OFFSET = 0.04

/** Couleur du sac au point (x, y), ou null en dehors. mono : silhouette blanche, poche évidée. */
function glyph(x, y, mono) {
  const inBag = Math.min(body(x, y), handle(x, y)) <= 0
  if (mono) {
    if (inBag) return pocket(x, y) <= 0 && buckle(x, y) > 0 ? null : WHITE
    return straps(x, y) <= 0 ? WHITE : null
  }
  if (inBag) {
    if (buckle(x, y) <= 0) return YELLOW
    if (flap(x, y) <= 0) return INK
    if (pocket(x, y) <= 0) return POCKET
    if (zip(x, y) <= 0) return ZIP
    return CREAM
  }
  if (straps(x, y) <= 0) return INK
  const o = SHADOW_OFFSET
  if (Math.min(body(x - o, y - o), straps(x - o, y - o)) <= 0) return SHADOW
  return null
}

/**
 * @param {number} size
 * @param {{ shape?: 'rounded' | 'full' | 'none' | 'tile', scale?: number, mono?: boolean, width?: number, bg?: number[], noGlyph?: boolean }} o
 *  shape : fond arrondi (icône classique), carré plein (iPhone, Android adaptatif), aucun fond,
 *          ou « tile » : l'icône entière (carré arrondi compris) posée sur un fond uni (écran de démarrage) ;
 *  scale : taille du dessin (1 = comme l'icône de base) ; mono : silhouette blanche seule (notifications) ;
 *  width : image plus large que haute (écran de démarrage) ; bg : couleur du fond plein.
 */
function render(size, o = {}) {
  const shape = o.shape ?? 'rounded'
  const s = o.scale ?? 1
  const w = o.width ?? size
  const px = Buffer.alloc(w * size * 4)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < w; i++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sj = 0; sj < SS; sj++) {
        for (let si = 0; si < SS; si++) {
          // Coordonnées normalisées sur la hauteur, centrées horizontalement.
          const x = (i - (w - size) / 2 + (si + 0.5) / SS) / size
          const y = (j + (sj + 0.5) / SS) / size
          const gx = 0.5 + (x - 0.5) / s
          const gy = 0.5 + (y - 0.5) / s
          let c = null
          if (shape === 'tile') {
            c = o.bg
            if (roundedSquare(gx, gy) <= 0) c = glyph(gx, gy, false) ?? ORANGE
          } else {
            if (shape === 'full' || (shape === 'rounded' && roundedSquare(x, y) <= 0)) c = o.bg ?? ORANGE
            if (!o.noGlyph) c = glyph(gx, gy, o.mono) ?? c
          }
          if (!c) continue
          r += c[0]; g += c[1]; b += c[2]; a += 1
        }
      }
      const n = SS * SS
      const p = (j * w + i) * 4
      if (a > 0) {
        px[p] = Math.round((r / a) * 255)
        px[p + 1] = Math.round((g / a) * 255)
        px[p + 2] = Math.round((b / a) * 255)
      }
      px[p + 3] = Math.round((a / n) * 255)
    }
  }
  return { w, h: size, px }
}

// ------------------------------------------------------------ PNG

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function png({ w, h, px }) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // profondeur
  ihdr[9] = 6 // RVBA
  const raw = Buffer.alloc(h * (w * 4 + 1))
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function write(path, image) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, png(image))
}

// ------------------------------------------------------------ Windows, interface

const big = render(512)
write(join(root, 'resources', 'icon.png'), big)
write(join(root, 'build', 'icon.png'), big)
write(join(root, 'src', 'renderer', 'src', 'assets', 'logo.png'), render(128))

// ------------------------------------------------------------ Site (PWA, iPhone)

const icons = join(root, 'web-public', 'icons')
write(join(icons, 'icon-192.png'), render(192))
write(join(icons, 'icon-512.png'), render(512))
// « maskable » : le système découpe sa propre forme, le logo doit rester dans la zone sûre (80 %).
write(join(icons, 'maskable-512.png'), render(512, { shape: 'full', scale: 0.78 }))
// iPhone : carré plein (iOS arrondit lui-même les coins).
write(join(icons, 'apple-touch-icon.png'), render(180, { shape: 'full', scale: 0.92 }))
write(join(icons, 'favicon-32.png'), render(32))
// Petite icône monochrome des notifications (Android).
write(join(icons, 'badge-96.png'), render(96, { shape: 'none', mono: true, scale: 1.3 }))

// ------------------------------------------------------- Extension de navigateur

for (const s of [16, 32, 48, 128]) write(join(root, 'extension', 'icons', `icon-${s}.png`), render(s))

// ------------------------------------------------------------------- iPhone

// Une seule image 1024 px (Xcode 14+), carré plein et opaque : iOS arrondit lui-même les coins.
const iosIcons = join(root, 'ios', 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset')
if (existsSync(iosIcons)) write(join(iosIcons, 'AppIcon-512@2x.png'), render(1024, { shape: 'full', scale: 0.92 }))
// Écran de démarrage : l'icône au centre sur le fond sombre de l'appli (images 2732 px du modèle Capacitor).
const iosSplash = join(root, 'ios', 'App', 'App', 'Assets.xcassets', 'Splash.imageset')
if (existsSync(iosSplash)) {
  const splash = centered(2732, render(520, { shape: 'tile', bg: hex('#14120f'), scale: 0.9 }), hex('#14120f'))
  for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) write(join(iosSplash, name), splash)
}

/** Grande image unie avec une petite image au centre (dessiner 2732 px en entier serait très long). */
function centered(size, small, bg) {
  const px = Buffer.alloc(size * size * 4)
  const fill = Buffer.from([Math.round(bg[0] * 255), Math.round(bg[1] * 255), Math.round(bg[2] * 255), 255])
  for (let i = 0; i < size * size; i++) fill.copy(px, i * 4)
  const off = Math.floor((size - small.w) / 2)
  for (let y = 0; y < small.h; y++) small.px.copy(px, ((off + y) * size + off) * 4, y * small.w * 4, (y + 1) * small.w * 4)
  return { w: size, h: size, px }
}

// ------------------------------------------------------------------ Android

const res = join(root, 'android', 'app', 'src', 'main', 'res')
if (existsSync(res)) {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
  for (const [d, k] of Object.entries(densities)) {
    const dir = join(res, `mipmap-${d}`)
    write(join(dir, 'ic_launcher.png'), render(Math.round(48 * k)))
    write(join(dir, 'ic_launcher_round.png'), render(Math.round(48 * k), { shape: 'full', scale: 0.9 }))
    // Icône adaptative (Android 8+) : 108 dp, dont seuls les 66 dp du centre sont toujours visibles.
    write(join(dir, 'ic_launcher_foreground.png'), render(Math.round(108 * k), { shape: 'none', scale: 0.62 }))
    write(join(dir, 'ic_launcher_background.png'), render(Math.round(108 * k), { shape: 'full', noGlyph: true }))
    // Icône « à thème » d'Android 13+ : la silhouette seule, que le système colore.
    write(join(dir, 'ic_launcher_monochrome.png'), render(Math.round(108 * k), { shape: 'none', mono: true, scale: 0.62 }))
    // Notifications : silhouette blanche.
    write(join(res, `drawable-${d}`, 'ic_stat_sacado.png'), render(Math.round(24 * k), { shape: 'none', mono: true, scale: 1.3 }))
    // Ancienne icône de notification (avant le nom Sacado).
    rmSync(join(res, `drawable-${d}`, 'ic_stat_cartable.png'), { force: true })
  }
  const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`
  mkdirSync(join(res, 'mipmap-anydpi-v26'), { recursive: true })
  writeFileSync(join(res, 'mipmap-anydpi-v26', 'ic_launcher.xml'), adaptive)
  writeFileSync(join(res, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'), adaptive)

  // Écran de démarrage : l'icône au centre sur le fond de l'appli (mêmes tailles que le modèle Capacitor).
  const BG = hex('#14120f')
  for (const dir of readdirSync(res).filter((n) => n.startsWith('drawable'))) {
    const file = join(res, dir, 'splash.png')
    if (!existsSync(file)) continue
    const land = dir.includes('land')
    const dims = { ldpi: 1, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
    const k = dims[dir.split('-').pop()] ?? 2
    const [w, h] = land ? [Math.round(480 * k), Math.round(320 * k)] : [Math.round(320 * k), Math.round(480 * k)]
    // Image large : on dessine sur la hauteur et on étend horizontalement.
    const img = h >= w ? renderPortrait(w, h, BG) : render(h, { shape: 'tile', bg: BG, scale: 0.36, width: w })
    write(file, img)
  }
}

/** Écran de démarrage vertical : carré dessiné au milieu d'une image plus haute que large. */
function renderPortrait(w, h, bg) {
  const sq = render(w, { shape: 'tile', bg, scale: 0.36 })
  const px = Buffer.alloc(w * h * 4)
  const top = Math.floor((h - w) / 2)
  const fill = Buffer.from([Math.round(bg[0] * 255), Math.round(bg[1] * 255), Math.round(bg[2] * 255), 255])
  for (let i = 0; i < w * h; i++) fill.copy(px, i * 4)
  sq.px.copy(px, top * w * 4)
  return { w, h, px }
}

console.log('Icônes générées.')
