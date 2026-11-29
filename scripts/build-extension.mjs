// Fabrique l'extension Sacado pour navigateur : release/Sacado-extension-<version>.zip
// (à envoyer sur le Chrome Web Store, Microsoft Edge Add-ons ou addons.mozilla.org), et le dossier
// release/extension/ (pour l'essayer : chrome://extensions → Mode développeur → « Charger l'extension
// non empaquetée »).
//
//   npm run extension
//
// Les icônes (extension/icons) viennent de « npm run icons ».

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const src = join(root, 'extension')
const out = join(root, 'release')
const { version } = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'))

if (!existsSync(join(src, 'icons', 'icon-128.png'))) {
  console.error('\n✖ Icônes de l’extension absentes : lance « npm run icons ».\n')
  process.exit(1)
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

// ------------------------------------------------------------ ZIP minimal (deflate)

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

function zip(entries) {
  const parts = []
  const central = []
  let offset = 0
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const packed = deflateRawSync(data, { level: 9 })
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version
    local.writeUInt16LE(0x0800, 6) // noms en UTF-8
    local.writeUInt16LE(8, 8) // deflate
    local.writeUInt32LE(0, 10) // heure/date
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    parts.push(local, nameBuf, packed)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(8, 10)
    cd.writeUInt32LE(0, 12)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(packed.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBuf)
    offset += local.length + nameBuf.length + packed.length
  }
  const cdBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cdBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, cdBuf, end])
}

// ------------------------------------------------------------ Sortie

const entries = files(src)
  .map((p) => ({ name: relative(src, p).split('\\').join('/'), data: readFileSync(p) }))
  .sort((a, b) => a.name.localeCompare(b.name))

mkdirSync(out, { recursive: true })
const zipPath = join(out, `Sacado-extension-${version}.zip`)
writeFileSync(zipPath, zip(entries))
const unpacked = join(out, 'extension')
rmSync(unpacked, { recursive: true, force: true })
cpSync(src, unpacked, { recursive: true })
// Copie téléchargeable depuis le site (page /installer), publiée avec « npm run web:deploy ».
const site = join(root, 'web-public', 'telechargements')
mkdirSync(site, { recursive: true })
cpSync(zipPath, join(site, 'Sacado-extension.zip'))

console.log(`Extension ${version} : ${relative(root, zipPath)} (${entries.length} fichiers), ${relative(root, unpacked)}/ et web-public/telechargements/`)
