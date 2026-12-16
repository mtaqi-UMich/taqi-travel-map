import { X } from 'lucide-react'
import type { Filters as F } from '../lib/types'

interface Props {
  options: { trips: string[]; years: string[]; countries: string[]; types: string[]; albums: string[] }
  value: F
  onChange: (f: F) => void
  onClose: () => void
  resultCount: number
}

const GROUPS: { key: keyof F; label: string }[] = [
  { key: 'albums', label: 'Album' },
  { key: 'years', label: 'Year' },
  { key: 'countries', label: 'Country' },
  { key: 'trips', label: 'Trip' },
  { key: 'types', label: 'Type' },
]

/** Collapsible filter panel. Every change updates the map and the counts straight away. */
export default function Filters({ options, value, onChange, onClose, resultCount }: Props) {
  const active = GROUPS.reduce((n, g) => n + value[g.key].length, 0)
  const toggle = (key: keyof F, v: string) => {
    const cur = value[key]
    onChange({ ...value, [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] })
  }
  return (
    <div className="glass animate-rise pointer-events-auto flex max-h-[min(70dvh,560px)] w-full flex-col overflow-hidden rounded-card sm:w-[360px]">
      <div className="flex items-center justify-between border-b border-stone-200/70 px-4 py-3 dark:border-white/10">
        <p className="text-sm font-semibold">
          Filters <span className="ml-1 font-normal text-stone-500">{resultCount} places</span>
        </p>
        <div className="flex items-center gap-1">
          {active > 0 && (
            <button type="button" onClick={() => onChange({ trips: [], years: [], countries: [], types: [], albums: [] })} className="rounded-full px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent/10">
              Clear all
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close filters" className="rounded-full p-1.5 text-stone-500 hover:bg-stone-200/70 dark:hover:bg-white/10">
            <X size={16} />
          </button>
        </div>
      </div>
      <div className="space-y-4 overflow-y-auto px-4 py-3">
        {GROUPS.filter((g) => options[g.key].length > 0).map((g) => (
          <fieldset key={g.key}>
            <legend className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400">{g.label}</legend>
            <div className="flex flex-wrap gap-1.5">
              {options[g.key].map((v) => {
                const on = value[g.key].includes(v)
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(g.key, v)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      on
                        ? 'border-accent bg-accent text-white shadow-sm'
                        : 'border-stone-200 bg-white/60 text-stone-700 hover:border-accent/60 dark:border-white/10 dark:bg-white/5 dark:text-stone-300'
                    }`}
                  >
                    {v}
                  </button>
                )
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  )
}
