// Fabrique l'APK Android de Sacado : release/Sacado-<version>.apk
//
// Utilisé par « npm run android » (après la version web et « cap sync »). Il faut Android Studio
// (ou au moins le SDK Android et un JDK 21+ : celui fourni avec Android Studio convient).
//
// La première fois, une clé de signature est créée dans android-signing/ : garde ce dossier !
// Sans lui, une nouvelle version ne pourra pas s'installer par-dessus l'ancienne.

import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const android = join(root, 'android')
const win = process.platform === 'win32'
const exe = (name) => (win ? `${name}.exe` : name)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

function fail(msg) {
  console.error(`\n✖ ${msg}\n`)
  process.exit(1)
}

/** Version majeure d'un JDK (« 25.0.2 » → 25), ou 0 s'il est introuvable. */
function javaMajor(home) {
  try {
    const out = spawnSync(join(home, 'bin', exe('java')), ['-version'], { encoding: 'utf8' })
    const m = /version "(\d+)/.exec(`${out.stderr}${out.stdout}`)
    return m ? Number(m[1]) : 0
  } catch {
    return 0
  }
}

function findJava() {
  const candidates = [
    process.env.JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Android Studio', 'jbr'),
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home'
  ].filter(Boolean)
  for (const home of candidates) if (existsSync(home) && javaMajor(home) >= 21) return home
  fail('Aucun JDK 21 ou plus récent trouvé. Installe Android Studio (il en contient un) ou règle JAVA_HOME.')
}

function findSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk'),
    join(process.env.HOME ?? '', 'Library', 'Android', 'sdk')
  ].filter(Boolean)
  for (const dir of candidates) if (existsSync(join(dir, 'platforms'))) return dir
  fail('SDK Android introuvable. Ouvre Android Studio une fois (il l’installe), ou règle ANDROID_HOME.')
}

if (!existsSync(android)) fail('Le projet Android n’existe pas : lance « npx cap add android ».')
const javaHome = findJava()
const sdk = findSdk()
writeFileSync(join(android, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`)

// ------------------------------------------------------- Clé de signature

const signing = join(root, 'android-signing')
const props = join(signing, 'keystore.properties')
if (!existsSync(props)) {
  mkdirSync(signing, { recursive: true })
  const password = randomBytes(18).toString('base64url')
  console.log('Création de la clé de signature (android-signing/cartable.jks)…')
  execFileSync(
    join(javaHome, 'bin', exe('keytool')),
    [
      '-genkeypair', '-v',
      '-keystore', join(signing, 'cartable.jks'),
      '-storetype', 'PKCS12',
      '-alias', 'cartable',
      '-keyalg', 'RSA', '-keysize', '2048',
      '-validity', '10000',
      '-storepass', password,
      '-keypass', password,
      '-dname', 'CN=Sacado, O=Sacado, C=FR'
    ],
    { stdio: 'ignore' }
  )
  writeFileSync(
    props,
    [
      '# Clé de signature de l’appli Android. À GARDER (sauvegarde-la) et à ne jamais publier.',
      'storeFile=cartable.jks',
      `storePassword=${password}`,
      'keyAlias=cartable',
      `keyPassword=${password}`,
      ''
    ].join('\n')
  )
}

// ---------------------------------------------------------------- Build

console.log(`Compilation de l’APK ${version} (JDK : ${javaHome})…`)
const task = process.argv.includes('--debug') ? 'assembleDebug' : 'assembleRelease'
// Sous Windows, un .bat se lance via cmd.exe.
const [cmd, args] = win
  ? [process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', join(android, 'gradlew.bat'), task, '--console=plain']]
  : [join(android, 'gradlew'), [task, '--console=plain']]
const r = spawnSync(cmd, args, {
  cwd: android,
  stdio: 'inherit',
  env: { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: sdk }
})
if (r.status !== 0) fail('La compilation Android a échoué (voir ci-dessus).')

const kind = task === 'assembleDebug' ? 'debug' : 'release'
const apk = join(android, 'app', 'build', 'outputs', 'apk', kind, `app-${kind}.apk`)
if (!existsSync(apk)) fail(`APK introuvable : ${apk}`)
mkdirSync(join(root, 'release'), { recursive: true })
const target = join(root, 'release', `Sacado-${version}${kind === 'debug' ? '-debug' : ''}.apk`)
copyFileSync(apk, target)
console.log(`\n✔ APK prête : ${target}\n  Copie-la sur ton téléphone et ouvre-la pour l’installer.`)
