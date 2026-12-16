/**
 * Helper for sorting the photo inbox (see SORTING.md). Two commands:
 *
 *   npm run inbox -- scan
 *     Reads every photo in inbox/photos/, works out its date and GPS (from inbox.json, the iPhone
 *     Shortcut's file name, or the photo's own EXIF), lists the nearest places already on the map,
 *     and flags near-duplicates of photos that are already published (perceptual "dHash").
 *     Writes .inbox/report.json and contact sheets .inbox/sheet-N.jpg (numbered tiles) to look at.
 *
 *   npm run inbox -- apply .inbox/plan.json
 *     Carries out the plan Claude wrote: moves photos onto existing places, creates new places,
 *     drops duplicates, and saves questions for photos it couldn't place. Writes inbox/last-run.md.
 *
 * Plan format (every list optional):
 * {
 *   "assign":    [{ "file": "x.jpg", "place": "P020" }],
 *   "create":    [{ "place": "Angels Landing", "city_area": "Zion National Park", "region": "Utah",
 *                   "country": "United States", "type": "Viewpoint", "lat": 37.269, "lng": -112.948,
 *                   "date": "2025-08-12", "confidence": "high", "files": ["x.jpg", "y.jpg"] }],
 *   "duplicate": [{ "file": "x.jpg", "of": "/photos/P020/2.jpg" }],
 *   "ask":       [{ "file": "x.jpg", "question": "Where was this taken? It looks like ..." }],
 *   "skip":      [{ "file": "x.jpg", "reason": "Taqi said skip" }]
 * }
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, parse, resolve } from 'node:path'
import exifr from 'exifr'
import sharp from 'sharp'

const ROOT = resolve('.')
const INBOX = join(ROOT, 'inbox')
const PHOTOS = join(INBOX, 'photos')
const MANIFEST = join(INBOX, 'inbox.json')
const PUBLIC_PHOTOS = join(ROOT, 'public/photos')
const OVERRIDES = join(ROOT, 'public/data/overrides.json')
const GEOJSON = join(ROOT, 'public/data/places.geojson')
const WORK = join(ROOT, '.inbox')
const IMAGE = /\.(jpe?g|png|webp|heic|heif|avif)$/i

interface Item {
  uploadedAt?: string
  original?: string
  takenAt?: string
  lat?: number
  lng?: number
  album?: string
  thumb?: string
  question?: string
  hint?: string
}
interface Album {
  id: string
  name: string
  note?: string
}
interface Manifest {
  albums: Album[]
  items: Record<string, Item>
}
type Override = Record<string, unknown> & { albums?: string[]; hidden?: boolean; lat?: number; lng?: number; place?: string }

const readJson = <T>(p: string, fallback: T): T => (existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : fallback)
const writeJson = (p: string, v: unknown, indent = 2) => writeFileSync(p, JSON.stringify(v, null, indent) + '\n')

function loadManifest(): Manifest {
  const m = readJson<Partial<Manifest>>(MANIFEST, {})
  return { albums: m.albums ?? [], items: m.items ?? {} }
}

/** Every place on the map (places.geojson + places added on the site), minus hidden ones. */
function loadPlaces() {
  const geo = readJson<{ features: { geometry?: { coordinates: number[] } | null; properties: Record<string, string> }[] }>(GEOJSON, { features: [] })
  const ov = readJson<Record<string, Override>>(OVERRIDES, {})
  const out: { id: string; name: string; area: string; lat: number; lng: number; photos: number }[] = []
  const seen = new Set<string>()
  const add = (id: string, props: Record<string, unknown>, coords?: number[]) => {
    const o = ov[id] ?? {}
    if (o.hidden) return
    const p = { ...props, ...o } as Record<string, unknown>
    const lat = (o.lat as number | undefined) ?? coords?.[1]
    const lng = (o.lng as number | undefined) ?? coords?.[0]
    if (typeof lat !== 'number' || typeof lng !== 'number') return
    const dir = join(PUBLIC_PHOTOS, id)
    const photos = existsSync(dir) ? readdirSync(dir).filter((f) => IMAGE.test(f)).length : 0
    out.push({ id, name: String(p.place ?? id), area: [p.city_area, p.region, p.country].filter(Boolean).join(', '), lat, lng, photos })
  }
  for (const f of geo.features) {
    seen.add(f.properties.id)
    add(f.properties.id, f.properties, f.geometry?.coordinates)
  }
  for (const [id, o] of Object.entries(ov)) if (!seen.has(id) && o.place) add(id, {})
  return out
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Photos from the iPhone Shortcut are named like ios_20250812-143000_37.2690_-112.9480_3.jpg */
function fromShortcutName(file: string): Partial<Item> {
  const m = /^ios_(\d{8})-?(\d{6})?_(-?\d+(?:\.\d+)?)?_(-?\d+(?:\.\d+)?)?/i.exec(file)
  if (!m) return {}
  const [, d, t, lat, lng] = m
  const out: Partial<Item> = { takenAt: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}${t ? `T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}` : ''}` }
  if (lat && lng && (Number(lat) || Number(lng))) Object.assign(out, { lat: Number(lat), lng: Number(lng) })
  return out
}

async function fromExif(path: string): Promise<Partial<Item>> {
  try {
    const t = await exifr.parse(path, { gps: true, pick: ['DateTimeOriginal', 'CreateDate', 'latitude', 'longitude', 'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef'] })
    const out: Partial<Item> = {}
    const d = t?.DateTimeOriginal ?? t?.CreateDate
    if (d instanceof Date && !Number.isNaN(d.getTime())) out.takenAt = d.toISOString().slice(0, 19)
    if (typeof t?.latitude === 'number' && typeof t?.longitude === 'number' && (t.latitude || t.longitude)) Object.assign(out, { lat: t.latitude, lng: t.longitude })
    return out
  } catch {
    return {}
  }
}

/* ---------------- perceptual hash (dHash, 64 bits) ---------------- */

async function dhash(path: string): Promise<bigint> {
  const px = await sharp(path).rotate().grayscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer()
  let h = 0n
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) h = (h << 1n) | (px[y * 9 + x] > px[y * 9 + x + 1] ? 1n : 0n)
  return h
}
const hamming = (a: bigint, b: bigint) => {
  let x = a ^ b
  let n = 0
  while (x) {
    n += Number(x & 1n)
    x >>= 1n
  }
  return n
}

/** dHashes of every published photo, cached by path + modified time. */
async function publishedHashes(): Promise<{ url: string; place: string; hash: bigint }[]> {
  const cacheFile = join(WORK, 'dhash-cache.json')
  const cache = readJson<Record<string, { m: number; h: string }>>(cacheFile, {})
  const out: { url: string; place: string; hash: bigint }[] = []
  if (!existsSync(PUBLIC_PHOTOS)) return out
  for (const id of readdirSync(PUBLIC_PHOTOS)) {
    const dir = join(PUBLIC_PHOTOS, id)
    if (!statSync(dir).isDirectory()) continue
    for (const f of readdirSync(dir)) {
      if (!IMAGE.test(f)) continue
      const p = join(dir, f)
      const m = statSync(p).mtimeMs
      const key = `${id}/${f}`
      let h = cache[key]?.m === m ? cache[key].h : ''
      if (!h) {
        try {
          h = (await dhash(p)).toString(16)
          cache[key] = { m, h }
        } catch {
          continue
        }
      }
      out.push({ url: `/photos/${id}/${f}`, place: id, hash: BigInt('0x' + h) })
    }
  }
  writeJson(cacheFile, cache, 0)
  return out
}

/* ---------------- scan ---------------- */

const DUP_SURE = 6 // ≤ this many differing bits: almost certainly the same shot (resized, re-saved, slightly cropped)
const DUP_MAYBE = 12 // ≤ this: very similar, look at both before deciding

async function contactSheets(files: string[]) {
  const TILE = 360
  const COLS = 4
  const ROWS = 4
  const sheets: string[] = []
  for (let s = 0; s * COLS * ROWS < files.length; s++) {
    const chunk = files.slice(s * COLS * ROWS, (s + 1) * COLS * ROWS)
    const rows = Math.ceil(chunk.length / COLS)
    const tiles = await Promise.all(
      chunk.map(async (f, i) => {
        const n = s * COLS * ROWS + i + 1
        const img = await sharp(join(PHOTOS, f)).rotate().resize(TILE, TILE, { fit: 'cover' }).jpeg().toBuffer()
        const label = Buffer.from(`<svg width="${TILE}" height="${TILE}"><rect x="0" y="0" width="64" height="40" rx="8" fill="black" fill-opacity="0.75"/><text x="32" y="28" font-family="sans-serif" font-size="24" font-weight="bold" fill="white" text-anchor="middle">${n}</text></svg>`)
        return { input: await sharp(img).composite([{ input: label }]).toBuffer(), left: (i % COLS) * (TILE + 6), top: Math.floor(i / COLS) * (TILE + 6) }
      }),
    )
    const out = join(WORK, `sheet-${s + 1}.jpg`)
    await sharp({ create: { width: COLS * (TILE + 6), height: rows * (TILE + 6), channels: 3, background: '#111' } })
      .composite(tiles)
      .jpeg({ quality: 80 })
      .toFile(out)
    sheets.push(out)
  }
  return sheets
}

async function scan() {
  mkdirSync(WORK, { recursive: true })
  const manifest = loadManifest()
  const files = existsSync(PHOTOS) ? readdirSync(PHOTOS).filter((f) => IMAGE.test(f) && !f.startsWith('.')).sort() : []
  if (!files.length) {
    writeJson(join(WORK, 'report.json'), { photos: [] })
    console.log('The inbox is empty. Nothing to sort.')
    return
  }
  const places = loadPlaces()
  console.log(`Hashing published photos…`)
  const published = await publishedHashes()
  const inboxHashes = new Map<string, bigint>()
  for (const f of files) inboxHashes.set(f, await dhash(join(PHOTOS, f)).catch(() => -1n))

  const photos = []
  for (const [i, f] of files.entries()) {
    const item = manifest.items[f] ?? {}
    const meta: Partial<Item> = { ...(await fromExif(join(PHOTOS, f))), ...fromShortcutName(f) }
    for (const k of ['takenAt', 'lat', 'lng'] as const) if (item[k] !== undefined) (meta as Record<string, unknown>)[k] = item[k]
    const hasGps = typeof meta.lat === 'number' && typeof meta.lng === 'number'
    const nearest = hasGps
      ? places
          .map((p) => ({ id: p.id, name: p.name, area: p.area, km: Number(km(meta as { lat: number; lng: number }, p).toFixed(2)), photos: p.photos }))
          .sort((a, b) => a.km - b.km)
          .slice(0, 4)
      : []
    const h = inboxHashes.get(f)!
    const dupOf = h < 0n ? [] : published.map((p) => ({ url: p.url, place: p.place, bits: hamming(h, p.hash) })).filter((d) => d.bits <= DUP_MAYBE).sort((a, b) => a.bits - b.bits).slice(0, 3)
    const dupInInbox = h < 0n ? [] : files.filter((g) => g !== f && (inboxHashes.get(g) ?? -1n) >= 0n && hamming(h, inboxHashes.get(g)!) <= DUP_SURE)
    const album = manifest.albums.find((a) => a.id === item.album)
    photos.push({
      n: i + 1,
      file: f,
      path: `inbox/photos/${f}`,
      takenAt: meta.takenAt ?? null,
      gps: hasGps ? { lat: meta.lat, lng: meta.lng } : null,
      album: album ? { name: album.name, note: album.note ?? '' } : null,
      hint: item.hint ?? null,
      previousQuestion: item.question ?? null,
      nearest,
      duplicateOfPublished: dupOf.map((d) => ({ ...d, verdict: d.bits <= DUP_SURE ? 'same photo' : 'very similar, compare' })),
      sameAsOtherInboxPhotos: dupInInbox,
    })
  }
  const sheets = await contactSheets(files)
  writeJson(join(WORK, 'report.json'), { generatedAt: new Date().toISOString(), albums: manifest.albums, photos })

  console.log(`\n${files.length} photo(s) in the inbox. Full details: .inbox/report.json`)
  console.log(`Contact sheets (numbered tiles): ${sheets.map((s) => s.replace(ROOT + '/', '')).join(', ')}\n`)
  for (const p of photos) {
    const where = p.gps ? `${p.gps.lat!.toFixed(4)},${p.gps.lng!.toFixed(4)}` : 'no GPS'
    const near = p.nearest[0] ? ` → nearest ${p.nearest[0].id} "${p.nearest[0].name}" ${p.nearest[0].km} km` : ''
    const dup = p.duplicateOfPublished[0] ? `  ⚠ looks like ${p.duplicateOfPublished[0].url} (${p.duplicateOfPublished[0].bits} bits)` : ''
    const extra = [p.album && `album "${p.album.name}"`, p.hint && `hint "${p.hint}"`, p.sameAsOtherInboxPhotos.length && `same as ${p.sameAsOtherInboxPhotos.join(', ')}`].filter(Boolean).join(', ')
    console.log(`#${p.n} ${p.file}  ${p.takenAt?.slice(0, 10) ?? 'no date'}  ${where}${near}${dup}${extra ? `  (${extra})` : ''}`)
  }
}

