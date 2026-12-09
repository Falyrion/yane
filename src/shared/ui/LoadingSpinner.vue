<script setup>
  import { useI18n } from 'vue-i18n'

  const { t } = useI18n()

// -----------------------------------------------------------------------
// LoadingSpinner
//
// A small, dependency-free loading indicator: a ring with one bright arc that
// rotates. It's purely presentational. A caller can scale it with two internal
// custom properties, without touching this file:
//   --_spinner-size   (default 32px)   overall diameter
//   --_spinner-width  (default 3px)    ring thickness
// Its colors are the theme's --spinner-indicator-color (the bright arc) and
// --spinner-track-color (the dim remainder).
//
// prefers-reduced-motion keeps a slow turn rather than a dead ring (a frozen
// spinner reads as "stuck"), so there's still a hint of progress.
// -----------------------------------------------------------------------
</script>

<template>
  <span class="spinner" role="status" :aria-label="t('shared.spinner.label')"></span>
</template>

<style scoped>
.spinner {
  display: inline-block;
  width: var(--_spinner-size, 32px);
  height: var(--_spinner-size, 32px);
  border: var(--_spinner-width, 3px) solid var(--spinner-track-color);
  border-top-color: var(--spinner-indicator-color);
  border-radius: 50%;
  animation: spinner-rotate 0.7s linear infinite;
}

@keyframes spinner-rotate {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation-duration: 2.5s;
  }
}
</style>
