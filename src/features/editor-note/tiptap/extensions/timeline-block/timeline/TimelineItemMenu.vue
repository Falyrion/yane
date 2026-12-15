<script setup lang="ts">
// -----------------------------------------------------------------------
// TimelineItemMenu
//
// The menu under a selected bar: its name (editable), its dates, a colour row,
// the linked page (or Link to page), Edit dates (which swaps the actions for
// TimelineDateForm), Duplicate and Delete. Styled like the editor's other menus (--menu-*).
// -----------------------------------------------------------------------

import { onBeforeUnmount, ref, watch } from 'vue'
import { PageIcon, type PageNode } from '@/features/pages'
import TimelineDateForm from './TimelineDateForm.vue'
import { TIMELINE_COLORS, type TimelineColor, type TimelineItem } from './items'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// `page` is the linked page, looked up by the timeline; null when the item has no
// link or its page was deleted.
const props = defineProps<{ item: TimelineItem; dates: string; page: PageNode | null }>()
const emit = defineEmits<{
  rename: [id: string, title: string]
  dates: [id: string, start: string, end: string]
  color: [color: TimelineColor]
  duplicate: []
  link: []
  unlink: []
  openPage: []
  remove: []
}>()

// The name being typed; saved on Enter, when the field loses focus, or when the
// menu closes (a press outside the timeline closes it before the field's blur).
// The rename names its item, as the selection may already have moved on.
const draft = ref(props.item.title)
// The last name saved, so a blur and a close right after it save only once.
let committed = props.item.title
watch(
  () => [props.item.id, props.item.title] as const,
  ([, title]) => {
    draft.value = title
    committed = title
  },
)

// Whether the date form shows instead of the actions. Closed when another item is picked.
const editingDates = ref(false)
watch(
  () => props.item.id,
  () => {
    editingDates.value = false
  },
)

function saveDates(start: string, end: string) {
  emit('dates', props.item.id, start, end)
  editingDates.value = false
}

const titleInput = ref<HTMLInputElement | null>(null)

// Lets the timeline put the caret in the name of an item it just added.
function focusTitle() {
  titleInput.value?.focus()
}

defineExpose({ focusTitle })

function commit() {
  const title = draft.value.trim()
  if (title === committed) return
  committed = title
  emit('rename', props.item.id, title)
}

onBeforeUnmount(commit)

function onTitleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    ;(event.target as HTMLInputElement).blur()
  } else if (event.key === 'Escape') {
    draft.value = props.item.title
  }
}
</script>

<template>
  <div class="timeline-item-menu" role="menu" :aria-label="t('editorNote.timeline.item.options')">
    <div class="timeline-item-menu__head">
      <input
        ref="titleInput"
        v-model="draft"
        class="timeline-item-menu__title"
        type="text"
        :placeholder="t('common.untitled')"
        :aria-label="t('editorNote.timeline.item.name')"
        @blur="commit"
        @keydown="onTitleKeydown"
      />
      <div class="timeline-item-menu__dates">{{ dates }}</div>
    </div>

    <TimelineDateForm
      v-if="editingDates"
      :start="item.start"
      :end="item.end"
      @save="saveDates"
      @cancel="editingDates = false"
    />

    <template v-else>
      <!-- --------------------------------------------------------------------
      Color selector
      --------------------------------------------------------------------- -->

      <div class="timeline-item-menu__swatches" role="group" :aria-label="t('editorNote.timeline.item.colour')">
        <button
          v-for="color in TIMELINE_COLORS"
          :key="color.id"
          type="button"
          class="timeline-item-menu__swatch"
          :class="{ 'is-active': color.id === item.color }"
          :style="{ background: color.value }"
          :aria-label="t(color.name)"
          :aria-pressed="color.id === item.color"
          :title="t(color.name)"
          @click="emit('color', color.id)"
        ></button>
      </div>

      <!-- --------------------------------------------------------------------
      Button edit dates
      --------------------------------------------------------------------- -->

      <button type="button" class="timeline-item-menu__item" role="menuitem" @click="editingDates = true">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-80h80v80h320v-80h80v80h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Zm0-480h560v-80H200v80Zm0 0v-80 80Z"/></svg>
        {{ t('editorNote.timeline.item.editDates') }}
      </button>

      <!-- --------------------------------------------------------------------
      Buttons for linking a page
      --------------------------------------------------------------------- -->

      <div v-if="item.pageId" class="timeline-item-menu__page">
        <button
          v-if="page"
          type="button"
          class="timeline-item-menu__page-link"
          role="menuitem"
          :title="t('editorNote.timeline.item.openPage')"
          @click="emit('openPage')"
        >
          <span class="timeline-item-menu__page-icon">
            <PageIcon :type="page.type" :icon="page.icon" />
          </span>
          <span class="timeline-item-menu__page-title">{{ page.title || t('common.untitled') }}</span>
        </button>
        <span v-else class="timeline-item-menu__page-link is-dead">
          <span class="timeline-item-menu__page-icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
          </span>
          <span class="timeline-item-menu__page-title">{{ t('editorNote.pageDeleted') }}</span>
        </span>
        <button type="button" class="timeline-item-menu__unlink" :aria-label="t('editorNote.timeline.item.removeLink')" :title="t('editorNote.timeline.item.removeLink')" @click="emit('unlink')">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></svg>
        </button>
      </div>
      <button v-else type="button" class="timeline-item-menu__item" role="menuitem" @click="emit('link')">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M440-280H280q-83 0-141.5-58.5T80-480q0-83 58.5-141.5T280-680h160v80H280q-50 0-85 35t-35 85q0 50 35 85t85 35h160v80ZM320-440v-80h320v80H320Zm200 160v-80h160q50 0 85-35t35-85q0-50-35-85t-85-35H520v-80h160q83 0 141.5 58.5T880-480q0 83-58.5 141.5T680-280H520Z"/></svg>
        {{ t('editorNote.timeline.item.linkPage') }}
      </button>

      <!-- --------------------------------------------------------------------
      Button duplicate
      --------------------------------------------------------------------- -->

      <button type="button" class="timeline-item-menu__item" role="menuitem" @click="emit('duplicate')">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z"/></svg>
        {{ t('editorNote.timeline.item.duplicate') }}
      </button>

      <!-- --------------------------------------------------------------------
      Divider
      --------------------------------------------------------------------- -->

      <div class="timeline-item-menu__divider" role="separator"></div>
      
      <!-- --------------------------------------------------------------------
      Button delete
      --------------------------------------------------------------------- -->

      <button type="button" class="timeline-item-menu__item is-danger" role="menuitem" @click="emit('remove')">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
        {{ t('common.delete') }}
      </button>
    </template>
  </div>
