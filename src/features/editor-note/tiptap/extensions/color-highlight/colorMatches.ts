// -----------------------------------------------------------------------
// Finding colour codes in text
//
// A colour code is `#` followed by 3, 4, 6 or 8 hex characters (#rgb, #rgba,
// #rrggbb, #rrggbbaa), ending at a word boundary, in any letter case. Words made
// only of the letters a–f count too (#add, #cafe, #decade): that's accepted, the
// swatch just shows that colour. Five or seven characters, or a longer run of hex
// characters, is no match.
// -----------------------------------------------------------------------

const COLOR_CODE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi

export interface ColorMatch {
  from: number   // offset of the `#` in the text
  to: number     // offset just past the code
  color: string  // the code as typed, e.g. "#A975FF"
}

export function findColorCodes(text: string): ColorMatch[] {
  const matches: ColorMatch[] = []
  for (const match of text.matchAll(COLOR_CODE)) {
    const from = match.index ?? 0
    matches.push({ from, to: from + match[0].length, color: match[0] })
  }
  return matches
}
