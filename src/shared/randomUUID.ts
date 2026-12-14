// ------------------------------------------------------------------------------
// crypto.randomUUID for pages where the browser leaves it out.
//
// Browsers only have it on secure pages: https and localhost. The dev server opened from a
// phone (http://192.168.…) is neither, and the app would stop at a white page. Imported
// first in main.ts, as some modules create an id while they load.
// ------------------------------------------------------------------------------

// A random (version 4) UUID, like crypto.randomUUID's. getRandomValues is there on every page.
export function randomUUID(): `${string}-${string}-${string}-${string}-${string}` {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // the version
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // the variant
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

if (!('randomUUID' in crypto)) Object.assign(crypto, { randomUUID })
