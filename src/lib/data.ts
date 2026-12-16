import { COUNTRY_SHORT, GROUP_BY, type GroupKey } from '../config'
import type { Area, Confidence, Filters, Override, Place, PlaceProps } from './types'

export const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const isBlank = (s: string | undefined) => !s || !s.trim() || /^unknown/i.test(s.trim())

export const shortCountry = (c: string) => COUNTRY_SHORT[c] ?? c

async function fetchJson<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url, { cache: 'no-cache' })
    if (!res.ok) return fallback
    return (await res.json()) as T
  } catch {
    return fallback // missing optional file (or the dev server returned index.html)
  }
}

const EMPTY_PROPS: PlaceProps = { id: '', country: '', region: '', city_area: '', place: '', type: '', date: '', trip: '', account: '', source: '', confidence: 'high', photo_url: '', notes: '' }

interface FeatureCollection {
  features: { geometry?: { type: string; coordinates: number[] } | null; properties: PlaceProps }[]
}

/** Loads places + photos + overrides and merges them into one list of places. */
export async function loadPlaces(): Promise<Place[]> {
  const [geo, photoIndex, thumbIndex, overrides] = await Promise.all([
    fetchJson<FeatureCollection>('/data/places.geojson', { features: [] }),
    fetchJson<Record<string, string[]>>('/data/photos.json', {}),
    fetchJson<Record<string, string>>('/data/thumbs.json', {}),
    fetchJson<Record<string, Override>>('/data/overrides.json', {}),
  ])

  // Places added on the site (with the search-and-add tool) only live in overrides.json,
  // so turn those into features too.
  const known = new Set((geo.features ?? []).map((f) => f.properties?.id))
  const added = Object.entries(overrides)
    .filter(([id, o]) => !known.has(id) && o.place && typeof o.lat === 'number' && typeof o.lng === 'number')
    .map(([id, o]) => ({ geometry: null, properties: { ...EMPTY_PROPS, ...o, id } as PlaceProps }))

  const places: Place[] = []
  for (const f of [...(geo.features ?? []), ...added]) {
    const base = f.properties
    if (!base?.id) continue
    const o = overrides[base.id] ?? {}
    if (o.hidden) continue
    const coords = f.geometry?.type === 'Point' ? f.geometry.coordinates : undefined
    const lng = o.lng ?? coords?.[0]
    const lat = o.lat ?? coords?.[1]
    if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) continue

    const p = { ...base, ...o }
    let photos = [...(photoIndex[base.id] ?? [])]
    if (o.cover) {
      const i = photos.findIndex((u) => u === o.cover || u.endsWith('/' + o.cover))
      if (i > 0) photos = [photos[i], ...photos.slice(0, i), ...photos.slice(i + 1)]
    }
    const conf = String(p.confidence ?? '').toLowerCase()
    places.push({
      id: base.id,
      country: (p.country ?? '').trim(),
      region: (p.region ?? '').trim(),
      city_area: (p.city_area ?? '').trim(),
      place: (p.place ?? '').trim() || (p.city_area ?? '') || base.id,
      type: (p.type ?? '').trim(),
      date: (p.date ?? '').trim(),
      trip: (p.trip ?? '').trim(),
      account: (p.account ?? '').trim(),
      source: (p.source ?? '').trim(),
      confidence: (conf === 'medium' || conf === 'low' ? conf : 'high') as Confidence,
      photo_url: (p.photo_url ?? '').trim(),
      notes: (p.notes ?? '').trim(),
      caption: (o.caption ?? '').trim(),
      story: (o.story ?? '').trim(),
      lng,
      lat,
      photos,
      thumbs: photos.map((u) => thumbIndex[u] ?? u),
      year: /^\d{4}/.test(p.date ?? '') ? (p.date ?? '').slice(0, 4) : '',
      areaId: '',
      albums: Array.isArray(o.albums) ? o.albums.filter((a) => typeof a === 'string' && a.trim()) : [],
    })
  }
  for (const p of places) p.areaId = areaKey(p).id
  return places
}

/** Works out which area a place belongs to, based on GROUP_BY. */
export function areaKey(p: Place, by: GroupKey = GROUP_BY): { id: string; name: string; label: string } {
  const country = p.country || 'Somewhere'
  let name: string
  switch (by) {
    case 'country':
      name = country
      break
    case 'trip':
      name = p.trip || (isBlank(p.region) ? country : p.region)
      return { id: slugify(name), name, label: name }
    case 'city_area':
      name = !isBlank(p.city_area) ? p.city_area : !isBlank(p.region) ? p.region : country
      break
    default:
      name = !isBlank(p.region) ? p.region : country
  }
  // A region that has the same name as its country (e.g. Vatican City) is just the country.
  if (name === country) return { id: slugify(country), name: country, label: country }
  return { id: slugify(`${name} ${country}`), name, label: `${name}, ${shortCountry(country)}` }
}

export function boundsOf(places: { lng: number; lat: number }[]): [[number, number], [number, number]] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const p of places) {
    w = Math.min(w, p.lng); e = Math.max(e, p.lng)
    s = Math.min(s, p.lat); n = Math.max(n, p.lat)
  }
  return [[w, s], [e, n]]
}

/** Groups places into areas, with one pin at the centre of each area's places. */
export function groupIntoAreas(places: Place[]): Area[] {
  const map = new Map<string, Area>()
  for (const p of places) {
    const k = areaKey(p)
    let a = map.get(k.id)
    if (!a) {
      a = { id: k.id, name: k.name, label: k.label, country: p.country, places: [], center: [0, 0], bounds: [[0, 0], [0, 0]] }
      map.set(k.id, a)
    }
    if (a.country !== p.country) a.country = ''
    a.places.push(p)
  }
  for (const a of map.values()) {
    a.center = [
      a.places.reduce((s, p) => s + p.lng, 0) / a.places.length,
      a.places.reduce((s, p) => s + p.lat, 0) / a.places.length,
    ]
    a.bounds = boundsOf(a.places)
  }
  return [...map.values()].sort((x, y) => (x.country || x.label).localeCompare(y.country || y.label) || x.name.localeCompare(y.name))
}

export function applyFilters(places: Place[], f: Filters): Place[] {
  return places.filter(
    (p) =>
      (!f.trips.length || f.trips.includes(p.trip)) &&
      (!f.years.length || f.years.includes(p.year || 'Undated')) &&
      (!f.countries.length || f.countries.includes(p.country)) &&
      (!f.types.length || f.types.includes(p.type)) &&
      (!f.albums.length || f.albums.some((a) => p.albums.includes(a))),
  )
}

export function filterOptions(places: Place[]) {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))]
  return {
    trips: uniq(places.map((p) => p.trip)).sort(),
    years: uniq(places.map((p) => p.year || 'Undated')).sort((a, b) => (a === 'Undated' ? 1 : b === 'Undated' ? -1 : b.localeCompare(a))),
    countries: uniq(places.map((p) => p.country)).sort(),
    types: uniq(places.map((p) => p.type)).sort(),
    albums: uniq(places.flatMap((p) => p.albums)).sort(),
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-10-22" → "22 Oct 2026", "2025-08" → "Aug 2025", "2024" → "2024", "" → "" */
export function formatDate(d: string): string {
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(d.trim())
  if (!m) return d.trim()
  const [, y, mo, day] = m
  if (!mo) return y
  const month = MONTHS[Number(mo) - 1] ?? ''
  return day ? `${Number(day)} ${month} ${y}` : `${month} ${y}`
}

export function countryLevelSlug(country: string) {
  return slugify(country)
}
