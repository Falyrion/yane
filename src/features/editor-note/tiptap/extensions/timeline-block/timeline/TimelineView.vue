<script setup lang="ts">
// -----------------------------------------------------------------------
// TimelineView
//
// The timeline itself, independent of Tiptap: a header (title, time scale, Today,
// add), a two-row date bar, the body with one coloured bar per item, and the
// horizontal scrollbar below. The date bar and the body share one scroll
// container, so they always line up.
//
// It holds no data of its own: every edit is emitted as the whole new value
// (update:title / update:scale / update:items), and the parent stores it.
// Only the selection and the scroll position live here.
// -----------------------------------------------------------------------

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TimelineScaleMenu from './TimelineScaleMenu.vue'
import TimelineItemMenu from './TimelineItemMenu.vue'
import { PagePicker, useFilesStore, type PageNode } from '@/features/pages'
import { civilDate, formatDate, todayDayNumber, type TimelineDate } from './dates'
import {
  colorValue,
  itemDates,
  newItemId,
  nextLane,
  placeItem,
  TIMELINE_COLORS,
  type PlacedItem,
  type TimelineColor,
  type TimelineItem,
} from './items'
import { BAR_HEIGHT, bodyHeight, LANE_HEIGHT, layoutBars } from './layout'
import { dragItem, type DragMode } from './drag'
import {
  dayAtX,
  fitScale,
  floorDay,
  stepScale,
  nextBoundary,
  scaleById,
  timelineCells,
  timelineRange,
  xOfDay,
  type ScaleId,
  type TimelineRange,
  type Unit,
} from './scales'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// `currentPageId`: the page the timeline is on, which an item can't link to.
const props = defineProps<{ title: string; scale: ScaleId; items: TimelineItem[]; currentPageId: string | null }>()
const emit = defineEmits<{
  'update:title': [title: string]
  'update:scale': [scale: ScaleId]
  'update:items': [items: TimelineItem[]]
  // An item's linked page was opened (double-click, or Open in its menu).
  openPage: [uuid: string]
  // Undo / redo pressed on one of the timeline's buttons, which the editor itself
  // doesn't see (it ignores key presses from controls inside a block).
  undo: []
  redo: []
}>()

// Heights above the body, in px: the header, then both date bar rows. Must match
// the CSS below; the empty state and the item menu are placed with them.
const HEAD_HEIGHT = 48
const DATE_BAR_HEIGHT = 56
// The item menu's width (TimelineItemMenu) and its distance from the block's edges.
const MENU_WIDTH = 240
const MENU_MARGIN = 8
// The page picker's width (PagePicker).
const PICKER_WIDTH = 360
// Room left before the first item when the timeline opens on it.
const START_MARGIN = 24

const today = todayDayNumber()

const root = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
const itemMenu = ref<InstanceType<typeof TimelineItemMenu> | null>(null)

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function placeAll(items: TimelineItem[]): PlacedItem[] {
  return items.map(placeItem).filter((entry): entry is PlacedItem => entry !== null)
}

// The item being dragged as it looks right now, shown in place of the stored one
// until the drop (see Dragging bars).
const preview = ref<TimelineItem | null>(null)
const shownItems = computed(() => {
  const moving = preview.value
  return moving ? props.items.map((item) => (item.id === moving.id ? moving : item)) : props.items
})

const scaleDef = computed(() => scaleById(props.scale))
const placed = computed(() => placeAll(props.items))
// From the stored items only, so the timeline doesn't stretch under a drag.
const range = computed(() => timelineRange(scaleDef.value, today, placed.value))
const dateBar = computed(() => timelineCells(scaleDef.value, range.value, today))
const bars = computed(() => layoutBars(placeAll(shownItems.value), range.value))
const bodyH = computed(() => bodyHeight(nextLane(shownItems.value)))
const isDays = computed(() => scaleDef.value.bottom.kind === 'day')
const todayVisible = computed(() => today >= range.value.start && today < range.value.end)
const todayX = computed(() => xOfDay(range.value, today + 0.5))

function barStyle(bar: (typeof bars.value)[number]) {
  return {
    left: `${bar.left}px`,
    width: `${bar.width}px`,
    top: `${bar.top}px`,
    background: colorValue(bar.item.color),
  }
}

function barTip(item: TimelineItem): string {
  const tip = t('editorNote.timeline.barTip', { title: item.title || t('common.untitled'), dates: itemDates(item) })
  if (!item.pageId) return tip
  const page = pageOf(item)
  return page
    ? t('editorNote.timeline.barTipPage', { tip, page: page.title || t('common.untitled') })
    : t('editorNote.timeline.barTipDeleted', { tip })
}

// ---------------------------------------------------------------------------
// Title
// ---------------------------------------------------------------------------

const titleDraft = ref(props.title)
watch(
  () => props.title,
  (title) => {
    titleDraft.value = title
  },
)

