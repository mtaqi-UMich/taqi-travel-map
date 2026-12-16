/**
 * The photo inbox (admin only).
 *
 * Photos are dropped here without choosing a place. Claude sorts them onto the map later
 * (every night, or when Taqi says "sort my inbox"), following SORTING.md in the repo.
 *
 * Layout in the repo (outside public/, so inbox photos are never on the live site):
 *   inbox/photos/<file>.jpg   the photo, shrunk to at most 2000px
 *   inbox/inbox.json          albums + details for each photo (date and GPS read before shrinking,
 *                              a tiny preview, the album it is in, and any question from Claude)
 * Photos added by the iPhone Shortcut have no entry in inbox.json; that's fine.
 */
import exifr from 'exifr'
import { ADMIN } from '../config'
import { contents, getToken, gh, GitHubError } from './admin'

export const INBOX_DIR = 'inbox/photos'
export const MANIFEST = 'inbox/inbox.json'

export interface InboxItem {
  /** When it was uploaded (ISO time). */
  uploadedAt?: string
  /** The original file name and size, used to skip a photo that is already in the inbox. */
  original?: string
  /** When the photo was taken, from its EXIF data (ISO time, camera's local clock). */
  takenAt?: string
  lat?: number
  lng?: number
  /** Album id, if the photo is in one. */
  album?: string
  /** A ~240px JPEG data URL, so the inbox grid loads quickly. */
  thumb?: string
  /** Claude's question when it couldn't place the photo. */
  question?: string
  /** Taqi's answer or hint, e.g. "This is Angels Landing". Claude reads it on the next run. */
  hint?: string
}

export interface InboxAlbum {
  id: string
  name: string
  /** Optional note for Claude, e.g. "Zion trip, Aug 2025, includes Springdale and Kanab". */
  note?: string
  createdAt?: string
}

export interface InboxManifest {
  albums: InboxAlbum[]
  items: Record<string, InboxItem>
}

export interface InboxPhoto extends InboxItem {
  file: string
  /** git blob sha, used to load photos that have no preview yet. */
  sha: string
}

const API = 'https://api.github.com'
const RAW = 'application/vnd.github.raw'

/** Reads a file's raw bytes from the repo (works for big files too). Returns null if it doesn't exist. */
async function readRaw(path: string, ref: string = ADMIN.branch): Promise<Response | null> {
  const res = await fetch(`${API}${contents(path)}?ref=${ref}`, {
    cache: 'no-store',
    headers: { Accept: RAW, Authorization: `Bearer ${getToken()}`, 'X-GitHub-Api-Version': '2022-11-28' },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new GitHubError(res.status, `GitHub said ${res.status}`)
  return res
}

async function readManifest(ref?: string): Promise<InboxManifest> {
  const res = await readRaw(MANIFEST, ref)
  if (!res) return { albums: [], items: {} }
  const m = (await res.json()) as Partial<InboxManifest>
  return { albums: m.albums ?? [], items: m.items ?? {} }
}

/** Everything in the inbox: the albums and every photo (with its details when known). */
export async function loadInbox(): Promise<{ albums: InboxAlbum[]; photos: InboxPhoto[] }> {
  const [manifest, listing] = await Promise.all([
    readManifest(),
    gh<{ name: string; sha: string; type: string }[]>(`${contents(INBOX_DIR)}?ref=${ADMIN.branch}`).catch((e) => {
      if (e instanceof GitHubError && e.status === 404) return []
      throw e
    }),
  ])
  const photos = listing
    .filter((f) => f.type === 'file' && /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name))
    .map((f) => ({ ...(manifest.items[f.name] ?? {}), file: f.name, sha: f.sha }))
    .sort((a, b) => (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? '') || b.file.localeCompare(a.file))
  return { albums: manifest.albums, photos }
}

/** Loads one inbox photo as a local image URL (for photos without a stored preview, and the big view). */
export async function photoUrl(file: string): Promise<string> {
  const res = await readRaw(`${INBOX_DIR}/${file}`)
  if (!res) throw new Error('Photo not found')
  return URL.createObjectURL(await res.blob())
}

/* ------------------------------------------------------------------ */
/* Committing: every change is one commit (one write, one retry loop). */
/* ------------------------------------------------------------------ */

interface TreeChange {
  path: string
  /** New text content, or a blob sha, or null to delete the file. */
  content?: string
  sha?: string | null
}

/**
 * Reads the latest inbox.json, lets `change` edit it (and list extra file changes), and commits the result.
 * If another edit lands at the same moment, it reads again and retries.
 */
async function commitInbox(message: string, change: (m: InboxManifest) => TreeChange[] | void): Promise<InboxManifest> {
  const ref = `/repos/${ADMIN.repo}/git/refs/heads/${ADMIN.branch}`
  for (let attempt = 0; ; attempt++) {
    const head = await gh<{ object: { sha: string } }>(ref)
    const commit = await gh<{ tree: { sha: string } }>(`/repos/${ADMIN.repo}/git/commits/${head.object.sha}`)
    const manifest = await readManifest(head.object.sha)
    const extra = change(manifest) ?? []
    const tree = await gh<{ sha: string }>(`/repos/${ADMIN.repo}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: commit.tree.sha,
        tree: [
          { path: MANIFEST, mode: '100644', type: 'blob', content: JSON.stringify(manifest, null, 1) + '\n' },
          ...extra.map((c) => (c.content !== undefined ? { path: c.path, mode: '100644', type: 'blob', content: c.content } : { path: c.path, mode: '100644', type: 'blob', sha: c.sha ?? null })),
        ],
      }),
    })
    const next = await gh<{ sha: string }>(`/repos/${ADMIN.repo}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message, tree: tree.sha, parents: [head.object.sha] }),
    })
    try {
      await gh(ref, { method: 'PATCH', body: JSON.stringify({ sha: next.sha }) })
      return manifest
    } catch (e) {
      if (attempt < 3 && e instanceof GitHubError && (e.status === 422 || e.status === 409)) {
        await new Promise((r) => setTimeout(r, 1000 + attempt * 800))
        continue
      }
      throw e
    }
  }
}

