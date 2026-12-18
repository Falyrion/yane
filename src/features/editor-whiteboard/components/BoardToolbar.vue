<script setup lang="ts">

import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import BoardToolFlyout from '@/features/editor-whiteboard/components/BoardToolFlyout.vue'
import ToolIcon from '@/features/editor-whiteboard/components/ToolIcon.vue'
import ToolPencil from '@/features/editor-whiteboard/components/ToolPencil.vue'
import { isLineTool, isShapeTool, LINES, SHAPES } from '@/features/editor-whiteboard/components/toolChoices'
import { PagePicker } from '@/features/pages'
import type { ItemStyle } from '@/features/editor-whiteboard/items/types'
import type { StyleSettings, ToolName } from '@/features/editor-whiteboard/tools/boardSession'
import type { PageType } from '@/features/pages'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// The board's toolbar: picks the active tool, shows a drawing tool's settings in a
// flyout, and fires undo and redo. It owns no drawing state: the canvas passes the current
// values in and reacts to what's emitted.
//
// The shapes, lines and arrows share one button. Which one it draws is picked in its
// flyout, and the button shows the last one used.

const props = defineProps<{
  // The board this is on, which can't link to itself.
  pageUuid: string
  tool: ToolName
  canUndo: boolean
  canRedo: boolean
  penColor: string
  highlighterColor: string
  stickyNoteColor: string
  styleSettings: StyleSettings
}>()

const emit = defineEmits<{
  'update:tool': [tool: ToolName]
  'update:style': [patch: Partial<ItemStyle>]
  previewStyle: [patch: Partial<ItemStyle>]
  addImage: []
  linkPage: [page: { uuid: string, type: PageType }]
  undo: []
  redo: []
}>()

// The pencils in the tray, with the translation key of their label. The one without a
// tool is a placeholder for now.
const PENCILS: { name: 'pen' | 'marker' | 'highlighter' | 'eraser', label: string, tool?: ToolName }[] = [
  { name: 'pen', label: 'editorWhiteboard.toolbar.pencil', tool: 'pen' },
  // { name: 'marker', label: 'Marker (not available yet)' },
  { name: 'highlighter', label: 'editorWhiteboard.toolbar.highlighter', tool: 'highlighter' },
  { name: 'eraser', label: 'editorWhiteboard.toolbar.eraser', tool: 'eraser' },
]

const pencilColors = computed<Record<string, string>>(() => ({
  pen: props.penColor,
  marker: '#f97316',
  highlighter: props.highlighterColor,
}))

// Which tool the shapes button draws; follows the tool when one of its tools is active,
// otherwise holds the last choice.
const isShapesTool = (tool: ToolName) => isShapeTool(tool) || isLineTool(tool)
const activeShape = ref<ToolName>(SHAPES[0].value)
const shapesActive = computed(() => isShapesTool(props.tool))
const activeShapeLabel = computed(() => {
  const choice = [...SHAPES, ...LINES].find((s) => s.value === activeShape.value)
  return choice ? t(choice.label) : t('editorWhiteboard.toolbar.shapes')
})

watch(
  () => props.tool,
  (t) => {
    if (isShapesTool(t)) activeShape.value = t
  },
  { immediate: true },
)

// ---------------------------------------------------------------------------
// Tool flyout
// ---------------------------------------------------------------------------

// How far above the tray it floats, which clears the tip of a raised pencil, and how
// close it may come to the edges of the board.
const FLYOUT_GAP = 26
const FLYOUT_MARGIN = 12

// The translation key of the flyout's heading, for the tools that have one.
const HEADINGS: Partial<Record<ToolName, string>> = {
  pen: 'editorWhiteboard.toolbar.headings.pen',
  highlighter: 'editorWhiteboard.toolbar.headings.highlighter',
  text: 'editorWhiteboard.toolbar.headings.text',
  stickyNote: 'editorWhiteboard.toolbar.headings.stickyNote',
}

function toolHeading(tool: ToolName): string | undefined {
  const key = HEADINGS[tool]
  return key ? t(key) : undefined
}

const toolbarEl = ref<HTMLElement | null>(null)
const toolsEl = ref<HTMLElement | null>(null)
const flyoutRef = ref<InstanceType<typeof BoardToolFlyout> | null>(null)
const flyoutOpen = ref(false)
const flyoutStyle = ref<Record<string, string>>({})
let boardObserver: ResizeObserver | undefined

