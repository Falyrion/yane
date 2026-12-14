<!--
The open tabs, in the title bar. A tab shows a page or another view of the app (see
useTabsStore); clicking it goes there, a middle click or its × closes it, and the + opens
a new one on the home page. Dragging one reorders them (see useTabDrag).

Also what opens links in new tabs: a Ctrl/Cmd+click or a middle click on any link to a
view of the app opens it in a background tab, as in a browser. And the tab shortcuts.
-->

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { PageIcon, pageOfPath, useFilesStore, useTabsStore, type PageNode, type Tab } from '@/features/pages'
import { isMacOS } from '@/shared/platform'
import { useTabDrag } from './useTabDrag'

// Where in the window the part of the title bar ends that a tab can be dragged over.
const props = defineProps<{ rightEdge: () => number }>()

const { t } = useI18n()
const router = useRouter()
const filesStore = useFilesStore()
const tabsStore = useTabsStore()
const { tabs, activeId } = storeToRefs(tabsStore)

// -----------------------------------------------------------------------
// What each tab shows
// -----------------------------------------------------------------------

type View = 'home' | 'graph' | 'templates' | 'settings'

interface TabItem {
  id: string
  title: string
  page: PageNode | null
  view: View | null // null for a page, also one that no longer exists
}

function viewOf(path: string): View {
  if (path.startsWith('/graph')) return 'graph'
  if (path.startsWith('/templates')) return 'templates'
  if (path.startsWith('/preferences')) return 'settings'
  return 'home'
}

const VIEW_TITLES: Record<View, () => string> = {
  home: () => t('app.sidebar.home'),
  graph: () => t('app.sidebar.graph'),
  templates: () => t('app.sidebar.templates'),
  settings: () => t('app.sidebar.settings'),
}

function describe({ id, path }: Tab): TabItem {
  const uuid = pageOfPath(path)
  if (uuid === null) {
    const view = viewOf(path)
    return { id, title: VIEW_TITLES[view](), page: null, view }
  }
  const page = filesStore.findPage(uuid)
  return { id, title: page?.title || t('common.untitled'), page, view: null }
}

const items = computed(() => tabs.value.map(describe))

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

const { drag, raisedId, canLeaveRow, order, transformOf, newButtonTransform, onPointerDown } = useTabDrag(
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
// Links in new tabs
// -----------------------------------------------------------------------

// RouterLink leaves a click with a modifier or the middle button to the browser, which
// has no tabs to open here. Links in a note's text belong to the editor.
function onLinkClick(event: MouseEvent) {
  const inNewTab = event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))
  if (!inNewTab || event.defaultPrevented || !(event.target instanceof Element)) return

  const path = event.target.closest('a')?.getAttribute('href')
  if (!path?.startsWith('/') || event.target.closest('.ProseMirror')) return
  if (router.resolve(path).matched.length === 0) return

  event.preventDefault()
  void tabsStore.open(path, { background: true })
}

// -----------------------------------------------------------------------
// Focus
// -----------------------------------------------------------------------

// A note keeps the focus while its tab is being left, so it knows to give it back when the
// tab returns. Any other field (a title, text on a board) has to lose it first: that is
// what saves what was typed in it.
function isNoteFocused(): boolean {
  return document.activeElement?.classList.contains('ProseMirror') ?? false
}

function onMouseDown(event: MouseEvent) {
  if (isNoteFocused()) event.preventDefault()
}

