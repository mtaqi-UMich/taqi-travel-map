import { Calendar, ChevronLeft, ChevronRight, ExternalLink, Images, Info, MapPin, Route, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatDate, shortCountry } from '../lib/data'
import { iconForType } from '../lib/icons'
import type { Area, Place } from '../lib/types'
import { AdminPlaceTools } from './AdminTools'
import Lightbox from './Lightbox'
import PhotoCarousel from './PhotoCarousel'

interface Props {
  place: Place
  area: Area
  isMobile: boolean
  onClose: () => void
  onSelectPlace: (id: string) => void
  admin?: { onChange: (patch: Partial<Place>) => void; onHidden: () => void; notify: (msg: string, error?: boolean) => void }
}

const clean = (s: string) => (s && !/^unknown/i.test(s) ? s : '')

/** Right-hand drawer on desktop, swipeable bottom sheet on phones. */
export default function PlacePanel({ place, area, isMobile, onClose, onSelectPlace, admin }: Props) {
  const [lightbox, setLightbox] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [drag, setDrag] = useState(0)
  const dragStart = useRef<number | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  const i = area.places.findIndex((p) => p.id === place.id)
  const prev = area.places[(i - 1 + area.places.length) % area.places.length]
  const next = area.places[(i + 1) % area.places.length]
  const others = area.places.filter((p) => p.id !== place.id)

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [place.id])

  const location = [clean(place.city_area), clean(place.region), place.country]
    .filter((x, idx, arr) => x && arr.indexOf(x) === idx && x !== place.place)
    .join(' · ')
  const TypeIcon = iconForType(place.type)
  const date = formatDate(place.date)

  /* ---- mobile sheet dragging ---- */
  const onPointerDown = (e: React.PointerEvent) => {
    if (!isMobile) return
    dragStart.current = e.clientY
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragStart.current == null) return
    const dy = e.clientY - dragStart.current
    setDrag(expanded ? Math.max(-20, dy) : dy)
  }
  const onPointerUp = () => {
    if (dragStart.current == null) return
    dragStart.current = null
    if (drag < -50) setExpanded(true)
    else if (drag > 70) {
      if (expanded) setExpanded(false)
      else onClose()
    } else if (Math.abs(drag) < 6) setExpanded((x) => !x)
    setDrag(0)
  }

  const header = (
    <div
      className={`flex items-center gap-2 px-4 ${isMobile ? 'cursor-grab touch-none pb-2 pt-1 active:cursor-grabbing' : 'py-3'}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <p className="min-w-0 flex-1 truncate text-xs font-medium text-stone-500 dark:text-stone-400">
        <MapPin size={12} className="mr-1 inline -translate-y-px text-accent" />
        {area.label} · {i + 1} of {area.places.length}
      </p>
      {area.places.length > 1 && (
        <>
          <IconButton label={`Previous: ${prev.place}`} onClick={() => onSelectPlace(prev.id)}>
            <ChevronLeft size={18} />
          </IconButton>
          <IconButton label={`Next: ${next.place}`} onClick={() => onSelectPlace(next.id)}>
            <ChevronRight size={18} />
          </IconButton>
        </>
      )}
      <IconButton label="Close" onClick={onClose}>
        <X size={18} />
      </IconButton>
    </div>
  )

  const body = (
    <div key={place.id} className="animate-rise space-y-5 px-4" style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}>
      <PhotoCarousel place={place} keyboard={lightbox === null} onOpen={setLightbox} />

      <div>
        <h2 className="text-[22px] font-semibold leading-tight tracking-tight text-balance">{place.place}</h2>
        {location && <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{location}</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        {date && <Chip icon={<Calendar size={13} />}>{date}</Chip>}
        {place.trip && <Chip icon={<Route size={13} />}>{place.trip}</Chip>}
        {place.albums.map((a) => (
          <Chip key={a} icon={<Images size={13} />}>{a}</Chip>
        ))}
        {place.type && <Chip icon={<TypeIcon size={13} />}>{place.type}</Chip>}
      </div>

      {place.confidence !== 'high' && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <Info size={14} className="mt-px shrink-0" />
          {place.confidence === 'medium'
            ? 'Approximate location: the pin is close, but may be a little off.'
            : 'Approximate area: this pin marks the general area, not the exact spot.'}
        </p>
      )}

      {(place.caption || place.story || place.notes) && (
        <div className="space-y-3 text-[15px] leading-relaxed text-stone-700 dark:text-stone-300">
          {place.caption && <p className="border-l-2 border-accent pl-3 font-medium italic text-stone-800 dark:text-stone-200">“{place.caption}”</p>}
          {place.story && place.story.split(/\n\s*\n/).map((para, k) => <p key={k}>{para}</p>)}
          {place.notes && <p className="text-sm text-stone-500 dark:text-stone-400">{place.notes}</p>}
        </div>
      )}

      {place.photo_url && (
        <a
          href={place.photo_url}
          target="_blank"
          rel="noreferrer"
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-soft transition hover:brightness-110 active:scale-[0.99]"
        >
          View on Instagram <ExternalLink size={15} />
        </a>
      )}

      {admin && <AdminPlaceTools key={place.id} place={place} {...admin} />}

      {others.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-400">Other spots in {area.name}</h3>
          <ul className="divide-y divide-stone-200/70 overflow-hidden rounded-xl border border-stone-200/70 dark:divide-white/5 dark:border-white/10">
            {others.map((p) => {
              const Icon = iconForType(p.type)
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onSelectPlace(p.id)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-stone-100 dark:hover:bg-white/5"
                  >
                    {p.thumbs[0] ? (
                      <img src={p.thumbs[0]} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                        <Icon size={16} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.place}</span>
                      <span className="block truncate text-xs text-stone-500 dark:text-stone-400">
                        {[clean(p.city_area), formatDate(p.date)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <ChevronRight size={15} className="shrink-0 text-stone-400" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <p className="text-center text-[11px] text-stone-400">
        {place.account && `From @${place.account === 'both' ? 'taqiibntarmizi & @taqifilmss' : place.account}`}
        {place.country && ` · ${shortCountry(place.country)}`}
      </p>
    </div>
  )

  return (
    <>
      {isMobile ? (
        <aside
          className="glass fixed inset-x-0 bottom-0 z-30 flex h-[92dvh] flex-col rounded-t-[26px] border-b-0 shadow-lift"
          style={{
            transform: `translateY(calc(${expanded ? '0px' : '40dvh'} + ${drag}px))`,
            transition: dragStart.current == null ? 'transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none',
            animation: 'rise 320ms cubic-bezier(0.2,0.8,0.2,1) both',
          }}
          aria-label={place.place}
        >
          <div className="flex touch-none justify-center pt-2.5" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
            <span className="h-[5px] w-9 rounded-full bg-white/30" />
          </div>
          {header}
          <div ref={scroller} className={`min-h-0 flex-1 overscroll-contain ${expanded ? 'overflow-y-auto' : 'overflow-hidden'}`} style={{ paddingBottom: expanded ? 0 : '40dvh' }}>
            {body}
          </div>
        </aside>
      ) : (
        <aside className="glass animate-slide-in-right fixed bottom-3 right-3 top-3 z-30 flex w-[420px] flex-col overflow-hidden rounded-card" aria-label={place.place}>
          {header}
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {body}
          </div>
        </aside>
      )}
      {lightbox !== null && place.photos.length > 0 && <Lightbox photos={place.photos} title={place.place} start={lightbox} onClose={() => setLightbox(null)} />}
    </>
  )
}

function Chip({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-700 dark:bg-white/10 dark:text-stone-200">
      <span className="text-accent">{icon}</span>
      {children}
    </span>
  )
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-600 transition hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-white/10"
    >
      {children}
    </button>
  )
}
