<!--
  A checkbox with its label, whose fill springs out of the middle of the box. Click the
  box or the label, or press Space.

    <Checkbox v-model="enabled">{{ t('…') }}</Checkbox>

  The look and the animation are in checkbox.css, the colors in the theme (the checkbox
  tokens).
-->
<script setup lang="ts">
import './checkbox.css'

withDefaults(defineProps<{
  disabled?: boolean
}>(), {
  disabled: false,
})

defineSlots<{ default(): unknown }>()

const checked = defineModel<boolean>({ required: true })
</script>

<template>
  <label class="checkbox-row" :class="{ 'checkbox-row--disabled': disabled }">
    <!-- Not v-model: that checks the box only once it's on the page, which would play the
         animation every time a checked one appears. -->
    <input
      type="checkbox"
      class="checkbox"
      :checked="checked"
      :disabled="disabled"
      @change="checked = ($event.target as HTMLInputElement).checked"
    >
    <span><slot /></span>
  </label>
</template>

<style scoped>
  .checkbox-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: fit-content;   /* Only the box and the text are clickable, not the rest of the row */
    cursor: pointer;
    user-select: none;
  }

  .checkbox-row--disabled {
    cursor: default;
  }
</style>
