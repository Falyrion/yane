// ------------------------------------------------------------------------------
// The open tabs with what each one shows, for the strip (TabStrip.vue) and, on a phone,
// the list (TabList.vue).
// ------------------------------------------------------------------------------

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { pageOfPath, useFilesStore, useTabsStore, type PageNode, type Tab } from '@/features/pages'

type View = 'home' | 'graph' | 'templates' | 'settings'

export interface TabItem {
  id: string
  title: string
  page: PageNode | null
  view: View | null // null for a page, also one that no longer exists
}

function viewOf(path: string): View {
  if (path.startsWith('/graph')) return 'graph'
  if (path.startsWith('/templates')) return 'templates'
  if (path.startsWith('/preferences')) return 'settings'
  return 'home'
}

export function useTabItems() {
  const { t } = useI18n()
  const filesStore = useFilesStore()
  const tabsStore = useTabsStore()

  const VIEW_TITLES: Record<View, () => string> = {
    home: () => t('app.sidebar.home'),
    graph: () => t('app.sidebar.graph'),
    templates: () => t('app.sidebar.templates'),
    settings: () => t('app.sidebar.settings'),
  }

  function describe({ id, path }: Tab): TabItem {
    const uuid = pageOfPath(path)
    if (uuid === null) {
      const view = viewOf(path)
      return { id, title: VIEW_TITLES[view](), page: null, view }
    }
    const page = filesStore.findPage(uuid)
    return { id, title: page?.title || t('common.untitled'), page, view: null }
  }

  return computed(() => tabsStore.tabs.map(describe))
}
