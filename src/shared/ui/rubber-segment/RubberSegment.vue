<!--
  RubberSegment, from Vue Bits: https://vue-bits.dev/c/micro/rubber-segment
  Source: https://github.com/DavidHDev/vue-bits (src/content/Micro/RubberSegment)
  Copyright (c) 2025 David Haz. Used under the MIT + Commons Clause license, whose
  text is in LICENSE.md next to this file.

  A row of options of which one is chosen, marked by a thumb that stretches over to
  the next one. Click an option, drag or flick the thumb, or use the arrow keys.

    <RubberSegment v-model="view" :items="views" :label="t('…')" icon-only block>
      <template #icon="{ item }"><svg …/></template>
    </RubberSegment>

  The `icon` slot draws an item's icon. It is rendered twice per item: in the row and
  in the thumb, which is a second row in the selected colors, clipped to the chosen
  option.

  Changed for yane: plain scoped CSS in place of the Tailwind classes, motion.ts in
  place of the motion-v package, v-model, icons through a slot, the `iconOnly`,
  `block` and `wrap` props, colors from the theme (the segment tokens) instead of props, the
  settings for the movement as constants below, no gap between the track and the thumb,
  the items' `lang`, and clicks without a pointer (screen readers).
-->
<script lang="ts">
export interface RubberSegmentItem {
  value: string
  label: string
  // The label's language, when it isn't the app's, so screen readers pronounce it right.
  lang?: string
}
</script>

<script setup lang="ts" generic="Item extends RubberSegmentItem">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { easeOut, MovingValue, spring } from './motion'

const props = withDefaults(defineProps<{
  items: Item[]
  // What the control chooses, read out by screen readers.
  label: string
  // Show only the icons. The labels become tooltips and the names for screen readers.
  iconOnly?: boolean
  // Fill the width of the parent instead of only taking what the options need.
  block?: boolean
  // Give every option the same width.
  equalSlots?: boolean
  // Break long labels onto more lines where they don't fit on one.
  wrap?: boolean
  size?: 'sm' | 'md' | 'lg'
  draggable?: boolean
  disabled?: boolean
}>(), {
  iconOnly: false,
  block: false,
  equalSlots: true,
  wrap: false,
  size: 'md',
  draggable: true,
  disabled: false,
})

defineSlots<{ icon?(scope: { item: Item }): unknown }>()

const model = defineModel<Item['value']>({ required: true })

// ---------------------------------------------------------------------------
// Feel
// ---------------------------------------------------------------------------

// Choosing another option: the thumb first stretches until it covers both the old
// and the new one, then lets go of the old one.
const STRETCH_SECONDS = 0.19
const LET_GO_SECONDS = 0.15       // After the start, so a little before it's fully stretched
const SETTLE_SECONDS = 0.3
// The edge that comes last runs this far into the thumb, then relaxes.
const SQUASH = 3
const RELAX_SECONDS = 0.16

// Dragging the thumb.
const DRAG_START = 4              // Pixels the pointer moves before it's a drag
const CLICK_SLOP = 10             // Pixels it may move and still be a click
const RUBBER = 0.55               // How far the thumb gives when pulled past the end (0 to 1)
const FLICK_VELOCITY = 110        // Faster than this on release, it moves on to the next option
const FLICK_SECONDS = 0.4
const FLICK_BOUNCE = 0.2
const MAX_VELOCITY = 2000
// How much of the release velocity (pixels per second) it travels on, in pixels. The
// original's `glide` of 75: d / (1 - d) / 1000 with d = 1 - 0.1 * 0.05^0.75.
const GLIDE = 0.0936

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

// ---------------------------------------------------------------------------
// The options and where they are
// ---------------------------------------------------------------------------

const index = computed(() => Math.max(0, props.items.findIndex((item) => item.value === model.value)))

const trackRef = useTemplateRef<HTMLDivElement>('trackRef')
const thumbRef = useTemplateRef<HTMLDivElement>('thumbRef')

// Left and right edge of each option and the width of the row.
let slots: { left: number; right: number }[] = []
let rowWidth = 0
// The option the thumb is on or on its way to. Can be ahead of `index` until the
// parent has passed the new value back in.
let committed = index.value

const left = new MovingValue(drawThumb)
const right = new MovingValue(drawThumb)

