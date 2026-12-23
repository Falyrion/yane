<script setup>
// -----------------------------------------------------------------------
// EditorWhiteboardBlock
//
// NodeView for the `whiteboardBlock` node. It's the thin TipTap adapter around
// the editor-agnostic WhiteboardBlockCanvas (see canvas/): it loads the board's scene
// from the workspace store (referenced by the node's `src`) and saves edits back
// there. The node attribute only ever holds the ref, so it knows nothing about
// drawing, and drawing never writes back into the note JSON.
//
// This mirrors the image node (see extensions/image): the scene is kept apart from the
// note, resolved async on mount, and GC'd at the page level when no block references it
// any more (see whiteboardBlockStore / EditFile's pruneAssets).
//
// The scene is loaded lazily, so while it resolves the canvas isn't mounted yet
// (status 'loading'); a never-drawn board (nothing saved yet) simply loads empty. A
// block copied from another note gets its own copy of that note's board on its first
// load, and its `src` is pointed at the copy (see loadScene).
//
// The wrapper is contenteditable=false and swallows mousedown so a press inside
// the canvas draws instead of creating a ProseMirror node selection (which a
// stray Backspace would then delete).
// -----------------------------------------------------------------------

import { ref, onMounted, onBeforeUnmount } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import WhiteboardBlockCanvas from './canvas/WhiteboardBlockCanvas.vue'
import { createEmptyScene } from './canvas/scene'
import { STAGE_HEIGHT } from './canvas/constants'
import { loadScene, saveScene, trackPendingSave } from './whiteboardBlockStore'
import LoadingSpinner from '@/shared/ui/LoadingSpinner.vue'
import { currentPageUuid } from '../page-context/PageContext'
import { trackPendingEdits } from '@/features/pages'
import { currentNotesRoot, onBeforeRootChange } from '@/features/workspace'

// Only reveal the spinner if the scene read actually takes a moment, so a quick
// load (an empty / never-drawn board resolves almost instantly) doesn't flash it.
// The placeholder box itself is always shown while loading (that's what reserves
// the space) so only the spinner inside it is delayed.
const SPINNER_DELAY_MS = 150

const props = defineProps(nodeViewProps)

// The board belongs to the page the block is in. A node view only ever renders inside
// the page it belongs to, so the editor's current page is that page.
const pageUuid = currentPageUuid(props.editor) ?? ''

// 'loading' until the scene resolves, then 'ready'. The canvas mounts only
// once we have a scene, so it never starts from a stale empty one. While loading
// we show a placeholder the exact size of the canvas (see template), so the page
// below doesn't jump when the real canvas swaps in.
const status = ref('loading')
const scene = ref(createEmptyScene())

// Shown inside the (already reserved) placeholder once the load has run past the
// delay above.
const showSpinner = ref(false)
let spinnerTimer = null

onMounted(async () => {
  spinnerTimer = setTimeout(() => {
    if (status.value === 'loading') showSpinner.value = true
  }, SPINNER_DELAY_MS)

  const src = props.node.attrs.src
  if (src) {
    const loaded = await loadScene(src, pageUuid)
    scene.value = loaded.scene
    if (loaded.ref !== src) pointAt(loaded.ref)
  }
  status.value = 'ready'

  if (spinnerTimer) {
    clearTimeout(spinnerTimer)
    spinnerTimer = null
  }
  showSpinner.value = false
})

// Points the block at the board `ref`: its own copy of a board it was copied with. Kept
// out of the undo history, so undo can't point it back at the other note's board.
function pointAt(ref) {
  const pos = props.getPos()
  if (typeof pos !== 'number') return
  const { tr } = props.editor.state
  tr.setNodeMarkup(pos, undefined, { ...props.node.attrs, src: ref })
  tr.setMeta('addToHistory', false)
  props.editor.view.dispatch(tr)
  stopTrackingSave()
  stopTrackingSave = trackPendingSave(ref, flush)
}

// ---------------------------------------------------------------------------
// Saving the scene
// ---------------------------------------------------------------------------
// The canvas emits update:scene only on discrete edits (stroke end / move /
// delete / clear / settings), never mid-drag, so a short debounce is enough to
// coalesce a quick flurry (e.g. dragging the colour across the palette) into a
// single write; the latest scene always wins.
let saveTimer = null
let pending = null

// The workspace this board was loaded from. The block can outlive a workspace
// switch by a moment, and its scene must never be written into the next one.
const boardRoot = currentNotesRoot()

async function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const src = props.node.attrs.src
  const next = pending
  pending = null
  const sameRoot = boardRoot === null || currentNotesRoot() === boardRoot
  if (next && src && sameRoot) await saveScene(src, next, pageUuid)
}

// Save a pending edit before the workspace changes, while this board's root is
// still active.
const stopWatchingRoot = onBeforeRootChange(flush)

// Before a search, which finds the text on boards too.
const stopTrackingEdits = trackPendingEdits(flush)

// And before this board is duplicated, so the copy has the latest edit too.
let stopTrackingSave = props.node.attrs.src ? trackPendingSave(props.node.attrs.src, flush) : () => {}

function onScene(next) {
  scene.value = next
  pending = next
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 400)
}

// Flush any pending write when the block unmounts (note switch, block removed, or
// the editor tearing down) so the last edit isn't lost to the debounce. Also drop
// the spinner timer so it can't fire after we're gone.
onBeforeUnmount(() => {
  if (spinnerTimer) clearTimeout(spinnerTimer)
  stopWatchingRoot()
  stopTrackingEdits()
  stopTrackingSave()
  void flush()
})
</script>

<template>
  <NodeViewWrapper
    class="whiteboard-block"
    data-type="whiteboard-block"
    contenteditable="false"
    @mousedown.stop
  >
    <WhiteboardBlockCanvas v-if="status === 'ready'" :scene="scene" @update:scene="onScene" />

    <!-- While the scene loads, hold a box the exact size of the canvas (stage
         height + the 1px top/bottom border, so it matches .wb in WhiteboardBlockCanvas)
         with a centered spinner, so the page content below doesn't shift when the
         real canvas swaps in. -->
    <div
      v-else
      class="whiteboard-block-placeholder"
      :style="{ height: `calc(${STAGE_HEIGHT}px + 2px)` }"
    >
      <LoadingSpinner v-if="showSpinner" />
    </div>
  </NodeViewWrapper>
</template>

<style scoped>
/* Loading placeholder: a framed, full-width box matching the canvas's footprint
   (border-box, so width stays 100% and the inline height already includes the
   border), with the spinner centered. Mirrors .wb's frame in WhiteboardBlockCanvas so
   the swap to the real canvas is visually seamless. */
.whiteboard-block-placeholder {
  box-sizing: border-box;
  display: grid;
  place-items: center;
  width: 100%;
  border: var(--note-framed-block-border);
  border-radius: var(--note-block-radius);
  background: var(--note-whiteboard-block-background);
}
</style>
