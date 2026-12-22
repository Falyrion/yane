import { useFilesStore, type PageMeta, type PageNode } from '@/features/pages'

// A page the app can add a copy of: one that comes with the app (builtInTemplates.ts)
// or one of the user's own (workspaceTemplates.ts).
export interface PageTemplate {
  // The name of the template's folder.
  id: string
  meta: PageMeta
  // Reads the serialized body, which becomes the page's as it is. Throws when it
  // can't be used.
  loadContent: () => Promise<string>
  // The template's page bundle on disk, whose banner, media files and embedded boards
  // come along with the page. Built-in templates have none.
  bundle?: string
}

// Add a copy of `template` at the bottom of the tree root. Returns the new page, or
// null when it couldn't be created.
export async function addPageFromTemplate(template: PageTemplate): Promise<PageNode | null> {
  let content: string
  try {
    content = await template.loadContent()
  } catch (err) {
    console.error(`[templates] failed to load "${template.id}":`, err)
    return null
  }
  return useFilesStore().addPageFromTemplate(template.meta, content, template.bundle)
}

export function byTitle(a: PageTemplate, b: PageTemplate): number {
  return a.meta.title.localeCompare(b.meta.title) || a.id.localeCompare(b.id)
}
