/**
 * Admin editing without a backend: changes are committed straight to the GitHub repo
 * with a personal access token that only lives in the admin's own browser.
 * Every commit makes Vercel rebuild the site, so edits go live after about a minute.
 */
import { ADMIN } from '../config'
import type { Override } from './types'

const TOKEN_KEY = 'gh-admin-token'
const API = 'https://api.github.com'

export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? ''
export const setToken = (t: string) => (t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY))

export async function gh<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    // GitHub's API lets browsers cache answers for a minute; a stale answer makes a
    // second edit of the same file fail, so always ask fresh.
    cache: 'no-store',
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${getToken()}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })
  if (!res.ok) {
    const msg = await res.text().catch(() => '')
    throw new GitHubError(res.status, `GitHub said ${res.status}: ${msg.slice(0, 160)}`)
  }
  return (res.status === 204 ? null : await res.json()) as T
}

export class GitHubError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Runs a write, retrying once on a 409 (another edit landed at the same moment). */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof GitHubError && e.status === 409) {
      await new Promise((r) => setTimeout(r, 1200))
      return fn()
    }
    throw e
  }
}

export const contents = (path: string) => `/repos/${ADMIN.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`

/** Checks the token can write to the repo. */
export async function verifyToken(): Promise<boolean> {
  try {
    const r = await gh<{ permissions?: { push?: boolean } }>(`/repos/${ADMIN.repo}`)
    return !!r.permissions?.push
  } catch {
    return false
  }
}

async function getSha(path: string): Promise<string | undefined> {
  try {
    const r = await gh<{ sha: string }>(`${contents(path)}?ref=${ADMIN.branch}`)
    return r.sha
  } catch {
    return undefined
  }
}

async function putFile(path: string, base64: string, message: string) {
  await withRetry(async () => {
    const sha = await getSha(path)
    await gh(contents(path), { method: 'PUT', body: JSON.stringify({ message, content: base64, branch: ADMIN.branch, ...(sha ? { sha } : {}) }) })
  })
}

export const toBase64Utf8 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
export const fromBase64Utf8 = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), (c) => c.charCodeAt(0)))

/** Reads public/data/overrides.json, lets you change it, and commits it back. */
export async function updateOverrides(id: string, change: (o: Override) => Override, message: string) {
  const path = 'public/data/overrides.json'
  let all: Record<string, Override> = {}
  let sha: string | undefined
  try {
    const r = await gh<{ sha: string; content: string }>(`${contents(path)}?ref=${ADMIN.branch}`)
    sha = r.sha
    all = JSON.parse(fromBase64Utf8(r.content) || '{}')
  } catch (e) {
    // Only a missing file means "start fresh"; any other failure must not wipe existing edits.
    if (!(e instanceof GitHubError && e.status === 404)) throw e
  }
  const next = change({ ...(all[id] ?? {}) })
  for (const k of Object.keys(next) as (keyof Override)[]) if (next[k] === '' || next[k] === undefined) delete next[k]
  if (Object.keys(next).length) all[id] = next
  else delete all[id]
  const body = JSON.stringify(all, null, 2) + '\n'
  await gh(contents(path), { method: 'PUT', body: JSON.stringify({ message, content: toBase64Utf8(body), branch: ADMIN.branch, ...(sha ? { sha } : {}) }) })
}

/** Shrinks a photo in the browser (max 2000px, JPEG) before uploading it. */
async function resize(file: File): Promise<{ base64: string; blobUrl: string }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.86))
  const buf = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return { base64: btoa(bin), blobUrl: URL.createObjectURL(blob) }
}

/** Uploads photos to public/photos/<id>/ and returns their site paths (plus local previews). */
export async function uploadPhotos(id: string, files: File[]): Promise<{ path: string; preview: string }[]> {
  const out: { path: string; preview: string }[] = []
  for (const [i, f] of files.entries()) {
    const { base64, blobUrl } = await resize(f)
    const name = `upload-${Date.now()}-${i + 1}.jpg`
    await putFile(`public/photos/${id}/${name}`, base64, `Add photo to ${id}`)
    out.push({ path: `/photos/${id}/${name}`, preview: blobUrl })
  }
  return out
}

