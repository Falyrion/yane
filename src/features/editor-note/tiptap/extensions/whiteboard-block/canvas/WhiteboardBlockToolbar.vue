<script setup>
// -----------------------------------------------------------------------
// WhiteboardBlockToolbar
//
// Presentational toolbar for the whiteboard canvas: picks the active tool and
// what it draws with, toggles the canvas grid, and fires
// export/clear. It owns no drawing state, the canvas passes the current values
// in and reacts to the emitted changes.
//
// The tools that draw with a style (the pen, the shapes and text) show a chevron
// while active, which opens that tool's flyout: its color, and for the pen and
// shapes its thickness and line style. The shapes flyout also picks which shape
// is drawn (lines and arrows count as shapes and share the one button, like the
// full whiteboard's toolbar). A style applies to what's drawn next with that tool;
// elements already on the canvas keep theirs.
//
// Only one flyout is open at a time, the `openMenu` holds which: a tool's settings
// ('pen' | 'shape' | 'text') or the More menu ('more'). And any press outside it
// closes it.
// -----------------------------------------------------------------------

import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import ToolIcon from './ToolIcon.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps({
  tool: { type: String, default: 'pen' },
  // What each kind of tool draws with: { pen, shape, text }, each a { color,
  // strokeWidth?, lineStyle? } (text has a color only).
  styles: { type: Object, required: true },
  showGrid: { type: Boolean, default: false },
})

const emit = defineEmits([
  'update:tool',
  // { group: 'pen' | 'shape' | 'text', patch: { color? | strokeWidth? | lineStyle? } }
  'update:style',
  'update:showGrid',
  'export',
  'clear',
])

// The shapes, which share one button and its flyout. Lines and arrows are shapes
// too, listed after the box shapes. Each with the translation key of its name.
const SHAPES = [
  { value: 'roundedRect', label: 'editorNote.sketch.shapes.roundedRect' },
  { value: 'rect', label: 'editorNote.sketch.shapes.rect' },
  { value: 'ellipse', label: 'editorNote.sketch.shapes.ellipse' },
  { value: 'triangle', label: 'editorNote.sketch.shapes.triangle' },
  { value: 'diamond', label: 'editorNote.sketch.shapes.diamond' },
  { value: 'hexagon', label: 'editorNote.sketch.shapes.hexagon' },
  { value: 'star', label: 'editorNote.sketch.shapes.star' },
  { value: 'arrow', label: 'editorNote.sketch.lines.arrow' },
  { value: 'doubleArrow', label: 'editorNote.sketch.lines.doubleArrow' },
  { value: 'line', label: 'editorNote.sketch.lines.line' },
]

// Fixed palettes. The canvas's default color and stroke width are among them, so
// the active swatch/size is highlighted on first open.
const COLORS = [
  '#ef4444',  // Red
  '#f97316',  // Orange
  '#eab308',  // Yellow
  '#22c55e',  // Green
  '#14b8a6',  // Teal
  '#3b82f6',  // Blue
  '#6366f1',  // Indigo
  '#a855f7',  // Purple
  '#ec4899',  // Pink
  '#9ca3af',  // Gray
  '#e0e0e0',  // Default grey
  '#000000',  // Black
  '#ffffff',  // White
]
const SIZES = [1, 3, 5, 8, 14]
// These double as CSS border-top-style values, so the preview needs no mapping.
const LINE_STYLES = ['solid', 'dashed', 'dotted']

const isShapesTool = (t) => SHAPES.some((s) => s.value === t)

// Which shape the shapes button draws; follows the tool when a shape is active,
// otherwise holds the last choice. The rounded rectangle until another is picked.
const activeShape = ref('roundedRect')
watch(
  () => props.tool,
  (t) => {
    if (isShapesTool(t)) activeShape.value = t
  },
  { immediate: true },
)

const shapeGroupActive = computed(() => isShapesTool(props.tool))
const activeShapeLabel = computed(
  () => SHAPES.find((s) => s.value === activeShape.value)?.label ?? 'editorNote.sketch.shape',
)

// The style-group of the active tool ('pen' | 'shape' | 'text'), or null for the
// tools without a style (select, eraser).
const activeGroup = computed(() => {
  if (props.tool === 'pen' || props.tool === 'text') return props.tool
  return shapeGroupActive.value ? 'shape' : null
})

// The pill's thickness is the stroke width itself (capped so it can't outgrow
// the button), so the set reads directly as thin→thick.
const pillThickness = (w) => Math.min(w, 16)

