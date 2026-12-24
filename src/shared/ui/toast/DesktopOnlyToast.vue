<!--
  The message that an action only works in the desktop app, shown in the browser build
  when such an action is picked (see shared/platform/desktopOnly.ts). Mounted in the page area
  (PageWithSidebar.vue). It closes by itself after a few seconds, and its button opens
  the newest release on GitHub, where the app can be downloaded.
-->
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { closeDesktopOnly, desktopOnlyToastOpen } from '@/shared/platform/desktopOnly'
import { openExternalUrl } from '@/shared/platform/openExternalUrl'
import { DESKTOP_APP_URL } from '@/shared/repository'
import Toast from './Toast.vue'

const { t } = useI18n()

function getDesktopApp() {
  closeDesktopOnly()
  void openExternalUrl(DESKTOP_APP_URL)
}
</script>

<template>
  <Toast :open="desktopOnlyToastOpen" @action="getDesktopApp" @close="closeDesktopOnly">
    {{ t('shared.toast.desktopOnly') }}
    <template #action>
      {{ t('shared.toast.getDesktopApp') }}
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/></svg>
    </template>
  </Toast>
</template>
