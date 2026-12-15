/**
 * Converts data/places.csv (your spreadsheet export) into public/data/places.geojson.
 *
 *   npm run data            # uses data/places.csv
 *   npm run data -- my.csv  # or any other CSV with the same columns
 *
 * Rows without lat/lng are skipped (they are listed in the console so you can fix them).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'

const input = resolve(process.argv[2] ?? 'data/places.csv')
const output = resolve('public/data/places.geojson')

/** Minimal RFC-4180 CSV parser (handles quotes, commas and newlines inside quotes). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') inQuotes = false
      else field += c
    } else if (c === '"') inQuotes = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((f) => f.trim() !== '')) rows.push(row)
      row = []
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); if (row.some((f) => f.trim() !== '')) rows.push(row) }
  return rows
}

const PROPS = ['id', 'country', 'region', 'city_area', 'place', 'type', 'date', 'trip', 'account', 'source', 'confidence', 'photo_url', 'notes'] as const

const [header, ...body] = parseCsv(readFileSync(input, 'utf8').replace(/^﻿/, ''))
const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name)
const latIdx = col('lat')
const lngIdx = col('lng') >= 0 ? col('lng') : col('lon')
if (latIdx < 0 || lngIdx < 0) throw new Error('CSV needs "lat" and "lng" columns')

const skipped: string[] = []
const features = body.flatMap((r) => {
  const get = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '')
  const lat = parseFloat(r[latIdx])
  const lng = parseFloat(r[lngIdx])
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    skipped.push(`${get('id')} ${get('place')}`)
    return []
  }
  const properties = Object.fromEntries(PROPS.map((p) => [p, get(p)]))
  return [{ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties }]
})

mkdirSync(dirname(output), { recursive: true })
// One feature per line keeps the file easy to read and diff.
writeFileSync(output, `{"type":"FeatureCollection","features":[\n${features.map((f) => JSON.stringify(f)).join(',\n')}\n]}\n`)
console.log(`✓ Wrote ${features.length} places to ${output}`)
if (skipped.length) console.log(`  Skipped ${skipped.length} rows without coordinates:\n   - ${skipped.join('\n   - ')}`)