/* ------------------------------------------------------------------ */
/* Uploading.                                                           */
/* ------------------------------------------------------------------ */

const isImage = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|avif)$/i.test(f.name)

async function toJpeg(bitmap: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not shrink photo'))), 'image/jpeg', quality))
}

async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(bin)
}

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })

/** "2025:08:12 14:30:00" style dates → "2025-08-12T14:30:00" (kept in the camera's local time). */
function isoLocal(d: unknown): string | undefined {
  if (d instanceof Date && !Number.isNaN(d.getTime())) {
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  }
  return undefined
}

/** Reads date + GPS from the ORIGINAL file, before it's shrunk (shrinking throws EXIF away). */
async function readExif(f: File): Promise<Pick<InboxItem, 'takenAt' | 'lat' | 'lng'>> {
  const out: Pick<InboxItem, 'takenAt' | 'lat' | 'lng'> = {}
  try {
    const tags = await exifr.parse(f, { gps: true, pick: ['DateTimeOriginal', 'CreateDate', 'latitude', 'longitude', 'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef'] })
    const taken = isoLocal(tags?.DateTimeOriginal ?? tags?.CreateDate)
    if (taken) out.takenAt = taken
    if (typeof tags?.latitude === 'number' && typeof tags?.longitude === 'number' && (tags.latitude || tags.longitude)) {
      out.lat = Number(tags.latitude.toFixed(6))
      out.lng = Number(tags.longitude.toFixed(6))
    }
  } catch {
    /* no EXIF, that's fine */
  }
  if (!out.takenAt && f.lastModified) out.takenAt = isoLocal(new Date(f.lastModified))
  return out
}

const stamp = (iso?: string) => (iso ?? new Date().toISOString()).replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const rand = () => Math.random().toString(36).slice(2, 6)

export interface UploadResult {
  added: number
  skipped: number
  failed: string[]
}

/**
 * Uploads photos (or a whole folder) to the inbox, a few at a time so a big folder isn't lost
 * if the page closes halfway. Photos already in the inbox (same name and size) are skipped.
 */
