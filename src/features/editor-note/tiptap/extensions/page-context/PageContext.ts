import { Extension } from '@tiptap/core'
import type { Editor } from '@tiptap/core'

export interface PageContextOptions {
  // The uuid of the page open in this editor, or null when there is none.
  getPageUuid: () => string | null
  // Navigate to another page, or open it in a new tab.
  openPage: (uuid: string, inNewTab: boolean) => void
}

declare module '@tiptap/core' {
  interface Storage {
    pageContext: PageContextOptions
  }
}

/**
 * Tells the editor's extensions and node views which page they belong to, and how
 * to open another page. Slash commands, file handlers and node views run outside
 * the host view but all hold the `editor`, so the host (EditFile, via
 * TipTapEditor's `pageUuid` prop and `openPage` event) provides this here and the
 * editor stays independent of the router.
 */
export const PageContext = Extension.create<PageContextOptions, PageContextOptions>({
  name: 'pageContext',

  addOptions() {
    return {
      getPageUuid: () => null,
      openPage: () => {},
    }
  },

  addStorage() {
    return {
      getPageUuid: this.options.getPageUuid,
      openPage: this.options.openPage,
    }
  },
})

export function currentPageUuid(editor: Editor): string | null {
  return editor.storage.pageContext.getPageUuid()
}

export function openPage(editor: Editor, uuid: string, inNewTab = false): void {
  editor.storage.pageContext.openPage(uuid, inNewTab)
}
