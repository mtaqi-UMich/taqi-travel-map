import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource } from 'maplibre-gl'
import { Car, ChevronDown, GripVertical, Loader2, Plane, Play, Search, Share, Square, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ACCENT } from '../config'
import { buildMapStyle } from '../lib/mapStyle'
import {
  EXAMPLE_PLAN,
  along,
  decodePlan,
  defaultMode,
  encodePlan,
  flightLeg,
  fetchRoad,
  fmtDistance,
  fmtHours,
  legKey,
  letter,
  loadSavedPlan,
  measure,
  pendingLeg,
  roadLeg,
  savePlan,
  type Leg,
  type LegMode,
  type Plan,
  type Stop,
} from '../lib/trip'
import { geocode, type FoundSpot } from './AddPlace'

interface Props {
  isMobile: boolean
  /** The site title card (with the mode switch), placed top-left like on the main map. */
  titleCard: ReactNode
  notify: (msg: string, error?: boolean) => void
}

type RoadState = { status: 'loading' } | { status: 'ok'; leg: Leg } | { status: 'none' } | { status: 'error' }

const MAX_STOPS = 25
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Marching-dash frames that make the idle route look like it is flowing from A towards the end. */
const DASH_FRAMES: number[][] = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
]

function initialPlan(): Plan {
  const shared = new URLSearchParams(location.search).get('trip')
  if (shared) {
    const p = decodePlan(shared)
    if (p && p.stops.length) return p
  }
  const saved = loadSavedPlan()
  return saved.stops.length ? saved : EXAMPLE_PLAN
}

const spotToStop = (s: FoundSpot): Stop => ({
  id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  name: s.name,
  detail: [s.city !== s.name ? s.city : '', s.region !== s.name ? s.region : '', s.country !== s.name ? s.country : ''].filter(Boolean).join(', '),
  lng: s.lng,
  lat: s.lat,
})

