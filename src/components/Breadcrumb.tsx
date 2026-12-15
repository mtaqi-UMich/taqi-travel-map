import { ArrowLeft, ChevronRight, Globe } from 'lucide-react'
import type { Area, Place } from '../lib/types'

interface Props {
  country: string | null
  area: Area | null
  place: Place | null
  onWorld: () => void
  onCountry: (country: string) => void
  onArea: (id: string) => void
}

/** World › United States › Utah — each part zooms back out to that level. */
export default function Breadcrumb({ country, area, place, onWorld, onCountry, onArea }: Props) {
  const c = area?.country || country
  if (!c && !area) return null
  const crumbs: { label: string; onClick?: () => void }[] = [{ label: 'World', onClick: onWorld }]
  if (c) crumbs.push({ label: c, onClick: area || place ? () => onCountry(c) : undefined })
  if (area && area.name !== c) crumbs.push({ label: area.name, onClick: place ? () => onArea(area.id) : undefined })

  return (
    <nav aria-label="Breadcrumb" className="glass animate-rise pointer-events-auto flex max-w-full items-center gap-1 rounded-full py-1 pl-1 pr-3 text-sm">
      <button
        type="button"
        onClick={onWorld}
        title="Back to world (Esc)"
        className="flex shrink-0 items-center gap-1.5 rounded-full bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-stone-700 dark:bg-white dark:text-stone-900 dark:hover:bg-stone-200"
      >
        <ArrowLeft size={14} />
        <span className="hidden sm:inline">Back to world</span>
        <Globe size={14} className="sm:hidden" />
      </button>
      <ol className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap pl-1">
        {crumbs.map((cr, i) => (
          <li key={i} className={`flex items-center gap-1 ${i === 0 ? 'max-sm:hidden' : ''} ${i === 1 ? 'max-sm:[&>svg]:hidden' : ''}`}>
            {i > 0 && <ChevronRight size={14} className="shrink-0 text-stone-400" />}
            {cr.onClick ? (
              <button type="button" onClick={cr.onClick} className="rounded-md px-1 font-medium text-stone-500 transition hover:text-accent dark:text-stone-400">
                {cr.label}
              </button>
            ) : (
              <span className="px-1 font-semibold" aria-current="page">
                {cr.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
