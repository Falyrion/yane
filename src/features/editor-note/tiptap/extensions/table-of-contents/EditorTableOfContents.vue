<script setup>
// -----------------------------------------------------------------------
// EditorTableOfContents
//
// A table-of-contents mini-map, fixed to the right edge of the
// note. At rest it's a column of short horizontal bars, one per heading, its
// width set by the heading's depth (deeper = shorter), the current section
// brighter. Hovering the strip swaps the bars for a panel listing the heading
// titles; clicking a bar or a title scrolls that heading into view.
//
// The heading data comes from the headless table-of-contents extension (see
// TableOfContents.ts), handed in as `items`, it re-emits on edits and on
// scroll, so `isActive` tracks the section you're reading.
//
// Both the strip and the panel stay inside the note area (below the page's
// TopBar, above the window's bottom edge), however many headings there are:
//   - the strip sits centered on 30% of the window height, pushed down or up to
//     stay inside; when it is taller than the area, its bars move closer together;
//   - the panel shows at most MAX_VISIBLE_ROWS titles (fewer when the area is
//     shorter) and scrolls the rest. It is centered on the strip, again pushed
//     to stay inside, and opens scrolled to the section you're reading.
// -----------------------------------------------------------------------

import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { scrollHeadingIntoView } from './scrollToHeading'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps({
  editor: { type: Object, default: null },
  items: { type: Array, default: () => [] },
})

// At most this many titles show at once; a longer outline scrolls.
const MAX_VISIBLE_ROWS = 12
// Space kept free between the strip/panel and the note area's edges.
const FRAME_MARGIN = 16
// Bar geometry: matches .toc__bar's height; the gap shrinks down to the minimum
// before a very long outline no longer fits (and the strip is cut off).
const BAR_HEIGHT = 3
const BAR_GAP = 10
const MIN_BAR_GAP = 3
// The strip's resting centre, as a share of the window height.
const STRIP_ANCHOR = 0.3

const rootEl = ref(null)
const panelEl = ref(null)

// Whether the titles panel is showing (see openNow / scheduleClose).
const open = ref(false)
let closeTimer

// ---------------------------------------------------------------------------
// The area the strip and panel must stay in, in viewport pixels
// ---------------------------------------------------------------------------

const frame = ref({ top: FRAME_MARGIN, bottom: window.innerHeight - FRAME_MARGIN, viewport: window.innerHeight })

// The note's scroll area below its sticky TopBar; the whole window as a fallback.
function measureFrame() {
  const viewport = window.innerHeight
  const area = rootEl.value?.closest('.main-content')
  if (!area) {
    frame.value = { top: FRAME_MARGIN, bottom: viewport - FRAME_MARGIN, viewport }
    return
  }
  const rect = area.getBoundingClientRect()
  const topBar = area.querySelector('.top-bar')
  const top = topBar ? topBar.getBoundingClientRect().bottom : rect.top
  frame.value = { top: top + FRAME_MARGIN, bottom: rect.bottom - FRAME_MARGIN, viewport }
}

const frameHeight = computed(() => Math.max(0, frame.value.bottom - frame.value.top))

// `value` moved into [low, high]; `low` wins when the range is empty.
function clamp(value, low, high) {
  return Math.max(low, Math.min(value, high))
}

// Re-measure when the note area changes size (window resize, sidebar toggle).
let resizeObserver = null
watch(rootEl, (el) => {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!el) return
  measureFrame()
  const area = el.closest('.main-content')
  if (!area) return
  resizeObserver = new ResizeObserver(() => {
    measureFrame()
    if (open.value) placePanel()
  })
  resizeObserver.observe(area)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  clearTimeout(closeTimer)
})

// ---------------------------------------------------------------------------
// Strip
// ---------------------------------------------------------------------------

const barGap = computed(() => {
  const count = props.items.length
  if (count < 2) return BAR_GAP
  const fitting = (frameHeight.value - count * BAR_HEIGHT) / (count - 1)
  return clamp(fitting, MIN_BAR_GAP, BAR_GAP)
})

