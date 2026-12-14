<!--
The open tabs on a narrow screen, where a strip would only have room for two of them: a
button in the title bar with how many there are, and a list that it opens from the bottom
of the screen, within reach of a thumb. Tapping a tab goes there, its × closes it, and
holding one lifts it to reorder the list (see useTabListDrag).

A native <dialog> opened as a modal, like SearchPagesDialog: the browser keeps the focus
inside, and Escape or a phone's back gesture closes it.
-->

<script setup lang="ts">
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useTabsStore } from '@/features/pages'
import TabIcon from './TabIcon.vue'
import { useTabItems } from './useTabItems'
import { useTabListDrag } from './useTabListDrag'

const { t } = useI18n()
const tabsStore = useTabsStore()
const { tabs, activeId } = storeToRefs(tabsStore)
const items = useTabItems()

const button = ref<HTMLButtonElement | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)
const listEl = ref<HTMLElement | null>(null)

const { drag, transformOf, cancel: cancelDrag, onPointerDown, onTouchMove, onClickCapture } = useTabListDrag(
  listEl,
  () => tabs.value.map((tab) => tab.id),
  tabsStore.move,
)

function open() {
  // Saves what was being typed in a title, and puts the on-screen keyboard away. The dialog
  // would otherwise give the focus back on closing, and bring the keyboard up again.
  const focused = document.activeElement
  if (focused !== button.value && focused instanceof HTMLElement) focused.blur()
  dialog.value?.showModal()
  listEl.value?.querySelector<HTMLElement>('.is-active .tab-list__open')?.focus() // scrolls to it too
}

function close() {
  dialog.value?.close()
}

function activate(id: string) {
  close()
  void tabsStore.activate(id)
}

function openNew() {
  close()
  void tabsStore.open()
}

// A click on the dimmed page lands on the <dialog> itself, as its content fills the box.
// Only one that also started there counts, not the end of a drag.
let pressedBackdrop = false
function onDialogPointerDown(event: PointerEvent) {
  pressedBackdrop = event.target === dialog.value
}
function onDialogClick(event: MouseEvent) {
  if (pressedBackdrop && event.target === dialog.value) close()
}
</script>

<template>
  <div class="tab-list">
    <button
      ref="button"
      type="button"
      class="tab-list__button"
      :aria-label="t('app.tabs.show', { count: tabs.length })"
      aria-haspopup="dialog"
      @click="open"
    >
      <span class="tab-list__count">{{ Math.min(tabs.length, 99) }}</span>
    </button>

    <!-- Keys stop here, so the editor behind doesn't act on them. -->
    <dialog
      ref="dialog"
      class="tab-list__dialog"
      :aria-label="t('app.tabs.label')"
      @pointerdown="onDialogPointerDown"
      @click="onDialogClick"
      @close="cancelDrag"
      @keydown.stop
    >
      <div class="tab-list__panel">
        <div class="tab-list__header">
          <h2 class="tab-list__title">{{ t('app.tabs.label') }}</h2>
          <button type="button" class="tab-list__new" @click="openNew">
            <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0.5v9M0.5 5h9" /></svg>
            {{ t('app.tabs.new') }}
          </button>
        </div>

        <!-- A long press opens no menu of the browser's, as it lifts the tab. -->
        <ul
          ref="listEl"
          class="tab-list__items"
          :class="{ 'is-dragging': drag }"
          @touchmove="onTouchMove"
          @click.capture="onClickCapture"
          @contextmenu.prevent
          @dragstart.prevent
        >
          <li
            v-for="(item, index) in items"
            :key="item.id"
            class="tab-list__item"
            :class="{ 'is-active': item.id === activeId, 'is-raised': item.id === drag?.id }"
            :style="{ transform: transformOf(index) }"
          >
            <button
              type="button"
              class="tab-list__open"
              :aria-current="item.id === activeId ? 'page' : undefined"
              @pointerdown="onPointerDown($event, item.id)"
              @click="activate(item.id)"
            >
              <TabIcon :item="item" />
              <span class="tab-list__label">{{ item.title }}</span>
            </button>
            <button type="button" class="tab-list__close" :aria-label="t('app.tabs.close')" @click="tabsStore.close(item.id)">
              <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1L1 9" /></svg>
            </button>
          </li>
        </ul>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.tab-list {
  flex-shrink: 0;
  height: 100%;
}

.tab-list__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--titlebar-icon-color);
  font: inherit;
  cursor: pointer;
}

.tab-list__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: 20px;
  height: 20px;
  padding: 0 3px;
  border: 1.5px solid currentColor;
  border-radius: var(--radius-sm);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

/* ------------------------------------------------------------------------------------
The list, at the bottom of the screen
------------------------------------------------------------------------------------ */

/* Only the frame: the panel fills it, so a click on the dialog itself is one beside it. */
.tab-list__dialog {
  box-sizing: border-box;
  width: 100%;
  max-width: none;
  max-height: none;
  margin: auto 0 0;
  padding: 0;
  border: 0;
  border-radius: var(--dialog-radius) var(--dialog-radius) 0 0;
  background: var(--dialog-background);
  box-shadow: var(--dialog-shadow);
  color: var(--menu-text-color);
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.tab-list__dialog::backdrop {
  background: var(--dialog-backdrop-background);
}

/* Slides up and back down. A browser that can't animate a dialog just shows it. */
@media (prefers-reduced-motion: no-preference) {
  .tab-list__dialog {
    transform: translateY(100%);
    transition:
      transform var(--transition-duration) var(--transition-timing-function),
      overlay var(--transition-duration) allow-discrete,
      display var(--transition-duration) allow-discrete;
  }

  .tab-list__dialog[open] {
    transform: none;
  }

  @starting-style {
    .tab-list__dialog[open] {
      transform: translateY(100%);
    }
  }
}

.tab-list__panel {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  max-height: 75vh;
  max-height: 75dvh;
  /* Clear of the bar a phone has at the bottom. */
  padding: 8px 0 calc(8px + env(safe-area-inset-bottom));
}

.tab-list__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  padding: 0 8px 4px 20px;
}

.tab-list__title {
  margin: 0;
  color: var(--dialog-title-text-color);
  font-size: var(--font-size-md);
  font-weight: 600;
}

.tab-list__new {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--font-size-md);
  cursor: pointer;
}

.tab-list__items {
  position: relative; /* what the rows' places are measured from */
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0 8px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
}

.tab-list__item {
  position: relative;
  display: flex;
  align-items: center;
  height: 48px;
  border-radius: var(--radius-lg);
}

.tab-list__item.is-active {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
}

/* Dragged: above the others, which slide aside. */
.tab-list__item.is-raised {
  z-index: 1;
  background: var(--menu-item-background-hover);
  box-shadow: var(--dialog-shadow);
}

.is-dragging .tab-list__item:not(.is-raised) {
  transition: transform var(--transition-duration) var(--transition-timing-function);
}

.tab-list__open {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 4px 0 12px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--font-size-md);
  text-align: left;
  cursor: pointer;
}

.tab-list__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-list__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 44px;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: var(--menu-icon-color);
  cursor: pointer;
}

.tab-list__new svg,
.tab-list__close svg {
  width: 10px;
  height: 10px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.2;
}
</style>
