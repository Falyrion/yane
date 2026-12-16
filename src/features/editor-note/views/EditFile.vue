<script setup lang="ts">

import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { JSONContent } from '@tiptap/core'
import NoteBanner from '@/features/editor-note/components/NoteBanner.vue'
import NoteMenu from '@/features/editor-note/components/NoteMenu.vue'
import TipTapEditor from '@/features/editor-note/tiptap/TipTapEditor.vue'
import { PageError, PageIcon, TopBar, revealPageInExplorer, savePageExport, syncPageLinks, useContentFile, useDeletePage, useFilesStore, useTabsStore, type PageBanner, type PageMeta } from '@/features/pages'
import { EMPTY_DOC_JSON, isNoteDoc } from '@/features/editor-note/model/noteDoc'
import type { NotePosition } from '@/features/editor-note/tiptap/notePosition'
import { markdownFileName } from '@/features/editor-note/model/markdownExport'
import LoadingSpinner from '@/shared/ui/LoadingSpinner.vue'
import { BANNER_ACCEPT, cleanUpBannerFiles, isBannerFile, pruneHtml, pruneImages, prunePdfs, removeBanner, saveBanner } from '@/features/media'
import { isTauri } from '@/shared/platform'
import { collectImageRefs } from '@/features/editor-note/tiptap/extensions/image/imageRefs'
import { collectPdfRefs } from '@/features/editor-note/tiptap/extensions/pdf-block/pdfRefs'
import { collectHtmlRefs } from '@/features/editor-note/tiptap/extensions/html-block/htmlRefs'
import { collectPageLinks } from '@/features/editor-note/tiptap/extensions/page-reference/pageLinks'
import { pruneUnreferencedBoards } from '@/features/editor-note/tiptap/extensions/whiteboard-block/whiteboardBlockStore'
import { EmojiPicker } from '@/shared/ui/emoji-picker'
import { savePageAsTemplate } from '@/features/templates'
import { downloadTextFile } from '@/shared/downloadFile'
import './notePrint.css'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// -----------------------------------------------------------------------
// Define props
// -----------------------------------------------------------------------

const props = defineProps<{
  uuid: string  // -> This is the url path
}>()

const router = useRouter()
const filesStore = useFilesStore()
const tabsStore = useTabsStore()

// Opens the page the editor asked for (a reference block, or a new child page).
function openPage(uuid: string, inNewTab = false) {
  if (inNewTab) void tabsStore.openPage(uuid, { background: true })
  else router.push(`/edit-file/${uuid}`)
}

// -----------------------------------------------------------------------
// Load + autosave the note file for the current route
// -----------------------------------------------------------------------

// useContentFile loads the page when the uuid changes and debounce-saves edits to
// its content.json. Switching notes / leaving the view flushes pending saves. The
// content is the TipTap document as a JSON string.
// Garbage-collect a page's on-disk assets (images, PDFs, HTML files and whiteboard-block boards) by
// deleting any file the page no longer references. Runs on page load and on leave
// (see useContentFile), never on the live edit, so undo can still restore a
// just-deleted asset until you leave or reopen the page (its undo history is
// cleared on switch anyway). An unparseable doc must never read as "references
// nothing", so it skips the cleanup rather than falling back to an empty one.
function pruneAssets(uuid: string, doc: JSONContent) {
  void pruneImages(uuid, () => collectImageRefs(doc))
  void prunePdfs(uuid, () => collectPdfRefs(doc))
  void pruneHtml(uuid, () => collectHtmlRefs(doc))
  void pruneUnreferencedBoards(uuid, doc)
}

// The note in a saved text, or null for anything that isn't one.
function parseNote(raw: string): JSONContent | null {
  try {
    const doc: unknown = JSON.parse(raw)
    return isNoteDoc(doc) ? (doc as JSONContent) : null
  } catch {
    return null
  }
}