</template>

<style scoped>
.timeline-item-menu {
  width: 240px;
  box-sizing: border-box;
  padding: var(--menu-padding);
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  font-size: var(--font-size-md);
}

.timeline-item-menu__head {
  padding: 0 4px 8px;
}

.timeline-item-menu__title {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 4px 6px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  outline: none;
  background: transparent;
  color: var(--menu-input-text-color);
  font-family: inherit;
  font-size: var(--font-size-sm);
  font-weight: 600;
  user-select: text;
}

.timeline-item-menu__title:hover {
  border-color: var(--menu-input-border-color);
}

.timeline-item-menu__title:focus {
  border-color: var(--menu-input-border-color-focus);
}

.timeline-item-menu__title::placeholder {
  color: var(--menu-input-placeholder-text-color);
}

.timeline-item-menu__dates {
  margin-top: 2px;
  padding: 0 7px;
  color: var(--menu-muted-text-color);
  font-size: var(--font-size-xs);
}

.timeline-item-menu__swatches {
  display: flex;
  gap: 8px;
  padding: 2px 10px 10px;
}

.timeline-item-menu__swatch {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}

.timeline-item-menu__swatch.is-active {
  box-shadow: 0 0 0 2px var(--swatch-ring-gap-color), 0 0 0 4px var(--swatch-ring-color-selected);
}

.timeline-item-menu__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--menu-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.timeline-item-menu__item:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.timeline-item-menu__item svg {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.timeline-item-menu__item:hover svg {
  color: inherit;
}

.timeline-item-menu__item.is-danger,
.timeline-item-menu__item.is-danger:hover,
.timeline-item-menu__item.is-danger svg {
  color: var(--menu-item-danger-text-color);
}

/* The linked page: a row that opens it, and a button that removes the link. */
.timeline-item-menu__page {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-bottom: 2px;
}

.timeline-item-menu__page-link {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--note-timeline-item-menu-page-link-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

button.timeline-item-menu__page-link:hover {
  background: var(--menu-item-background-hover);
}

.timeline-item-menu__page-link.is-dead {
  color: var(--menu-muted-text-color);
  cursor: default;
}

.timeline-item-menu__page-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  font-size: var(--font-size-lg);
  line-height: 1;
}

.timeline-item-menu__page-icon :deep(svg) {
  width: 18px;
  height: 18px;
  fill: currentColor;
}

.timeline-item-menu__page-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.timeline-item-menu__unlink {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--menu-icon-color);
  cursor: pointer;
}

.timeline-item-menu__unlink:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
}

.timeline-item-menu__unlink svg {
  width: 16px;
  height: 16px;
}

.timeline-item-menu__divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}
</style>
