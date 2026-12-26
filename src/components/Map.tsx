import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Supercluster from 'supercluster'
import { CAMERA } from '../config'
import { boundsOf } from '../lib/data'
import { buildMapStyle } from '../lib/mapStyle'
import type { Area, Place } from '../lib/types'
import AreaPin from './AreaPin'
import PlacePin, { PlaceClusterPin } from './PlacePin'

/** 'flat': endless sideways map that wraps round the world. 'globe': a 3D globe you can spin. */
export type MapViewMode = 'flat' | 'globe'

interface Props {
  /** Flat map or globe. */
  view: MapViewMode
  places: Place[]
  areas: Area[]
  selectedArea: Area | null
  selectedPlace: Place | null
  focusCountry: string | null
  isMobile: boolean
  /** Height of the mobile bottom sheet / width of the desktop drawer, so pins aren't hidden behind it. */
  panelSize: number
  listOpen: boolean
  /** Bumps whenever the user asks to re-fit the same view (e.g. clicks the area they are already in). */
  refitToken: number
  onSelectArea: (id: string) => void
  onSelectPlace: (id: string) => void
  /** A spot being added in admin mode: the map flies there and shows a temporary pin. */
  preview?: { lng: number; lat: number } | null
}

// Vite can't see MapLibre's worker file on its own, so point MapLibre at the bundled copy.
maplibregl.setWorkerUrl(workerUrl)

const FAINT_SOURCE = 'faint-places'

/** Cover photo + most common type for a group of places, used to draw its tile. */
function coverOf(places: Place[]): { photo?: string; type: string } {
  const photo = places.find((p) => p.thumbs.length)?.thumbs[0]
  const counts = new Map<string, number>()
  for (const p of places) counts.set(p.type, (counts.get(p.type) ?? 0) + 1)
  const type = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  return { photo, type }
}

/** Angle in degrees between two points on the globe, as seen from its centre. */
function angleBetween(lng1: number, lat1: number, lng2: number, lat2: number) {
  const r = Math.PI / 180
  const cos = Math.sin(lat1 * r) * Math.sin(lat2 * r) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lng2 - lng1) * r)
  return Math.acos(Math.max(-1, Math.min(1, cos))) / r
}

/* ------------------------------------------------------------------ */
/* Renders React components as MapLibre HTML markers, with exit fades. */
/* ------------------------------------------------------------------ */

interface MarkerItem {
  key: string
  lngLat: [number, number]
  z?: number
  anchor?: 'center' | 'bottom'
  /** Pixel nudge away from the true point, so neighbouring pins don't sit on top of each other. */
  offset?: [number, number]
  render: (exiting: boolean) => ReactNode
}
interface Entry {
  el: HTMLDivElement
  marker: maplibregl.Marker | null
  render: (exiting: boolean) => ReactNode
  exiting: boolean
  timer?: number
}

function useMarkers(map: maplibregl.Map | null, items: MarkerItem[]): ReactNode[] {
  const store = useRef(new Map<string, Entry>())
  const [, bump] = useReducer((x: number) => x + 1, 0)
  const live = new Set(items.map((i) => i.key))
  const portals: ReactNode[] = []

  for (const it of items) {
    let e = store.current.get(it.key)
    if (!e) {
      e = { el: document.createElement('div'), marker: null, render: it.render, exiting: false }
      store.current.set(it.key, e)
    }
    e.render = it.render
    e.exiting = false
    portals.push(createPortal(it.render(false), e.el, it.key))
  }
  for (const [k, e] of store.current) {
    if (live.has(k)) continue
    e.exiting = true
    portals.push(createPortal(e.render(true), e.el, k))
  }

  useEffect(() => {
    if (!map) return
    for (const it of items) {
      const e = store.current.get(it.key)
      if (!e) continue
      if (e.timer) {
        clearTimeout(e.timer)
        e.timer = undefined
      }
      if (!e.marker) e.marker = new maplibregl.Marker({ element: e.el, anchor: it.anchor ?? 'bottom', opacityWhenCovered: 0 }).setLngLat(it.lngLat).addTo(map)
      else e.marker.setLngLat(it.lngLat)
      e.marker.setOffset(it.offset ?? [0, 0])
      e.el.style.zIndex = String(it.z ?? 1)
    }
    for (const [k, e] of store.current) {
      if (!e.exiting || e.timer) continue
      e.el.style.zIndex = '0'
      e.timer = window.setTimeout(() => {
        e.marker?.remove()
        store.current.delete(k)
        bump()
      }, 240)
    }
  })

  return portals
}

