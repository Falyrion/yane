// The names media files have: `<uuid>.<ext>`, a lowercase uuid and a lowercase extension
// of at most 8 letters or digits. Pages refer to their files by these names, and the
// workspace database only takes files named so (see src-tauri/src/media.rs).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const EXT = /^[a-z0-9]{1,8}$/

// Whether `uuid` and `ext` can name a media file.
export function isMediaUuid(uuid: string): boolean {
  return UUID.test(uuid)
}

export function isMediaExt(ext: string): boolean {
  return EXT.test(ext)
}

// The uuid and extension of a media file name, or null for anything else.
export function splitMediaName(name: string): { uuid: string, ext: string } | null {
  const dot = name.indexOf('.')
  if (dot < 0) return null
  const uuid = name.slice(0, dot)
  const ext = name.slice(dot + 1)
  return isMediaUuid(uuid) && isMediaExt(ext) ? { uuid, ext } : null
}
