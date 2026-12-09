<script setup lang="ts">
  import { computed, watch, type Component } from 'vue'
  import { EditFile } from '@/features/editor-note'
  import { EditWhiteboard } from '@/features/editor-whiteboard'
  import { PageError, useFilesStore, useRecentsStore, type PageType } from '@/features/pages'

  // Behind /edit-file/:uuid: opens the page in the editor for its type. Only the app
  // layer knows both editors, as features can't depend on each other. Routes stay
  // hidden until the tree has loaded (see App.vue), so a page that isn't found here
  // really isn't in the tree.

  const props = defineProps<{
    uuid: string
  }>()

  const EDITORS: Record<PageType, Component> = {
    note: EditFile,
    whiteboard: EditWhiteboard,
  }

  const filesStore = useFilesStore()
  const recentsStore = useRecentsStore()

  const node = computed(() => filesStore.findPage(props.uuid))
  const editor = computed(() => (node.value ? EDITORS[node.value.type] : null))

  // Record each opened page for the sidebar's "Recents" list (most-recent-first).
  // Immediate + on every uuid change, so both landing here and switching pages
  // count as an open.
  watch(() => node.value?.uuid, (uuid) => { if (uuid) recentsStore.recordOpen(uuid) }, { immediate: true })
</script>

<template>
  <PageError v-if="!node" reason="not-found" />
  <PageError v-else-if="!editor" reason="unknown-type" />
  <component v-else :is="editor" :uuid="props.uuid" />
</template>