/* ---------------- apply ---------------- */

interface Plan {
  assign?: { file: string; place: string }[]
  create?: (Record<string, unknown> & { place: string; country: string; lat: number; lng: number; files: string[] })[]
  duplicate?: { file: string; of: string }[]
  ask?: { file: string; question: string }[]
  skip?: { file: string; reason?: string }[]
}

async function apply(planPath: string) {
  const plan = readJson<Plan>(resolve(planPath), {})
  const manifest = loadManifest()
  const overrides = readJson<Record<string, Override>>(OVERRIDES, {})
  const places = loadPlaces()
  const placeIds = new Set(places.map((p) => p.id))
  const files = new Set(existsSync(PHOTOS) ? readdirSync(PHOTOS) : [])
  const log: string[] = []
  const handled = new Set<string>()
  const problems: string[] = []

  const albumOf = (f: string) => manifest.albums.find((a) => a.id === manifest.items[f]?.album)?.name
  const tagAlbum = (placeId: string, f: string) => {
    const a = albumOf(f)
    if (!a) return
    const o = (overrides[placeId] ??= {})
    o.albums = [...new Set([...(o.albums ?? []), a])]
  }
  const publish = async (f: string, placeId: string) => {
    const dir = join(PUBLIC_PHOTOS, placeId)
    mkdirSync(dir, { recursive: true })
    // Re-encoding drops EXIF (so GPS of private spots never goes public) and caps the size.
    await sharp(join(PHOTOS, f)).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 86, mozjpeg: true }).toFile(join(dir, `inbox-${parse(f).name}.jpg`))
    tagAlbum(placeId, f)
  }
  const done = (f: string) => {
    handled.add(f)
    rmSync(join(PHOTOS, f), { force: true })
    delete manifest.items[f]
  }
  const check = (f: string) => {
    if (handled.has(f)) return problems.push(`${f} appears twice in the plan`), false
    if (!files.has(f)) return problems.push(`${f} is not in the inbox`), false
    return true
  }

  for (const a of plan.assign ?? []) {
    if (!check(a.file)) continue
    if (!placeIds.has(a.place)) {
      problems.push(`${a.file}: place ${a.place} doesn't exist`)
      continue
    }
    await publish(a.file, a.place)
    done(a.file)
    log.push(`- ${a.file} → ${places.find((p) => p.id === a.place)!.name} (${a.place})`)
  }

  const base = Date.now()
  for (const [i, c] of (plan.create ?? []).entries()) {
    const ok = c.files.filter(check)
    if (!ok.length) continue
    const id = 'A' + (base + i).toString(36).toUpperCase()
    const { files: _files, ...fields } = c
    void _files
    overrides[id] = { confidence: 'high', source: 'inbox', ...fields, lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) }
    for (const f of ok) {
      await publish(f, id)
      done(f)
    }
    log.push(`- New place **${c.place}** (${[c.city_area, c.region, c.country].filter(Boolean).join(', ')}) with ${ok.length} photo${ok.length === 1 ? '' : 's'} (${id})`)
  }

  for (const d of plan.duplicate ?? []) {
    if (!check(d.file)) continue
    done(d.file)
    log.push(`- ${d.file} skipped: same as ${d.of}, already on the map`)
  }
  for (const s of plan.skip ?? []) {
    if (!check(s.file)) continue
    done(s.file)
    log.push(`- ${s.file} removed: ${s.reason ?? 'skipped'}`)
  }
  const asked: string[] = []
  for (const q of plan.ask ?? []) {
    if (!files.has(q.file) || handled.has(q.file)) continue
    const it = (manifest.items[q.file] ??= {})
    it.question = q.question
    delete it.hint // the old hint was used; ask afresh
    asked.push(`- ${q.file}: ${q.question}`)
  }

  writeJson(OVERRIDES, overrides)
  writeJson(MANIFEST, manifest, 1)
  const left = existsSync(PHOTOS) ? readdirSync(PHOTOS).filter((f) => IMAGE.test(f)).length : 0
  const md = [
    `# Last inbox sort`,
    ``,
    `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Sorted ${handled.size} photo${handled.size === 1 ? '' : 's'}; ${left} left in the inbox.`,
    ``,
    log.length ? `## Done\n\n${log.join('\n')}` : '',
    asked.length ? `\n## Questions for Taqi\n\n${asked.join('\n')}` : '',
    problems.length ? `\n## Problems\n\n${problems.map((p) => `- ${p}`).join('\n')}` : '',
    ``,
  ].join('\n')
  writeFileSync(join(INBOX, 'last-run.md'), md)
  console.log(md)
  if (problems.length) process.exitCode = 1
}

const [cmd, arg] = process.argv.slice(2)
if (cmd === 'scan') await scan()
else if (cmd === 'apply' && arg) await apply(arg)
else console.log('Usage: npm run inbox -- scan | npm run inbox -- apply .inbox/plan.json')