// The shapes share a button, and so a flyout: picking another one keeps it open.
const activeButton = computed(() => (shapesActive.value ? 'shapes' : props.tool))

// The Eraser has no settings. The Select tool has none here either: what's selected is
// styled from the popup beside it (SelectionMenu.vue).
const flyoutHasContent = computed(() => (
  props.tool !== 'select' && (shapesActive.value || props.styleSettings.settings.length > 0)
))
const flyoutShown = computed(() => flyoutOpen.value && flyoutHasContent.value)

// The first click on a tool selects it, and each click after that toggles its flyout.
function pressTool(tool: ToolName) {
  if (tool === props.tool || (shapesActive.value && isShapesTool(tool))) {
    flyoutOpen.value = !flyoutOpen.value && flyoutHasContent.value
  } else {
    emit('update:tool', tool)
  }
}

// Also covers the tool changing by shortcut.
watch(activeButton, () => {
  flyoutOpen.value = false
  pagePickerOpen.value = false
})

// On a narrow board the tools scroll sideways, so a tool picked by shortcut may be out of view.
function revealActiveTool() {
  const tools = toolsEl.value
  const anchor = tools?.querySelector(`[data-flyout-anchor="${activeButton.value}"]`)
  if (!tools || !anchor) return

  const view = tools.getBoundingClientRect()
  const box = anchor.getBoundingClientRect()
  if (box.left < view.left) tools.scrollLeft -= view.left - box.left
  else if (box.right > view.right) tools.scrollLeft += box.right - view.right
}

watch(activeButton, revealActiveTool, { flush: 'post' })

// A mouse wheel only turns up and down, and the tools have no scrollbar to drag.
function onToolsWheel(e: WheelEvent) {
  const tools = toolsEl.value
  if (!tools || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
  tools.scrollLeft += e.deltaY
  e.preventDefault()
}

// ---------------------------------------------------------------------------
// Page search, for adding a link to a page
// ---------------------------------------------------------------------------

const pagePickerEl = ref<HTMLElement | null>(null)
const pagePickerOpen = ref(false)
const pagePickerStyle = ref<Record<string, string>>({})

function chooseLinkedPage(page: { uuid: string, type: PageType }) {
  pagePickerOpen.value = false
  emit('linkPage', page)
}

function onDocKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') pagePickerOpen.value = false
}

// ---------------------------------------------------------------------------
// Placing what floats above the tools
// ---------------------------------------------------------------------------

// Centered over its button, unless that would push it off the board.
function placedAbove(panel: HTMLElement, anchorName: string): Record<string, string> | null {
  const toolbar = toolbarEl.value
  const board = toolbar?.parentElement
  const anchor = toolbar?.querySelector(`[data-flyout-anchor="${anchorName}"]`)
  if (!toolbar || !board || !anchor) return null

  const toolbarBox = toolbar.getBoundingClientRect()
  const boardBox = board.getBoundingClientRect()
  const anchorBox = anchor.getBoundingClientRect()
  const centered = anchorBox.left + anchorBox.width / 2 - panel.offsetWidth / 2
  const rightmost = boardBox.right - FLYOUT_MARGIN - panel.offsetWidth
  const left = Math.max(boardBox.left + FLYOUT_MARGIN, Math.min(centered, rightmost))

  return {
    left: `${left - toolbarBox.left}px`,
    bottom: `${toolbarBox.bottom - anchorBox.top + FLYOUT_GAP}px`,
    maxHeight: `${anchorBox.top - FLYOUT_GAP - FLYOUT_MARGIN - boardBox.top}px`,
  }
}

function placeFloating() {
  const flyout = flyoutRef.value?.$el as HTMLElement | undefined
  const flyoutPlace = flyout && placedAbove(flyout, activeButton.value)
  if (flyoutPlace) flyoutStyle.value = flyoutPlace

  const pickerPlace = pagePickerEl.value && placedAbove(pagePickerEl.value, 'linkPage')
  if (pickerPlace) pagePickerStyle.value = pickerPlace
}

watch([flyoutShown, activeButton, pagePickerOpen], placeFloating, { flush: 'post' })

