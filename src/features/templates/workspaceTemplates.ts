// -----------------------------------------------------------------------
// Workspace templates
//
// The user's own templates, in the workspace's <root>/templates/ folder. Each is a page
// bundle (see pageBundle.ts in the pages feature): meta.json, content.json, and the
// page's embedded whiteboards and media files. "Save as template" writes one.
//
// Users edit this folder by hand, so nothing in it is taken as valid.
// -----------------------------------------------------------------------

import { readDir } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { readBundle } from '@/features/pages'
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
  const { meta, loadContent } = await readBundle(folder)
  return { id, meta, loadContent, bundle: folder }
}