function commitTitle() {
  const title = titleDraft.value.trim()
  if (title !== props.title) emit('update:title', title)
}

function onTitleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    ;(event.target as HTMLInputElement).blur()
  } else if (event.key === 'Escape') {
    titleDraft.value = props.title
    ;(event.target as HTMLInputElement).blur()
  }
}

// ---------------------------------------------------------------------------
// Scrolling
// ---------------------------------------------------------------------------

const scrollX = ref(0)
const viewWidth = ref(0)

function onScroll() {
  scrollX.value = scroller.value?.scrollLeft ?? 0
}

// Scroll so `day` sits `fraction` of the way across the visible part, `offset` px
// further right.
function scrollToDay(day: number, fraction: number, offset = 0, smooth = false) {
  const el = scroller.value
  if (!el) return
  const left = xOfDay(range.value, day) - el.clientWidth * fraction - offset
  el.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'auto' })
}

// The day in the middle of the visible part.
function centerDay(): number {
  const el = scroller.value
  return el ? dayAtX(range.value, el.scrollLeft + el.clientWidth / 2) : today
}

// Where the timeline opens: on today when it's empty or today falls among the
// items, else on the first item (a history of ancient Rome opens on Rome).
function scrollToStart() {
  const spans = placed.value
  if (spans.length === 0) return scrollToDay(today, 0.35)
  const first = Math.min(...spans.map((span) => span.startDay))
  const last = Math.max(...spans.map((span) => span.endDay))
  if (todayVisible.value && today >= first && today < last) return scrollToDay(today, 0.35)
  scrollToDay(first, 0, START_MARGIN)
}

function goToToday() {
  scrollToDay(today, 0.35, 0, true)
}

// A day to keep in place across a change of scale: `offset` px from the visible
// part's left edge. Picking a scale keeps the middle of the view, zooming with the
// wheel the day under the pointer, and fitting the items the first item. A scale
// that arrives some other way (undo) opens like the timeline does.
let keepAnchor: { day: number; offset: number } | null = null

function changeScale(id: ScaleId, anchor: { day: number; offset: number }) {
  if (id === props.scale) return
  keepAnchor = anchor
  emit('update:scale', id)
}

function setScale(id: ScaleId) {
  changeScale(id, { day: centerDay(), offset: (scroller.value?.clientWidth ?? 0) / 2 })
}

watch(
  () => props.scale,
  () => {
    if (keepAnchor) scrollToDay(keepAnchor.day, 0, keepAnchor.offset)
    else scrollToStart()
    keepAnchor = null
    onScroll()
  },
  { flush: 'post' },
)

// Fit all items: the finest scale they all fit on, with the first one at the left.
function fitItems() {
  const spans = placed.value
  const el = scroller.value
  if (spans.length === 0 || !el) return
  const first = Math.min(...spans.map((span) => span.startDay))
  const last = Math.max(...spans.map((span) => span.endDay))
  const fit = fitScale(last - first, el.clientWidth - 2 * START_MARGIN)
  if (fit.id === props.scale) scrollToDay(first, 0, START_MARGIN, true)
  else changeScale(fit.id, { day: first, offset: START_MARGIN })
}

// ---------------------------------------------------------------------------
// Wheel
// ---------------------------------------------------------------------------
// Ctrl / Cmd + wheel, and a trackpad pinch (which arrives as one), step through the
// scales, keeping the day under the pointer in place. Shift + wheel scrolls
// sideways. A plain wheel scrolls the page as usual.

// Wheel movement per scale step, in px. A mouse notch is about 100; a pinch sends
// many small amounts, which add up.
const WHEEL_STEP = 60
// A pause that starts a new gesture, in ms.
const WHEEL_PAUSE = 200
// Pixels per line for wheels that report lines (Firefox).
const LINE_HEIGHT = 16

let wheelTotal = 0
let wheelTimer = 0

function wheelDelta(event: WheelEvent, value: number): number {
  return event.deltaMode === WheelEvent.DOM_DELTA_LINE ? value * LINE_HEIGHT : value
}

function onWheel(event: WheelEvent) {
  const el = scroller.value
  if (!el || dragState) return

  if (event.ctrlKey || event.metaKey) {
    // Also keeps the browser from zooming the whole page.
    event.preventDefault()
    wheelTotal += wheelDelta(event, event.deltaY)
    window.clearTimeout(wheelTimer)
    wheelTimer = window.setTimeout(() => (wheelTotal = 0), WHEEL_PAUSE)
    if (Math.abs(wheelTotal) < WHEEL_STEP) return
    // Up or pinching out zooms in: a finer scale.
    const next = stepScale(props.scale, wheelTotal < 0 ? -1 : 1)
    wheelTotal = 0
    if (!next) return
    const box = el.getBoundingClientRect()
    const offset = Math.min(Math.max(0, event.clientX - box.left), el.clientWidth)
    changeScale(next.id, { day: dayAtX(range.value, el.scrollLeft + offset), offset })
    return
  }

  // Shift + a vertical wheel: sideways. Left alone when the browser already turned
  // it sideways (deltaX), or there's nothing to scroll.
  if (event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX) && el.scrollWidth > el.clientWidth) {
    event.preventDefault()
    el.scrollLeft += wheelDelta(event, event.deltaY)
  }
}