export default function TripPlanner({ isMobile, titleCard, notify }: Props) {
  const [plan, setPlan] = useState<Plan>(initialPlan)
  const [roads, setRoads] = useState<Record<string, RoadState>>({})
  const [playing, setPlaying] = useState<{ leg: number } | null>(null)
  const [arrived, setArrived] = useState<number | null>(null)
  // On iPhone the trip sheet starts folded down, so the map and route get the screen first.
  const [sheetOpen, setSheetOpen] = useState(() => !isMobile)
  const [sheetH, setSheetH] = useState(0)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const playToken = useRef(0)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const fitNext = useRef(true)
  const { stops } = plan

  // Remember the plan in this browser, and drop a ?trip= share link from the address bar once it's loaded.
  useEffect(() => savePlan(plan), [plan])
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    if (!q.has('trip')) return
    q.delete('trip')
    history.replaceState(null, '', `${location.pathname}?${q.toString().replace(/=(&|$)/g, '$1')}${location.hash}`)
  }, [])

  /* ---------------- Legs: drive along roads or fly in an arc ---------------- */

  const legs: Leg[] = useMemo(() => {
    const out: Leg[] = []
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i]
      const b = stops[i + 1]
      const key = legKey(a, b)
      const forced = key in plan.modes
      const mode: LegMode = plan.modes[key] ?? defaultMode(a, b)
      if (mode === 'fly') {
        out.push(flightLeg(a, b, forced))
        continue
      }
      const r = roads[key]
      if (r?.status === 'ok') out.push({ ...r.leg, forced })
      else if (r?.status === 'none') out.push({ ...flightLeg(a, b, forced), noRoad: true })
      else if (r?.status === 'error') out.push({ ...pendingLeg(a, b, forced), loading: false })
      else out.push(pendingLeg(a, b, forced))
    }
    return out
  }, [stops, plan.modes, roads])

  // Fetch road routes for driving legs, one at a time to be kind to the free routing server.
  useEffect(() => {
    const todo: [Stop, Stop][] = []
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i]
      const b = stops[i + 1]
      const key = legKey(a, b)
      const mode = plan.modes[key] ?? defaultMode(a, b)
      if (mode === 'drive' && !roads[key]) todo.push([a, b])
    }
    if (!todo.length) return
    const ctrl = new AbortController()
    ;(async () => {
      for (const [a, b] of todo) {
        const key = legKey(a, b)
        setRoads((r) => ({ ...r, [key]: { status: 'loading' } }))
        try {
          const road = await fetchRoad(a, b, ctrl.signal)
          setRoads((r) => ({ ...r, [key]: road ? { status: 'ok', leg: roadLeg(a, b, road, false) } : { status: 'none' } }))
        } catch {
          if (ctrl.signal.aborted) {
            setRoads((r) => {
              const n = { ...r }
              if (n[key]?.status === 'loading') delete n[key]
              return n
            })
            return
          }
          setRoads((r) => ({ ...r, [key]: { status: 'error' } }))
        }
      }
    })()
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops, plan.modes])

  const totals = useMemo(() => {
    const drive = legs.filter((l) => l.mode === 'drive')
    return {
      km: legs.reduce((s, l) => s + l.km, 0),
      driveHours: drive.reduce((s, l) => s + l.hours, 0),
      flights: legs.length - drive.length,
    }
  }, [legs])

  /* ---------------- Editing ---------------- */

  const vehicle = useRef<maplibregl.Marker | null>(null)
  const clearTrail = useCallback(() => {
    ;(mapRef.current?.getSource('trip-progress') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] })
    vehicle.current?.remove()
    vehicle.current = null
  }, [])
  const stopPlaying = useCallback(() => {
    playToken.current++
    setPlaying(null)
    setArrived(null)
    clearTrail()
  }, [clearTrail])

  const edit = useCallback(
    (fn: (p: Plan) => Plan) => {
      stopPlaying()
      setPlan(fn)
    },
    [stopPlaying],
  )
  const addStop = (s: FoundSpot) => {
    if (stops.length >= MAX_STOPS) return notify(`A trip can have up to ${MAX_STOPS} stops.`, true)
    edit((p) => ({ ...p, stops: [...p.stops, spotToStop(s)] }))
    fitNext.current = true
  }
  const removeStop = (id: string) => {
    edit((p) => ({ ...p, stops: p.stops.filter((s) => s.id !== id) }))
    fitNext.current = true
  }
  const moveStop = (from: number, to: number) => {
    if (from === to) return
    edit((p) => {
      const s = [...p.stops]
      const [x] = s.splice(from, 1)
      s.splice(to, 0, x)
      return { ...p, stops: s }
    })
  }
  const toggleLeg = (i: number) => {
    const leg = legs[i]
    const a = stops[i]
    const b = stops[i + 1]
    const next: LegMode = leg.mode === 'drive' ? 'fly' : 'drive'
    edit((p) => {
      const modes = { ...p.modes }
      if (next === defaultMode(a, b)) delete modes[legKey(a, b)]
      else modes[legKey(a, b)] = next
      return { ...p, modes }
    })
    // If a road was already known to be missing, let the user retry it.
    if (next === 'drive' && roads[legKey(a, b)]?.status !== 'ok') setRoads((r) => {
      const n = { ...r }
      delete n[legKey(a, b)]
      return n
    })
  }
  const clearAll = () => {
    edit(() => ({ title: '', stops: [], modes: {} }))
  }

  const share = async () => {
    const url = `${location.origin}${location.pathname}?plan&trip=${encodePlan(plan)}`
    try {
      if (navigator.share && isMobile) await navigator.share({ title: plan.title || 'My trip', url })
      else {
        await navigator.clipboard.writeText(url)
        notify('Link copied. Anyone who opens it sees this trip.')
      }
    } catch {
      /* the share sheet was closed */
    }
  }

  /* ---------------- The map ---------------- */

  useEffect(() => {
    const m = new maplibregl.Map({
      container: container.current!,
      style: buildMapStyle(),
      center: [-100, 38],
      zoom: 2.4,
      minZoom: -0.6,
      maxZoom: 17,
      attributionControl: false,
      renderWorldCopies: true, // long flights can cross the date line
      dragRotate: false,
      pitchWithRotate: false,
    })
    m.touchZoomRotate.disableRotation()
    m.keyboard.disableRotation()
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
    m.once('load', () => {
      m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
      m.addSource('trip-route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('trip-progress', { type: 'geojson', lineMetrics: true, data: { type: 'FeatureCollection', features: [] } })
      const round = { 'line-cap': 'round', 'line-join': 'round' } as const
      m.addLayer({ id: 'trip-glow', type: 'line', source: 'trip-route', layout: round, paint: { 'line-color': ACCENT, 'line-width': 10, 'line-blur': 7, 'line-opacity': 0.45 } })
      m.addLayer({
        id: 'trip-line-drive',
        type: 'line',
        source: 'trip-route',
        filter: ['==', ['get', 'mode'], 'drive'],
        layout: round,
        paint: { 'line-color': '#4aa3ff', 'line-width': 3.5, 'line-opacity': ['case', ['get', 'loading'], 0.4, 0.9] },
      })
      m.addLayer({
        id: 'trip-line-fly',
        type: 'line',
        source: 'trip-route',
        filter: ['==', ['get', 'mode'], 'fly'],
        layout: round,
        paint: { 'line-color': '#9ccbff', 'line-width': 2.5, 'line-opacity': 0.85, 'line-dasharray': [1.5, 2] },
      })
      m.addLayer({ id: 'trip-flow', type: 'line', source: 'trip-route', layout: round, paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-opacity': 0.75, 'line-dasharray': DASH_FRAMES[0] } })
      m.addLayer({ id: 'trip-progress-glow', type: 'line', source: 'trip-progress', layout: round, paint: { 'line-color': ACCENT, 'line-width': 16, 'line-blur': 10, 'line-opacity': 0.75 } })
      m.addLayer({
        id: 'trip-progress',
        type: 'line',
        source: 'trip-progress',
        layout: round,
        paint: {
          'line-width': 5,
          // A comet: deep blue at the start of the leg, brightening to white at the travelling dot.
          'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(10,132,255,0.6)', 0.7, '#3d9bff', 0.95, '#bfe0ff', 1, '#ffffff'],
        },
      })
      mapRef.current = m
      setMap(m)
    })
    return () => {
      mapRef.current = null
      setMap(null)
      m.remove()
    }
  }, [])

  // Draw the planned route.
  useEffect(() => {
    if (!map) return
    ;(map.getSource('trip-route') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: legs.map((l) => ({ type: 'Feature', properties: { mode: l.mode, loading: !!l.loading }, geometry: { type: 'LineString', coordinates: l.coords } })),
    })
  }, [map, legs])

  // The idle "flow" animation: white dashes marching along the route from start to finish.
  useEffect(() => {
    if (!map || playing || legs.length === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      map?.setLayoutProperty('trip-flow', 'visibility', playing || legs.length === 0 ? 'none' : 'visible')
      return
    }
    map.setLayoutProperty('trip-flow', 'visibility', 'visible')
    let step = -1
    let raf = 0
    const tick = (ts: number) => {
      const s = Math.floor(ts / 70) % DASH_FRAMES.length
      if (s !== step) {
        step = s
        map.setPaintProperty('trip-flow', 'line-dasharray', DASH_FRAMES[s])
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [map, playing, legs.length])

  // Room around the route so it isn't hidden under the panel / bottom sheet.
  const padding = useCallback(
    (): maplibregl.PaddingOptions =>
      isMobile ? { top: 160, bottom: (sheetH || 120) + 44, left: 52, right: 52 } : { top: 90, bottom: 70, left: 440, right: 70 },
    [isMobile, sheetH],
  )

  const fitTo = useCallback(
    (coords: [number, number][], duration = 900, maxZoom = 11) => {
      if (!map || coords.length === 0) return
      const b = new maplibregl.LngLatBounds(coords[0], coords[0])
      for (const c of coords) b.extend(c)
      map.fitBounds(b, { padding: padding(), duration, maxZoom, essential: true })
    },
    [map, padding],
  )

  // Frame the whole trip when the map first loads, and whenever a stop is added or removed.
  useEffect(() => {
    if (!map || !fitNext.current || playing) return
    if (stops.length === 0) return
    const loading = legs.some((l) => l.loading)
    const coords = legs.length ? legs.flatMap((l) => l.coords) : stops.map((s) => [s.lng, s.lat] as [number, number])
    fitTo(coords, 900, stops.length === 1 ? 9 : 11)
    if (!loading) fitNext.current = false
  }, [map, legs, stops, playing, fitTo])

  // On iPhone, re-frame the route above the sheet when it opens or folds down.
  useEffect(() => {
    if (!isMobile || !map || playing || legs.length === 0) return
    const t = setTimeout(() => fitTo(legs.flatMap((l) => l.coords), 600), 80)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetOpen])

  /* ---------------- Pins ---------------- */

  // Each stop's pin is a MapLibre marker whose contents React renders through a portal.
  const pinEls = useRef(new Map<string, { el: HTMLDivElement; marker: maplibregl.Marker | null }>())
  const shownLng = useMemo(() => {
    // Pins follow the unwrapped route, so a trip across the Pacific keeps its pins on the same side.
    const out: number[] = []
    stops.forEach((s, i) => (out[i] = i === 0 ? s.lng : (legs[i - 1]?.coords.at(-1)?.[0] ?? s.lng)))
    return out
  }, [stops, legs])
  for (const s of stops) if (!pinEls.current.has(s.id)) pinEls.current.set(s.id, { el: document.createElement('div'), marker: null })
  useEffect(() => {
    if (!map) return
    const live = new Set(stops.map((s) => s.id))
    stops.forEach((s, i) => {
      const e = pinEls.current.get(s.id)!
      if (!e.marker) e.marker = new maplibregl.Marker({ element: e.el, anchor: 'center' }).setLngLat([shownLng[i], s.lat]).addTo(map)
      else e.marker.setLngLat([shownLng[i], s.lat])
      e.el.style.zIndex = String(10 + i)
    })
    for (const [id, e] of pinEls.current) {
      if (live.has(id)) continue
      e.marker?.remove()
      pinEls.current.delete(id)
    }
  })
  useEffect(() => () => pinEls.current.forEach((e) => e.marker?.remove()), [])

  // Hide a pin's name when it would sit on top of another pin or an earlier stop's name (stops close together).
  useEffect(() => {
    if (!map) return
    const declutter = () => {
      const pins = stops.map((s, i) => ({ s, p: map.project([shownLng[i], s.lat]), el: pinEls.current.get(s.id)?.el }))
      const placed: { x1: number; x2: number; y1: number; y2: number }[] = []
      const hit = (a: (typeof placed)[0], b: (typeof placed)[0]) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1
      const circles = pins.map(({ p }) => ({ x1: p.x - 16, x2: p.x + 16, y1: p.y - 16, y2: p.y + 16 }))
      pins.forEach(({ s, p, el }, i) => {
        const w = Math.min(150, s.name.length * 6.6 + 18)
        const box = { x1: p.x - w / 2, x2: p.x + w / 2, y1: p.y + 18, y2: p.y + 38 }
        const clash = placed.some((b) => hit(b, box)) || circles.some((c, j) => j !== i && hit(c, box))
        if (!clash) placed.push(box)
        el?.querySelector<HTMLElement>('[data-label]')?.style.setProperty('opacity', clash ? '0' : '1')
      })
    }
    declutter()
    map.on('moveend', declutter)
    return () => {
      map.off('moveend', declutter)
    }
  }, [map, stops, shownLng])

  const activeTarget = playing ? playing.leg + 1 : null
  const pins = stops.map((s, i) =>
    createPortal(
      <StopPin index={i} name={s.name} last={i === stops.length - 1 && i > 0} active={activeTarget === i || arrived === i} onClick={() => fitTo([[shownLng[i], s.lat]], 900, 10)} />,
      pinEls.current.get(s.id)!.el,
      s.id,
    ),
  )

  // The travelling car / plane.
  const vehicleEl = useMemo(() => document.createElement('div'), [])
  const [heading, setHeading] = useState({ bearing: 90, mode: 'drive' as LegMode })

  /* ---------------- Playing the trip ---------------- */

  const play = async () => {
    if (!map || legs.length === 0) return
    const token = ++playToken.current
    const alive = () => playToken.current === token
    if (isMobile) setSheetOpen(false)
    const progress = map.getSource('trip-progress') as GeoJSONSource
    const done: [number, number][][] = []
    const draw = (current?: [number, number][]) =>
      progress.setData({
        type: 'FeatureCollection',
        features: [...done, ...(current && current.length > 1 ? [current] : [])].map((c) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } })),
      })
    draw()
    vehicle.current?.remove()
    vehicle.current = new maplibregl.Marker({ element: vehicleEl, anchor: 'center' }).setLngLat(legs[0].coords[0]).addTo(map)
    vehicleEl.style.zIndex = '100'
    setArrived(null)

    for (let i = 0; i < legs.length; i++) {
      if (!alive()) return
      const leg = legs[i]
      setPlaying({ leg: i })
      setHeading((h) => ({ ...h, mode: leg.mode }))
      await wait(50) // let the sheet collapse so the padding is right
      fitTo(leg.coords, 1100, 10)
      await wait(1150)
      if (!alive()) return
      const m = measure(leg.coords)
      // Longer legs take a little longer, but every leg stays between ~2.5 and ~6 seconds.
      const duration = Math.min(6000, 2300 + Math.sqrt(m.total) * 70)
      const start = performance.now()
      let lastBearing = 0
      await new Promise<void>((resolve) => {
        const frame = (now: number) => {
          if (!alive()) return resolve()
          const t = easeInOut(Math.min(1, (now - start) / duration))
          const a = along(m, t)
          vehicle.current?.setLngLat(a.point)
          draw(a.upTo)
          if (Math.abs(a.bearing - lastBearing) > 4) {
            lastBearing = a.bearing
            setHeading({ bearing: a.bearing, mode: leg.mode })
          }
          if (t < 1) requestAnimationFrame(frame)
          else resolve()
        }
        requestAnimationFrame(frame)
      })
      if (!alive()) return
      done.push(leg.coords)
      draw()
      setArrived(i + 1)
      await wait(650)
    }
    if (!alive()) return
    setPlaying(null)
    vehicle.current?.remove()
    vehicle.current = null
    fitTo(legs.flatMap((l) => l.coords), 1200)
    await wait(2600)
    if (!alive()) return
    setArrived(null)
    clearTrail()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && playing && stopPlaying()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing, stopPlaying])
  useEffect(() => () => void playToken.current++, [])

  // Track the bottom sheet's height on iPhone, so the map keeps the route above it.
  useLayoutEffect(() => {
    const el = sheetRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSheetH(el.getBoundingClientRect().height))
    ro.observe(el)
    return () => ro.disconnect()
  }, [isMobile])

  /* ---------------- Layout ---------------- */

  const safe = {
    top: 'max(12px, env(safe-area-inset-top))',
    bottom: 'max(12px, env(safe-area-inset-bottom))',
    left: 'max(12px, env(safe-area-inset-left))',
    right: 'max(12px, env(safe-area-inset-right))',
  }

  const summary =
    stops.length < 2 ? (
      <span>{stops.length === 1 ? 'Add one more stop to see the route' : 'Add places you want to go'}</span>
    ) : (
      <span className="tabular-nums">
        {stops.length} stops · {fmtDistance(totals.km)}
        {totals.driveHours > 0 && <> · {fmtHours(totals.driveHours)} driving</>}
        {totals.flights > 0 && (
          <>
            {' '}
            · {totals.flights} {totals.flights === 1 ? 'flight' : 'flights'}
          </>
        )}
      </span>
    )

  const nowPlaying = playing && stops[playing.leg + 1] && (
    <div className="min-w-0 flex-1">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">
        Leg {playing.leg + 1} of {legs.length} · {legs[playing.leg].mode === 'fly' ? 'Flying' : 'Driving'}
      </p>
      <p className="truncate text-[15px] font-semibold">
        {stops[playing.leg].name} → {stops[playing.leg + 1].name}
      </p>
      <p className="text-xs text-white/55 tabular-nums">
        {fmtDistance(legs[playing.leg].km)} · {fmtHours(legs[playing.leg].hours)}
      </p>
    </div>
  )

  const controls = (
    <div className="flex items-center gap-2">
      {playing ? (
        <button type="button" onClick={stopPlaying} className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-white/15 px-4 text-[14px] font-semibold active:scale-95">
          <Square size={13} fill="currentColor" /> Stop
        </button>
      ) : (
        <button
          type="button"
          disabled={legs.length === 0}
          onClick={play}
          className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-accent px-4 text-[14px] font-semibold shadow-[0_4px_18px_rgba(10,132,255,0.45)] transition active:scale-95 disabled:opacity-40 disabled:shadow-none"
        >
          <Play size={14} fill="currentColor" /> Play trip
        </button>
      )}
      {!playing && (
        <IconButton label="Share this trip" disabled={stops.length === 0} onClick={share}>
          <Share size={17} />
        </IconButton>
      )}
      {!playing && !isMobile && (
        <IconButton label="Clear all stops" disabled={stops.length === 0} onClick={clearAll}>
          <Trash2 size={17} />
        </IconButton>
      )}
    </div>
  )

  const body = (
    <>
      <StopSearch onPick={addStop} full={stops.length >= MAX_STOPS} />
      {stops.length === 0 ? (
        <div className="px-1 py-3 text-[13px] leading-relaxed text-white/60">
          <p>Search for the places you want to go. Each one gets a pin, in order, and the map joins them into a route you can play.</p>
          <button type="button" onClick={() => ((fitNext.current = true), edit(() => EXAMPLE_PLAN))} className="mt-2 font-semibold text-accent">
            Try an example trip
          </button>
        </div>
      ) : (
        <>
          <StopList stops={stops} legs={legs} roads={roads} activeLeg={playing?.leg ?? null} onRemove={removeStop} onMove={moveStop} onToggleLeg={toggleLeg} onFocus={(i) => fitTo([[shownLng[i], stops[i].lat]], 900, 10)} />
          <p className="px-1 pb-1 text-[11.5px] leading-snug text-white/40">
            Drag <GripVertical size={11} className="inline -mt-px" /> to change the order. Tap a car or plane to switch how you get there.
            {isMobile && (
              <button type="button" onClick={clearAll} className="ml-1 font-semibold text-[#ff6b81]">
                Clear trip
              </button>
            )}
          </p>
        </>
      )}
    </>
  )

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0a1641]">
      {/* MapLibre forces position:relative on its container, so the map fills a wrapper instead. */}
      <div className="absolute inset-0">
        <div ref={container} className="h-full w-full" aria-label="Trip map" />
      </div>
      {pins}
      {createPortal(<Vehicle mode={heading.mode} bearing={heading.bearing} />, vehicleEl)}

      {isMobile ? (
        <>
          <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex" style={{ paddingTop: safe.top, paddingLeft: safe.left, paddingRight: safe.right }}>
            {titleCard}
          </header>

          {/* ---------- iPhone: bottom sheet with the trip ---------- */}
          <div
            ref={sheetRef}
            className="glass animate-sheet absolute inset-x-0 bottom-0 z-30 flex max-h-[58vh] flex-col rounded-t-[22px] border-b-0"
            style={{ paddingBottom: safe.bottom, paddingLeft: safe.left, paddingRight: safe.right }}
          >
            <button type="button" aria-label={sheetOpen ? 'Collapse' : 'Expand'} onClick={() => setSheetOpen((v) => !v)} className="flex h-6 w-full shrink-0 items-center justify-center">
              <span className="h-[5px] w-9 rounded-full bg-white/30" />
            </button>
            <div className="flex items-center gap-3 pb-2">
              {nowPlaying || (
                <button type="button" onClick={() => setSheetOpen((v) => !v)} className="min-w-0 flex-1 text-left">
                  <TripTitle plan={plan} onTitle={(title) => setPlan((p) => ({ ...p, title }))} readOnly />
                  <p className="truncate text-xs text-white/55">{summary}</p>
                </button>
              )}
              {controls}
            </div>
            {sheetOpen && !playing && <div className="no-scrollbar -mx-1 flex min-h-0 flex-col gap-2 overflow-y-auto px-1 pb-1">{body}</div>}
            {!sheetOpen && !playing && (
              <button type="button" onClick={() => setSheetOpen(true)} className="flex items-center justify-center gap-1 pb-1 text-xs font-medium text-white/50">
                Show stops <ChevronDown size={13} className="rotate-180" />
              </button>
            )}
          </div>
        </>
      ) : (
        /* ---------- Desktop: title card and the trip panel on the left ---------- */
        <div className="pointer-events-none absolute bottom-0 left-0 top-0 z-20 flex w-[404px] flex-col gap-3 p-4">
          <div className="flex">{titleCard}</div>
          <section className="glass animate-rise pointer-events-auto flex min-h-0 flex-col gap-3 rounded-[20px] p-4">
            {nowPlaying ? (
              <div className="flex items-center gap-3">{nowPlaying}</div>
            ) : (
              <div>
                <TripTitle plan={plan} onTitle={(title) => setPlan((p) => ({ ...p, title }))} />
                <p className="text-xs text-white/55">{summary}</p>
              </div>
            )}
            {controls}
            <div className="no-scrollbar -mx-1 flex min-h-0 flex-col gap-2 overflow-y-auto px-1">{body}</div>
          </section>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Small pieces.                                                       */
/* ------------------------------------------------------------------ */

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/15 active:scale-90 disabled:opacity-35"
    >
      {children}
    </button>
  )
}

