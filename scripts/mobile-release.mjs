import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import JSZip from 'jszip'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outputRoot = dirname(root)
const backupDir = resolve('E:/My APPs/My Projects/Mobila sazora')
const backupOnly = process.argv.includes('--backup-only')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version
const apkName = `SAZORA-${version}.apk`
const versionedApk = join(outputRoot, apkName)
const builtApk = join(root, 'android/app/build/outputs/apk/debug/app-debug.apk')
const completeName = `SAZORA-Mobile-v${version}-Complete.zip`
const completePath = join(backupDir, completeName)
const tempPath = join(backupDir, `.${completeName}.tmp`)

function run(command, args, cwd = root) {
  const windows = process.platform === 'win32'
  const result = spawnSync(
    windows ? 'cmd.exe' : command,
    windows ? ['/d', '/s', '/c', [command, ...args].join(' ')] : args,
    { cwd, stdio: 'inherit', env: process.env },
  )
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}`)
}

if (!backupOnly) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew'
  run(npm, ['run', 'typecheck'])
  run(npm, ['run', 'build'])
  run(npx, ['cap', 'sync', 'android'])
  run(gradlew, ['assembleDebug', '--no-daemon'], join(root, 'android'))
}

const apkSource = backupOnly ? (existsSync(versionedApk) ? versionedApk : builtApk) : builtApk
if (!existsSync(apkSource)) throw new Error(`APK not found: ${apkSource}`)
copyFileSync(apkSource, versionedApk)
mkdirSync(backupDir, { recursive: true })
// آخرین نسخه نصبی مستقیم در پوشه خروجی هم قرار می‌گیرد
copyFileSync(apkSource, join(backupDir, apkName))

const excludedRootDirs = new Set(['.git', 'node_modules'])
const excludedDirs = new Set(['.gradle', 'build', '.idea', '.cxx', '.externalNativeBuild', 'capacitor-cordova-android-plugins'])
const excludedFiles = new Set([
  '.DS_Store',
  'android/app/src/main/assets/capacitor.config.json',
  'android/app/src/main/assets/capacitor.plugins.json',
  'android/app/src/main/res/xml/config.xml',
])
const rootName = `SAZORA-Mobile-v${version}`
const zip = new JSZip()
let sourceFiles = 0
let sourceBytes = 0

function excluded(name, relPath) {
  return (
    excludedFiles.has(relPath) ||
    name === 'local.properties' ||
    relPath === 'android/app/src/main/assets/public' ||
    /^\.env(?:\.|$)/i.test(name) ||
    /\.(?:jks|keystore|p12|pfx)$/i.test(name) ||
    /\.log$/i.test(name)
  )
}

function addTree(dir, prefix) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    const relPath = relative(root, full).replaceAll('\\', '/')
    if (excluded(entry.name, relPath)) continue
    if (entry.isDirectory()) {
      if (excludedRootDirs.has(entry.name) || excludedDirs.has(entry.name)) continue
      addTree(full, `${prefix}/${entry.name}`)
    } else if (entry.isFile()) {
      const data = readFileSync(full)
      zip.file(`${prefix}/${entry.name}`, data)
      sourceFiles += 1
      sourceBytes += data.byteLength
    }
  }
}

addTree(root, rootName)
const apkData = readFileSync(versionedApk)
zip.file(`${rootName}/apk/${apkName}`, apkData)
zip.file(
  `${rootName}/BACKUP-INFO.json`,
  JSON.stringify(
    {
      app: 'SAZORA Mobile',
      version,
      createdAt: new Date().toISOString(),
      apk: { name: apkName, bytes: apkData.byteLength, sha256: createHash('sha256').update(apkData).digest('hex') },
      sourceFiles,
      sourceBytes,
      excluded: ['node_modules', '.git', 'Android build/cache outputs', 'local.properties', '.env files', 'keystores'],
    },
    null,
    2,
  ),
)

const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } })
writeFileSync(tempPath, bytes)
if (existsSync(completePath)) rmSync(completePath)
renameSync(tempPath, completePath)

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const completeBackups = readdirSync(backupDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && /^SAZORA-Mobile-v(.+)-Complete\.zip$/.test(entry.name))
  .map((entry) => {
    const full = join(backupDir, entry.name)
    return { name: entry.name, path: full, version: entry.name.match(/^SAZORA-Mobile-v(.+)-Complete\.zip$/)[1], mtime: statSync(full).mtimeMs }
  })
  .sort((a, b) => collator.compare(b.version, a.version) || b.mtime - a.mtime)

const removed = []
for (const old of completeBackups.slice(5)) {
  rmSync(old.path)
  removed.push(old.name)
}

console.log(`APK: ${versionedApk}`)
console.log(`Complete backup: ${completePath}`)
console.log(`Size: ${(bytes.byteLength / 1024 / 1024).toFixed(2)} MiB; source files: ${sourceFiles}`)
console.log(`Retained complete versions: ${completeBackups.slice(0, 5).map((item) => item.version).join(', ')}`)
if (removed.length) console.log(`Removed older complete versions: ${removed.join(', ')}`)
