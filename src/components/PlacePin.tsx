import { iconForType } from '../lib/icons'
import type { Place } from '../lib/types'

interface Props {
  place: Place
  selected: boolean
  exiting?: boolean
  delayMs?: number
  onClick: () => void
}

/** A small pin for one exact spot. Low-confidence spots get a dashed outline. */
export default function PlacePin({ place, selected, exiting, delayMs = 0, onClick }: Props) {
  const Icon = iconForType(place.type)
  const low = place.confidence === 'low'
  return (
    <div className={exiting ? 'pin-exit' : 'pin-enter'} style={{ animationDelay: exiting ? '0ms' : `${delayMs}ms` }}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        aria-label={place.place}
        aria-pressed={selected}
        className={`group relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-transform duration-200 ease-out hover:scale-115 focus-visible:outline-none ${
          selected ? 'pin-pulse scale-115' : ''
        }`}
      >
        <span
          className={`flex h-full w-full items-center justify-center rounded-full transition-colors duration-200 ${
            selected
              ? 'bg-accent text-white shadow-lift ring-[3px] ring-white dark:ring-stone-900'
              : low
                ? 'border-2 border-dashed border-accent bg-white/75 text-accent shadow-soft backdrop-blur-sm dark:bg-stone-900/75'
                : 'bg-white text-accent shadow-lift ring-2 ring-accent/80 dark:bg-stone-900'
          }`}
        >
          <Icon size={17} strokeWidth={2.2} />
        </span>
        <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 max-w-56 -translate-x-1/2 translate-y-1 truncate whitespace-nowrap rounded-full bg-stone-900 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-soft transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 dark:bg-white dark:text-stone-900">
          {place.place}
        </span>
      </button>
    </div>
  )
}

/** Several spots that sit almost on top of each other at this zoom. Click to zoom in. */
export function PlaceClusterPin({ count, label, exiting, onClick }: { count: number; label: string; exiting?: boolean; onClick: () => void }) {
  return (
    <div className={exiting ? 'pin-exit' : 'pin-enter'}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        aria-label={label}
        className="group relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-full transition-transform duration-200 hover:scale-110"
      >
        <span className="absolute inset-0 translate-x-1 -translate-y-0.5 rounded-full bg-white shadow-soft ring-2 ring-accent/50 dark:bg-stone-800" />
        <span className="relative flex h-full w-full items-center justify-center rounded-full bg-white text-sm font-semibold text-accent shadow-lift ring-2 ring-accent dark:bg-stone-900">
          {count}
        </span>
        <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 max-w-64 -translate-x-1/2 translate-y-1 truncate whitespace-nowrap rounded-full bg-stone-900 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-soft transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 dark:bg-white dark:text-stone-900">
          {label}
        </span>
      </button>
    </div>
  )
}
