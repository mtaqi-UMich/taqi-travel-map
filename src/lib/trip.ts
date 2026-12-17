/**
 * Trip planner logic: stops, legs (drive along real roads or fly in an arc), distances,
 * sharing links and saving the plan in this browser.
 *
 * Driving routes come from the free public OSRM server (OpenStreetMap data, no API key).
 * It is a shared demo server, so routes are cached and only fetched when a leg changes.
 */

export interface Stop {
  id: string
  name: string
  /** Second line under the name, e.g. "Yosemite Valley, California, United States". */
  detail: string
  lng: number
  lat: number
}

export type LegMode = 'drive' | 'fly'

export interface Leg {
  key: string
  mode: LegMode
  /** The user picked this mode by tapping the leg; otherwise it was chosen automatically. */
  forced: boolean
  /** Path from one stop to the next, with longitudes unwrapped so it never jumps across the date line. */
  coords: [number, number][]
  km: number
  hours: number
  /** True while the road route is still loading (the leg shows a straight line meanwhile). */
  loading?: boolean
  /** Driving was wanted but there is no road (e.g. across a sea), so this leg flies. */
  noRoad?: boolean
}

const R = 6371

export function haversineKm(a: [number, number], b: [number, number]) {
  const toRad = Math.PI / 180
  const dLat = (b[1] - a[1]) * toRad
  const dLng = (b[0] - a[0]) * toRad
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** Makes each longitude within 180° of the one before it, so lines take the short way round. */
export function unwrap(coords: [number, number][], start?: number): [number, number][] {
  const out: [number, number][] = []
  let prev = start ?? coords[0]?.[0] ?? 0
  for (const [lng, lat] of coords) {
    let x = lng
    while (x - prev > 180) x -= 360
    while (x - prev < -180) x += 360
    out.push([x, lat])
    prev = x
  }
  return out
}

/** Curved "flight path" between two points: the great circle, sampled into a smooth line. */
export function greatCircle(a: [number, number], b: [number, number], steps = 96): [number, number][] {
  const toRad = Math.PI / 180
  const toDeg = 180 / Math.PI
  const [l1, p1] = [a[0] * toRad, a[1] * toRad]
  const [l2, p2] = [b[0] * toRad, b[1] * toRad]
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2))
  if (d < 1e-6) return [a, b]
  const pts: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2)
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2)
    const z = A * Math.sin(p1) + B * Math.sin(p2)
    pts.push([Math.atan2(y, x) * toDeg, Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg])
  }
  return unwrap(pts, a[0])
}

/** Legs longer than this (in a straight line) are flown by default instead of driven. */
const FLY_OVER_KM = 1200
const FLIGHT_KMH = 780
const FLIGHT_OVERHEAD_H = 1 // taxi, climb and landing, roughly

export function flightLeg(a: Stop, b: Stop, forced: boolean): Leg {
  const km = haversineKm([a.lng, a.lat], [b.lng, b.lat])
  return { key: legKey(a, b), mode: 'fly', forced, coords: greatCircle([a.lng, a.lat], [b.lng, b.lat]), km, hours: km / FLIGHT_KMH + FLIGHT_OVERHEAD_H }
}

export const legKey = (a: Stop, b: Stop) => `${a.lng.toFixed(5)},${a.lat.toFixed(5)}>${b.lng.toFixed(5)},${b.lat.toFixed(5)}`

export function defaultMode(a: Stop, b: Stop): LegMode {
  return haversineKm([a.lng, a.lat], [b.lng, b.lat]) > FLY_OVER_KM ? 'fly' : 'drive'
}

/* ------------------------------------------------------------------ */
/* Road routes from OSRM, cached in memory and in this browser.        */
/* ------------------------------------------------------------------ */

interface Road {
  coords: [number, number][]
  km: number
  hours: number
}
const ROAD_CACHE_KEY = 'trip-road-cache-v1'
const roadCache = new Map<string, Road | null>(
  (() => {
    try {
      return JSON.parse(localStorage.getItem(ROAD_CACHE_KEY) || '[]') as [string, Road | null][]
    } catch {
      return []
    }
  })(),
)
function saveRoadCache() {
  try {
    // Keep the 40 most recent routes so storage stays small.
    localStorage.setItem(ROAD_CACHE_KEY, JSON.stringify([...roadCache.entries()].slice(-40)))
  } catch {
    /* storage full or blocked: the cache just stays in memory */
  }
}

