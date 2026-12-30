<script setup>
// -----------------------------------------------------------------------
// EditorCodeBlock
//
// The NodeView for `codeBlock`. TipTap renders the code text via
// <NodeViewContent> (the highlight decorations from CodeBlockLowlight land
// inside it), and we add a language picker in the corner that writes the
// chosen language back onto the node.
//
//   picker  → sets node.attrs.language (null = plain text, no highlighting)
//   <pre><code>  → the editable code, highlighted by lowlight
//
// The picker is a custom dropdown (not a native <select>): a rounded panel with 
// a sticky search field
// that filters a scrollable language list. Beside it sits a copy button that
// copies the block's code to the clipboard, then a kebab "More" button whose
// menu holds per-block options (currently the line-number toggle, stored as
// node.attrs.lineNumbers). All three share a single bordered shell so they read
// as one segmented control. It's all marked contenteditable="false" so
// ProseMirror treats it as chrome, not document text.
//
// With line numbers on, the numbers themselves are widget decorations at each
// line start (see lineNumbers.ts), so they stay aligned when long lines wrap.
// This view only widens the <pre>'s left padding to make room for them.
// -----------------------------------------------------------------------

import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { NodeViewWrapper, NodeViewContent, nodeViewProps } from '@tiptap/vue-3'
import { CODE_BLOCK_LANGUAGES, lowlight } from './lowlight'
import { useCodeBlockLanguageStore } from './codeBlockLanguageStore'
import { codeExportExtension, codeExportFileName, codeExportText } from './codeExport'
import { isTauri } from '@/shared/platform'
import { revealInExplorer } from '@/shared/platform/reveal'
import { downloadTextFile } from '@/shared/platform/downloadFile'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

const languages = CODE_BLOCK_LANGUAGES

// Remembers the last picked language so the next new block starts in it.
const languageStore = useCodeBlockLanguageStore()

// The stored attribute is a language id or null; the picker works in strings, so
// null maps to the sentinel 'null' entry (Plain text).
const selectedValue = computed(() => props.node.attrs.language ?? 'null')
const selectedLabel = computed(
  () => languages.find((l) => l.value === selectedValue.value)?.label ?? t('editorNote.codeBlock.plainText'),
)

// No language, or one without highlighting: the code is shown as plain text.
const isPlainText = computed(() => {
  const language = props.node.attrs.language
  return !language || !lowlight.registered(language)
})

const open = ref(false)
const rootEl = ref(null)
const searchEl = ref(null)
const query = ref('')
// The row the keyboard has moved to within the filtered list (mouse hover syncs
// to it too), so arrow-key navigation mirrors the styled hover highlight.
const highlightedIndex = ref(0)

// Case-insensitive filter over label and language id.
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return languages
  return languages.filter(
    (l) => l.label.toLowerCase().includes(q) || l.value.toLowerCase().includes(q),
  )
})

function openMenu() {
  closeMoreMenu()
  query.value = ''
  open.value = true
  // Focus the search box so the user can filter by typing straight away, and
  // start the highlight on the current language. Deferred until the panel and
  // its input have rendered.
  nextTick(() => {
    searchEl.value?.focus()
    const i = filtered.value.findIndex((l) => l.value === selectedValue.value)
    highlightedIndex.value = Math.max(0, i)
    scrollHighlightedIntoView()
  })
}
function closeMenu() {
  open.value = false
}
function toggleMenu() {
  open.value ? closeMenu() : openMenu()
}

function choose(value) {
  const language = value === 'null' ? null : value
  props.updateAttributes({ language })
  // Remember it so the next new code block opens in this language.
  languageStore.setLastLanguage(language)
  closeMenu()
}

// The "More" menu (kebab button). Toggles inside it leave it open, so the
// change is visible on the block right away.
const moreOpen = ref(false)
const moreRootEl = ref(null)

