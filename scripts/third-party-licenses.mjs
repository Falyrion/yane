// Writes THIRD-PARTY-LICENSES.txt: every library that ends up in the built app, with the
// license text that has to be shipped with it. Run `npm run licenses` after adding,
// removing or updating a dependency (npm or cargo), or after copying code or icons from
// somewhere else into the source (add those to MANUAL below).
//
// What counts as shipped:
//  - npm: the production dependencies (`npm ls --omit=dev`), the code Vite bundles into
//    the frontend. devDependencies (Vite, vitest, eslint, ...) only run on the developer's
//    machine.
//  - Rust: the crates linked into the app on Windows, macOS and Linux, following normal
//    dependencies only. Build dependencies and proc macros run while compiling and are not
//    part of the binary, so they're left out.
//  - MANUAL: code copied into the source by hand, the Rust standard library, and what
//    Tauri puts into the installers.
//
// A package offered under a choice of licenses ("MIT OR Apache-2.0") is used under the
// first one in PREFERENCE, and only that text is included. Texts come from the package's
// own license files. When a package ships none, the standard text from
// scripts/license-texts/ is used (with the package's authors as copyright holders where
// the license names them), and the script lists those packages so they can be checked.
//
// The output only changes when the dependencies do, so it can be committed and diffed.

import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = path.join(ROOT, 'THIRD-PARTY-LICENSES.txt')
const STANDARD_TEXTS = path.join(ROOT, 'scripts', 'license-texts')
const MAX_BUFFER = 512 * 1024 * 1024

// The platforms the app is built for. A crate used on any of them is listed.
const TARGETS = [
  'x86_64-pc-windows-msvc',
  'aarch64-pc-windows-msvc',
  'x86_64-apple-darwin',
  'aarch64-apple-darwin',
  'x86_64-unknown-linux-gnu',
  'aarch64-unknown-linux-gnu',
]

// Which license to use when a package lets us choose. MIT first: it's the most common,
// short, and asks for nothing beyond its own text.
const PREFERENCE = [
  'MIT', 'MIT-0', '0BSD', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Zlib', 'BSL-1.0',
  'Apache-2.0', 'Unicode-3.0', 'Unicode-DFS-2016', 'MPL-2.0', 'OFL-1.1', 'CC-BY-4.0', 'Unlicense',
]

// How a license's own file is named in packages that ship one file per license
// (LICENSE-MIT, LICENSE-APACHE, ...).
const FILE_KEYWORD = {
  'MIT': /mit/i,
  'MIT-0': /mit/i,
  'Apache-2.0': /apache/i,
  'BSD-2-Clause': /bsd/i,
  'BSD-3-Clause': /bsd/i,
  '0BSD': /bsd/i,
  'ISC': /isc/i,
  'Zlib': /zlib/i,
  'BSL-1.0': /boost|bsl/i,
  'Unicode-3.0': /unicode/i,
  'Unicode-DFS-2016': /unicode/i,
  'MPL-2.0': /mpl/i,
  'OFL-1.1': /ofl/i,
  'Unlicense': /unlicense/i,
}
const LICENSE_FILE = /^(licen[sc]e|copying|unlicense)/i
const GENERIC_LICENSE_FILE = /^(licen[sc]e|copying)(\.(md|txt|markdown|rst))?$/i
const NOTICE_FILE = /^notice/i