/**
 * Deletes a photo file from the repo. `url` is the site path, e.g. /photos/P020/2.jpg
 * A photo that is already gone counts as removed, so tapping the bin twice is harmless.
 */
export async function deletePhoto(url: string, placeName: string) {
  const path = `public${url.split('?')[0]}`
  await withRetry(async () => {
    const sha = await getSha(path)
    if (!sha) return
    try {
      await gh(contents(path), { method: 'DELETE', body: JSON.stringify({ message: `Remove photo from ${placeName}`, sha, branch: ADMIN.branch }) })
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return
      throw e
    }
  })
}

/* ------------------------------------------------------------------ */
/* Adding a brand-new place (from the search-and-add tool).            */
/* ------------------------------------------------------------------ */

/** A short id for a place added on the site, e.g. "A1K9ZQ3F". It never clashes with the P001… ids. */
export const newPlaceId = () => 'A' + Date.now().toString(36).toUpperCase()

/**
 * Saves a new place and its photos as ONE commit (so the site rebuilds once, not once per photo).
 * The place's details go into public/data/overrides.json and its photos into public/photos/<id>/.
 * `onProgress` is called with a short status line while it works.
 */
export async function addPlace(id: string, data: Override, files: File[], onProgress: (msg: string) => void): Promise<{ path: string; preview: string }[]> {
  // 1. Shrink and upload each photo as a blob (nothing is visible on the site until the commit lands).
  const blobs: { path: string; sha: string }[] = []
  const photos: { path: string; preview: string }[] = []
  for (const [i, f] of files.entries()) {
    onProgress(`Uploading photo ${i + 1} of ${files.length}…`)
    const { base64, blobUrl } = await resize(f)
    const blob = await gh<{ sha: string }>(`/repos/${ADMIN.repo}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: base64, encoding: 'base64' }) })
    const name = `${i + 1}.jpg`
    blobs.push({ path: `public/photos/${id}/${name}`, sha: blob.sha })
    photos.push({ path: `/photos/${id}/${name}`, preview: blobUrl })
  }

  // 2. Add the place to overrides.json and commit everything together. If another edit lands
  //    at the same moment GitHub refuses the ref update, so read the latest state and try again.
  onProgress('Saving the place…')
  const ref = `/repos/${ADMIN.repo}/git/refs/heads/${ADMIN.branch}`
  for (let attempt = 0; ; attempt++) {
    const head = await gh<{ object: { sha: string } }>(ref)
    const commit = await gh<{ tree: { sha: string } }>(`/repos/${ADMIN.repo}/git/commits/${head.object.sha}`)
    let all: Record<string, Override> = {}
    try {
      const r = await gh<{ content: string }>(`${contents('public/data/overrides.json')}?ref=${head.object.sha}`)
      all = JSON.parse(fromBase64Utf8(r.content) || '{}')
    } catch (e) {
      // Only a missing file means "start fresh"; any other failure must not wipe existing edits.
      if (!(e instanceof GitHubError && e.status === 404)) throw e
    }
    all[id] = data
    const tree = await gh<{ sha: string }>(`/repos/${ADMIN.repo}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: commit.tree.sha,
        tree: [
          { path: 'public/data/overrides.json', mode: '100644', type: 'blob', content: JSON.stringify(all, null, 2) + '\n' },
          ...blobs.map((b) => ({ path: b.path, mode: '100644', type: 'blob', sha: b.sha })),
        ],
      }),
    })
    const label = [data.place, data.country].filter(Boolean).join(', ')
    const next = await gh<{ sha: string }>(`/repos/${ADMIN.repo}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message: `Add ${label}${files.length ? ` with ${files.length} photo${files.length === 1 ? '' : 's'}` : ''}`, tree: tree.sha, parents: [head.object.sha] }),
    })
    try {
      await gh(ref, { method: 'PATCH', body: JSON.stringify({ sha: next.sha }) })
      return photos
    } catch (e) {
      if (attempt < 2 && e instanceof GitHubError && (e.status === 422 || e.status === 409)) {
        await new Promise((r) => setTimeout(r, 1200))
        continue
      }
      throw e
    }
  }
}
