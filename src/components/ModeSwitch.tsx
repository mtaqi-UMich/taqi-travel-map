import { MapPinned, Route } from 'lucide-react'

export type Mode = 'visited' | 'plan'

/** Apple-style segmented control that flips between "places I've been" and the trip planner. */
export default function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const opt = (m: Mode, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => onChange(m)}
      className={`relative z-10 flex h-7 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] px-3 text-[12.5px] font-semibold transition-colors ${mode === m ? 'text-white' : 'text-white/60 hover:text-white/85'}`}
    >
      {icon}
      {label}
    </button>
  )
  return (
    <div role="tablist" aria-label="Map mode" className="relative mt-2 flex rounded-[11px] bg-white/[0.08] p-[2px]">
      {/* The sliding "selected" pill. */}
      <span
        aria-hidden
        className="absolute bottom-[2px] top-[2px] w-[calc(50%-2px)] rounded-[9px] bg-white/[0.18] shadow-[0_1px_4px_rgba(0,0,0,0.35)] transition-transform duration-300 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]"
        style={{ transform: mode === 'plan' ? 'translateX(100%)' : 'none' }}
      />
      {opt('visited', 'Been there', <MapPinned size={13} strokeWidth={2.4} />)}
      {opt('plan', 'Plan a trip', <Route size={13} strokeWidth={2.4} />)}
    </div>
  )
}
