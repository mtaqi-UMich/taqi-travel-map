import PhotoTile from './PhotoTile'

interface Props {
  count: number
  label: string
  photo?: string
  type: string
  /** A cluster stands in for several areas that are too close together at this zoom. */
  cluster?: boolean
  exiting?: boolean
  onClick: () => void
}

/** The big photo tile for an area (or a cluster of areas) on the world map. */
export default function AreaPin({ count, label, photo, type, cluster, exiting, onClick }: Props) {
  return (
    <div className={exiting ? 'pin-exit' : 'pin-enter'} style={{ transformOrigin: 'bottom center' }}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        aria-label={label}
        className="group relative block cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.2,0.9,0.3,1.3)] [transform-origin:bottom_center] hover:scale-[1.08] focus-visible:scale-[1.08] focus-visible:outline-none active:scale-95"
      >
        <PhotoTile size={cluster ? 78 : 70} photo={photo} type={type} count={count}  />
        <span className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg backdrop-blur-md transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100">
          {label}
        </span>
      </button>
    </div>
  )
}
