import { REPOSITORY_URL } from '@/shared/repository'

// ------------------------------------------------------------------------------
// The newest release on GitHub, and how it compares to this version of the app
// ------------------------------------------------------------------------------

// The page of the newest release. GitHub redirects it to that release, so the app
// never opens an address it got from a response.
export const LATEST_RELEASE_URL = `${REPOSITORY_URL}/releases/latest`

// The same release from GitHub's API. Drafts and prereleases aren't included, and
// it's a 404 while there's no release, or while the repository is private.
const LATEST_RELEASE_API_URL = `${REPOSITORY_URL.replace('https://github.com/', 'https://api.github.com/repos/')}/releases/latest`

// How long GitHub may take to answer.
const TIMEOUT_MS = 8000

// What a check found. `failed` covers everything that kept it from finding out: no
// connection, GitHub not reachable, no release, or a tag that isn't a version.
export type UpdateResult =
  | { kind: 'available'; version: string }
  | { kind: 'current' }
  | { kind: 'failed' }

type Version = [number, number, number]

// Reads "26.12.1" or a tag like "v26.12.1". Null for anything else.
export function parseVersion(text: string): Version | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(text.trim())
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

// Compared number by number: as text, "26.9.0" would come after "26.12.0".
export function isNewer(candidate: Version, current: Version): boolean {
  for (let i = 0; i < candidate.length; i++) {
    if (candidate[i] !== current[i]) return candidate[i] > current[i]
  }
  return false
}

// Asks GitHub for the newest release and compares it to `currentVersion`. Never
// throws. The request carries nothing about the user or their notes.
export async function checkLatestRelease(currentVersion: string): Promise<UpdateResult> {
  try {
    const response = await fetch(LATEST_RELEASE_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) return { kind: 'failed' }

    const release: unknown = await response.json()
    const tag = (release as { tag_name?: unknown } | null)?.tag_name
    const latest = typeof tag === 'string' ? parseVersion(tag) : null
    const current = parseVersion(currentVersion)
    if (!latest || !current) return { kind: 'failed' }

    return isNewer(latest, current) ? { kind: 'available', version: latest.join('.') } : { kind: 'current' }
  } catch {
    // Offline, timed out, or not JSON.
    return { kind: 'failed' }
  }
}