// When an edit moves the timeline's start on the same scale (an item added before
// it), shift the scroll position along so nothing on screen jumps.
watch(
  range,
  (next: TimelineRange, previous: TimelineRange | undefined) => {
    const el = scroller.value
    if (!el || !previous || next.pxPerDay !== previous.pxPerDay || next.start === previous.start) return
    el.scrollLeft += (previous.start - next.start) * next.pxPerDay
    onScroll()
  },
  { flush: 'post' },
)

// ---------------------------------------------------------------------------
// Selection and the item menu
// ---------------------------------------------------------------------------

const selectedId = ref<string | null>(null)
const selectedItem = computed(() => props.items.find((item) => item.id === selectedId.value) ?? null)
const selectedBar = computed(() => bars.value.find((bar) => bar.item.id === selectedId.value) ?? null)

// Under the selected bar, kept inside the block.
const menuStyle = computed(() => {
  const bar = selectedBar.value
  if (!bar) return null
  const maxLeft = Math.max(MENU_MARGIN, viewWidth.value - MENU_WIDTH - MENU_MARGIN)
  const left = Math.min(Math.max(MENU_MARGIN, bar.left - scrollX.value), maxLeft)
  return { left: `${left}px`, top: `${HEAD_HEIGHT + DATE_BAR_HEIGHT + bar.top + BAR_HEIGHT + 8}px` }
})

function select(id: string) {
  if (selectedId.value !== id) linkingId.value = null
  selectedId.value = id
}

function deselect() {
  selectedId.value = null
  linkingId.value = null
}

function onDocPointerDown(event: PointerEvent) {
  if (!selectedId.value) return
  if (root.value && event.target instanceof Node && root.value.contains(event.target)) return
  deselect()
}

// ---------------------------------------------------------------------------
// Linked pages
// ---------------------------------------------------------------------------
// An item can link to a page by uuid. The page's title and icon are looked up in
// the page tree whenever they're shown; a link whose page was deleted stays, shown
// as such, until it's removed. Double-clicking a linked bar opens the page.

const filesStore = useFilesStore()

// The linked page, or null when there's no link or the page is gone.
function pageOf(item: TimelineItem): PageNode | null {
  return item.pageId ? filesStore.findPage(item.pageId) : null
}

// The item whose page is being picked; the picker shows in place of its menu.
const linkingId = ref<string | null>(null)

// Where the picker sits: like the item menu, but wider.
const pickerStyle = computed(() => {
  const bar = selectedBar.value
  if (!bar) return null
  const maxLeft = Math.max(MENU_MARGIN, viewWidth.value - PICKER_WIDTH - MENU_MARGIN)
  const left = Math.min(Math.max(MENU_MARGIN, bar.left - scrollX.value), maxLeft)
  return { left: `${left}px`, top: `${HEAD_HEIGHT + DATE_BAR_HEIGHT + bar.top + BAR_HEIGHT + 8}px` }
})

function startLinking() {
  linkingId.value = selectedId.value
}

function linkPage({ uuid }: { uuid: string }) {
  const id = linkingId.value
  linkingId.value = null
  if (id) updateItem(id, { pageId: uuid })
}

function unlinkPage() {
  const id = selectedId.value
  if (!id) return
  emit(
    'update:items',
    props.items.map((item) => {
      if (item.id !== id) return item
      const { pageId: _removed, ...rest } = item
      return rest
    }),
  )
}

function openLinkedPage(item: TimelineItem | null) {
  const page = item ? pageOf(item) : null
  if (page) emit('openPage', page.uuid)
}

// Esc cancels a drag, else clears the selection. Delete / Backspace delete the
// selected item, unless they're typing in one of the timeline's fields. Undo and
// redo go to the editor.
function onKeydown(event: KeyboardEvent) {
  const inField = event.target instanceof HTMLElement && !!event.target.closest('input, textarea, select')
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !inField && !dragState) {
    const key = event.key.toLowerCase()
    if (key === 'z' || key === 'y') {
      event.preventDefault()
      if (key === 'y' || event.shiftKey) emit('redo')
      else emit('undo')
      return
    }
  }
  if (event.key === 'Escape') {
    if (dragState) {
      event.stopPropagation()
      endDrag(false)
    } else if (linkingId.value) {
      linkingId.value = null
    } else {
      deselect()
    }
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId.value && !dragState) {
    if (inField) return
    event.preventDefault()
    remove()
  }
}

