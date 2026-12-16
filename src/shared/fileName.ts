// -----------------------------------------------------------------------------
// Safe file names
//
// Turns a title someone typed into a name every platform accepts for a file or a
// folder. Windows is the strictest, so its rules are the ones followed.
// -----------------------------------------------------------------------------

// Characters no file name may hold on Windows (the strictest of the platforms).
const INVALID_FILE_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g
// Names Windows reserves, with or without an extension.
const RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i
// Long enough for any title someone would type; well within path limits.
const MAX_NAME_LENGTH = 120

// `title` made safe as a file or folder name, without an extension. `fallback` is used
// when nothing of the title is left.
export function safeFileName(title: string, fallback: string): string {
  let name = title.replace(INVALID_FILE_CHARS, ' ').replace(/\s+/g, ' ').trim()
  // Count characters, not UTF-16 units, so an emoji is never cut in half.
  const chars = Array.from(name)
  if (chars.length > MAX_NAME_LENGTH) name = chars.slice(0, MAX_NAME_LENGTH).join('').trim()
  // Windows drops trailing dots and spaces from a name.
  name = name.replace(/[. ]+$/, '')
  if (!name) name = fallback
  if (RESERVED_NAME.test(name)) name = `_${name}`
  return name
}
