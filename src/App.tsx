import { List, Search, SlidersHorizontal } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AddPlaceButton, AddPlaceSearch, AddPlaceSheet, type FoundSpot } from './components/AddPlace'
import { AdminBadge, AdminLogin } from './components/AdminTools'
import InboxSheet, { InboxButton } from './components/Inbox'
import AreaGallery from './components/AreaGallery'
import Breadcrumb from './components/Breadcrumb'
import FiltersPanel from './components/Filters'
import ListView from './components/ListView'
import MapView from './components/Map'
import ModeSwitch, { type Mode } from './components/ModeSwitch'
import PlacePanel from './components/PlacePanel'
import SearchBox from './components/SearchBox'
import StatsBar from './components/StatsBar'
import TripPlanner from './components/TripPlanner'
import { SITE, SOCIAL_LINKS } from './config'
import { useMediaQuery } from './hooks/useMediaQuery'
import { getToken, setToken } from './lib/admin'
import { loadInbox } from './lib/inbox'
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

const modeFromUrl = (): Mode => (new URLSearchParams(location.search).has('plan') ? 'plan' : 'visited')

export default function App() {
  const isMobile = useMediaQuery('(max-width: 767px)')
  // Two modes: the map of places I've been, and a planner for trips you want to take (?plan in the address).
  const [mode, setModeState] = useState<Mode>(modeFromUrl)
  const [all, setAll] = useState<Place[] | null>(null)
  const [error, setError] = useState(false)
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [nav, setNavState] = useState<Nav>(WORLD)
  const [showFilters, setShowFilters] = useState(false)
  const [showList, setShowList] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [refitToken, setRefitToken] = useState(0)
  const [vh, setVh] = useState(() => window.innerHeight)
  // Admin mode: visit the site with ?admin once, sign in, and it stays on in this browser.
  const [admin, setAdmin] = useState(() => !!getToken())
  const [showLogin, setShowLogin] = useState(() => !getToken() && new URLSearchParams(location.search).has('admin'))
  // Search-and-add a new place (admin only): the round button opens the search, picking a result opens the form.
  const [addOpen, setAddOpen] = useState(false)
  const [spot, setSpot] = useState<FoundSpot | null>(null)
  const adding = addOpen || !!spot
  // Photo inbox (admin only): photos waiting for Claude to sort them onto the map.
  const [showInbox, setShowInbox] = useState(false)
  const [inboxCount, setInboxCount] = useState(0)
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null)
  const notify = useCallback((msg: string, error?: boolean) => {
    setToast({ msg, error })
    window.setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 4000)
  }, [])
  const patchPlace = useCallback((id: string, patch: Partial<Place>) => setAll((cur) => cur && cur.map((p) => (p.id === id ? { ...p, ...patch } : p))), [])

  useEffect(() => {
    if (!admin) return
    loadInbox()
      .then((r) => setInboxCount(r.photos.length))
      .catch(() => {})
  }, [admin])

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

  useEffect(() => {
    const on = () => setModeState(modeFromUrl())
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  const setMode = useCallback((m: Mode) => {
    setModeState(m)
    const q = new URLSearchParams(location.search)
    for (const k of ['place', 'area', 'country', 'plan', 'trip']) q.delete(k)
    const s = q.toString()
    const rest = s ? `${m === 'plan' ? '&' : '?'}${s}` : ''
    history.pushState(null, '', location.pathname + (m === 'plan' ? '?plan' : '') + rest + location.hash)
    if (m === 'visited') setNavState(WORLD)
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

  const startAdding = () => {
    setAddOpen(true)
    setShowList(false)
    setShowFilters(false)
    setShowSearch(false)
    if (nav.placeId) closePlace()
  }
  const stopAdding = () => {
    setAddOpen(false)
    setSpot(null)
  }
  const onAdded = (p: Place) => {
    stopAdding()
    setFilters(EMPTY_FILTERS)
    setAll((cur) => (cur ? [...cur, p] : [p]))
    setNav({ country: p.country, areaId: p.areaId, placeId: p.id })
  }
  const addSearch = addOpen && !spot && (
    <AddPlaceSearch
      isMobile={isMobile}
      onCancel={stopAdding}
      onPick={(s) => {
        setSpot(s)
        setAddOpen(false)
      }}
    />
  )

  const countries = new Set(filtered.map((p) => p.country)).size
  const panelOpen = !!(selectedPlace && selectedArea) && !adding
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

  const safe = {
    top: 'max(12px, env(safe-area-inset-top))',
    bottom: 'max(12px, env(safe-area-inset-bottom))',
    left: 'max(12px, env(safe-area-inset-left))',
    right: 'max(12px, env(safe-area-inset-right))',
  }

  const titleCard = (
    <div className={`glass pointer-events-auto rounded-[18px] px-4 py-2.5 ${isMobile ? 'min-w-0' : 'shrink-0'}`}>
      <h1 className="truncate text-[15px] font-semibold tracking-[-0.01em] sm:text-[17px]">
        {SITE.title} <span className="text-white/40">·</span> {SITE.owner}
      </h1>
      {all && mode === 'visited' && <StatsBar countries={countries} areas={areas.length} places={filtered.length} filtered={isFiltered} />}
      {mode === 'plan' && <p className="text-xs text-white/55">Pin the places you want to go</p>}
      <ModeSwitch mode={mode} onChange={setMode} />
    </div>
  )

  const toastEl = toast && (
    <div className={`animate-rise fixed left-1/2 z-[80] max-w-[90vw] -translate-x-1/2 rounded-full px-4 py-2 text-sm font-medium shadow-lift ${toast.error ? 'bg-rose-600 text-white' : 'glass'}`} style={{ bottom: `calc(${safe.bottom} + ${mode === 'plan' && isMobile ? 200 : 80}px)` }}>
      {toast.msg}
    </div>
  )

  if (mode === 'plan') {
    return (
      <>
        <TripPlanner isMobile={isMobile} titleCard={titleCard} notify={notify} />
        {toastEl}
      </>
    )
  }

  const breadcrumb = !showFilters && (nav.country || selectedArea) && (
    <div className="flex min-w-0">
      <Breadcrumb country={focusCountry} area={selectedArea} place={selectedPlace} onWorld={goWorld} onCountry={goCountry} onArea={goArea} />
    </div>
  )

  const filtersPanel = showFilters && (
    <div className="flex">
      <FiltersPanel options={options} value={filters} onChange={setFilters} onClose={() => setShowFilters(false)} resultCount={filtered.length} />
    </div>
  )

  const toggleList = () => {
    setShowList((v) => !v)
    setShowFilters(false)
    setShowSearch(false)
  }
  const toggleFilters = () => {
    setShowFilters((v) => !v)
    if (isMobile) {
      setShowList(false)
      setShowSearch(false)
    }
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0a1641]">
      <MapView
        places={filtered}
        areas={areas}
        selectedArea={selectedArea}
        selectedPlace={selectedPlace}
        focusCountry={focusCountry}
        isMobile={isMobile}
        panelSize={panelSize}
        listOpen={showList && !isMobile}
        refitToken={refitToken}
        onSelectArea={goArea}
        onSelectPlace={goPlace}
        preview={spot}
      />

      {isMobile && adding ? (
        addSearch && (
          <div className="absolute z-50" style={{ top: safe.top, left: safe.left, right: safe.right }}>
            {addSearch}
          </div>
        )
      ) : isMobile ? (
        <>
          {/* ---------- iPhone: title top-left, control pill top-right, search bottom-right ---------- */}
          <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col gap-2" style={{ paddingTop: safe.top, paddingLeft: safe.left, paddingRight: `calc(${safe.right} + 64px)` }}>
            <div className="flex">{titleCard}</div>
            {filtersPanel}
            {breadcrumb}
          </header>

          <div className="glass pointer-events-auto absolute z-20 flex flex-col overflow-hidden rounded-full" style={{ top: safe.top, right: safe.right }}>
            <PillButton label="Filters" active={showFilters || isFiltered} onClick={toggleFilters}>
              <SlidersHorizontal size={20} />
            </PillButton>
            <span className="mx-2.5 h-px bg-white/10" />
            <PillButton label="List view" active={showList} onClick={toggleList}>
              <List size={21} />
            </PillButton>
          </div>

          {admin && <AddPlaceButton onClick={startAdding} style={{ position: 'absolute', zIndex: 20, top: `calc(${safe.top} + 118px)`, right: `calc(${safe.right} + 1px)` }} />}
          {admin && <InboxButton count={inboxCount} onClick={() => setShowInbox(true)} style={{ position: 'absolute', zIndex: 20, top: `calc(${safe.top} + 180px)`, right: `calc(${safe.right} + 1px)` }} />}

          {!panelOpen && !showList && (
            showSearch ? (
              <div className="animate-rise absolute z-30 flex items-center gap-2" style={{ left: safe.left, right: safe.right, bottom: safe.bottom }}>
                <div className="min-w-0 flex-1">
                  <SearchBox places={filtered} areas={areas} onCountry={goCountry} onArea={goArea} onPlace={goPlace} dropUp autoFocus onDone={() => setShowSearch(false)} />
                </div>
                <button type="button" onClick={() => setShowSearch(false)} className="glass h-12 shrink-0 rounded-full px-4 text-[15px] font-medium text-accent">
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label="Search"
                onClick={() => {
                  setShowSearch(true)
                  setShowFilters(false)
                }}
                className="glass absolute z-20 flex h-[60px] w-[60px] items-center justify-center rounded-full transition active:scale-90"
                style={{ right: safe.right, bottom: safe.bottom }}
              >
                <Search size={26} strokeWidth={2.2} />
              </button>
            )
          )}

          {showList && list}
        </>
      ) : (
        /* ---------- Desktop: title + breadcrumb on the left, search + controls on the right ---------- */
        <header className="pointer-events-none absolute bottom-0 left-0 top-0 z-20 flex flex-col gap-2 p-4 transition-[right] duration-300" style={{ right: panelOpen ? 444 : 0 }}>
          <div className="flex flex-wrap items-start gap-3">
            {titleCard}
            <div className="pointer-events-auto ml-auto flex items-center gap-2">
              {spot ? null : addSearch || (
                <>
                  <div className="w-64 xl:w-80">
                    <SearchBox places={filtered} areas={areas} onCountry={goCountry} onArea={goArea} onPlace={goPlace} />
                  </div>
                  <div className="glass flex items-center rounded-full p-1">
                    <SegButton label="Filters" active={showFilters || isFiltered} onClick={toggleFilters}>
                      <SlidersHorizontal size={16} /> Filters
                    </SegButton>
                    <SegButton label="List view" active={showList} onClick={toggleList}>
                      <List size={17} /> List
                    </SegButton>
                  </div>
                  {admin && <AddPlaceButton size={44} onClick={startAdding} />}
                  {admin && <InboxButton size={44} count={inboxCount} onClick={() => setShowInbox(true)} />}
                </>
              )}
            </div>
          </div>
          {filtersPanel}
          {breadcrumb}
          {showList && list}
        </header>
      )}

      {panelOpen && (
        <PlacePanel
          place={selectedPlace!}
          area={selectedArea!}
          isMobile={isMobile}
          onClose={closePlace}
          onSelectPlace={goPlace}
          admin={admin ? { onChange: (patch) => patchPlace(selectedPlace!.id, patch), onHidden: () => { const id = selectedPlace!.id; closePlace(); setAll((cur) => cur && cur.filter((p) => p.id !== id)) }, notify } : undefined}
        />
      )}

      {showInbox && admin && <InboxSheet isMobile={isMobile} onClose={() => setShowInbox(false)} onCount={setInboxCount} notify={notify} />}

      {spot && <AddPlaceSheet key={spot.key} spot={spot} places={all ?? []} isMobile={isMobile} onCancel={stopAdding} onSaved={onAdded} notify={notify} />}

      {/* ---------- Photo compilation for the selected area ---------- */}
      {selectedArea && !panelOpen && !adding && !showList && !(isMobile && showSearch) && (
        <AreaGallery
          key={selectedArea.id}
          area={selectedArea}
          onPlace={goPlace}
          style={isMobile ? { left: safe.left, right: `calc(${safe.right} + 72px)`, bottom: safe.bottom } : { left: 16, bottom: 16, maxWidth: 'min(640px, calc(100% - 140px))' }}
        />
      )}

      {/* ---------- Admin ---------- */}
      {showLogin && (
        <AdminLogin
          onDone={() => {
            setAdmin(true)
            setShowLogin(false)
            notify('Signed in. Open any place to edit its photos and text.')
          }}
          onCancel={() => setShowLogin(false)}
        />
      )}
      {admin && !(isMobile && (adding || showInbox)) && (
        <div className={`pointer-events-none absolute z-40 whitespace-nowrap ${isMobile ? '' : 'left-1/2 -translate-x-1/2'}`} style={isMobile ? { top: `calc(${safe.top} + 152px)`, left: safe.left } : { top: 16 }}>
          <AdminBadge
            onSignOut={() => {
              setToken('')
              setAdmin(false)
              notify('Signed out of admin mode.')
            }}
          />
        </div>
      )}
      {toastEl}

      {/* ---------- Footer ---------- */}
      {!panelOpen && !selectedArea && !showList && !adding && !(isMobile && showSearch) && (
        <footer
          className="pointer-events-auto absolute z-10 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-white/60 [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]"
          style={{ left: isMobile ? `calc(${safe.left} + 30px)` : safe.left, bottom: isMobile ? `calc(${safe.bottom} + 4px)` : 16, maxWidth: 'calc(100% - 110px)' }}
        >
          {SOCIAL_LINKS.filter((l) => l.url).map((l) => (
            <a key={l.label} href={l.url} target="_blank" rel="noreferrer" className="underline-offset-2 transition hover:text-white hover:underline">
              {l.label}
            </a>
          ))}
        </footer>
      )}

      {/* ---------- Loading / error ---------- */}
      {!all && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0a1641]">
          {error ? (
            <p className="text-sm text-white/60">Couldn't load the map data. Please refresh.</p>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-white/20 border-t-white" />
              <p className="text-sm text-white/60">Loading my places…</p>
            </div>
          )}
        </div>
      )}
      {all && filtered.length === 0 && (
        <div className="glass animate-rise absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-[18px] px-5 py-4 text-center text-sm">
          <p>No places match these filters.</p>
          <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="mt-2 font-semibold text-accent">
            Clear filters
          </button>
        </div>
      )}
    </div>
  )
}

function PillButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-[52px] w-[52px] items-center justify-center transition active:scale-90 ${active ? 'text-accent' : 'text-white'}`}
    >
      {children}
    </button>
  )
}

function SegButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition ${active ? 'bg-white/20 text-white' : 'text-white/75 hover:text-white'}`}
    >
      {children}
    </button>
  )
}