// ---------------------------------------------------------------------------
// Dragging bars
// ---------------------------------------------------------------------------
// Press a bar and drag to move it (sideways: its dates; up and down: its row), or
// drag one of its ends to change that date. The bar follows as a preview and the
// item is written once, on release, so a drag is one undo step. Dragging near the
// timeline's left or right edge scrolls it. Esc cancels.

// How far a press has to move to count as a drag rather than a click, in px.
const DRAG_THRESHOLD = 3
// Distance from the timeline's edges where a drag scrolls it, in px, and the
// fastest that scrolling goes, in px per frame.
const AUTO_SCROLL_EDGE = 40
const AUTO_SCROLL_SPEED = 18
// Bars narrower than this have no resize handles; they can only be moved.
const MIN_RESIZE_WIDTH = 24

interface DragState {
  mode: DragMode
  pointerId: number
  original: TimelineItem
  startX: number
  startY: number
  startScroll: number
  x: number
  y: number
  moved: boolean
}

let dragState: DragState | null = null
// What's being dragged, once the press has moved far enough (for the cursor).
const dragMode = ref<DragMode | null>(null)
// Swallows the click that follows the release of a drag.
let suppressClick = false
let autoScrollFrame = 0

function onBarPointerDown(event: PointerEvent, item: TimelineItem) {
  if (event.button !== 0 || dragState) return
  suppressClick = false
  const target = event.target as HTMLElement
  const mode: DragMode = target.closest('.timeline__handle--start')
    ? 'start'
    : target.closest('.timeline__handle--end')
      ? 'end'
      : 'move'
  const scroll = scroller.value?.scrollLeft ?? 0
  dragState = {
    mode,
    pointerId: event.pointerId,
    original: item,
    startX: event.clientX,
    startY: event.clientY,
    startScroll: scroll,
    x: event.clientX,
    y: event.clientY,
    moved: false,
  }
  // On the window, so the drag carries on wherever the pointer goes.
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragUp)
  window.addEventListener('pointercancel', onDragCancel)
}

function updatePreview() {
  const drag = dragState
  if (!drag) return
  const dx = drag.x - drag.startX + (scroller.value?.scrollLeft ?? 0) - drag.startScroll
  const lanes = drag.mode === 'move' ? Math.round((drag.y - drag.startY) / LANE_HEIGHT) : 0
  preview.value = dragItem(drag.original, drag.mode, dx / range.value.pxPerDay, lanes, scaleDef.value, nextLane(props.items))
}

function onDragMove(event: PointerEvent) {
  const drag = dragState
  if (!drag || event.pointerId !== drag.pointerId) return
  drag.x = event.clientX
  drag.y = event.clientY
  if (!drag.moved) {
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < DRAG_THRESHOLD) return
    drag.moved = true
    dragMode.value = drag.mode
    selectedId.value = drag.original.id
    autoScrollFrame = requestAnimationFrame(autoScroll)
  }
  updatePreview()
}

function autoScroll() {
  const drag = dragState
  const el = scroller.value
  if (!drag || !el) return
  const box = el.getBoundingClientRect()
  let speed = 0
  if (drag.x < box.left + AUTO_SCROLL_EDGE) {
    speed = -AUTO_SCROLL_SPEED * Math.min(1, (box.left + AUTO_SCROLL_EDGE - drag.x) / AUTO_SCROLL_EDGE)
  } else if (drag.x > box.right - AUTO_SCROLL_EDGE) {
    speed = AUTO_SCROLL_SPEED * Math.min(1, (drag.x - box.right + AUTO_SCROLL_EDGE) / AUTO_SCROLL_EDGE)
  }
  if (speed !== 0) {
    const before = el.scrollLeft
    el.scrollLeft += speed
    if (el.scrollLeft !== before) updatePreview()
  }
  autoScrollFrame = requestAnimationFrame(autoScroll)
}

// Ends a drag, writing the item when `commit` and it actually changed.
function endDrag(commit: boolean) {
  const drag = dragState
  if (!drag) return
  dragState = null
  cancelAnimationFrame(autoScrollFrame)
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragUp)
  window.removeEventListener('pointercancel', onDragCancel)
  const result = preview.value
  preview.value = null
  dragMode.value = null
  if (!drag.moved) return
  suppressClick = true
  const { original } = drag
  if (!commit || !result) return
  if (result.start === original.start && result.end === original.end && result.lane === original.lane) return
  emit(
    'update:items',
    props.items.map((item) => (item.id === result.id ? result : item)),
  )
}

function onDragUp(event: PointerEvent) {
  if (dragState && event.pointerId === dragState.pointerId) endDrag(true)
}

function onDragCancel(event: PointerEvent) {
  if (dragState && event.pointerId === dragState.pointerId) endDrag(false)
}

