<!--
  A message in the bottom right corner of the page area, with a button to act on it and
  one to close it. It stays until `open` turns false; closing is up to the parent. Put it
  last in the element that scrolls the page, which has to be a flex column.

    <Toast :open="open" @action="…" @close="open = false">
      {{ t('…') }}
      <template #action>{{ t('…') }} <svg … /></template>
    </Toast>

  It looks like the app's menus (the menu tokens), with a primary button.
-->
<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{
  open: boolean
}>()

defineEmits<{ action: []; close: [] }>()
defineSlots<{
  default(): unknown
  // The action button's text, with an icon if it has one.
  action(): unknown
}>()

const { t } = useI18n()
</script>

<template>
  <!-- Always on the page: screen readers only read out what appears inside a status
       region that was there before. -->
  <div class="toast-region" role="status">
    <Transition name="toast">
      <div v-if="open" class="toast">
        <p class="toast__message"><slot /></p>
        <button type="button" class="toast__action" @click="$emit('action')"><slot name="action" /></button>
        <button
          type="button"
          class="toast__close"
          :title="t('shared.toast.close')"
          :aria-label="t('shared.toast.close')"
          @click="$emit('close')"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></svg>
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
  /* Sticks to the bottom of the page area while the page scrolls under it, and takes no
     space itself. Not `position: fixed`, which measures from the window's edge: there
     the page's scrollbar would eat into the space on the right.
     Above the page and its toolbars, below open menus (1000). */
  .toast-region {
    --_toast-spacing: 20px;   /* To the right and to the bottom */

    position: sticky;
    bottom: var(--_toast-spacing);
    z-index: 900;
    flex: none;
    height: 0;
    margin-top: auto;         /* At the bottom of a page shorter than the area, too */
  }

  .toast {
    position: absolute;
    right: var(--_toast-spacing);
    bottom: 0;
    box-sizing: border-box;
    width: max-content;
    max-width: calc(100% - 2 * var(--_toast-spacing));
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 12px 12px 16px;
    border-radius: var(--menu-radius);
    background: var(--menu-background);
    box-shadow: var(--menu-shadow);
    color: var(--menu-text-color);
    font-family: var(--app-font-family);
    font-size: var(--font-size-md);
  }

  .toast__message {
    margin: 0;
    line-height: 1.5;
  }

  .toast__action {
    position: relative;       /* anchors the hover bridge below */
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--button-radius);
    background: var(--button-primary-background);
    color: var(--button-primary-text-color);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 600;
    cursor: pointer;
    transition-property: background-color, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .toast__action :slotted(svg) {
    flex: none;
    width: 1.1em;
    height: 1.1em;
    fill: currentColor;
  }

  /* Lifts up, like the buttons in Settings. */
  .toast__action:hover {
    background: var(--button-primary-background-hover);
    transform: translateY(calc(-1 * var(--settings-theme-button-offset-hover)));
  }

  /* Fills the gap the lift opens under the button, so a cursor on its bottom edge
     doesn't fall off it and make the hover flicker. */
  .toast__action:hover::after {
    content: '';
    position: absolute;
    inset: 100% 0 calc(-1 * var(--settings-theme-button-offset-hover));
  }

  .toast__close {
    flex: none;
    display: inline-flex;
    padding: 6px;
    border: 0;
    border-radius: var(--button-radius);   /* The focus ring follows it */
    background: none;
    color: var(--button-ghost-text-color);
    cursor: pointer;
  }

  .toast__close svg {
    width: 18px;
    height: 18px;
  }

  .toast__action:focus-visible,
  .toast__close:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }

  .toast-enter-active,
  .toast-leave-active {
    transition-property: opacity, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  /* From the side: moved down, it would make the page taller while it slides, which can
     flash a scrollbar. */
  .toast-enter-from,
  .toast-leave-to {
    opacity: 0;
    transform: translateX(8px);
  }

  @media (prefers-reduced-motion: reduce) {
    .toast-enter-from,
    .toast-leave-to {
      transform: none;
    }
  }
</style>
