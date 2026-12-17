import { ImagePlus, Loader2, MapPin, Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { addPlace, newPlaceId } from '../lib/admin'
import { areaKey } from '../lib/data'
import type { Override, Place } from '../lib/types'

/** One search result from the free OpenStreetMap geocoders (Photon, with Nominatim as a backup). */
export interface FoundSpot {
  key: string
  name: string
  city: string
  region: string
  country: string
  type: string
  lng: number
  lat: number
}

/* ------------------------------------------------------------------ */
/* Geocoding: Photon (made for search-as-you-type), Nominatim backup.  */
/* ------------------------------------------------------------------ */

const TYPE_FROM_OSM: [RegExp, string][] = [
  [/^(peak|volcano|mountain_range|ridge|saddle)$/, 'Mountain'],
  [/^viewpoint$/, 'Viewpoint'],
  [/^(museum|gallery)$/, 'Museum'],
  [/^(restaurant|fast_food|food_court|bakery|ice_cream)$/, 'Food'],
  [/^cafe$/, 'Cafe'],
  [/^(beach|bay)$/, 'Beach'],
  [/^waterfall$/, 'Waterfall'],
  [/^(hot_spring|spring)$/, 'Spring'],
  [/^(lake|water|reservoir|pond)$/, 'Lake'],
  [/^(park|nature_reserve|national_park|garden|protected_area|forest|wood)$/, 'Park'],
  [/^(city|town|suburb|neighbourhood|quarter|borough)$/, 'City'],
  [/^(village|hamlet|locality)$/, 'Village'],
  [/^(university|college)$/, 'University'],
  [/^school$/, 'School'],
  [/^(hotel|hostel|guest_house|motel|resort|apartment)$/, 'Hotel'],
  [/^stadium$/, 'Stadium'],
  [/^theme_park$/, 'Theme park'],
  [/^(marketplace|market)$/, 'Market'],
  [/^(mall|supermarket|department_store|clothes|gift)$/, 'Shop'],
  [/^(castle|fort|palace)$/, 'Castle'],
  [/^(marina|harbour)$/, 'Marina'],
  [/^(square|plaza)$/, 'Square'],
  [/^(state|province|region)$/, 'State'],
  [/^country$/, 'Country'],
]
const typeFromOsm = (v: string) => TYPE_FROM_OSM.find(([re]) => re.test(v))?.[1] ?? 'Landmark'

interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: { osm_id?: number; osm_value?: string; name?: string; street?: string; housenumber?: string; city?: string; district?: string; county?: string; state?: string; country?: string }
}
interface NominatimHit {
  place_id: number
  lat: string
  lon: string
  name?: string
  type?: string
  display_name: string
  address?: Record<string, string>
}

export async function geocode(q: string, signal: AbortSignal): Promise<FoundSpot[]> {
  try {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=en`, { signal })
    if (!r.ok) throw new Error(String(r.status))
    const j = (await r.json()) as { features: PhotonFeature[] }
    return j.features.map((f, i) => {
      const p = f.properties
      const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || p.state || p.country || 'Unnamed place'
      const isArea = /^(city|town|village|state|country)$/.test(p.osm_value ?? '')
      return {
        key: `p${p.osm_id ?? i}-${i}`,
        name,
        city: isArea && p.osm_value !== 'state' && p.osm_value !== 'country' ? name : p.city || p.district || p.county || '',
        region: p.osm_value === 'state' ? name : p.state || '',
        country: p.country || (p.osm_value === 'country' ? name : ''),
        type: typeFromOsm(p.osm_value ?? ''),
        lng: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
      }
    })
  } catch (e) {
    if (signal.aborted) throw e
    // Photon is down or busy: fall back to Nominatim (same OpenStreetMap data).
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&accept-language=en&q=${encodeURIComponent(q)}`, { signal })
    const hits = (await r.json()) as NominatimHit[]
    return hits.map((h) => {
      const a = h.address ?? {}
      return {
        key: `n${h.place_id}`,
        name: h.name || h.display_name.split(',')[0],
        city: a.city || a.town || a.village || a.county || '',
        region: a.state || a.region || '',
        country: a.country || '',
        type: typeFromOsm(h.type ?? ''),
        lng: Number(h.lon),
        lat: Number(h.lat),
      }
    })
  }
}

/* ------------------------------------------------------------------ */
/* The round button that opens the tool.                               */
/* ------------------------------------------------------------------ */

