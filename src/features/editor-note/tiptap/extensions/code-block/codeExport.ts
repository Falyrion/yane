// -----------------------------------------------------------------------------
// Code block export: the file name a block's code is suggested under, its file
// type, and the exact text written.
//
// The export goes through a Save dialog, which opens with `code_export.<ext>`
// filled in, the extension following the block's language, so the file can be
// used as-is elsewhere. The user may still rename it there; their choice wins.
//
// Two languages are found by their tools under a fixed name rather than by an
// extension (`docker build` looks for `Dockerfile`, `make` for `Makefile`), so
// those are suggested under that name instead.
// -----------------------------------------------------------------------------

const BASE_NAME = 'code_export'

// The fallback for no language, an unknown one, or one without a file type of
// its own (spreadsheet formulas, a shell session transcript).
const PLAIN_TEXT = '.txt'

// Language (or alias) → the file name's extension, or a whole fixed file name.
// Keys cover the picker's values (see CODE_BLOCK_LANGUAGES) plus common aliases,
// since a fence typed as ```ts stores `ts`, not `typescript`.
const FILE_TYPES: Record<string, { ext: string } | { name: string }> = {
  // Fixed names, picked up by their tools without any flags.
  dockerfile: { name: 'Dockerfile' },
  docker: { name: 'Dockerfile' },
  makefile: { name: 'Makefile' },
  make: { name: 'Makefile' },
  mk: { name: 'Makefile' },
  mak: { name: 'Makefile' },

  armasm: { ext: '.s' },
  arm: { ext: '.s' },
  bash: { ext: '.sh' },
  sh: { ext: '.sh' },
  zsh: { ext: '.sh' },
  basic: { ext: '.bas' },
  c: { ext: '.c' },
  h: { ext: '.h' },
  csharp: { ext: '.cs' },
  cs: { ext: '.cs' },
  cpp: { ext: '.cpp' },
  cc: { ext: '.cpp' },
  cxx: { ext: '.cpp' },
  hpp: { ext: '.hpp' },
  css: { ext: '.css' },
  dart: { ext: '.dart' },
  excel: { ext: PLAIN_TEXT },
  xls: { ext: PLAIN_TEXT },
  xlsx: { ext: PLAIN_TEXT },
  fsharp: { ext: '.fs' },
  fs: { ext: '.fs' },
  fortran: { ext: '.f90' },
  f90: { ext: '.f90' },
  f95: { ext: '.f90' },
  go: { ext: '.go' },
  golang: { ext: '.go' },
  gradle: { ext: '.gradle' },
  graphql: { ext: '.graphql' },
  gql: { ext: '.graphql' },
  groovy: { ext: '.groovy' },
  haskell: { ext: '.hs' },
  hs: { ext: '.hs' },
  html: { ext: '.html' },
  xhtml: { ext: '.xhtml' },
  xml: { ext: '.xml' },
  svg: { ext: '.svg' },
  plist: { ext: '.plist' },
  java: { ext: '.java' },
  jsp: { ext: '.jsp' },
  javascript: { ext: '.js' },
  js: { ext: '.js' },
  mjs: { ext: '.mjs' },
  cjs: { ext: '.cjs' },
  jsx: { ext: '.jsx' },
  json: { ext: '.json' },
  julia: { ext: '.jl' },
  jl: { ext: '.jl' },
  kotlin: { ext: '.kt' },
  kt: { ext: '.kt' },
  kts: { ext: '.kts' },
  latex: { ext: '.tex' },
  tex: { ext: '.tex' },
  lua: { ext: '.lua' },
  markdown: { ext: '.md' },
  md: { ext: '.md' },
  mkdown: { ext: '.md' },
  mkd: { ext: '.md' },
  matlab: { ext: '.m' },
  objectivec: { ext: '.m' },
  objc: { ext: '.m' },
  mm: { ext: '.mm' },
  perl: { ext: '.pl' },
  pl: { ext: '.pl' },
  pm: { ext: '.pm' },
  pgsql: { ext: '.sql' },
  postgres: { ext: '.sql' },
  postgresql: { ext: '.sql' },
  php: { ext: '.php' },
  powershell: { ext: '.ps1' },
  pwsh: { ext: '.ps1' },
  ps: { ext: '.ps1' },
  ps1: { ext: '.ps1' },
  python: { ext: '.py' },
  py: { ext: '.py' },
  gyp: { ext: '.py' },
  r: { ext: '.R' },
  ruby: { ext: '.rb' },
  rb: { ext: '.rb' },
  rust: { ext: '.rs' },
  rs: { ext: '.rs' },
  scala: { ext: '.scala' },
  scss: { ext: '.scss' },
  // highlight.js's "shell" is a console session (prompts and output), not a
  // script: Bash covers scripts.
  shell: { ext: PLAIN_TEXT },
  console: { ext: PLAIN_TEXT },
  shellsession: { ext: PLAIN_TEXT },
  sql: { ext: '.sql' },
  swift: { ext: '.swift' },
  typescript: { ext: '.ts' },
  ts: { ext: '.ts' },
  tsx: { ext: '.tsx' },
  mts: { ext: '.mts' },
  cts: { ext: '.cts' },
  vim: { ext: '.vim' },
  wasm: { ext: '.wat' },
  wat: { ext: '.wat' },
  x86asm: { ext: '.asm' },
  asm: { ext: '.asm' },
  yaml: { ext: '.yaml' },
  yml: { ext: '.yaml' },
}

function fileType(language: string | null | undefined) {
  return (language ? FILE_TYPES[language.toLowerCase()] : undefined) ?? { ext: PLAIN_TEXT }
}

// The file name suggested for a block with this language.
export function codeExportFileName(language: string | null | undefined): string {
  const type = fileType(language)
  return 'name' in type ? type.name : BASE_NAME + type.ext
}

// The extension (without the dot) the Save dialog filters on, or null for the
// fixed-name languages, which have none. Given a filter, the dialog appends the
// extension when the user deletes it from the name (Windows and macOS).
export function codeExportExtension(language: string | null | undefined): string | null {
  const type = fileType(language)
  return 'ext' in type ? type.ext.slice(1) : null
}

// The text written to the file: the code with a final newline (which most tools
// and linters expect). Windows PowerShell 5.1 reads a script without a BOM in the
// system code page, garbling any non-ASCII text, so PowerShell gets a UTF-8 BOM.
export function codeExportText(language: string | null | undefined, code: string): string {
  const text = code.endsWith('\n') ? code : `${code}\n`
  return codeExportExtension(language) === 'ps1' ? `﻿${text}` : text
}