const stripHeight = computed(() => {
  const count = props.items.length
  const natural = count * BAR_HEIGHT + Math.max(0, count - 1) * barGap.value
  return Math.min(natural, frameHeight.value)
})

const stripTop = computed(() =>
  clamp(
    frame.value.viewport * STRIP_ANCHOR - stripHeight.value / 2,
    frame.value.top,
    frame.value.bottom - stripHeight.value,
  ),
)

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

// The panel's top relative to the strip's top (the panel is positioned inside it).
const panelOffset = ref(0)

// Centre the panel on the strip, kept inside the area. Its height is read from
// the DOM: it is always rendered (only hidden while closed), with its max-height
// already applied.
function placePanel() {
  const panel = panelEl.value
  if (!panel) return
  const height = panel.offsetHeight
  const top = clamp(stripTop.value + stripHeight.value / 2 - height / 2, frame.value.top, frame.value.bottom - height)
  panelOffset.value = top - stripTop.value
}

// Bring the section you're reading into the middle of a scrolling panel.
function scrollActiveRowIntoView() {
  const panel = panelEl.value
  const row = panel?.querySelector('.toc__row.is-active')
  if (!row) return
  panel.scrollTop = row.offsetTop - (panel.clientHeight - row.offsetHeight) / 2
}

// While open, edits can add or remove titles, which changes the panel's height.
watch(
  () => props.items.length,
  () => {
    if (open.value) nextTick(placePanel)
  },
)

// Open on hover, with a short close delay so crossing the gap from the bars onto
// the titles panel (whose own mouseenter cancels the timer) doesn't dismiss it,
// same pattern as the bubble-menu fly-outs.
function openNow() {
  clearTimeout(closeTimer)
  if (open.value) return
  measureFrame()
  open.value = true
  nextTick(() => {
    placePanel()
    scrollActiveRowIntoView()
  })
}

function scheduleClose() {
  clearTimeout(closeTimer)
  closeTimer = setTimeout(() => {
    open.value = false
  }, 120)
}

// Bar width by heading depth: h1 widest, deeper levels progressively shorter,
// clamped so a very deep heading still shows a stub. Right-aligned (see CSS) so
// the bars form a staircase against the edge.
function barWidth(level) {
  return `${Math.max(8, 20 - (level - 1) * 6)}px`
}

// Indent a title row by its depth so the panel reads as an outline. Starts from
// the row's base left padding (10px, matching the bubble-menu items) and adds a
// step per level.
function rowIndent(level) {
  return `${10 + (level - 1) * 12}px`
}

function scrollTo(item) {
  // The extension hands us the live heading element; bring it just below the
  // sticky TopBar in the note's scroll container (see scrollToHeading for the
  // webview-specific details). Shared with the in-document TOC block.
  scrollHeadingIntoView(item)
}
</script>

