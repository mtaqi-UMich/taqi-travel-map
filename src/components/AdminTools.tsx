import { ImagePlus, Loader2, LogOut, Shield, Star, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { deletePhoto, setToken, updateOverrides, uploadPhotos, verifyToken } from '../lib/admin'
import { ADMIN } from '../config'
import type { Place } from '../lib/types'

/* ------------------------------------------------------------------ */
/* Sign-in card: asks for a GitHub token once, stored in this browser. */
/* ------------------------------------------------------------------ */
export function AdminLogin({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tokenUrl = `https://github.com/settings/personal-access-tokens/new`
  return (
    <div className="animate-fade-in fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <form
        className="glass w-full max-w-md rounded-[22px] p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          setToken(value)
          if (await verifyToken()) onDone()
          else {
            setToken('')
            setError("That token can't edit the repo. Check it has Contents: Read and write access to " + ADMIN.repo + '.')
          }
          setBusy(false)
        }}
      >
        <div className="mb-3 flex items-center gap-2">
          <Shield size={18} className="text-accent" />
          <h2 className="text-[17px] font-semibold">Admin sign-in</h2>
          <button type="button" onClick={onCancel} aria-label="Close" className="ml-auto rounded-full p-1.5 text-white/60 hover:bg-white/10">
            <X size={16} />
          </button>
        </div>
        <p className="text-sm leading-relaxed text-white/70">
          Paste a GitHub token so the site can save your changes. You only need to do this once on each device, and the token stays in this browser.
        </p>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px] text-white/60">
          <li>
            Open{' '}
            <a href={tokenUrl} target="_blank" rel="noreferrer" className="text-accent underline">
              GitHub → new fine-grained token
            </a>
            .
          </li>
          <li>Under "Repository access" pick only <b className="text-white/80">{ADMIN.repo.split('/')[1]}</b>.</li>
          <li>Under "Permissions" set <b className="text-white/80">Contents</b> to "Read and write", then generate it.</li>
        </ol>
        <input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="github_pat_…"
          className="mt-4 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-accent"
        />
        {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
        <button disabled={!value || busy} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {busy && <Loader2 size={15} className="animate-spin" />} Sign in
        </button>
      </form>
    </div>
  )
}

export function AdminBadge({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div className="glass pointer-events-auto flex items-center gap-2 rounded-full py-1 pl-3 pr-1 text-xs font-medium">
      <Shield size={13} className="text-accent" /> Admin mode
      <button type="button" onClick={onSignOut} title="Sign out" className="flex items-center gap-1 rounded-full px-2 py-1 text-white/60 hover:bg-white/10 hover:text-white">
        <LogOut size={12} /> Sign out
      </button>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Inside the place panel: manage photos, caption, story, visibility.  */
/* ------------------------------------------------------------------ */
interface ToolsProps {
  place: Place
  onChange: (patch: Partial<Place>) => void
  onHidden: () => void
  notify: (msg: string, error?: boolean) => void
}

/** Thumbnail that falls back to the full photo, then to a "processing" note while the site rebuilds. */
function AdminThumb({ thumb, src }: { thumb?: string; src: string }) {
  const [step, setStep] = useState(0)
  const urls = [thumb, src].filter(Boolean) as string[]
  if (step >= urls.length)
    return <div className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] leading-tight text-white/50">Processing, refresh in a minute</div>
  return <img src={urls[step]} alt="" loading="lazy" onError={() => setStep((s) => s + 1)} className="h-full w-full object-cover" />
}

export function AdminPlaceTools({ place, onChange, onHidden, notify }: ToolsProps) {
  const [busy, setBusy] = useState<string | null>(null)
  const [caption, setCaption] = useState(place.caption)
  const [story, setStory] = useState(place.story)
  const fileInput = useRef<HTMLInputElement>(null)
  const live = 'Saved. The live site updates in about a minute.'

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
      notify(live)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Something went wrong', true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-accent/40 bg-accent/5 p-3">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
        <Shield size={13} /> Admin
      </h3>

      <div>
        <p className="mb-2 text-xs text-white/60">Photos ({place.photos.length}). Tap ★ to make one the cover, or the bin to remove it.</p>
        <div className="grid grid-cols-4 gap-2">
          {place.photos.map((src, i) => (
            <div key={src} className="group relative aspect-square overflow-hidden rounded-lg bg-white/5">
              <AdminThumb thumb={place.thumbs[i]} src={src} />
              {i === 0 && <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] font-semibold">COVER</span>}
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/70 to-transparent p-1">
                <button
                  type="button"
                  title="Make cover"
                  disabled={!!busy || i === 0}
                  onClick={() =>
                    run('cover' + i, async () => {
                      await updateOverrides(place.id, (o) => ({ ...o, cover: src.split('/').pop() }), `Set cover photo for ${place.place}`)
                      onChange({ photos: [src, ...place.photos.filter((p) => p !== src)], thumbs: [place.thumbs[i], ...place.thumbs.filter((_, k) => k !== i)] })
                    })
                  }
                  className="rounded p-1 text-white/90 hover:bg-white/20 disabled:opacity-30"
                >
                  {busy === 'cover' + i ? <Loader2 size={13} className="animate-spin" /> : <Star size={13} />}
                </button>
                <button
                  type="button"
                  title="Remove photo"
                  disabled={!!busy}
                  onClick={() => {
                    if (!window.confirm('Remove this photo from the website? This deletes it from the repo.')) return
                    run('del' + i, async () => {
                      await deletePhoto(src, place.place)
                      onChange({ photos: place.photos.filter((p) => p !== src), thumbs: place.thumbs.filter((_, k) => k !== i) })
                    })
                  }}
                  className="rounded p-1 text-white/90 hover:bg-rose-500/60 disabled:opacity-30"
                >
                  {busy === 'del' + i ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            disabled={!!busy}
            onClick={() => fileInput.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/25 text-[11px] text-white/70 hover:border-accent hover:text-accent disabled:opacity-40"
          >
            {busy === 'upload' ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} />}
            Add
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (!files.length) return
            run('upload', async () => {
              const added = await uploadPhotos(place.id, files)
              // Keep the real repo path (so the bin deletes the right file) and show the local preview until the site rebuilds.
              onChange({ photos: [...place.photos, ...added.map((a) => a.path)], thumbs: [...place.thumbs, ...added.map((a) => a.preview)] })
            })
          }}
        />
      </div>

      <label className="block">
        <span className="mb-1 block text-xs text-white/60">Caption (short quote)</span>
        <input value={caption} onChange={(e) => setCaption(e.target.value)} className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-accent" />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs text-white/60">Story (a few lines about the visit)</span>
        <textarea value={story} onChange={(e) => setStory(e.target.value)} rows={4} className="w-full resize-y rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-accent" />
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!!busy || (caption === place.caption && story === place.story)}
          onClick={() =>
            run('text', async () => {
              await updateOverrides(place.id, (o) => ({ ...o, caption, story }), `Update caption/story for ${place.place}`)
              onChange({ caption, story })
            })
          }
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent py-2 text-sm font-semibold disabled:opacity-40"
        >
          {busy === 'text' && <Loader2 size={14} className="animate-spin" />} Save text
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => {
            if (!window.confirm(`Hide "${place.place}" from the website? You can bring it back by removing it from overrides.json.`)) return
            run('hide', async () => {
              await updateOverrides(place.id, (o) => ({ ...o, hidden: true }), `Hide ${place.place}`)
              onHidden()
            })
          }}
          className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 hover:border-rose-400 hover:text-rose-300 disabled:opacity-40"
        >
          Hide place
        </button>
      </div>
    </section>
  )
}
