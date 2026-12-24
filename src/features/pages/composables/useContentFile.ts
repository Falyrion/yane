import { ref, shallowRef, watch, onBeforeUnmount, nextTick } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauri } from '@/shared/platform'
import { loadPage, savePageContent } from '@/features/pages/persistence/pageContent'
import { trackPendingEdits } from '@/features/pages/persistence/pendingEdits'
import { existingTargets } from '@/features/pages/persistence/syncPageLinks'
import { useFilesStore } from '@/features/pages/stores/useFilesStore'
import { useLinksStore } from '@/features/pages/stores/useLinksStore'
import { currentNotesRoot, onBeforeRootChange } from '@/features/workspace'
import { CONTENT_VERSION, type PageLoadFailure, type PageMeta } from '@/features/pages/model/pageFile'
import type { PageType } from '@/features/pages/model/types'
import type { UnlistenFn } from '@tauri-apps/api/event'

const IDLE_MS = 2000 // save this long after the last edit
const MAX_MS = 10000 // ...but never wait longer than this during continuous typing
const SPINNER_DELAY_MS = 150 // only reveal the loading spinner if the load runs this long

// Owns one page's content lifecycle for its editor:
//  - loads the page through loadPage whenever the active uuid changes, and
//  - autosaves edits back to the workspace store, debounced, with the pages they link to.
//
// The content is carried as a serialized string so the dirty check stays a cheap
// string comparison and this hook stays agnostic to the document shape,
// (de)serialization happens at the editor. Title and icon aren't handled here:
// they are saved on their own (see setPageMeta in the files store).
//
// Switching pages or workspaces, unmounting, or the window losing focus flushes
// any pending save first, so edits are never lost or written to the wrong page.
// Saves are dirty-checked (unchanged content is never written) and capture their
// uuid at schedule time so a delayed write always targets the page it came from.
export interface ContentFileOptions {
  // The page type this editor opens. Any other type is refused as 'wrong-type'.
  type: PageType

  // A valid empty body: what `content` holds before and after a failed load.
  emptyContent: string

  // Whether a parsed body has the shape this editor expects.
  isValidContent: (parsed: unknown) => boolean

  // `onLoad` fires with the page just loaded; `onLeave` with the page just saved
  // and navigated away from (or unmounted). Neither fires for a page whose load
  // failed. Used to garbage-collect the page's assets once its undo history is gone.
  // The page counts as loading until a promise from `onLoad` resolves, so an editor
  // can keep the spinner up while it builds what it shows.
  onLoad?: (uuid: string, content: string, meta: PageMeta) => void | Promise<void>
  onLeave?: (uuid: string, content: string) => void

  // For an editor whose content is too big to serialize on every edit: it calls
  // `markDirty` instead of writing to `content`, and this builds the text at save time.
  serialize?: () => string

  // The pages the content being saved references, saved along with it. It runs right
  // before the save, so an editor with its content in memory can read that rather
  // than parse the text again. Saves don't depend on it: if it throws, the page is
  // saved and its links stay as they were.
  collectLinks?: (content: string) => Iterable<string>
}