// ---------------------------------------------------------------------------
// Flyouts: One open at a time: 'pen' | 'shape' | 'text' | 'more' | null
// ---------------------------------------------------------------------------
const toolbarEl = ref(null)
const settingsEl = ref(null)
const moreGroupEl = ref(null)
const openMenu = ref(null)

// The open tool settings: which group, and the style it shows.
const openSettings = computed(() => (openMenu.value && openMenu.value !== 'more' ? openMenu.value : null))
const openStyle = computed(() => (openSettings.value ? props.styles[openSettings.value] : null))

function toggleMenu(name) {
  openMenu.value = openMenu.value === name ? null : name
}

// A tool's settings close when another tool is picked (including by its own flyout
// switching between shapes, which keeps the group, so that one stays open).
watch(activeGroup, (group) => {
  if (openSettings.value && openSettings.value !== group) openMenu.value = null
})

function pickShape(value) {
  activeShape.value = value
  emit('update:tool', value)
}

// Style picks leave the flyout open so color, thickness and style can be set in
// one visit; it closes on an outside click.
function pickStyle(patch) {
  emit('update:style', { group: openSettings.value, patch })
}

// The settings flyout is one element for all three tools, centred over the tool
// that opened it (its chevron group carries data-menu). Placed after it renders.
const settingsLeft = ref('50%')

function placeSettings() {
  const toolbar = toolbarEl.value
  const anchor = toolbar?.querySelector(`[data-menu="${openSettings.value}"]`)
  if (!anchor) return
  const toolbarBox = toolbar.getBoundingClientRect()
  const anchorBox = anchor.getBoundingClientRect()
  settingsLeft.value = `${anchorBox.left + anchorBox.width / 2 - toolbarBox.left}px`
}

watch(openSettings, (name) => {
  if (name) nextTick(placeSettings)
})

// Close the open flyout on any pointer-down outside it and the group that opened
// it. Capture phase so it runs before the toolbar root and the node view stop
// mousedown in the bubbling phase (a normal listener would never see those clicks).
function onDocPointerDown(e) {
  if (!openMenu.value) return
  const anchor = toolbarEl.value?.querySelector(`[data-menu="${openMenu.value}"]`)
  const inside = [anchor, settingsEl.value].some((el) => el?.contains(e.target))
  if (!inside) openMenu.value = null
}

onMounted(() => document.addEventListener('mousedown', onDocPointerDown, true))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDocPointerDown, true))
</script>

