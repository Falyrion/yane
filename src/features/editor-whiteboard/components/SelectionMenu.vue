<script setup lang="ts">

import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import StyleSlider from '@/features/editor-whiteboard/components/StyleSlider.vue'
import type { StyleOption, StyleSetting } from '@/features/editor-whiteboard/items/styles'
import type { ItemStyle } from '@/features/editor-whiteboard/items/types'
import type { StyleSettings } from '@/features/editor-whiteboard/tools/boardSession'
import { useFlyout } from '@/shared/ui/flyout/useFlyout'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// The popup beside the selection on the board, styled like the note editor's bubble
// menu. It owns no state: the canvas says where the selection is on screen and reacts
// to what's emitted. It sits to the right of the selection, or to its left when there's
// no room, and stays inside the view.

const props = defineProps<{
  // The selection's box on screen, in pixels from the board view's top left.
  anchor: { x0: number, y0: number, x1: number, y1: number }
  viewWidth: number
  viewHeight: number
  // What the selection can be styled with, as the toolbar's settings panel shows it.
  styleSettings: StyleSettings
}>()

const emit = defineEmits<{
  style: [patch: Partial<ItemStyle>]
  previewStyle: [patch: Partial<ItemStyle>]
  bringToFront: []
  bringForward: []
  sendBackward: []
  sendToBack: []
  duplicate: []
  delete: []
}>()

// Clears the selection handles and the dots outside the box (see OUTER_DOT_GAP_PX).
const GAP_PX = 32
const EDGE_PX = 12
// Room a fly-out needs beside the menu: its width plus the gap to the menu. It's hidden
// while closed, so it can't be measured in advance.
const FLYOUT_PX = 210

const menu = ref<HTMLElement | null>(null)
const size = ref({ width: 0, height: 0 })
let resizeObserver: ResizeObserver | undefined

