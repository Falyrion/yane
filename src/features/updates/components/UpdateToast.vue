<!--
  The message that a newer release is out, mounted in the page area (PageWithSidebar.vue).
  It stays until it's closed or its button opens the release's page on GitHub.
-->
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useUpdatesStore } from '@/features/updates/stores/updatesStore'
import { LATEST_RELEASE_URL } from '@/features/updates/model/release'
import { openExternalUrl } from '@/shared/platform/openExternalUrl'
import { Toast } from '@/shared/ui/toast'

const { t } = useI18n()
const updatesStore = useUpdatesStore()

function openRelease() {
  void openExternalUrl(LATEST_RELEASE_URL)
  updatesStore.closeToast()
}
</script>

<template>
  <Toast :open="updatesStore.toastOpen" @action="openRelease" @close="updatesStore.closeToast">
    {{ t('updates.available') }}
    <template #action>
      {{ t('updates.openRelease') }}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/></svg>
    </template>
  </Toast>
</template>