<template>
  <div ref="toolbarEl" class="wb-toolbar" contenteditable="false" @mousedown.stop>

    <!-- ----------------------------------------------------------------------------------------
    Select
    ----------------------------------------------------------------------------------------- -->

    <button
      type="button"
      class="wb-toolbar__btn"
      :class="{ 'is-active': tool === 'select' }"
      :title="t('editorNote.sketch.tools.select')"
      :aria-label="t('editorNote.sketch.tools.select')"
      :aria-pressed="tool === 'select'"
      @click="emit('update:tool', 'select')"
    >
      <ToolIcon name="select" />
    </button>

    <!-- ----------------------------------------------------------------------------------------
    Pen, with a chevron for its settings while active
    ----------------------------------------------------------------------------------------- -->

    <div class="wb-toolbar__pill" :class="{ 'is-active': tool === 'pen' }" data-menu="pen">
      <button
        type="button"
        class="wb-toolbar__btn wb-toolbar__btn--pill"
        :title="t('editorNote.sketch.tools.pen')"
        :aria-label="t('editorNote.sketch.tools.pen')"
        :aria-pressed="tool === 'pen'"
        @click="emit('update:tool', 'pen')"
      >
        <ToolIcon name="pen" />
      </button>
      <button
        v-if="tool === 'pen'"
        type="button"
        class="wb-toolbar__chevron"
        :class="{ 'is-open': openMenu === 'pen' }"
        :title="t('editorNote.sketch.toolSettings', { tool: t('editorNote.sketch.tools.pen') })"
        :aria-label="t('editorNote.sketch.toolSettings', { tool: t('editorNote.sketch.tools.pen') })"
        :aria-expanded="openMenu === 'pen'"
        @click="toggleMenu('pen')"
      >
        <ToolIcon name="chevron" :size="14" />
      </button>
    </div>

    <!-- ----------------------------------------------------------------------------------------
    Eraser
    ----------------------------------------------------------------------------------------- -->

    <button
      type="button"
      class="wb-toolbar__btn"
      :class="{ 'is-active': tool === 'eraser' }"
      :title="t('editorNote.sketch.tools.eraser')"
      :aria-label="t('editorNote.sketch.tools.eraser')"
      :aria-pressed="tool === 'eraser'"
      @click="emit('update:tool', 'eraser')"
    >
      <ToolIcon name="eraser" />
    </button>

    <!-- ----------------------------------------------------------------------------------------
    Shapes: one button, and a flyout of all of them (lines and arrows count as shapes)
    ----------------------------------------------------------------------------------------- -->

    <div class="wb-toolbar__pill" :class="{ 'is-active': shapeGroupActive }" data-menu="shape">
      <button
        type="button"
        class="wb-toolbar__btn wb-toolbar__btn--pill"
        :title="t(activeShapeLabel)"
        :aria-label="t(activeShapeLabel)"
        :aria-pressed="shapeGroupActive"
        @click="emit('update:tool', activeShape)"
      >
        <ToolIcon :name="activeShape" />
      </button>
      <button
        v-if="shapeGroupActive"
        type="button"
        class="wb-toolbar__chevron"
        :class="{ 'is-open': openMenu === 'shape' }"
        :title="t('editorNote.sketch.toolSettings', { tool: t('editorNote.sketch.shape') })"
        :aria-label="t('editorNote.sketch.toolSettings', { tool: t('editorNote.sketch.shape') })"
        :aria-expanded="openMenu === 'shape'"
        @click="toggleMenu('shape')"
      >
        <ToolIcon name="chevron" :size="14" />
      </button>
    </div>

    <!-- ----------------------------------------------------------------------------------------
    Text
    ----------------------------------------------------------------------------------------- -->

    <div class="wb-toolbar__pill" :class="{ 'is-active': tool === 'text' }" data-menu="text">
      <button
        type="button"
        class="wb-toolbar__btn wb-toolbar__btn--pill"
        :title="t('editorNote.sketch.tools.text')"
        :aria-label="t('editorNote.sketch.tools.text')"
        :aria-pressed="tool === 'text'"
        @click="emit('update:tool', 'text')"
      >
        <ToolIcon name="text" />
      </button>
      <button
        v-if="tool === 'text'"
        type="button"
        class="wb-toolbar__chevron"
        :class="{ 'is-open': openMenu === 'text' }"
        :title="t('editorNote.sketch.toolSettings', { tool: t('editorNote.sketch.tools.text') })"
        :aria-label="t('editorNote.sketch.toolSettings', { tool: t('editorNote.sketch.tools.text') })"
        :aria-expanded="openMenu === 'text'"
        @click="toggleMenu('text')"
      >
        <ToolIcon name="chevron" :size="14" />
      </button>
    </div>

    <span class="wb-toolbar__sep" aria-hidden="true" />

    <!-- ----------------------------------------------------------------------------------------
    More: a kebab button opening a menu of overflow actions.
    ----------------------------------------------------------------------------------------- -->

    <div ref="moreGroupEl" class="wb-toolbar__menu" data-menu="more">
      <button
        type="button"
        class="wb-toolbar__btn"
        :class="{ 'is-active': openMenu === 'more' }"
        :title="t('editorNote.sketch.more')"
        :aria-label="t('editorNote.sketch.more')"
        :aria-expanded="openMenu === 'more'"
        @click="toggleMenu('more')"
      >
        <ToolIcon name="more" />
      </button>

      <div v-if="openMenu === 'more'" class="wb-toolbar__flyout wb-toolbar__flyout--list" role="menu">

        <!-- Canvas setting as a toggle switch; it leaves the menu open so the
             change is visible on the canvas behind it. -->
        <button
          type="button"
          class="wb-toolbar__switch-row"
          role="switch"
          :aria-checked="showGrid"
          @click="emit('update:showGrid', !showGrid)"
        >
          <span>{{ t('editorNote.sketch.showGrid') }}</span>
          <span class="wb-toolbar__switch" :class="{ 'is-on': showGrid }">
            <span class="wb-toolbar__switch-thumb" />
          </span>
        </button>

        <span class="wb-toolbar__row-sep" aria-hidden="true" />

        <!-- Actions close the menu. -->
        <button
          type="button"
          class="wb-toolbar__menu-item"
          role="menuitem"
          @click="emit('export'); openMenu = null"
        >
          {{ t('editorNote.sketch.exportJpg') }}
        </button>

        <button
          type="button"
          class="wb-toolbar__menu-item"
          role="menuitem"
          @click="emit('clear'); openMenu = null"
        >
          {{ t('editorNote.sketch.clear') }}
        </button>

      </div>
    </div>

    <!-- ----------------------------------------------------------------------------------------
    The open tool's settings: for shapes, which one is drawn; then its color and, when the
    tool has them, thickness and line style. Each section divided by a separator.
    ----------------------------------------------------------------------------------------- -->

    <div
      v-if="openStyle"
      ref="settingsEl"
      class="wb-toolbar__flyout wb-toolbar__flyout--stack"
      :style="{ left: settingsLeft }"
      role="menu"
    >
      <template v-if="openSettings === 'shape'">
        <div class="wb-toolbar__section-group">
          <span class="wb-toolbar__section-title">
            {{ t('editorNote.sketch.shape') }}
          </span>

          <div class="wb-toolbar__section">
            <button
              v-for="s in SHAPES"
              :key="s.value"
              type="button"
              class="wb-toolbar__btn"
              :class="{ 'is-active': tool === s.value }"
              role="menuitemradio"
              :aria-checked="tool === s.value"
              :title="t(s.label)"
              :aria-label="t(s.label)"
              @click="pickShape(s.value)"
            >
              <ToolIcon :name="s.value" />
            </button>
          </div>
        </div>

        <span class="wb-toolbar__row-sep" aria-hidden="true" />
      </template>

      <!-- Color -->
      <div class="wb-toolbar__section-group">
        <span class="wb-toolbar__section-title">
          {{ t('editorNote.sketch.color') }}
        </span>

        <div class="wb-toolbar__section wb-toolbar__section--grid">
          <button
            v-for="c in COLORS"
            :key="c"
            type="button"
            class="wb-toolbar__btn"
            :class="{ 'is-active': openStyle.color === c }"
            role="menuitemradio"
            :aria-checked="openStyle.color === c"
            :title="c"
            :aria-label="c"
            @click="pickStyle({ color: c })"
          >
            <span class="wb-toolbar__swatch" :style="{ backgroundColor: c }" />
          </button>
        </div>
      </div>

      <!-- Thickness -->
      <template v-if="openStyle.strokeWidth !== undefined">
        <span class="wb-toolbar__row-sep" aria-hidden="true" />

        <div class="wb-toolbar__section-group">
          <span class="wb-toolbar__section-title">
            {{ t('editorNote.sketch.lineThickness') }}
          </span>

          <div class="wb-toolbar__section">
            <button
              v-for="w in SIZES"
              :key="w"
              type="button"
              class="wb-toolbar__btn"
              :class="{ 'is-active': openStyle.strokeWidth === w }"
              role="menuitemradio"
              :aria-checked="openStyle.strokeWidth === w"
              :title="w + ' px'"
              :aria-label="t('editorNote.sketch.strokeLabel', { width: w })"
              @click="pickStyle({ strokeWidth: w })"
            >
              <span class="wb-toolbar__size-pill" :style="{ height: pillThickness(w) + 'px' }" />
            </button>
          </div>
        </div>
      </template>

      <!-- Line style -->
      <template v-if="openStyle.lineStyle !== undefined">
        <span class="wb-toolbar__row-sep" aria-hidden="true" />

        <div class="wb-toolbar__section-group">
          <span class="wb-toolbar__section-title">
            {{ t('editorNote.sketch.lineStyle') }}
          </span>

          <div class="wb-toolbar__section">
            <button
              v-for="s in LINE_STYLES"
              :key="s"
              type="button"
              class="wb-toolbar__btn"
              :class="{ 'is-active': openStyle.lineStyle === s }"
              role="menuitemradio"
              :aria-checked="openStyle.lineStyle === s"
              :title="t(`editorNote.sketch.lineStyles.${s}`)"
              :aria-label="t(`editorNote.sketch.lineStyleLabels.${s}`)"
              @click="pickStyle({ lineStyle: s })"
            >
              <span class="wb-toolbar__line-preview" :style="{ borderTopStyle: s }" />
            </button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* No border, and the corners and shadow of the full whiteboard's toolbar
   (BoardToolbar.vue). The canvas positions the toolbar (absolutely, see
   .wb__toolbar), which also makes it what the tool settings flyout is placed
   against. */
