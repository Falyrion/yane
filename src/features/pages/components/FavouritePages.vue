<script setup lang="ts">
  import { computed } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useFilesStore } from '@/features/pages/stores/useFileStore';
  import { useFavouritesStore } from '@/features/pages/stores/useFavouritesStore';
  import { useFileTreeContextMenu } from '@/features/pages/composables/useFileTreeContextMenu';
  import PageList from '@/features/pages/components/PageList.vue';
  import type { PageNode } from '@/features/pages/model/types';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  const filesStore = useFilesStore()
  const { favourites } = storeToRefs(useFavouritesStore())

  // Right-clicking a row opens the file tree's menu for its page, so a favourite can
  // be removed here without finding the page in the tree.
  const menu = useFileTreeContextMenu()

  // Every favourite that is in the page tree, in the order they were added.
  const favouritePages = computed(() =>
    favourites.value
      .map((uuid) => filesStore.findPage(uuid))
      .filter((node): node is PageNode => node !== null),
  )

  defineProps<{ sectionCollapsed: boolean }>()
  const emit = defineEmits<{ 'toggle-section': [] }>()
</script>

<template>
  <PageList
    :title="t('pages.favourites.title')"
    :pages="favouritePages"
    :section-collapsed="sectionCollapsed"
    @toggle-section="emit('toggle-section')"
    @row-contextmenu="menu.openAt"
  />
</template>
