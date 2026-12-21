<script setup lang="ts">

import { computed } from 'vue'
import StyleSlider from '@/features/editor-whiteboard/components/StyleSlider.vue'
import ToolIcon from '@/features/editor-whiteboard/components/ToolIcon.vue'
import { isLineTool, isShapeTool, LINES, SHAPES } from '@/features/editor-whiteboard/components/toolChoices'
import { RANDOM_COLOR } from '@/features/editor-whiteboard/items/styles'
import type { StyleOption, StyleSetting } from '@/features/editor-whiteboard/items/styles'
import type { ItemStyle } from '@/features/editor-whiteboard/items/types'
import type { StyleSettings, ToolName } from '@/features/editor-whiteboard/tools/boardSession'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// The settings for what's selected or about to be drawn, floating above the toolbar. It
// only shows what the session hands it, so what's on it is decided by the lists in
// items/styles.ts. With a shape or line tool active, it also picks which one is drawn.

const props = defineProps<{
  state: StyleSettings
  tool: ToolName
  heading?: string
}>()

const emit = defineEmits<{
  change: [patch: Partial<ItemStyle>]
  preview: [patch: Partial<ItemStyle>]
  'update:tool': [tool: ToolName]
}>()

const toolChoices = computed(() => {
  if (!isShapeTool(props.tool) && !isLineTool(props.tool)) return []
  return [{ label: t('editorWhiteboard.flyout.shape'), options: SHAPES }, { label: t('editorWhiteboard.flyout.lineType'), options: LINES }]
})

const pick = (setting: StyleSetting, option: StyleOption) => {
  emit('change', { [setting.field]: option })
}

const optionLabel = (setting: StyleSetting, option: StyleOption) => {
  if (option === null) return t(setting.none ?? setting.label)
  if (setting.control === 'color' && option === RANDOM_COLOR) return t('editorWhiteboard.styles.randomColor')
  if (setting.control === 'lineStyle') return t(`editorWhiteboard.styles.lineStyles.${String(option)}`)
  return setting.control === 'size' ? `${option} px` : String(option)
}

// The random option is a wheel of the colours it picks from.
const randomSwatch = (setting: StyleSetting) => {
  const colors = setting.options.filter((option) => typeof option === 'string' && option !== RANDOM_COLOR)
  const step = 360 / colors.length
  return { background: `conic-gradient(${colors.map((color, i) => `${color} ${i * step}deg ${(i + 1) * step}deg`).join(', ')})` }
}

// The pill's thickness is the stroke width itself, unless the set would outgrow the
// button. Then they all shrink together, so it still reads as thin to thick.
const MAX_PILL_PX = 16
const pillThickness = (setting: StyleSetting, width: StyleOption) => (
  Number(width) * Math.min(MAX_PILL_PX / Math.max(...setting.options.map(Number)), 1)
)

</script>

<template>
  <!-- A press here mustn't take the focus, or text being typed would be committed. -->
  <div class="board-flyout" @mousedown.prevent>
    <div v-if="heading" class="board-flyout__heading">
      {{ heading }}
    </div>

    <div
      v-for="choice in toolChoices"
      :key="choice.label"
      class="board-flyout__options"
      role="radiogroup"
      :aria-label="choice.label"
    >
      <button
        v-for="option in choice.options"
        :key="option.value"
        type="button"
        class="board-flyout__btn board-flyout__btn--tool"
        :class="{ 'is-active': tool === option.value }"
        role="radio"
        :aria-checked="tool === option.value"
        :title="t(option.label)"
        :aria-label="t(option.label)"
        @click="emit('update:tool', option.value)"
      >
        <ToolIcon :name="option.value" />
      </button>
    </div>

    <template v-for="setting in state.settings" :key="setting.field">
      <StyleSlider
        v-if="setting.control === 'slider'"
        class="board-flyout__section"
        :value="Number(state.values[setting.field] ?? setting.unset)"
        :min="setting.range!.min"
        :max="setting.range!.max"
        :label="t(setting.label)"
        @preview="emit('preview', { [setting.field]: $event })"
        @change="emit('change', { [setting.field]: $event })"
      />
      <div
        v-else
        class="board-flyout__section"
        role="radiogroup"
        :aria-label="t(setting.label)"
      >
        <span class="board-flyout__title">
          {{ t(setting.label) }}
        </span>

        <div class="board-flyout__options" :class="{ 'board-flyout__options--colors': setting.control === 'color' }">
          <button
            v-for="option in setting.options"
            :key="String(option)"
            type="button"
            class="board-flyout__btn"
            :class="{ 'is-active': state.values[setting.field] === option }"
            role="radio"
            :aria-checked="state.values[setting.field] === option"
            :title="optionLabel(setting, option)"
            :aria-label="optionLabel(setting, option)"
            @click="pick(setting, option)"
          >
            <span v-if="setting.control === 'color' && option === null && setting.noneMark === 'auto'" class="board-flyout__swatch board-flyout__swatch--auto" />
            <span v-else-if="setting.control === 'color' && option === null" class="board-flyout__swatch board-flyout__swatch--none" />
            <span v-else-if="setting.control === 'color' && option === RANDOM_COLOR" class="board-flyout__swatch" :style="randomSwatch(setting)" />
            <span v-else-if="setting.control === 'color'" class="board-flyout__swatch" :style="{ backgroundColor: String(option) }" />
            <span v-else-if="setting.control === 'size'" class="board-flyout__size-pill" :style="{ height: pillThickness(setting, option) + 'px' }" />
            <!-- The line styles are also CSS border styles, so the preview needs no mapping. -->
            <span v-else class="board-flyout__line-preview" :style="{ borderTopStyle: option as 'solid' }" />
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.board-flyout {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 284px;
  padding: 10px;
  overflow: hidden auto;
  scrollbar-width: thin;
  scrollbar-color: var(--whiteboard-toolbar-flyout-scrollbar-thumb-background) transparent;
  background: var(--toolbar-flyout-background);
  border-radius: var(--toolbar-radius);
  box-shadow: var(--toolbar-shadow);
  font-size: var(--font-size-md);
  user-select: none;
}

