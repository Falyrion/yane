<script setup lang="ts">

import { computed, onBeforeUnmount, onMounted, ref, useSlots, watch } from 'vue'
import { useFilesStore } from '@/features/pages/stores/useFileStore'
import PageIcon from '@/features/pages/components/PageIcon.vue'
import type { PageNode } from '@/features/pages/model/types'
import { pageBarTarget } from '@/shared/pageBar'
import { EmojiPicker } from '@/shared/ui/emoji-picker'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// The top bar of a page: the breadcrumb path (root -> current page) on the left
// and a "more" (kebab) button on the right. Sticky, so it stays pinned while the
// note scrolls. It reads the page tree from the shared store and derives the
// crumb chain for `uuid` itself; the parent only says which page is open.
//
// An editor with a menu passes it in the `more-menu` slot, and the kebab toggles it. The
// slot is handed a `close` for the menu's actions, and for an `editable` bar also
// `openIconPicker` and `hasIcon`, so the menu can offer "Add icon" / "Change icon",
// and `focusTitle` for "Change title". An editor without one can listen for
// the "more" action.
//
// With `editable`, the current page's crumb edits its title and icon. For editors
// with no header of their own, and only once the page has loaded: a save writes
// meta.json, which must not replace a file that couldn't be read.
//
// A view that isn't a page passes a `title` to show instead of the breadcrumb, and no uuid.
//
// On a narrow screen the whole bar goes into the app's title bar (see pageBar.ts), with
// only the page's own title. A nested page's has a "..." before it that lists its parents.

const props = withDefaults(defineProps<{
  uuid?: string
  title?: string
  editable?: boolean
}>(), { uuid: '' })

const emit = defineEmits<{
  more: []
}>()

const router = useRouter()
const filesStore = useFilesStore()

// -----------------------------------------------------------------------
// Breadcrumb: the nested path (icon + title) from the tree root to this page
// -----------------------------------------------------------------------

// The ancestor chain, root-first, down to and including the open page. Reactive
// over the tree, so renaming/moving any parent updates the crumbs live. Null
// when the page isn't in the tree (e.g. just deleted).
const breadcrumb = computed(() => filesStore.findPath(props.uuid) ?? [])

// What the bar actually renders. A short path shows every crumb; a deep one
// (more than 3) is collapsed to "first ... last-two", where the "..." is a plain,
// non-clickable marker standing in for the hidden middle crumbs.
type CrumbItem = { kind: 'page'; node: PageNode } | { kind: 'ellipsis' }

const displayedCrumbs = computed<CrumbItem[]>(() => {
  const chain = breadcrumb.value
  if (pageBarTarget.value) {
    const current = chain.slice(-1).map((node) => ({ kind: 'page', node }) as CrumbItem)
    return chain.length > 1 ? [{ kind: 'ellipsis' }, ...current] : current
  }
  if (chain.length <= 3) return chain.map((node) => ({ kind: 'page', node }))
  return [
    { kind: 'page', node: chain[0] },
    { kind: 'ellipsis' },
    ...chain.slice(-2).map((node) => ({ kind: 'page', node }) as CrumbItem),
  ]
})

// The pages above this one, listed by the "..." in the title bar.
const parents = computed(() => breadcrumb.value.slice(0, -1))
const parentsOpen = ref(false)

// Open a crumb's page. No-op for the current page (the last, active crumb).
function openCrumb(uuid: string) {
  parentsOpen.value = false
  if (uuid !== props.uuid) router.push(`/edit-file/${uuid}`)
}

// -----------------------------------------------------------------------
// Editing the current page's title + icon
// -----------------------------------------------------------------------

const currentTitle = computed(() => filesStore.findPage(props.uuid)?.title ?? '')
const titleDraft = ref('')

watch([() => props.uuid, currentTitle], () => { titleDraft.value = currentTitle.value }, { immediate: true })

// A blank or unchanged title reverts.
function commitTitle() {
  const name = titleDraft.value.trim()
  if (name && name !== currentTitle.value) filesStore.setPageMeta(props.uuid, { title: name })
  titleDraft.value = name || currentTitle.value
}

function onTitleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') titleDraft.value = currentTitle.value
  if (event.key === 'Escape' || event.key === 'Enter') (event.target as HTMLInputElement).blur()
}

const barEl = ref<HTMLElement | null>(null)
const showIconPicker = ref(false)
const iconPickerLeft = ref(0)

// The picker opens under the icon, but is placed in the bar itself as the breadcrumb
// scrolls sideways and so would clip it.
function placeIconPicker(iconButton: Element | null | undefined) {
  const bar = barEl.value
  if (pageBarTarget.value) {
    iconPickerLeft.value = 8 // it takes about the whole width there
    return
  }
  if (bar && iconButton) {
    iconPickerLeft.value = iconButton.getBoundingClientRect().left - bar.getBoundingClientRect().left
  }
}

