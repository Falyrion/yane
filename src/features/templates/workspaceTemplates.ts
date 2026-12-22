// -----------------------------------------------------------------------
// Workspace templates
//
// The user's own templates, in the workspace's <root>/templates/ folder. Each is a
// folder laid out like a copy of a page: its meta.json and its body as content.json, with
// the optional files next to them: a banner, images/, pdf/, html/, and boards/ with its
// embedded whiteboards as <board uuid>.json. "Save as template" writes one (see
// copyPageToFolder in the pages feature).
//
// Users edit this folder by hand, so nothing in it is taken as valid.
// -----------------------------------------------------------------------

import { exists, readDir, readTextFile } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { parseMeta, type PageType } from '@/features/pages'
import { appFolderPath } from '@/features/workspace'
import { isTauri } from '@/shared/platform'
import { byTitle, type PageTemplate } from './pageTemplate'

// Every template in the folder, by title. Empty outside Tauri and when there's no folder
// yet. A folder that isn't a template is left out.
export async function readWorkspaceTemplates(): Promise<PageTemplate[]> {
  if (!isTauri()) return []

  const root = await appFolderPath('templates')
  let entries
  try {
    entries = await readDir(root)
  } catch {
    return [] // No templates folder yet.
  }

  const templates = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory)
      .map(async (entry) => {
        try {
          return await readTemplate(entry.name, await join(root, entry.name))
        } catch (err) {
          console.warn(`[templates] left out ${entry.name}:`, err)
          return null
        }
      }),
  )
  return templates.filter((template) => template !== null).sort(byTitle)
}

// The template in `folder`. Its body is only read when a page is made from it. Throws
// when the folder isn't a template.
async function readTemplate(id: string, folder: string): Promise<PageTemplate> {
  const meta = parseMeta(await readTextFile(await join(folder, 'meta.json')))
  if (!meta) throw new Error('meta.json is damaged')

  const contentFile = await join(folder, 'content.json')
  if (!(await exists(contentFile))) throw new Error('content.json is missing')

  // Without its image, a banner would show as broken on every page made from this.
  if (meta.banner && !(await exists(await join(folder, meta.banner.file)))) delete meta.banner

  return {
    id,
    meta,
    filesFrom: folder,
    loadContent: async () => {
      const content = await readTextFile(contentFile)
      if (!isBodyOf(meta.type, JSON.parse(content))) throw new Error(`content.json is not a ${meta.type}`)
      return content
    },
  }
}

// Whether a parsed content.json looks like the body of a page of this type, so a mix-up
// doesn't add a page that can't be opened. The editors do the full check on opening.
function isBodyOf(type: PageType, body: unknown): boolean {
  if (!body || typeof body !== 'object') return false
  const { type: root, items } = body as Record<string, unknown>
  return type === 'note' ? root === 'doc' : Array.isArray(items)
}