// Code that isn't a dependency but is part of the app.
const MANUAL = [
  {
    name: 'Material Symbols',
    kind: 'copied into the source',
    note: 'Icon paths used throughout the interface.',
    source: 'https://github.com/google/material-design-icons',
    license: 'Apache-2.0',
    holders: 'Google LLC',
  },
  {
    name: 'Font Awesome Free',
    kind: 'copied into the source',
    note: 'The file icon of the note editor\'s PDF block.',
    source: 'https://fontawesome.com',
    license: 'CC-BY-4.0',
    text: [
      'Font Awesome Free by @fonticons - https://fontawesome.com',
      'Copyright (c) Fonticons, Inc.',
      '',
      'The icon is used under the Creative Commons Attribution 4.0 International',
      'license (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/',
      'Font Awesome Free license: https://fontawesome.com/license/free',
    ].join('\n'),
  },
  {
    name: 'Vue Bits ClickSpark',
    kind: 'copied into the source',
    note: 'The sparks when the whiteboard\'s Select tool clicks on empty space\n(src/shared/ui/click-spark).',
    source: 'https://github.com/DavidHDev/vue-bits',
    license: 'MIT + Commons Clause',
    text: fs.readFileSync(path.join(ROOT, 'src/shared/ui/click-spark/LICENSE.md'), 'utf8').replace(/\r\n?/g, '\n').trim(),
  },
  {
    name: 'Vue Bits RubberSegment',
    kind: 'copied into the source',
    note: 'The segmented control (src/shared/ui/rubber-segment).',
    source: 'https://github.com/DavidHDev/vue-bits',
    license: 'MIT + Commons Clause',
    text: fs.readFileSync(path.join(ROOT, 'src/shared/ui/rubber-segment/LICENSE.md'), 'utf8').replace(/\r\n?/g, '\n').trim(),
  },
  {
    name: 'Rust standard library',
    kind: 'compiled into the app',
    note: 'Parts of it come under other licenses, listed in COPYRIGHT-library.html of the\nRust toolchain: https://github.com/rust-lang/rust/blob/master/COPYRIGHT',
    source: 'https://github.com/rust-lang/rust',
    license: 'MIT OR Apache-2.0',
    holders: 'The Rust Project Developers',
  },
  {
    // Not a dependency of the app: Tauri downloads the DLL when it builds the NSIS
    // installer and puts it into the setup .exe, so it isn't found by npm or cargo.
    name: 'nsis_tauri_utils',
    kind: 'part of the Windows setup installer',
    note: 'An NSIS plugin the installer uses while installing; not part of the app itself.',
    source: 'https://github.com/tauri-apps/nsis-tauri-utils',
    license: 'MIT OR Apache-2.0',
    holders: '2019 - 2022 Tauri Programme within The Commons Conservancy',
  },
]

// Packages without license files: the ones the standard text was used for, and the
// ones there's no standard text for yet (the script stops then, writing nothing).
const fallbacks = []
const missing = []

// -----------------------------------------------------------------------------
// License expressions
// -----------------------------------------------------------------------------

function stripParens(expression) {
  let text = expression.trim()
  while (text.startsWith('(') && closingParen(text, 0) === text.length - 1) text = text.slice(1, -1).trim()
  return text
}

function closingParen(text, open) {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++
    if (text[i] === ')' && --depth === 0) return i
  }
  return -1
}

// Splits on " AND " or " OR " outside parentheses.
function splitTop(text, operator) {
  const parts = []
  let depth = 0
  let start = 0
  const token = ` ${operator} `
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') depth--
    else if (depth === 0 && text.startsWith(token, i)) {
      parts.push(text.slice(start, i))
      start = i + token.length
    }
  }
  parts.push(text.slice(start))
  return parts.map(stripParens)
}

function rank(id) {
  const index = PREFERENCE.indexOf(id)
  return index < 0 ? PREFERENCE.length : index
}

// The licenses we use a package under: one of every OR, all of every AND.
// "(MIT OR Apache-2.0) AND Unicode-3.0" -> ['MIT', 'Unicode-3.0'].
// "MIT/Apache-2.0", the old Cargo way of writing OR, counts as OR.
function chooseLicenses(expression) {
  const text = stripParens(expression.replace(/\s*\/\s*/g, ' OR '))
  const all = splitTop(text, 'AND')
  if (all.length > 1) return all.flatMap(chooseLicenses)
  const options = splitTop(text, 'OR')
  if (options.length > 1) {
    const ranked = options
      .map((option) => ({ option, chosen: chooseLicenses(option) }))
      .map((entry) => ({ ...entry, worst: Math.max(...entry.chosen.map(rank)) }))
      .sort((a, b) => a.worst - b.worst)
    return ranked[0].chosen
  }
  return [text]
}

// -----------------------------------------------------------------------------
// License texts
// -----------------------------------------------------------------------------

function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim()
}

// The standard text of a license, with the copyright holders filled in where the
// template asks for them.
function standardText(id, holders) {
  const file = path.join(STANDARD_TEXTS, `${id}.txt`)
  if (!fs.existsSync(file)) return null
  return readText(file).replace(/<year> <copyright holders>|<copyright holders>|<year> <owner>|<owner>/g, holders)
}

function holdersOf(pkg) {
  return pkg.authors.length ? pkg.authors.join(', ') : `the ${pkg.name} authors`
}

function filesIn(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort()
}

// A package's license files for one license: the file named after it (LICENSE-MIT), or
// else its plain LICENSE / COPYING file.
function licenseFilesFor(dir, id) {
  const files = filesIn(dir)
  const keyword = FILE_KEYWORD[id.split(' WITH ')[0]]
  const own = keyword ? files.filter((file) => LICENSE_FILE.test(file) && keyword.test(file)) : []
  return (own.length ? own : files.filter((file) => GENERIC_LICENSE_FILE.test(file))).map((file) => path.join(dir, file))
}