function TripTitle({ plan, onTitle, readOnly }: { plan: Plan; onTitle: (t: string) => void; readOnly?: boolean }) {
  if (readOnly) return <p className="truncate text-[16px] font-semibold">{plan.title || 'My trip'}</p>
  return (
    <input
      value={plan.title}
      onChange={(e) => onTitle(e.target.value.slice(0, 60))}
      placeholder="My trip"
      aria-label="Trip name"
      className="w-full bg-transparent text-[17px] font-semibold tracking-[-0.01em] outline-none placeholder:text-white"
    />
  )
}

function StopPin({ index, name, last, active, onClick }: { index: number; name: string; last: boolean; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="pin-enter group relative flex flex-col items-center" aria-label={`Stop ${letter(index)}: ${name}`}>
      <span
        className={`relative flex h-[30px] w-[30px] items-center justify-center rounded-full border-[2.5px] border-white text-[13px] font-bold text-white shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-transform duration-300 ${last ? 'bg-[#ff375f]' : 'bg-accent'} ${active ? 'pin-pulse scale-[1.18]' : ''}`}
      >
        {letter(index)}
      </span>
      <span data-label className="pointer-events-none absolute top-[34px] max-w-[150px] transition-opacity duration-200 truncate whitespace-nowrap rounded-full bg-[rgba(20,22,30,0.78)] px-2 py-0.5 text-[11px] font-semibold text-white shadow-[0_1px_6px_rgba(0,0,0,0.4)] backdrop-blur-md">
        {name}
      </span>
    </button>
  )
}