/** Thins a long road line so the animation stays smooth on phones (keeps roughly every ~150 m at most 1500 points). */
function thin(coords: [number, number][], max = 1500): [number, number][] {
  if (coords.length <= max) return coords
  const step = coords.length / max
  const out: [number, number][] = []
  for (let i = 0; i < coords.length; i += step) out.push(coords[Math.floor(i)])
  out.push(coords[coords.length - 1])
  return out
}

/** Real driving route between two stops, or null if there is no road (e.g. across an ocean). */
export async function fetchRoad(a: Stop, b: Stop, signal?: AbortSignal): Promise<Road | null> {
  const key = legKey(a, b)
  if (roadCache.has(key)) return roadCache.get(key)!
  const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`
  const r = await fetch(url, { signal })
  if (r.status === 429 || r.status >= 500) throw new Error(`routing busy (${r.status})`)
  const j = (await r.json()) as { code: string; routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] }
  const route = j.code === 'Ok' ? j.routes?.[0] : undefined
  const road: Road | null = route
    ? { coords: unwrap(thin(route.geometry.coordinates), a.lng), km: route.distance / 1000, hours: route.duration / 3600 }
    : null
  // A "road" that is wildly longer than the straight line usually means a ferry detour or a bad snap; fly instead.
  const straight = haversineKm([a.lng, a.lat], [b.lng, b.lat])
  const result = road && road.km < Math.max(straight * 4, straight + 300) ? road : null
  roadCache.set(key, result)
  saveRoadCache()
  return result
}

export function roadLeg(a: Stop, b: Stop, road: Road, forced: boolean): Leg {
  // Join the stop pins to the road, which may start a little way off (e.g. a viewpoint up a trail).
  const coords = unwrap([[a.lng, a.lat], ...road.coords, [b.lng, b.lat]], a.lng)
  return { key: legKey(a, b), mode: 'drive', forced, coords, km: road.km, hours: road.hours }
}

/** Placeholder while a road route loads: a straight dashed line. */
export function pendingLeg(a: Stop, b: Stop, forced: boolean): Leg {
  const km = haversineKm([a.lng, a.lat], [b.lng, b.lat])
  return { key: legKey(a, b), mode: 'drive', forced, coords: unwrap([[a.lng, a.lat], [b.lng, b.lat]]), km, hours: km / 70, loading: true }
}

/* ------------------------------------------------------------------ */
/* Measuring along a line (for the travelling dot).                    */
/* ------------------------------------------------------------------ */

export interface Measured {
  coords: [number, number][]
  /** Distance from the start to each point, in km. */
  dist: number[]
  total: number
}

export function measure(coords: [number, number][]): Measured {
  const dist = [0]
  for (let i = 1; i < coords.length; i++) dist.push(dist[i - 1] + haversineKm(coords[i - 1], coords[i]))
  return { coords, dist, total: dist[dist.length - 1] ?? 0 }
}

/** The point a fraction `t` of the way along, the line up to it, and the heading there in degrees. */
export function along(m: Measured, t: number): { point: [number, number]; upTo: [number, number][]; bearing: number } {
  const target = Math.max(0, Math.min(1, t)) * m.total
  let i = 1
  while (i < m.dist.length - 1 && m.dist[i] < target) i++
  const a = m.coords[i - 1] ?? m.coords[0]
  const b = m.coords[i] ?? a
  const seg = m.dist[i] - m.dist[i - 1] || 1
  const f = Math.max(0, Math.min(1, (target - m.dist[i - 1]) / seg))
  const point: [number, number] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  const upTo = [...m.coords.slice(0, i), point]
  const toRad = Math.PI / 180
  const y = Math.sin((b[0] - a[0]) * toRad) * Math.cos(b[1] * toRad)
  const x = Math.cos(a[1] * toRad) * Math.sin(b[1] * toRad) - Math.sin(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.cos((b[0] - a[0]) * toRad)
  return { point, upTo, bearing: (Math.atan2(y, x) * 180) / Math.PI }
}

/* ------------------------------------------------------------------ */
/* Saving and sharing.                                                 */
/* ------------------------------------------------------------------ */

export interface Plan {
  title: string
  stops: Stop[]
  /** Leg modes the user picked by hand, keyed by legKey. */
  modes: Record<string, LegMode>
}

export const EMPTY_PLAN: Plan = { title: '', stops: [], modes: {} }
const PLAN_KEY = 'trip-plan-v1'

export function loadSavedPlan(): Plan {
  try {
    const p = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null') as Plan | null
    if (p && Array.isArray(p.stops)) return { title: p.title || '', stops: p.stops, modes: p.modes || {} }
  } catch {
    /* ignore a broken saved plan */
  }
  return EMPTY_PLAN
}

export function savePlan(p: Plan) {
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify(p))
  } catch {
    /* private browsing: the plan just isn't remembered */
  }
}

/** Packs a plan into a short, URL-safe string for ?trip=… share links. */
export function encodePlan(p: Plan): string {
  const compact = {
    t: p.title || undefined,
    s: p.stops.map((s) => [s.name, s.detail, +s.lng.toFixed(5), +s.lat.toFixed(5)]),
    m: Object.keys(p.modes).length ? p.modes : undefined,
  }
  const bytes = new TextEncoder().encode(JSON.stringify(compact))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodePlan(s: string): Plan | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
    const c = JSON.parse(json) as { t?: string; s: [string, string, number, number][]; m?: Record<string, LegMode> }
    const stops = c.s
      .filter((x) => Array.isArray(x) && Number.isFinite(x[2]) && Number.isFinite(x[3]))
      .slice(0, 30)
      .map((x, i) => ({ id: `s${i}-${Date.now().toString(36)}`, name: String(x[0]).slice(0, 80), detail: String(x[1] ?? '').slice(0, 120), lng: x[2], lat: x[3] }))
    return { title: String(c.t ?? '').slice(0, 60), stops, modes: c.m ?? {} }
  } catch {
    return null
  }
}

/** A ready-made trip so the planner never opens empty: a California + Southwest road trip with one flight home. */
export const EXAMPLE_PLAN: Plan = {
  title: 'Southwest road trip',
  stops: [
    { id: 'ex1', name: 'San Francisco', detail: 'California, United States', lng: -122.4194, lat: 37.7749 },
    { id: 'ex2', name: 'Yosemite Valley', detail: 'California, United States', lng: -119.5383, lat: 37.7456 },
    { id: 'ex3', name: 'Las Vegas', detail: 'Nevada, United States', lng: -115.1398, lat: 36.1699 },
    { id: 'ex4', name: 'Zion National Park', detail: 'Utah, United States', lng: -113.0263, lat: 37.2982 },
    { id: 'ex5', name: 'Grand Canyon Village', detail: 'Arizona, United States', lng: -112.1401, lat: 36.0544 },
    { id: 'ex6', name: 'Detroit', detail: 'Michigan, United States', lng: -83.0458, lat: 42.3314 },
  ],
  modes: {},
}

/* ------------------------------------------------------------------ */
/* Formatting.                                                         */
/* ------------------------------------------------------------------ */

const useMiles = /^en-(US|GB|LR|MM)$/i.test(navigator.language || 'en-US')

export function fmtDistance(km: number) {
  const v = useMiles ? km * 0.621371 : km
  const unit = useMiles ? 'mi' : 'km'
  return `${v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(v >= 10 ? 0 : 1)} ${unit}`
}

export function fmtHours(h: number) {
  const mins = Math.round(h * 60)
  if (mins < 60) return `${mins} min`
  const hh = Math.floor(mins / 60)
  const mm = mins % 60
  if (hh >= 24) {
    const days = Math.floor(hh / 24)
    const rest = hh % 24
    return rest ? `${days} d ${rest} h` : `${days} d`
  }
  return mm ? `${hh} h ${mm} min` : `${hh} h`
}

export const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1))
