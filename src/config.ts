/**
 * Everything you are likely to want to change lives in this file.
 */

/** Title shown at the top-left of the page and in the browser tab. */
export const SITE = {
  title: "Where I've Been",
  owner: 'Taqi',
  description: 'A map of every place I have travelled to, with photos from each spot.',
}

/**
 * How places are grouped into the big "area" pins on the world map.
 *  - 'region'    → "Utah, USA", "Tuscany, Italy" (country + state/region)
 *  - 'city_area' → "Florence, Italy", "Zion National Park, USA"
 *  - 'trip'      → "Italy trip", "US Southwest"
 *  - 'country'   → "Italy", "United States"
 */
export type GroupKey = 'region' | 'city_area' | 'trip' | 'country'
export const GROUP_BY: GroupKey = 'region'

/** Accent colour for buttons and highlights (Apple system blue). The map colours live in src/lib/mapStyle.ts. */
export const ACCENT = '#0a84ff'

/** Footer links. Leave a url empty ('') to hide that link. */
export const SOCIAL_LINKS: { label: string; url: string }[] = [
  { label: '@taqifilmss', url: 'https://www.instagram.com/taqifilmss/' },
  { label: '@taqiibntarmizi', url: 'https://www.instagram.com/taqiibntarmizi/' },
  { label: 'Portfolio', url: '' }, // TODO: add your portfolio link
]

/** Shorter country names used in area labels ("Utah, USA"). */
export const COUNTRY_SHORT: Record<string, string> = {
  'United States': 'USA',
  'United Kingdom': 'UK',
  'United Arab Emirates': 'UAE',
}

/** Map camera settings. */
export const CAMERA = {
  flyDurationMs: 1200,
  singlePlaceZoom: 13,
  maxAreaZoom: 15,
}

/**
 * Admin mode: open the site with ?admin at the end of the address (e.g. https://taqi-travel-map.vercel.app/?admin)
 * and paste a GitHub token once. Edits are saved as commits to this repo and go live after about a minute.
 */
export const ADMIN = {
  repo: 'mtaqi-UMich/taqi-travel-map',
  branch: 'main',
}
