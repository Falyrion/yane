// The words in a text the way search compares them: by their beginning, whatever their case
// and accents. Follows the full-text index of the desktop app (src-tauri/src/search.rs)
// closely enough to find in a page what the index found it by.

export interface Word {
  start: number
  end: number
  // Without case and accents.
  folded: string
}

export function wordsOf(text: string): Word[] {
  return [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    folded: match[0].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(),
  }))
}

// The different words in what was typed, to look for with findWords.
export function typedWords(typed: string): string[] {
  return [...new Set(wordsOf(typed).map((word) => word.folded))]
}

export interface FoundWords {
  // Every word that starts with one of the wanted ones.
  words: Word[]
  // How many of the wanted ones there are any of.
  count: number
}

export function findWords(text: string, wanted: string[]): FoundWords {
  const words = wordsOf(text).filter((word) => wanted.some((start) => word.folded.startsWith(start)))
  return { words, count: wanted.filter((start) => words.some((word) => word.folded.startsWith(start))).length }
}