.wb-toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  background: var(--toolbar-background);
  border-radius: var(--toolbar-radius);
  box-shadow: var(--toolbar-shadow);
  user-select: none;
}

.wb-toolbar__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 30px;
  height: 30px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--toolbar-button-icon-color);
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.wb-toolbar__btn:hover:not(:disabled) {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
}

.wb-toolbar__btn.is-active {
  background: var(--note-whiteboard-block-toolbar-button-background-selected);
  color: var(--toolbar-button-text-color-selected);
}

.wb-toolbar__btn:disabled {
  opacity: 0.4;
  cursor: default;
}

/* A tool with settings (pen, shapes, text): just the icon button when inactive;
   when its tool is active the chevron appears and the two render as one connected,
   highlighted pill. */
.wb-toolbar__pill {
  position: relative;
  display: flex;
  align-items: center;
}

.wb-toolbar__pill.is-active .wb-toolbar__btn--pill {
  background: var(--note-whiteboard-block-toolbar-button-background-selected);
  color: var(--toolbar-button-text-color-selected);
  border-radius: var(--radius-sm) 0 0 var(--radius-sm);
  padding-right: 5px;
}

.wb-toolbar__chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 5px;
  border: 0;
  border-left: 1px solid var(--note-whiteboard-block-toolbar-chevron-border-color);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--note-whiteboard-block-toolbar-chevron-background);
  color: var(--note-whiteboard-block-toolbar-chevron-icon-color);
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

