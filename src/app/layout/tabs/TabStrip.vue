<!--
The open tabs, in the title bar. A tab shows a page or another view of the app (see
useTabsStore); clicking it goes there, a middle click or its × closes it, and the + opens
a new one on the home page. Dragging one reorders them (see useTabStripDrag).

A narrow screen has no room for a strip and shows a list instead (see TabList.vue).
-->

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useTabsStore } from '@/features/pages'
import TabIcon from './TabIcon.vue'
import { useTabStripDrag } from './useTabStripDrag'
import { useTabItems } from './useTabItems'
import { isNoteFocused } from './useTabShortcuts'

// Where in the window the part of the title bar ends that a tab can be dragged over.
const props = defineProps<{ rightEdge: () => number }>()

const { t } = useI18n()
const tabsStore = useTabsStore()
const { tabs, activeId } = storeToRefs(tabsStore)

const items = useTabItems()

// -----------------------------------------------------------------------
// Many tabs: they shrink, then the strip scrolls
// -----------------------------------------------------------------------

const listEl = ref<HTMLElement | null>(null)
const newButtonEl = ref<HTMLElement | null>(null)

function revealActive() {
  listEl.value?.querySelector('.tab.is-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
watch([activeId, () => tabs.value.length], () => nextTick(revealActive))

// The strip has no scrollbar, so a plain mouse wheel scrolls it sideways.
function onWheel(event: WheelEvent) {
  if (listEl.value && event.deltaX === 0) listEl.value.scrollLeft += event.deltaY
}

// -----------------------------------------------------------------------
// Reordering
// -----------------------------------------------------------------------

const { drag, raisedId, canLeaveRow, order, transformOf, newButtonTransform, onPointerDown } = useTabStripDrag(
  listEl,
  newButtonEl,
  () => tabs.value.map((tab) => tab.id),
  tabsStore.move,
  () => props.rightEdge(),
)

// The tabs with a line before them: those next to another inactive tab. The active and the
// dragged tab mark their edges with their own shape.
const separated = computed(() => {
  const isPlain = (id: string | undefined) => id !== undefined && id !== activeId.value && id !== raisedId.value
  return new Set(order.value.filter((id, i) => isPlain(id) && isPlain(order.value[i - 1])))
})

// -----------------------------------------------------------------------
// Focus
// -----------------------------------------------------------------------

function onMouseDown(event: MouseEvent) {
  if (isNoteFocused()) event.preventDefault()
}

onMounted(revealActive)
</script>

<template>
  <nav class="tab-strip" :aria-label="t('app.tabs.label')" @mousedown="onMouseDown">
    <!-- A custom page icon is an image, which the browser would start dragging itself -->
    <div
      ref="listEl"
      class="tab-strip__list"
      :class="{ 'is-dragging': drag, 'is-unclipped': canLeaveRow }"
      @wheel.passive="onWheel"
      @dragstart.prevent
    >
      <div
        v-for="(item, index) in items"
        :key="item.id"
        class="tab"
        :class="{
          'is-active': item.id === activeId,
          'is-raised': item.id === raisedId,
          'is-separated': separated.has(item.id),
          'is-first': item.id === order[0],
        }"
        :style="{ transform: transformOf(index) }"
        @pointerdown="onPointerDown($event, item.id)"
        @auxclick.middle="tabsStore.close(item.id)"
      >
        <button
          type="button"
          class="tab__open"
          :title="item.title"
          :aria-current="item.id === activeId ? 'page' : undefined"
          @click="tabsStore.activate(item.id)"
        >
          <TabIcon :item="item" />
          <span class="tab__title">{{ item.title }}</span>
        </button>

        <button type="button" class="tab__close" :aria-label="t('app.tabs.close')" @click="tabsStore.close(item.id)">
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1L1 9" /></svg>
        </button>

        <!-- The line between the last tab and the new-tab button -->
        <span v-if="item.id === order[order.length - 1]" class="tab__end-separator" aria-hidden="true" />
      </div>
    </div>

    <button
      ref="newButtonEl"
      type="button"
      class="tab-strip__new"
      :style="{ transform: newButtonTransform }"
      :aria-label="t('app.tabs.new')"
      :title="t('app.tabs.new')"
      @click="tabsStore.open()"
    >
      <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0.5v9M0.5 5h9" /></svg>
    </button>
  </nav>
</template>

<style scoped>
.tab-strip {
  /* Space between the page's left edge and the first tab. None: the first tab starts
     at the page's edge, and open it runs straight down into the page, which then has no
     rounded corner there (see PageWithSidebar.vue). */
  /* --_first-tab-spacing: 40px; */
  /* --_first-tab-spacing: 30px; */
  --_first-tab-spacing: 0px;
  /* Radius of the curves the active tab widens into the page with. */
  --_tab-foot: 10px;
  /* Space between two tabs, with the separator in its middle. */
  --_tab-gap: 4px;

  display: flex;
  align-items: center;
  align-self: stretch; /* down to the page, for the active tab to reach it */
  min-width: 0;
}

/* The spacing is inside the scrolling list, as the list would cut off the active tab's
   feet at its edges. */
.tab-strip__list {
  display: flex;
  align-items: flex-end;
  /* align-items: center;  */
  gap: var(--_tab-gap);
  min-width: 0;
  height: 100%;
  padding: 0 var(--_tab-foot) 0 var(--_first-tab-spacing);
  scroll-padding: 0 var(--_tab-foot) 0 var(--_first-tab-spacing);
  box-sizing: border-box;
  overflow-x: auto;
  scrollbar-width: none;
}

/* A dragged tab can leave the row, over the empty title bar. */
.tab-strip__list.is-unclipped {
  overflow: visible;
}

/* Reaches the bottom of the title bar, with its content centred in the bar. */
.tab {
  position: relative;
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  box-sizing: border-box;
  width: 190px;
  min-width: 96px;
  /* height: 34px; */
  height: 33px;
  padding-bottom: 4px;
  /* border-radius: var(--radius-md) var(--radius-md) 0 0; */
  border-radius: var(--radius-md);
  color: var(--titlebar-tab-text-color);
  font-weight: var(--titlebar-tab-font-weight);
}

/* Hovered: a pill that stays clear of the page, and brighter text, as a row in the sidebar. */
.tab:not(.is-active) {
  transition-property: color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.tab:not(.is-active):hover {
  color: var(--titlebar-tab-text-color-hover);
}

.tab:not(.is-active)::before {
  content: '';
  position: absolute;
  inset: 0 0 4px;
  /* inset: 0; */
  border-radius: var(--radius-sm);
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.tab:not(.is-active):hover::before {
  background: var(--titlebar-tab-background-hover);
}

/* Dragged: above the tabs it passes, which its pill hides. The others slide aside. */
.tab.is-raised {
  z-index: 2;
}

.tab.is-raised:not(.is-active)::before {
  background:
    linear-gradient(var(--titlebar-tab-background-hover), var(--titlebar-tab-background-hover)),
    var(--titlebar-background);
}

.is-dragging .tab:not(.is-raised) {
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* A line between two inactive tabs, drawn by the right one in the gap before it, and one
   after the last tab, at the same distance from it. Gone next to the active, the dragged
   and the hovered tab, whose own shape marks their edges. */
.tab:not(.is-active)::after,
.tab__end-separator {
  content: '';
  position: absolute;
  top: 0;
  bottom: 4px; /* centred on the content, as the hover pill is */
  width: 1px;
  height: 16px;
  margin-block: auto;
  background: var(--titlebar-tab-separator-color);
  pointer-events: none;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.tab:not(.is-active)::after {
  left: calc(var(--_tab-gap) / -2 - 0.5px);
}

.tab__end-separator {
  right: calc(var(--_tab-gap) / -2 - 0.5px);
}

.tab:not(.is-active):not(.is-separated)::after,
.tab:hover + .tab:not(.is-active)::after,
.tab:not(.is-active):hover::after,
.tab.is-active .tab__end-separator,
.tab.is-raised .tab__end-separator,
.tab:hover .tab__end-separator {
  opacity: 0;
}

/* Active: the page's colour, down to the page. No transition, as the page below changes
   at once too. */
.tab.is-active {
  z-index: 1;
  border-radius: var(--radius-lg) var(--radius-lg) 0 0; /* Square where it meets the page */
  background: var(--titlebar-tab-background-active);
  color: var(--titlebar-tab-text-color-active);
  font-weight: var(--titlebar-tab-font-weight-active);
}

/* The feet: a concave curve on either side, so the tab flows into the page. */
.tab.is-active::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: calc(-1 * var(--_tab-foot));
  right: calc(-1 * var(--_tab-foot));
  height: var(--_tab-foot);
  background:
    radial-gradient(circle at 0 0, transparent calc(var(--_tab-foot) - 0.5px), var(--titlebar-tab-background-active) var(--_tab-foot)) left / var(--_tab-foot) 100% no-repeat,
    radial-gradient(circle at 100% 0, transparent calc(var(--_tab-foot) - 0.5px), var(--titlebar-tab-background-active) var(--_tab-foot)) right / var(--_tab-foot) 100% no-repeat;
  pointer-events: none;
}

/* The first tab has no foot on the left: it runs straight down into the page. */
.tab.is-active.is-first::after {
  left: 0;
  background-size: 0 0, var(--_tab-foot) 100%;
}

.tab__open {
  position: relative; /* above the hover pill */
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 2px 0 10px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--font-size-md);
  text-align: left;
  cursor: pointer;
}

.tab__title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Its room is kept when hidden, so titles don't move on hover. */
.tab__close {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  margin-right: 6px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--titlebar-icon-color);
  cursor: pointer;
  opacity: 0;
}

.tab:hover .tab__close,
.tab.is-active .tab__close,
.tab__close:focus-visible {
  opacity: 1;
}

.tab-strip__new {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--titlebar-icon-color);
  cursor: pointer;
}

.tab__close:hover,
.tab-strip__new:hover {
  background: var(--titlebar-button-background-hover);
  color: var(--titlebar-button-icon-color-hover);
}

.tab__close svg,
.tab-strip__new svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.2;
}

.tab__close svg {
  width: 8px;
  height: 8px;
}

.tab-strip__new svg {
  width: 11px;
  height: 11px;
}

/* Without a mouse to hover with, the close button of an inactive tab would stay invisible
   and still close the tab when tapped. */
@media (hover: none) {
  .tab:not(.is-active) .tab__close {
    display: none;
  }
}
</style>