// Opening a note also brings its entry in graph.json up to date, which adds a note
// that was never recorded and repairs one left behind by a crash after a save.
//
// The banner is checked first, since it lives in meta.json rather than the body:
// banner files meta.json doesn't name are left over from a crash and deleted, and an
// index node whose banner copy went stale (e.g. index.json restored from its backup)
// is brought in line, or the next title edit would write the stale copy back.
function onNoteLoaded(uuid: string, raw: string, loaded: PageMeta) {
  void showPosition(uuid)
  void cleanUpBannerFiles(uuid, loaded.banner?.file ?? null)
  const node = filesStore.findPage(uuid)
  if (node && JSON.stringify(node.banner) !== JSON.stringify(loaded.banner)) {
    void filesStore.setPageMeta(uuid, { title: loaded.title, icon: loaded.icon, banner: loaded.banner })
  }

  const doc = parseNote(raw)
  if (!doc) return
  pruneAssets(uuid, doc)
  void syncPageLinks(uuid, collectPageLinks(doc))
}

function onNoteLeft(uuid: string, raw: string) {
  const doc = parseNote(raw)
  if (doc) pruneAssets(uuid, doc)
}

const { content, meta: loadedMeta, flush, loading, showSpinner, loadError, retryLoad } = useContentFile(() => props.uuid, {
  type: 'note',
  emptyContent: EMPTY_DOC_JSON,
  isValidContent: isNoteDoc,
  onLoad: onNoteLoaded,
  onLeave: onNoteLeft,
  collectLinks: (raw) => collectPageLinks(JSON.parse(raw) as JSONContent),
})

const deletePage = useDeletePage()

const node = computed(() => filesStore.findPage(props.uuid))

// -----------------------------------------------------------------------
// Title + icon: meta.json is the source of truth
// -----------------------------------------------------------------------

// The live copy driving the header, taken from meta.json on load and on note
// switch. Edits go through the store, which saves meta.json and updates the index
// node (sidebar + reference blocks).
const meta = reactive<{ title: string, icon?: string, banner?: PageBanner }>({ title: t('common.untitled'), icon: undefined, banner: undefined })

function applyMeta() {
  filesStore.setPageMeta(props.uuid, { title: meta.title, icon: meta.icon })
}

// Local, editable copy of the title for the textarea, re-synced from meta.
const title = ref('')

// The title field is a <textarea> so long names wrap onto multiple lines. A
// textarea keeps its fixed row height and shows a scrollbar instead of growing,
// so we size its height to the content after every change (see autoGrow).
const titleEl = ref<HTMLTextAreaElement | null>(null)
function autoGrow() {
  const el = titleEl.value
  if (!el) return
  el.style.height = 'auto'                 // reset first so the height can shrink too
  el.style.height = `${el.scrollHeight}px` // then grow to fit all wrapped lines
}

// Re-fit the height when the textarea's available width changes (window resize,
// sidebar toggle, etc.) so a narrower column that needs an extra wrapped line grows
// without waiting for the next keystroke. Attaching via a watch on the element
// ref (not onMounted) means it hooks up whenever the field mounts (including the
// v-if case where the note loads after this component) and auto-cleans up on
// unmount. We track the last width and ignore same-width callbacks so autoGrow's
// own height changes (which the observer also reports) don't loop.
watch(titleEl, (el, _prev, onCleanup) => {
  if (!el) return
  let lastWidth = el.clientWidth
  const observer = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? 0
    if (width === lastWidth) return
    lastWidth = width
    autoGrow()
  })
  observer.observe(el)
  onCleanup(() => observer.disconnect())
})

// Take the header from meta.json whenever a page is loaded. A note that was just
// created opens with an empty title field (its placeholder reads "Untitled") and
// the caret in it, so the name can be typed straight away; meta.json already says
// "Untitled", which commitTitle puts back if the field is left empty.
watch(
  loadedMeta,
  (loaded) => {
    meta.title = loaded?.title ?? t('common.untitled')
    meta.icon = loaded?.icon
    meta.banner = loaded?.banner
    title.value = meta.title

    if (loaded && filesStore.takeNewNote(props.uuid)) {
      title.value = ''
      nextTick(() => titleEl.value?.focus())
    }
    nextTick(autoGrow)  // refit for the new title
  },
  { immediate: true },
)

// Commit the title edit: update the page meta (source of truth), persist the
// file, and propagate to the index. A blank or unchanged title reverts, which is
// how a new note's empty title becomes "Untitled".
function commitTitle(uuid = props.uuid) {
  const name = title.value.trim()
  if (name && name !== meta.title) {
    meta.title = name
    filesStore.setPageMeta(uuid, { title: name })
  } else {
    title.value = meta.title
    nextTick(autoGrow)
  }
}

