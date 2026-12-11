// -----------------------------------------------------------------------
// Page templates
//
// Pages the app can add with content already in them. Each template is a folder
// laid out like a page on disk (notes/<uuid>/): meta.json and content.json, copied
// as they are into a new page. They're content, not UI text, so they're English
// only and not translated.
//
// A template can't bring files along yet, so it must not use a banner, images,
// PDFs, HTML files, whiteboard blocks or page references (templates.test.ts checks).
// -----------------------------------------------------------------------

import { useFilesStore, type PageMeta } from '@/features/pages'
import welcomeMeta from './welcome/meta.json'
import welcomeContent from './welcome/content.json?raw'

export interface PageTemplate {
  meta: PageMeta
  // The serialized body, written to content.json as it is.
  content: string
}

// The note a new workspace (and the browser demo) opens on: what yane is and how
// to use it.
export const WELCOME_TEMPLATE: PageTemplate = {
  meta: welcomeMeta as PageMeta,
  content: welcomeContent,
}

// Add the welcome note at the bottom of the tree root. Returns its uuid, or null
// when it couldn't be written.
export async function addWelcomePage(): Promise<string | null> {
  const node = await useFilesStore().addPageFromTemplate(WELCOME_TEMPLATE.meta, WELCOME_TEMPLATE.content)
  return node?.uuid ?? null
}
