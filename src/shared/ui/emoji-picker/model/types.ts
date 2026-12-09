// The slim shape this feature uses. emojibase-data ships far more per entry
// (hexcode, skins, version, etc.); we normalise down to just what the picker needs.

export interface Emoji {
  emoji: string   // the glyph itself, e.g. "😀", this is what gets stored/emitted
  label: string   // human name, e.g. "grinning face"
  tags: string[]  // search keywords, e.g. ["happy", "smile", etc.]
}

export interface EmojiGroup {
  key: number       // emojibase group order (0 = Smileys & Emotion, etc.)
  name: string      // display name, e.g. "Smileys & Emotion"
  emojis: Emoji[]
}
