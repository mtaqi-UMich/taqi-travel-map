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

async function gh<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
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

class GitHubError extends Error {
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

const contents = (path: string) => `/repos/${ADMIN.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`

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

const toBase64Utf8 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
const fromBase64Utf8 = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), (c) => c.charCodeAt(0)))

/** Reads public/data/overrides.json, lets you change it, and commits it back. */
export async function updateOverrides(id: string, change: (o: Override) => Override, message: string) {
  const path = 'public/data/overrides.json'
  let all: Record<string, Override> = {}
  let sha: string | undefined
  try {
    const r = await gh<{ sha: string; content: string }>(`${contents(path)}?ref=${ADMIN.branch}`)
    sha = r.sha
    all = JSON.parse(fromBase64Utf8(r.content) || '{}')
  } catch {
    /* file missing: start fresh */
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