// -----------------------------------------------------------------------
// Leaving a note, and coming back to its tab
// -----------------------------------------------------------------------

// The note's scroll position and caret stay with its tab, and are put back when the tab
// is shown again. Only for switching tabs: a page opened any other way starts at its top.

const editorRef = ref<InstanceType<typeof TipTapEditor> | null>(null)

// The tab and page whose content is in place. Null while a page is loading: what's on
// screen is then still the previous page, whose position must not be kept for this one.
let shown: { tab: string, uuid: string } | null = null

function keepPosition() {
  if (!shown) return
  const position = editorRef.value?.getPosition()
  if (position) tabsStore.keepView(shown.tab, shown.uuid, position)
}

// Runs once `uuid` has loaded, after the editor has taken its content in. The previous
// page stays as it was on screen until then, so the two change over in one go.
async function showPosition(uuid: string) {
  await nextTick()
  if (props.uuid !== uuid) return
  const tab = tabsStore.activeId
  shown = { tab, uuid }
  await editorRef.value?.restorePosition(tabsStore.takeView(tab, uuid) as NotePosition | null)
}

// This same view stays when one note follows another, so the note being left is dealt
// with here. Its title usually commits by losing the focus (a click elsewhere); leaving
// without that (a tab, a shortcut) commits it here, to the page being left: the route has
// already moved on, but the header still holds the old page's meta. The focus goes too,
// or what's typed while the next note loads would end up in neither.
watch([() => tabsStore.activeId, () => props.uuid], ([tab, uuid], [oldTab, oldUuid]) => {
  if (tab !== oldTab) keepPosition()

  // Another tab with the same note, so nothing loads.
  if (uuid === oldUuid) {
    if (!loading.value) void showPosition(uuid)
    return
  }

  shown = null
  showIconPicker.value = false
  commitTitle(oldUuid)
  const focused = document.activeElement
  if (focused instanceof HTMLElement && pageEl.value?.contains(focused)) focused.blur()
})

onBeforeUnmount(() => {
  if (tabsStore.activeId !== shown?.tab) keepPosition()
  commitTitle()
})

// The loading overlay and the error are laid out at the top of the pane.
watch([showSpinner, loadError], ([spinning, error]) => {
  const scroller = pageEl.value?.closest<HTMLElement>('.main-content')
  if (scroller && (spinning || error)) scroller.scrollTop = 0
})

// -----------------------------------------------------------------------
// Title <-> body focus crossing
//
// The title and the page body read as one continuous column, so the caret
// moves between them with the keyboard:
//   - Enter / ArrowDown in the title  → jump to the start of the body
//   - ArrowUp on the body's first line → jump back to the title (handled in the
//     editor, which emits `leaveTop`; see onEditorLeaveTop)
// The title field never contains a real newline (Enter is intercepted), so it
// is logically a single line; ArrowDown only leaves it when the caret is at the
// very end, letting the caret still travel across a visually wrapped long title.
// -----------------------------------------------------------------------

// Enter / ArrowDown leaving the title: focus the body's first line. Blurring the
// title (which focusing the editor does) fires @blur → commitTitle, so the edit
// is still saved.
function goToBody() {
  editorRef.value?.focusStart()
}

function onTitleKeydown(event: KeyboardEvent) {
  // Enter always hands off to the body (never inserts a newline in the title).
  if (event.key === 'Enter') {
    event.preventDefault()
    goToBody()
    return
  }

  // ArrowDown hands off only when the caret is a collapsed selection at the end
  // of the title; otherwise let it move within a wrapped title as usual.
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    const el = event.target as HTMLTextAreaElement
    if (el.selectionStart === el.selectionEnd && el.selectionStart === el.value.length) {
      event.preventDefault()
      goToBody()
    }
  }
}

// ArrowUp / ArrowLeft left the body's top edge: focus the title and drop the
// caret at its end so typing continues naturally. The editor emits this after
// it has already handled the key (returning true), so we can focus the title
// synchronously; the body hand-off back (focusStart) uses a direct view.focus()
// that works regardless of the editor view's focus state.
function onEditorLeaveTop() {
  const el = titleEl.value
  if (!el) return
  el.focus()
  const end = el.value.length
  el.setSelectionRange(end, end)
}

// -----------------------------------------------------------------------
// Page icon (emoji)
// -----------------------------------------------------------------------

