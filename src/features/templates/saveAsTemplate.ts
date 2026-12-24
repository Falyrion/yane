// -----------------------------------------------------------------------
// Save a page as a template
//
// A workspace template is a page bundle in <root>/templates/ (see workspaceTemplates.ts),
// so saving one writes the page there as a bundle. The folder is named after the page's
// title, so it's easy to find when browsing the folder by hand.
// -----------------------------------------------------------------------

import { ref } from 'vue'
import { exists, mkdir, remove } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { useFilesStore, writePageBundle } from '@/features/pages'
import { appFolderPath } from '@/features/workspace'
import { i18n } from '@/shared/i18n'
import { isTauri } from '@/shared/platform'
import { showDesktopOnly } from '@/shared/platform/desktopOnly'
import { safeFileName } from '@/shared/platform/fileName'

// Writes page `uuid` as a bundle into a new folder in the templates folder, which is created if
// needed. An existing template is never replaced: a taken name gets a number. Returns
// the title of the new template, or null outside the desktop app, where there's no
// templates folder: there it only says that this is a desktop app feature. Throws when
// it couldn't be saved, leaving nothing behind.
export async function savePageAsTemplate(uuid: string, title: string): Promise<string | null> {
  if (!isTauri()) {
    showDesktopOnly()
    return null
  }

  const page = useFilesStore().findPage(uuid)
  if (!page) throw new Error(`page ${uuid} is not in the tree`)

  const root = await appFolderPath('templates')
  await mkdir(root, { recursive: true })

  const base = safeFileName(title, i18n.global.t('common.untitled'))
  let dir = await join(root, base)
  for (let n = 2; await exists(dir); n++) dir = await join(root, `${base} ${n}`)

  try {
    const meta = await writePageBundle(uuid, page, dir)
    showSavedToast(meta.title || i18n.global.t('common.untitled'))
    return meta.title
  } catch (err) {
    await remove(dir, { recursive: true }).catch(() => {})
    throw err
  }
}

// -----------------------------------------------------------------------
// "Saved as a template" toast (TemplateSavedToast.vue)
// -----------------------------------------------------------------------

const TOAST_MS = 6000

// The title of the template just saved, while the toast shows it.
export const savedTemplateTitle = ref<string | null>(null)

let toastTimer: ReturnType<typeof setTimeout> | undefined

function showSavedToast(title: string) {
  savedTemplateTitle.value = title
  clearTimeout(toastTimer)
  toastTimer = setTimeout(closeSavedToast, TOAST_MS)
}

export function closeSavedToast() {
  clearTimeout(toastTimer)
  savedTemplateTitle.value = null
}
