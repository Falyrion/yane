<script setup lang="ts">
  import { computed, onUnmounted, watch, type Component } from 'vue'
  import { useI18n } from 'vue-i18n'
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

  // The browser tab shows the open page's title, following renames. Everywhere else
  // (and for a page that isn't found) it shows the app's name, as in index.html.
  const APP_TITLE = 'yane'
  const { t } = useI18n()
  const tabTitle = computed(() => (node.value ? node.value.title || t('common.untitled') : APP_TITLE))
  watch(tabTitle, (title) => { document.title = title }, { immediate: true })
  onUnmounted(() => { document.title = APP_TITLE })
</script>

<template>
  <PageError v-if="!node" reason="not-found" />
  <PageError v-else-if="!editor" reason="unknown-type" />
  <component v-else :is="editor" :uuid="props.uuid" />
</template>
