interface Props {
  count: number
  label: string
  /** A cluster stands in for several areas that are too close together at this zoom. */
  cluster?: boolean
  exiting?: boolean
  onClick: () => void
}

/** The big round pin for an area (or a cluster of areas) on the world map. */
export default function AreaPin({ count, label, cluster, exiting, onClick }: Props) {
  const size = cluster ? Math.min(64, 42 + Math.log2(count) * 4) : Math.min(52, 34 + Math.log2(count + 1) * 4)
  return (
    <div className={exiting ? 'pin-exit' : 'pin-enter'}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        aria-label={label}
        className="group relative flex cursor-pointer items-center justify-center rounded-full transition-transform duration-200 ease-out hover:scale-110 focus-visible:scale-110 focus-visible:outline-none"
        style={{ width: size, height: size }}
      >
        {cluster && <span className="absolute inset-0 rounded-full bg-accent/25" />}
        <span
          className={`relative flex items-center justify-center rounded-full font-semibold text-white shadow-lift ring-[3px] ring-white dark:ring-stone-900 ${
            cluster ? 'h-[78%] w-[78%] bg-stone-800 text-[13px] dark:bg-stone-100 dark:text-stone-900' : 'h-full w-full bg-accent text-sm'
          }`}
        >
          {count}
        </span>
        <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-full bg-stone-900 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-soft transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 dark:bg-white dark:text-stone-900">
          {label}
        </span>
      </button>
    </div>
  )
}