// Close what's floating on any press outside it. Capture phase, so it also sees presses
// that the canvas captures for itself. A press on the button that opened it is left
// alone, because its click toggles it.
function onDocPointerDown(e: PointerEvent) {
  const target = e.target as Element
  if (!flyoutRef.value?.$el.contains(target) && !target.closest('.board-toolbar [aria-pressed="true"]')) flyoutOpen.value = false
  if (!pagePickerEl.value?.contains(target) && !target.closest('[data-flyout-anchor="linkPage"]')) pagePickerOpen.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('keydown', onDocKeyDown)
  boardObserver = new ResizeObserver(placeFloating)
  boardObserver.observe(toolbarEl.value!.parentElement!)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('keydown', onDocKeyDown)
  boardObserver?.disconnect()
})

</script>

<template>
  <div ref="toolbarEl" class="board-toolbar">
    <div ref="toolsEl" class="board-toolbar__tools" role="toolbar" :aria-label="t('editorWhiteboard.toolbar.label')" @scroll.passive="placeFloating" @wheel="onToolsWheel">

      <!-- ----------------------------------------------------------------------------------------
      Select
      ----------------------------------------------------------------------------------------- -->

      <!-- Tool buttons don't take the focus, so toggling a flyout doesn't commit text being typed. -->
      <div class="board-toolbar__anchor" data-flyout-anchor="select">
        <button
          type="button"
          class="board-toolbar__btn"
          :class="{ 'is-active': tool === 'select' }"
          :title="t('editorWhiteboard.toolbar.selectTitle')"
          :aria-label="t('editorWhiteboard.toolbar.selectTitle')"
          :aria-pressed="tool === 'select'"
          @mousedown.prevent
          @click="pressTool('select')"
        >
          <ToolIcon name="select" />
          <span class="board-toolbar__label">{{ t('editorWhiteboard.toolbar.select') }}</span>
        </button>
      </div>

      <span class="board-toolbar__sep" aria-hidden="true" />

      <!-- ----------------------------------------------------------------------------------------
      Pencils: they stand in the tray, and the one in use rises out of it.
      ----------------------------------------------------------------------------------------- -->

      <div class="board-toolbar__anchor board-toolbar__anchor--pencils">
        <button
          v-for="pencil in PENCILS"
          :key="pencil.name"
          type="button"
          class="board-toolbar__pencil"
          :class="{ 'is-active': tool === pencil.tool }"
          :title="t(pencil.label)"
          :aria-label="t(pencil.label)"
          :aria-pressed="tool === pencil.tool"
          :aria-disabled="!pencil.tool"
          :data-flyout-anchor="pencil.tool"
          @mousedown.prevent
          @click="pencil.tool && pressTool(pencil.tool)"
        >
          <span class="board-toolbar__pencil-tab" aria-hidden="true" />
          <ToolPencil :name="pencil.name" :color="pencilColors[pencil.name]" />
        </button>
      </div>

      <span class="board-toolbar__sep" aria-hidden="true" />

      <!-- ----------------------------------------------------------------------------------------
      Shapes, lines and arrows
      ----------------------------------------------------------------------------------------- -->

      <div class="board-toolbar__anchor" data-flyout-anchor="shapes">
        <button
          type="button"
          class="board-toolbar__btn board-toolbar__btn--settings"
          :class="{ 'is-active': shapesActive }"
          :title="activeShapeLabel"
          :aria-label="t('editorWhiteboard.toolbar.shapes')"
          :aria-pressed="shapesActive"
          @mousedown.prevent
          @click="pressTool(activeShape)"
        >
          <ToolIcon :name="activeShape" />
          <span class="board-toolbar__label">{{ t('editorWhiteboard.toolbar.shapes') }}</span>
          <ToolIcon v-if="shapesActive" class="board-toolbar__chevron" name="chevron" :size="16" />
        </button>
      </div>

      <!-- ----------------------------------------------------------------------------------------
      Text
      ----------------------------------------------------------------------------------------- -->

      <div class="board-toolbar__anchor" data-flyout-anchor="text">
        <button
          type="button"
          class="board-toolbar__btn board-toolbar__btn--settings"
          :class="{ 'is-active': tool === 'text' }"
          :title="t('editorWhiteboard.toolbar.textTitle')"
          :aria-label="t('editorWhiteboard.toolbar.textTitle')"
          :aria-pressed="tool === 'text'"
          @mousedown.prevent
          @click="pressTool('text')"
        >
          <ToolIcon name="text" />
          <span class="board-toolbar__label">{{ t('editorWhiteboard.toolbar.text') }}</span>
          <ToolIcon v-if="tool === 'text'" class="board-toolbar__chevron" name="chevron" :size="16" />
        </button>
      </div>

      <!-- ----------------------------------------------------------------------------------------
      Sticky notes
      ----------------------------------------------------------------------------------------- -->

      <div class="board-toolbar__anchor" data-flyout-anchor="stickyNote">
        <button
          type="button"
          class="board-toolbar__btn board-toolbar__btn--settings"
          :class="{ 'is-active': tool === 'stickyNote' }"
          :title="t('editorWhiteboard.toolbar.stickyNoteTitle')"
          :aria-label="t('editorWhiteboard.toolbar.stickyNoteTitle')"
          :aria-pressed="tool === 'stickyNote'"
          @mousedown.prevent
          @click="pressTool('stickyNote')"
        >
          <ToolIcon name="stickyNote" :color="stickyNoteColor" />
          <span class="board-toolbar__label">{{ t('editorWhiteboard.toolbar.stickyNote') }}</span>
          <ToolIcon v-if="tool === 'stickyNote'" class="board-toolbar__chevron" name="chevron" :size="16" />
        </button>
      </div>

      <!-- ----------------------------------------------------------------------------------------
      Media files
      ----------------------------------------------------------------------------------------- -->

      <div class="board-toolbar__anchor">
        <button type="button" class="board-toolbar__btn" :title="t('editorWhiteboard.toolbar.addImageTitle')" :aria-label="t('editorWhiteboard.toolbar.addImage')" @click="emit('addImage')">
          <ToolIcon name="image" />
          <span class="board-toolbar__label">{{ t('editorWhiteboard.toolbar.media') }}</span>
        </button>
      </div>

      <!-- ----------------------------------------------------------------------------------------
      Link note page
      ----------------------------------------------------------------------------------------- -->

      <div class="board-toolbar__anchor" data-flyout-anchor="linkPage">
        <button
          type="button"
          class="board-toolbar__btn"
          :class="{ 'is-active': pagePickerOpen }"
          :title="t('editorWhiteboard.toolbar.linkPage')"
          :aria-label="t('editorWhiteboard.toolbar.linkPageLabel')"
          :aria-expanded="pagePickerOpen"
          @click="pagePickerOpen = !pagePickerOpen"
        >
          <ToolIcon name="note" view-box="0 0 24 24" />
          <span class="board-toolbar__label">{{ t('editorWhiteboard.toolbar.linkPage') }}</span>
        </button>
      </div>

      <span class="board-toolbar__sep" aria-hidden="true" />

      <!-- ----------------------------------------------------------------------------------------
      Undo and redo
      ----------------------------------------------------------------------------------------- -->

      <div class="board-toolbar__anchor board-toolbar__anchor--icons">
        <button type="button" class="board-toolbar__btn board-toolbar__btn--icon" :title="t('editorWhiteboard.toolbar.undoTitle')" :aria-label="t('editorWhiteboard.toolbar.undo')" :disabled="!canUndo" @click="emit('undo')">
          <ToolIcon name="undo" :size="20" />
        </button>
        <button type="button" class="board-toolbar__btn board-toolbar__btn--icon" :title="t('editorWhiteboard.toolbar.redoTitle')" :aria-label="t('editorWhiteboard.toolbar.redo')" :disabled="!canRedo" @click="emit('redo')">
          <ToolIcon name="redo" :size="20" />
        </button>
      </div>

    </div>

    <!-- ----------------------------------------------------------------------------------------
    The active tool's settings
    ----------------------------------------------------------------------------------------- -->

    <BoardToolFlyout
      v-if="flyoutShown"
      ref="flyoutRef"
      :style="flyoutStyle"
      :state="styleSettings"
      :tool="tool"
      :heading="toolHeading(tool)"
      @change="emit('update:style', $event)"
      @preview="emit('previewStyle', $event)"
      @update:tool="emit('update:tool', $event)"
    />

    <!-- ----------------------------------------------------------------------------------------
    The page search
    ----------------------------------------------------------------------------------------- -->

    <div v-if="pagePickerOpen" ref="pagePickerEl" class="board-toolbar__page-picker" :style="pagePickerStyle">
      <PagePicker :exclude-uuid="pageUuid" @choose="chooseLinkedPage" />
    </div>
  </div>
