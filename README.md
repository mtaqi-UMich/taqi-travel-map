# Where I've Been · Taqi

A personal, photo-first travel map. The world view shows one pin per area (for example "Utah, USA" or "Tuscany, Italy"). Click an area and the map flies in to show each exact spot; click a spot and a panel opens with photos, the date, the trip and a short note.

Built with Vite, React, TypeScript, Tailwind CSS and MapLibre GL JS. The basemap comes from [OpenFreeMap](https://openfreemap.org), so there are **no API keys and no backend**. Everything is a static file in `public/`, which means it deploys for free on Vercel or Netlify.

---

## Run it on your computer

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # opens a local preview at http://localhost:5173
```

---

## Add photos

1. Find the place's id (for example `P020`). You can see it in the address bar when the place is open (`?place=P020`) or in `public/data/places.geojson`.
2. Make a folder with that id and drop your photos in:

   ```
   public/photos/P020/1.jpg
   public/photos/P020/2.jpg
   public/photos/P020/3.jpg
   ```

   Photos are shown in name order (1, 2, 3 … 10). JPG, PNG, WebP and AVIF all work. Try to keep each photo under about 2–3 MB (around 2000 px wide is plenty).
3. That's it. `npm run dev` and `npm run build` both run `scripts/build-photo-index.ts` first, which:
   - writes `public/data/photos.json` (`{ "P020": ["/photos/P020/1.jpg", ...] }`), and
   - makes small WebP thumbnails in `public/photos/P020/thumbs/` so the panel loads fast. The full-size photo is only loaded when someone opens the fullscreen viewer.

   You can also run it on its own with `npm run photos`.

If a place has no photos yet, the panel shows a "Photos coming soon" card with a **View on Instagram** button instead.

---

## Edit places

**Small fixes (recommended):** use `public/data/overrides.json`. It's keyed by id, and anything you put there wins over the GeoJSON, so you never have to touch the main data file.

```json
{
  "P020": {
    "caption": "Golden hour on the Grand Canal",
    "story": "We got off the train and the first thing we saw was the water bus…\n\nSecond paragraph here.",
    "cover": "3.jpg"
  },
  "P099": { "hidden": true },
  "P045": { "date": "2026-02-14", "lat": 38.7436, "lng": -109.4993 }
}
```

| key | what it does |
| --- | --- |
| `caption` | A short quote shown in the panel |
| `story` | A longer paragraph about the visit (blank line = new paragraph) |
| `cover` | Which photo to show first, e.g. `"3.jpg"` |
| `hidden` | `true` hides the place from the map, list, search and counts |
| any GeoJSON field | Fixes it, e.g. `place`, `date`, `trip`, `notes`, `confidence`, `lat`, `lng` |

**Bigger changes:** edit the spreadsheet in `data/places.csv` (same columns as before, including `lat` and `lng`) and run:

```bash
npm run data       # rebuilds public/data/places.geojson from data/places.csv
```

Rows without coordinates are skipped, and the script lists them so you can fill them in later.

### Field reference

`id, country, region, city_area, place, type, date, trip, account, source, confidence, photo_url, notes`

- `date` can be `2026-10-22`, `2025-08`, `2025` or empty. It shows as "22 Oct 2026" / "Aug 2025".
- `confidence`: `high` = solid pin, `medium` = solid pin + "approximate location" note, `low` = dashed pin + "approximate area" note.
- `type` picks the pin icon (Hike, Viewpoint, Lake, Beach, Landmark, Museum, University, Food …). Add more in `src/lib/icons.ts`.

---

## Change the look

Everything you're likely to change is in **`src/config.ts`**:

- `SITE.title` / `SITE.owner` – the title at the top-left
- `GROUP_BY` – how places are grouped into area pins: `'region'` (default), `'city_area'`, `'trip'` or `'country'`
- `ACCENT` – the accent colour (warm orange by default; try `'#0d9488'` for teal)
- `SOCIAL_LINKS` – the footer links (add your portfolio URL here; empty links are hidden)
- `MAP_STYLES` – the light and dark basemaps
- `CAMERA` – fly-to speed and zoom levels

---

## Shareable links

- `/?place=P020` opens straight to a place with its panel open
- `/?area=utah-united-states` opens an area
- `/?country=italy` zooms to a country

The address bar updates as people click around, so they can copy and share whatever they're looking at.

Keyboard: `Esc` steps back out (place → area → country → world), `←` / `→` move between photos, `/` jumps to search.

---

## Deploy (free)

### Vercel

1. Push this folder to a GitHub repository.
2. On [vercel.com](https://vercel.com) choose **Add New → Project** and import the repo.
3. Vercel detects Vite automatically (build command `npm run build`, output folder `dist`). Click **Deploy**.

No environment variables or API keys are needed.

### Netlify

Import the repo on [netlify.com](https://netlify.com) with build command `npm run build` and publish directory `dist`.

### Redeploying

Every time you push to GitHub (new photos, an edited `overrides.json`, a new CSV), Vercel/Netlify rebuilds and publishes the site automatically. Locally you can check the production build first with:

```bash
npm run build
npm run preview
```

---

## Project layout

```
data/places.csv                 your spreadsheet (source for places.geojson)
public/data/places.geojson      the places shown on the map
public/data/photos.json         generated: which photos each place has
public/data/thumbs.json         generated: thumbnail for each photo
public/data/overrides.json      optional fixes and stories, keyed by id
public/photos/<id>/*.jpg        your photos
scripts/build-photo-index.ts    builds photos.json + thumbnails
scripts/csv-to-geojson.ts       builds places.geojson from the CSV
src/config.ts                   title, grouping, colours, links
src/lib/data.ts                 loading, merging and grouping logic
src/components/                 Map, pins, panel, carousel, lightbox, filters, search, list
```

## Admin mode (edit photos and text on the website)

1. Open `https://taqi-travel-map.vercel.app/?admin` once on a device.
2. Paste a GitHub fine-grained token (only this repo, **Contents: Read and write**). It is stored in that browser only.
3. Open any place. An **Admin** section appears in the panel where you can add photos, remove them (bin), pick the cover (★), edit the caption and story, or hide the place.

Each change is saved as a commit to this repo, and Vercel redeploys the live site in about a minute. Uploaded photos are resized to 2000px JPEGs and saved as `public/photos/<id>/upload-*.jpg`. `public/data/photos.json` and `thumbs.json` are generated at build time and are no longer committed.

## Photo inbox (drop photos, Claude sorts them)

In admin mode, the tray button opens the **Inbox**. Add photos, several at once, or a whole folder,
without choosing a place. You can group them into **albums** (for example "Zion" for Zion and the spots
nearby); places that get photos from an album are tagged with it, and the map's Filters gain an Album row.

Every night around 2 AM (Detroit time), and whenever you say "sort my inbox" in the Claude project, Claude
follows [SORTING.md](SORTING.md): it reads each photo's GPS and contents, puts it on the right place or
creates a new place, skips photos that are near-duplicates of ones already published, and leaves a
question on any photo it can't place (you can answer it in the Inbox).

On iPhone, the share sheet can send photos to the inbox through an Apple Shortcut:
see [docs/IPHONE-SHORTCUT.md](docs/IPHONE-SHORTCUT.md).

## Map look

Dark Apple-Maps-style basemap in `src/lib/mapStyle.ts` (OpenFreeMap vector tiles + Natural Earth relief). Ocean depth shading comes from Natural Earth 10m bathymetry, simplified into `public/data/bathymetry.geojson`.