onMounted(() => {
  const el = menu.value!
  const measure = () => { size.value = { width: el.offsetWidth, height: el.offsetHeight } }
  measure()
  resizeObserver = new ResizeObserver(measure)
  resizeObserver.observe(el)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

const position = computed(() => {
  const { anchor, viewWidth, viewHeight } = props
  const { width, height } = size.value
  const maxLeft = viewWidth - width - EDGE_PX

  let left = anchor.x1 + GAP_PX
  if (left > maxLeft) {
    const beside = anchor.x0 - GAP_PX - width
    left = beside >= EDGE_PX ? beside : maxLeft
  }
  const top = Math.min(Math.max(anchor.y0, EDGE_PX), viewHeight - height - EDGE_PX)
  return { left: Math.max(left, EDGE_PX), top: Math.max(top, EDGE_PX) }
})

const menuStyle = computed(() => ({ left: `${position.value.left}px`, top: `${position.value.top}px` }))

// Fly-outs open to the right, unless that would run out of the view.
const flyoutsLeft = computed(() => position.value.left + size.value.width + FLYOUT_PX > props.viewWidth - EDGE_PX)

// -----------------------------------------------------------------------
// Fly-outs, as in the bubble menu: a row opens a second list beside the menu, or in place
// of its rows on a narrow screen (see useFlyout). Only one is open at a time.
// -----------------------------------------------------------------------

type Panel = 'color' | 'fill' | 'thickness' | 'lineStyle' | 'corners' | 'fontSize' | 'textColor' | 'arrange'

// A drag on the slider keeps its panel open, even if it strays off the panel.
const sliding = ref(false)

const { openPanel, isCompact, onEnter, onLeave, toggle } = useFlyout<Panel>(() => sliding.value)

// -----------------------------------------------------------------------
// Color
// -----------------------------------------------------------------------

// The selection's main color: the line color, a sticky note's paper or an image's
// border, under the setting's own name. A selection with no color shared by all of it
// (images and shapes together, say) gets no row for it.
const colorSetting = computed(() => props.styleSettings.settings.find((setting) => setting.control === 'color') ?? null)
const activeColor = computed(() => (colorSetting.value ? props.styleSettings.values[colorSetting.value.field] ?? null : null))

// A shape's fill, beside its line color. Only shapes have both, so this is there only
// when everything selected is a shape. A sticky note's paper is its main color above.
const fillSetting = computed(() => props.styleSettings.settings.find((setting) => (
  setting.control === 'color' && setting.field === 'fill' && setting !== colorSetting.value
)) ?? null)
const activeFill = computed(() => (fillSetting.value ? props.styleSettings.values[fillSetting.value.field] ?? null : null))

const colorLabel = (setting: StyleSetting, option: StyleOption) => (option === null ? t(setting.none ?? setting.label) : String(option))

// The colour of the text in a shape, which can also be picked to read on the fill.
const textColorSetting = computed(() => props.styleSettings.settings.find((setting) => setting.control === 'color' && setting.field === 'textColor') ?? null)
const activeTextColor = computed(() => (textColorSetting.value ? props.styleSettings.values[textColorSetting.value.field] ?? null : null))

// -----------------------------------------------------------------------
// Line thickness
// -----------------------------------------------------------------------

// Only for a selection where everything has a line to set the thickness of.
const thicknessSetting = computed(() => props.styleSettings.settings.find((setting) => setting.control === 'size') ?? null)
const activeThickness = computed(() => (thicknessSetting.value ? props.styleSettings.values[thicknessSetting.value.field] ?? null : null))

// A line for each thickness, thin to thick (24×24 path data).
const THICKNESS_ICONS = [
  'M4.98,19.02Q4.75,18.8 4.75,18.5t0.23-0.52l13-13Q18.2,4.75 18.5,4.75t0.53,0.22T19.25,5.5T19.03,6.02l-13,13Q5.8,19.25 5.5,19.25T4.98,19.02Z',
  'M5.03,18q0-0.43 0.28-0.7l12-12Q17.58,5 17.99,5T18.7,5.3Q18.98,5.57 18.98,6T18.7,6.7l-12,12Q6.43,18.98 6,18.98q-0.42,0-0.7-0.28Q5.03,18.43 5.03,18Z',
  'M5.45,18.55Q5.03,18.13 5.03,17.5t0.42-1.05l11-11Q16.88,5 17.5,5.01t1.05,0.44T18.99,6.5T18.55,7.55l-11,11Q7.13,18.98 6.5,18.99T5.45,18.55Z',
  'M5,16.5q0-1.05 0.73-1.78l9-9Q15.45,5 16.5,5t1.78,0.72T19,7.5T18.28,9.27l-9,9Q8.55,19 7.5,19T5.73,18.27T5,16.5Z',
  'M5,16q0-1.25 0.88-2.13l8-8Q14.75,5 16,5t2.13,0.88T19,8t-0.88,2.13l-8,8Q9.25,19 8,19T5.88,18.13T5,16Z',
]

// A setting with fewer options than icons, like the highlighter's, gets the thickest
// ones, since its thicknesses are all on the thick side.
function thicknessIcon(index: number, count: number): string {
  const at = Math.min(Math.max(index + THICKNESS_ICONS.length - count, 0), THICKNESS_ICONS.length - 1)
  return THICKNESS_ICONS[at]
}

// -----------------------------------------------------------------------
// Line style
// -----------------------------------------------------------------------

// Only for a selection where everything has a line, like the thickness.
const lineStyleSetting = computed(() => props.styleSettings.settings.find((setting) => setting.control === 'lineStyle') ?? null)
const activeLineStyle = computed(() => (lineStyleSetting.value ? props.styleSettings.values[lineStyleSetting.value.field] ?? null : null))

// How each style's preview line is drawn, as an SVG stroke-dasharray. The line has
// round caps, which add a pixel to each end of a dash and make a zero-length one a dot.
const LINE_DASHES: Record<string, string | undefined> = {
  solid: undefined,
  dashed: '3 5',
  dotted: '0 4',
}

const lineStyleLabel = (option: StyleOption) => t(`editorWhiteboard.styles.lineStyles.${String(option)}`)

// -----------------------------------------------------------------------
// Corners
// -----------------------------------------------------------------------

// Only for images, which can have rounded or square corners.
const cornersSetting = computed(() => props.styleSettings.settings.find((setting) => setting.control === 'corners') ?? null)
const activeCorners = computed(() => (cornersSetting.value ? props.styleSettings.values[cornersSetting.value.field] ?? null : null))

// The translation key of a name and an icon (24×24 path data) for each kind of corner.
const CORNER_CHOICES: Record<string, { label: string, icon: string }> = {
  rounded: {
    label: 'editorWhiteboard.selection.corners.rounded',
    icon: 'M3,21V19H5v2H3Zm0-4V15H5v2H3Zm0-4V11H5v2H3ZM3,9V7H5V9H3ZM3,5V3H5V5H3ZM7,21V19H9v2H7ZM7,5V3H9V5H7Zm4,16V19h2v2H11Zm4,0V19h2v2H15Zm4,0V19h2v2H19Zm0-4V15h2v2H19Zm2-4H19V8q0-1.25-0.88-2.13T16,5H11V3h5q2.07,0 3.54,1.46Q21,5.93 21,8v5Z',
  },
  square: {
    label: 'editorWhiteboard.selection.corners.square',
    icon: 'M3,21V19H5v2H3Zm0-4V15H5v2H3Zm0-4V11H5v2H3ZM3,9V7H5V9H3ZM3,5V3H5V5H3ZM7,21V19H9v2H7ZM7,5V3H9V5H7Zm4,16V19h2v2H11Zm4,0V19h2v2H15Zm4,0V19h2v2H19Zm0-4V15h2v2H19Zm2-4H19V5H11V3H21v10Z',
  },
}

const cornerChoice = (option: StyleOption) => {
  const choice = CORNER_CHOICES[String(option)]
  return choice ? { label: t(choice.label), icon: choice.icon } : { label: String(option), icon: '' }
}

// -----------------------------------------------------------------------
// Font size
// -----------------------------------------------------------------------

// Only for text and sticky notes, on a slider. Together they share the range both allow.
const fontSizeSetting = computed(() => props.styleSettings.settings.find((setting) => setting.control === 'slider' && setting.field === 'fontSize') ?? null)
const activeFontSize = computed(() => Number(fontSizeSetting.value ? props.styleSettings.values.fontSize ?? fontSizeSetting.value.unset : 0))

function previewFontSize(fontSize: number) {
  sliding.value = true
  emit('previewStyle', { fontSize })
}

function setFontSize(fontSize: number) {
  sliding.value = false
  emit('style', { fontSize })
}

// Like the decorations in the bubble menu, picking a color, thickness, line style or
// corner leaves the panel open.
function pick(setting: StyleSetting, option: StyleOption) {
  emit('style', { [setting.field]: option })
}

</script>

<template>
  <!-- A press here doesn't take the focus or reach the board underneath. -->
  <div
    ref="menu"
    class="selection-menu"
    role="menu"
    :aria-label="t('editorWhiteboard.selection.label')"
    :class="{
      'selection-menu--flyouts-left': flyoutsLeft && !isCompact,
      'selection-menu--compact': isCompact,
      'selection-menu--panel-open': isCompact && openPanel,
    }"
    :style="menuStyle"
    @mousedown.prevent
    @pointerdown.stop
  >

    <!-- ------------------------------------------------------------------
    Sub-menu for the color: only the colored dots, and one for none where the
    setting can be off, as with an image's border
    ------------------------------------------------------------------- -->

    <!-- Button to open the color menu. Its dot shows the current color. -->
    <div
      v-if="colorSetting"
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'color' }"
      @pointerenter="onEnter($event, 'color')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'color'"
        @click="toggle('color')"
      >
        <span class="selection-menu__icon">
          <span
            class="selection-menu__swatch selection-menu__swatch--small"
            :class="{ 'selection-menu__swatch--none': activeColor === null }"
            :style="activeColor === null ? undefined : { backgroundColor: String(activeColor) }"
          />
        </span>
        <span class="selection-menu__label">{{ t(colorSetting.label) }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Color menu -->
      <div
        v-show="openPanel === 'color'"
        class="selection-menu__flyout selection-menu__flyout--colors"
        role="radiogroup"
        :aria-label="t(colorSetting.label)"
        @pointerenter="onEnter($event, 'color')"
        @pointerleave="onLeave"
      >
        <button
          v-for="option in colorSetting.options"
          :key="String(option)"
          type="button"
          class="selection-menu__color"
          :class="{ 'is-active': activeColor === option }"
          role="radio"
          :aria-checked="activeColor === option"
          :title="colorLabel(colorSetting, option)"
          :aria-label="colorLabel(colorSetting, option)"
          @click="pick(colorSetting, option)"
        >
          <span v-if="option === null" class="selection-menu__swatch selection-menu__swatch--none" />
          <span v-else class="selection-menu__swatch" :style="{ backgroundColor: String(option) }" />
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for a shape's fill: the colored dots, and one for no fill
    ------------------------------------------------------------------- -->

    <!-- Button to open the fill menu. Its dot shows the current fill. -->
    <div
      v-if="fillSetting"
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'fill' }"
      @pointerenter="onEnter($event, 'fill')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'fill'"
        @click="toggle('fill')"
      >
        <span class="selection-menu__icon">
          <span
            class="selection-menu__swatch selection-menu__swatch--small"
            :class="{ 'selection-menu__swatch--none': activeFill === null }"
            :style="activeFill === null ? undefined : { backgroundColor: String(activeFill) }"
          />
        </span>
        <span class="selection-menu__label">{{ t('editorWhiteboard.selection.fill') }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Fill menu -->
      <div
        v-show="openPanel === 'fill'"
        class="selection-menu__flyout selection-menu__flyout--colors"
        role="radiogroup"
        :aria-label="t(fillSetting.label)"
        @pointerenter="onEnter($event, 'fill')"
        @pointerleave="onLeave"
      >
        <button
          v-for="option in fillSetting.options"
          :key="String(option)"
          type="button"
          class="selection-menu__color"
          :class="{ 'is-active': activeFill === option }"
          role="radio"
          :aria-checked="activeFill === option"
          :title="colorLabel(fillSetting, option)"
          :aria-label="colorLabel(fillSetting, option)"
          @click="pick(fillSetting, option)"
        >
          <span v-if="option === null" class="selection-menu__swatch selection-menu__swatch--none" />
          <span v-else class="selection-menu__swatch" :style="{ backgroundColor: String(option) }" />
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for the line thickness: one row of line icons
    ------------------------------------------------------------------- -->

    <!-- Button to open the line thickness menu -->
    <div
      v-if="thicknessSetting"
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'thickness' }"
      @pointerenter="onEnter($event, 'thickness')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'thickness'"
        @click="toggle('thickness')"
      >
        <span class="selection-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M4.98,19.02Q4.75,18.8 4.75,18.5t0.23-0.52l13-13Q18.2,4.75 18.5,4.75t0.53,0.22T19.25,5.5T19.03,6.02l-13,13Q5.8,19.25 5.5,19.25T4.98,19.02Z"/></svg>
        </span>
        <span class="selection-menu__label">{{ t('editorWhiteboard.selection.lineThickness') }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Line thickness menu -->
      <div
        v-show="openPanel === 'thickness'"
        class="selection-menu__flyout selection-menu__flyout--row"
        role="radiogroup"
        :aria-label="t(thicknessSetting.label)"
        @pointerenter="onEnter($event, 'thickness')"
        @pointerleave="onLeave"
      >
        <!-- One line icon per thickness. -->
        <button
          v-for="(option, index) in thicknessSetting.options"
          :key="String(option)"
          type="button"
          class="selection-menu__option"
          :class="{ 'is-active': activeThickness === option }"
          role="radio"
          :aria-checked="activeThickness === option"
          :title="`${option} px`"
          :aria-label="`${option} px`"
          @click="pick(thicknessSetting, option)"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path :d="thicknessIcon(index, thicknessSetting.options.length)"/></svg>
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for the line style: one row of solid, dashed and dotted lines
    ------------------------------------------------------------------- -->

    <!-- Button to open the line style menu -->
    <div
      v-if="lineStyleSetting"
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'lineStyle' }"
      @pointerenter="onEnter($event, 'lineStyle')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'lineStyle'"
        @click="toggle('lineStyle')"
      >
        <span class="selection-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="12" x2="21" y2="12" stroke-dasharray="4 3"/></svg>
        </span>
        <span class="selection-menu__label">{{ t('editorWhiteboard.selection.lineStyle') }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Line style menu -->
      <div
        v-show="openPanel === 'lineStyle'"
        class="selection-menu__flyout selection-menu__flyout--row"
        role="radiogroup"
        :aria-label="t(lineStyleSetting.label)"
        @pointerenter="onEnter($event, 'lineStyle')"
        @pointerleave="onLeave"
      >
        <button
          v-for="option in lineStyleSetting.options"
          :key="String(option)"
          type="button"
          class="selection-menu__option"
          :class="{ 'is-active': activeLineStyle === option }"
          role="radio"
          :aria-checked="activeLineStyle === option"
          :title="lineStyleLabel(option)"
          :aria-label="lineStyleLabel(option)"
          @click="pick(lineStyleSetting, option)"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="12" x2="20" y2="12" :stroke-dasharray="LINE_DASHES[String(option)]"/></svg>
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for an image's corners: rounded or square, as rows like Arrange's
    ------------------------------------------------------------------- -->

    <!-- Button to open the corners menu. Its icon shows the current corners. -->
    <div
      v-if="cornersSetting"
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'corners' }"
      @pointerenter="onEnter($event, 'corners')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'corners'"
        @click="toggle('corners')"
      >
        <span class="selection-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path :d="cornerChoice(activeCorners).icon"/></svg>
        </span>
        <span class="selection-menu__label">{{ t(cornersSetting.label) }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Corners menu -->
      <div
        v-show="openPanel === 'corners'"
        class="selection-menu__flyout"
        role="radiogroup"
        :aria-label="t(cornersSetting.label)"
        @pointerenter="onEnter($event, 'corners')"
        @pointerleave="onLeave"
      >
        <button
          v-for="option in cornersSetting.options"
          :key="String(option)"
          type="button"
          class="selection-menu__item"
          :class="{ 'is-active': activeCorners === option }"
          role="radio"
          :aria-checked="activeCorners === option"
          @click="pick(cornersSetting, option)"
        >
          <span class="selection-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path :d="cornerChoice(option).icon"/></svg>
          </span>
          <span class="selection-menu__label">{{ cornerChoice(option).label }}</span>
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for the font size of text and sticky notes: a slider
    ------------------------------------------------------------------- -->

    <!-- Button to open the font size menu -->
    <div
      v-if="fontSizeSetting"
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'fontSize' }"
      @pointerenter="onEnter($event, 'fontSize')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'fontSize'"
        @click="toggle('fontSize')"
      >
        <span class="selection-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M560-160v-520H360v-120h520v120H680v520H560Zm-360 0v-320H80v-120h360v120H320v320H200Z"/></svg>
        </span>
        <span class="selection-menu__label">{{ t(fontSizeSetting.label) }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Font size menu -->
      <div
        v-show="openPanel === 'fontSize'"
        class="selection-menu__flyout"
        @pointerenter="onEnter($event, 'fontSize')"
        @pointerleave="onLeave"
      >
        <StyleSlider
          :value="activeFontSize"
          :min="fontSizeSetting.range!.min"
          :max="fontSizeSetting.range!.max"
          :label="t(fontSizeSetting.label)"
          @preview="previewFontSize"
          @change="setFontSize"
        />
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for the colour of the text in a shape: the coloured dots, and one for a
    colour picked to read on the fill
    ------------------------------------------------------------------- -->

    <!-- Button to open the text colour menu. Its dot shows the current colour. -->
    <div
      v-if="textColorSetting"
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'textColor' }"
      @pointerenter="onEnter($event, 'textColor')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'textColor'"
        @click="toggle('textColor')"
      >
        <span class="selection-menu__icon">
          <span
            class="selection-menu__swatch selection-menu__swatch--small"
            :class="{ 'selection-menu__swatch--auto': activeTextColor === null }"
            :style="activeTextColor === null ? undefined : { backgroundColor: String(activeTextColor) }"
          />
        </span>
        <span class="selection-menu__label">{{ t(textColorSetting.label) }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Text colour menu -->
      <div
        v-show="openPanel === 'textColor'"
        class="selection-menu__flyout selection-menu__flyout--colors"
        role="radiogroup"
        :aria-label="t(textColorSetting.label)"
        @pointerenter="onEnter($event, 'textColor')"
        @pointerleave="onLeave"
      >
        <button
          v-for="option in textColorSetting.options"
          :key="String(option)"
          type="button"
          class="selection-menu__color"
          :class="{ 'is-active': activeTextColor === option }"
          role="radio"
          :aria-checked="activeTextColor === option"
          :title="colorLabel(textColorSetting, option)"
          :aria-label="colorLabel(textColorSetting, option)"
          @click="pick(textColorSetting, option)"
        >
          <span v-if="option === null" class="selection-menu__swatch selection-menu__swatch--auto" />
          <span v-else class="selection-menu__swatch" :style="{ backgroundColor: String(option) }" />
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for layer order. Its buttons leave it open, so the selection can be
    moved several steps in one visit.
    ------------------------------------------------------------------- -->

    <!-- Button to open the layer order menu -->
    <div
      class="selection-menu__flyout-group"
      :class="{ 'is-open': openPanel === 'arrange' }"
      @pointerenter="onEnter($event, 'arrange')"
      @pointerleave="onLeave"
    >
      <button
        type="button"
        class="selection-menu__item"
        role="menuitem"
        aria-haspopup="menu"
        :aria-expanded="openPanel === 'arrange'"
        @click="toggle('arrange')"
      >
        <span class="selection-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M12,21.05l-9-7L4.65,12.8L12,18.5l7.35-5.7L21,14.05l-9,7ZM12,16L3,9l9-7l9,7l-9,7Zm0-7Zm0,4.45L17.75,9L12,4.55L6.25,9L12,13.45Z"/></svg>
        </span>
        <span class="selection-menu__label">{{ t('editorWhiteboard.selection.arrange') }}</span>
        <span class="selection-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Layer order menu -->
      <div
        v-show="openPanel === 'arrange'"
        class="selection-menu__flyout"
        role="menu"
        :aria-label="t('editorWhiteboard.selection.arrange')"
        @pointerenter="onEnter($event, 'arrange')"
        @pointerleave="onLeave"
      >
        <button type="button" class="selection-menu__item" role="menuitem" :title="t('editorWhiteboard.selection.bringToFrontTitle')" @click="emit('bringToFront')">
          <span class="selection-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M8 11h3v10h2V11h3l-4-4-4 4zM4 3v2h16V3H4z"/></svg>
          </span>
          <span class="selection-menu__label">{{ t('editorWhiteboard.selection.bringToFront') }}</span>
        </button>

        <button type="button" class="selection-menu__item" role="menuitem" :title="t('editorWhiteboard.selection.bringForwardTitle')" @click="emit('bringForward')">
          <span class="selection-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z"/></svg>
          </span>
          <span class="selection-menu__label">{{ t('editorWhiteboard.selection.bringForward') }}</span>
        </button>

        <button type="button" class="selection-menu__item" role="menuitem" :title="t('editorWhiteboard.selection.sendBackwardTitle')" @click="emit('sendBackward')">
          <span class="selection-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z"/></svg>
          </span>
          <span class="selection-menu__label">{{ t('editorWhiteboard.selection.sendBackward') }}</span>
        </button>

        <button type="button" class="selection-menu__item" role="menuitem" :title="t('editorWhiteboard.selection.sendToBackTitle')" @click="emit('sendToBack')">
          <span class="selection-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M16 13h-3V3h-2v10H8l4 4 4-4zM4 19v2h16v-2H4z"/></svg>
          </span>
          <span class="selection-menu__label">{{ t('editorWhiteboard.selection.sendToBack') }}</span>
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Duplicate and delete
    ------------------------------------------------------------------- -->

    <button type="button" class="selection-menu__item" role="menuitem" :title="t('editorWhiteboard.selection.duplicateTitle')" @click="emit('duplicate')">
      <span class="selection-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z"/></svg>
      </span>
      
      <span class="selection-menu__label">{{ t('editorWhiteboard.selection.duplicate') }}</span>
    </button>

    <button type="button" class="selection-menu__item" role="menuitem" :title="t('editorWhiteboard.selection.deleteTitle')" @click="emit('delete')">     
      <span class="selection-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
      </span>

      <!-- Label text, do not color in warning red as this is a common action here -->
      <span class="selection-menu__label">{{ t('common.delete') }}</span>
    </button>

  </div>
</template>

<style scoped>
/* The same look as the app's other menus (NoteMenu.vue, FileTreeContextMenu.vue). */
.selection-menu {
  position: absolute;
  z-index: 5;
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: 8px;
  border-radius: var(--toolbar-radius);
  background: var(--toolbar-background);
  box-shadow: var(--toolbar-shadow);
  font-size: var(--font-size-md);
  user-select: none;
}

/* One row: icon + label. */
.selection-menu__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--toolbar-button-text-color);
  font-size: var(--font-size-md);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.selection-menu__item:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
  box-shadow: var(--toolbar-button-shadow-hover);
  transform: translateX(var(--toolbar-button-offset-hover));
}