<template>
  <div
    v-if="items.length"
    ref="rootEl"
    class="toc"
    :class="{ 'is-open': open }"
    :style="{ top: `${stripTop}px` }"
    @mouseenter="openNow"
    @mouseleave="scheduleClose"
  >
    <!-- Resting state: the bar mini-map. -->
    <div
      class="toc__bars"
      aria-hidden="true"
      :style="{ gap: `${barGap}px`, maxHeight: `${frameHeight}px` }"
    >
      <span
        v-for="item in items"
        :key="item.id"
        class="toc__bar"
        :class="{ 'is-active': item.isActive }"
        :style="{ width: barWidth(item.level) }"
        @click="scrollTo(item)"
      />
    </div>

    <!-- Hover state: the heading titles. -->
    <div
      ref="panelEl"
      class="toc__panel"
      :style="{
        top: `${panelOffset}px`,
        '--toc-panel-max-rows': MAX_VISIBLE_ROWS,
        '--toc-panel-room': `${frameHeight}px`,
      }"
      @mouseenter="openNow"
      @mouseleave="scheduleClose"
    >
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="toc__row"
        :class="{ 'is-active': item.isActive }"
        :style="{ paddingLeft: rowIndent(item.level) }"
        :title="item.textContent"
        @click="scrollTo(item)"
      >
        {{ item.textContent || t('editorNote.toc.untitledHeading') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* `top` is set inline (see stripTop): the strip stays inside the note area. */
.toc {
  position: fixed;
  right: 30px;
  z-index: 20;
  /* The resting hover target is just the bars; the panel overflows leftward. */
}

/* --------------------------------------------------------------------------
Bars on the side
-------------------------------------------------------------------------- */

/* `gap` and `max-height` are set inline (see barGap): bars move closer together
   in a long outline, and the strip is cut off past the note area. */
.toc__bars {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  overflow: hidden;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.toc__bar {
  flex: none;
  height: 3px; /* BAR_HEIGHT in the script */
  border-radius: var(--radius-lg);
  background: var(--note-table-of-contents-bar-background);
  opacity: 0.55;
  cursor: pointer;
  transition-property: opacity, background;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.toc__bar:hover {
  opacity: 1;
}

.toc__bar.is-active {
  background: var(--note-table-of-contents-bar-background-selected);
  opacity: 1;
}

/* Hide the bars while the titles panel is open so the two don't overlap. */
.toc.is-open .toc__bars {
  opacity: 0;
  pointer-events: none;
}

/* --------------------------------------------------------------------------
Popup menu
-------------------------------------------------------------------------- */

/* `top` is set inline (see placePanel): centred on the strip, inside the note
   area. At most --toc-panel-max-rows rows tall (plus the panel's own padding above
   and below), and never taller than the area (--toc-panel-room); the rest scrolls. */
.toc__panel {
  position: absolute;
  right: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box; /* the max-height below includes the padding */
  min-width: 180px;
  max-width: 280px;
  max-height: min(
    calc(var(--toc-panel-max-rows) * var(--menu-item-height) + 2 * var(--menu-padding)),
    var(--toc-panel-room)
  );
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--menu-padding);
  border-radius: var(--radius-2xl);
  background: var(--popover-background);
  box-shadow: var(--popover-shadow);
  font-size: var(--font-size-md);

  /* Fade/slide in on open. */
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateX(6px);
  transition-property: opacity, transform, visibility;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* Thin, theme-matched scrollbar, the same as the slash menu's (see
   SlashCommandList.vue). The track is inset top/bottom so the bar clears the
   15px rounded corners instead of being clipped by them. */
.toc__panel::-webkit-scrollbar {
  width: 8px;
}

.toc__panel::-webkit-scrollbar-track {
  margin: 14px 0;
  background: transparent;
}

.toc__panel::-webkit-scrollbar-thumb {
  background: var(--menu-scrollbar-thumb-background);
  border-radius: var(--radius-xs);
}

.toc.is-open .toc__panel {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translateX(0);
}

/* Rows mirror the app's other menus, same colors, radius and transitions
   (see NoteMenu.vue .note-menu__item). `flex: none` keeps each row at its full
   height: shrinkable rows (overflow: hidden lets them) were squeezed until
   unreadable instead of the panel scrolling. */
.toc__row {
  flex: none;
  display: block;
  width: 100%;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  /* One line of text, centred in the row's height (a block, so no flex to centre it). */
  line-height: var(--menu-item-height);
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;

  /* Ease the hover highlight in/out instead of snapping instantly. */
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.toc__row:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.toc__row.is-active {
  /* background: var(--menu-item-background-selected, #4442b8); */
  color: var(--menu-item-text-color-hover);  /* No accent fill, so not the selected color */
  font-weight: 600;
  transition-property: background-color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

/* --------------------------------------------------------------------------
Size specific settings
-------------------------------------------------------------------------- */

/* Avoid overlapping the content column on narrow windows. */
@media (max-width: 960px) {
  .toc {
    display: none;
  }
}
</style>
