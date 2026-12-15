<script setup lang="ts">
// -----------------------------------------------------------------------
// TimelineScaleMenu
//
// The time scale dropdown in the timeline's header: a button naming the current
// scale, and a menu of every scale with a tick by the current one. Closes on a
// pick, an outside press, or Escape.
// -----------------------------------------------------------------------

import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { SCALES, scaleById, type ScaleId } from './scales'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{ scale: ScaleId }>()
const emit = defineEmits<{ select: [scale: ScaleId] }>()

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)

const current = computed(() => scaleById(props.scale))

// A divider before the first multi-year scale and the first deep-time scale.
const DIVIDER_BEFORE = new Set<ScaleId>(['5y', '10ky'])

// Opens upward when there's no room for the menu below the button but there is above.
const MENU_HEIGHT = 500
const upward = ref(false)

function toggle() {
  if (!open.value && trigger.value) {
    const box = trigger.value.getBoundingClientRect()
    upward.value = box.bottom + MENU_HEIGHT > window.innerHeight && box.top > MENU_HEIGHT
  }
  open.value = !open.value
}

function pick(id: ScaleId) {
  open.value = false
  if (id !== props.scale) emit('select', id)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value) return
  event.stopPropagation()
  open.value = false
  trigger.value?.focus()
}

function onDocPointerDown(event: PointerEvent) {
  if (!open.value) return
  if (root.value && event.target instanceof Node && root.value.contains(event.target)) return
  open.value = false
}

onMounted(() => document.addEventListener('pointerdown', onDocPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointerDown))
</script>

<template>
  <div ref="root" class="timeline-scale" @keydown="onKeydown">
    <button
      ref="trigger"
      type="button"
      class="timeline-scale__trigger"
      :class="{ 'is-open': open }"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-label="t('editorNote.timeline.scale.label', { scale: t(current.label) })"
      @click="toggle"
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M320-400q-17 0-28.5-11.5T280-440q0-17 11.5-28.5T320-480q17 0 28.5 11.5T360-440q0 17-11.5 28.5T320-400Zm160 0q-17 0-28.5-11.5T440-440q0-17 11.5-28.5T480-480q17 0 28.5 11.5T520-440q0 17-11.5 28.5T480-400Zm160 0q-17 0-28.5-11.5T600-440q0-17 11.5-28.5T640-480q17 0 28.5 11.5T680-440q0 17-11.5 28.5T640-400ZM200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-80h80v80h320v-80h80v80h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Zm0-480h560v-80H200v80Zm0 0v-80 80Z"/></svg>
      <span class="timeline-scale__label">{{ t(current.label) }}</span>
      <svg class="timeline-scale__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></svg>
    </button>

    <div v-if="open" class="timeline-scale__menu" :class="{ 'is-upward': upward }" role="menu" :aria-label="t('editorNote.timeline.scale.title')">
      <div class="timeline-scale__heading">{{ t('editorNote.timeline.scale.title') }}</div>
      <template v-for="option in SCALES" :key="option.id">
        <div v-if="DIVIDER_BEFORE.has(option.id)" class="timeline-scale__divider" role="separator"></div>
        <button
          type="button"
          class="timeline-scale__item"
          :class="{ 'is-checked': option.id === scale }"
          role="menuitemradio"
          :aria-checked="option.id === scale"
          @click="pick(option.id)"
        >
          <span class="timeline-scale__check">
            <svg v-if="option.id === scale" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true">
              <path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z" />
            </svg>
          </span>
          {{ t(option.label) }}
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.timeline-scale {
  position: relative;
}

.timeline-scale__trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 6px 0 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: var(--note-timeline-control-background);
  color: var(--note-timeline-scale-button-text-color);
  font-family: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.timeline-scale__trigger:hover,
.timeline-scale__trigger.is-open {
  background: var(--note-timeline-scale-button-background-open);
}

.timeline-scale__trigger svg {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--note-timeline-muted-text-color);
}

.timeline-scale__trigger .timeline-scale__chevron {
  width: 18px;
  height: 18px;
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.timeline-scale__trigger.is-open .timeline-scale__chevron {
  transform: rotate(180deg);
}

.timeline-scale__label {
  white-space: nowrap;
}

.timeline-scale__menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  width: 200px;
  box-sizing: border-box;
  padding: var(--menu-padding);
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  user-select: none;
}

.timeline-scale__menu.is-upward {
  top: auto;
  bottom: calc(100% + 6px);
}

.timeline-scale__heading {
  padding: 2px 10px 6px;
  color: var(--menu-section-label-text-color);
  font-size: var(--font-size-xs);
  font-weight: 500;
}

.timeline-scale__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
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

.timeline-scale__item:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.timeline-scale__item.is-checked {
  color: var(--menu-item-text-color-hover);  /* The row has no accent fill */
}

.timeline-scale__check {
  display: inline-flex;
  flex: none;
  width: 18px;
  height: 18px;
}

.timeline-scale__check svg {
  width: 18px;
  height: 18px;
}

.timeline-scale__divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}
</style>