function onBarClick(id: string) {
  if (suppressClick) {
    suppressClick = false
    return
  }
  select(id)
}

// The new dates beside the bar while it's dragged.
const dragLabel = computed(() => {
  const moving = preview.value
  if (!dragMode.value || !moving) return null
  const bar = bars.value.find((entry) => entry.item.id === moving.id)
  if (!bar) return null
  const maxLeft = Math.max(MENU_MARGIN, viewWidth.value - 220)
  const left = Math.min(Math.max(MENU_MARGIN, bar.left - scrollX.value), maxLeft)
  return {
    text: itemDates(moving),
    style: { left: `${left}px`, top: `${HEAD_HEIGHT + DATE_BAR_HEIGHT + bar.top - 30}px` },
  }
})

// ---------------------------------------------------------------------------
// Edits
// ---------------------------------------------------------------------------

function updateItem(id: string, patch: Partial<TimelineItem>) {
  emit(
    'update:items',
    props.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
  )
}

function rename(id: string, title: string) {
  const item = props.items.find((entry) => entry.id === id)
  if (item && item.title !== title) updateItem(id, { title })
}

function setColor(color: TimelineColor) {
  if (selectedId.value) updateItem(selectedId.value, { color })
}

function setDates(id: string, start: string, end: string) {
  const item = props.items.find((entry) => entry.id === id)
  if (item && (item.start !== start || item.end !== end)) updateItem(id, { start, end })
}

function duplicate() {
  const source = selectedItem.value
  if (!source) return
  const copy: TimelineItem = { ...source, id: newItemId(), lane: nextLane(props.items) }
  emit('update:items', [...props.items, copy])
  selectedId.value = copy.id
}

function remove() {
  const id = selectedId.value
  if (!id) return
  selectedId.value = null
  emit(
    'update:items',
    props.items.filter((item) => item.id !== id),
  )
}

// A date as precise as the scale shows: a day, a month, or a year.
function dateFor(day: number, unit: Unit): TimelineDate {
  const date = civilDate(day)
  if (unit.kind === 'day') return date
  if (unit.kind === 'month') return { year: date.year, month: date.month }
  return { year: date.year }
}

// A new, unnamed item in a new row, in the middle of the view: a week on the days
// scale, else one column. Its name field is focused so it can be typed right away.
async function addItem() {
  const unit = scaleDef.value.bottom
  const start = floorDay(centerDay(), unit)
  const after = unit.kind === 'day' ? start + 7 : nextBoundary(start, unit)
  const item: TimelineItem = {
    id: newItemId(),
    title: '',
    start: formatDate(dateFor(start, unit)),
    end: formatDate(dateFor(after - 1, unit)),
    lane: nextLane(props.items),
    color: TIMELINE_COLORS[props.items.length % TIMELINE_COLORS.length].id,
  }
  emit('update:items', [...props.items, item])
  selectedId.value = item.id
  await nextTick()
  itemMenu.value?.focusTitle()
}

// ---------------------------------------------------------------------------
// Printing ("Export as PDF")
// ---------------------------------------------------------------------------
// A printed page can't scroll, so the PDF shows the part that's on screen: for the
// print, the scrolling is swapped for a shift of the content by the same amount,
// and put back afterwards. Done straight on the DOM, as the print is laid out as
// soon as the beforeprint handlers return.

let printScroll: number | null = null

function onBeforePrint() {
  const el = scroller.value
  const content = inner.value
  if (!el || !content) return
  printScroll = el.scrollLeft
  el.classList.add('is-printing')
  content.style.transform = `translateX(${-printScroll}px)`
  el.scrollLeft = 0
}

