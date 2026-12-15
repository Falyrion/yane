<!--
A titled section of the sidebar that lists pages as links, hidden while there are
none. Clicking the title shows or hides the rows. The more-actions button of a row,
or a right-click on it, opens the file tree's menu for its page. RecentPages and
FavouritePages each pass in their own list.
-->

<script setup lang="ts">
  import PageIcon from '@/features/pages/components/PageIcon.vue';
  import { useFileTreeContextMenu, type MenuList } from '@/features/pages/composables/useFileTreeContextMenu';
  import type { PageNode } from '@/features/pages/model/types';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();
  const menu = useFileTreeContextMenu()

  // The collapsed state is owned by the Sidebar (it saves it in settings.json), so
  // the title only asks for the change.
  defineProps<{ title: string; list: MenuList; pages: PageNode[]; sectionCollapsed: boolean }>()
  const emit = defineEmits<{ 'toggle-section': [] }>()
</script>

<template>
  <div v-if="pages.length">

    <!-- Section title: click to show or hide the rows. The chevron points down
         when expanded and right when collapsed, as in the file tree. -->
    <p
      class="page-list__title"
      role="button"
      tabindex="0"
      :aria-expanded="!sectionCollapsed"
      @click="emit('toggle-section')"
      @keydown.enter.prevent="emit('toggle-section')"
      @keydown.space.prevent="emit('toggle-section')"
    >
      {{ title }}
      <svg v-if="!sectionCollapsed" class="page-list__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></svg>
      <svg v-else class="page-list__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
    </p>

    <!-- The pages. Each row opens its page; the
        glyph is the page's emoji icon or the default icon for its type. -->
    <template v-if="!sectionCollapsed">
      <RouterLink
        v-for="page in pages"
        :key="page.uuid"
        :to="`/edit-file/${page.uuid}`"
        class="page-list__row"
        :class="{ 'is-menu-open': menu.isOpenFor(page, list) }"
        @contextmenu="menu.openAt($event, page, list)"
      >
        <i class="page-list__glyph">
          <PageIcon :type="page.type" :icon="page.icon" />
        </i>
        <span class="page-list__label">{{ page.title || t('common.untitled') }}</span>

        <!-- More-actions button: appears on hover, pinned right. Inside the link, so
             it stops the click from opening the page. -->
        <span class="page-list__actions" role="button" @click.stop.prevent="menu.open($event, page, list)">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M240-400q-33 0-56.5-23.5T160-480q0-33 23.5-56.5T240-560q33 0 56.5 23.5T320-480q0 33-23.5 56.5T240-400Zm240 0q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm240 0q-33 0-56.5-23.5T640-480q0-33 23.5-56.5T720-560q33 0 56.5 23.5T800-480q0 33-23.5 56.5T720-400Z"/></svg>
        </span>
      </RouterLink>
    </template>

  </div>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  /* Matches .file-tree-header__title ("All pages") so the section labels are
     consistent: 12px semibold in a 28px line, 18px below what is above. */
  .page-list__title {
    width: fit-content;
    height: 28px;
    margin: 18px 0 0;
    padding-left: 8px;
    color: var(--sidebar-section-label-text-color);
    font-size: var(--font-size-xs);
    font-weight: 600;
    letter-spacing: 0.01em;
    /* Clickable: toggles the rows below. Flex lines the chevron up with the text. */
    display: flex;
    align-items: center;
    gap: 2px;
    cursor: pointer;
    user-select: none;
  }

  /* Section toggle chevron, after the label in its own color. */
  .page-list__chevron {
    flex: none;
    width: 14px;
    height: 14px;
    fill: currentColor;
  }

  /* Shares the file-tree row geometry so the whole sidebar reads as one list:
     30px rows 1px apart, icon at 8px, label 8px after it. */
  .page-list__row {
    position: relative; /* positioning context for the hover actions button */
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 34px;
    margin-top: 1px;
    padding: 0 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--sidebar-item-text-color);
    font-size: var(--font-size-md);
    font-weight: 500;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
    transition-property: background-color, color, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .page-list__row:hover {
    background: var(--sidebar-item-background-hover);
    color: var(--sidebar-item-text-color-hover);
    transform: translateX(var(--sidebar-item-offset-hover));
  }

  .page-list__label {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* Room for the actions button, so the label ends in an ellipsis instead of sliding
     under it (as in the file tree). */
  .page-list__row:hover .page-list__label,
  .page-list__row.is-menu-open .page-list__label {
    margin-right: 22px;
  }

  /* More-actions button, as in the file tree (.file-tree__actions). */
  .page-list__actions {
    position: absolute;
    top: 50%;
    right: 4px;
    transform: translateY(-50%);
    display: none; /* revealed on row hover */
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-xs);
    cursor: pointer;
  }

  .page-list__row:hover .page-list__actions,
  .page-list__row.is-menu-open .page-list__actions {
    display: inline-flex;
  }

  .page-list__actions svg {
    display: block;
    width: 18px;
    height: 18px;
    fill: var(--sidebar-item-icon-color-hover);
  }

  /* Leading glyph: Holds either the page's emoji or the fallback doc SVG. */
  .page-list__glyph {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    font-style: normal;
    font-size: var(--font-size-md);   /* emoji size */
    line-height: 1;
  }

  .page-list__glyph svg {
    width: 18px;
    height: 18px;
    fill: var(--sidebar-item-icon-color);
    transition: fill var(--transition-duration) var(--transition-timing-function);
  }

  .page-list__row:hover .page-list__glyph svg {
    fill: var(--sidebar-item-icon-color-hover);
  }

  /* Touch screens: there is no hover to show the actions on, so they always show. Larger,
     for fingers. */
  @media (hover: none) {
    .page-list__row {
      height: 44px;
    }

    .page-list__row .page-list__label,
    .page-list__row:hover .page-list__label,
    .page-list__row.is-menu-open .page-list__label {
      margin-right: 44px;
    }

    .page-list__actions {
      display: inline-flex;
      right: 0;
      width: 44px;
      height: 100%;
      padding: 0;
      box-sizing: border-box;
    }

    .page-list__actions svg {
      fill: var(--sidebar-item-icon-color);
    }
  }
</style>
