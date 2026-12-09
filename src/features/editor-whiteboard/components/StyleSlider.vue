<script setup lang="ts">

import { computed, onBeforeUnmount, ref } from 'vue'

// A slider for a style setting that takes any whole number in a range, as a font size
// does. It's drawn here rather than being an <input type="range">, since the menus it
// sits in keep a press from taking the focus (so text being typed stays open), and a
// native slider can't be dragged that way. While dragged it reports each value as a
// preview, and the one it's let go at as the change, so a drag undoes as one step.

const props = defineProps<{
  value: number
  min: number
  max: number
  label: string
}>()

const emit = defineEmits<{
  preview: [value: number]
  change: [value: number]
}>()

const track = ref<HTMLElement | null>(null)
const dragged = ref<number | null>(null) // the value while dragging
let pointerId: number | null = null

const clamp = (value: number) => Math.min(Math.max(Math.round(value), props.min), props.max)

// A value outside the range, as from scaling a label with its handles, sits at an end.
const shown = computed(() => dragged.value ?? props.value)
const fraction = computed(() => (Math.min(Math.max(shown.value, props.min), props.max) - props.min) / Math.max(props.max - props.min, 1))
const percent = computed(() => `${fraction.value * 100}%`)

function valueAt(clientX: number): number {
  const rect = track.value!.getBoundingClientRect()
  const at = rect.width > 0 ? (clientX - rect.left) / rect.width : 0
  return clamp(props.min + at * (props.max - props.min))
}

function slideTo(clientX: number) {
  const next = valueAt(clientX)
  if (next === dragged.value) return
  dragged.value = next
  emit('preview', next)
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  pointerId = event.pointerId
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  slideTo(event.clientX)
}

function onPointerMove(event: PointerEvent) {
  if (event.pointerId === pointerId) slideTo(event.clientX)
}

function finish() {
  if (pointerId === null) return
  pointerId = null
  const value = dragged.value
  dragged.value = null
  if (value !== null) emit('change', value)
}

function onPointerUp(event: PointerEvent) {
  if (event.pointerId === pointerId) finish()
}

// The keys a native slider has. Each press is its own change.
function onKeyDown(event: KeyboardEvent) {
  const steps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }
  let next: number | null = null
  if (event.key in steps) next = clamp(props.value + steps[event.key])
  else if (event.key === 'Home') next = props.min
  else if (event.key === 'End') next = props.max
  if (next === null) return
  event.preventDefault()
  event.stopPropagation() // the board would take arrow keys as its own
  if (next !== props.value) emit('change', next)
}

// Gone mid-drag, as when the menu closes: what was shown is what was picked.
onBeforeUnmount(finish)

</script>

<template>
  <div class="style-slider">
    <div class="style-slider__header">
      <span class="style-slider__label">{{ label }}</span>
      <span class="style-slider__value">{{ Math.round(shown) }} px</span>
    </div>
    <div
      class="style-slider__control"
      role="slider"
      tabindex="0"
      :aria-label="label"
      :aria-valuemin="min"
      :aria-valuemax="max"
      :aria-valuenow="Math.round(shown)"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="finish"
      @lostpointercapture="finish"
      @keydown="onKeyDown"
    >
      <div ref="track" class="style-slider__track">
        <div class="style-slider__fill" :style="{ width: percent }" />
        <div class="style-slider__thumb" :class="{ 'is-dragging': dragged !== null }" :style="{ left: percent }" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.style-slider {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 170px;
}

.style-slider__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 2px 6px 0;
  font-size: var(--font-size-xs);
}

/* The Label role, as the section titles in the tool flyout. */
.style-slider__label {
  color: var(--slider-label-text-color);
  font-size: var(--font-size-2xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.style-slider__value {
  color: var(--slider-value-text-color);
  font-variant-numeric: tabular-nums;
}

/* Taller than the track, so it's easy to grab. */
.style-slider__control {
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 14px;
  border-radius: var(--radius-lg);
  outline: none;
  cursor: pointer;
  touch-action: none;
}

/* The same ring as buttons in a note (main.css). */
.style-slider__control:focus-visible {
  outline: 2px solid var(--focus-ring-color);
  outline-offset: -2px;
}

.style-slider__track {
  position: relative;
  flex: 1;
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--slider-track-background);
}

.style-slider__fill {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: inherit;
  background: var(--slider-fill-background);
}

.style-slider__thumb {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--slider-thumb-background);
  transform: translate(-50%, -50%);
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.style-slider__control:hover .style-slider__thumb,
.style-slider__thumb.is-dragging {
  transform: translate(-50%, -50%) scale(1.15);
}
</style>