function onAfterPrint() {
  const el = scroller.value
  const content = inner.value
  if (!el || !content || printScroll === null) return
  el.classList.remove('is-printing')
  content.style.transform = ''
  el.scrollLeft = printScroll
  printScroll = null
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

let resizeObserver: ResizeObserver | null = null
// Whether the timeline has been scrolled to where it opens. A node view is mounted
// before it's attached to the page, when it can't scroll yet, so this waits for
// the first time the block has a size.
let opened = false

onMounted(() => {
  if (root.value) {
    resizeObserver = new ResizeObserver(() => {
      viewWidth.value = root.value?.clientWidth ?? 0
      if (!opened && viewWidth.value > 0) {
        opened = true
        scrollToStart()
        onScroll()
      }
    })
    resizeObserver.observe(root.value)
  }
  document.addEventListener('pointerdown', onDocPointerDown)
  window.addEventListener('beforeprint', onBeforePrint)
  window.addEventListener('afterprint', onAfterPrint)
})

onBeforeUnmount(() => {
  endDrag(false)
  resizeObserver?.disconnect()
  document.removeEventListener('pointerdown', onDocPointerDown)
  window.removeEventListener('beforeprint', onBeforePrint)
  window.removeEventListener('afterprint', onAfterPrint)
})
</script>

<template>
  <div
    ref="root"
    class="timeline"
    :class="{ 'is-moving': dragMode === 'move', 'is-resizing': dragMode === 'start' || dragMode === 'end' }"
    @keydown="onKeydown"
    @wheel="onWheel"
  >
    <div class="timeline__head">
      <!-- data-drag-handle-anchor: the note's block handle lines up with the title. -->
      <label class="timeline__title" data-drag-handle-anchor>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M160-720h360v80H160v-80Zm200 200h440v80H360v-80ZM240-320h320v80H240v-80Z"/></svg>
        <input
          v-model="titleDraft"
          class="timeline__title-input"
          type="text"
          :placeholder="t('editorNote.timeline.untitled')"
          :aria-label="t('editorNote.timeline.titleLabel')"
          @blur="commitTitle"
          @keydown="onTitleKeydown"
        />
      </label>

      <!-- The header's controls close the item menu, so it never sits under the
           time scale menu. -->
      <div class="timeline__tools" @pointerdown="deselect">
        <TimelineScaleMenu :scale="scale" @select="setScale" />
        <button type="button" class="timeline__btn" :disabled="!todayVisible" :title="t('editorNote.timeline.todayTitle')" @click="goToToday">
          {{ t('editorNote.timeline.today') }}
        </button>
        <button
          type="button"
          class="timeline__btn timeline__btn--icon"
          :disabled="items.length === 0"
          :aria-label="t('editorNote.timeline.fitLabel')"
          :title="t('editorNote.timeline.fitTitle')"
          @click="fitItems"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M120-600v-240h240v80H200v160h-80Zm480-160v-80h240v240h-80v-160H600ZM120-120v-240h80v160h160v80H120Zm480 0v-80h160v-160h80v240H600Z"/></svg>
        </button>
        <button type="button" class="timeline__btn timeline__btn--icon" :aria-label="t('editorNote.timeline.addItem')" :title="t('editorNote.timeline.addItem')" @click="addItem">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z"/></svg>
        </button>
      </div>
    </div>

    <div ref="scroller" class="timeline__scroll" @scroll.passive="onScroll">
      <div ref="inner" class="timeline__inner" :style="{ width: `${range.width}px` }">
        <div class="timeline__groups">
          <div
            v-for="group in dateBar.groups"
            :key="group.left"
            class="timeline__group"
            :style="{ width: `${group.width}px` }"
          >
            <span class="timeline__group-label">{{ group.label }}</span>
          </div>
        </div>

        <div class="timeline__cells">
          <div
            v-for="cell in dateBar.cells"
            :key="cell.start"
            class="timeline__cell"
            :class="{ 'is-start': !isDays, 'is-weekend': cell.weekend }"
            :style="{ width: `${cell.width}px` }"
          >
            <span :class="{ 'timeline__today-pill': cell.today }">{{ cell.label }}</span>
          </div>
        </div>

        <div class="timeline__body" :style="{ height: `${bodyH}px` }" @click="deselect">
          <div class="timeline__columns" aria-hidden="true">
            <div
              v-for="cell in dateBar.cells"
              :key="cell.start"
              class="timeline__column"
              :class="{ 'is-weekend': cell.weekend }"
              :style="{ width: `${cell.width}px` }"
            ></div>
          </div>

          <div v-if="todayVisible" class="timeline__today" :style="{ left: `${todayX}px` }" aria-hidden="true"></div>

          <template v-for="bar in bars" :key="bar.item.id">
            <button
              type="button"
              class="timeline__bar"
              :class="{ 'is-selected': bar.item.id === selectedId }"
              :style="barStyle(bar)"
              :title="barTip(bar.item)"
              :aria-label="barTip(bar.item)"
              :aria-pressed="bar.item.id === selectedId"
              @pointerdown="onBarPointerDown($event, bar.item)"
              @click.stop="onBarClick(bar.item.id)"
              @dblclick.stop="openLinkedPage(bar.item)"
            >
              <span v-if="bar.width >= MIN_RESIZE_WIDTH" class="timeline__handle timeline__handle--start" aria-hidden="true"></span>
              <template v-if="bar.labelInside">
                <span v-if="bar.item.title" class="timeline__bar-label">{{ bar.item.title }}</span>
                <svg
                  v-if="bar.item.pageId"
                  class="timeline__bar-link"
                  :class="{ 'is-dead': !pageOf(bar.item) }"
                  viewBox="0 -960 960 960"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="m256-240-56-56 384-384H240v-80h480v480h-80v-344L256-240Z" />

                </svg>
              </template>
              <span v-if="bar.width >= MIN_RESIZE_WIDTH" class="timeline__handle timeline__handle--end" aria-hidden="true"></span>
            </button>
            <span
              v-if="bar.labelOutside"
              class="timeline__bar-outside"
              :style="{ left: `${bar.left + bar.width + 8}px`, top: `${bar.top}px` }"
              aria-hidden="true"
            >
              {{ bar.item.title }}
              <svg
                v-if="bar.item.pageId"
                class="timeline__bar-link"
                :class="{ 'is-dead': !pageOf(bar.item) }"
                viewBox="0 -960 960 960"
                fill="currentColor"
              >
                <path d="m256-240-56-56 384-384H240v-80h480v480h-80v-344L256-240Z" />
              </svg>
            </span>
          </template>
        </div>
      </div>
    </div>

    <div
      v-if="items.length === 0"
      class="timeline__empty"
      :style="{ top: `${HEAD_HEIGHT + DATE_BAR_HEIGHT}px`, height: `${bodyH}px` }"
    >
      <span>{{ t('editorNote.timeline.empty') }}</span>
      <button type="button" class="timeline__btn timeline__btn--filled" @click="addItem">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z"/></svg>
        {{ t('editorNote.timeline.addItem') }}
      </button>
    </div>

    <div v-if="dragLabel" class="timeline__drag-label" :style="dragLabel.style" aria-live="polite">
      {{ dragLabel.text }}
    </div>

    <div
      v-if="selectedItem && linkingId === selectedItem.id && pickerStyle && !dragMode"
      class="timeline__item-menu"
      :style="pickerStyle"
    >
      <PagePicker :exclude-uuid="currentPageId" @choose="linkPage" />
    </div>

    <TimelineItemMenu
      v-else-if="selectedItem && menuStyle && !dragMode"
      ref="itemMenu"
      class="timeline__item-menu"
      :style="menuStyle"
      :item="selectedItem"
      :dates="itemDates(selectedItem)"
      :page="pageOf(selectedItem)"
      @rename="rename"
      @dates="setDates"
      @color="setColor"
      @duplicate="duplicate"
      @remove="remove"
      @link="startLinking"
      @unlink="unlinkPage"
      @open-page="openLinkedPage(selectedItem)"
    />
  </div>
</template>

<style scoped>
.timeline {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  border: var(--note-framed-block-border);
  border-radius: var(--note-block-radius);
  background: var(--note-timeline-background);
  color: var(--note-text-color);
  font-family: inherit;
  user-select: none;
}

/* ------------------------------------------------------------------------
Header
------------------------------------------------------------------------ */

.timeline__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  height: 48px;
  padding: 0 8px 0 14px;
  border-bottom: 1px solid var(--note-timeline-border-color);
}

