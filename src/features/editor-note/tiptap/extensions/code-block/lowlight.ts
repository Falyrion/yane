/**
 * A lowlight instance carrying highlighting for languages. For more info
 * about lowlight see https://github.com/wooorm/lowlight.
 *
 * This instance contains a curated set of languages. A list of all
 * available languages in lowlight can be found at
 * https://github.com/highlightjs/highlight.js/blob/main/SUPPORTED_LANGUAGES.md
 *
 * Each highlight.js grammar also brings its own aliases (e.g.
 * `xml` covers `html`, `javascript` covers `js`), so those work too.
 */

import { createLowlight } from 'lowlight'
import armasm from 'highlight.js/lib/languages/armasm'
import bash from 'highlight.js/lib/languages/bash'
import basic from 'highlight.js/lib/languages/basic'
import c from 'highlight.js/lib/languages/c'
import csharp from 'highlight.js/lib/languages/csharp'
import cpp from 'highlight.js/lib/languages/cpp'
// import cobol from 'highlight.js/lib/languages/cobol'  // Requires extra library
import css from 'highlight.js/lib/languages/css'
import dart from 'highlight.js/lib/languages/dart'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import excel from 'highlight.js/lib/languages/excel'
import fsharp from 'highlight.js/lib/languages/fsharp'
import fortran from 'highlight.js/lib/languages/fortran'
import go from 'highlight.js/lib/languages/go'
import gradle from 'highlight.js/lib/languages/gradle'
import graphql from 'highlight.js/lib/languages/graphql'
import groovy from 'highlight.js/lib/languages/groovy'
import haskell from 'highlight.js/lib/languages/haskell'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import julia from 'highlight.js/lib/languages/julia'
import kotlin from 'highlight.js/lib/languages/kotlin'
import latex from 'highlight.js/lib/languages/latex'
import lua from 'highlight.js/lib/languages/lua'
import makefile from 'highlight.js/lib/languages/makefile'
import markdown from 'highlight.js/lib/languages/markdown'
import matlab from 'highlight.js/lib/languages/matlab'
import objectivec from 'highlight.js/lib/languages/objectivec'
import perl from 'highlight.js/lib/languages/perl'
import pgsql from 'highlight.js/lib/languages/pgsql'
import php from 'highlight.js/lib/languages/php'
import powershell from 'highlight.js/lib/languages/powershell'
import python from 'highlight.js/lib/languages/python'
import r from 'highlight.js/lib/languages/r'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scala from 'highlight.js/lib/languages/scala'
import scss from 'highlight.js/lib/languages/scss'
import shell from 'highlight.js/lib/languages/shell'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import vim from 'highlight.js/lib/languages/vim'
import wasm from 'highlight.js/lib/languages/wasm'
import x86asm from 'highlight.js/lib/languages/x86asm'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

export const lowlight = {
  ...createLowlight(),

  // The TipTap plugin calls this for a block without a language (plain text) or
  // with an unknown one, to guess the language from the code. We never want a
  // guess, so the text is returned as it is, without any highlighting.
  highlightAuto: (value: string) => ({
    type: 'root' as const,
    children: [{ type: 'text' as const, value }],
  }),
}

lowlight.register({
  armasm,
  bash,
  basic,
  c,
  csharp,
  cpp,
  // cobol,
  css,
  dart,
  dockerfile,
  excel,
  fsharp,
  fortran,
  go,
  gradle,
  graphql,
  groovy,
  haskell,
  java,
  javascript,
  json,
  julia,
  kotlin,
  latex,
  lua,
  makefile,
  markdown,
  matlab,
  objectivec,
  perl,
  pgsql,
  php,
  powershell,
  python,
  r,
  ruby,
  rust,
  scala,
  scss,
  shell,
  sql,
  swift,
  typescript,
  vim,
  wasm,
  x86asm,
  xml,
  yaml,
})

export interface CodeBlockLanguage {
  /** The value stored on the node's `language` attribute (a highlight.js id). */
  value: string
  /** Human-readable label shown in the picker. */
  label: string
}

/**
 * The languages offered in the code block's picker, in display order. `value`
 * must match a grammar registered above; the leading "Plain text" entry maps
 * to no language (null attribute), i.e. highlighting off.
 */
export const CODE_BLOCK_LANGUAGES: CodeBlockLanguage[] = [
  { value: 'armasm', label: 'ARM Assembler' },
  { value: 'bash', label: 'Bash' },
  { value: 'basic', label: 'BASIC' },
  { value: 'c', label: 'C' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  // { value: 'cobol', label: 'COBOL' },
  { value: 'css', label: 'CSS' },
  { value: 'dart', label: 'Dart' },
  { value: 'dockerfile', label: 'Docker' },
  { value: 'excel', label: 'Excel' },
  { value: 'fsharp', label: 'F#' },
  { value: 'fortran', label: 'Fortran' },
  { value: 'go', label: 'Go' },
  { value: 'gradle', label: 'Gradle' },
  { value: 'graphql', label: 'GraphQL' },
  { value: 'groovy', label: 'Groovy' },
  { value: 'haskell', label: 'Haskell' },
  // `html` is an alias of the xml grammar: same highlighting, but a value of its
  // own, so HTML and XML blocks stay apart (picker label, export file type).
  { value: 'html', label: 'HTML' },
  { value: 'java', label: 'Java' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'json', label: 'JSON' },
  { value: 'julia', label: 'Julia' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'latex', label: 'LaTeX' },
  { value: 'lua', label: 'Lua' },
  { value: 'makefile', label: 'Makefile' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'matlab', label: 'Matlab' },
  { value: 'objectivec', label: 'Objective-C' },
  { value: 'perl', label: 'Perl' },
  { value: 'pgsql', label: 'Postgres-SQL' },
  { value: 'php', label: 'PHP' },
  { value: 'null', label: 'Plain Text' },
  { value: 'powershell', label: 'Powershell' },
  { value: 'python', label: 'Python' },
  { value: 'r', label: 'R' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'rust', label: 'Rust' },
  { value: 'scala', label: 'Scala' },
  { value: 'scss', label: 'SCSS' },
  { value: 'shell', label: 'Shell' },
  { value: 'sql', label: 'SQL' },
  { value: 'swift', label: 'Swift' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'vim', label: 'Vim Script' },
  { value: 'wasm', label: 'WebAssembly' },
  { value: 'x86asm', label: 'x86 Assembly' },
  { value: 'xml', label: 'XML' },
  { value: 'yaml', label: 'YAML' },
]
