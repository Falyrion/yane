// -----------------------------------------------------------------------
// Built-in templates
//
// Pages the app can add with content already in them. Each template is a folder in
// built-in/ laid out like a page bundle without files (see pageBundle.ts in the pages
// feature): meta.json and content.json, copied as they are into a new page. Adding a
// folder there is all it takes to add a template. They're content, not UI text, so
// they're English only and not translated.
//
// A built-in template is bundled with the app, not read from a folder, so it can't bring
// files along: it must not use a banner, images, PDFs, HTML files, whiteboard blocks or
// page references (templateFiles.test.ts checks).
// -----------------------------------------------------------------------

import type { PageMeta } from '@/features/pages'
import { addPageFromTemplate, byTitle, type PageTemplate } from './pageTemplate'

// The list only needs the metas, so each body is its own chunk, loaded when a page is
// made from it.
const metas = import.meta.glob<PageMeta>('./built-in/*/meta.json', { eager: true, import: 'default' })
const contents = import.meta.glob<string>('./built-in/*/content.json', { query: '?raw', import: 'default' })

// Every built-in template, by title.
export const BUILT_IN_TEMPLATES: PageTemplate[] = Object.entries(metas)
  .map(([path, meta]) => ({
    id: path.split('/').at(-2)!,
    meta,
    loadContent: contents[path.replace(/meta\.json$/, 'content.json')],
  }))
  .sort(byTitle)

// The note a new workspace (and the browser demo) opens on: what yane is and how
// to use it.
const WELCOME_ID = 'welcome'

// Add the welcome note at the bottom of the tree root. Returns its uuid, or null
// when it couldn't be created.
export async function addWelcomePage(): Promise<string | null> {
  const welcome = BUILT_IN_TEMPLATES.find((template) => template.id === WELCOME_ID)
  if (!welcome) return null
  const node = await addPageFromTemplate(welcome)
  return node?.uuid ?? null
}
