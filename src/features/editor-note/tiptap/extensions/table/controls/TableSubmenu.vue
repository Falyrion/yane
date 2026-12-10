<script setup lang="ts">

// -----------------------------------------------------------------------
// TableSubmenu
//
// A menu row that opens a second panel beside it (Text color ›, Alignment ›).
// It opens on hover or click and closes shortly after the pointer leaves both
// the row and the panel, so moving onto the panel doesn't dismiss it (the
// same pattern as the bubble menu's fly-outs).
//
// The panel opens flush against the menu's right edge (offset = the menu's 6px
// padding, as the bubble menu's fly-outs do), or its left edge when there's no room.
// -----------------------------------------------------------------------

import { ref, onBeforeUnmount } from 'vue'
import TableIcon from './TableIcon.vue'
import type { TableIconName } from './icons'
import TableMenuPanel from './TableMenuPanel.vue'

defineProps<{
  icon: TableIconName
  label: string
}>()

const open = ref(false)
const trigger = ref<HTMLElement | null>(null)
let closeTimer: ReturnType<typeof setTimeout> | undefined

function show() {
  clearTimeout(closeTimer)
  open.value = true
}

function scheduleClose() {
  clearTimeout(closeTimer)
  closeTimer = setTimeout(() => (open.value = false), 140)
}

onBeforeUnmount(() => clearTimeout(closeTimer))
</script>

<template>
  <div class="table-submenu" @mouseenter="show" @mouseleave="scheduleClose">
    <button
      ref="trigger"
      type="button"
      class="table-menu__item"
      :class="{ 'is-open': open }"
      role="menuitem"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="show"
    >
      <TableIcon :name="icon" class="table-menu__icon" />
      <span class="table-menu__label">{{ label }}</span>
      <TableIcon name="chevronRight" class="table-menu__chevron" />
    </button>
    <TableMenuPanel
      v-if="open"
      :anchor-el="trigger"
      placement="right-start"
      :offset="6"
      :cross-offset="-6"
      @mouseenter="show"
      @mouseleave="scheduleClose"
    >
      <slot />
    </TableMenuPanel>
  </div>
</template>

<style scoped>
.table-submenu {
  flex: none;
}
</style>
