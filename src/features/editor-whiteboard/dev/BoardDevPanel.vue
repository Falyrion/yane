<script setup lang="ts">

import { onBeforeUnmount, ref } from 'vue'
import { saveImage } from '@/features/media'
import { generateItems } from '@/features/editor-whiteboard/dev/generateItems'
import type { Board } from '@/features/editor-whiteboard/model/board'

// Only in dev builds: fills a board with test items, to try the editor at size.

const props = defineProps<{
  board: Board
  pageUuid: string
}>()

const emit = defineEmits<{
  fit: []
}>()

const TEST_IMAGES = 12

const count = ref(props.board.liveCount)
const generating = ref(false)
const stopWatching = props.board.subscribe(() => { count.value = props.board.liveCount })

onBeforeUnmount(stopWatching)

// A few real files on disk, shared by all the test items that show an image.
async function makeTestImages(): Promise<string[]> {
  const srcs: string[] = []
  for (let i = 0; i < TEST_IMAGES; i++) {
    const canvas = new OffscreenCanvas(1024, 768)
    const ctx = canvas.getContext('2d')!
    const gradient = ctx.createLinearGradient(0, 0, 1024, 768)
    gradient.addColorStop(0, `hsl(${i * 30} 70% 45%)`)
    gradient.addColorStop(1, `hsl(${i * 30 + 60} 70% 25%)`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 1024, 768)
    ctx.fillStyle = '#ffffff'
    ctx.font = '160px sans-serif'
    ctx.fillText(`Image ${i + 1}`, 200, 440)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
    srcs.push(await saveImage(new File([blob], `test-${i}.jpg`, { type: 'image/jpeg' }), props.pageUuid))
  }
  return srcs
}

async function addItems(scale: number) {
  generating.value = true
  const srcs = await makeTestImages()
  // Let the button show its state first: generating at full size takes a moment.
  requestAnimationFrame(() => setTimeout(() => {
    const items = generateItems(scale, srcs)
    const start = props.board.scene.items.length
    props.board.apply({ kind: 'add', entries: items.map((item, i) => ({ index: start + i, item })) })
    generating.value = false
    emit('fit')
  }))
}

</script>

<template>
  <div class="dev-panel">
    <span class="dev-panel__count">{{ count.toLocaleString() }} items</span>
    <button :disabled="generating" @click="addItems(0.1)">Add 5k</button>
    <button :disabled="generating" @click="addItems(1)">Add 50k</button>
    <button @click="emit('fit')">Fit</button>
  </div>
</template>

<style scoped>
  .dev-panel {
    position: absolute;
    left: 12px;
    top: 10px;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-radius: var(--radius-md);
    background: rgb(0 0 0 / 60%);
    color: var(--popover-text-color);
    font-size: var(--font-size-xs);
    user-select: none;
  }

  .dev-panel__count {
    margin-right: 4px;
    font-variant-numeric: tabular-nums;
  }

  .dev-panel button {
    padding: 2px 8px;
    border: 1px solid rgb(255 255 255 / 25%);
    border-radius: var(--radius-xs);
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .dev-panel button:disabled {
    opacity: 0.4;
    cursor: default;
  }
</style>