/* One fill step up from the active pill. */
.wb-toolbar__chevron:hover,
.wb-toolbar__chevron.is-open {
  background: var(--note-whiteboard-block-toolbar-chevron-background-open);
}

/* A menu host (color / size) positions its flyout above its own button. */
.wb-toolbar__menu {
  position: relative;
  display: flex;
  align-items: center;
}

/* The current-color dot and each palette dot. */
.wb-toolbar__swatch {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  box-shadow: 0 0 0 1px var(--swatch-border-color);
}

/* A horizontal pill whose thickness represents a stroke width (icon color). */
.wb-toolbar__size-pill {
  width: 20px;
  border-radius: var(--radius-full);
  background: currentColor;
}

/* A short rule previewing a line style; border-top-style is set inline to the
   style value (solid / dashed / dotted), which are valid CSS values. */
.wb-toolbar__line-preview {
  width: 18px;
  border-top: 2px solid currentColor;
}

/* Flyout opens upward (the toolbar floats at the bottom of the canvas), centred
   over what opened it. Like the toolbar: no border, its corners and its shadow. */
.wb-toolbar__flyout {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 12px);
  transform: translateX(-50%);
  display: flex;
  gap: 2px;
  padding: 8px;
  background: var(--toolbar-flyout-background);
  border-radius: var(--toolbar-radius);
  box-shadow: var(--toolbar-shadow);
}

/* A tool's settings flyout stacks its sections vertically. */
.wb-toolbar__flyout--stack {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

/* The More flyout is a vertical list of full-width text actions. */
.wb-toolbar__flyout--list {
  flex-direction: column;
  align-items: stretch;
  min-width: 120px;
  gap: 1px;
}

.wb-toolbar__menu-item {
  display: flex;
  align-items: center;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--note-whiteboard-block-toolbar-menu-item-text-color);
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.wb-toolbar__menu-item:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
}

/* A settings row: a label on the left, a toggle switch on the right. */
.wb-toolbar__switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  height: 30px;
  padding: 0 8px 0 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--note-whiteboard-block-toolbar-menu-item-text-color);
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.wb-toolbar__switch-row:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
}

/* The switch track; flips color and slides the thumb when on. */
.wb-toolbar__switch {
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

.wb-toolbar__switch.is-on {
  background: var(--switch-track-background-checked);
}

.wb-toolbar__switch-thumb {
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

.wb-toolbar__switch.is-on .wb-toolbar__switch-thumb {
  transform: translateX(13px);
}

/* A titled section: its label above a left-aligned row of options. */
.wb-toolbar__section-group {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.wb-toolbar__section-title {
  padding-left: 2px;
  padding-bottom: 5px;
  font-size: var(--font-size-xs);
  color: var(--toolbar-section-label-text-color);
  text-align: left;
}

/* A row of options within a section, left-aligned. */
.wb-toolbar__section {
  display: flex;
  justify-content: flex-start;
  gap: 2px;
}

/* The color section lays its swatches out in a left-aligned grid, 8 to a row. */
.wb-toolbar__section--grid {
  display: grid;
  grid-template-columns: repeat(8, auto);
  justify-content: start;
}

/* Divider between settings sections, and between More's switches and actions. */
.wb-toolbar__row-sep {
  height: 1px;
  background: var(--note-whiteboard-block-toolbar-separator-color);
}


.wb-toolbar__sep {
  width: 1px;
  align-self: stretch;
  margin: 2px 4px;
  background: var(--note-whiteboard-block-toolbar-separator-color);
}
</style>
