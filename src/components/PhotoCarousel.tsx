import { ChevronLeft, ChevronRight, ExternalLink, ImageOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { iconForType } from '../lib/icons'
import type { Place } from '../lib/types'

interface Props {
  place: Place
  /** Arrow keys move between photos while this is true. */
  keyboard: boolean
  onOpen: (index: number) => void
}

/** Swipeable photo strip (scroll-snap), with arrows, dots and arrow-key support. */
export default function PhotoCarousel({ place, keyboard, onOpen }: Props) {
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  const { photos, thumbs } = place

  const go = useCallback(
    (i: number) => {
      const el = track.current
      if (!el || !photos.length) return
      const next = (i + photos.length) % photos.length
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' })
    },
    [photos.length],
  )

  useEffect(() => {
    if (!keyboard || photos.length < 2) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select')) return
      if (e.key === 'ArrowRight') go(index + 1)
      if (e.key === 'ArrowLeft') go(index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [keyboard, go, index, photos.length])

  if (!photos.length) return <Placeholder place={place} />

  return (
    <div className="group relative overflow-hidden rounded-card bg-stone-200 dark:bg-stone-800">
      <div
        ref={track}
        className="no-scrollbar flex aspect-[4/3] snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
        onScroll={(e) => {
          const el = e.currentTarget
          setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))
        }}
      >
        {photos.map((src, i) => (
          <button
            key={src}
            type="button"
            className="relative h-full w-full shrink-0 snap-center cursor-zoom-in"
            onClick={() => onOpen(i)}
            aria-label={`Open photo ${i + 1} of ${photos.length}`}
          >
            <img
              src={thumbs[i] ?? src}
              alt={`${place.place} — photo ${i + 1}`}
              loading={i === 0 ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
              className="h-full w-full object-cover opacity-0 transition-opacity duration-500"
              onLoad={(e) => e.currentTarget.classList.remove('opacity-0')}
            />
          </button>
        ))}
      </div>

      {photos.length > 1 && (
        <>
          <ArrowButton side="left" onClick={() => go(index - 1)} />
          <ArrowButton side="right" onClick={() => go(index + 1)} />
          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5">
            {photos.map((src, i) => (
              <button
                key={src}
                type="button"
                aria-label={`Photo ${i + 1}`}
                onClick={() => go(i)}
                className={`pointer-events-auto h-1.5 rounded-full bg-white shadow transition-all duration-300 ${i === index ? 'w-5 opacity-100' : 'w-1.5 opacity-60'}`}
              />
            ))}
          </div>
          <span className="absolute right-2.5 top-2.5 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur">
            {index + 1} / {photos.length}
          </span>
        </>
      )}
    </div>
  )
}

function ArrowButton({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === 'left' ? 'Previous photo' : 'Next photo'}
      className={`absolute top-1/2 -translate-y-1/2 ${side === 'left' ? 'left-2' : 'right-2'} hidden h-9 w-9 items-center justify-center rounded-full bg-white/85 text-stone-800 opacity-0 shadow-soft backdrop-blur transition-opacity duration-200 group-hover:opacity-100 hover:bg-white sm:flex`}
    >
      <Icon size={18} />
    </button>
  )
}

/** Shown when a place has no photos in /public/photos/<id>/ yet. */
function Placeholder({ place }: { place: Place }) {
  const Icon = iconForType(place.type)
  return (
    <div className="relative flex aspect-[4/3] flex-col items-center justify-center gap-3 overflow-hidden rounded-card bg-gradient-to-br from-orange-100 via-amber-50 to-rose-100 p-6 text-center dark:from-stone-800 dark:via-stone-800 dark:to-stone-900">
      <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-accent/10 blur-2xl" />
      <div className="absolute -bottom-12 -left-8 h-40 w-40 rounded-full bg-rose-300/20 blur-2xl dark:bg-accent/10" />
      <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-white/80 text-accent shadow-soft dark:bg-stone-900/70">
        <Icon size={26} />
      </span>
      <div className="relative">
        <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-stone-700 dark:text-stone-200">
          <ImageOff size={14} className="opacity-60" /> Photos coming soon
        </p>
        <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">See this spot on Instagram in the meantime.</p>
      </div>
      {place.photo_url && (
        <a
          href={place.photo_url}
          target="_blank"
          rel="noreferrer"
          className="relative inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-white shadow-soft transition hover:scale-[1.03] hover:bg-stone-800 dark:bg-white dark:text-stone-900"
        >
          View on Instagram <ExternalLink size={13} />
        </a>
      )}
    </div>
  )
}