export async function uploadToInbox(files: File[], album: string | undefined, onProgress: (msg: string) => void): Promise<UploadResult> {
  const images = files.filter(isImage)
  const result: UploadResult = { added: 0, skipped: files.length - images.length, failed: [] }
  const known = new Set(Object.values((await readManifest()).items).map((i) => i.original))
  const BATCH = 8
  for (let start = 0; start < images.length; start += BATCH) {
    const batch = images.slice(start, start + BATCH)
    const ready: { name: string; item: InboxItem; sha: string }[] = []
    for (const [j, f] of batch.entries()) {
      const n = start + j + 1
      const original = `${f.name}:${f.size}`
      if (known.has(original)) {
        result.skipped++
        continue
      }
      onProgress(`Preparing photo ${n} of ${images.length}…`)
      try {
        const meta = await readExif(f)
        const bitmap = await createImageBitmap(f, { imageOrientation: 'from-image' })
        const [full, small] = await Promise.all([toJpeg(bitmap, 2000, 0.86), toJpeg(bitmap, 240, 0.7)])
        bitmap.close()
        const blob = await gh<{ sha: string }>(`/repos/${ADMIN.repo}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: await blobToBase64(full), encoding: 'base64' }) })
        const name = `${stamp(meta.takenAt)}-${rand()}.jpg`
        ready.push({ name, sha: blob.sha, item: { ...meta, original, album, uploadedAt: new Date().toISOString(), thumb: await blobToDataUrl(small) } })
        known.add(original)
      } catch {
        result.failed.push(f.name)
      }
    }
    if (!ready.length) continue
    onProgress(`Saving ${Math.min(start + BATCH, images.length)} of ${images.length}…`)
    await commitInbox(`Inbox: add ${ready.length} photo${ready.length === 1 ? '' : 's'}`, (m) => {
      if (album && !m.albums.some((a) => a.id === album)) album = undefined
      for (const r of ready) m.items[r.name] = { ...r.item, album }
      return ready.map((r) => ({ path: `${INBOX_DIR}/${r.name}`, sha: r.sha }))
    })
    result.added += ready.length
  }
  return result
}

/* ------------------------------------------------------------------ */
/* Albums and edits.                                                    */
/* ------------------------------------------------------------------ */

const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'album'

export async function createAlbum(name: string, note?: string): Promise<InboxAlbum> {
  let made: InboxAlbum | undefined
  await commitInbox(`Inbox: new album "${name}"`, (m) => {
    let id = slug(name)
    while (m.albums.some((a) => a.id === id)) id = `${slug(name)}-${rand()}`
    made = { id, name: name.trim(), ...(note?.trim() ? { note: note.trim() } : {}), createdAt: new Date().toISOString() }
    m.albums.push(made)
  })
  return made!
}

export async function updateAlbum(id: string, patch: { name?: string; note?: string }) {
  await commitInbox(`Inbox: update album`, (m) => {
    const a = m.albums.find((x) => x.id === id)
    if (!a) return
    if (patch.name?.trim()) a.name = patch.name.trim()
    if (patch.note !== undefined) {
      if (patch.note.trim()) a.note = patch.note.trim()
      else delete a.note
    }
  })
}

/** Deletes an album. Its photos stay in the inbox, just not in an album any more. */
export async function deleteAlbum(id: string) {
  await commitInbox(`Inbox: delete album`, (m) => {
    m.albums = m.albums.filter((a) => a.id !== id)
    for (const it of Object.values(m.items)) if (it.album === id) delete it.album
  })
}

/** Moves photos into an album (or out of every album with `undefined`). */
export async function moveToAlbum(files: string[], album: string | undefined) {
  await commitInbox(`Inbox: move ${files.length} photo${files.length === 1 ? '' : 's'}`, (m) => {
    for (const f of files) {
      const it = (m.items[f] ??= {})
      if (album) it.album = album
      else delete it.album
    }
  })
}

/** Saves Taqi's hint for a photo (e.g. the answer to Claude's question). */
export async function setHint(file: string, hint: string) {
  await commitInbox(`Inbox: add a hint`, (m) => {
    const it = (m.items[file] ??= {})
    if (hint.trim()) it.hint = hint.trim()
    else delete it.hint
  })
}

/** Removes photos from the inbox for good (they stay in the repo's history). */
export async function deleteFromInbox(files: string[]) {
  await commitInbox(`Inbox: remove ${files.length} photo${files.length === 1 ? '' : 's'}`, (m) => {
    for (const f of files) delete m.items[f]
    return files.map((f) => ({ path: `${INBOX_DIR}/${f}`, sha: null }))
  })
}
