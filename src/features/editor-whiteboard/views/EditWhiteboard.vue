<script setup lang="ts">

import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { pruneImages } from '@/features/media'
import { PageError, TopBar, readPageView, revealPageInExplorer, syncPageLinks, useContentFile, useDeletePage, writePageView } from '@/features/pages'
import BoardCanvas from '@/features/editor-whiteboard/components/BoardCanvas.vue'
import BoardMenu from '@/features/editor-whiteboard/components/BoardMenu.vue'
import { collectPageLinks } from '@/features/editor-whiteboard/items/pageReference'
import { collectMediaRefs } from '@/features/editor-whiteboard/items/registry'
import { Board } from '@/features/editor-whiteboard/model/board'
import { parseCamera } from '@/features/editor-whiteboard/model/camera'
import { EMPTY_SCENE_JSON, isScene, parseScene, serializeScene } from '@/features/editor-whiteboard/model/scene'
import { withArrowsRouted } from '@/features/editor-whiteboard/tools/links'
import LoadingSpinner from '@/shared/ui/LoadingSpinner.vue'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'
import type { Camera } from '@/features/editor-whiteboard/model/camera'
import type { Scene } from '@/features/editor-whiteboard/model/scene'

// The full-size whiteboard editor. A board fills the pane and never scrolls: the
// canvas pans and zooms inside it. Its title and icon are edited in the top bar,
// which is only editable once the page has loaded, since a save would otherwise
// write over a meta.json that couldn't be read.

const props = defineProps<{
  uuid: string
}>()

const LARGE_FILE_CHARS = 1024 * 1024 // above this, building the board is a visible wait
const CAMERA_SAVE_MS = 500

const router = useRouter()
const deletePage = useDeletePage()

// Leaving the page is what saves and closes the board.
function openPage(uuid: string) {
  void router.push(`/edit-file/${uuid}`)
}

// The open board, outside Vue's reactivity apart from which one it is.
const board = shallowRef<Board | null>(null)
const boardKey = ref(0) // a new canvas for every opened board
const initialCamera = shallowRef<Camera | null>(null)
const canvas = ref<InstanceType<typeof BoardCanvas> | null>(null)
const buildingLarge = ref(false)
const openUuid = ref('') // the page the open board belongs to, as the route moves on first

let openToken = 0
let finishOpening: (() => void) | null = null
let stopWatchingBoard: (() => void) | undefined

let unsavedCamera: Camera | null = null
let cameraTimer: ReturnType<typeof setTimeout> | undefined

const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))

// Deletes the page's image files that the saved board doesn't use. It only runs when a
// page opens or closes, so undo can still bring back a deleted image until then.
// Anything wrong with the text throws, and then nothing gets deleted.
function cleanUpImages(uuid: string, text: string) {
  void pruneImages(uuid, () => {
    const scene: unknown = JSON.parse(text)
    if (!isScene(scene)) throw new Error('not a board')
    return collectMediaRefs((scene as Scene).items)
  })
}

// Takes the board off screen. From here until the next one opens, nothing can edit
// or save it, so it can't get written over the page that's opening.
function closeBoard() {
  saveCameraNow()
  stopWatchingBoard?.()
  stopWatchingBoard = undefined
  board.value = null
}

// Called by useContentFile once the file is read. The loading overlay stays up until
// this resolves, which is when the first view of the board is on screen.
async function openBoard(uuid: string, text: string) {
  const token = ++openToken
  finishOpening?.()
  finishOpening = null
  closeBoard()
  cleanUpImages(uuid, text)

  // Parsing blocks the page, so make sure the spinner is showing before it starts.
  if (text.length > LARGE_FILE_CHARS) {
    buildingLarge.value = true
    await nextPaint()
  }
  const savedView = parseCamera(await readPageView(uuid))
  if (token !== openToken) return

  const scene = parseScene(text)
  scene.items = withArrowsRouted(scene.items as BoardItem[])
  // Opening a board also brings its entry in graph.json up to date, which adds a board
  // that was never recorded and repairs one left behind by a crash after a save.
  void syncPageLinks(uuid, collectPageLinks(scene.items as BoardItem[]))
  const next = new Board(scene)
  stopWatchingBoard = next.subscribe(() => markDirty())
  initialCamera.value = savedView
  openUuid.value = uuid
  board.value = next
  boardKey.value++

  await new Promise<void>((resolve) => { finishOpening = resolve })
  if (token === openToken) buildingLarge.value = false
}

