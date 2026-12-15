import { Images } from 'lucide-react'
import { iconForType, tileGradient } from '../lib/icons'
import type { Area } from '../lib/types'

interface Props {
  area: Area
  onPlace: (id: string) => void
  style?: React.CSSProperties
}

/**
 * A photo compilation for the selected area: every photo from every spot in it, in one
 * horizontally scrolling strip (like the "Places" album in Apple Photos). Spots with no
 * photo yet show a coloured placeholder so they still appear. Tapping opens that spot.
 */
export default function AreaGallery({ area, onPlace, style }: Props) {
  const items = area.places.flatMap((p) =>
    p.photos.length
      ? p.photos.map((src, i) => ({ key: src, place: p, thumb: p.thumbs[i] ?? src }))
      : [{ key: p.id, place: p, thumb: '' }],
  )
  const photoCount = area.places.reduce((n, p) => n + p.photos.length, 0)

  return (
    <section className="glass animate-rise pointer-events-auto absolute z-20 rounded-[22px] p-3" style={style} aria-label={`Photos from ${area.name}`}>
      <div className="mb-2 flex items-baseline gap-2 px-1">
        <Images size={14} className="translate-y-0.5 text-accent" />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{area.name}</h2>
        <span className="shrink-0 text-xs text-white/55">
          {area.places.length} {area.places.length === 1 ? 'spot' : 'spots'}
          {photoCount > 0 && ` · ${photoCount} ${photoCount === 1 ? 'photo' : 'photos'}`}
        </span>
      </div>
      <div className="-mx-1 flex snap-x gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map(({ key, place, thumb }) => {
          const Icon = iconForType(place.type)
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPlace(place.id)}
              title={place.place}
              className="group relative h-[86px] w-[86px] shrink-0 snap-start overflow-hidden rounded-xl bg-white/5 transition active:scale-95"
            >
              {thumb ? (
                <img src={thumb} alt={place.place} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-white" style={{ background: tileGradient(place.type) }}>
                  <Icon size={28} strokeWidth={1.9} />
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-1.5 pb-1 pt-4 text-left text-[10px] font-medium leading-tight">
                {place.place}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
