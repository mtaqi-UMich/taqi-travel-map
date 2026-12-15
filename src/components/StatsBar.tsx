interface Props {
  countries: number
  areas: number
  places: number
  filtered: boolean
}

/** "X countries · Y areas · Z places", computed from whatever is currently shown. */
export default function StatsBar({ countries, areas, places, filtered }: Props) {
  const part = (n: number, one: string, many: string) => (
    <span>
      <b className="font-semibold text-stone-900 tabular-nums dark:text-white">{n}</b> {n === 1 ? one : many}
    </span>
  )
  return (
    <p className="flex items-center gap-x-1.5 whitespace-nowrap text-xs text-stone-500 dark:text-stone-400">
      {part(countries, 'country', 'countries')}
      <span aria-hidden>·</span>
      {part(areas, 'area', 'areas')}
      <span aria-hidden>·</span>
      {part(places, 'place', 'places')}
      {filtered && <span className="ml-1 rounded-full bg-accent/15 px-1.5 py-px text-[10px] font-semibold text-accent">filtered</span>}
    </p>
  )
}