// The texts to ship for a package, for each license it's used under: its own license
// files; or, when it ships none, those of another package from the same repository under
// the same license (a crate split into several often ships the file with only one of
// them); or else the standard text. `all` is every package, to find those others in.
function licenseTexts(pkg, all) {
  if (pkg.licenseFile) return [readText(path.join(pkg.dir, pkg.licenseFile))]

  const chosen = chooseLicenses(pkg.license)
  const picked = []
  for (const id of chosen) {
    const own = licenseFilesFor(pkg.dir, id)
    if (own.length) {
      picked.push(...own.map(readText))
      continue
    }
    const baseId = id.split(' WITH ')[0]
    const sibling = all.find((other) => other !== pkg && other.dir && other.source === pkg.source
      && other.license.includes(baseId) && licenseFilesFor(other.dir, id).length)
    if (sibling) {
      fallbacks.push(`${pkg.name} ${pkg.version} (${id}): license file of ${sibling.name}, from the same repository`)
      picked.push(...licenseFilesFor(sibling.dir, id).map(readText))
      continue
    }
    const text = standardText(baseId, holdersOf(pkg))
    if (!text) {
      missing.push(`${pkg.name} ${pkg.version} (${id})`)
      continue
    }
    fallbacks.push(`${pkg.name} ${pkg.version} (${id}): standard text`)
    picked.push(text)
  }
  // Apache-2.0 asks for the package's NOTICE file to be passed on with it.
  if (chosen.some((id) => id.startsWith('Apache-2.0'))) {
    picked.push(...filesIn(pkg.dir).filter((file) => NOTICE_FILE.test(file)).map((file) => readText(path.join(pkg.dir, file))))
  }
  return [...new Set(picked)]
}

// -----------------------------------------------------------------------------
// Packages
// -----------------------------------------------------------------------------

function cleanUrl(url) {
  return url?.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/\.git$/, '') || null
}

// Packages whose package.json names no license, though their license file does. Checked
// by hand: the name, and the license that file gives.
const LICENSE_OVERRIDES = {
  khroma: 'MIT', // A dependency of mermaid; its `license` file is the MIT license.
}