function closeMoreMenu() {
  moreOpen.value = false
}
function toggleMoreMenu() {
  if (moreOpen.value) {
    closeMoreMenu()
  } else {
    closeMenu()
    moreOpen.value = true
  }
}
function onMoreKeydown(event) {
  if (event.key === 'Escape' && moreOpen.value) {
    event.preventDefault()
    closeMoreMenu()
  }
}

// Line numbers: a per-block attribute, off by default.
const lineNumbers = computed(() => !!props.node.attrs.lineNumbers)
function toggleLineNumbers() {
  props.updateAttributes({ lineNumbers: !lineNumbers.value })
}
// Line wrap: a per-block attribute, on by default. Off, long lines scroll
// sideways instead (see the NodeViewContent style and .no-line-wrap below).
const lineWrap = computed(() => props.node.attrs.lineWrap !== false)
function toggleLineWrap() {
  props.updateAttributes({ lineWrap: !lineWrap.value })
}

// Export as file: opens the OS Save dialog in the Downloads folder with a file
// name matching the block's language filled in (see codeExport.ts), writes the
// code to whatever the user picks, then reveals it in the file explorer. The
// user may rename or retype the extension there; their choice wins, and the
// dialog itself asks before replacing an existing file.
//
// Picking a path in the dialog allows writing to exactly that file (the dialog
// plugin adds it to the fs scope), so no wider write permission is needed. The
// browser build has no file system, so there the file is downloaded under that name.
async function exportFile() {
  closeMoreMenu()
  const code = props.node.textContent
  if (!code.trim()) return

  const language = props.node.attrs.language
  const fileName = codeExportFileName(language)
  const extension = codeExportExtension(language)

  if (!isTauri()) {
    downloadTextFile(fileName, codeExportText(language, code))
    return
  }

  const [{ save, message }, { writeTextFile }, { downloadDir, join }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
    import('@tauri-apps/api/path'),
  ])

  // Start in Downloads; where that isn't set up (some Linux systems), the
  // dialog opens in its own default folder with just the name filled in.
  let defaultPath = fileName
  try {
    defaultPath = await join(await downloadDir(), fileName)
  } catch {
    // Keep the bare name.
  }

  // One filter for the language's file type, so the dialog appends the
  // extension if the user deletes it. Fixed names (Dockerfile) get none.
  const label = languages.find((l) => l.value === (language ?? 'null'))?.label ?? extension?.toUpperCase()
  const filters = extension ? [{ name: `${label} file`, extensions: [extension] }] : undefined

  const path = await save({ title: t('editorNote.codeBlock.exportTitle'), defaultPath, filters })
  if (!path) return // cancelled

  try {
    await writeTextFile(path, codeExportText(language, code))
  } catch (err) {
    console.error('[export] couldn\'t export a code block:', err)
    await message(t('editorNote.codeBlock.exportFailed'), { title: t('editorNote.errors.exportTitle'), kind: 'error' })
    return
  }

  try {
    await revealInExplorer(path)
  } catch {
    // Saved all the same; the OS just wouldn't show it.
  }
}

// Digits in the highest line number, which sets how wide the number column is.
const lineNumberDigits = computed(() => String(props.node.textContent.split('\n').length).length)

// Copy the block's code to the clipboard. node.textContent is the raw code
// (no highlight markup), which is exactly what we want on the clipboard. On
// success, flip to a "copied" state briefly so the icon confirms the action.
//
// navigator.clipboard works in both the browser and the Tauri WebView (a secure
// context), with the button click as the required user gesture; we fall back to
// the legacy execCommand path if the async API is unavailable or rejected.
const copied = ref(false)
let copiedTimer = null

async function copyCode() {
  const text = props.node.textContent
  let ok = false
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      ok = copyViaExecCommand(text)
    }
  } else {
    ok = copyViaExecCommand(text)
  }
  if (!ok) return

  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copied.value = false
  }, 1500)
}

// Legacy fallback: select a throwaway textarea and run the copy command.
function copyViaExecCommand(text) {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(textarea)
  return ok
}

// Open the menu from the closed trigger via the keyboard.
function onTriggerKeydown(event) {
  if (open.value) return
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    openMenu()
  }
}