</template>

<style scoped>
.board-toolbar {
  box-sizing: border-box;
  background: var(--toolbar-background);
  border-radius: var(--toolbar-radius);
  box-shadow: var(--toolbar-shadow);
  font-size: var(--font-size-md);
  user-select: none;
}

/* One row, which scrolls sideways when the board is too narrow for it. Scrolling also clips
   upwards, so the row reaches up past the tray to leave room for the pencils. That strip
   mustn't catch presses meant for the board, so only the tools themselves take them. */
.board-toolbar__tools {
  display: flex;
  align-items: center;
  margin-top: -20px;
  padding: 20px 10px 0;
  border-radius: 0 0 var(--radius-2xl) var(--radius-2xl);
  overflow: auto hidden;
  scrollbar-width: none;
  pointer-events: none;
}

.board-toolbar__tools > * {
  pointer-events: auto;
}

.board-toolbar__anchor {
  flex: none;
  height: 68px;
  display: flex;
  align-items: center;
}

.board-toolbar__anchor--pencils {
  align-items: flex-end;
  gap: 2px;
}

.board-toolbar__anchor--icons {
  gap: 2px;
}

/* A tool: an icon above its name. */
.board-toolbar__btn {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 60px;
  height: 52px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--toolbar-button-text-color);
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.board-toolbar__btn--icon {
  width: 44px;
  height: 44px;
}

