import type { Place } from '../lib/types'
import PhotoTile from './PhotoTile'

interface Props {
  place: Place
  selected: boolean
  exiting?: boolean
  delayMs?: number
  onClick: () => void
}

/** A smaller photo tile for one exact spot. Low-confidence spots get a dashed frame. */
export default function PlacePin({ place, selected, exiting, delayMs = 0, onClick }: Props) {
  return (
    <div className={exiting ? 'pin-exit' : 'pin-enter'} style={{ animationDelay: exiting ? '0ms' : `${delayMs}ms`, transformOrigin: 'bottom center' }}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        aria-label={place.place}
        aria-pressed={selected}
        className={`group relative block cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.2,0.9,0.3,1.3)] [transform-origin:bottom_center] hover:scale-110 focus-visible:outline-none active:scale-95 ${
          selected ? 'scale-[1.22] hover:scale-[1.22]' : ''
        }`}
      >
        <PhotoTile size={50} photo={place.thumbs[0]} type={place.type} dashed={place.confidence === 'low'} selected={selected} />
        <span
          className={`pointer-events-none absolute bottom-full left-1/2 mb-1.5 max-w-56 -translate-x-1/2 truncate whitespace-nowrap rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md transition-all duration-200 ${
            selected ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0 group-hover:translate-y-0 group-hover:opacity-100'
          }`}
        >
          {place.place}
        </span>
      </button>
    </div>
  )
}

/** Several spots that sit almost on top of each other at this zoom. Click to zoom in. */
export function PlaceClusterPin({ count, label, photo, type, exiting, onClick }: { count: number; label: string; photo?: string; type: string; exiting?: boolean; onClick: () => void }) {
  return (
    <div className={exiting ? 'pin-exit' : 'pin-enter'} style={{ transformOrigin: 'bottom center' }}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        aria-label={label}
        className="group relative block cursor-pointer transition-transform duration-300 [transform-origin:bottom_center] hover:scale-110 active:scale-95"
      >
        <PhotoTile size={56} photo={photo} type={type} count={count} stacked />
        <span className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 max-w-64 -translate-x-1/2 translate-y-1 truncate whitespace-nowrap rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg backdrop-blur-md transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100">
          {label}
        </span>
      </button>
    </div>
  )
}
