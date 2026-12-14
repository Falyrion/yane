<script setup lang="ts">
import { computed } from 'vue'
import type { PageLoadFailure } from '@/features/pages/model/pageFile'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// Takes the place of an editor when a page can't be opened, so there's no blank
// copy to type into and save over the real files.

export type PageErrorReason = PageLoadFailure | 'not-found' | 'unknown-type'

const props = defineProps<{
  reason: PageErrorReason
}>()

defineEmits<{
  retry: []
}>()

// The translation key of each reason's text.
const TEXT: Record<PageErrorReason, string> = {
  unreadable: 'pages.error.unreadable',
  missing: 'pages.error.missing',
  corrupt: 'pages.error.corrupt',
  'wrong-type': 'pages.error.wrongType',
  'not-found': 'pages.error.notFound',
  'unknown-type': 'pages.error.unknownType',
}

// Only a problem with the files can go away by reading them again.
const canRetry = computed(() => ['unreadable', 'missing', 'corrupt'].includes(props.reason))
</script>

<template>
  <div class="page-error" role="alert">
    <div class="page-error__body">
      <p class="page-error__title">{{ t('pages.error.title') }}</p>
      <p class="page-error__text">{{ t(TEXT[reason]) }}</p>
      <button v-if="canRetry" type="button" class="page-error__retry" @click="$emit('retry')">{{ t('pages.error.retry') }}</button>
    </div>
  </div>
</template>

<style scoped>
  .page-error {
    flex: 1;
    background: var(--app-page-background);
  }

  /* Same column as a note's title. */
  .page-error__body {
    box-sizing: border-box;
    width: 100%;
    max-width: 872px;
    margin: 0 auto;
    padding-top: 80px;
    padding-left: 65px;
    padding-right: 32px;
    color: var(--page-error-text-color);
  }

  @media (max-width: 719.98px) {
    .page-error__body {
      padding-top: 48px;
      padding-left: var(--page-gutter);
      padding-right: var(--page-gutter);
    }
  }

  .page-error__title {
    margin: 0 0 8px;
    font-size: var(--font-size-xl);
    font-weight: 600;
  }

  .page-error__text {
    margin: 0 0 16px;
    font-size: var(--font-size-md);
    opacity: 0.7;
  }

  .page-error__retry {
    padding: 8px 14px;
    border: 1px solid currentColor;
    border-radius: var(--radius-md);
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: var(--font-size-md);
    cursor: pointer;
  }
</style>