function npmPackages() {
  let out
  try {
    out = execSync('npm ls --omit=dev --all --parseable', { cwd: ROOT, encoding: 'utf8', maxBuffer: MAX_BUFFER, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch (err) {
    out = err.stdout // npm ls exits with an error on peer-dependency warnings but still lists the tree
  }
  const seen = new Map()
  for (const dir of out.trim().split(/\r?\n/).slice(1)) {
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const key = `${json.name}@${json.version}`
    if (seen.has(key)) continue
    const license = typeof json.license === 'string' ? json.license
      : json.license?.type ?? json.licenses?.map((entry) => entry.type).join(' OR ') ?? LICENSE_OVERRIDES[json.name]
    if (!license) throw new Error(`${key}: package.json names no license`)
    const author = typeof json.author === 'string' ? json.author.replace(/\s*[<(].*$/, '') : json.author?.name
    seen.set(key, {
      kind: 'npm',
      name: json.name,
      version: json.version,
      license,
      dir,
      authors: author ? [author] : [],
      source: cleanUrl(typeof json.repository === 'string' ? json.repository : json.repository?.url)
        ?? `https://www.npmjs.com/package/${json.name}`,
    })
  }
  return [...seen.values()]
}

function rustCrates() {
  const args = [
    'metadata', '--format-version', '1',
    '--manifest-path', path.join(ROOT, 'src-tauri', 'Cargo.toml'),
    ...TARGETS.flatMap((target) => ['--filter-platform', target]),
  ]
  const meta = JSON.parse(execFileSync('cargo', args, { encoding: 'utf8', maxBuffer: MAX_BUFFER }))
  const packages = new Map(meta.packages.map((pkg) => [pkg.id, pkg]))
  const nodes = new Map(meta.resolve.nodes.map((node) => [node.id, node]))

  const shipped = new Set()
  const queue = [meta.resolve.root]
  while (queue.length) {
    for (const dep of nodes.get(queue.pop()).deps) {
      if (shipped.has(dep.pkg)) continue
      if (!dep.dep_kinds.some((kind) => kind.kind === null)) continue // only build or dev dependency
      const pkg = packages.get(dep.pkg)
      if (pkg.targets.some((target) => target.kind.includes('proc-macro'))) continue
      shipped.add(dep.pkg)
      queue.push(dep.pkg)
    }
  }

  return [...shipped].map((id) => {
    const pkg = packages.get(id)
    if (!pkg.license && !pkg.license_file) throw new Error(`${pkg.name} ${pkg.version}: Cargo.toml names no license`)
    return {
      kind: 'crate',
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? 'see license file',
      licenseFile: pkg.license ? null : pkg.license_file,
      dir: path.dirname(pkg.manifest_path),
      authors: pkg.authors.map((author) => author.replace(/\s*<.*$/, '')),
      source: cleanUrl(pkg.repository) ?? `https://crates.io/crates/${pkg.name}`,
    }
  })
}

function manualEntries() {
  return MANUAL.map((entry) => {
    const chosen = chooseLicenses(entry.license)
    const texts = entry.text ? [entry.text] : chosen.map((id) => {
      const text = standardText(id, entry.holders)
      if (!text) throw new Error(`${entry.name}: no standard text for ${id} in scripts/license-texts/`)
      return entry.holders && !text.includes(entry.holders) ? `Copyright (c) ${entry.holders}\n\n${text}` : text
    })
    return { ...entry, version: '', texts }
  })
}

// -----------------------------------------------------------------------------
// Output
// -----------------------------------------------------------------------------

const RULE = '-'.repeat(80)
const DOUBLE_RULE = '='.repeat(80)

function label(pkg) {
  return pkg.version ? `${pkg.name} ${pkg.version}` : pkg.name
}

function byName(a, b) {
  return a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en', { numeric: true })
}

function contentsTable(packages) {
  const width = Math.max(...packages.map((pkg) => label(pkg).length)) + 2
  return packages.map((pkg) => `  ${label(pkg).padEnd(width)}${pkg.license}`).join('\n')
}

function main() {
  const npm = npmPackages().sort(byName)
  const crates = rustCrates().sort(byName)
  const manual = manualEntries()

  // Packages with the very same license texts share one copy of them.
  const groups = new Map()
  const all = [...manual, ...npm, ...crates]
  for (const pkg of all) {
    const texts = pkg.texts ?? licenseTexts(pkg, all)
    const key = texts.join('\n\n')
    if (!groups.has(key)) groups.set(key, { texts, packages: [] })
    groups.get(key).packages.push(pkg)
  }
  if (missing.length) {
    console.error(`These ship no license file, and scripts/license-texts/ has no standard text for their license.\nAdd it as <SPDX id>.txt and run again:\n  ${missing.join('\n  ')}`)
    process.exit(1)
  }

  const sections = [...groups.values()].map(({ texts, packages }) => {
    const header = packages.map((pkg) => {
      const lines = [`${label(pkg)} (${pkg.kind === 'npm' ? 'npm package' : pkg.kind === 'crate' ? 'Rust crate' : pkg.kind})`]
      const usedUnder = pkg.licenseFile ? [] : chooseLicenses(pkg.license)
      const choice = usedUnder.join(' AND ') !== stripParens(pkg.license) ? ` (used under ${usedUnder.join(' and ')})` : ''
      lines.push(`  License: ${pkg.license}${choice}`)
      lines.push(`  Source: ${pkg.source}`)
      if (pkg.note) lines.push(...pkg.note.split('\n').map((line) => `  ${line}`))
      return lines.join('\n')
    })
    return [RULE, ...header, RULE, '', texts.join(`\n\n${'- '.repeat(20).trim()}\n\n`), ''].join('\n')
  })

  const output = [
    'THIRD-PARTY SOFTWARE NOTICES',
    '',
    'yane includes the open source software listed below. Each one is used under',
    'the license named with it, and its license text follows further down. Where a',
    'package offers a choice of licenses, its entry there says which one it is used',
    'under.',
    '',
    DOUBLE_RULE,
    'CONTENTS',
    DOUBLE_RULE,
    '',
    'Added by hand: copied into the source, the Rust standard library, the installer',
    contentsTable(manual),
    '',
    `npm packages, used by the app's interface (${npm.length})`,
    contentsTable(npm),
    '',
    `Rust crates, compiled into the app on Windows, macOS and Linux (${crates.length})`,
    contentsTable(crates),
    '',
    DOUBLE_RULE,
    'LICENSE TEXTS',
    DOUBLE_RULE,
    '',
    ...sections,
  ].join('\n')

  fs.writeFileSync(OUTPUT, output.replace(/[ \t]+$/gm, ''), 'utf8')

  console.log(`Wrote ${path.relative(ROOT, OUTPUT)}: ${manual.length} by hand, ${npm.length} npm packages, ${crates.length} Rust crates, ${groups.size} license texts.`)
  if (fallbacks.length) {
    console.log(`\nThese ship no license file of their own, so the text comes from elsewhere (check them):\n  ${fallbacks.join('\n  ')}`)
  }
}

main()
