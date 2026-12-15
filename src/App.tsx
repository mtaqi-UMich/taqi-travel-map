import { List, Moon, SlidersHorizontal, Sun } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Breadcrumb from './components/Breadcrumb'
import FiltersPanel from './components/Filters'
import ListView from './components/ListView'
import MapView from './components/Map'
import PlacePanel from './components/PlacePanel'
import SearchBox from './components/SearchBox'
import StatsBar from './components/StatsBar'
import { SITE, SOCIAL_LINKS } from './config'
import { useMediaQuery } from './hooks/useMediaQuery'
import { useTheme } from './hooks/useTheme'
import { applyFilters, filterOptions, groupIntoAreas, loadPlaces, slugify } from './lib/data'
import { EMPTY_FILTERS, type Filters, type Place } from './lib/types'

interface Nav {
  country: string | null
  areaId: string | null
  placeId: string | null
}
const WORLD: Nav = { country: null, areaId: null, placeId: null }

/** Reads ?place=P020, ?area=utah-united-states or ?country=italy from the URL. */
function navFromUrl(places: Place[]): Nav {
  const q = new URLSearchParams(location.search)
  const pid = q.get('place')
  const p = pid && places.find((x) => x.id.toLowerCase() === pid.toLowerCase())
  if (p) return { country: p.country, areaId: p.areaId, placeId: p.id }
  const aid = q.get('area')
  const a = aid && places.find((x) => x.areaId === aid)
  if (a) return { country: a.country, areaId: a.areaId, placeId: null }
  const cid = q.get('country')
  const c = cid && places.find((x) => slugify(x.country) === cid)
  if (c) return { country: c.country, areaId: null, placeId: null }
  return WORLD
}

function urlFromNav(n: Nav) {
  const q = new URLSearchParams(location.search)
  for (const k of ['place', 'area', 'country']) q.delete(k)
  if (n.placeId) q.set('place', n.placeId)
  else if (n.areaId) q.set('area', n.areaId)
  else if (n.country) q.set('country', slugify(n.country))
  const s = q.toString()
  return location.pathname + (s ? `?${s}` : '') + location.hash
}