export function useContentFile(getUuid: () => string, options: ContentFileOptions) {
  const { type, emptyContent, isValidContent, onLoad, onLeave, serialize, collectLinks } = options

  const filesStore = useFilesStore()
  const linksStore = useLinksStore()
  const content = ref(emptyContent)
  const meta = shallowRef<PageMeta | null>(null)

  // A page load is in progress (true from the moment the uuid changes until the
  // file has loaded and the editor has swapped in the new document). `showSpinner`
  // is the UI-facing flag: it only turns on once a load has lasted longer than
  // SPINNER_DELAY_MS, so quick loads (small pages, browser dev) never flash it.
  const loading = ref(true)
  const showSpinner = ref(false)

  // Why the open page couldn't be opened, if so. `content` is only a placeholder
  // then, so nothing may be saved over the file or cleaned up from it.
  const loadError = ref<PageLoadFailure | null>(null)

  let currentUuid = ''       // uuid that `content` currently belongs to
  let isLoaded = false       // `content` really is currentUuid's body, so it may be saved
  let noteRoot: string | null = null  // workspace that currentUuid was loaded from
  let lastSaved = emptyContent  // content already saved for currentUuid (dirty check)
  let needsSerialize = false  // edits since `serialize` last ran
  let saving: Promise<void> | null = null  // the write in flight, if any
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let maxTimer: ReturnType<typeof setTimeout> | undefined
  let spinnerTimer: ReturnType<typeof setTimeout> | undefined

  // Bumped on every load so a slow load that finishes after a newer one started
  // can tell it's been superseded and leave the loading state to the latest load.
  let loadToken = 0

  function cancelTimers() {
    if (idleTimer) clearTimeout(idleTimer)
    if (maxTimer) clearTimeout(maxTimer)
    idleTimer = maxTimer = undefined
  }

  // False once the workspace has switched away from the open page: this view can
  // outlive the switch by a moment, and nothing of the page may touch the next
  // workspace (the switch saves it first, see onBeforeRootChange below).
  function inPageWorkspace() {
    return noteRoot === null || currentNotesRoot() === noteRoot
  }

  function linksIn(value: string): string[] | null {
    if (!collectLinks) return null
    try {
      return [...collectLinks(value)]
    } catch (err) {
      console.error(`[page] couldn't collect the links of ${currentUuid}:`, err)
      return null
    }
  }

  // Persist the current content if it changed. The uuid + content are captured
  // up front, so navigating away mid-save still targets the right page and
  // won't corrupt another page's dirty state. Waits for a save in flight instead
  // of skipping, so once this resolves the latest content is saved.
  async function flush() {
    cancelTimers()
    while (saving) await saving.catch(() => {})
    if (!isLoaded || !inPageWorkspace()) return
    if (needsSerialize && serialize) {
      needsSerialize = false
      content.value = serialize()
    }
    if (content.value === lastSaved) return

    const id = currentUuid
    const value = content.value
    const links = linksIn(value)
    saving = savePageContent(id, {
      content: value,
      contentVersion: CONTENT_VERSION,
      // Links that couldn't be worked out stay as they were.
      links: links ?? linksStore.links[id] ?? [],
    })
      .then((ok) => {
        // False once the page is deleted: the store never brings it back.
        if (!ok) return
        // Only update the baseline if we're still on the same page.
        if (currentUuid === id) lastSaved = value
        if (links) linksStore.recordPageLinks(id, existingTargets(links))
      })
      .finally(() => {
        saving = null
      })
    await saving
  }

  // Save before the workspace changes, while this page's root is still active. A
  // failed save rejects here, which calls the switch off rather than losing edits.
  const stopWatchingRoot = onBeforeRootChange(flush)

  // And before a search, which looks in the workspace store.
  const stopTrackingEdits = trackPendingEdits(flush)

  function scheduleSave() {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(flush, IDLE_MS)
    // Arm the max-wait once, so continuous typing still saves periodically.
    if (!maxTimer) maxTimer = setTimeout(flush, MAX_MS)
  }

  // See `serialize` in the options. Ignored while no page is loaded, since whatever
  // the editor shows then isn't the page that would get written.
  function markDirty() {
    if (!isLoaded) return
    needsSerialize = true
    scheduleSave()
  }

  // Load the page whenever the active uuid changes, after flushing edits to the
  // previously open page.
  async function load(id: string) {
    const token = ++loadToken
    loading.value = true

    // Arm the spinner to appear only if this load is still running after a short
    // delay. a fast load clears it in `finally` before the timer ever fires.
    if (spinnerTimer) clearTimeout(spinnerTimer)

    spinnerTimer = setTimeout(() => {
      if (loadToken === token) showSpinner.value = true
    }, SPINNER_DELAY_MS)

    try {
      await flush()

      // A newer load started during the save. It now owns the state, and must
      // find `currentUuid` still matching `content` for its own save.
      if (loadToken !== token) return
      cancelTimers()

      // The page we're leaving is now fully saved. Let the caller clean it up
      // (e.g. prune its orphaned images) before we load the next one.
      if (isLoaded && inPageWorkspace()) onLeave?.(currentUuid, content.value)
      isLoaded = false
      needsSerialize = false
      currentUuid = id
      noteRoot = currentNotesRoot()

      // The tree tells whether the page exists and what type it is.
      const result = await loadPage(id, filesStore.findPage(id), type, { isValidContent })

      // A newer load started while we were reading, it now owns the state, so
      // don't clobber its content or clear its spinner (handled in `finally`).
      if (loadToken !== token) return

      if (result.status !== 'ok') {
        console.error(`[page] couldn't open ${id}: ${result.status}`)
        lastSaved = emptyContent
        content.value = emptyContent
        meta.value = null
        loadError.value = result.status
        return
      }

      loadError.value = null
      meta.value = result.meta
      content.value = result.content
      lastSaved = result.content // loading is not an edit
      isLoaded = true
      await onLoad?.(id, result.content, result.meta)

      // Let the editor swap in the (possibly large) document before we lift the
      // overlay, so its render happens behind the spinner rather than as a jank
      // in front of the user.
      await nextTick()

    } finally {
      if (loadToken === token) {
        if (spinnerTimer) clearTimeout(spinnerTimer)
        spinnerTimer = undefined
        loading.value = false
        showSpinner.value = false
      }
    }
  }

  watch(getUuid, load, { immediate: true })

  // Try again after a failed load.
  function retryLoad() {
    return load(getUuid())
  }

  // Editor edits schedule a debounced save; no-op changes and loads are skipped.
  watch(content, (value) => {
    if (value === lastSaved) return
    scheduleSave()
  })

  // Best-effort save when the user tabs away from / hides the app window.
  const onHide = () => { void flush() }
  window.addEventListener('blur', onHide)
  document.addEventListener('visibilitychange', onHide)

  // Guaranteed save on app quit: intercept the window close, flush, then close
  // for real. `destroy()` closes without re-firing close-requested (no loop).
  let unlistenClose: UnlistenFn | undefined
  if (isTauri()) {
    const appWindow = getCurrentWindow()
    appWindow
      .onCloseRequested(async (event) => {
        event.preventDefault() // must be synchronous, hold the close open
        try {
          await flush()
        } finally {
          // Always close, even if the save failed, never trap the user.
          await appWindow.destroy()
        }
      })
      .then((unlisten) => { unlistenClose = unlisten })
  }

  onBeforeUnmount(async () => {
    window.removeEventListener('blur', onHide)
    document.removeEventListener('visibilitychange', onHide)
    unlistenClose?.()
    stopWatchingRoot()
    stopTrackingEdits()
    await flush()
    
    // Leaving the editor entirely, clean up the last open page's assets too.
    if (isLoaded && inPageWorkspace()) onLeave?.(currentUuid, content.value)
  })

  return { content, meta, flush, markDirty, loading, showSpinner, loadError, retryLoad }
}
