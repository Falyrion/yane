// Builds docs/themes/token_reference.md from base.css, so the list of tokens a theme can
// set never falls behind the real one. tokenReference.test.ts compares the file with what
// this builds; after changing base.css, `npx vitest run -u` writes it again.
//
// base.css is read as it is laid out:
//   /* ====== Title ====== */      a section (## Title)
//   /* ------ Title: text ------ */ a part of a section (### Title, then the text)
//   /* Title: text */              a group of tokens (### or ####, under a part)
//   --token: value;  /* note */    a row: the token, its default and the note

interface Token {
  name: string
  value: string
  note: string
}

// The tokens a stylesheet declares, in order: `--name: value`. Internal `--_` variables
// are left out.
export function declaredTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>()
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const match of withoutComments.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;}]+)/g)) {
    if (!match[1].startsWith('--_')) tokens.set(match[1], match[2].trim())
  }
  return tokens
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
const cell = (text: string) => text.replace(/\|/g, '\\|')
// Ends a description with a period, unless it already ends with one.
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

// "Menu: context menus, dropdowns" → a title and a description. A colon inside
// parentheses doesn't split.
function titleAndText(comment: string): { title: string; text: string } {
  const colon = comment.indexOf(': ')
  if (colon === -1 || comment.slice(0, colon).includes('(')) return { title: comment, text: '' }
  return { title: comment.slice(0, colon), text: capitalize(comment.slice(colon + 2)) }
}

export function buildTokenReference(baseCss: string): string {
  // The :root block only: what follows it (the reduced-motion rule) changes values, not the list.
  const start = baseCss.indexOf(':root')
  const body = baseCss.slice(start, baseCss.indexOf('\n}', start))
  const out: string[] = []
  const contents: string[] = []
  let rows: Token[] = []
  let inPart = false // under a /* --- */ heading of the current section
  let count = 0

  const flush = () => {
    if (!rows.length) return
    out.push('| Token | Default | Used for |', '|---|---|---|')
    for (const row of rows) out.push(`| \`${row.name}\` | \`${cell(row.value)}\` | ${cell(row.note)} |`)
    out.push('')
    rows = []
  }

  const pattern = /\/\*([\s\S]*?)\*\/|(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);[ \t]*(?:\/\*([\s\S]*?)\*\/)?/g
  for (const match of body.matchAll(pattern)) {
    if (match[2]) {
      if (match[2].startsWith('--_')) continue
      rows.push({ name: match[2], value: oneLine(match[3]), note: oneLine(match[4] ?? '') })
      count++
      continue
    }

    flush()
    const comment = match[1]
    const text = oneLine(comment.replace(/[=-]{5,}/g, ''))
    if (/={5,}/.test(comment)) {
      out.push(`## ${text}`, '')
      contents.push(`- [${text}](#${text.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-')})`)
      inPart = false
    } else if (/-{5,}/.test(comment)) {
      const { title, text: description } = titleAndText(text)
      out.push(`### ${title}`, '')
      if (description) out.push(sentence(description), '')
      inPart = true
    } else {
      const { title, text: description } = titleAndText(text)
      out.push(`${inPart ? '####' : '###'} ${title}`, '')
      if (description) out.push(sentence(description), '')
    }
  }
  flush()

  return [
    '# Theme token reference',
    '',
    '<!-- Generated from src/shared/styles/themes/base.css by',
    '     src/features/settings/themes/tokenReference.test.ts. Don\'t edit it by hand: change',
    '     base.css and run `npx vitest run -u`. -->',
    '',
    `Every token a theme can set: ${count} of them, with the value the Dark theme gives them`,
    '(`src/shared/styles/themes/base.css`). How to make a theme is in [README.md](./README.md).',
    '',
    '- **Base tokens** (`--color-*`, `--font-family-*`, `--shadow-*`) are the theme\'s palette. Every',
    '  other token defaults to one of them, so a simple theme only sets these.',
    '- **The other tokens** are for one part of the app. A default like `var(--color-accent)` means',
    '  the token follows that one until a theme sets it itself.',
    '- `color-mix(in srgb, var(--color-tint) 8%, transparent)` is a faint tint of `--color-tint`',
    '  (white in a dark theme, black in a light one).',
    '- A default that is a fixed color (not a `var()`) was made for a dark theme. A light theme',
    '  has to set those itself.',
    '',
    '# Table of contents',
    '',
    ...contents,
    '',
    ...out,
  ].join('\n').replace(/\n+$/, '\n')
}