/* The picked one of a set of rows, as in the bubble menu. */
.selection-menu__item.is-active {
  background: var(--toolbar-button-background-selected);
  color: var(--toolbar-button-text-color-selected);
  transition-property: background-color, transform;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.selection-menu__item.is-active .selection-menu__icon {
  color: inherit;
}

/* Icon shown before each label. */
.selection-menu__icon {
  display: inline-flex;
  flex: none;
  color: var(--toolbar-button-icon-color); /* muted; brightens with the row on hover */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.selection-menu__item:hover .selection-menu__icon {
  color: inherit;
}

.selection-menu__icon svg {
  width: 18px;
  height: 18px;
}

/* --------------------------------------------------------------------------
Fly-outs
-------------------------------------------------------------------------- */

/* Groups a trigger row with its fly-out for hover handling, and anchors the fly-out
   so its top lines up with the trigger rather than with the menu's top. */
.selection-menu__flyout-group {
  position: relative;
  width: 100%;
}

/* A chevron pushed to the right edge, hinting the row opens a submenu. */
.selection-menu__chevron {
  display: inline-flex;
  flex: none;
  margin-left: auto;
  color: var(--toolbar-button-icon-color);
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.selection-menu__chevron svg {
  width: 16px;
  height: 16px;
}

.selection-menu__item:hover .selection-menu__chevron {
  color: inherit;
}

/* The second list, opening to the right of the menu. */
.selection-menu__flyout {
  position: absolute;
  top: -8px; /* its own padding, so its first row lines up with the trigger row */
  left: 100%;
  display: flex;
  flex-direction: column;
  min-width: 150px;
  padding: 8px;
  transform: translateX(8px);
  border-radius: var(--toolbar-radius);
  background: var(--toolbar-flyout-background);
  box-shadow: var(--toolbar-shadow);
  z-index: 1;
}

/* Near the view's right edge it opens to the left instead, with the chevron turned. */
.selection-menu--flyouts-left .selection-menu__flyout {
  left: auto;
  right: 100%;
  transform: translateX(-8px);
}

.selection-menu--flyouts-left .selection-menu__chevron {
  transform: scaleX(-1);
}

/* --------------------------------------------------------------------------
Color
-------------------------------------------------------------------------- */

/* Only the dots, in a grid of five per row. */
.selection-menu__flyout--colors {
  display: grid;
  grid-template-columns: repeat(5, 30px);
  gap: 2px;
  min-width: 0;
}

.selection-menu__color {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.selection-menu__color:hover {
  background: var(--swatch-button-background-hover);
}

/* A colored dot, as in the toolbar's settings panel (BoardToolFlyout.vue). */
.selection-menu__swatch {
  flex: none;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  border: 1px solid var(--swatch-border-color);
  border-radius: 50%;
}

/* The one in the trigger row, at the size of an icon. */
.selection-menu__swatch--small {
  width: 16px;
  height: 16px;
  margin: 1px;
}

/* Half light, half dark, for a colour picked to read on the fill. */
.selection-menu__swatch--auto {
  background: linear-gradient(135deg, #ffffff 50%, #1d1d1f 50%);
}

/* An empty circle with a line through it, for no fill at all. */
.selection-menu__swatch--none {
  border-color: var(--swatch-none-mark-color);
  background: linear-gradient(
    to top right,
    transparent calc(50% - 1px),
    var(--swatch-none-mark-color) calc(50% - 1px),
    var(--swatch-none-mark-color) calc(50% + 1px),
    transparent calc(50% + 1px)
  );
}

/* A picked color shows as a ring around its dot. */
.is-active > .selection-menu__swatch {
  box-shadow: 0 0 0 2px var(--swatch-ring-gap-color), 0 0 0 4px var(--swatch-ring-color-selected);
}

/* --------------------------------------------------------------------------
Line thickness
-------------------------------------------------------------------------- */

/* A single row of icon buttons. */
.selection-menu__flyout--row {
  flex-direction: row;
  gap: 2px;
  min-width: 0;
}

.selection-menu__option {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--toolbar-button-text-color);
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.selection-menu__option svg {
  width: 24px;
  height: 24px;
}

.selection-menu__option:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
}

.selection-menu__option.is-active,
.selection-menu__option.is-active:hover {
  background: var(--toolbar-button-background-selected);
  color: var(--toolbar-button-text-color-selected);
}

/* --------------------------------------------------------------------------
Keyboard focus: the same ring as buttons in a note (main.css), drawn inside so
the menu's edge doesn't clip it.
-------------------------------------------------------------------------- */

.selection-menu__item:focus-visible,
.selection-menu__color:focus-visible,
.selection-menu__option:focus-visible {
  outline: 2px solid var(--focus-ring-color);
  outline-offset: -2px;
}

/* --------------------------------------------------------------------------
Narrow and touch screens
-------------------------------------------------------------------------- */

/* Larger, for fingers. */
@media (pointer: coarse) {
  .selection-menu__item {
    padding: 12px 10px;
  }
}

/* No room beside the menu: an open list replaces its rows. The row that opened it stays
   on top, with its chevron pointing back. */
.selection-menu--panel-open > :not(.is-open) {
  display: none;
}

.selection-menu--compact .selection-menu__flyout {
  position: static;
  padding: 8px 0 0;
  transform: none;
  border-radius: 0;
  background: none;
  box-shadow: none;
}

.selection-menu--panel-open .selection-menu__chevron {
  order: -1;
  margin-left: 0;
  transform: scaleX(-1);
}
</style>