function drawThumb() {
  if (!thumbRef.value) return
  const fromRight = Math.max(0, rowWidth - right.value)
  const fromLeft = Math.max(0, left.value)
  thumbRef.value.style.clipPath = `inset(0 ${fromRight}px 0 ${fromLeft}px round var(--segment-radius))`
}

// The thumb row lies exactly over the options and has the same cells.
function measure() {
  const row = thumbRef.value
  if (!row) return
  const box = row.getBoundingClientRect()
  rowWidth = box.width
  slots = Array.from(row.children, (cell) => {
    const rect = cell.getBoundingClientRect()
    return { left: rect.left - box.left, right: rect.right - box.left }
  })
  jumpTo(committed)
}

let observer: ResizeObserver | undefined

onMounted(() => {
  measure()
  // Also fires when the control was hidden (no size) and is shown again.
  observer = new ResizeObserver(measure)
  if (trackRef.value) observer.observe(trackRef.value)
  void document.fonts?.ready.then(measure)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  clearTimeout(letGo)
  left.stop()
  right.stop()
})

watch(
  () => [props.items.map((item) => `${item.value}|${item.label}`).join(), props.size, props.equalSlots, props.iconOnly, props.block],
  () => {
    committed = index.value
    measure()
  },
  { flush: 'post' },
)

// The value was changed from outside.
watch(index, (next) => {
  if (drag || next === committed) return
  committed = next
  jumpTo(next)
}, { flush: 'post' })

// ---------------------------------------------------------------------------
// Moving the thumb
// ---------------------------------------------------------------------------

let letGo: ReturnType<typeof setTimeout> | undefined

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function commit(next: number) {
  committed = next
  if (next !== index.value) model.value = props.items[next].value
}

function jumpTo(to: number) {
  clearTimeout(letGo)
  const slot = slots[to]
  if (!slot) return
  left.set(slot.left)
  right.set(slot.right)
}

// Stretch over to another option, then land on it.
function travelTo(from: number, to: number) {
  const a = slots[from]
  const b = slots[to]
  if (!a || !b || reducedMotion()) {
    jumpTo(to)
    return
  }
  clearTimeout(letGo)
  left.follow(easeOut(left.value, Math.min(a.left, b.left), STRETCH_SECONDS))
  right.follow(easeOut(right.value, Math.max(a.right, b.right), STRETCH_SECONDS))
  letGo = setTimeout(() => land(to, { squash: true }), LET_GO_SECONDS * 1000)
}

// Spring onto an option. `velocity` is that of the released thumb; without it, each
// edge carries on at its own.
function land(to: number, { velocity, flick = false, squash = false }: { velocity?: number; flick?: boolean; squash?: boolean } = {}) {
  const slot = slots[to]
  if (!slot) return
  const forward = slot.left + slot.right >= left.value + right.value
  const [lead, leadTo, trail, trailTo] = forward
    ? [right, slot.right, left, slot.left]
    : [left, slot.left, right, slot.right]
  const speed = (edge: MovingValue) => clamp(velocity ?? edge.velocity, -MAX_VELOCITY, MAX_VELOCITY)

  lead.follow(flick
    ? spring(lead.value, leadTo, speed(lead), FLICK_SECONDS, FLICK_BOUNCE)
    : spring(lead.value, leadTo, speed(lead), SETTLE_SECONDS))

  const squashTo = trailTo + (squash ? (forward ? SQUASH : -SQUASH) : 0)
  trail.follow(spring(trail.value, squashTo, speed(trail), SETTLE_SECONDS), () => {
    if (squash) trail.follow(spring(trail.value, trailTo, 0, RELAX_SECONDS))
  })
}

function select(to: number) {
  if (to === committed) return
  const from = committed
  commit(to)
  travelTo(from, to)
}

// ---------------------------------------------------------------------------
// Pointer: click an option, or drag the thumb
// ---------------------------------------------------------------------------

interface Drag {
  pointer: number
  slot: number              // The option that was pressed
  startX: number
  onThumb: boolean          // Only the thumb can be dragged
  moving: boolean           // Far enough from the start to be a drag
  grip: number              // Where on the thumb it's held
  width: number             // The thumb's width
  trail: { time: number; x: number }[]  // The last positions, for the velocity
}

let drag: Drag | null = null
const held = ref(false)
const pressed = ref<number | null>(null)

