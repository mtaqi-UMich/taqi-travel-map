import { Flag, MapPin, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { iconForType } from '../lib/icons'
import type { Area, Place } from '../lib/types'

interface Props {
  places: Place[]
  areas: Area[]
  onCountry: (c: string) => void
  onArea: (id: string) => void
  onPlace: (id: string) => void
  /** Show results above the box (used for the bottom search bar on phones). */
  dropUp?: boolean
  autoFocus?: boolean
  onDone?: () => void
}

type Result =
  | { kind: 'country'; key: string; label: string; sub: string; country: string }
  | { kind: 'area'; key: string; label: string; sub: string; id: string }
  | { kind: 'place'; key: string; label: string; sub: string; place: Place }

const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Type a place, city or country and jump to it. Press "/" to focus. */
export default function SearchBox({ places, areas, onCountry, onArea, onPlace, dropUp, autoFocus, onDone }: Props) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement)?.closest('input, textarea')) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const results = useMemo<Result[]>(() => {
    const t = norm(q.trim())
    if (!t) return []
    const out: Result[] = []
    const countries = [...new Set(places.map((p) => p.country))]
    for (const c of countries) {
      if (norm(c).includes(t)) {
        const n = places.filter((p) => p.country === c).length
        out.push({ kind: 'country', key: 'c' + c, label: c, sub: `${n} ${n === 1 ? 'place' : 'places'}`, country: c })
      }
    }
    for (const a of areas) {
      if (a.name !== a.country && norm(a.label).includes(t)) out.push({ kind: 'area', key: 'a' + a.id, label: a.label, sub: `${a.places.length} places`, id: a.id })
    }
    const scored = places
      .map((p) => {
        const name = norm(p.place)
        const score = name.startsWith(t) ? 0 : name.includes(t) ? 1 : norm(`${p.city_area} ${p.region} ${p.trip} ${p.type}`).includes(t) ? 2 : -1
        return { p, score }
      })
      .filter((x) => x.score >= 0)
      .sort((a, b) => a.score - b.score)
    for (const { p } of scored) out.push({ kind: 'place', key: 'p' + p.id, label: p.place, sub: [p.city_area, p.country].filter((x) => x && !/^unknown/i.test(x)).join(', '), place: p })
    return out.slice(0, 9)
  }, [q, places, areas])

  const choose = (r: Result) => {
    if (r.kind === 'country') onCountry(r.country)
    else if (r.kind === 'area') onArea(r.id)
    else onPlace(r.place.id)
    setQ('')
    setOpen(false)
    input.current?.blur()
    onDone?.()
  }

  return (
    <div className="relative w-full">
      <div className={`glass flex items-center gap-2 rounded-full px-4 ${dropUp ? 'h-12' : 'h-11'}`}>
        <Search size={17} className="shrink-0 text-white/55" />
        <input
          ref={input}
          autoFocus={autoFocus}
          enterKeyHint="search"
          autoCorrect="off"
          autoCapitalize="off"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(a + 1, results.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(a - 1, 0))
            } else if (e.key === 'Enter' && results[active]) choose(results[active])
            else if (e.key === 'Escape') {
              e.stopPropagation()
              e.nativeEvent.stopImmediatePropagation()
              setQ('')
              input.current?.blur()
              onDone?.()
            }
          }}
          placeholder={dropUp ? 'Search places' : 'Search places, cities, countries'}
          aria-label="Search places"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/45"
        />
        {q ? (
          <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="rounded-full p-1 text-stone-400 hover:text-stone-600">
            <X size={14} />
          </button>
        ) : (
          <kbd className="hidden rounded-md border border-white/15 px-1.5 text-[10px] text-white/45 sm:block">/</kbd>
        )}
      </div>
      {open && q.trim() && (
        <ul className={`glass animate-rise absolute inset-x-0 z-40 max-h-[55dvh] overflow-y-auto overscroll-contain rounded-[18px] p-1.5 ${dropUp ? 'bottom-full mb-2' : 'top-full mt-2'}`} role="listbox">
          {results.length === 0 && <li className="px-3 py-3 text-sm text-stone-500">No places match “{q}”.</li>}
          {results.map((r, i) => {
            const Icon = r.kind === 'country' ? Flag : r.kind === 'area' ? MapPin : iconForType(r.place.type)
            return (
              <li key={r.key} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(r)}
                  className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${i === active ? 'bg-stone-100 dark:bg-white/10' : ''}`}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${r.kind === 'place' ? 'bg-accent/10 text-accent' : 'bg-stone-900 text-white dark:bg-white dark:text-stone-900'}`}>
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{r.label}</span>
                    <span className="block truncate text-xs text-stone-500 dark:text-stone-400">{r.sub}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