.timeline__title {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.timeline__title svg {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--note-timeline-muted-text-color);
}

.timeline__title-input {
  flex: 1;
  min-width: 0;
  padding: 4px 6px;
  margin-left: -6px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  outline: none;
  background: transparent;
  color: var(--note-timeline-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  font-weight: 500;
  user-select: text;
}

.timeline__title-input:hover {
  border-color: var(--note-timeline-title-input-border-color-hover);
}

.timeline__title-input:focus {
  border-color: var(--note-timeline-title-input-border-color-focus);
}

.timeline__title-input::placeholder {
  color: var(--note-timeline-muted-text-color);
}

.timeline__tools {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}

.timeline__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 30px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--control-text-color);
  font-family: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.timeline__btn:hover:not(:disabled) {
  background: var(--control-background-hover);
  color: var(--control-text-color-hover);
}

.timeline__btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.timeline__btn--icon {
  padding: 0;
}

.timeline__btn--filled {
  background: var(--note-timeline-control-background);
  color: var(--note-timeline-text-color);
}

.timeline__btn svg {
  width: 18px;
  height: 18px;
}

/* ------------------------------------------------------------------------
Scrolling area: date bar and body
------------------------------------------------------------------------ */

.timeline__scroll {
  overflow-x: auto;
  overflow-y: hidden;
  border-radius: 0 0 calc(var(--note-block-radius) - 1px) calc(var(--note-block-radius) - 1px);
}

.timeline__scroll::-webkit-scrollbar {
  height: 12px;
}

.timeline__scroll::-webkit-scrollbar-track {
  border-top: 1px solid var(--note-timeline-border-color);
  background: var(--note-timeline-scrollbar-track-background);
}

.timeline__scroll::-webkit-scrollbar-thumb {
  border: 3px solid var(--note-timeline-scrollbar-track-background);
  border-radius: var(--radius-sm);
  background: var(--scrollbar-thumb-background);
}

.timeline__scroll::-webkit-scrollbar-thumb:hover {
  background: var(--scrollbar-thumb-background-hover);
}

/* While printing: the content is shifted instead of scrolled (see onBeforePrint). */
.timeline__scroll.is-printing {
  overflow: hidden;
}

.timeline__inner {
  position: relative;
}

.timeline__groups {
  display: flex;
  height: 26px;
}

