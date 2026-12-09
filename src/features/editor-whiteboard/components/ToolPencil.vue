<script setup lang="ts">

// The pencils that stand in the toolbar's tray, drawn from simple shapes. Each is taller
// than its button, so the bottom is cut off and the button can slide it up and down.

defineProps<{
  name: 'pen' | 'marker' | 'highlighter' | 'eraser'
  color?: string
}>()

</script>

<template>
  <svg width="30" height="96" viewBox="0 0 30 96" aria-hidden="true">

    <template v-if="name === 'pen'">
      <path d="M15 2l-3.4 9h6.8z" :fill="color" />
      <path d="M11.6 11h6.8L24 28H6z" fill="#d8c6a2" />
      <rect x="6" y="28" width="6" height="68" fill="#4c4c52" />
      <rect x="12" y="28" width="6" height="68" fill="#5f5f66" />
      <rect x="18" y="28" width="6" height="68" fill="#3d3d42" />
      <rect x="6" y="36" width="18" height="4" :fill="color" />
    </template>

    <template v-else-if="name === 'marker'">
      <path d="M11 18V9q4-8 8 0v9z" :fill="color" />
      <path d="M9 18h12l3 12H6z" fill="#6c6c73" />
      <rect x="5" y="30" width="20" height="66" rx="2" fill="#4c4c52" />
      <rect x="5" y="40" width="20" height="10" :fill="color" />
    </template>

    <template v-else-if="name === 'highlighter'">
      <path d="M9 20v-9l12-7v16z" :fill="color" />
      <rect x="6" y="20" width="18" height="10" fill="#6c6c73" />
      <rect x="3" y="30" width="24" height="66" rx="3" :fill="color" />
      <rect x="3" y="30" width="7" height="66" fill="#ffffff" fill-opacity=".18" />
    </template>

    <template v-else>
      <rect x="6" y="5" width="18" height="30" rx="6" fill="#eeb0a8" />
      <rect x="5" y="26" width="20" height="70" rx="2" fill="#5f5f66" />
      <rect x="5" y="32" width="20" height="2" fill="#8d8d94" />
    </template>

  </svg>
</template>