// Navigate the filtered list from within the search field.
function onSearchKeydown(event) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (filtered.value.length) highlightedIndex.value = (highlightedIndex.value + 1) % filtered.value.length
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (filtered.value.length) highlightedIndex.value = (highlightedIndex.value + filtered.value.length - 1) % filtered.value.length
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const item = filtered.value[highlightedIndex.value]
    if (item) choose(item.value)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    closeMenu()
  }
}

// Reset the highlight to the top whenever the filtered set changes (typing).
watch(filtered, () => {
  highlightedIndex.value = 0
})

async function scrollHighlightedIntoView() {
  await nextTick()
  rootEl.value?.querySelector('.code-block__lang-item.is-highlighted')?.scrollIntoView({ block: 'nearest' })
}
watch(highlightedIndex, () => {
  if (open.value) scrollHighlightedIntoView()
})

// Dismiss on an outside click. Capture phase so it runs before other handlers;
// a press inside a menu's own root (trigger or panel) keeps that menu open.
function onDocMouseDown(event) {
  const target = event.target instanceof Node ? event.target : null
  if (open.value && !(target && rootEl.value?.contains(target))) closeMenu()
  if (moreOpen.value && !(target && moreRootEl.value?.contains(target))) closeMoreMenu()
}
onMounted(() => document.addEventListener('mousedown', onDocMouseDown, true))
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocMouseDown, true)
  clearTimeout(copiedTimer)
})
</script>