// The icon above the title edits the page's own meta (source of truth); applyMeta
// then persists the file and propagates to the index. Clicking the icon toggles
// a popover with the shared EmojiPicker.

const showIconPicker = ref(false)
const iconWrapEl = ref<HTMLElement | null>(null)
// "Add icon" and its picker, shown while the note has no emoji.
const addIconEl = ref<HTMLElement | null>(null)

function toggleIconPicker() {
  showIconPicker.value = !showIconPicker.value
}
function chooseIcon(emoji: string) {
  meta.icon = emoji
  applyMeta()
  showIconPicker.value = false
}
function clearIcon() {
  meta.icon = undefined
  applyMeta()
  showIconPicker.value = false
}

// From the top bar menu: opens the picker at the title (under the emoji, or under
// "Add icon"), scrolling the note back to the top so it's in view. Opened a task
// later, so the menu click that asked for it doesn't reach onDocClick as a click
// outside the picker and close it again.
function openIconPicker() {
  const scroller = pageEl.value?.closest<HTMLElement>('.main-content')
  if (scroller) scroller.scrollTop = 0
  setTimeout(() => { showIconPicker.value = true })
}

// -----------------------------------------------------------------------
// Banner
// -----------------------------------------------------------------------

// The banner across the top of the note. NoteBanner shows it; the work is done here.
// Each action captures the page's uuid first, so a page switch while an image is
// processed still saves it to the page it was picked for, and only that page's
// view takes the result.
//
// `bannerBusy` covers a save in progress. `bannerBroken` is set when the image file
// failed to load (e.g. it was deleted by hand), so the page shows as having none
// and offers "Add banner" again; meta.json is left alone, in case the file returns.
const bannerBusy = ref(false)
const bannerBroken = ref(false)
const hasBanner = computed(() => !!meta.banner && !bannerBroken.value)

watch(() => props.uuid, () => { bannerBusy.value = false })
watch(() => meta.banner, () => { bannerBroken.value = false })

// Opens the system file picker for an image. Raster images and GIFs only.
function pickBanner() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = BANNER_ACCEPT
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (file) void setBannerImage(file)
  })
  input.click()
}

async function notifyError(title: string, text: string) {
  if (!isTauri()) {
    window.alert(text)
    return
  }
  const { message } = await import('@tauri-apps/plugin-dialog')
  await message(text, { title, kind: 'error' })
}

function notifyBannerError(text: string) {
  return notifyError(t('editorNote.errors.bannerTitle'), text)
}

// Saves `file` as the page's banner. A new image starts centred.
async function setBannerImage(file: File) {
  if (!isBannerFile(file)) {
    await notifyBannerError(t('editorNote.errors.bannerType'))
    return
  }

  const uuid = props.uuid
  let saved: PageBanner | undefined
  bannerBusy.value = true
  try {
    const name = await saveBanner(file, uuid, (name) => {
      saved = { file: name, offsetY: 50 }
      return filesStore.setPageMeta(uuid, { banner: saved })
    })
    if (!name) throw new Error('meta.json could not be written')
    if (props.uuid === uuid) meta.banner = saved
  } catch (err) {
    console.error(`[banner] couldn't save the banner of ${uuid}:`, err)
    await notifyBannerError(t('editorNote.errors.bannerSave'))
  } finally {
    if (props.uuid === uuid) bannerBusy.value = false
  }
}

// Removes the banner and deletes its file. There's no undo.
async function removePageBanner() {
  const uuid = props.uuid
  const removed = await removeBanner(uuid, () => filesStore.setPageMeta(uuid, { banner: undefined }))
  if (removed && props.uuid === uuid) meta.banner = undefined
}

function repositionBanner(offsetY: number) {
  if (!meta.banner) return
  meta.banner = { ...meta.banner, offsetY }
  void filesStore.setPageMeta(props.uuid, { banner: meta.banner })
}

// -----------------------------------------------------------------------
// Export
// -----------------------------------------------------------------------