.board-toolbar__label {
  font-size: var(--font-size-2xs);
  font-weight: 500;
}

/* A tool with more settings shows a small caret in its top-right corner while active,
   pointing at where its flyout opens. It sits over the button, so the button keeps its
   width and the tools beside it don't move when the active tool changes. */
.board-toolbar__btn--settings {
  position: relative;
}

.board-toolbar__chevron {
  position: absolute;
  top: 1px;
  right: 1px;
  opacity: 0.8;
  pointer-events: none;
}

.board-toolbar__btn:hover:not(:disabled) {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
  box-shadow: var(--toolbar-button-shadow-hover);
  transform: translateY(calc(-1 * var(--whiteboard-toolbar-button-offset-hover)));
}

.board-toolbar__btn.is-active,
.board-toolbar__btn.is-active:hover:not(:disabled) {
  background: var(--toolbar-button-background-selected);
  color: var(--toolbar-button-text-color-selected);
}

.board-toolbar__btn:disabled {
  opacity: 0.5;
  cursor: default;
}

/* Keyboard focus: the same ring as buttons in a note (main.css). Drawn inside,
   since the scrolling row clips anything outside a button. A pencil rings its tab. */
.board-toolbar__btn:focus-visible,
.board-toolbar__pencil:focus-visible .board-toolbar__pencil-tab {
  outline: 2px solid var(--focus-ring-color);
  outline-offset: -2px;
}

.board-toolbar__pencil:focus-visible {
  outline: none;
}

/* A pencil pokes out of the top of the tray, and is cut off at the bottom of it. */
.board-toolbar__pencil {
  position: relative;
  flex: none;
  display: flex;
  justify-content: center;
  width: 46px;
  height: 88px;
  padding: 0;
  border: 0;
  background: transparent;
  overflow: hidden;
  cursor: pointer;
}

.board-toolbar__pencil[aria-disabled='true'] {
  cursor: default;
}

.board-toolbar__pencil svg {
  position: relative;
  flex: none;
  transform: translateY(22px);
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.board-toolbar__pencil:not(.is-active, [aria-disabled='true']):hover svg {
  transform: translateY(9px);
}

.board-toolbar__pencil.is-active svg {
  transform: none;
}

.board-toolbar__pencil-tab {
  position: absolute;
  inset: 20px 2px 0;
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
}

.board-toolbar__pencil.is-active .board-toolbar__pencil-tab {
  background: var(--toolbar-button-background-selected);
}

.board-toolbar__page-picker {
  position: absolute;
  display: flex;
  box-shadow: var(--popover-shadow);
  border-radius: var(--radius-xl);
}

.board-toolbar__sep {
  flex: none;
  width: 1px;
  height: 36px;
  margin: 0 8px;
  background: var(--toolbar-separator-color);
  opacity: 0.35;
}
</style>