<template>
  <NodeViewWrapper class="code-block">
    <!-- Language picker, copy button and More button share one bordered shell
         so they read as a single segmented control. -->
    <!-- data-drag-handle-anchor: the block handle lines up with this row rather
         than the first line of code, so both controls sit level at the top. -->
    <div
      class="code-block__tools"
      :class="{ 'is-open': open || moreOpen }"
      contenteditable="false"
      data-drag-handle-anchor
    >
      <div ref="rootEl" class="code-block__lang">
        <button
          type="button"
          class="code-block__btn code-block__lang-trigger"
          @click="toggleMenu"
          @keydown="onTriggerKeydown"
        >
          <span class="code-block__lang-label">{{ selectedLabel }}</span>
          <span class="code-block__lang-chevron" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
              <path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/>
            </svg>
          </span>
        </button>

        <div v-if="open" class="code-block__lang-menu">

          <!-- Sticky search field filtering the list below. -->
          <div class="code-block__lang-search">
            <input
              ref="searchEl"
              v-model="query"
              type="text"
              class="code-block__lang-search-input"
              :placeholder="t('editorNote.codeBlock.searchLanguage')"
              autocomplete="off"
              spellcheck="false"
              @keydown="onSearchKeydown"
            />
          </div>

          <ul class="code-block__lang-list" role="listbox" :aria-label="t('editorNote.codeBlock.languages')">
            <li
              v-for="(lang, index) in filtered"
              :key="lang.value"
              class="code-block__lang-item"
              :class="{
                'is-active': lang.value === selectedValue,
                'is-highlighted': index === highlightedIndex,
              }"
              role="option"
              :aria-selected="lang.value === selectedValue"
              @click="choose(lang.value)"
              @mouseenter="highlightedIndex = index"
            >
              {{ lang.label }}
              <span v-if="lang.value === selectedValue" class="code-block__lang-check" aria-hidden="true">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/></svg>
              </span>
            </li>
            <li v-if="!filtered.length" class="code-block__lang-empty">{{ t('editorNote.codeBlock.noLanguages') }}</li>
          </ul>

        </div>

      </div>

      <button
        type="button"
        class="code-block__btn code-block__copy"
        :class="{ 'is-copied': copied }"
        :title="copied ? t('editorNote.codeBlock.copied') : t('editorNote.codeBlock.copy')"
        :aria-label="t('editorNote.codeBlock.copy')"
        @click="copyCode"
      >
        <span class="code-block__copy-icon" aria-hidden="true">

          <!-- Checkmark icon to show copied success -->
          <svg v-if="copied" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
            <path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/>
          </svg>

          <!-- Copy icon -->
          <svg v-else xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
            <path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z"/>
          </svg>

        </span>
      </button>

      <div ref="moreRootEl" class="code-block__more" @keydown="onMoreKeydown">
        <button
          type="button"
          class="code-block__btn code-block__more-trigger"
          :title="t('editorNote.codeBlock.more')"
          :aria-label="t('editorNote.codeBlock.more')"
          aria-haspopup="menu"
          :aria-expanded="moreOpen"
          @click="toggleMoreMenu"
        >
          <span class="code-block__more-icon" aria-hidden="true">
            <!-- Kebab icon -->
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
              <path d="M480-160q-33 0-56.5-23.5T400-240q0-33 23.5-56.5T480-320q33 0 56.5 23.5T560-240q0 33-23.5 56.5T480-160Zm0-240q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm0-240q-33 0-56.5-23.5T400-720q0-33 23.5-56.5T480-800q33 0 56.5 23.5T560-720q0 33-23.5 56.5T480-640Z"/>
            </svg>
          </span>
        </button>

        <div v-if="moreOpen" class="code-block__more-menu" role="menu">
          <button
            type="button"
            class="code-block__switch-row"
            role="switch"
            :aria-checked="lineNumbers"
            @click="toggleLineNumbers"
          >
            <span class="code-block__more-label">
              <span class="code-block__more-item-icon">
                <!-- Numbered list icon -->
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M120-80v-60h100v-30h-60v-60h60v-30H120v-60h120q17 0 28.5 11.5T280-280v40q0 17-11.5 28.5T240-200q17 0 28.5 11.5T280-160v40q0 17-11.5 28.5T240-80H120Zm0-280v-110q0-17 11.5-28.5T160-510h60v-30H120v-60h120q17 0 28.5 11.5T280-560v70q0 17-11.5 28.5T240-450h-60v30h100v60H120Zm60-280v-180h-60v-60h120v240h-60Zm180 440v-80h480v80H360Zm0-240v-80h480v80H360Zm0-240v-80h480v80H360Z"/></svg>
              </span>
              <span>{{ t('editorNote.codeBlock.lineNumbers') }}</span>
            </span>
            <span class="code-block__switch" :class="{ 'is-on': lineNumbers }">
              <span class="code-block__switch-thumb" />
            </span>
          </button>

          <button
            type="button"
            class="code-block__switch-row"
            role="switch"
            :aria-checked="lineWrap"
            @click="toggleLineWrap"
          >
            <span class="code-block__more-label">
              <span class="code-block__more-item-icon">
                <!-- Wrap text icon -->
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M4 19h6v-2H4v2zM20 5H4v2h16V5zm-3 6H4v2h13.25c1.1 0 2 .9 2 2s-.9 2-2 2H15v-2l-3 3 3 3v-2h2c2.21 0 4-1.79 4-4s-1.79-4-4-4z"/></svg>
              </span>
              <span>{{ t('editorNote.codeBlock.lineWrap') }}</span>
            </span>
            <span class="code-block__switch" :class="{ 'is-on': lineWrap }">
              <span class="code-block__switch-thumb" />
            </span>
          </button>

          <span class="code-block__more-sep" aria-hidden="true" />

          <button
            type="button"
            class="code-block__more-item"
            role="menuitem"
            @click="exportFile"
          >
            <span class="code-block__more-item-icon">
              <!-- Download icon -->
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12,16L7,11L8.4,9.55l2.6,2.6V4h2v8.15l2.6-2.6L17,11l-5,5ZM6,20q-0.82,0-1.41-0.59T4,18V15H6v3H18V15h2v3q0,0.82-0.59,1.41T18,20H6Z"/></svg>
            </span>
            <span>{{ t('editorNote.codeBlock.exportFile') }}</span>
          </button>
        </div>
      </div>

    </div>

    <!-- NodeViewContent puts an inline `white-space: pre-wrap` on the <code>;
         the style passed here is applied after it, so it decides the wrapping. -->
    <pre
      :class="{ 'is-plain-text': isPlainText, 'has-line-numbers': lineNumbers, 'no-line-wrap': !lineWrap }"
      :style="lineNumbers ? { '--_code-line-digits': lineNumberDigits } : null"
    ><NodeViewContent as="code" :style="{ whiteSpace: lineWrap ? 'pre-wrap' : 'pre' }" /></pre>
  </NodeViewWrapper>
