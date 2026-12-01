import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(root, 'resources')
mkdirSync(out, { recursive: true })

const svg = readFileSync(resolve(root, 'public/logo.svg'), 'utf8')
const svgDark = svg.replaceAll('#0B2B5F', '#EDEDF0')

const LIGHT = '#FBF9F6'
const DARK = '#121216'

async function icon(size, logoSize, background, source = svg) {
  const logo = await sharp(Buffer.from(source)).resize(logoSize, logoSize).png().toBuffer()
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toBuffer()
}

async function splash(size, logoSize, background, source = svg) {
  return icon(size, logoSize, background, source)
}

const files = {
  'icon.png': await icon(1024, 640, LIGHT),
  'icon-foreground.png': await icon(1024, 560, { r: 0, g: 0, b: 0, alpha: 0 }),
  'icon-background.png': await icon(1024, 1, LIGHT),
  'splash.png': await splash(2732, 720, LIGHT),
  'splash-dark.png': await splash(2732, 720, DARK, svgDark),
}

for (const [name, buffer] of Object.entries(files)) {
  await sharp(buffer).toFile(resolve(out, name))
}

console.log('resources:', Object.keys(files).join(', '))
