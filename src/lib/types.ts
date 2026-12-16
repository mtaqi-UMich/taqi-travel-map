export type Confidence = 'high' | 'medium' | 'low'

/** The raw properties on each GeoJSON feature in public/data/places.geojson. */
export interface PlaceProps {
  id: string
  country: string
  region: string
  city_area: string
  place: string
  type: string
  date: string
  trip: string
  account: string
  source: string
  confidence: string
  photo_url: string
  notes: string
}

/** Optional per-place fixes in public/data/overrides.json (keyed by id). */
export interface Override extends Partial<PlaceProps> {
  caption?: string
  story?: string
  /** File name or path of the photo to show first, e.g. "3.jpg". */
  cover?: string
  hidden?: boolean
  /** Inbox albums this place's photos came from, e.g. ["Zion"]. Set by the inbox sorter. */
  albums?: string[]
  lat?: number
  lng?: number
}

export interface Place extends PlaceProps {
  confidence: Confidence
  lng: number
  lat: number
  caption: string
  story: string
  /** Full-size photo URLs, cover first. */
  photos: string[]
  /** Thumbnail for each photo (falls back to the full photo). */
  thumbs: string[]
  year: string
  areaId: string
  albums: string[]
}

export interface Area {
  id: string
  /** e.g. "Utah" */
  name: string
  /** e.g. "Utah, USA" */
  label: string
  /** The country when every place in the area shares one, otherwise '' */
  country: string
  places: Place[]
  center: [number, number]
  bounds: [[number, number], [number, number]]
}

export interface Filters {
  trips: string[]
  years: string[]
  countries: string[]
  types: string[]
  albums: string[]
}

export const EMPTY_FILTERS: Filters = { trips: [], years: [], countries: [], types: [], albums: [] }