function pointerX(event: PointerEvent) {
  return event.clientX - (thumbRef.value?.getBoundingClientRect().left ?? 0)
}

function onPointerDown(event: PointerEvent, slot: number) {
  if (props.disabled || drag || event.button !== 0) return
  // The moves outside the control still belong to it.
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  const x = pointerX(event)
  const onThumb = props.draggable && x >= left.value && x <= right.value
  drag = {
    pointer: event.pointerId, slot, startX: x, onThumb, moving: false, grip: 0, width: 0,
    trail: [{ time: event.timeStamp, x }],
  }
  if (!onThumb) pressed.value = slot
}

function onPointerMove(event: PointerEvent) {
  if (!drag?.onThumb || event.pointerId !== drag.pointer) return
  const x = pointerX(event)
  drag.trail.push({ time: event.timeStamp, x })
  if (drag.trail.length > 8) drag.trail.shift()

  if (!drag.moving) {
    if (Math.abs(x - drag.startX) < DRAG_START) return
    clearTimeout(letGo)
    drag.moving = true
    drag.grip = x - left.value
    drag.width = right.value - left.value
    held.value = true
  }

  const { width } = drag
  const wanted = x - drag.grip
  const max = rowWidth - width
  const start = clamp(wanted, 0, max)
  // Past an end the thumb stays there and gets narrower, less and less the further
  // it's pulled.
  const over = reducedMotion() ? 0 : Math.abs(wanted - start)
  const give = (over * width * RUBBER) / (width + RUBBER * over)
  left.set(start + (wanted > max ? give : 0))
  right.set(start + width - (wanted < 0 ? give : 0))
}

// Velocity over the last tenth of a second before the release.
function releaseVelocity(trail: Drag['trail'], now: number) {
  const recent = trail.filter(({ time }) => now - time <= 100)
  const first = recent[0]
  const last = recent[recent.length - 1]
  if (!first || last.time - first.time < 8) return 0
  return ((last.x - first.x) / (last.time - first.time)) * 1000
}

function nearestSlot(x: number) {
  const distances = slots.map((slot) => Math.abs((slot.left + slot.right) / 2 - x))
  return distances.indexOf(Math.min(...distances))
}

function endDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return null
  const ended = drag
  drag = null
  held.value = false
  pressed.value = null
  return ended
}

function onPointerUp(event: PointerEvent) {
  const ended = endDrag(event)
  if (!ended) return
  if (!ended.moving) {
    if (Math.abs(pointerX(event) - ended.startX) <= CLICK_SLOP) select(ended.slot)
    return
  }
  const velocity = releaseVelocity(ended.trail, event.timeStamp)
  const flick = Math.abs(velocity) > FLICK_VELOCITY
  let to = nearestSlot((left.value + right.value) / 2 + velocity * GLIDE)
  if (flick && to === committed) to = clamp(to + Math.sign(velocity), 0, props.items.length - 1)
  commit(to)
  if (reducedMotion()) jumpTo(to)
  else land(to, { velocity, flick, squash: flick })
}

// Also runs after every pointerup (the capture ends), where there's no drag left.
function onPointerCancel(event: PointerEvent) {
  const ended = endDrag(event)
  if (!ended?.moving) return
  if (reducedMotion()) jumpTo(committed)
  else land(committed)
}

// Pointers are handled above. A click without one comes from a screen reader, a
// script or a key (detail 0).
function onClick(event: MouseEvent, slot: number) {
  if (event.detail === 0) select(slot)
}

// ---------------------------------------------------------------------------
// Keyboard: only the chosen option can be tabbed to, the arrow keys choose
// ---------------------------------------------------------------------------

function onKeydown(event: KeyboardEvent) {
  const last = props.items.length - 1
  let to: number
  switch (event.key) {
    case 'ArrowRight': case 'ArrowDown': to = Math.min(last, index.value + 1); break
    case 'ArrowLeft': case 'ArrowUp': to = Math.max(0, index.value - 1); break
    case 'Home': to = 0; break
    case 'End': to = last; break
    default: return
  }
  event.preventDefault()
  if (to === index.value) return
  commit(to)
  // No movement: holding a key would run ahead of it.
  jumpTo(to)
  trackRef.value?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus()
}
</script>

