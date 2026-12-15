import { useState } from 'react'
import { iconForType, tileGradient } from '../lib/icons'

interface Props {
  size: number
  photo?: string
  type: string
  count?: number
  stacked?: boolean
  dashed?: boolean
  selected?: boolean
}

/**
 * The Apple Photos–style map pin: a rounded photo in a white frame with a little pointer
 * underneath, and the photo count in the bottom-left corner.
 */
export default function PhotoTile({ size, photo, type, count, stacked, dashed, selected }: Props) {
  const Icon = iconForType(type)
  const [failed, setFailed] = useState<string | null>(null)
  const showPhoto = !!photo && failed !== photo
  const radius = Math.round(size * 0.22)
  const frame = Math.max(2.5, size * 0.045)
  return (
    <span className="relative block" style={{ width: size, height: size + 9 }}>
      {stacked && (
        <span
          className="absolute left-0 top-0 bg-white/55 shadow-md"
          style={{ width: size, height: size, borderRadius: radius, transform: 'translate(4px, -4px)' }}
        />
      )}
      <span
        className={`absolute left-0 top-0 block overflow-hidden transition-shadow duration-200 ${dashed ? 'border-dashed bg-white/20 backdrop-blur-sm' : 'bg-white'} ${
          selected ? 'shadow-[0_0_0_3px_var(--accent),0_12px_30px_rgba(0,0,0,0.55)]' : 'shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
        }`}
        style={{ width: size, height: size, borderRadius: radius, padding: dashed ? 0 : frame, border: dashed ? `${frame}px dashed white` : undefined }}
      >
        <span className="relative block h-full w-full overflow-hidden" style={{ borderRadius: radius - frame + 1 }}>
          {showPhoto ? (
            <img src={photo} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(photo ?? null)} className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-white" style={{ background: tileGradient(type) }}>
              <Icon size={Math.round(size * 0.36)} strokeWidth={1.9} className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.25)]" />
            </span>
          )}
          {count !== undefined && (
            <span
              className="absolute bottom-0 left-0 right-0 px-[9%] pb-[6%] pt-[30%] text-left font-semibold leading-none text-white"
              style={{ fontSize: Math.max(12, size * 0.2), background: 'linear-gradient(to top, rgba(0,0,0,0.45), transparent)', textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}
            >
              {count.toLocaleString()}
            </span>
          )}
        </span>
      </span>
      {/* pointer */}
      <span
        className="absolute left-1/2 -translate-x-1/2"
        style={{ top: size - 1, width: 0, height: 0, borderLeft: '8px solid transparent', borderRight: '8px solid transparent', borderTop: `10px solid ${dashed ? 'rgba(255,255,255,0.9)' : 'white'}` }}
      />
    </span>
  )
}