export default function App() {
  const { theme, toggle: toggleTheme } = useTheme()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const [all, setAll] = useState<Place[] | null>(null)
  const [error, setError] = useState(false)
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [nav, setNavState] = useState<Nav>(WORLD)
  const [showFilters, setShowFilters] = useState(false)
  const [showList, setShowList] = useState(false)
  const [refitToken, setRefitToken] = useState(0)
  const [vh, setVh] = useState(() => window.innerHeight)

  useEffect(() => {
    const on = () => setVh(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])

  useEffect(() => {
    document.title = `${SITE.title} · ${SITE.owner}`
    loadPlaces()
      .then((p) => {
        setAll(p)
        setNavState(navFromUrl(p))
      })
      .catch(() => setError(true))
  }, [])

  // Browser back/forward.
  useEffect(() => {
    if (!all) return
    const on = () => setNavState(navFromUrl(all))
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [all])

  const setNav = useCallback((n: Nav) => {
    setNavState((cur) => {
      if (cur.country === n.country && cur.areaId === n.areaId && cur.placeId === n.placeId) {
        setRefitToken((t) => t + 1) // clicking where you already are re-centres the map
        return cur
      }
      const url = urlFromNav(n)
      if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url)
      return n
    })
  }, [])

  const filtered = useMemo(() => (all ? applyFilters(all, filters) : []), [all, filters])
  const areas = useMemo(() => groupIntoAreas(filtered), [filtered])
  const options = useMemo(() => filterOptions(all ?? []), [all])
  const isFiltered = Object.values(filters).some((v) => v.length > 0)

  const selectedArea = areas.find((a) => a.id === nav.areaId) ?? null
  const selectedPlace = (selectedArea && selectedArea.places.find((p) => p.id === nav.placeId)) ?? null
  const focusCountry = nav.country && filtered.some((p) => p.country === nav.country) ? nav.country : null

  // If filters hide the current selection, step back out.
  useEffect(() => {
    if (!all) return
    if (nav.areaId && !selectedArea) setNav({ ...WORLD, country: focusCountry })
    else if (nav.placeId && !selectedPlace && selectedArea) setNav({ ...nav, placeId: null })
  }, [all, nav, selectedArea, selectedPlace, focusCountry, setNav])

  const goWorld = useCallback(() => setNav(WORLD), [setNav])
  const goCountry = useCallback((country: string) => setNav({ country, areaId: null, placeId: null }), [setNav])
  const goArea = useCallback(
    (id: string) => {
      const a = areas.find((x) => x.id === id)
      setNav({ country: a?.country || null, areaId: id, placeId: null })
      if (isMobile) setShowList(false)
    },
    [areas, setNav, isMobile],
  )
  const goPlace = useCallback(
    (id: string) => {
      const p = filtered.find((x) => x.id === id)
      if (!p) return
      setNav({ country: p.country, areaId: p.areaId, placeId: p.id })
      if (isMobile) setShowList(false)
    },
    [filtered, setNav, isMobile],
  )
  const closePlace = useCallback(() => setNav({ ...nav, placeId: null }), [nav, setNav])

  // Esc steps back out one level: place → area → country → world.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement)?.closest('input')) return
      if (showFilters) return setShowFilters(false)
      if (nav.placeId) return closePlace()
      if (nav.areaId) {
        const sameCountry = selectedArea?.country ? areas.filter((a) => a.country === selectedArea.country).length : 0
        return sameCountry > 1 ? goCountry(selectedArea!.country) : goWorld()
      }
      if (nav.country) return goWorld()
      if (showList) setShowList(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [nav, areas, selectedArea, showFilters, showList, closePlace, goCountry, goWorld])

  const countries = new Set(filtered.map((p) => p.country)).size
  const panelOpen = !!(selectedPlace && selectedArea)
  const panelSize = isMobile ? vh * 0.52 : 432

  const list = (
    <ListView
      areas={areas}
      selectedArea={selectedArea}
      selectedPlace={selectedPlace}
      isMobile={isMobile}
      onArea={goArea}
      onPlace={goPlace}
      onCountry={(c) => {
        goCountry(c)
        if (isMobile) setShowList(false)
      }}
      onClose={() => setShowList(false)}
    />
  )

  return (
    <div className="relative h-full w-full overflow-hidden">
      <MapView
        places={filtered}
        areas={areas}
        selectedArea={selectedArea}
        selectedPlace={selectedPlace}
        focusCountry={focusCountry}
        theme={theme}
        isMobile={isMobile}
        panelSize={panelSize}
        listOpen={showList && !isMobile}
        refitToken={refitToken}
        onSelectArea={goArea}
        onSelectPlace={goPlace}
      />

      {/* ---------- Header ---------- */}
      <header
        className="pointer-events-none absolute bottom-0 left-0 top-0 z-20 flex flex-col gap-2 p-3 transition-[right] duration-300"
        style={{ right: panelOpen && !isMobile ? 444 : 0 }}
      >
        <div className="flex flex-wrap items-start gap-2">
          <div className="glass pointer-events-auto flex min-w-0 items-center gap-3 rounded-card px-4 py-2.5 max-md:flex-1">
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold tracking-tight sm:text-base">
                {SITE.title} <span className="text-accent">·</span> {SITE.owner}
              </h1>
              {all && <StatsBar countries={countries} areas={areas.length} places={filtered.length} filtered={isFiltered} />}
            </div>
            {isMobile && (
              <RoundButton label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={toggleTheme} plain>
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </RoundButton>
            )}
          </div>

          <div className="pointer-events-auto flex min-w-0 items-center gap-2 max-md:w-full md:ml-auto lg:ml-0">
            <div className="min-w-0 flex-1 md:w-80 md:flex-none">
              <SearchBox places={filtered} areas={areas} onCountry={goCountry} onArea={goArea} onPlace={goPlace} />
            </div>
            <RoundButton label="Filters" active={showFilters || isFiltered} onClick={() => setShowFilters((v) => !v)}>
              <SlidersHorizontal size={17} />
            </RoundButton>
            <RoundButton
              label="List view"
              active={showList}
              onClick={() => {
                setShowList((v) => !v)
                if (isMobile) setShowFilters(false)
              }}
            >
              <List size={18} />
            </RoundButton>
            {!isMobile && (
              <RoundButton label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={toggleTheme}>
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </RoundButton>
            )}
          </div>
        </div>

        {showFilters && (
          <div className="flex">
            <FiltersPanel options={options} value={filters} onChange={setFilters} onClose={() => setShowFilters(false)} resultCount={filtered.length} />
          </div>
        )}

        {!showFilters && (nav.country || selectedArea) && (
          <div className="flex">
            <Breadcrumb
              country={focusCountry}
              area={selectedArea}
              place={selectedPlace}
              onWorld={goWorld}
              onCountry={goCountry}
              onArea={goArea}
            />
          </div>
        )}
        {showList && !isMobile && list}
      </header>

      {showList && isMobile && list}

      {panelOpen && <PlacePanel place={selectedPlace!} area={selectedArea!} isMobile={isMobile} onClose={closePlace} onSelectPlace={goPlace} />}

      {/* ---------- Footer ---------- */}
      {!(isMobile && (panelOpen || showList)) && !(showList && !isMobile) && (
        <footer className="glass pointer-events-auto absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-full px-4 py-2 text-xs text-stone-500 dark:text-stone-400">
          {SOCIAL_LINKS.filter((l) => l.url).map((l) => (
            <a key={l.label} href={l.url} target="_blank" rel="noreferrer" className="font-medium transition hover:text-accent">
              {l.label}
            </a>
          ))}
        </footer>
      )}

      {/* ---------- Loading / error ---------- */}
      {!all && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-stone-100/80 backdrop-blur-sm dark:bg-stone-950/80">
          {error ? (
            <p className="text-sm text-stone-500">Couldn't load the map data. Please refresh.</p>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-accent/30 border-t-accent" />
              <p className="text-sm text-stone-500">Loading my places…</p>
            </div>
          )}
        </div>
      )}
      {all && filtered.length === 0 && (
        <div className="glass animate-rise absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-card px-5 py-4 text-center text-sm">
          <p>No places match these filters.</p>
          <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="mt-2 font-semibold text-accent">
            Clear filters
          </button>
        </div>
      )}
    </div>
  )
}

function RoundButton({ label, onClick, active, plain, children }: { label: string; onClick: () => void; active?: boolean; plain?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
        plain
          ? 'h-9 w-9 text-stone-600 hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-white/10'
          : active
            ? 'bg-accent text-white shadow-soft'
            : 'glass text-stone-700 hover:text-accent dark:text-stone-200'
      }`}
    >
      {children}
    </button>
  )
}
