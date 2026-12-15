/**
 * Scans public/photos/<id>/ and writes public/data/photos.json:
 *   { "P020": ["/photos/P020/1.jpg", "/photos/P020/2.jpg"] }
 *
 * It also makes small WebP thumbnails in public/photos/<id>/thumbs/ (if `sharp` is installed)
 * and records them in public/data/thumbs.json so the detail panel loads quickly.
 * Runs automatically before `npm run dev` and `npm run build`.
 */
import { readdirSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve, parse } from 'node:path'

const PHOTOS_DIR = resolve('public/photos')
const DATA_DIR = resolve('public/data')
const IMAGE_EXT = /\.(jpe?g|png|webp|avif|gif)$/i
const THUMB_WIDTH = 720

type Sharp = typeof import('sharp')
let sharp: Sharp | null = null
try {
  sharp = (await import('sharp')).default as unknown as Sharp
} catch {
  console.log('  (sharp not installed, skipping thumbnails)')
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

const photos: Record<string, string[]> = {}
const thumbs: Record<string, string> = {}
let made = 0

if (existsSync(PHOTOS_DIR)) {
  for (const id of readdirSync(PHOTOS_DIR).sort(natural)) {
    const dir = join(PHOTOS_DIR, id)
    if (id.startsWith('.') || !statSync(dir).isDirectory()) continue
    const files = readdirSync(dir).filter((f) => IMAGE_EXT.test(f) && !f.startsWith('.')).sort(natural)
    if (!files.length) continue
    photos[id] = files.map((f) => `/photos/${id}/${f}`)

    if (sharp) {
      const thumbDir = join(dir, 'thumbs')
      mkdirSync(thumbDir, { recursive: true })
      for (const f of files) {
        const out = join(thumbDir, `${parse(f).name}.webp`)
        const src = join(dir, f)
        if (!existsSync(out) || statSync(out).mtimeMs < statSync(src).mtimeMs) {
          await sharp(src).rotate().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 72 }).toFile(out)
          made++
        }
        thumbs[`/photos/${id}/${f}`] = `/photos/${id}/thumbs/${parse(f).name}.webp`
      }
    }
  }
}

mkdirSync(DATA_DIR, { recursive: true })
writeFileSync(join(DATA_DIR, 'photos.json'), JSON.stringify(photos, null, 2) + '\n')
writeFileSync(join(DATA_DIR, 'thumbs.json'), JSON.stringify(thumbs, null, 2) + '\n')
const count = Object.values(photos).reduce((n, l) => n + l.length, 0)
console.log(`✓ Photo index: ${count} photos for ${Object.keys(photos).length} places${made ? ` (${made} new thumbnails)` : ''}`)
