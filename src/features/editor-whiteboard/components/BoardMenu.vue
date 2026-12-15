<script setup lang="ts">

import { useI18n } from 'vue-i18n'
import { isMacOS } from '@/shared/platform'

const { t } = useI18n()

// macOS calls its file manager Finder; elsewhere it's the file explorer.
const mac = isMacOS()

// The board's overflow menu, opened from the kebab button in the top bar. It owns no
// state: the view passes the current values in and reacts to what's emitted.

const props = defineProps<{
  // Whether the page has an emoji icon: the first item reads "Change icon" then.
  hasIcon?: boolean
  showGrid: boolean
  snapToGrid: boolean
  // Everything on the board (images and connectors included), and the images among
  // them. Read when the menu opens.
  elementCount: number
  imageCount: number
}>()

// What acts on the selection is in the popup beside it (SelectionMenu.vue).
const emit = defineEmits<{
  icon: []
  title: []
  'update:showGrid': [showGrid: boolean]
  'update:snapToGrid': [snapToGrid: boolean]
  clear: []
  reveal: []
  delete: []
  close: []
}>()

</script>

<template>
  <div class="board-menu" role="menu">

    <!-- ------------------------------------------------------------------
    Button "add / change icon"
    Opens the emoji picker under the page's icon in the top bar.
    ------------------------------------------------------------------- -->

    <button type="button" class="board-menu__item" role="menuitem" @click="emit('icon'); emit('close')">
      <span class="board-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-480Zm0 400q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q43 0 83 8.5t77 24.5v90q-35-20-75.5-31.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-32-6.5-62T776-600h86q9 29 13.5 58.5T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm320-600v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80ZM620-520q25 0 42.5-17.5T680-580q0-25-17.5-42.5T620-640q-25 0-42.5 17.5T560-580q0 25 17.5 42.5T620-520Zm-280 0q25 0 42.5-17.5T400-580q0-25-17.5-42.5T340-640q-25 0-42.5 17.5T280-580q0 25 17.5 42.5T340-520Zm263.5 221.5Q659-337 684-400H276q25 63 80.5 101.5T480-260q68 0 123.5-38.5Z"/></svg>
      </span>
      <span>{{ props.hasIcon ? t('editorWhiteboard.menu.changeIcon') : t('editorWhiteboard.menu.addIcon') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Button "change title"
    Puts the caret in the page's title field in the top bar.
    ------------------------------------------------------------------- -->

    <button type="button" class="board-menu__item" role="menuitem" @click="emit('title'); emit('close')">
      <span class="board-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M5,19H6.43L16.2,9.23L14.78,7.8L5,17.58V19ZM3,21V16.75L16.2,3.57q0.3-0.28 0.66-0.43T17.63,3q0.4,0 0.78,0.15T19.05,3.6L20.43,5q0.3,0.27 0.44,0.65T21,6.4q0,0.4-0.14,0.76T20.43,7.82L7.25,21H3ZM19,6.4L17.6,5L19,6.4ZM15.48,8.52L14.78,7.8L16.2,9.23l-0.72-0.7Z"/></svg>
      </span>
      <span>{{ t('editorWhiteboard.menu.changeTitle') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <span class="board-menu__sep" aria-hidden="true" />

    <!-- ------------------------------------------------------------------
    Switch "show grid"
    A setting as a toggle switch; it leaves the menu open so the grid shows on the
    canvas behind it.
    ------------------------------------------------------------------- -->

    <button
      type="button"
      class="board-menu__switch-row"
      role="switch"
      :aria-checked="showGrid"
      @click="emit('update:showGrid', !showGrid)"
    >
      <span class="board-menu__label">
        <span class="board-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8,20V16H4V14H8V10H4V8H8V4h2V8h4V4h2V8h4v2H16v4h4v2H16v4H14V16H10v4H8Zm2-6h4V10H10v4Z"/></svg>
        </span>
        <span>{{ t('editorWhiteboard.menu.showGrid') }}</span>
      </span>
      <span class="board-menu__switch" :class="{ 'is-on': showGrid }">
        <span class="board-menu__switch-thumb" />
      </span>
    </button>

    <!-- ------------------------------------------------------------------
    Switch "snap to grid"
    Moving and resizing snap to the grid, whether it's shown or not.
    ------------------------------------------------------------------- -->

    <button
      type="button"
      class="board-menu__switch-row"
      role="switch"
      :aria-checked="snapToGrid"
      @click="emit('update:snapToGrid', !snapToGrid)"
    >
      <span class="board-menu__label">
        <span class="board-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M5,3h5v3H5V3Zm9,0h5v3H14V3ZM5,7h5v5a2,2 0 0 0 4,0V7h5v5a7,7 0 0 1-14,0V7Z"/></svg>
        </span>
        <span>{{ t('editorWhiteboard.menu.snapToGrid') }}</span>
      </span>
      <span class="board-menu__switch" :class="{ 'is-on': snapToGrid }">
        <span class="board-menu__switch-thumb" />
      </span>
    </button>

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <span class="board-menu__sep" aria-hidden="true" />

    <!-- ------------------------------------------------------------------
    Export buttons
    ------------------------------------------------------------------- -->

    <!-- To be added later -->

    <!-- <button type="button" class="board-menu__item" role="menuitem">
      <span class="board-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12,16L7,11L8.4,9.55l2.6,2.6V4h2v8.15l2.6-2.6L17,11l-5,5ZM6,20q-0.82,0-1.41-0.59T4,18V15H6v3H18V15h2v3q0,0.82-0.59,1.41T18,20H6Z"/></svg>
      </span>
      <span>{{ t('editorWhiteboard.menu.exportJpeg') }}</span>
    </button> -->

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <!-- <span class="board-menu__sep" aria-hidden="true" /> -->

    <!-- ------------------------------------------------------------------
    Button "reveal in file explorer"
    ------------------------------------------------------------------- -->

    <button type="button" class="board-menu__item" role="menuitem" @click="emit('reveal'); emit('close')">
      <span class="board-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-800v241-1 400-640 200-200Zm0 720q-33 0-56.5-23.5T120-160v-640q0-33 23.5-56.5T200-880h320l240 240v100q-19-8-39-12.5t-41-6.5v-41H480v-200H200v640h241q16 24 36 44.5T521-80H200Zm531-149q29-29 29-71t-29-71q-29-29-71-29t-71 29q-29 29-29 71t29 71q29 29 71 29t71-29ZM864-40 756-148q-21 14-45.5 21t-50.5 7q-75 0-127.5-52.5T480-300q0-75 52.5-127.5T660-480q75 0 127.5 52.5T840-300q0 26-7 50.5T812-204L920-96l-56 56Z"/></svg>
      </span>
      <span>{{ t(mac ? 'editorWhiteboard.menu.revealFinder' : 'editorWhiteboard.menu.revealExplorer') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <span class="board-menu__sep" aria-hidden="true" />

    <!-- ------------------------------------------------------------------
    Button "clear canvas"
    ------------------------------------------------------------------- -->

    <button type="button" class="board-menu__item danger" role="menuitem" @click="emit('clear'); emit('close')">
      <span class="board-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M14.4,22L13,20.6L15.6,18L13,15.4L14.4,14L17,16.6L19.6,14L21,15.4L18.4,18L21,20.6L19.6,22L17,19.4L14.4,22ZM3,16V14h7v2H3Zm0-4V10H14v2H3ZM3,8V6H14V8H3Z"/></svg>
      </span>
      <span>{{ t('editorWhiteboard.menu.clear') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Button delete
    ------------------------------------------------------------------- -->

    <button type="button" class="board-menu__item danger" role="menuitem" @click="emit('delete'); emit('close')">
      <span class="board-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
      </span>
      <span>{{ t('editorWhiteboard.menu.delete') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Info "element / image count"
    Read-only metadata about the board, not a menu item. One line per entry.
    ------------------------------------------------------------------- -->

    <span class="board-menu__sep" aria-hidden="true" />

    <div class="board-menu__info">
      <div>{{ t('editorWhiteboard.menu.elementCount', elementCount) }}</div>
      <div>{{ t('editorWhiteboard.menu.imageCount', imageCount) }}</div>
    </div>

  </div>
</template>

<style scoped>
/* Hangs below the kebab button, with its right edge lined up with the button's. */
.board-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 210px;
  padding: var(--menu-padding);
  background: var(--menu-background);
  border-radius: var(--menu-radius);
  box-shadow: var(--menu-shadow);
  user-select: none;
}

.board-menu__item,
.board-menu__switch-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.board-menu__item:hover,
.board-menu__switch-row:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

/* Keyboard focus: the same ring as buttons in a note (main.css), drawn inside so
   the menu's edge doesn't clip it. */
.board-menu__item:focus-visible,
.board-menu__switch-row:focus-visible {
  outline: 2px solid var(--focus-ring-color);
  outline-offset: -2px;
}

.board-menu__icon {
  display: inline-flex;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover (fill = currentColor) */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.board-menu__item:hover .board-menu__icon,
.board-menu__switch-row:hover .board-menu__icon {
  color: inherit;
}

/* Special colors for danger variant */

.board-menu__item.danger,
.board-menu__item.danger:hover,
.board-menu__item.danger .board-menu__icon {
  color: var(--menu-item-danger-text-color);
}

/* A settings row: an icon and label on the left, a toggle switch on the right. */
.board-menu__switch-row {
  justify-content: space-between;
  gap: 16px;
}

.board-menu__label {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* The switch track; flips color and slides the thumb when on. */
.board-menu__switch {
  position: relative;
  flex: none;
  width: 30px;
  height: 17px;
  border-radius: var(--radius-full);
  background: var(--switch-track-background);
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.board-menu__switch.is-on {
  background: var(--switch-track-background-checked);
}

.board-menu__switch-thumb {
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

.board-menu__switch.is-on .board-menu__switch-thumb {
  transform: translateX(13px);
}

/* Read-only metadata at the end of the menu, one line per entry. Muted and not
   hoverable, so it doesn't read as something to click. */
.board-menu__info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 10px;
  color: var(--menu-muted-text-color);
  font-size: var(--font-size-xs);
  white-space: nowrap;
  cursor: default;
}

/* Divider between the menu's sections. */
.board-menu__sep {
  flex: none;
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}
</style>
