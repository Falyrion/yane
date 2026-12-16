<!--
  The message that a page was saved as a template, mounted in the page area
  (PageWithSidebar.vue). It closes by itself after a few seconds, and its button opens
  the Templates page, where the new template is listed.
-->
<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Toast } from '@/shared/ui/toast'
import { closeSavedToast, savedTemplateTitle } from '../saveAsTemplate'

const { t } = useI18n()
const router = useRouter()

function showTemplates() {
  closeSavedToast()
  void router.push('/templates')
}
</script>

<template>
  <Toast :open="savedTemplateTitle !== null" @action="showTemplates" @close="closeSavedToast">
    {{ t('templates.saved', { title: savedTemplateTitle ?? '' }) }}
    <template #action>{{ t('templates.show') }}</template>
  </Toast>
</template>
