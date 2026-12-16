import type { Place } from './types'

/**
 * Works out which countries Taqi has "unlocked" (been to), so the map can grey out the rest.
 * Country shapes come from Natural Earth (public/data/countries.geojson, 1:50m, rounded to ~1 km).
 * A place unlocks a country if its country name matches, or failing that if its pin sits inside the shape.
 */
type Ring = number[][]
interface CountryFeature {
  properties: { id: string; names: string }
  geometry: { type: 'MultiPolygon'; coordinates: Ring[][] }
}

export const COUNTRIES_URL = '/data/countries.geojson'

let shapes: Promise<CountryFeature[]> | null = null
function loadShapes() {
  shapes ??= fetch(COUNTRIES_URL)
    .then((r) => r.json())
    .then((d: { features: CountryFeature[] }) => d.features)
  return shapes
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '')

function inRing([x, y]: number[], ring: Ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function contains(f: CountryFeature, pt: number[]) {
  return f.geometry.coordinates.some((poly) => inRing(pt, poly[0]) && !poly.slice(1).some((hole) => inRing(pt, hole)))
}

/** Natural Earth ids (e.g. "USA", "ITA") of every country with at least one place on the map. */
export async function visitedCountryIds(places: Place[]): Promise<string[]> {
  const features = await loadShapes()
  const byName = new Map<string, string>()
  for (const f of features) for (const n of f.properties.names.split('|')) byName.set(norm(n), f.properties.id)
  const ids = new Set<string>()
  for (const p of places) {
    const named = p.country && byName.get(norm(p.country))
    if (named) {
      ids.add(named)
      continue
    }
    const hit = features.find((f) => contains(f, [p.lng, p.lat]))
    if (hit) ids.add(hit.properties.id)
  }
  return [...ids]
}