</template>

<style scoped>
.code-block {
  position: relative;
}

/* --------------------------------------------------------------------------
Language and copy button shell
-------------------------------------------------------------------------- */

/* Shared shell for the language picker + copy button, tucked into the top-right
   of the block. It carries the single border, background and rounding, so the
   two buttons inside read as one segmented control. Hidden until the pointer is
   over the block, a button in it has keyboard focus or a menu is open, like the
   tools of the other blocks. It carries the block's own background, so a long
   first line runs under it instead of showing through. */

.code-block__tools {
  position: absolute;
  top: 10px;
  right: 10px;
  /* Above the <pre>, which is itself positioned when line numbers are on. */
  z-index: 2;
  display: flex;
  align-items: stretch;
  border: 1px solid var(--note-code-block-button-border-color);
  border-radius: var(--radius-sm);
  background: var(--note-code-block-background);
  opacity: 0;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.code-block:hover .code-block__tools,
.code-block__tools:focus-within,
.code-block__tools.is-open {
  opacity: 1;
}

/* The shell's z-index makes it a stacking context, which caps its menus at that
   level. While a menu is open, lift the shell over the next blocks' own tools
   (the image toolbar sits at 5), so the menu hanging over them stays on top. */
.code-block__tools.is-open {
  z-index: 10;
}

/* --------------------------------------------------------------------------
Language button
-------------------------------------------------------------------------- */

/* Positioning context for the dropdown menu (which is right-aligned to the
   trigger). Not itself a bordered box. The shell above owns that. */
.code-block__lang {
  position: relative;
  display: flex;
}

/* Both buttons: borderless and transparent so the shell's border/background
   shows through; they only add their own hover fill. */
.code-block__btn {
  display: flex;
  align-items: center;
  border: 0;
  background: transparent;
  color: var(--note-code-block-button-text-color);
  font-family: inherit;
  font-size: var(--font-size-xs);
  line-height: 1.4;
  cursor: pointer;
  transition-property: color, background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.code-block__btn:hover {
  color: var(--note-code-block-button-text-color-hover);
  background: var(--note-code-block-button-background-hover);
}

/* The language button: rounds the left corners to match the shell. */
.code-block__lang-trigger {
  gap: 4px;
  padding: 5px 10px;
  border-radius: var(--radius-xs) 0 0 var(--radius-xs);
}

/* --------------------------------------------------------------------------
Copy button
-------------------------------------------------------------------------- */

/* The copy button: a divider on its left forms the shared inner border. It sits
   in the middle of the shell, so it has no rounding of its own. */
.code-block__copy {
  justify-content: center;
  padding: 2px 6px;
  border-left: 1px solid var(--note-code-block-button-separator-color);
  border-radius: 0;
}

.code-block__copy.is-copied,
.code-block__copy.is-copied:hover {
  color: var(--note-code-block-copied-icon-color);
  background: transparent;
}

.code-block__copy-icon {
  display: inline-flex;
  flex: none;
}

.code-block__copy-icon svg {
  width: 18px;
  height: 18px;
}

.code-block__lang-chevron {
  display: inline-flex;
  flex: none;
}

.code-block__lang-chevron svg {
  width: 14px;
  height: 14px;
}

/* --------------------------------------------------------------------------
Language menu
-------------------------------------------------------------------------- */

.code-block__lang-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: -33px;
  z-index: 40;

  box-sizing: border-box;
  width: 220px;
  max-height: 260px;
  overflow-y: auto;
  padding: var(--menu-padding);
  border-radius: var(--radius-lg);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  font-size: var(--font-size-md);

  /* Hide the scrollbar (Firefox / legacy Edge; WebKit below). */
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.code-block__lang-menu::-webkit-scrollbar {
  display: none;
}

/* --------------------------------------------------------------------------
Language menu - seach bar
-------------------------------------------------------------------------- */

/* Search field pinned to the top of the panel as the list scrolls under it. */
.code-block__lang-search {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  margin-bottom: 12px;
  padding: 6px 8px;
  border: 1px solid var(--menu-input-border-color);
  border-radius: var(--radius-sm);
  background: var(--menu-input-background);
  /* Extend the panel background over its padding so list items don't peek
     through the gaps around the search box while scrolling behind it. */
  box-shadow: 0 0 0 var(--menu-padding) var(--menu-background);
}

.code-block__lang-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--note-code-block-language-search-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  outline: none;
}

.code-block__lang-search-input::placeholder {
  color: var(--menu-input-placeholder-text-color);
}

/* --------------------------------------------------------------------------
Language menu - list entries
-------------------------------------------------------------------------- */

/* Reset the list chrome (this is a <ul>). */
.code-block__lang-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

/* One entry: the name, and a check at the end when it's the current language. */
.code-block__lang-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border-radius: var(--menu-item-radius);
  color: var(--menu-text-color);
  font-weight: var(--menu-item-font-weight);
  cursor: pointer;

  /* Ease the highlight in/out instead of snapping instantly. */
  transition-property: background-color, color;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

/* Hover and keyboard highlight share the same look. */
.code-block__lang-item:hover,
.code-block__lang-item.is-highlighted {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
}

/* The currently selected language: a check at the end of its row. */
.code-block__lang-check {
  display: inline-flex;
  flex: none;
  color: var(--menu-item-text-color-hover);  /* The row has no accent fill */
}

.code-block__lang-check svg {
  width: 16px;
  height: 16px;
}

.code-block__lang-empty {
  padding: 8px 10px;
  color: var(--menu-text-color);
  text-align: center;
}

/* --------------------------------------------------------------------------
More button
-------------------------------------------------------------------------- */

/* Positioning context for the More menu, like .code-block__lang. */
.code-block__more {
  position: relative;
  display: flex;
}

/* The last button in the shell: a divider on its left, and it rounds the right
   corners to match the shell. */
.code-block__more-trigger {
  justify-content: center;
  padding: 2px 4px;
  border-left: 1px solid var(--note-code-block-button-separator-color);
  border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
}

.code-block__more-icon {
  display: inline-flex;
  flex: none;
}

.code-block__more-icon svg {
  width: 18px;
  height: 18px;
}

/* --------------------------------------------------------------------------
More menu
-------------------------------------------------------------------------- */

/* Styled like the app's other overflow menus (see the whiteboard's BoardMenu).
   Hangs below the kebab button, right edge lined up with the shell's. */
.code-block__more-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: -1px;
  z-index: 40;

  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 210px;
  padding: var(--menu-padding);
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  user-select: none;
}

