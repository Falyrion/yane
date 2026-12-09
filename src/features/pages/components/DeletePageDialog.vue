<!--
The "Delete page?" dialog, mounted once in App.vue. It shows whatever
useConfirmDeletePage is asking about, and answers it. It's a native <dialog> opened as
a modal, so the browser keeps the focus inside it, puts it above everything else and
makes the rest of the app inert until it closes.
-->

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useConfirmDeletePage } from '@/features/pages/composables/useConfirmDeletePage'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const { state, answer } = useConfirmDeletePage()
const dialog = ref<HTMLDialogElement | null>(null)
const cancelButton = ref<HTMLButtonElement | null>(null)

const heading = computed(() => t(state.page?.type === 'whiteboard' ? 'pages.deleteDialog.titleCanvas' : 'pages.deleteDialog.titlePage'))
const title = computed(() => state.page?.title || t('common.untitled'))
const subPages = computed(() => t('pages.deleteDialog.subPages', state.subPages))

// After the content has rendered, so Cancel is there to take the focus. Starting on
// Cancel means an Enter pressed straight away doesn't delete anything.
watch(
  () => state.page,
  (page) => {
    const el = dialog.value
    if (!el) return
    if (page && !el.open) {
      el.showModal()
      cancelButton.value?.focus()
    } else if (!page && el.open) {
      el.close()
    }
  },
  { flush: 'post' },
)

// A click on the dimmed backdrop lands on the <dialog> itself, as its content fills
// the box. Only one that also started there counts, so selecting text and letting go
// outside doesn't cancel.
let pressedBackdrop = false
function onPointerDown(event: PointerEvent) {
  pressedBackdrop = event.target === dialog.value
}
function onClick(event: MouseEvent) {
  if (pressedBackdrop && event.target === dialog.value) answer(false)
  pressedBackdrop = false
}

// Closed by the browser rather than by us, as on a second Escape.
function onClose() {
  if (state.page) answer(false)
}
</script>

<template>
  <!-- Keys stop here, so the editor and board behind don't act on them. Escape still
       cancels, as the browser handles it. -->
  <dialog
    ref="dialog"
    class="delete-dialog"
    aria-labelledby="delete-dialog-heading"
    aria-describedby="delete-dialog-body"
    @cancel.prevent="answer(false)"
    @close="onClose"
    @pointerdown="onPointerDown"
    @click="onClick"
    @keydown.stop
  >
    <div v-if="state.page" class="delete-dialog__content">
      <div class="delete-dialog__header">
        <span class="delete-dialog__icon" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
        </span>
        <h2 id="delete-dialog-heading" class="delete-dialog__heading">{{ heading }}</h2>
      </div>

      <div id="delete-dialog-body" class="delete-dialog__body">
        <p>
          <i18n-t keypath="pages.deleteDialog.willBeDeleted">
            <template #title><strong class="delete-dialog__title">"{{ title }}"</strong></template>
          </i18n-t>
          <template v-if="state.subPages > 0">
            {{ ' ' }}
            <i18n-t keypath="pages.deleteDialog.alsoSubPages">
              <template #count><strong class="delete-dialog__count">{{ subPages }}</strong></template>
            </i18n-t>
          </template>
        </p>
        <p class="delete-dialog__note">{{ t('pages.deleteDialog.cantUndo') }}</p>
      </div>

      <div class="delete-dialog__actions">
        <button ref="cancelButton" type="button" class="delete-dialog__btn" @click="answer(false)">
          {{ t('common.cancel') }}
        </button>
        <button type="button" class="delete-dialog__btn delete-dialog__btn--danger" @click="answer(true)">
          {{ t('common.delete') }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
/* The <dialog> is only the frame; its content fills it, so a click on the dialog
   itself is a click on the backdrop. */
.delete-dialog {
  box-sizing: border-box;
  width: min(420px, calc(100vw - 32px));
  max-width: none;
  padding: 0;
  border: 0;
  border-radius: var(--dialog-radius);
  background: var(--dialog-background);
  box-shadow: var(--dialog-shadow);
  color: var(--dialog-body-text-color);
  font-family: var(--app-font-family);
}

.delete-dialog::backdrop {
  background: var(--dialog-backdrop-background);
}

.delete-dialog__content {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
}

.delete-dialog__header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.delete-dialog__icon {
  display: inline-flex;
  flex: none;
  color: var(--dialog-danger-icon-color);
}

.delete-dialog__heading {
  margin: 0;
  color: var(--dialog-title-text-color);
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.delete-dialog__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: var(--font-size-md);
  line-height: 1.5;
}

.delete-dialog__body p {
  margin: 0;
}

.delete-dialog__body strong {
  color: var(--dialog-emphasis-text-color);
  font-weight: 600;
}

/* A long title wraps instead of widening the dialog. */
.delete-dialog__title {
  overflow-wrap: anywhere;
}

/* "3 sub-pages" stays on one line rather than breaking at its hyphen. */
.delete-dialog__count {
  white-space: nowrap;
}

.delete-dialog__note {
  font-size: var(--font-size-sm);
}

.delete-dialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.delete-dialog__btn {
  min-width: 84px;
  padding: 8px 14px;
  border: 0;
  border-radius: var(--radius-lg);
  background: var(--button-secondary-background);
  color: var(--button-secondary-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  font-weight: 500;
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.delete-dialog__btn:hover {
  background: var(--button-secondary-background-hover);
}

.delete-dialog__btn:focus-visible {
  outline: 2px solid var(--dialog-button-outline-color-focus);
  outline-offset: 2px;
}

.delete-dialog__btn--danger {
  background: var(--button-danger-background);
  color: var(--button-danger-text-color);
}

.delete-dialog__btn--danger:hover {
  background: var(--button-danger-background-hover);
}
</style>