// Saves the note as <title>.md in its page folder, next to its images/, and shows
// it in the file explorer. Exporting again replaces the file. The browser build has no
// page folder, so there it's downloaded instead (without the images).
async function exportMarkdown() {
  const uuid = props.uuid
  const title = meta.title
  const markdown = editorRef.value?.toMarkdown({
    title,
    pageTitle: (pageId: string) => filesStore.findPage(pageId)?.title ?? null,
  })
  if (markdown == null) return

  if (!isTauri()) {
    downloadTextFile(markdownFileName(title), markdown, 'text/markdown')
    return
  }

  try {
    await savePageExport(uuid, markdownFileName(title), markdown)
  } catch (err) {
    console.error(`[export] couldn't export ${uuid} as Markdown:`, err)
    await notifyError(t('editorNote.errors.exportTitle'), t('editorNote.errors.exportMarkdown'))
  }
}

// Copies the note, as it is now, into the workspace's templates folder. Edits not yet
// autosaved are saved first, so they're in the template. Does nothing outside the
// desktop app (see savePageAsTemplate).
let savingTemplate = false
async function saveAsTemplate() {
  if (savingTemplate) return
  savingTemplate = true
  const uuid = props.uuid
  try {
    await flush()
    await savePageAsTemplate(uuid, meta.title)
  } catch (err) {
    console.error(`[templates] couldn't save ${uuid} as a template:`, err)
    await notifyError(t('editorNote.errors.templateTitle'), t('editorNote.errors.templateSave'))
  } finally {
    savingTemplate = false
  }
}

// Opens the print dialog for the note, where it can be saved as a PDF. The page is
// set up for it on `beforeprint` (see below).
async function printNote() {
  await nextTick() // the menu closes first
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()

  try {
    await window.print()
  } catch (err) {
    endPrint()
    console.error(`[export] couldn't print ${props.uuid}:`, err)
    await notifyError(t('editorNote.errors.exportTitle'), t('editorNote.errors.print'))
  }
}

// Printing a note prints the page alone, in the theme's colours, on one page as tall
// as the note (see notePrint.css). That page's size can only be known by laying the
// note out the way it prints, so the print rules go on, the note is measured under
// them, and an @page rule of that size is added. All of it happens on `beforeprint`,
// before the print is laid out, and is undone on `afterprint`. Ctrl+P gets the same.

// The printed page's width, in CSS pixels: the title column (see .note-title-wrap)
// with a little room either side.
const PRINT_WIDTH = 900
// Extra height on the page, so a line wrapping differently in print doesn't spill
// onto a second page.
const PRINT_SLACK = 16

const pageEl = ref<HTMLElement | null>(null)

let printing: { appTitle: string, scrollTop: number, pageRule: HTMLStyleElement } | null = null

function beginPrint() {
  const page = pageEl.value
  if (!page || printing) return

  const root = document.documentElement
  // Read before the print rules go on, which stop the note pane scrolling.
  const scrollTop = page.closest<HTMLElement>('.main-content')?.scrollTop ?? 0
  // The banner's height follows the window (30vh), which in print would be the paper.
  const banner = page.querySelector<HTMLElement>('.note-banner')
  if (banner) root.style.setProperty('--_note-print-banner-height', `${banner.offsetHeight}px`)
  root.style.setProperty('--_note-print-width', `${PRINT_WIDTH}px`)
  root.classList.add('note-printing')

  const height = Math.ceil(page.getBoundingClientRect().height) + PRINT_SLACK
  const pageRule = document.createElement('style')
  pageRule.textContent = `@page { size: ${PRINT_WIDTH}px ${height}px; margin: 0; }`
  document.head.appendChild(pageRule)

  // The dialog suggests the window's title as the PDF's file name.
  printing = { appTitle: document.title, scrollTop, pageRule }
  document.title = meta.title
}

function endPrint() {
  if (!printing) return
  const root = document.documentElement
  root.classList.remove('note-printing')
  root.style.removeProperty('--_note-print-width')
  root.style.removeProperty('--_note-print-banner-height')
  printing.pageRule.remove()
  document.title = printing.appTitle
  // The print rules made the note pane stop scrolling, which lost its position.
  const scroller = pageEl.value?.closest<HTMLElement>('.main-content')
  if (scroller) scroller.scrollTop = printing.scrollTop
  printing = null
}

onMounted(() => {
  window.addEventListener('beforeprint', beginPrint)
  window.addEventListener('afterprint', endPrint)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeprint', beginPrint)
  window.removeEventListener('afterprint', endPrint)
  endPrint()
})

