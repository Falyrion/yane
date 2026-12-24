import { computed, onScopeDispose, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { activeWorkspaceStore, type SearchHit } from '@/features/storage'
import { flattenPages } from '@/features/pages/model/pageList'
import { plainResult, searchResults, type SearchResult } from '@/features/pages/model/searchResults'
import { savePendingEdits } from '@/features/pages/persistence/pendingEdits'
import { useFilesStore } from '@/features/pages/stores/useFilesStore'
import { useRecentsStore } from '@/features/pages/stores/useRecentsStore'

const SEARCH_DELAY_MS = 100 // search this long after the last key
const RESULT_LIMIT = 50
// More than are listed: the index has title matches first, which the titles searched here
// have already, so what it only found in the content comes late. Also the most it returns.
const HIT_LIMIT = 100
const RECENT_LIMIT = 5 // the pages listed before anything is typed

// The search dialog's results for what is typed in `query`. Titles are matched at once, and
// what the workspace's index finds joins them a moment later.
//
// Made when the dialog opens: it has the open editors save first, so the search also finds
// what was just written. Nothing can be edited while the dialog is open.
export function useSearchResults() {
  const { t } = useI18n()
  const filesStore = useFilesStore()
  const recentsStore = useRecentsStore()

  const query = ref('')
  const typed = computed(() => query.value.trim())

  // What the index found, and for what. The hits stay until those for what is typed now are
  // there, so the list doesn't jump on every key.
  const hits = ref<SearchHit[]>([])
  const searched = ref('')
  const upToDate = computed(() => searched.value === typed.value)

  const saved = savePendingEdits()

  let timer: ReturnType<typeof setTimeout> | undefined
  let latest = 0

  // Searches for what is typed now. Resolves once its hits are listed, or a newer search
  // has taken over.
  async function search() {
    clearTimeout(timer)
    const token = ++latest
    const wanted = typed.value
    let found: SearchHit[] = []
    if (wanted) {
      try {
        await saved
        found = await activeWorkspaceStore().searchPages(wanted, HIT_LIMIT)
      } catch (err) {
        // The titles are still searched.
        console.error('[search] failed:', err)
      }
    }
    if (token !== latest) return
    hits.value = found
    searched.value = wanted
  }

  watch(typed, () => {
    clearTimeout(timer)
    timer = setTimeout(search, typed.value ? SEARCH_DELAY_MS : 0)
  })
  onScopeDispose(() => {
    clearTimeout(timer)
    latest++
  })

  const pages = computed(() => flattenPages(filesStore.pages, t('common.untitled')))

  const results = computed<SearchResult[]>(() => {
    if (typed.value) return searchResults(pages.value, typed.value, hits.value, RESULT_LIMIT)
    // The recently opened pages that still exist, or else the first ones in the tree.
    const byUuid = new Map(pages.value.map((page) => [page.uuid, page]))
    const recent = recentsStore.recents.flatMap((uuid) => byUuid.get(uuid) ?? [])
    return (recent.length > 0 ? recent : pages.value).slice(0, RECENT_LIMIT).map(plainResult)
  })

  return { query, typed, results, upToDate, search }
}