/* ------------------------------------------------------------------ */
/* Nudges overlapping pins apart so every spot stays visible.          */
/* ------------------------------------------------------------------ */

/** From this zoom on (roughly a country), the map shows every spot instead of one pin per area. */
const SPOTS_ZOOM = 3.5
/** Spots closer than this many pixels are merged into one pin (only truly piled-up spots). */
const MERGE_RADIUS = 8

interface Box {
  x: number
  y: number
  size: number
  fixed?: boolean
}

/**
 * Pushes pins apart until they no longer overlap, while a weak spring pulls each one back
 * towards its real position. Returns each pin's pixel offset from where it really is.
 */
function spreadOut(boxes: Box[]): [number, number][] {
  const pos = boxes.map((b) => ({ x: b.x, y: b.y }))
  const GAP = 6
  for (let iter = 0; iter < 80; iter++) {
    let moved = false
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = pos[i]
        const b = pos[j]
        const need = (boxes[i].size + boxes[j].size) / 2 + GAP
        let dx = b.x - a.x
        let dy = b.y - a.y
        const ox = need - Math.abs(dx)
        const oy = need - Math.abs(dy)
        if (ox <= 0 || oy <= 0) continue
        moved = true
        if (dx === 0 && dy === 0) {
          // Same spot: fan them out in a stable direction.
          const ang = (j * 2.399963) % (Math.PI * 2)
          dx = Math.cos(ang)
          dy = Math.sin(ang)
        }
        // Move along the axis that needs the smaller push.
        const pushX = ox < oy * 1.4
        const amt = (pushX ? ox : oy) / 2 + 0.5
        const sx = pushX ? Math.sign(dx || 1) * amt : 0
        const sy = pushX ? 0 : Math.sign(dy || 1) * amt
        const wi = boxes[i].fixed ? 0 : boxes[j].fixed ? 2 : 1
        const wj = boxes[j].fixed ? 0 : boxes[i].fixed ? 2 : 1
        a.x -= sx * wi
        a.y -= sy * wi
        b.x += sx * wj
        b.y += sy * wj
      }
    }
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].fixed) continue
      pos[i].x += (boxes[i].x - pos[i].x) * 0.04
      pos[i].y += (boxes[i].y - pos[i].y) * 0.04
    }
    if (!moved && iter > 2) break
  }
  return pos.map((p, i) => [Math.round(p.x - boxes[i].x), Math.round(p.y - boxes[i].y)])
}

