<script setup lang="ts">

// -----------------------------------------------------------------------
// TableMenuPanel
//
// A floating menu panel for the table controls, placed next to an anchor
// rectangle with Floating UI: it flips to the other side and shifts along the
// edge to stay in the window, and caps its height to the room available
// (scrolling beyond it). The room starts below the note's top bar: the bar and the
// title bar above it are drawn over the table controls, this panel included. The same
// goes for the block bar of touch screens, where the room ends.
//
// The anchor is either a rectangle in viewport coordinates (`anchorRect`) or an
// element (`anchorEl`, used by submenus for their trigger row). The panel is
// positioned with left/top, not a transform, so a submenu panel nested inside
// it is still placed against the viewport.
//
// Also holds the styles shared by every table menu (the `table-menu__*`
// classes), unscoped so the menus that fill this panel can use them.
// -----------------------------------------------------------------------

import { ref, watch, onMounted, nextTick } from 'vue'
import { computePosition, flip, shift, offset, size, type Placement } from '@floating-ui/dom'
import type { AnchorRect } from './types'
import { isNarrowScreen } from '@/shared/screen'
import { menuPadding } from '../../../menuPlacement'

const props = withDefaults(
  defineProps<{
    anchorRect?: AnchorRect | null
    anchorEl?: HTMLElement | null
    placement?: Placement
    /** Gap to the anchor, and shift along it, in px. */
    offset?: number
    crossOffset?: number
  }>(),
  { anchorRect: null, anchorEl: null, placement: 'bottom-start', offset: 6, crossOffset: 0 },
)

const panel = ref<HTMLElement | null>(null)

function edgePadding() {
  const padding = menuPadding()
  // Below the page's bar, or the title bar where that holds it (see TopBar).
  const barBottom = document.querySelector('.top-bar')?.getBoundingClientRect().bottom ?? 0
  const pageTop = document.querySelector('.main-content')?.getBoundingClientRect().top ?? 0
  return { ...padding, top: padding.top + Math.max(barBottom, pageTop) }
}

async function place() {
  const el = panel.value
  if (!el) return
  const rect = props.anchorRect
  const reference = props.anchorEl ?? {
    getBoundingClientRect: () => {
      const r = rect ?? { left: 0, top: 0, width: 0, height: 0 }
      return { x: r.left, y: r.top, left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height }
    },
  }
  const padding = edgePadding()
  const { x, y } = await computePosition(reference, el, {
    strategy: 'fixed',
    placement: props.placement,
    middleware: [
      offset({ mainAxis: props.offset, crossAxis: props.crossOffset }),
      flip({ padding }),
      // With no room on either side, as on a phone, a submenu covers its menu.
      shift({ padding, crossAxis: isNarrowScreen.value }),
      size({
        padding,
        apply({ availableHeight, elements }) {
          elements.floating.style.maxHeight = `${Math.max(120, availableHeight)}px`
        },
      }),
    ],
  })
  el.style.left = `${x}px`
  el.style.top = `${y}px`
}

onMounted(() => nextTick(place))
watch(() => [props.anchorRect && { ...props.anchorRect }, props.anchorEl, props.placement], place, { deep: true })

defineExpose({ place, el: panel })
</script>

<template>
  <div ref="panel" class="table-menu" role="menu" @mousedown.prevent>
    <slot />
  </div>
</template>

<style>
/* The panel: the app's menu look (see NoteMenu.vue): the shared --menu-* theme
   variables, a rounded raised panel, rows that nudge right on hover. */
.table-menu {
  position: fixed;
  left: 0;
  top: 0;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  min-width: 210px;
  padding: var(--menu-padding);
  box-sizing: border-box;
  overflow-y: auto;
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  font-size: var(--font-size-md);
  user-select: none;
  z-index: 25;
}

.table-menu::-webkit-scrollbar {
  width: 6px;
}

.table-menu::-webkit-scrollbar-thumb {
  background: var(--menu-scrollbar-thumb-background);
  border-radius: var(--radius-full);
}

/* One row: icon + label (+ a chevron or switch at the end). */
.table-menu__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  flex: none;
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
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

/* Larger, for fingers. */
@media (pointer: coarse) {
  .table-menu__item {
    padding-block: 12px;
  }
}

.table-menu__item:hover:not(:disabled),
.table-menu__item.is-open {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.table-menu__item:disabled {
  opacity: 0.4;
  cursor: default;
}

.table-menu__icon {
  width: 18px;
  height: 18px;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover */
  transition-property: color;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.table-menu__item:hover:not(:disabled) .table-menu__icon,
.table-menu__item.is-open .table-menu__icon,
.table-menu__item.is-active .table-menu__icon {
  color: inherit;
}

.table-menu__label {
  flex: 1;
}

/* Marks the current choice in a submenu (e.g. the alignment in use). */
.table-menu__item.is-active {
  color: var(--menu-item-text-color-hover);
}

.table-menu__check {
  width: 16px;
  height: 16px;
  flex: none;
  margin-left: 6px;
}

/* A chevron at the end of a row that opens a submenu. */
.table-menu__chevron {
  width: 16px;
  height: 16px;
  flex: none;
  margin-left: 6px;
  color: var(--menu-icon-color);
}

/* Destructive rows (Delete), in the same red as the file tree's Delete item. */
.table-menu__item--danger,
.table-menu__item--danger:hover:not(:disabled),
.table-menu__item--danger .table-menu__icon {
  color: var(--menu-item-danger-text-color);
}

.table-menu__divider {
  flex: none;
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}

/* On/off switch at the end of the header toggle: the app's switch (as in the
   code block's menu). */
.table-menu__switch {
  position: relative;
  flex: none;
  width: 30px;
  height: 17px;
  margin-left: 6px;
  border-radius: var(--radius-full);
  background: var(--switch-track-background);
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-menu__switch::after {
  content: '';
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

.table-menu__switch.is-on {
  background: var(--switch-track-background-checked);
}

.table-menu__switch.is-on::after {
  transform: translateX(13px);
}

/* A color's dot in front of its name (the Text color and Cell color submenus),
   drawn like the bubble menu's. */
.table-menu__dot {
  width: 16px;
  height: 16px;
  flex: none;
  box-sizing: border-box;
  border: 1px solid var(--note-bubble-menu-swatch-border-color);
  border-radius: 50%;
}

/* The "remove color" dot shows an ✕ instead of a color. */
.table-menu__dot--none {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--note-bubble-menu-swatch-none-mark-color);
  font-size: var(--font-size-xs);
}
</style>