// Dismiss the popover on an outside click or Escape. The picker opens from the
// icon (iconWrapEl) or from "Add icon" (addIconEl); each holds its button and the
// popover, so any click within it is "inside" and keeps the picker open (the
// button's own toggle handles closing it).
function onDocClick(event: MouseEvent) {
  if (!showIconPicker.value || !(event.target instanceof Node)) return
  const target = event.target
  if ([iconWrapEl.value, addIconEl.value].some((el) => el?.contains(target))) return
  showIconPicker.value = false
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') showIconPicker.value = false
}
onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onKeydown)
})

</script>

<template>
  <!-- .note-page is what the print stylesheet (notePrint.css) lays out. -->
  <main ref="pageEl" class="note-page">
    <!-- <p>Site uuid from path: {{ props.uuid }}</p> -->

    <!-- --------------------------------------------------------------------
    Loading overlay
    -> Covers the editor pane while the page is read from disk and the
       editor swaps in its document, so a slow (large) page shows a spinner
       instead of the previous page's stale content. Positioned against
       .main-content (the pane), so it fills the visible area and stays put
       rather than scrolling with a long document underneath.
    --------------------------------------------------------------------- -->

    <div v-if="showSpinner" class="note-loading" aria-live="polite">
      <LoadingSpinner />
    </div>

    <!-- Top bar: breadcrumb path + "more" (kebab) button. See TopBar.vue. -->
    <TopBar v-if="node" :uuid="props.uuid">
      <template #more-menu="{ close }">
        <NoteMenu
          :has-icon="!!meta.icon"
          :has-banner="hasBanner"
          :block-count="editorRef?.blockCount() ?? null"
          @icon="openIconPicker"
          @banner="pickBanner"
          @export-markdown="exportMarkdown"
          @export-pdf="printNote"
          @save-template="saveAsTemplate"
          @reveal="revealPageInExplorer(props.uuid)"
          @delete="deletePage(props.uuid)"
          @close="close"
        />
      </template>
    </TopBar>

    <!-- Replaces the title and editor when the page couldn't be opened. -->
    <PageError v-if="loadError" :reason="loadError" @retry="retryLoad" />

    <!-- --------------------------------------------------------------------
    Banner (cover image), full width under the top bar
    --------------------------------------------------------------------- -->

    <NoteBanner
      v-if="node && !loadError"
      :page-uuid="props.uuid"
      :banner="hasBanner ? meta.banner : undefined"
      :busy="bannerBusy"
      @change="pickBanner"
      @remove="removePageBanner"
      @reposition="repositionBanner"
      @broken="bannerBroken = true"
    />

    <div
      v-if="node && !loadError"
      class="note-title-wrap"
      :class="{ 'has-banner': hasBanner || bannerBusy, 'has-emoji': !!meta.icon }"
    >

      <!-- Offered on hover for what the note doesn't have yet: an icon, a banner.
           "Add icon" opens the emoji picker under itself. -->
      <div class="note-add-actions">
        <span v-if="!meta.icon" ref="addIconEl" class="note-add-icon">
          <button
            type="button"
            class="note-add-btn"
            :class="{ 'is-open': showIconPicker }"
            @click="toggleIconPicker"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-480Zm0 400q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q43 0 83 8.5t77 24.5v90q-35-20-75.5-31.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-32-6.5-62T776-600h86q9 29 13.5 58.5T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm320-600v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80ZM620-520q25 0 42.5-17.5T680-580q0-25-17.5-42.5T620-640q-25 0-42.5 17.5T560-580q0 25 17.5 42.5T620-520Zm-280 0q25 0 42.5-17.5T400-580q0-25-17.5-42.5T340-640q-25 0-42.5 17.5T280-580q0 25 17.5 42.5T340-520Zm263.5 221.5Q659-337 684-400H276q25 63 80.5 101.5T480-260q68 0 123.5-38.5Z"/></svg>
            <span>{{ t('editorNote.addIcon') }}</span>
          </button>
          <div v-if="showIconPicker" class="note-icon__popover">
            <EmojiPicker @select="chooseIcon" />
          </div>
        </span>

        <button
          v-if="!hasBanner && !bannerBusy"
          type="button"
          class="note-add-btn"
          @click="pickBanner"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm40-80h480L570-480 450-320l-90-120-120 160Zm-40 80v-560 560Z"/></svg>
          <span>{{ t('editorNote.addBanner') }}</span>
        </button>
      </div>
      
      <!-- --------------------------------------------------------------------
      Editable note icon
      --------------------------------------------------------------------- -->

      <div v-if="meta.icon" ref="iconWrapEl" class="note-icon">
        <button
          type="button"
          class="note-icon__btn"
          :aria-label="t('editorNote.changeIcon')"
          @click="toggleIconPicker"
        >
          <PageIcon type="note" :icon="meta.icon" />
        </button>

        <div v-if="showIconPicker" class="note-icon__popover">
          <button type="button" class="note-icon__remove" @click="clearIcon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
            <span>{{ t('editorNote.removeEmoji') }}</span>
          </button>
          <EmojiPicker @select="chooseIcon" />
        </div>
      </div>

      <!-- --------------------------------------------------------------------
      Editable note title
      --------------------------------------------------------------------- -->

      <textarea
        ref="titleEl"
        class="note-title"
        v-model="title"
        :placeholder="t('common.untitled')"
        :aria-label="t('editorNote.titleLabel')"
        spellcheck="false"
        rows="1"
        maxlength="60"
        @input="autoGrow"
        @blur="commitTitle()"
        @keydown="onTitleKeydown"
      ></textarea>
    </div>

    <!-- --------------------------------------------------------------------
    TipTap editor
    --------------------------------------------------------------------- -->

    <!-- Hidden rather than removed on a read error, so a retry that succeeds loads
         into the same editor like any other page switch. -->
    <div v-show="!loadError" class="note-editor">
      <TipTapEditor
        ref="editorRef"
        v-model="content"
        :page-uuid="props.uuid"
        @leave-top="onEditorLeaveTop"
        @open-page="openPage"
      />
    </div>

  </main>