export default function MapView(props: Props) {
  const { places, areas, selectedArea, selectedPlace, focusCountry, isMobile, panelSize, listOpen, refitToken } = props
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const [zoom, setZoom] = useState(1)
  const [exactZoom, setExactZoom] = useState(1)
  // Bumped after the map stops moving, so pins are re-spread for the part of the world now in view
  // (on the globe, turning it changes which pins sit next to each other).
  const [, setMoveTick] = useState(0)
  // Zoomed in to about country level or closer, every spot gets its own pin (not just the selected area's).
  const allSpots = exactZoom >= SPOTS_ZOOM
  const showSpots = allSpots || !!selectedArea
  const spotPlaces = useMemo(() => (allSpots || !selectedArea ? places : selectedArea.places), [allSpots, selectedArea, places])
  const cb = useRef(props)
  cb.current = props

  // Create the map once.
  useEffect(() => {
    const m = new maplibregl.Map({
      container: container.current!,
      style: buildMapStyle(),
      center: [20, 25],
      zoom: 1.2,
      minZoom: -0.6, // low enough to fit the whole world on a phone
      maxZoom: 18,
      attributionControl: false,
      // Swiping past the date line carries on round the world (left joins right).
      renderWorldCopies: true,
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 150,
    })
    m.touchZoomRotate.disableRotation()
    m.keyboard.disableRotation()
    const phone = window.matchMedia('(max-width: 767px)').matches
    if (!phone) m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    // Keep the map credits as a small (i) button, like Apple's "Legal" link.
    m.addControl(new maplibregl.AttributionControl({ compact: true }), phone ? 'bottom-left' : 'bottom-right')
    m.once('load', () => m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    const onZoom = () => setZoom((z) => (Math.floor(m.getZoom()) !== z ? Math.floor(m.getZoom()) : z))
    m.on('zoom', onZoom)
    // Re-spread the pins once a zoom settles.
    const onZoomEnd = () => setExactZoom(Math.round(m.getZoom() * 4) / 4)
    m.on('zoomend', onZoomEnd)
    m.once('load', onZoomEnd)
    m.on('moveend', () => setMoveTick((t) => t + 1))
    m.once('load', () => setMap(m))
    return () => m.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Flat map or globe.
  const view = props.view
  useEffect(() => {
    if (!map) return
    const apply = () => {
      map.setProjection({ type: view === 'globe' ? 'globe' : 'mercator' })
      // A soft blue glow round the globe, like the atmosphere seen from space.
      if (view === 'globe') {
        map.setSky({ 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 4, 0.6, 7, 0] })
        // Zoomed right out, the globe would be a small ball; grow it to fill most of the screen.
        const { clientWidth: w, clientHeight: h } = map.getContainer()
        const lat = Math.min(Math.abs(map.getCenter().lat), 60) * (Math.PI / 180)
        const fill = Math.log2((0.86 * Math.min(w, h) * Math.PI) / (512 * Math.cos(lat)))
        if (map.getZoom() < fill) map.easeTo({ zoom: fill, duration: 600 })
      }
      setMoveTick((t) => t + 1)
    }
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  }, [map, view])

  // Faint dots for places outside the selected area.
  const faintData = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: selectedArea && !allSpots
        ? places
            .filter((p) => p.areaId !== selectedArea.id)
            .map((p) => ({ type: 'Feature' as const, properties: { id: p.id }, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] } }))
        : [],
    }),
    [places, selectedArea, allSpots],
  )
  const faintRef = useRef(faintData)
  faintRef.current = faintData
  useEffect(() => {
    if (!map) return
    const ensure = () => {
      if (!map.isStyleLoaded()) return
      const src = map.getSource(FAINT_SOURCE) as maplibregl.GeoJSONSource | undefined
      if (src) return src.setData(faintRef.current)
      map.addSource(FAINT_SOURCE, { type: 'geojson', data: faintRef.current })
      map.addLayer({
        id: FAINT_SOURCE,
        type: 'circle',
        source: FAINT_SOURCE,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2.5, 10, 4.5],
          'circle-color': '#ffffff',
          'circle-opacity': 0.55,
          'circle-stroke-width': 1,
          'circle-stroke-color': '#0a1641',
          'circle-stroke-opacity': 0.5,
        },
      })
    }
    ensure()
    map.on('styledata', ensure)
    return () => {
      map.off('styledata', ensure)
    }
  }, [map, faintData])

  // Cluster area pins so they don't overlap at world zoom.
  const index = useMemo(() => {
    const sc = new Supercluster<{ areaId: string; count: number }, { count: number }>({
      radius: 72,
      maxZoom: 15,
      map: (p) => ({ count: p.count }),
      reduce: (acc, p) => {
        acc.count += p.count
      },
    })
    sc.load(
      areas.map((a) => ({
        type: 'Feature',
        properties: { areaId: a.id, count: a.places.length },
        geometry: { type: 'Point', coordinates: a.center },
      })),
    )
    return sc
  }, [areas])

  // Spots inside the selected area can also sit on top of each other (e.g. three pins in Zion),
  // so they get their own light clustering. The selected spot is always shown on its own.
  const placeIndex = useMemo(() => {
    const sc = new Supercluster<{ id: string }>({ radius: MERGE_RADIUS, maxZoom: 17 })
    sc.load(
      spotPlaces
        .filter((p) => p.id !== selectedPlace?.id)
        .map((p) => ({ type: 'Feature', properties: { id: p.id }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })),
    )
    return sc
  }, [spotPlaces, selectedPlace?.id])

  const areaById = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas])

  /* ---------- camera ---------- */
  const padding = () => {
    const p = isMobile ? { top: 200, bottom: 110, left: 48, right: 48 } : { top: 180, bottom: 70, left: listOpen ? 450 : 90, right: 90 }
    return p
  }
  const panelOffset = (): [number, number] => {
    if (!selectedPlace) return [0, 0]
    // Centre the pin in the part of the map that isn't covered by the header or the panel.
    return isMobile ? [0, -(panelSize - 150) / 2] : [-panelSize / 2, 20]
  }

  const prev = useRef<{ area?: string; place?: string; country?: string | null; token?: number; ready?: boolean; places?: Place[] }>({})
  useEffect(() => {
    if (!map || !places.length) return
    const before = prev.current
    prev.current = { area: selectedArea?.id, place: selectedPlace?.id, country: focusCountry, token: refitToken, ready: true, places }
    const duration = before.ready ? CAMERA.flyDurationMs : 0
    const pad = padding()

    if (selectedPlace && selectedArea) {
      const sameArea = before.area === selectedArea.id
      if (before.place === selectedPlace.id && before.token === refitToken) return
      const areaZoom =
        selectedArea.places.length === 1
          ? CAMERA.singlePlaceZoom
          : (map.cameraForBounds(selectedArea.bounds, { padding: pad, maxZoom: CAMERA.maxAreaZoom })?.zoom ?? CAMERA.singlePlaceZoom)
      const z = Math.min(Math.max(areaZoom, sameArea && before.ready ? map.getZoom() : 0), 16)
      map.flyTo({ center: [selectedPlace.lng, selectedPlace.lat], zoom: z, offset: panelOffset(), duration, essential: true })
      return
    }
    if (selectedArea) {
      if (before.area === selectedArea.id && !before.place && before.token === refitToken) return
      if (before.area === selectedArea.id && before.place && before.token === refitToken) return // just closed the panel
      if (selectedArea.places.length === 1) {
        const p = selectedArea.places[0]
        map.flyTo({ center: [p.lng, p.lat], zoom: CAMERA.singlePlaceZoom, duration, essential: true })
      } else {
        map.fitBounds(selectedArea.bounds, { padding: pad, maxZoom: CAMERA.maxAreaZoom, duration, essential: true })
      }
      return
    }
    if (before.ready && before.country === focusCountry && !before.area && before.token === refitToken && before.places === places) return
    const target = focusCountry ? places.filter((p) => p.country === focusCountry) : places
    if (!target.length) return
    const b = boundsOf(target)
    if (target.length === 1 || (b[0][0] === b[1][0] && b[0][1] === b[1][1])) {
      map.flyTo({ center: b[0], zoom: focusCountry ? 6 : 3, duration, essential: true })
    } else {
      const cam = map.cameraForBounds(b, { padding: pad, maxZoom: focusCountry ? 7 : 5 })
      if (cam && cam.zoom !== undefined && cam.zoom < 0.9) {
        // On tall phone screens MapLibre can't zoom out far enough to show the whole world,
        // so centre on where most of the places are instead of the middle of the bounding box.
        const lng = target.reduce((sum, p) => sum + p.lng, 0) / target.length
        const lat = target.reduce((sum, p) => sum + p.lat, 0) / target.length
        map.flyTo({ center: [lng, lat], zoom: cam.zoom, duration, essential: true })
      } else {
        map.fitBounds(b, { padding: pad, maxZoom: focusCountry ? 7 : 5, duration, essential: true })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, places, selectedArea, selectedPlace, focusCountry, refitToken])

  // Fly to a spot found with the add-a-place search, leaving room for the form.
  const preview = props.preview
  useEffect(() => {
    if (!map || !preview) return
    const offset: [number, number] = isMobile ? [0, -Math.round(window.innerHeight * 0.27)] : [-210, 0]
    map.flyTo({ center: [preview.lng, preview.lat], zoom: Math.max(map.getZoom(), 14), offset, duration: CAMERA.flyDurationMs, essential: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, preview?.lng, preview?.lat])

  /* ---------- markers ---------- */
  const items: MarkerItem[] = []
  if (map && !showSpots) {
    const clusters = index.getClusters([-180, -85, 180, 85], zoom)
    for (const c of clusters) {
      const coords = c.geometry.coordinates as [number, number]
      if ('cluster' in c.properties && c.properties.cluster) {
        const id = c.properties.cluster_id
        const leaves = index.getLeaves(id, Infinity).map((l) => areaById.get(l.properties.areaId)).filter(Boolean) as Area[]
        const count = leaves.reduce((s, a) => s + a.places.length, 0)
        const key = 'c:' + leaves.map((a) => a.id).sort().join('|')
        items.push({
          key,
          lngLat: coords,
          z: 2,
          render: (exiting) => (
            <AreaPin
              cluster
              exiting={exiting}
              count={count}
              {...coverOf(leaves.flatMap((a) => a.places))}
              label={`${leaves.length} areas · ${count} places`}
              onClick={() => {
                const b = boundsOf(leaves.flatMap((a) => a.places))
                const expand = index.getClusterExpansionZoom(id)
                const cam = map.cameraForBounds(b, { padding: padding(), maxZoom: CAMERA.maxAreaZoom })
                map.flyTo({
                  center: cam?.center ?? coords,
                  zoom: Math.max(expand + 0.2, cam?.zoom ?? expand),
                  duration: CAMERA.flyDurationMs,
                  essential: true,
                })
              }}
            />
          ),
        })
      } else {
        const a = areaById.get((c.properties as { areaId: string }).areaId)
        if (!a) continue
        const n = a.places.length
        items.push({
          key: 'a:' + a.id,
          lngLat: a.center,
          z: 3,
          render: (exiting) => (
            <AreaPin
              exiting={exiting}
              count={n}
              {...coverOf(a.places)}
              label={`${a.name} · ${n} ${n === 1 ? 'place' : 'places'}`}
              onClick={() => cb.current.onSelectArea(a.id)}
            />
          ),
        })
      }
    }
  }
  if (map && showSpots) {
    const byId = new Map(spotPlaces.map((p, i) => [p.id, { p, i }]))
    const pushPlace = (p: Place, i: number) => {
      const sel = selectedPlace?.id === p.id
      items.push({
        key: 'p:' + p.id,
        lngLat: [p.lng, p.lat],
        z: sel ? 10 : 4,
        render: (exiting) => (
          <PlacePin place={p} selected={sel} exiting={exiting} delayMs={selectedArea ? Math.min(i * 35, 400) : 0} onClick={() => cb.current.onSelectPlace(p.id)} />
        ),
      })
    }
    for (const c of placeIndex.getClusters([-180, -85, 180, 85], Math.floor(exactZoom))) {
      const coords = c.geometry.coordinates as [number, number]
      if ('cluster' in c.properties && c.properties.cluster) {
        const id = c.properties.cluster_id
        const leaves = placeIndex.getLeaves(id, Infinity).map((l) => byId.get(l.properties.id)!.p)
        items.push({
          key: 'pc:' + leaves.map((p) => p.id).sort().join('|'),
          lngLat: coords,
          z: 5,
          render: (exiting) => (
            <PlaceClusterPin
              exiting={exiting}
              count={leaves.length}
              {...coverOf(leaves)}
              label={leaves.map((p) => p.place).join(' · ')}
              onClick={() => {
                const b = boundsOf(leaves)
                const cam = map.cameraForBounds(b, { padding: 80, maxZoom: 17 })
                map.flyTo({
                  center: cam?.center ?? coords,
                  zoom: Math.max(placeIndex.getClusterExpansionZoom(id) + 0.3, cam?.zoom ?? 0),
                  offset: panelOffset(),
                  duration: CAMERA.flyDurationMs,
                  essential: true,
                })
              }}
            />
          ),
        })
      } else {
        const e = byId.get((c.properties as { id: string }).id)
        if (e) pushPlace(e.p, e.i)
      }
    }
    if (selectedPlace && byId.has(selectedPlace.id)) pushPlace(selectedPlace, byId.get(selectedPlace.id)!.i)

    // Spread the pins so none hide behind another. Pins are anchored at their bottom centre,
    // so the box kept clear is centred half a tile above the point.
    const c = map.getCenter()
    const globe = view === 'globe'
    // On the globe, drop pins near the edge or round the back: from the camera you only see
    // a bit less than half the world, and a pin on the rim would hang off into space.
    if (globe) {
      for (let k = items.length - 1; k >= 0; k--) {
        const [lng, lat] = items[k].lngLat
        if (items[k].z !== 10 && angleBetween(c.lng, c.lat, lng, lat) > 75) items.splice(k, 1)
      }
    }
    const boxes: Box[] = items.map((it) => {
      const [lng, lat] = it.lngLat
      // On the flat map, measure each pin on the copy of the world that's in view.
      const pt = map.project([globe ? lng : lng + 360 * Math.round((c.lng - lng) / 360), lat])
      // On the globe, pins round the back are hidden, so they mustn't push visible pins about.
      if (globe && angleBetween(c.lng, c.lat, lng, lat) > 88) return { x: -1e6, y: -1e6, size: 0, fixed: true }
      const size = it.key.startsWith('pc:') ? 56 : it.z === 10 ? 62 : 50
      return { x: pt.x, y: pt.y - size / 2, size, fixed: it.z === 10 }
    })
    spreadOut(boxes).forEach((o, k) => (items[k].offset = o))
  }
  if (map && preview) {
    items.push({
      key: `new:${preview.lng},${preview.lat}`,
      lngLat: [preview.lng, preview.lat],
      z: 20,
      anchor: 'bottom',
      render: (exiting) => (
        <div className={exiting ? 'pin-exit' : 'pin-enter'} aria-label="New place">
          <svg width="34" height="44" viewBox="0 0 34 44" className="drop-shadow-[0_4px_8px_rgba(0,0,0,0.45)]">
            <path d="M17 43s15-14.2 15-26A15 15 0 0 0 2 17c0 11.8 15 26 15 26z" fill="#ff3b30" stroke="white" strokeWidth="2" />
            <circle cx="17" cy="17" r="5.5" fill="white" />
          </svg>
        </div>
      ),
    })
  }
  const portals = useMarkers(map, items)

  return (
    <>
      <div className={`absolute inset-0 ${view === 'globe' ? 'space-bg' : ''}`}>
        <div ref={container} className="h-full w-full" aria-label="Map of places I've been" />
      </div>
      {portals}
    </>
  )
}