function toggleIconPicker(event: MouseEvent) {
  placeIconPicker(event.currentTarget as HTMLElement)
  showIconPicker.value = !showIconPicker.value
}

// From the more menu: opens the picker under the current page's icon. Opened a task
// later, so the menu click that asked for it doesn't reach onDocClick as a click
// outside the picker and close it again.
function openIconPicker() {
  if (!props.editable) return
  placeIconPicker(barEl.value?.querySelector('.breadcrumb__icon-btn'))
  setTimeout(() => { showIconPicker.value = true })
}

const hasIcon = computed(() => !!filesStore.findPage(props.uuid)?.icon)

// From the more menu: puts the caret at the end of the current page's title field.
// A task later, like openIconPicker, so it runs once the menu's click is over.
function focusTitle() {
  if (!props.editable) return
  setTimeout(() => {
    const input = barEl.value?.querySelector<HTMLInputElement>('.breadcrumb__title-input')
    if (!input) return
    input.focus()
    const end = input.value.length
    input.setSelectionRange(end, end)
  })
}

function chooseIcon(emoji: string | undefined) {
  filesStore.setPageMeta(props.uuid, { icon: emoji })
  showIconPicker.value = false
}

// -----------------------------------------------------------------------
// More menu
// -----------------------------------------------------------------------

const slots = useSlots()
const moreEl = ref<HTMLElement | null>(null)
const moreOpen = ref(false)

function pressMore() {
  if (slots['more-menu']) moreOpen.value = !moreOpen.value
  emit('more')
}

watch([() => props.uuid, () => props.editable, pageBarTarget], () => {
  showIconPicker.value = false
  moreOpen.value = false
  parentsOpen.value = false
})

// Dismiss the picker on an outside click or Escape, and a menu on any press outside it
// or Escape. Capture phase, so it also sees presses that a canvas captures for itself.
function onDocClick(event: MouseEvent) {
  if (!showIconPicker.value) return
  if (event.target instanceof Element && event.target.closest('.breadcrumb__icon-btn, .top-bar__icon-picker')) return
  showIconPicker.value = false
}
function onDocPointerDown(event: PointerEvent) {
  if (moreOpen.value && !moreEl.value?.contains(event.target as Node)) moreOpen.value = false
  const inParents = event.target instanceof Element && event.target.closest('.breadcrumb__parents-btn, .top-bar__parents')
  if (!inParents) parentsOpen.value = false
}
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  showIconPicker.value = false
  moreOpen.value = false
  parentsOpen.value = false
}
onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('keydown', onKeydown)
})

</script>

