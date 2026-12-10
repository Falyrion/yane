<script setup lang="ts">

// A line icon for the table controls (paths in icons.ts): a 24×24 grid with a
// round stroke in `currentColor`, so it takes the color of the row or button it
// sits in.

import { computed } from 'vue'
import { TABLE_ICONS, type TableIconName } from './icons'

const props = defineProps<{ name: TableIconName }>()

// The dot icons are zero-length strokes; a heavier stroke makes them round dots.
const strokeWidth = computed(() => (props.name === 'dragGrip' || props.name === 'grip' ? 3.5 : 2))
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path :d="TABLE_ICONS[name]" />
  </svg>
</template>
