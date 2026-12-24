<script setup lang="ts">

import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { loadPageDates, type PageDates } from '@/features/pages/persistence/pageDates'
import { formatDateTime } from '@/shared/time/dateTime'

const { t } = useI18n()

// When a page was created and last edited, one line each, for the info section of an
// editor's menu. Read when it's shown, which is every time the menu opens.

const props = defineProps<{
  uuid: string
}>()

// Until the dates are read, today's hold their place unseen, so the menu doesn't change its
// size once they are there.
const now = Date.now()
const dates = ref<PageDates>({ createdAt: now, updatedAt: now })
const loaded = ref(false)

watch(() => props.uuid, async (uuid) => {
  loaded.value = false
  const read = await loadPageDates(uuid)
  if (!read || props.uuid !== uuid) return
  dates.value = read
  loaded.value = true
}, { immediate: true })

</script>

<template>
  <div class="page-dates" :class="{ 'is-loading': !loaded }">
    <div>{{ t('pages.pageDates.created', { date: formatDateTime(new Date(dates.createdAt)) }) }}</div>
    <div>{{ t('pages.pageDates.updated', { date: formatDateTime(new Date(dates.updatedAt)) }) }}</div>
  </div>
</template>

<style scoped>
/* The font and colors are the menu's. */
.page-dates {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.page-dates.is-loading {
  visibility: hidden;
}
</style>
