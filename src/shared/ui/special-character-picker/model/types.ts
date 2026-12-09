// The shape the picker renders. Authoring in characters.json is looser (label
// and tags are optional there, see the Raw types in the composable); this is
// the normalised form after defaults are filled in.

export interface SpecialCharacter {
  char: string    // the glyph to insert, e.g. "→", this is what gets emitted
  label: string   // human name, e.g. "rightwards arrow" (tooltip + search)
  tags: string[]  // extra search keywords, e.g. ["arrow", "right"]
}

export interface SpecialCharacterGroup {
  id: string                      // e.g. "arrows"; its name is translated as shared.specialPicker.groups.<id>
  name: string                    // display name in English, e.g. "Arrows", for a group without a translation
  characters: SpecialCharacter[]
}