/* `clip`, not `hidden`: it doesn't make the group a scroll container, so the label
   inside can stick to the timeline's left edge while its group is in view. */
.timeline__group {
  display: flex;
  flex: none;
  align-items: center;
  box-sizing: border-box;
  overflow: clip;
  border-left: 1px solid var(--note-timeline-border-color);
  color: var(--note-timeline-text-color);
  font-size: var(--font-size-xs);
  font-weight: 600;
  white-space: nowrap;
}

.timeline__group:first-child {
  border-left: 0;
}

.timeline__group-label {
  position: sticky;
  left: 0;
  padding: 0 10px;
}

.timeline__cells {
  display: flex;
  box-sizing: border-box;
  height: 30px;
  border-bottom: 1px solid var(--note-timeline-border-color);
}

.timeline__cell {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  overflow: hidden;
  border-left: 1px solid var(--note-timeline-grid-line-color);
  color: var(--note-timeline-muted-text-color);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.timeline__cell.is-start {
  justify-content: flex-start;
  padding-left: 8px;
}

.timeline__cell.is-weekend,
.timeline__column.is-weekend {
  background: var(--note-timeline-weekend-background);
}

.timeline__today-pill {
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: var(--note-timeline-today-marker-color);
  color: var(--note-timeline-today-pill-text-color);
  font-weight: 600;
}

.timeline__body {
  position: relative;
  overflow: hidden;
}

.timeline__columns {
  position: absolute;
  inset: 0;
  display: flex;
}

.timeline__column {
  flex: none;
  box-sizing: border-box;
  height: 100%;
  border-left: 1px solid var(--note-timeline-grid-line-color);
}

.timeline__today {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 1;
  width: 2px;
  margin-left: -1px;
  background: var(--note-timeline-today-marker-color);
  pointer-events: none;
}

.timeline__today::before {
  content: '';
  position: absolute;
  top: 0;
  left: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--note-timeline-today-marker-color);
}

/* ------------------------------------------------------------------------
Bars
------------------------------------------------------------------------ */

.timeline__bar {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--note-timeline-bar-text-color);
  font-family: inherit;
  font-size: var(--font-size-sm);
  font-weight: 500;
  text-align: left;
  cursor: grab;
  touch-action: none;
  transition-property: filter;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.timeline__bar:hover {
  filter: brightness(1.15);
}

/* Resize zones at both ends, with a small grip that shows on hover. */
.timeline__handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 8px;
  cursor: ew-resize;
}

.timeline__handle--start {
  left: 0;
}

.timeline__handle--end {
  right: 0;
}

.timeline__handle::after {
  content: '';
  position: absolute;
  top: 7px;
  width: 4px;
  height: 14px;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--note-timeline-bar-handle-background) 75%, transparent);  /* Grip on the colored bar */
  opacity: 0;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.timeline__handle--start::after {
  left: 3px;
}

.timeline__handle--end::after {
  right: 3px;
}

.timeline__bar:hover .timeline__handle::after,
.timeline__bar.is-selected .timeline__handle::after {
  opacity: 1;
}

/* While dragging, the cursor stays the same wherever it goes over the timeline. */
.timeline.is-moving,
.timeline.is-moving * {
  cursor: grabbing !important;
}

.timeline.is-resizing,
.timeline.is-resizing * {
  cursor: ew-resize !important;
}

.timeline.is-moving .timeline__bar.is-selected {
  filter: brightness(1.15);
  box-shadow: var(--note-timeline-bar-shadow-pressed);  /* Lifted while it moves */
}

.timeline__drag-label {
  position: absolute;
  z-index: 30;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background: var(--note-timeline-drag-label-background);
  box-shadow: var(--note-timeline-drag-label-shadow);
  color: var(--note-timeline-drag-label-text-color);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
}

.timeline__bar:focus-visible,
.timeline__bar.is-selected {
  outline: 2px solid var(--note-timeline-bar-ring-color-selected);
  outline-offset: 2px;
}

/* Marks an item that opens a page on double-click; faded when the page is gone. */
.timeline__bar-link {
  flex: none;
  width: 14px;
  height: 14px;
}

.timeline__bar .timeline__bar-label + .timeline__bar-link,
.timeline__bar-outside .timeline__bar-link {
  margin-left: 5px;
}

.timeline__bar-link.is-dead {
  opacity: 0.45;
}

.timeline__bar-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.timeline__bar-outside {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  height: 28px;
  color: var(--note-timeline-text-color);
  font-size: var(--font-size-sm);
  white-space: nowrap;
  pointer-events: none;
}

/* ------------------------------------------------------------------------
Empty state and item menu
------------------------------------------------------------------------ */

.timeline__empty {
  position: absolute;
  right: 0;
  left: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--note-timeline-muted-text-color);
  font-size: var(--font-size-sm);
}

.timeline__item-menu {
  position: absolute;
  z-index: 30;
}
</style>