function Vehicle({ mode, bearing }: { mode: LegMode; bearing: number }) {
  // Lucide's plane points north-east, so turn it to the heading; the car faces right, so mirror it when heading west.
  const icon =
    mode === 'fly' ? (
      <Plane size={17} strokeWidth={2.3} style={{ transform: `rotate(${bearing - 45}deg)` }} />
    ) : (
      <Car size={17} strokeWidth={2.3} style={{ transform: bearing < 0 ? 'scaleX(-1)' : undefined }} />
    )
  return (
    <div className="relative flex h-9 w-9 items-center justify-center">
      <span className="absolute inset-[-10px] rounded-full bg-[radial-gradient(circle,rgba(120,190,255,0.55),rgba(10,132,255,0)_68%)]" />
      <span className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-accent bg-white text-accent shadow-[0_0_18px_rgba(10,132,255,0.9)]">{icon}</span>
    </div>
  )
}

/** "Add a stop" search box, using the same free OpenStreetMap search as adding a place. */
function StopSearch({ onPick, full }: { onPick: (s: FoundSpot) => void; full: boolean }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<FoundSpot[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    const t = q.trim()
    if (t.length < 2) {
      setResults([])
      setLoading(false)
      return
    }
    const ctrl = new AbortController()
    setLoading(true)
    const timer = window.setTimeout(() => {
      geocode(t, ctrl.signal)
        .then((r) => {
          setResults(r)
          setFailed(false)
          setActive(0)
          setLoading(false)
        })
        .catch(() => {
          if (ctrl.signal.aborted) return
          setFailed(true)
          setLoading(false)
        })
    }, 300)
    return () => {
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [q])

  const pick = (s: FoundSpot) => {
    onPick(s)
    setQ('')
    setResults([])
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex h-11 items-center gap-2 rounded-[12px] bg-white/[0.09] px-3">
        {loading ? <Loader2 size={16} className="shrink-0 animate-spin text-white/55" /> : <Search size={16} className="shrink-0 text-white/55" />}
        <input
          value={q}
          disabled={full}
          enterKeyHint="search"
          autoCorrect="off"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(a + 1, results.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(a - 1, 0))
            } else if (e.key === 'Enter' && results[active]) pick(results[active])
            else if (e.key === 'Escape') setQ('')
          }}
          placeholder={full ? 'This trip is full' : 'Add a stop: city, park, landmark…'}
          aria-label="Add a stop"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/45"
        />
        {q && (
          <button type="button" aria-label="Clear" onClick={() => setQ('')} className="rounded-full bg-white/20 p-0.5 text-white/80">
            <X size={12} strokeWidth={3} />
          </button>
        )}
      </div>
      {q.trim().length >= 2 && (
        <ul className="animate-fade-in overflow-hidden rounded-[12px] bg-white/[0.05]">
          {failed && <li className="px-3 py-2.5 text-[13px] text-white/60">Search isn't responding right now. Try again in a moment.</li>}
          {!failed && !loading && results.length === 0 && <li className="px-3 py-2.5 text-[13px] text-white/60">No matches.</li>}
          {results.map((r, i) => (
            <li key={r.key}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(r)}
                className={`flex w-full flex-col px-3 py-2 text-left transition ${i === active ? 'bg-white/10' : ''}`}
              >
                <span className="truncate text-[14px] font-medium">{r.name}</span>
                <span className="truncate text-xs text-white/50">{[r.city !== r.name ? r.city : '', r.region, r.country].filter(Boolean).join(', ') || r.type}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The ordered list of stops, with the leg between each pair. Drag the grip to reorder (works with touch too). */
function StopList({
  stops,
  legs,
  roads,
  activeLeg,
  onRemove,
  onMove,
  onToggleLeg,
  onFocus,
}: {
  stops: Stop[]
  legs: Leg[]
  roads: Record<string, RoadState>
  activeLeg: number | null
  onRemove: (id: string) => void
  onMove: (from: number, to: number) => void
  onToggleLeg: (i: number) => void
  onFocus: (i: number) => void
}) {
  const rows = useRef<(HTMLLIElement | null)[]>([])
  const [drag, setDrag] = useState<{ from: number; startY: number; dy: number; over: number; rects: DOMRect[] } | null>(null)

  const onDown = (e: React.PointerEvent, i: number) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const rects = rows.current.slice(0, stops.length).map((r) => r!.getBoundingClientRect())
    setDrag({ from: i, startY: e.clientY, dy: 0, over: i, rects })
  }
  const onMoveDrag = (e: React.PointerEvent) => {
    if (!drag) return
    const d = drag
    const dy = e.clientY - d.startY
    const r = d.rects[d.from]
    const centre = r.top + r.height / 2 + dy
    let over = 0
    d.rects.forEach((x, j) => {
      if (centre > x.top + x.height / 2) over = j
    })
    if (centre < d.rects[0].top + d.rects[0].height / 2) over = 0
    setDrag({ ...d, dy, over })
  }
  const onUp = () => {
    if (!drag) return
    onMove(drag.from, drag.over)
    setDrag(null)
  }

  const shift = (j: number) => {
    if (!drag || j === drag.from) return 0
    const h = drag.rects[drag.from].height
    if (drag.from < drag.over && j > drag.from && j <= drag.over) return -h
    if (drag.from > drag.over && j < drag.from && j >= drag.over) return h
    return 0
  }

  return (
    <ol className="flex flex-col">
      {stops.map((s, i) => {
        const leg = i > 0 ? legs[i - 1] : null
        const road = leg ? roads[legKey(stops[i - 1], s)] : undefined
        const dragging = drag?.from === i
        return (
          <li
            key={s.id}
            ref={(el) => {
              rows.current[i] = el
            }}
            className={`relative ${dragging ? 'z-10' : drag ? 'transition-transform duration-200' : ''}`}
            style={{ transform: dragging ? `translateY(${drag!.dy}px)` : `translateY(${shift(i)}px)` }}
          >
            {leg && (
              <div className="flex items-center gap-2 py-0.5 pl-[22px]">
                <span className={`h-5 w-[2px] rounded-full ${activeLeg === i - 1 ? 'bg-accent' : 'bg-white/20'}`} />
                <button
                  type="button"
                  onClick={() => onToggleLeg(i - 1)}
                  title={leg.mode === 'drive' ? 'Driving. Tap to fly this leg instead.' : 'Flying. Tap to drive this leg instead.'}
                  className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums transition hover:bg-white/10 ${activeLeg === i - 1 ? 'bg-accent/20 text-white' : 'text-white/60'}`}
                >
                  {leg.mode === 'fly' ? <Plane size={12} /> : <Car size={12} />}
                  {leg.loading ? (
                    <span className="flex items-center gap-1">
                      <Loader2 size={11} className="animate-spin" /> Finding roads…
                    </span>
                  ) : (
                    <span>
                      {fmtHours(leg.hours)} · {fmtDistance(leg.km)}
                      {leg.noRoad && ' · no road, flying'}
                      {road?.status === 'error' && leg.mode === 'drive' && ' · straight line (routes offline)'}
                    </span>
                  )}
                </button>
              </div>
            )}
            <div className={`group flex items-center gap-2 rounded-[12px] py-1.5 pr-1 ${dragging ? 'bg-white/15 shadow-lift' : 'hover:bg-white/[0.06]'}`}>
              <span
                onPointerDown={(e) => onDown(e, i)}
                onPointerMove={onMoveDrag}
                onPointerUp={onUp}
                onPointerCancel={() => setDrag(null)}
                className="flex h-9 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-white/35 active:cursor-grabbing"
                aria-label="Drag to reorder"
              >
                <GripVertical size={16} />
              </span>
              <span className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${i === stops.length - 1 && i > 0 ? 'bg-[#ff375f]' : 'bg-accent'}`}>{letter(i)}</span>
              <button type="button" onClick={() => onFocus(i)} className="min-w-0 flex-1 text-left">
                <p className="truncate text-[14px] font-medium">{s.name}</p>
                {s.detail && <p className="truncate text-xs text-white/50">{s.detail}</p>}
              </button>
              <button type="button" aria-label={`Remove ${s.name}`} onClick={() => onRemove(s.id)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/40 transition hover:bg-white/10 hover:text-white">
                <X size={15} />
              </button>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
