import { Check, ChevronLeft, FolderPlus, ImagePlus, Inbox as InboxIcon, Loader2, MapPin, MessageCircleQuestion, Plus, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  createAlbum,
  deleteAlbum,
  deleteFromInbox,
  loadInbox,
  moveToAlbum,
  photoUrl,
  setHint,
  updateAlbum,
  uploadToInbox,
  type InboxAlbum,
  type InboxPhoto,
} from '../lib/inbox'
import { formatDate } from '../lib/data'

/* ------------------------------------------------------------------ */
/* The round Inbox button (admin only), with a count badge.            */
/* ------------------------------------------------------------------ */
export function InboxButton({ onClick, count, size = 52, style }: { onClick: () => void; count: number; size?: number; style?: CSSProperties }) {
  return (
    <button
      type="button"
      title="Photo inbox"
      aria-label={`Photo inbox${count ? `, ${count} photos waiting` : ''}`}
      onClick={onClick}
      className="glass pointer-events-auto relative flex shrink-0 items-center justify-center rounded-full text-white transition active:scale-90"
      style={{ width: size, height: size, ...style }}
    >
      <InboxIcon size={Math.round(size * 0.4)} strokeWidth={2.1} />
      {count > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold ring-2 ring-[rgb(30,30,34)]">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  )
}

/** A small preview: the stored thumbnail, or (for photos from the iPhone Shortcut) the photo itself. */
function Thumb({ photo, className }: { photo: InboxPhoto; className?: string }) {
  const [url, setUrl] = useState(photo.thumb ?? '')
  useEffect(() => {
    if (photo.thumb) return
    let gone = false
    let made = ''
    photoUrl(photo.file)
      .then((u) => {
        made = u
        if (!gone) setUrl(u)
      })
      .catch(() => {})
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [photo.file, photo.thumb])
  return url ? <img src={url} alt="" loading="lazy" className={className} /> : <div className={`${className} animate-pulse bg-white/10`} />
}

/** iPhone and iPad can't pick folders from a web page (Photos albums can be multi-selected with "Add photos" instead). */
const canPickFolder = !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))

type View = { kind: 'all' } | { kind: 'loose' } | { kind: 'album'; id: string }

interface Props {
  isMobile: boolean
  onClose: () => void
  onCount: (n: number) => void
  notify: (msg: string, error?: boolean) => void
}

/**
 * The inbox sheet: drop photos (or a whole folder) here without picking a place,
 * group them into albums, and Claude puts them on the map at the next sort.
 */
export default function InboxSheet({ isMobile, onClose, onCount, notify }: Props) {
  const [albums, setAlbums] = useState<InboxAlbum[]>([])
  const [photos, setPhotos] = useState<InboxPhoto[] | null>(null)
  const [view, setView] = useState<View>({ kind: 'all' })
  const [busy, setBusy] = useState('')
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<InboxPhoto | null>(null)
  const [newAlbum, setNewAlbum] = useState<string | null>(null)
  const [moveMenu, setMoveMenu] = useState(false)
  const [editAlbum, setEditAlbum] = useState<{ name: string; note: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const folderPicker = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    try {
      const r = await loadInbox()
      setAlbums(r.albums)
      setPhotos(r.photos)
      onCount(r.photos.length)
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't load the inbox", true)
      setPhotos((p) => p ?? [])
    }
  }, [notify, onCount])
  useEffect(() => void refresh(), [refresh])

  const album = view.kind === 'album' ? albums.find((a) => a.id === view.id) : undefined
  const shown = useMemo(
    () => (photos ?? []).filter((p) => (view.kind === 'all' ? true : view.kind === 'loose' ? !p.album : p.album === view.id)),
    [photos, view],
  )
  const countIn = (id?: string) => (photos ?? []).filter((p) => (id ? p.album === id : !p.album)).length
  const questions = (photos ?? []).filter((p) => p.question && !p.hint).length

  /** Runs an edit with a status line, then reloads. */
  const run = async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(label)
    try {
      await fn()
      if (done) notify(done)
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Something went wrong', true)
    }
    await refresh()
    setBusy('')
  }

  const upload = (list: FileList | null) => {
    const files = [...(list ?? [])]
    if (!files.length) return
    const into = view.kind === 'album' ? view.id : undefined
    void run('Uploading…', async () => {
      const r = await uploadToInbox(files, into, setBusy)
      const parts = [`Added ${r.added} photo${r.added === 1 ? '' : 's'} to the inbox`]
      if (r.skipped) parts.push(`skipped ${r.skipped} already there or not photos`)
      if (r.failed.length) parts.push(`${r.failed.length} couldn't be read (${r.failed.slice(0, 3).join(', ')})`)
      notify(parts.join(', ') + '.', r.failed.length > 0 && r.added === 0)
    })
  }

  const toggle = (f: string) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(f)) next.delete(f)
      else next.add(f)
      return next
    })
  const endSelect = () => {
    setSelecting(false)
    setSelected(new Set())
    setMoveMenu(false)
    setConfirmDelete('')
  }

  const chip = (active: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition ${active ? 'bg-white text-black' : 'bg-white/[0.08] text-white/80 active:bg-white/15'}`
  const field = 'w-full rounded-[10px] bg-white/[0.07] px-3 py-2.5 text-[15px] outline-none placeholder:text-white/35 focus:bg-white/[0.11] focus:ring-1 focus:ring-accent'

  return (
    <div
      className={`glass pointer-events-auto absolute z-50 flex flex-col overflow-hidden ${isMobile ? 'animate-sheet inset-x-0 bottom-0 max-h-[88dvh] rounded-t-[22px] border-b-0' : 'animate-rise bottom-4 right-4 top-4 w-[440px] rounded-[22px]'}`}
      role="dialog"
      aria-label="Photo inbox"
    >
      {isMobile && <span className="mx-auto mt-2 h-[5px] w-9 shrink-0 rounded-full bg-white/25" />}

      {/* Header */}
      <div className="flex shrink-0 items-center px-4 pb-2 pt-3">
        {selecting ? (
          <button type="button" onClick={endSelect} className="w-20 text-left text-[16px] text-accent">
            Cancel
          </button>
        ) : (
          <button type="button" onClick={onClose} disabled={!!busy && busy.startsWith('Upload')} className="w-20 text-left text-[16px] text-accent disabled:opacity-40">
            Done
          </button>
        )}
        <h2 className="flex-1 text-center text-[16px] font-semibold">{selecting ? `${selected.size} selected` : 'Inbox'}</h2>
        <button
          type="button"
          onClick={() => (selecting ? setSelected(new Set(shown.map((p) => p.file))) : setSelecting(true))}
          disabled={!shown.length}
          className="w-20 text-right text-[16px] text-accent disabled:opacity-40"
        >
          {selecting ? 'All' : 'Select'}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(16px,env(safe-area-inset-bottom))]">
        <p className="px-4 pb-3 text-[12.5px] leading-snug text-white/55">
          Drop photos here without picking a place. Claude puts them on the map every night around 2 AM, or right away when you say <b className="text-white/80">“sort my inbox”</b> in the project chat.
          {questions > 0 && <span className="text-amber-300"> Claude has {questions} question{questions === 1 ? '' : 's'} below.</span>}
        </p>

        {/* Albums */}
        <div className="flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
          <button type="button" className={chip(view.kind === 'all')} onClick={() => setView({ kind: 'all' })}>
            All {photos ? photos.length : ''}
          </button>
          <button type="button" className={chip(view.kind === 'loose')} onClick={() => setView({ kind: 'loose' })}>
            No album {photos ? countIn() : ''}
          </button>
          {albums.map((a) => (
            <button key={a.id} type="button" className={chip(view.kind === 'album' && view.id === a.id)} onClick={() => setView({ kind: 'album', id: a.id })}>
              {a.name} {photos ? countIn(a.id) : ''}
            </button>
          ))}
          <button type="button" className={`${chip(false)} flex items-center gap-1 text-accent`} onClick={() => setNewAlbum('')}>
            <Plus size={14} strokeWidth={2.6} /> Album
          </button>
        </div>

        {newAlbum !== null && (
          <form
            className="mx-4 mb-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const name = newAlbum.trim()
              if (!name) return
              setNewAlbum(null)
              void run('Creating album…', async () => {
                const a = await createAlbum(name)
                setView({ kind: 'album', id: a.id })
              }, `Made the album “${name}”.`)
            }}
          >
            <input autoFocus value={newAlbum} onChange={(e) => setNewAlbum(e.target.value)} placeholder="Album name, e.g. Zion" className={field} />
            <button className="shrink-0 rounded-[10px] bg-accent px-4 text-[15px] font-semibold disabled:opacity-40" disabled={!newAlbum.trim()}>
              Create
            </button>
            <button type="button" onClick={() => setNewAlbum(null)} aria-label="Cancel" className="shrink-0 rounded-[10px] px-2 text-white/60">
              <X size={18} />
            </button>
          </form>
        )}

        {/* Album details */}
        {album && !selecting && (
          <div className="mx-4 mb-3 rounded-[14px] bg-white/[0.05] p-3">
            {editAlbum ? (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  const patch = editAlbum
                  setEditAlbum(null)
                  void run('Saving album…', () => updateAlbum(album.id, patch), 'Album saved.')
                }}
              >
                <input value={editAlbum.name} onChange={(e) => setEditAlbum({ ...editAlbum, name: e.target.value })} className={field} placeholder="Album name" />
                <textarea
                  value={editAlbum.note}
                  onChange={(e) => setEditAlbum({ ...editAlbum, note: e.target.value })}
                  rows={2}
                  className={`${field} resize-none`}
                  placeholder="A note for Claude, e.g. Zion trip Aug 2025, also Springdale and Kanab"
                />
                <div className="flex gap-2">
                  <button className="flex-1 rounded-[10px] bg-accent py-2 text-[15px] font-semibold">Save</button>
                  <button type="button" onClick={() => setEditAlbum(null)} className="flex-1 rounded-[10px] bg-white/[0.08] py-2 text-[15px]">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{album.name}</p>
                    <p className="text-[12.5px] leading-snug text-white/55">{album.note || 'Every place these photos land on gets tagged with this album, so you can filter the map by it.'}</p>
                  </div>
                  <button type="button" onClick={() => setEditAlbum({ name: album.name, note: album.note ?? '' })} className="shrink-0 text-[14px] text-accent">
                    Edit
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDelete !== album.id) return setConfirmDelete(album.id)
                    setConfirmDelete('')
                    setView({ kind: 'all' })
                    void run('Deleting album…', () => deleteAlbum(album.id), 'Album deleted. Its photos are still in the inbox.')
                  }}
                  className="mt-2 text-[13px] text-rose-400"
                >
                  {confirmDelete === album.id ? 'Tap again to delete the album (photos stay)' : 'Delete album'}
                </button>
              </>
            )}
          </div>
        )}

        {/* Add buttons */}
        {!selecting && (
          <div className={`mx-4 mb-3 grid gap-2 ${canPickFolder ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button type="button" disabled={!!busy} onClick={() => picker.current?.click()} className="flex items-center justify-center gap-2 rounded-[12px] bg-accent py-2.5 text-[15px] font-semibold disabled:opacity-50">
              <ImagePlus size={17} /> Add photos
            </button>
            {canPickFolder && <button type="button" disabled={!!busy} onClick={() => folderPicker.current?.click()} className="flex items-center justify-center gap-2 rounded-[12px] bg-white/[0.08] py-2.5 text-[15px] font-medium disabled:opacity-50">
              <FolderPlus size={17} /> Add a folder
            </button>}
          </div>
        )}
        <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => (upload(e.target.files), (e.target.value = ''))} />
        <input
          ref={(el) => {
            folderPicker.current = el
            el?.setAttribute('webkitdirectory', '')
          }}
          type="file"
          multiple
          hidden
          onChange={(e) => (upload(e.target.files), (e.target.value = ''))}
        />

        {busy && (
          <p className="mx-4 mb-3 flex items-center gap-2 rounded-[10px] bg-accent/15 px-3 py-2 text-[13px] text-white/85">
            <Loader2 size={14} className="animate-spin" /> {busy}
          </p>
        )}

        {/* Grid */}
        {photos === null ? (
          <div className="flex justify-center py-10 text-white/50">
            <Loader2 className="animate-spin" />
          </div>
        ) : shown.length === 0 ? (
          <p className="px-4 py-10 text-center text-[14px] text-white/45">{view.kind === 'album' ? 'No photos in this album yet. Photos you add now go straight into it.' : 'The inbox is empty.'}</p>
        ) : (
          <div data-inbox-grid className={`grid gap-[3px] px-[3px] ${isMobile ? 'grid-cols-3' : 'grid-cols-4'}`}>
            {shown.map((p) => {
              const on = selected.has(p.file)
              return (
                <button key={p.file} type="button" onClick={() => (selecting ? toggle(p.file) : setOpen(p))} className="relative aspect-square overflow-hidden bg-white/5">
                  <Thumb photo={p} className={`h-full w-full object-cover transition ${on ? 'scale-[0.88] rounded-md' : ''}`} />
                  <span className="absolute bottom-1 left-1 flex gap-1">
                    {typeof p.lat === 'number' && (
                      <span className="rounded-full bg-black/55 p-[3px]" title="Has location">
                        <MapPin size={10} />
                      </span>
                    )}
                    {p.question && !p.hint && (
                      <span className="rounded-full bg-amber-400 p-[3px] text-black" title="Claude has a question">
                        <MessageCircleQuestion size={10} />
                      </span>
                    )}
                  </span>
                  {view.kind === 'all' && p.album && <span className="absolute right-1 top-1 max-w-[80%] truncate rounded bg-black/55 px-1 text-[9.5px] font-semibold">{albums.find((a) => a.id === p.album)?.name}</span>}
                  {selecting && (
                    <span className={`absolute bottom-1.5 right-1.5 flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 ${on ? 'border-white bg-accent' : 'border-white/80 bg-black/20'}`}>
                      {on && <Check size={13} strokeWidth={3.4} />}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Selection actions */}
      {selecting && (
        <div className="relative shrink-0 border-t border-white/10 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
          {moveMenu && (
            <div className="glass absolute bottom-full left-4 right-4 mb-2 max-h-[40dvh] overflow-y-auto rounded-[14px] py-1">
              {albums.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-white/10"
                  onClick={() => {
                    const files = [...selected]
                    endSelect()
                    void run('Moving…', () => moveToAlbum(files, a.id), `Moved ${files.length} to ${a.name}.`)
                  }}
                >
                  {a.name}
                </button>
              ))}
              <button
                type="button"
                className="block w-full px-4 py-2.5 text-left text-[15px] text-white/70 active:bg-white/10"
                onClick={() => {
                  const files = [...selected]
                  endSelect()
                  void run('Moving…', () => moveToAlbum(files, undefined), `Took ${files.length} out of their album.`)
                }}
              >
                No album
              </button>
              {!albums.length && <p className="px-4 py-2 text-[13px] text-white/50">Make an album first with “+ Album”.</p>}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="button" disabled={!selected.size} onClick={() => setMoveMenu((v) => !v)} className="flex-1 rounded-[12px] bg-white/[0.08] py-2.5 text-[15px] font-medium text-accent disabled:opacity-40">
              Move to album
            </button>
            <button
              type="button"
              disabled={!selected.size}
              onClick={() => {
                if (confirmDelete !== 'photos') return setConfirmDelete('photos')
                const files = [...selected]
                endSelect()
                void run('Removing…', () => deleteFromInbox(files), `Removed ${files.length} photo${files.length === 1 ? '' : 's'}.`)
              }}
              className="flex items-center gap-1.5 rounded-[12px] bg-white/[0.08] px-4 py-2.5 text-[15px] font-medium text-rose-400 disabled:opacity-40"
            >
              <Trash2 size={16} /> {confirmDelete === 'photos' ? 'Tap to confirm' : 'Delete'}
            </button>
          </div>
        </div>
      )}

      {open && <PhotoDetail photo={open} album={albums.find((a) => a.id === open.album)} onClose={() => setOpen(null)} onHint={(h) => run('Saving…', () => setHint(open.file, h), 'Saved. Claude will use it at the next sort.')} />}
    </div>
  )
}

/** Full view of one inbox photo, with its details and Claude's question (if any). */
function PhotoDetail({ photo, album, onClose, onHint }: { photo: InboxPhoto; album?: InboxAlbum; onClose: () => void; onHint: (h: string) => Promise<void> }) {
  const [url, setUrl] = useState('')
  const [hint, setHintText] = useState(photo.hint ?? '')
  useEffect(() => {
    let made = ''
    photoUrl(photo.file)
      .then((u) => setUrl((made = u)))
      .catch(() => {})
    return () => {
      if (made) URL.revokeObjectURL(made)
    }
  }, [photo.file])
  const taken = photo.takenAt ? formatDate(photo.takenAt.slice(0, 10)) : ''
  return (
    <div className="animate-fade-in absolute inset-0 z-10 flex flex-col bg-[rgb(20,20,24)]">
      <div className="flex shrink-0 items-center px-3 pb-2 pt-3">
        <button type="button" onClick={onClose} className="flex items-center text-[16px] text-accent">
          <ChevronLeft size={22} /> Inbox
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(16px,env(safe-area-inset-bottom))]">
        <div className="flex aspect-[4/3] items-center justify-center bg-black">
          {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : photo.thumb ? <img src={photo.thumb} alt="" className="max-h-full max-w-full object-contain blur-[1px]" /> : <Loader2 className="animate-spin text-white/40" />}
        </div>
        <div className="space-y-3 px-4 pt-3">
          <div className="flex flex-wrap gap-1.5 text-[12.5px] text-white/70">
            {taken && <span className="rounded-full bg-white/[0.08] px-2.5 py-1">{taken}</span>}
            <span className="rounded-full bg-white/[0.08] px-2.5 py-1">{typeof photo.lat === 'number' ? `📍 ${photo.lat.toFixed(4)}, ${photo.lng!.toFixed(4)}` : 'No location in the photo'}</span>
            {album && <span className="rounded-full bg-white/[0.08] px-2.5 py-1">Album: {album.name}</span>}
          </div>
          {photo.question && (
            <div className="rounded-[12px] bg-amber-400/15 p-3 text-[14px] leading-snug text-amber-100">
              <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">Claude asks</p>
              {photo.question}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void onHint(hint).then(onClose)
            }}
          >
            <label className="mb-1 block px-1 text-[12px] font-medium text-white/55">{photo.question ? 'Your answer' : 'Tell Claude where this is (optional)'}</label>
            <textarea
              value={hint}
              onChange={(e) => setHintText(e.target.value)}
              rows={2}
              placeholder="e.g. Angels Landing, Zion. Or: skip this one"
              className="w-full resize-none rounded-[10px] bg-white/[0.07] px-3 py-2.5 text-[15px] outline-none placeholder:text-white/35 focus:bg-white/[0.11] focus:ring-1 focus:ring-accent"
            />
            <button disabled={hint === (photo.hint ?? '')} className="mt-2 w-full rounded-[12px] bg-accent py-2.5 text-[15px] font-semibold disabled:opacity-40">
              Save
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