function onCanvasSettled() {
  finishOpening?.()
  finishOpening = null
}

const { loading, showSpinner, loadError, retryLoad, markDirty } = useContentFile(() => props.uuid, {
  type: 'whiteboard',
  emptyContent: EMPTY_SCENE_JSON,
  isValidContent: isScene,
  onLoad: openBoard,
  onLeave: cleanUpImages,
  // Written out only at save time: a board is too big to serialize on every edit.
  // Edits only reach this with a board open, and a missing one must throw rather than
  // ever save something empty over the file.
  serialize: () => serializeScene(board.value!.scene),
  // Read from the open board, as parsing the text again would be slow on a large one.
  collectLinks: () => collectPageLinks(board.value!.scene.items as BoardItem[]),
})

const showOverlay = computed(() => showSpinner.value || buildingLarge.value)

// What the info line in the board's menu shows. The board isn't reactive, so these
// are read when the menu renders, which is every time it opens.
function elementCount(): number {
  return board.value?.scene.items.length ?? 0
}

function imageCount(): number {
  const items = (board.value?.scene.items ?? []) as BoardItem[]
  return items.filter((item) => item.type === 'image').length
}

// A failed load shows the error, and nothing of the board before it may stay around.
watch(loadError, (error) => {
  if (error) closeBoard()
})

// -----------------------------------------------------------------------
// Camera: saved in view.json, so panning never marks the board itself as changed
// -----------------------------------------------------------------------

function saveCameraNow() {
  clearTimeout(cameraTimer)
  if (!unsavedCamera) return
  void writePageView(openUuid.value, unsavedCamera).catch((error) => {
    console.warn('[whiteboard] could not save the view:', error)
  })
  unsavedCamera = null
}

function onCameraChange(camera: Camera) {
  unsavedCamera = camera
  clearTimeout(cameraTimer)
  cameraTimer = setTimeout(saveCameraNow, CAMERA_SAVE_MS)
}

onBeforeUnmount(() => {
  finishOpening?.()
  stopWatchingBoard?.()
  saveCameraNow()
})

</script>

<template>
  <main class="whiteboard">
    <div v-if="showOverlay" class="whiteboard__loading" aria-live="polite">
      <LoadingSpinner />
    </div>

    <TopBar :uuid="props.uuid" :editable="!loading && !loadError">
      <template v-if="canvas" #more-menu="{ close, openIconPicker, hasIcon, focusTitle }">
        <BoardMenu
          :has-icon="hasIcon"
          :show-grid="canvas.toolbarState.showGrid"
          :snap-to-grid="canvas.toolbarState.snapToGrid"
          :element-count="elementCount()"
          :image-count="imageCount()"
          @icon="openIconPicker"
          @title="focusTitle"
          @update:show-grid="canvas?.setShowGrid($event)"
          @update:snap-to-grid="canvas?.setSnapToGrid($event)"
          @clear="canvas?.session.clearBoard()"
          @reveal="revealPageInExplorer(props.uuid)"
          @delete="deletePage(props.uuid)"
          @close="close"
        />
      </template>
    </TopBar>

    <PageError v-if="loadError" :reason="loadError" @retry="retryLoad" />

    <div v-else class="whiteboard__canvas">
      <BoardCanvas
        v-if="board"
        ref="canvas"
        :key="boardKey"
        :board="board"
        :page-uuid="openUuid"
        :initial-camera="initialCamera"
        @settled="onCanvasSettled"
        @update:camera="onCameraChange"
        @open-page="openPage"
      />
    </div>
  </main>
</template>

<style scoped>
  /* Exactly the pane's height, so .main-content never gets a scrollbar. */
  .whiteboard {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--whiteboard-canvas-background);
  }

  /* Absolute, so it resolves against the positioned .main-content (the pane). */
  .whiteboard__loading {
    position: absolute;
    inset: 0;
    z-index: 50;
    display: grid;
    place-items: center;
    background: var(--whiteboard-canvas-background);
  }

  .whiteboard__canvas {
    position: relative;
    flex: 1;
    min-height: 0;
  }
</style>
