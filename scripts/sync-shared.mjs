#!/usr/bin/env node
/*
 * کپی ماژول‌های مشترک (shared/core) به نسخهٔ ویندوز.
 * منبع: <این‌مخزن>/shared/core
 * مقصد: <SAZORA_WEB_DIR>/src/lib/shared  (پیش‌فرض: نسخهٔ ویندوز کنار همین پروژه)
 * اجرا: npm run sync:shared   |   بررسی رانش: npm run sync:shared:check
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = path.join(root, 'shared', 'core')
const webDir = process.env.SAZORA_WEB_DIR
  ? path.resolve(process.env.SAZORA_WEB_DIR)
  : path.resolve(root, '..', '..', '2026-11-18', 'ab2b93b8', 'siterepo', 'web')
const targetDir = path.join(webDir, 'src', 'lib', 'shared')
const checkOnly = process.argv.includes('--check')
const header = '/* کپی خودکار از shared/core — این فایل را مستقیم ویرایش نکنید. */\n'

const entries = (await readdir(sourceDir)).filter((name) => name.endsWith('.ts'))
if (!entries.length) {
  console.error('shared/core خالی است:', sourceDir)
  process.exit(1)
}

let drifted = 0
for (const name of entries) {
  const source = await readFile(path.join(sourceDir, name), 'utf8')
  const expected = header + source
  const targetPath = path.join(targetDir, name)
  let current = null
  try {
    current = await readFile(targetPath, 'utf8')
  } catch {
    current = null
  }
  if (current === expected) continue
  drifted += 1
  if (checkOnly) {
    console.error('رانش:', targetPath)
    continue
  }
  await mkdir(targetDir, { recursive: true })
  await writeFile(targetPath, expected, 'utf8')
  console.log('سینک:', targetPath)
}

if (checkOnly) {
  if (drifted) {
    console.error(`${drifted} فایل با shared/core هم‌خوان نیست؛ npm run sync:shared را اجرا کنید.`)
    process.exit(1)
  }
  console.log('shared/core با نسخهٔ ویندوز هم‌خوان است.')
} else {
  console.log(drifted ? `تمام شد — ${drifted} فایل به‌روز شد.` : 'از قبل هم‌خوان بود.')
}
