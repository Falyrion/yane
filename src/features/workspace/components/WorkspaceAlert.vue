<!-- A problem box on the welcome page: a red-tinted box with an icon, the message
     (default slot) and optional buttons below it (the "actions" slot). -->
<template>
  <div class="workspace-alert" role="alert">
    <svg class="workspace-alert__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.3"/></svg>

    <div class="workspace-alert__body">
      <slot />
      <div v-if="$slots.actions" class="workspace-alert__actions">
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<style scoped>
  .workspace-alert {
    display: flex;
    gap: 12px;
    padding: 14px 16px;
    border-radius: var(--radius-lg);
    background: var(--alert-error-background);
    font-size: var(--font-size-md);
    line-height: 1.5;
    color: var(--alert-error-text-color);
  }

  .workspace-alert__icon {
    flex: none;
    width: 18px;
    height: 18px;
    margin-top: 2px;
    color: var(--alert-error-icon-color);
  }

  .workspace-alert__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .workspace-alert__body :deep(p) {
    margin: 0;
  }

  .workspace-alert__body :deep(strong) {
    font-weight: 600;
    color: var(--alert-error-emphasis-text-color);
  }

  .workspace-alert__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }
</style>
