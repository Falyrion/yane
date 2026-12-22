<!--
  The warning that the workspace just opened or switched to is in a risky place: a folder
  a cloud service syncs, or a network drive (see rootPathStore.locationNotice). Mounted in
  the page area (PageWithSidebar.vue). Its button opens Settings, which says why and what
  to do about it.
-->
<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Toast } from '@/shared/ui/toast'
import { useRootPathStore } from '../stores/rootPathStore'
import { locationRiskToast } from '../model/workspaceLocation'

const { t } = useI18n()
const router = useRouter()
const rootPathStore = useRootPathStore()
const { locationNotice, locationRisk, activeName } = storeToRefs(rootPathStore)

function showDetails() {
  rootPathStore.closeLocationNotice()
  void router.push('/preferences')
}
</script>

<template>
  <Toast :open="locationNotice && locationRisk !== null" @action="showDetails" @close="rootPathStore.closeLocationNotice()">
    {{ locationRisk ? locationRiskToast(locationRisk, activeName ?? '') : '' }}
    <template #action>{{ t('workspace.location.details') }}</template>
  </Toast>
</template>
