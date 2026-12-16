<script setup lang="ts">
  import { useI18n } from 'vue-i18n'
  import { isMacOS } from '@/shared/platform'

  const { t } = useI18n()

  // macOS calls its file manager Finder; elsewhere it's the file explorer.
  const mac = isMacOS()

// The note's overflow menu, opened from the kebab button in the top bar. It owns no
// state: the view reacts to what's emitted.

const props = defineProps<{
  hasIcon?: boolean
  hasBanner?: boolean
  // Top-level blocks in the note, counted when the menu opens. Null hides the info
  // line (before the editor exists).
  blockCount?: number | null
}>()

const emit = defineEmits<{
  icon: []
  banner: []
  exportMarkdown: []
  exportPdf: []
  saveTemplate: []
  reveal: []
  delete: []
  close: []
}>()

</script>

<template>
  <div class="note-menu" role="menu">

    <!-- ------------------------------------------------------------------
    Button "add / change icon"
    ------------------------------------------------------------------- -->

    <button type="button" class="note-menu__item" role="menuitem" @click="emit('icon'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-480Zm0 400q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q43 0 83 8.5t77 24.5v90q-35-20-75.5-31.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-32-6.5-62T776-600h86q9 29 13.5 58.5T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm320-600v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80ZM620-520q25 0 42.5-17.5T680-580q0-25-17.5-42.5T620-640q-25 0-42.5 17.5T560-580q0 25 17.5 42.5T620-520Zm-280 0q25 0 42.5-17.5T400-580q0-25-17.5-42.5T340-640q-25 0-42.5 17.5T280-580q0 25 17.5 42.5T340-520Zm263.5 221.5Q659-337 684-400H276q25 63 80.5 101.5T480-260q68 0 123.5-38.5Z"/></svg>
      </span>
      <span>{{ props.hasIcon ? t('editorNote.menu.changeIcon') : t('editorNote.menu.addIcon') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Button "add / change banner"
    ------------------------------------------------------------------- -->

    <button type="button" class="note-menu__item" role="menuitem" @click="emit('banner'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm40-80h480L570-480 450-320l-90-120-120 160Zm-40 80v-560 560Z"/></svg>
      </span>
      <span>{{ props.hasBanner ? t('editorNote.menu.changeBanner') : t('editorNote.menu.addBanner') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <span class="note-menu__sep" aria-hidden="true" />

    <!-- ------------------------------------------------------------------
    Export buttons
    ------------------------------------------------------------------- -->

    <button type="button" class="note-menu__item" role="menuitem" @click="emit('exportMarkdown'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12,16L7,11L8.4,9.55l2.6,2.6V4h2v8.15l2.6-2.6L17,11l-5,5ZM6,20q-0.82,0-1.41-0.59T4,18V15H6v3H18V15h2v3q0,0.82-0.59,1.41T18,20H6Z"/></svg>
      </span>
      <span>{{ t('editorNote.menu.exportMarkdown') }}</span>
    </button>

    <button type="button" class="note-menu__item" role="menuitem" @click="emit('exportPdf'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12,16L7,11L8.4,9.55l2.6,2.6V4h2v8.15l2.6-2.6L17,11l-5,5ZM6,20q-0.82,0-1.41-0.59T4,18V15H6v3H18V15h2v3q0,0.82-0.59,1.41T18,20H6Z"/></svg>
      </span>
      <span>{{ t('editorNote.menu.exportPdf') }}</span>
    </button>

    <!-- Print has the same functionality as export to pdf, as it both opens the devices printer menu -->
    <button type="button" class="note-menu__item" role="menuitem" @click="emit('exportPdf'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M16,8V5H8V8H6V3H18V8H16ZM4,10q0,0 0.29,0T5,10H19q0.43,0 0.71,0T20,10H18H6H4Zm14,2.5q0.43,0 0.71-0.29Q19,11.93 19,11.5t-0.29-0.71T18,10.5t-0.71,0.29T17,11.5t0.29,0.71T18,12.5ZM16,19V15H8v4h8Zm2,2H6V17H2V11Q2,9.73 2.88,8.86T5,8H19q1.28,0 2.14,0.86Q22,9.73 22,11v6H18v4Zm2-6V11q0-0.43-0.29-0.71T19,10H5q-0.42,0-0.71,0.29T4,11v4H6V13H18v2h2Z"/></svg>
      </span>
      <span>{{ t('editorNote.menu.print') }}</span>
    </button>

    <!-- Copies the page into the workspace's templates folder. Does nothing outside the
         desktop app, which has no such folder. -->
    <button type="button" class="note-menu__item" role="menuitem" @click="emit('saveTemplate'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M16.65,13L11,7.35L16.65,1.7L22.3,7.35L16.65,13ZM3,11V3h8v8H3ZM13,21V13h8v8H13ZM3,21V13h8v8H3ZM5,9H9V5H5V9Zm11.68,1.2L19.5,7.38L16.68,4.55L13.85,7.38l2.82,2.82ZM15,19h4V15H15v4ZM5,19H9V15H5v4ZM9,9Zm4.85-1.63ZM9,15Zm6,0Z"/></svg>
      </span>
      <span>{{ t('editorNote.menu.template') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <span class="note-menu__sep" aria-hidden="true" />

    <!-- ------------------------------------------------------------------
    Button "reveal in file explorer"
    ------------------------------------------------------------------- -->

    <button type="button" class="note-menu__item" role="menuitem" @click="emit('reveal'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-800v241-1 400-640 200-200Zm0 720q-33 0-56.5-23.5T120-160v-640q0-33 23.5-56.5T200-880h320l240 240v100q-19-8-39-12.5t-41-6.5v-41H480v-200H200v640h241q16 24 36 44.5T521-80H200Zm531-149q29-29 29-71t-29-71q-29-29-71-29t-71 29q-29 29-29 71t29 71q29 29 71 29t71-29ZM864-40 756-148q-21 14-45.5 21t-50.5 7q-75 0-127.5-52.5T480-300q0-75 52.5-127.5T660-480q75 0 127.5 52.5T840-300q0 26-7 50.5T812-204L920-96l-56 56Z"/></svg>
      </span>
      <span>{{ t(mac ? 'editorNote.menu.revealFinder' : 'editorNote.menu.revealExplorer') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <span class="note-menu__sep" aria-hidden="true" />

    <!-- ------------------------------------------------------------------
    Button delete
    ------------------------------------------------------------------- -->

    <button type="button" class="note-menu__item danger" role="menuitem" @click="emit('delete'); emit('close')">
      <span class="note-menu__icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
      </span>
      <span>{{ t('editorNote.menu.delete') }}</span>
    </button>

    <!-- ------------------------------------------------------------------
    Info "block count"
    Read-only metadata about the note, not a menu item. One line per entry.
    ------------------------------------------------------------------- -->

    <template v-if="props.blockCount != null">
      <span class="note-menu__sep" aria-hidden="true" />

      <div class="note-menu__info">
        <div>{{ t('editorNote.menu.blockCount', props.blockCount) }}</div>
      </div>
    </template>

  </div>
</template>

<style scoped>
/* Hangs below the kebab button, with its right edge lined up with the button's. */
.note-menu {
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

.note-menu__item {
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

.note-menu__item:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.note-menu__icon {
  display: inline-flex;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover (fill = currentColor) */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.note-menu__item:hover .note-menu__icon {
  color: inherit;
}

/* Special colors for danger variant */

.note-menu__item.danger,
.note-menu__item.danger:hover,
.note-menu__item.danger .note-menu__icon {
  color: var(--menu-item-danger-text-color);
}

/* Read-only metadata at the end of the menu, one line per entry. Muted and not
   hoverable, so it doesn't read as something to click. */
.note-menu__info {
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
.note-menu__sep {
  flex: none;
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}

/* Larger, for fingers. */
@media (pointer: coarse) {
  .note-menu__item {
    padding: 12px 10px;
  }
}
</style>