<template>
  <Teleport :to="pageBarTarget" :disabled="!pageBarTarget">
    <header ref="barEl" class="top-bar" :class="{ 'is-in-title-bar': pageBarTarget }">
      <div v-if="props.title" class="breadcrumb">
        <span class="breadcrumb__crumb is-current">{{ props.title }}</span>
      </div>
      <nav v-else class="breadcrumb" :aria-label="t('pages.topBar.path')">
        <template
          v-for="(item, i) in displayedCrumbs"
          :key="item.kind === 'page' ? item.node.uuid : 'ellipsis'"
        >
          <span v-if="i > 0" class="breadcrumb__sep" aria-hidden="true">›</span>
          <button
            v-if="item.kind === 'ellipsis' && pageBarTarget"
            type="button"
            class="breadcrumb__parents-btn"
            :aria-label="t('pages.topBar.parents')"
            :aria-expanded="parentsOpen"
            @click="parentsOpen = !parentsOpen"
          >...</button>
          <span v-else-if="item.kind === 'ellipsis'" class="breadcrumb__ellipsis" aria-hidden="true">...</span>
          <div
            v-else-if="props.editable && item.node.uuid === props.uuid"
            class="breadcrumb__crumb is-current is-editable"
            aria-current="page"
          >
            <button
              type="button"
              class="breadcrumb__icon-btn"
              :aria-label="item.node.icon ? t('pages.topBar.changeIcon') : t('pages.topBar.addIcon')"
              @click="toggleIconPicker"
            >
              <span class="breadcrumb__icon">
                <PageIcon :type="item.node.type" :icon="item.node.icon" />
              </span>
            </button>
            <!-- The hidden copy of the text sizes the field to fit it. -->
            <span class="breadcrumb__title-field">
              <span class="breadcrumb__title-sizer" aria-hidden="true">{{ titleDraft || t('common.untitled') }}</span>
              <input
                v-model="titleDraft"
                class="breadcrumb__title-input"
                :placeholder="t('common.untitled')"
                :aria-label="t('pages.topBar.title')"
                spellcheck="false"
                size="1"
                maxlength="60"
                @blur="commitTitle"
                @keydown="onTitleKeydown"
              />
            </span>
          </div>
          <button
            v-else
            type="button"
            class="breadcrumb__crumb"
            :class="{ 'is-current': item.node.uuid === props.uuid }"
            :disabled="item.node.uuid === props.uuid"
            :aria-current="item.node.uuid === props.uuid ? 'page' : undefined"
            @click="openCrumb(item.node.uuid)"
          >
            <span class="breadcrumb__icon">
              <PageIcon :type="item.node.type" :icon="item.node.icon" />
            </span>
            <span class="breadcrumb__label">{{ item.node.title || t('common.untitled') }}</span>
          </button>
        </template>
      </nav>

      <!-- In the bar itself for the same reason as the icon picker. -->
      <nav v-if="parentsOpen" class="top-bar__parents" :aria-label="t('pages.topBar.parents')">
        <button v-for="node in parents" :key="node.uuid" type="button" class="top-bar__parent" @click="openCrumb(node.uuid)">
          <span class="breadcrumb__icon">
            <PageIcon :type="node.type" :icon="node.icon" />
          </span>
          <span class="breadcrumb__label">{{ node.title || t('common.untitled') }}</span>
        </button>
      </nav>

      <!-- "More" menu for the whole page. -->
      <div ref="moreEl" class="top-bar__more-anchor">
        <button
          type="button"
          class="top-bar__more"
          :class="{ 'is-open': moreOpen }"
          :aria-label="t('pages.topBar.more')"
          aria-haspopup="menu"
          :aria-expanded="moreOpen"
          @click="pressMore"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-160q-33 0-56.5-23.5T400-240q0-33 23.5-56.5T480-320q33 0 56.5 23.5T560-240q0 33-23.5 56.5T480-160Zm0-240q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm0-240q-33 0-56.5-23.5T400-720q0-33 23.5-56.5T480-800q33 0 56.5 23.5T560-720q0 33-23.5 56.5T480-640Z"/></svg>
        </button>

        <slot
          v-if="moreOpen"
          name="more-menu"
          :close="() => { moreOpen = false }"
          :open-icon-picker="openIconPicker"
          :has-icon="hasIcon"
          :focus-title="focusTitle"
        />
      </div>

      <div
        v-if="props.editable && showIconPicker"
        class="top-bar__icon-picker"
        :style="{ left: `${iconPickerLeft}px` }"
      >
        <button v-if="filesStore.findPage(props.uuid)?.icon" type="button" class="top-bar__icon-remove" @click="chooseIcon(undefined)">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
          <span>{{ t('pages.topBar.removeEmoji') }}</span>
        </button>
        <EmojiPicker @select="chooseIcon" />
      </div>
    </header>
  </Teleport>
</template>