.board-flyout__heading {
  flex: none;
  padding: 2px 6px 0;
  color: var(--toolbar-flyout-heading-text-color);
  font-size: var(--font-size-md);
  font-weight: 600;
}

.board-flyout__section {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* The Label role, as the slash menu's section labels. */
.board-flyout__title {
  padding: 4px 6px 0;
  color: var(--toolbar-section-label-text-color);
  font-size: var(--font-size-2xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.board-flyout__options {
  flex: none;
  display: flex;
  gap: 2px;
}

/* Long enough to wrap, so it's a grid that keeps the swatches in columns. */
.board-flyout__options--colors {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0;
}

.board-flyout__btn {
  flex: 1 1 0;
  min-width: 0;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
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

.board-flyout__btn:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
}

/* The picked option, whether a shape, a thickness or a line style: the accent, as
   in the selection menu and the toolbar, so "chosen" looks the same everywhere. */
.board-flyout__btn.is-active,
.board-flyout__btn.is-active:hover {
  background: var(--toolbar-button-background-selected);
  color: var(--toolbar-button-text-color-selected);
}

/* A picked color shows as a ring around its swatch, not as a filled button. */
.board-flyout__options--colors .board-flyout__btn.is-active {
  background: transparent;
}

.board-flyout__options--colors .board-flyout__btn.is-active:hover {
  background: var(--swatch-button-background-hover);
}

.board-flyout__btn:focus-visible {
  outline: 2px solid var(--focus-ring-color);
  outline-offset: -2px;
}

/* Narrows a little when a scrollbar takes up room. */
.board-flyout__btn--tool {
  flex: 0 1 42px;
  height: 42px;
}

.board-flyout__swatch {
  flex: none;
  box-sizing: border-box;
  width: 22px;
  height: 22px;
  border: 1px solid var(--swatch-border-color);
  border-radius: 50%;
}

.is-active > .board-flyout__swatch {
  box-shadow: 0 0 0 2px var(--swatch-ring-gap-color), 0 0 0 4px var(--swatch-ring-color-selected);
}

/* Half light, half dark, for a colour picked to read on what's behind it. */
.board-flyout__swatch--auto {
  background: linear-gradient(135deg, #ffffff 50%, #1d1d1f 50%);
}

/* An empty circle with a line through it, for no color at all. */
.board-flyout__swatch--none {
  border-color: currentColor;
  background: linear-gradient(
    to top right,
    transparent calc(50% - 1px),
    currentColor calc(50% - 1px),
    currentColor calc(50% + 1px),
    transparent calc(50% + 1px)
  );
}

/* A horizontal pill whose thickness represents a stroke width. */
.board-flyout__size-pill {
  flex: none;
  width: 32px;
  border-radius: var(--radius-full);
  background: currentColor;
}

/* A short rule previewing a line style. */
.board-flyout__line-preview {
  flex: none;
  width: 44px;
  border-top: 3px solid currentColor;
}
</style>
