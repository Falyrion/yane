<script setup lang="ts">

// -----------------------------------------------------------------------
// The banner (cover) image across the top of a note.
//
// It only shows the image and its controls: the view does the saving and passes the
// banner back in, so this keeps no copy of it. The crop is CSS only (object-fit:
// cover, with `offsetY` as the vertical object-position), so repositioning never
// touches the file.
//
// While `busy` (a new image is being saved) it shows a spinner, even before the page
// has a banner. An image that fails to load (its file is missing) emits `broken`, so
// the view can treat the page as having none.
// -----------------------------------------------------------------------

import { onBeforeUnmount, ref, watch } from 'vue'
import { resolveBannerSrc } from '@/features/media'
import type { PageBanner } from '@/features/pages'
import LoadingSpinner from '@/shared/ui/LoadingSpinner.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  pageUuid: string
  banner?: PageBanner
  busy?: boolean
}>()

const emit = defineEmits<{
  change: []
  remove: []
  reposition: [offsetY: number]
  broken: []
}>()

// -----------------------------------------------------------------------
// Image source
// -----------------------------------------------------------------------

// A new banner object comes in on every save, so the URL (and its cache key) is
// looked up again even when the file name stayed the same. The token drops a
// lookup that finished after a newer one started.
const src = ref('')
let srcToken = 0

watch(
  () => [props.pageUuid, props.banner] as const,
  async ([uuid, banner]) => {
    const token = ++srcToken
    if (!banner) {
      src.value = ''
      return
    }
    const url = await resolveBannerSrc(uuid, banner.file)
    if (token === srcToken) src.value = url
  },
  { immediate: true },
)

// -----------------------------------------------------------------------
// Reposition
// -----------------------------------------------------------------------

// While repositioning, dragging the image moves `draftY`. It's only saved with
// "Save position"; "Cancel", Escape or a page switch drop it.
const bannerEl = ref<HTMLElement | null>(null)
const imgEl = ref<HTMLImageElement | null>(null)
const repositioning = ref(false)
const draftY = ref(50)

let dragStartY = 0
let dragStartOffset = 0
let dragging = false

function startReposition() {
  draftY.value = props.banner?.offsetY ?? 50
  repositioning.value = true
}

function cancelReposition() {
  repositioning.value = false
  dragging = false
}

function saveReposition() {
  repositioning.value = false
  dragging = false
  if (draftY.value !== props.banner?.offsetY) emit('reposition', Math.round(draftY.value * 10) / 10)
}

// How far, in px, the image runs past the banner's top and bottom together. With
// object-fit: cover, an image relatively taller than the banner is scaled to its
// width and overflows vertically; a wider one overflows sideways, leaving nothing
// to move up or down.
function verticalOverflow(): number {
  const img = imgEl.value
  const box = bannerEl.value
  if (!img || !box || !img.naturalWidth) return 0
  const renderedHeight = box.clientWidth * (img.naturalHeight / img.naturalWidth)
  return Math.max(0, renderedHeight - box.clientHeight)
}

function onPointerDown(event: PointerEvent) {
  if (!repositioning.value || event.button !== 0) return
  event.preventDefault()
  dragging = true
  dragStartY = event.clientY
  dragStartOffset = draftY.value
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

// Dragging down shows more of the image's top, so the offset goes down.
function onPointerMove(event: PointerEvent) {
  if (!dragging) return
  const overflow = verticalOverflow()
  if (overflow === 0) return
  const next = dragStartOffset - ((event.clientY - dragStartY) / overflow) * 100
  draftY.value = Math.min(100, Math.max(0, next))
}

function onPointerUp() {
  dragging = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && repositioning.value) cancelReposition()
}
document.addEventListener('keydown', onKeydown)
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

// Another page, or another image, ends a reposition that was going on.
watch(() => [props.pageUuid, props.banner?.file], cancelReposition)

</script>

<template>
  <div
    v-if="props.banner || props.busy"
    ref="bannerEl"
    class="note-banner"
    :class="{ 'is-repositioning': repositioning }"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <img
      v-if="src"
      ref="imgEl"
      class="note-banner__img"
      :src="src"
      alt=""
      draggable="false"
      :style="{ objectPosition: `center ${repositioning ? draftY : (props.banner?.offsetY ?? 50)}%` }"
      @error="emit('broken')"
    />

    <div v-if="props.busy" class="note-banner__busy">
      <LoadingSpinner />
    </div>

    <span v-if="repositioning" class="note-banner__hint">{{ t('editorNote.banner.dragHint') }}</span>

    <!-- --------------------------------------------------------------------
    Controls, shown on hover (and throughout a reposition)
    --------------------------------------------------------------------- -->

    <div v-if="props.banner && !props.busy" class="note-banner__controls" @pointerdown.stop>
      <template v-if="repositioning">
        <button type="button" class="note-banner__btn" @click="saveReposition">{{ t('editorNote.banner.savePosition') }}</button>
        <button type="button" class="note-banner__btn" @click="cancelReposition">{{ t('common.cancel') }}</button>
      </template>
      <template v-else>
        <button type="button" class="note-banner__btn" @click="emit('change')">{{ t('editorNote.banner.change') }}</button>
        <button type="button" class="note-banner__btn" @click="startReposition">{{ t('editorNote.banner.reposition') }}</button>
        <button type="button" class="note-banner__btn" @click="emit('remove')">{{ t('editorNote.banner.remove') }}</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
  /* Full width of the note pane, under the sticky top bar. */
  .note-banner {
    position: relative;
    flex: none;
    width: 100%;
    height: clamp(180px, 30vh, 300px);
    overflow: hidden;
    background: var(--note-banner-background);
    user-select: none;
  }

  .note-banner__img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }

  .note-banner.is-repositioning {
    cursor: grab;
  }

  .note-banner.is-repositioning:active {
    cursor: grabbing;
  }

  .note-banner__busy {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--note-banner-busy-overlay-background);
  }

  .note-banner__hint {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    padding: 6px 12px;
    border-radius: var(--radius-md);
    background: var(--note-banner-hint-background);
    color: var(--note-banner-hint-text-color);
    font-size: var(--font-size-sm);
    pointer-events: none;
  }

  /* Bottom right, like the controls of other image blocks. Hidden until the banner
     is hovered, but kept while repositioning so Save/Cancel stay reachable. */
  .note-banner__controls {
    position: absolute;
    right: 16px;
    bottom: 10px;
    display: flex;
    gap: 2px;
    padding: 5px;
    border-radius: var(--radius-lg);
    background: var(--toolbar-background);
    box-shadow: var(--toolbar-shadow);
    opacity: 0;
    transition-property: opacity;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .note-banner:hover .note-banner__controls,
  .note-banner.is-repositioning .note-banner__controls,
  .note-banner__controls:focus-within {
    opacity: 1;
  }

  .note-banner__btn {
    padding: 4px 10px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--toolbar-button-text-color);
    font-family: inherit;
    font-size: var(--font-size-xs);
    cursor: pointer;
    transition-property: background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .note-banner__btn:hover {
    background: var(--toolbar-button-background-hover);
    color: var(--toolbar-button-text-color-hover);
  }

  /* Touch screens: there is no hover to show the controls on. */
  @media (hover: none) {
    .note-banner__controls {
      opacity: 1;
    }

    .note-banner__btn {
      padding: 10px;
    }

    /* Dragging the image moves it instead of scrolling the page. */
    .note-banner.is-repositioning {
      touch-action: none;
    }
  }
</style>
