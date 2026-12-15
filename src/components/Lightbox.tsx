import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Props {
  photos: string[]
  title: string
  start: number
  onClose: () => void
}

/** Fullscreen photo viewer. Swipe, arrow keys, Esc to close. */
export default function Lightbox({ photos, title, start, onClose }: Props) {
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(start)

  useLayoutEffect(() => {
    const el = track.current
    if (el) el.scrollLeft = start * el.clientWidth
  }, [start])

  const go = (i: number) => {
    const el = track.current
    if (!el) return
    const next = Math.max(0, Math.min(photos.length - 1, i))
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' })
  }

  useEffect(() => {
    // Capture phase so Esc / arrows don't also reach the map or the panel underneath.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') go(index + 1)
      else if (e.key === 'ArrowLeft') go(index - 1)
      else return
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = overflow
    }
  })

  return (
    <div className="animate-fade-in fixed inset-0 z-[60] flex flex-col bg-black/95 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={`${title} photos`}>
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <p className="truncate text-sm font-medium">
          {title} <span className="ml-2 text-white/50">{index + 1} / {photos.length}</span>
        </p>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-white/10">
          <X size={22} />
        </button>
      </div>
      <div
        ref={track}
        className="no-scrollbar flex flex-1 snap-x snap-mandatory overflow-x-auto"
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        {photos.map((src, i) => (
          <div key={src} className="flex h-full w-full shrink-0 snap-center items-center justify-center p-2 sm:p-8" onClick={(e) => e.target === e.currentTarget && onClose()}>
            <img src={src} alt={`${title} — photo ${i + 1}`} loading={Math.abs(i - start) <= 1 ? 'eager' : 'lazy'} decoding="async" className="max-h-full max-w-full rounded-lg object-contain" />
          </div>
        ))}
      </div>
      {photos.length > 1 && (
        <>
          <button type="button" aria-label="Previous photo" onClick={() => go(index - 1)} className="absolute left-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 sm:block">
            <ChevronLeft size={24} />
          </button>
          <button type="button" aria-label="Next photo" onClick={() => go(index + 1)} className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 sm:block">
            <ChevronRight size={24} />
          </button>
        </>
      )}
    </div>
  )
}
