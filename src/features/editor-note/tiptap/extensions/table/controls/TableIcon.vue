<script setup lang="ts">

// An icon for the table controls (paths in icons.ts), in `currentColor` so it
// takes the color of the row or button it sits in. A line icon is a round 2px
// stroke on a 24×24 grid; a filled icon is a solid shape with no stroke.

import { computed } from 'vue'
import { TABLE_ICONS, type FilledTableIcon, type TableIconName } from './icons'

const props = defineProps<{ name: TableIconName }>()

const icon = computed(() => {
  const entry: string | FilledTableIcon = TABLE_ICONS[props.name]
  if (typeof entry !== 'string') return { d: entry.fill, viewBox: entry.viewBox ?? '0 0 24 24', filled: true }
  return { d: entry, viewBox: '0 0 24 24', filled: false }
})

// The dot icons are zero-length strokes; a heavier stroke makes them round dots.
const strokeWidth = computed(() => (props.name === 'dragGrip' || props.name === 'grip' ? 3.5 : 2))
</script>

<template>
  <svg
    v-if="icon.filled"
    :viewBox="icon.viewBox"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path :d="icon.d" />
  </svg>
  <svg
    v-else
    :viewBox="icon.viewBox"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path :d="icon.d" />
  </svg>
</template>