function leaveField() {
  if (!isNoteFocused() && document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

// -----------------------------------------------------------------------
// Shortcuts
// -----------------------------------------------------------------------

const mac = isMacOS()

// Ctrl+Tab is the same on macOS, where Cmd+Tab switches apps. Not while a dialog is open,
// as the rest of the app is inert then.
function onKeydown(event: KeyboardEvent) {
  if (event.altKey || document.querySelector('dialog[open]')) return

  if (event.key === 'Tab' && event.ctrlKey) {
    event.preventDefault()
    leaveField()
    void tabsStore.step(event.shiftKey ? -1 : 1)
    return
  }

  const mod = mac ? event.metaKey : event.ctrlKey
  if (!mod || event.shiftKey) return
  const key = event.key.toLowerCase()
  if (key !== 't' && key !== 'w') return
  event.preventDefault()
  leaveField()
  if (key === 't') void tabsStore.open()
  else void tabsStore.close(activeId.value)
}

// Keys are caught before the editor sees them, which would take Ctrl+Tab for a Tab.
onMounted(() => {
  document.addEventListener('click', onLinkClick)
  document.addEventListener('auxclick', onLinkClick)
  window.addEventListener('keydown', onKeydown, true)
  revealActive()
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onLinkClick)
  document.removeEventListener('auxclick', onLinkClick)
  window.removeEventListener('keydown', onKeydown, true)
})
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
          <i class="tab__icon" aria-hidden="true">
            <PageIcon v-if="item.page" :type="item.page.type" :icon="item.page.icon" />
            <PageIcon v-else-if="!item.view" type="note" />
            <svg v-else-if="item.view === 'graph'" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-80q-50 0-85-35t-35-85q0-5 .5-11t1.5-11l-83-47q-16 14-36 21.5t-43 7.5q-50 0-85-35t-35-85q0-50 35-85t85-35q24 0 45 9t38 25l119-60q-3-23 2.5-45t19.5-41l-34-52q-7 2-14.5 3t-15.5 1q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 20-6.5 38.5T456-688l35 52q8-2 15-3t15-1q17 0 32 4t29 12l66-54q-4-10-6-20.5t-2-21.5q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35q-17 0-32-4.5T699-617l-66 55q4 10 6 20.5t2 21.5q0 50-35 85t-85 35q-24 0-45.5-9T437-434l-118 59q2 9 1.5 18t-2.5 18l84 48q16-14 35.5-21.5T480-320q50 0 85 35t35 85q0 50-35 85t-85 35ZM200-320q17 0 28.5-11.5T240-360q0-17-11.5-28.5T200-400q-17 0-28.5 11.5T160-360q0 17 11.5 28.5T200-320Zm160-400q17 0 28.5-11.5T400-760q0-17-11.5-28.5T360-800q-17 0-28.5 11.5T320-760q0 17 11.5 28.5T360-720Zm120 560q17 0 28.5-11.5T520-200q0-17-11.5-28.5T480-240q-17 0-28.5 11.5T440-200q0 17 11.5 28.5T480-160Zm40-320q17 0 28.5-11.5T560-520q0-17-11.5-28.5T520-560q-17 0-28.5 11.5T480-520q0 17 11.5 28.5T520-480Zm240-200q17 0 28.5-11.5T800-720q0-17-11.5-28.5T760-760q-17 0-28.5 11.5T720-720q0 17 11.5 28.5T760-680Z"/></svg>
            <svg v-else-if="item.view === 'templates'" viewBox="0 0 24 24" fill="currentColor"><path d="M16.65,13L11,7.35L16.65,1.7L22.3,7.35L16.65,13ZM3,11V3h8v8H3ZM13,21V13h8v8H13ZM3,21V13h8v8H3ZM5,9H9V5H5V9Zm11.68,1.2L19.5,7.38L16.68,4.55L13.85,7.38l2.82,2.82ZM15,19h4V15H15v4ZM5,19H9V15H5v4ZM9,9Zm4.85-1.63ZM9,15Zm6,0Z"/></svg>
            <svg v-else-if="item.view === 'settings'" viewBox="0 -960 960 960" fill="currentColor"><path d="m370-80-16-128q-13-5-24.5-12T307-235l-119 50L78-375l103-78q-1-7-1-13.5v-27q0-6.5 1-13.5L78-585l110-190 119 50q11-8 23-15t24-12l16-128h220l16 128q13 5 24.5 12t22.5 15l119-50 110 190-103 78q1 7 1 13.5v27q0 6.5-2 13.5l103 78-110 190-118-50q-11 8-23 15t-24 12L590-80H370Zm70-80h79l14-106q31-8 57.5-23.5T639-327l99 41 39-68-86-65q5-14 7-29.5t2-31.5q0-16-2-31.5t-7-29.5l86-65-39-68-99 42q-22-23-48.5-38.5T533-694l-13-106h-79l-14 106q-31 8-57.5 23.5T321-633l-99-41-39 68 86 64q-5 15-7 30t-2 32q0 16 2 31t7 30l-86 65 39 68 99-42q22 23 48.5 38.5T427-266l13 106Zm42-180q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Zm-2-140Z"/></svg>
            <svg v-else viewBox="0 -960 960 960" fill="currentColor"><path d="M240-200h120v-240h240v240h120v-360L480-740 240-560v360Zm-80 80v-480l320-240 320 240v480H520v-240h-80v240H160Zm320-350Z"/></svg>
          </i>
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
  /* Space between the page's left edge and the first tab. From 28px on, the first tab
     clears the page's rounded corner (20px, see PageWithSidebar.vue) with its own foot
     (8px); with less, a gap shows between the two. */
  /* --_first-tab-spacing: 40px; */
  --_first-tab-spacing: 30px;
  /* --_first-tab-spacing: 0px; */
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
  height: 35px;
  padding-bottom: 4px;
  /* border-radius: var(--radius-md) var(--radius-md) 0 0; */
  border-radius: var(--radius-md);
  color: var(--titlebar-tab-text-color);
}

/* Hovered: a pill that stays clear of the page. */
.tab:not(.is-active)::before {
  content: '';
  position: absolute;
  inset: 0 0 4px;
  /* inset: 0; */
  border-radius: var(--radius-md);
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
  background: var(--titlebar-tab-background-active);
  color: var(--titlebar-tab-text-color-active);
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

.tab__open {
  position: relative; /* above the hover pill */
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 2px 0 9px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.tab__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  color: var(--titlebar-tab-icon-color);
  font-size: 13px;
  font-style: normal;
  line-height: 1;
}

.tab__icon svg {
  width: 16px;
  height: 16px;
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
  margin-right: 4px;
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

/* ------------------------------------------------------------------------------------
Narrow and touch screens
------------------------------------------------------------------------------------ */

/* Larger, for fingers. The page has no rounded corner there, so the first tab only needs
   room for its foot. */
@media (max-width: 719.98px) {
  .tab-strip {
    --_first-tab-spacing: var(--_tab-foot);
  }

  .tab {
    min-width: 120px;
    height: 42px;
  }

  .tab__close {
    width: 32px;
    height: 32px;
    margin-right: 2px;
  }

  .tab-strip__new {
    width: 44px;
    height: 44px;
  }
}

/* Without a mouse to hover with, the close button of an inactive tab would stay invisible
   and still close the tab when tapped. */
@media (hover: none) {
  .tab:not(.is-active) .tab__close {
    display: none;
  }
}
</style>
