<!--
The "Search pages" dialog, mounted once in App.vue. Opened by the sidebar's search
button or Mod+K (see useSearchPages); picking a page opens it in the editor. Built
like DeletePageDialog: a native <dialog> opened as a modal, so the browser keeps the
focus inside it, puts it above everything else and makes the rest of the app inert
until it closes. The search itself is the shared PagePicker.
-->

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import PagePicker from '@/features/pages/components/PagePicker.vue'
import { useSearchPages } from '@/features/pages/composables/useSearchPages'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const { state, open, close } = useSearchPages()
const router = useRouter()
const dialog = ref<HTMLDialogElement | null>(null)

// The picker is only rendered while open (v-if), so every opening starts with an
// empty search field that has the focus.
watch(
  () => state.open,
  (isOpen) => {
    const el = dialog.value
    if (!el) return
    if (isOpen && !el.open) el.showModal()
    else if (!isOpen && el.open) el.close()
  },
  { flush: 'post' },
)

// Closing a modal <dialog> hands the focus back to whatever had it before (the
// sidebar's search button, say), and after a keyboard pick the browser shows that as
// a focus ring. Picking a page moves on to that page, so the focus has no reason to
// go back there: close the dialog here, then let go of the restored focus.
// Escape and the backdrop still return the focus as usual.
function openPage({ uuid }: { uuid: string }) {
  dialog.value?.close()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  close()
  router.push(`/edit-file/${uuid}`)
}

// A click on the dimmed backdrop lands on the <dialog> itself, as its content fills
// the box. Only one that also started there counts, so selecting text and letting go
// outside doesn't close it.
let pressedBackdrop = false
function onPointerDown(event: PointerEvent) {
  pressedBackdrop = event.target === dialog.value
}
function onClick(event: MouseEvent) {
  if (pressedBackdrop && event.target === dialog.value) close()
  pressedBackdrop = false
}

// Closed by the browser rather than by us, as on a second Escape.
function onClose() {
  if (state.open) close()
}

// Mod+K opens the search from anywhere. While a dialog is open its keys stop at the
// dialog, so this doesn't fire from inside one.
function onWindowKeydown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
  if (event.key.toLowerCase() !== 'k') return
  event.preventDefault()
  open()
}

onMounted(() => window.addEventListener('keydown', onWindowKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKeydown))
</script>

<template>
  <!-- Keys stop here, so the editor and board behind don't act on them. Escape still
       closes, as the browser handles it. -->
  <dialog
    ref="dialog"
    class="search-dialog"
    :aria-label="t('pages.search.label')"
    @cancel.prevent="close"
    @close="onClose"
    @pointerdown="onPointerDown"
    @click="onClick"
    @keydown.stop
  >
    <!-- Before typing it lists up to 5 recent pages (or the first 5 when there are none). -->
    <PagePicker
      v-if="state.open"
      class="search-dialog__picker"
      :placeholder="t('pages.search.placeholder')"
      recent-first
      :search-limit="25"
      @choose="openPage"
    />
  </dialog>
</template>

<style scoped>
/* The <dialog> is only the frame; the picker draws the box and fills it, so a click
   on the dialog itself is a click on the backdrop. Placed near the top rather than
   centred, so the search field stays put as the result list grows and shrinks. */
.search-dialog {
  box-sizing: border-box;
  width: min(560px, calc(100vw - 32px));
  max-width: none;
  margin: 12vh auto auto;
  padding: 0;
  border: 0;
  border-radius: var(--radius-xl);
  background: transparent;
  box-shadow: var(--dialog-shadow);
  overflow: visible;
}

.search-dialog::backdrop {
  background: var(--dialog-backdrop-background);
}

/* Doubled class so it outranks the picker's own fixed width. */
.search-dialog .search-dialog__picker {
  width: 100%;
}

.search-dialog .search-dialog__picker :deep(.page-picker__body) {
  max-height: min(420px, 60vh);
}
</style>