/* Menu rows: plain action items and settings rows share one look. */
.code-block__more-item,
.code-block__switch-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--menu-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.code-block__more-item:hover,
.code-block__switch-row:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

/* A settings row: an icon and label on the left, a toggle switch on the right. */
.code-block__switch-row {
  justify-content: space-between;
  gap: 16px;
}

/* Divider between the menu's sections. */
.code-block__more-sep {
  flex: none;
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}

.code-block__more-label {
  display: flex;
  align-items: center;
  gap: 10px;
}

.code-block__more-item-icon {
  display: inline-flex;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover (fill = currentColor) */
  transition-property: color;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.code-block__more-item:hover .code-block__more-item-icon,
.code-block__switch-row:hover .code-block__more-item-icon {
  color: inherit;
}

/* The switch track; flips color and slides the thumb when on. */
.code-block__switch {
  position: relative;
  flex: none;
  width: 30px;
  height: 17px;
  border-radius: var(--radius-full);
  background: var(--switch-track-background);
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.code-block__switch.is-on {
  background: var(--switch-track-background-checked);
}

.code-block__switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--switch-thumb-background);
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.code-block__switch.is-on .code-block__switch-thumb {
  transform: translateX(13px);
}

/* --------------------------------------------------------------------------
Plain text
-------------------------------------------------------------------------- */

/* Same colour as a comment in the highlighted languages (see main.css), but
   upright. */
pre.is-plain-text {
  color: var(--note-code-block-syntax-comment-color);
}

/* --------------------------------------------------------------------------
Line numbers
-------------------------------------------------------------------------- */

/* The number column: wide enough for the highest line number (digits set by the
   view) plus a little room either side. Digits are ~0.6em wide in the code's
   0.9rem monospace, so 0.6rem per digit leaves a small margin. */
pre.has-line-numbers {
  --_code-line-number-width: calc(18px + var(--_code-line-digits, 1) * 0.6rem);
  --_code-pad-left: calc(var(--_code-line-number-width) + 16px);
  position: relative;
  padding-left: var(--_code-pad-left);
}

/* Without wrapping, the left padding belongs to the scrolling <code> (see
   .no-line-wrap above), so code slides under the numbers when scrolled. Each
   number then covers the whole padding with the block's background. With no
   wrapping every row has its own number, so these covers join into a solid
   column. */
pre.has-line-numbers.no-line-wrap {
  padding-left: 0;
}

pre.has-line-numbers.no-line-wrap :deep(.code-block__line-number) {
  width: var(--_code-pad-left);
  padding-right: 16px;
  background: var(--note-code-block-background);
}

/* --------------------------------------------------------------------------
Line wrap off
-------------------------------------------------------------------------- */

/* Without wrapping, long lines scroll sideways. The scroll sits on the <code>
   rather than the <pre>: the line numbers are positioned against the <pre>,
   outside the scrolling element, so they stay put while the code scrolls.

   The scrollbar runs along the block's bottom edge, rounded with its corners,
   so it reads as part of the block. So the <pre>'s left, right and bottom
   padding move onto the <code>, letting it reach the block's edges. The rules for
   .has-line-numbers further down set --_code-pad-left. */
/* Chromium doesn't clip an element's own scrollbar to its border-radius, so the
   <pre> clips instead: overflow hidden here rounds the scrollbar's ends with
   the block's corners. */
pre.no-line-wrap {
  overflow: hidden;
  padding-right: 0;
  padding-bottom: 0;
  padding-left: 0;
}

pre.no-line-wrap :deep(code) {
  display: block;
  overflow-x: auto;
  overflow-y: hidden;
  padding-right: 25px;
  padding-bottom: 25px;
  padding-left: var(--_code-pad-left, 25px);
}

/* The scrollbar thumb matches the timeline block's (TimelineView.vue), but the
   track blends into the block: the code block's own background, no divider. */
pre.no-line-wrap :deep(code)::-webkit-scrollbar {
  height: 12px;
}

pre.no-line-wrap :deep(code)::-webkit-scrollbar-track {
  background: var(--note-code-block-background);
}

pre.no-line-wrap :deep(code)::-webkit-scrollbar-thumb {
  border: 3px solid var(--note-code-block-background);
  border-radius: var(--radius-sm);
  background: var(--scrollbar-thumb-background);
}

pre.no-line-wrap :deep(code)::-webkit-scrollbar-thumb:hover {
  background: var(--scrollbar-thumb-background-hover);
}

/* One number per line (a widget decoration, see lineNumbers.ts). Absolutely
   positioned into the padding with no `top`, so it keeps the vertical position
   of the line start it sits at, even when the line above wraps. */
pre.has-line-numbers :deep(.code-block__line-number) {
  position: absolute;
  left: 0;
  box-sizing: border-box;
  width: var(--_code-line-number-width);
  color: var(--note-code-block-line-number-text-color);
  font-style: normal;
  font-weight: normal;
  text-align: right;
  user-select: none;
  pointer-events: none;
}

/* Touch screens: there is no hover to show the tools on. */
@media (hover: none) {
  .code-block__tools {
    opacity: 1;
  }
}
</style>
