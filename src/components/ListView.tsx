import { ChevronRight, X } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { formatDate } from '../lib/data'
import { iconForType } from '../lib/icons'
import type { Area, Place } from '../lib/types'

interface Props {
  areas: Area[]
  selectedArea: Area | null
  selectedPlace: Place | null
  isMobile: boolean
  onArea: (id: string) => void
  onPlace: (id: string) => void
  onCountry: (c: string) => void
  onClose: () => void
}

/** Every place, grouped Country › Area › Place, kept in sync with the map. */
export default function ListView({ areas, selectedArea, selectedPlace, isMobile, onArea, onPlace, onCountry, onClose }: Props) {
  const scroller = useRef<HTMLDivElement>(null)

  const byCountry = useMemo(() => {
    const m = new Map<string, Area[]>()
    for (const a of areas) {
      const c = a.country || 'Multiple countries'
      m.set(c, [...(m.get(c) ?? []), a])
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [areas])

  // Keep the selected row in view.
  useEffect(() => {
    const id = selectedPlace ? `li-${selectedPlace.id}` : selectedArea ? `la-${selectedArea.id}` : null
    if (!id) return
    document.getElementById(id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedPlace, selectedArea])

  return (
    <div
      className={`glass animate-rise pointer-events-auto flex flex-col overflow-hidden ${
        isMobile ? 'fixed z-30 rounded-[22px]' : 'min-h-0 w-[380px] flex-1 rounded-card'
      }`}
      style={
        isMobile
          ? { left: 'max(8px, env(safe-area-inset-left))', right: 'max(8px, env(safe-area-inset-right))', bottom: 'max(8px, env(safe-area-inset-bottom))', top: 'calc(max(12px, env(safe-area-inset-top)) + 76px)' }
          : undefined
      }
      aria-label="All places"
    >
      <div className="flex items-center justify-between border-b border-stone-200/70 px-4 py-3 dark:border-white/10">
        <p className="text-sm font-semibold">All places</p>
        <button type="button" onClick={onClose} aria-label="Close list" className="rounded-full p-1.5 text-stone-500 hover:bg-stone-200/70 dark:hover:bg-white/10">
          <X size={16} />
        </button>
      </div>
      <div ref={scroller} className="flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        {byCountry.map(([country, list]) => (
          <section key={country} className="pt-3">
            <button
              type="button"
              onClick={() => onCountry(country)}
              className="sticky top-0 z-10 flex w-full items-center justify-between rounded-lg bg-[rgba(30,30,34,0.92)] px-2 py-1.5 text-left text-xs font-semibold uppercase tracking-wider text-white/50 backdrop-blur hover:text-accent"
            >
              {country}
              <span className="font-normal normal-case tracking-normal">{list.reduce((n, a) => n + a.places.length, 0)}</span>
            </button>
            {list.map((a) => {
              const areaSel = selectedArea?.id === a.id
              return (
                <div key={a.id} id={`la-${a.id}`} className={`mt-1 rounded-xl transition ${areaSel ? 'bg-accent/5 ring-1 ring-accent/30' : ''}`}>
                  {a.name !== country && (
                    <button type="button" onClick={() => onArea(a.id)} className="flex w-full items-center gap-1 px-2 pb-1 pt-2 text-left text-sm font-semibold hover:text-accent">
                      {a.name}
                      <span className="text-xs font-normal text-stone-400">· {a.places.length}</span>
                      <ChevronRight size={14} className="ml-auto text-stone-400" />
                    </button>
                  )}
                  <ul>
                    {a.places.map((p) => {
                      const Icon = iconForType(p.type)
                      const sel = selectedPlace?.id === p.id
                      return (
                        <li key={p.id} id={`li-${p.id}`}>
                          <button
                            type="button"
                            onClick={() => onPlace(p.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition ${sel ? 'bg-accent text-white' : 'hover:bg-stone-100 dark:hover:bg-white/5'}`}
                          >
                            <Icon size={15} className={`shrink-0 ${sel ? '' : 'text-accent'}`} />
                            <span className="min-w-0 flex-1 truncate text-sm">{p.place}</span>
                            {p.date && <span className={`shrink-0 text-[11px] ${sel ? 'text-white/80' : 'text-stone-400'}`}>{formatDate(p.date)}</span>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </section>
        ))}
        {areas.length === 0 && <p className="px-3 py-6 text-center text-sm text-stone-500">No places match these filters.</p>}
      </div>
    </div>
  )
}