export function AddPlaceButton({ onClick, size = 52, style }: { onClick: () => void; size?: number; style?: CSSProperties }) {
  return (
    <button
      type="button"
      title="Search and add a place"
      aria-label="Search and add a place"
      onClick={onClick}
      className="glass pointer-events-auto relative flex shrink-0 items-center justify-center rounded-full text-white transition active:scale-90"
      style={{ width: size, height: size, ...style }}
    >
      <Search size={Math.round(size * 0.4)} strokeWidth={2.2} />
      <span className="absolute right-[22%] top-[20%] flex h-[15px] w-[15px] items-center justify-center rounded-full bg-accent ring-2 ring-[rgb(30,30,34)]">
        <Plus size={11} strokeWidth={3.2} />
      </span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* The expanded search field with results.                              */
/* ------------------------------------------------------------------ */

export function AddPlaceSearch({ onPick, onCancel, isMobile }: { onPick: (s: FoundSpot) => void; onCancel: () => void; isMobile: boolean }) {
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

  return (
    <div className={`pointer-events-auto flex flex-col gap-2 ${isMobile ? 'w-full' : 'w-[360px]'}`}>
      <div className="flex items-center gap-2">
        <div className="glass animate-expand ml-auto flex h-12 min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-full px-4">
          {loading ? <Loader2 size={17} className="shrink-0 animate-spin text-white/55" /> : <Search size={17} className="shrink-0 text-white/55" />}
          <input
            autoFocus
            enterKeyHint="search"
            autoCorrect="off"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, results.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === 'Enter' && results[active]) onPick(results[active])
              else if (e.key === 'Escape') onCancel()
            }}
            placeholder="Search any place to add"
            aria-label="Search any place to add"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/45"
          />
          {q && (
            <button type="button" aria-label="Clear" onClick={() => setQ('')} className="rounded-full bg-white/20 p-0.5 text-white/80">
              <X size={12} strokeWidth={3} />
            </button>
          )}
        </div>
        <button type="button" onClick={onCancel} className={`shrink-0 px-1 text-[15px] font-medium text-accent ${isMobile ? '[text-shadow:0_1px_3px_rgba(0,0,0,0.7)]' : 'glass h-12 rounded-full px-4'}`}>
          Cancel
        </button>
      </div>
      {q.trim().length >= 2 && !loading && (
        <ul className="glass animate-rise max-h-[55dvh] overflow-y-auto overscroll-contain rounded-[18px] p-1.5" role="listbox">
          {failed && <li className="px-3 py-3 text-sm text-white/60">Couldn't reach the map search. Check your connection and try again.</li>}
          {!failed && results.length === 0 && <li className="px-3 py-3 text-sm text-white/60">Nothing found for “{q}”.</li>}
          {results.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => onPick(r)}
                className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${i === active ? 'bg-white/10' : ''}`}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ff3b30] text-white">
                  <MapPin size={15} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  <span className="block truncate text-xs text-white/55">{[...new Set([r.city, r.region, r.country])].filter((x) => x && x !== r.name).join(', ') || r.type}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The "New place" sheet: details + photos, saved to GitHub.           */
/* ------------------------------------------------------------------ */

interface SheetProps {
  spot: FoundSpot
  places: Place[]
  isMobile: boolean
  onCancel: () => void
  onSaved: (p: Place) => void
  notify: (msg: string, error?: boolean) => void
}

export function AddPlaceSheet({ spot, places, isMobile, onCancel, onSaved, notify }: SheetProps) {
  const [form, setForm] = useState({ place: spot.name, city_area: spot.city, region: spot.region, country: spot.country, type: spot.type, date: '', trip: '', story: '' })
  const [files, setFiles] = useState<{ file: File; url: string }[]>([])
  const [busy, setBusy] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const trips = useMemo(() => [...new Set(places.map((p) => p.trip).filter(Boolean))].sort(), [places])
  const types = useMemo(() => [...new Set(places.map((p) => p.type).filter(Boolean))].sort(), [places])
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const canSave = !!form.place.trim() && !!form.country.trim() && !busy

  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), []) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!canSave) return
    const id = newPlaceId()
    const data: Override = { lat: Number(spot.lat.toFixed(6)), lng: Number(spot.lng.toFixed(6)), confidence: 'high', source: 'added on site' }
    for (const [k, v] of Object.entries(form)) if (v.trim()) (data as Record<string, string>)[k] = v.trim()
    setBusy('Saving…')
    try {
      const photos = await addPlace(id, data, files.map((f) => f.file), setBusy)
      const place: Place = {
        id,
        country: data.country ?? '',
        region: data.region ?? '',
        city_area: data.city_area ?? '',
        place: data.place ?? '',
        type: data.type ?? '',
        date: data.date ?? '',
        trip: data.trip ?? '',
        account: '',
        source: 'added on site',
        confidence: 'high',
        photo_url: '',
        notes: '',
        caption: '',
        story: data.story ?? '',
        lng: data.lng!,
        lat: data.lat!,
        photos: photos.map((p) => p.path),
        thumbs: photos.map((p) => p.preview),
        year: /^\d{4}/.test(data.date ?? '') ? data.date!.slice(0, 4) : '',
        areaId: '',
        albums: [],
      }
      place.areaId = areaKey(place).id
      notify(`Added ${place.place}. The live site updates in about a minute.`)
      onSaved(place)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Something went wrong', true)
      setBusy('')
    }
  }

  const field = 'w-full rounded-[10px] bg-white/[0.07] px-3 py-2.5 text-[15px] outline-none placeholder:text-white/35 focus:bg-white/[0.11] focus:ring-1 focus:ring-accent'
  const label = 'mb-1 block px-1 text-[12px] font-medium text-white/55'

  return (
    <div
      className={`glass pointer-events-auto absolute z-50 flex flex-col overflow-hidden ${isMobile ? 'animate-sheet inset-x-0 bottom-0 max-h-[64dvh] rounded-t-[22px] border-b-0' : 'animate-rise bottom-4 right-4 top-4 w-[400px] rounded-[22px]'}`}
      role="dialog"
      aria-label="Add a new place"
    >
      {isMobile && <span className="mx-auto mt-2 h-[5px] w-9 shrink-0 rounded-full bg-white/25" />}
      <div className="flex shrink-0 items-center px-4 pb-2 pt-3">
        <button type="button" onClick={onCancel} disabled={!!busy} className="text-[16px] text-accent disabled:opacity-40">
          Cancel
        </button>
        <h2 className="flex-1 text-center text-[16px] font-semibold">New Place</h2>
        <button type="button" onClick={save} disabled={!canSave} className="flex items-center gap-1.5 text-[16px] font-semibold text-accent disabled:opacity-40">
          {busy && <Loader2 size={15} className="animate-spin" />} Add
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-1">
        {busy && <p className="rounded-[10px] bg-accent/15 px-3 py-2 text-[13px] text-white/85">{busy}</p>}

        {/* Photos */}
        <div className="grid grid-cols-4 gap-2">
          {files.map((f, i) => (
            <div key={f.url} className="relative aspect-square overflow-hidden rounded-[10px] bg-white/5">
              <img src={f.url} alt="" className="h-full w-full object-cover" />
              {i === 0 && <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] font-semibold">COVER</span>}
              <button
                type="button"
                aria-label="Remove photo"
                disabled={!!busy}
                onClick={() => {
                  URL.revokeObjectURL(f.url)
                  setFiles((cur) => cur.filter((x) => x !== f))
                }}
                className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"
              >
                <X size={12} strokeWidth={3} />
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={!!busy}
            onClick={() => picker.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-[10px] bg-white/[0.07] text-[11px] text-accent active:bg-white/15 disabled:opacity-40"
          >
            <ImagePlus size={20} />
            {files.length ? 'More' : 'Photos'}
          </button>
        </div>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])].map((file) => ({ file, url: URL.createObjectURL(file) }))
            e.target.value = ''
            setFiles((cur) => [...cur, ...picked])
          }}
        />

        <label className="block">
          <span className={label}>Name</span>
          <input value={form.place} onChange={set('place')} className={field} placeholder="e.g. Angel's Landing" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className={label}>City or area</span>
            <input value={form.city_area} onChange={set('city_area')} className={field} />
          </label>
          <label className="block">
            <span className={label}>State or region</span>
            <input value={form.region} onChange={set('region')} className={field} />
          </label>
          <label className="block">
            <span className={label}>Country</span>
            <input value={form.country} onChange={set('country')} className={field} />
          </label>
          <label className="block">
            <span className={label}>Type</span>
            <input value={form.type} onChange={set('type')} list="add-place-types" className={field} />
          </label>
          <label className="block">
            <span className={label}>Date visited</span>
            <input type="date" value={form.date} onChange={set('date')} className={`${field} min-h-[44px] appearance-none`} />
          </label>
          <label className="block">
            <span className={label}>Trip</span>
            <input value={form.trip} onChange={set('trip')} list="add-place-trips" className={field} placeholder="Optional" />
          </label>
        </div>
        <label className="block">
          <span className={label}>Note</span>
          <textarea value={form.story} onChange={set('story')} rows={3} className={`${field} resize-none`} placeholder="A few lines about the visit (optional)" />
        </label>
        <p className="px-1 pb-1 text-[11px] leading-snug text-white/40">
          {spot.lat.toFixed(4)}, {spot.lng.toFixed(4)} · Saved to the website's GitHub repo. It shows up for visitors about a minute after you tap Add.
        </p>
        <datalist id="add-place-trips">{trips.map((t) => <option key={t} value={t} />)}</datalist>
        <datalist id="add-place-types">{types.map((t) => <option key={t} value={t} />)}</datalist>
      </div>
    </div>
  )
}