<style scoped>
  .top-bar {
    position: sticky;
    top: 0;
    /* Above the table-of-contents strip (z-index 20, see EditorTableOfContents):
       the bar's menus live in its stacking context, so the bar sets their layer. */
    z-index: 25;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    padding: 8px 16px;
    background: var(--top-bar-background);
    /* background: transparent; */
    /* background: #00000044; */
  }

  .breadcrumb {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    /* A very deep path scrolls sideways rather than wrapping; scrollbar hidden. */
    overflow-x: auto;
    white-space: nowrap;
    scrollbar-width: none;
  }

  .breadcrumb::-webkit-scrollbar { height: 0; }

  /* "More" (kebab) button, pinned to the right of the bar, and its menu. */
  .top-bar__more-anchor {
    position: relative;
    flex: none;
    display: flex;
    margin-left: 8px;
  }

  .top-bar__more {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--control-text-color);
    cursor: pointer;
    transition-property: background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  /* A finger needs more than the button shows: the height of the bar. */
  @media (pointer: coarse) {
    .top-bar__more::after {
      content: '';
      position: absolute;
      inset: -8px;
    }
  }

  .top-bar__more:hover,
  .top-bar__more.is-open {
    color: var(--top-bar-button-icon-color-open);
    background: var(--control-background-hover);
  }

  .top-bar__more svg {
    width: 18px;
    height: 18px;
    fill: currentColor;
  }

  .breadcrumb__crumb {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 220px;
    padding: 3px 8px;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--top-bar-breadcrumb-text-color);
    font-family: inherit;
    font-size: var(--font-size-sm);
    line-height: 1;
    cursor: pointer;
    transition-property: background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  /* Hover only brightens the text, no background highlight. */
  .breadcrumb__crumb:hover:not(.is-current) {
    color: var(--top-bar-breadcrumb-text-color-hover);
  }

  /* The current page: highlighted and non-interactive. */
  .breadcrumb__crumb.is-current {
    color: var(--top-bar-breadcrumb-text-color-selected);
    font-weight: 600;
    cursor: default;
  }

  .breadcrumb__icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    font-size: var(--font-size-md);
    line-height: 1;
  }

  .breadcrumb__icon svg {
    width: 15px;
    height: 15px;
    fill: currentColor;
  }

  /* The current page's crumb, when its title and icon can be edited. */
  .breadcrumb__crumb.is-editable {
    cursor: default;
  }

  .breadcrumb__crumb.is-editable:hover,
  .breadcrumb__crumb.is-editable:focus-within {
    background: var(--control-background-hover);
  }

  .breadcrumb__icon-btn {
    display: inline-flex;
    flex: none;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .breadcrumb__title-field {
    display: inline-grid;
    min-width: 24px;
    overflow: hidden;
  }

  .breadcrumb__title-sizer,
  .breadcrumb__title-input {
    grid-area: 1 / 1;
    min-width: 0;
    padding: 2px 0;
    font: inherit;
    line-height: 1;
    white-space: pre;
  }

  .breadcrumb__title-sizer {
    visibility: hidden;
  }

  .breadcrumb__title-input {
    width: 100%;
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    cursor: text;
  }

  .breadcrumb__title-input::placeholder {
    color: var(--top-bar-title-input-placeholder-text-color);
  }

  .top-bar__icon-picker {
    position: absolute;
    top: 100%;
    z-index: 1000;
  }

  .top-bar__icon-remove {
    display: flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    margin-bottom: 6px;
    padding: 8px 12px;
    border: var(--icon-remove-button-border);
    border-radius: var(--radius-md);
    background: var(--icon-remove-button-background);
    color: var(--icon-remove-button-icon-color);
    font-family: inherit;
    font-size: var(--font-size-md);
    cursor: pointer;
  }

  .top-bar__icon-remove:hover {
    background: var(--icon-remove-button-background-hover);
    color: var(--icon-remove-button-icon-color-hover);
  }

  .breadcrumb__label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    /* Keep the line-height tight (matching the crumb) so the text baseline stays
       aligned with the icon. overflow: hidden would then crop descenders (the
       tail of "g") at the box edge, so a little symmetric vertical padding gives
       the whole glyph room inside the clip region without shifting the center. */
    line-height: 1;
    padding: 2px 0;
  }

  .breadcrumb__sep {
    flex: none;
    padding: 0 2px;
    color: var(--top-bar-breadcrumb-separator-color);
    font-size: var(--font-size-sm);
    user-select: none;
    padding-bottom: 2px;
  }

  /* The collapsed-middle marker: a plain, non-interactive "..." standing in for
     the hidden crumbs of a deep path. */
  .breadcrumb__ellipsis {
    flex: none;
    padding: 3px 4px;
    color: var(--top-bar-breadcrumb-text-color);
    font-size: var(--font-size-sm);
    line-height: 1;
    user-select: none;
  }

  /* ------------------------------------------------------------------------------------
  In the title bar, on a narrow screen (see TitleBar.vue)
  ------------------------------------------------------------------------------------ */

  /* The title and the menu are laid out by the title bar, with its tabs button (order 1)
     between them. What opens below them is placed in it too. */
  .top-bar.is-in-title-bar {
    display: contents;
  }

  .is-in-title-bar .breadcrumb {
    align-self: stretch;
    overflow: hidden;
  }

  .is-in-title-bar .breadcrumb__crumb {
    min-width: 0;
    max-width: none;
    font-size: var(--font-size-md);
  }

  /* The title bar's text can't be selected, which Safari would take to mean that this
     field can't be typed in. */
  .is-in-title-bar .breadcrumb__title-input {
    user-select: text;
    -webkit-user-select: text;
  }

  /* Gives the picker an edge to shrink to. */
  .is-in-title-bar .top-bar__icon-picker {
    right: 8px;
  }

  .is-in-title-bar .top-bar__more-anchor {
    order: 2;
    margin: 0 8px;
  }

  .breadcrumb__parents-btn {
    flex: none;
    align-self: stretch;
    padding: 0 4px 0 12px;
    border: 0;
    background: transparent;
    color: var(--top-bar-breadcrumb-text-color);
    font: inherit;
    font-size: var(--font-size-md);
    cursor: pointer;
  }

  .top-bar__parents {
    position: absolute;
    top: 100%;
    left: 8px;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    max-width: calc(100% - 16px);
    max-height: 60vh;
    overflow-y: auto;
    padding: var(--menu-padding);
    border-radius: var(--menu-radius);
    background: var(--menu-background);
    box-shadow: var(--menu-shadow);
  }

  .top-bar__parent {
    display: flex;
    align-items: center;
    flex: none;
    gap: 8px;
    height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--menu-item-radius);
    background: transparent;
    color: var(--menu-text-color);
    font: inherit;
    font-size: var(--font-size-md);
    font-weight: var(--menu-item-font-weight);
    text-align: left;
    cursor: pointer;
  }
</style>