</template>

<style scoped>
  main {
    /* Flex column so the editor stacks above the trailing "new line" click area,
       and min-height (not height) lets the page grow past the viewport and scroll
       when the note is long, while still filling it when the note is short. */
    display: flex;
    flex-direction: column;
    min-height: 100%;
    /* The parent (.main-content) is a flex column with a fixed (viewport) height,
       so without this its default flex-shrink:1 would squeeze this <main> down to
       the viewport height on a long note. The editor content then overflows and
       the note background scrolls out of view. flex-shrink:0 lets it grow to the
       full content height so the background covers the whole scroll. */
    flex-shrink: 0;
    background: var(--note-page-background);
    /* background: #dad6d6; */
    /* border-radius: 20px;
    margin-top: 20px; */
  }

  /* Only here so v-show can hide the editor. display: contents leaves it out of
     layout, so the editor's parts are still flex items of <main>. */
  .note-editor {
    display: contents;
  }

  .new-line-button {
    height: 200px;
    width: 100%;
    /* background: red; */
  }

/* --------------------------------------------------------------------------
Loading overlay
-------------------------------------------------------------------------- */

  /* Absolute, so it resolves against the positioned .main-content (the scroll
     pane) rather than this tall <main>. That keeps it the size of the visible
     pane and pinned while a long previous document sits underneath. Opaque doc
     background so no stale content shows through. */
  .note-loading {
    position: absolute;
    inset: 0;
    z-index: 50;
    display: grid;
    place-items: center;
    background: var(--note-page-background);
  }

/* --------------------------------------------------------------------------
Title
-------------------------------------------------------------------------- */

  /* Match the editor's content column (see "tiptap/style/main.css"
     in block ".ProseMirror") so the title text lines up with the body text 
     below it. */
  .note-title-wrap {
    box-sizing: border-box;
    width: 100%;
    max-width: 872px;
    /* max-width: 860px; */
    margin: 0 auto;
    /* padding-top: 48px; */
    padding-top: 80px;
    padding-left: 65px;
    padding-right: 32px;
    /* Anchors "Add banner", and lifts an emoji icon above the banner it overlaps. */
    position: relative;
    z-index: 1;
  }

  /* Under a banner the title moves up. An emoji icon hangs over the banner's bottom
     edge; without one, the title sits as far below the banner (48px) as it does
     under an emoji, and "Add icon" fits in the space above it. */
  .note-title-wrap.has-banner {
    padding-top: 28px;
  }

  .note-title-wrap.has-banner.has-emoji {
    padding-top: 0;
  }

  .note-title-wrap.has-banner.has-emoji .note-icon {
    margin-top: -42px;
  }

