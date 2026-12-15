<script setup lang="ts">
  import { useI18n } from 'vue-i18n'

  const { t } = useI18n()


// The graph's overflow menu, opened from the kebab button in the top bar. It owns no
// state: the view passes the current value in and reacts to what's emitted.

defineProps<{
  arrows: boolean
}>()

const emit = defineEmits<{
  'update:arrows': [arrows: boolean]
}>()

</script>

<template>
  <div class="graph-menu" role="menu">
    <!-- A toggle leaves the menu open, so the change is visible on the graph behind it. -->
    <button
      type="button"
      class="graph-menu__switch-row"
      role="switch"
      :aria-checked="arrows"
      @click="emit('update:arrows', !arrows)"
    >
      <span>{{ t('graph.menu.showArrows') }}</span>
      <span class="graph-menu__switch" :class="{ 'is-on': arrows }">
        <span class="graph-menu__switch-thumb" />
      </span>
    </button>
  </div>
</template>

<style scoped>
/* Hangs below the kebab button, with its right edge lined up with the button's. */
.graph-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 180px;
  padding: var(--menu-padding);
  background: var(--menu-background);
  border-radius: var(--menu-radius);
  box-shadow: var(--menu-shadow);
  user-select: none;
}

/* A settings row: a label on the left, a toggle switch on the right. */
.graph-menu__switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.graph-menu__switch-row:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

/* The switch track; flips color and slides the thumb when on. */
.graph-menu__switch {
  position: relative;
  flex: none;
  width: 30px;
  height: 17px;
  border-radius: var(--radius-full);
  background: var(--switch-track-background);
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.graph-menu__switch.is-on {
  background: var(--switch-track-background-checked);
}

.graph-menu__switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--switch-thumb-background);
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.graph-menu__switch.is-on .graph-menu__switch-thumb {
  transform: translateX(13px);
}
</style>