<template>
  <div
    ref="trackRef"
    role="radiogroup"
    class="segment"
    :class="[`segment--${size}`, {
      'segment--block': block,
      'segment--equal': equalSlots,
      'segment--wrap': wrap,
      'segment--draggable': draggable,
      'segment--disabled': disabled,
      'is-held': held,
    }]"
    :aria-label="label"
    :aria-disabled="disabled || undefined"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @lostpointercapture="onPointerCancel"
  >
    <button
      v-for="(item, i) in items"
      :key="item.value"
      type="button"
      role="radio"
      class="segment__cell segment__option"
      :class="{ 'is-pressed': pressed === i }"
      :lang="item.lang"
      :aria-checked="i === index"
      :aria-label="iconOnly ? item.label : undefined"
      :title="iconOnly ? item.label : undefined"
      :tabindex="i === index ? 0 : -1"
      :disabled="disabled"
      @pointerdown="onPointerDown($event, i)"
      @click="onClick($event, i)"
      @keydown="onKeydown"
    >
      <slot name="icon" :item="item" />
      <span v-if="!iconOnly">{{ item.label }}</span>
    </button>

    <!-- The thumb: the same row again in the selected colors. Only the part between
         its two edges shows (see drawThumb). -->
    <div ref="thumbRef" class="segment__thumb" aria-hidden="true">
      <span v-for="item in items" :key="item.value" class="segment__cell">
        <slot name="icon" :item="item" />
        <span v-if="!iconOnly">{{ item.label }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
  .segment,
  .segment * {
    box-sizing: border-box;
  }

  .segment {
    position: relative;
    display: inline-grid;
    grid-auto-flow: column;
    grid-auto-columns: auto;
    border-radius: var(--segment-radius);
    background: var(--segment-track-background);
    font-size: var(--_segment-font-size);
    vertical-align: middle;
    user-select: none;
    touch-action: pan-y;
  }

  .segment--sm {
    --_segment-height: 28px;
    --_segment-font-size: var(--font-size-xs);
    --_segment-padding: 10px;
    --_segment-icon-size: 16px;
  }

  .segment--md {
    --_segment-height: 36px;
    --_segment-font-size: var(--font-size-sm);
    --_segment-padding: 14px;
    --_segment-icon-size: 18px;
  }

  .segment--lg {
    --_segment-height: 44px;
    --_segment-font-size: var(--font-size-md);
    --_segment-padding: 18px;
    --_segment-icon-size: 20px;
  }

  .segment--block {
    display: grid;
    width: 100%;
  }

  .segment--equal,
  .segment--equal .segment__thumb {
    grid-auto-columns: minmax(0, 1fr);
  }

  .segment--disabled {
    opacity: 0.5;
    pointer-events: none;
  }

  /* An option, in the row and in the thumb: both need the same size and place. */
  .segment__cell {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: var(--_segment-height);
    margin: 0;
    padding: 0 var(--_segment-padding);
    border: none;
    border-radius: var(--segment-radius);
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
  }

  .segment--wrap .segment__cell {
    height: auto;
    min-height: var(--_segment-height);
    padding-block: 6px;
    line-height: 1.3;
    text-align: center;
    white-space: normal;
  }

  @media (max-width: 719.98px) {
    .segment--wrap .segment__cell {
      padding-inline: 6px;
    }
  }

  .segment__cell :slotted(svg) {
    display: block;
    flex: none;
    width: var(--_segment-icon-size);
    height: var(--_segment-icon-size);
    fill: currentColor;
  }

  .segment__option {
    color: var(--segment-text-color);
    cursor: pointer;
    transition-property: color, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .segment__option:hover {
    color: var(--segment-text-color-hover);
  }

  .segment__option[aria-checked='true'] {
    cursor: default;
  }

  .segment--draggable .segment__option[aria-checked='true'] {
    cursor: grab;
  }

  .segment--draggable.is-held .segment__option {
    cursor: grabbing;
  }

  .segment__option:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 3px;
  }

  .segment__thumb {
    position: absolute;
    inset: 0;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: auto;
    background: var(--segment-thumb-background);
    color: var(--segment-text-color-selected);
    pointer-events: none;
  }

  @media (prefers-reduced-motion: no-preference) {
    .segment__option.is-pressed {
      transform: scale(0.96);
    }
  }
</style>