/* --------------------------------------------------------------------------
"Add icon" / "Add banner" (hover)
-------------------------------------------------------------------------- */

  /* In the space above the icon, so showing it never moves the title. */
  .note-add-actions {
    position: absolute;
    top: 40px;
    left: 65px;
    display: flex;
    gap: 4px;
    margin-left: -8px; /* text lines up with the title, the hover fill hangs out */
  }

  /* Under a banner (and without an emoji) only "Add icon" can show, just
     below the banner's edge. */
  .note-title-wrap.has-banner .note-add-actions {
    top: 4px;
  }

  /* Anchors the emoji picker under "Add icon". */
  .note-add-icon {
    position: relative;
  }

  .note-add-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--note-header-button-text-color);
    font-family: inherit;
    font-size: var(--font-size-sm);
    cursor: pointer;
    opacity: 0;
    transition-property: opacity, background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  /* Stays visible while its picker is open, so the picker keeps its anchor. */
  .note-title-wrap:hover .note-add-btn,
  .note-add-btn:focus-visible,
  .note-add-btn.is-open {
    opacity: 1;
  }

  /* Touch screens: there is no hover to show them on. */
  @media (hover: none) {
    .note-add-btn {
      opacity: 1;
    }
  }

  .note-add-btn:hover,
  .note-add-btn.is-open {
    background: var(--control-background-hover);
    color: var(--control-text-color-hover);
  }

  /* Narrow screens: in line with the text again (see ".ProseMirror" in
     "tiptap/style/main.css"), and with less space above. */
  @media (max-width: 719.98px) {
    :where(html:not(.note-printing)) .note-title-wrap {
      padding-top: 48px;
      padding-left: var(--page-gutter);
      padding-right: var(--page-gutter);
    }

    .note-add-actions {
      top: 12px;
      left: var(--page-gutter);
    }
  }

/*  --------------------------------------------------------------------------
Title text
-------------------------------------------------------------------------- */

  .note-title {
    display: block;
    width: 100%;
    border: 0;
    padding: 0;
    margin-top: 20px;
    background: transparent;
    /* color: var(--editor-text); */
    color: var(--note-title-text-color);
    font-family: var(--note-title-font-family);
    font-size: var(--note-title-font-size);
    font-weight: var(--note-title-font-weight);
    line-height: var(--note-title-line-height);
    outline: none;

    /* Textarea specifics: no manual drag-resize, hide the scrollbar (height is
       set to fit the content by autoGrow), and let long titles / long unbroken
       words wrap instead of overflowing. */
    resize: none;
    overflow: hidden;
    white-space: pre-wrap;
    overflow-wrap: break-word;
  }

  .note-title::placeholder {
    color: var(--note-title-placeholder-text-color);
  }

/* --------------------------------------------------------------------------
Title icon
-------------------------------------------------------------------------- */

  /* Icon sits above the title, sharing its left edge (both inside the wrap). */
  .note-icon {
    position: relative;
    margin-bottom: 4px;
  }

  /* Bare emoji, no button chrome, no hover. Shown only while the note has an
     emoji; without one, "Add icon" offers it instead. */
  .note-icon__btn {
    display: inline-flex;
    align-items: center;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--note-icon-placeholder-color);
    margin-left: -15px;  /* Negative offset to make it flush with the first letter of the title */
    font-size: 70px;
    line-height: 1;
    cursor: pointer;
  }

  /* Popover anchored under the icon button. The EmojiPicker brings its own
     panel chrome (background / border / radius); the remove row sits above it. */
  .note-icon__popover {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 1000;
    margin-top: 6px;
  }

  /* As wide as the note, for the picker to shrink to on a phone. */
  @media (max-width: 719.98px) {
    .note-icon__popover {
      width: calc(100vw - 40px);
    }
  }

  .note-icon__remove {
    display: flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    margin-bottom: 6px;
    padding: 8px 12px;
    border: var(--icon-remove-button-border);
    border-radius: var(--radius-md);
    background: var(--icon-remove-button-background);
    color: var(--icon-remove-button-icon-color);
    font-family: inherit;
    font-size: var(--font-size-md);
    cursor: pointer;
  }

  .note-icon__remove:hover {
    background: var(--icon-remove-button-background-hover);
    color: var(--icon-remove-button-icon-color-hover);
  }

</style>