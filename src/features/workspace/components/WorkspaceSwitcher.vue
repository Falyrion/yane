<script setup lang="ts">
  import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useRouter } from 'vue-router';
  import { useRootPathStore } from '@/features/workspace/stores/rootPathStore';
  import { useI18n } from 'vue-i18n';
  import { isTauri } from '@/shared/platform';
  import { showDesktopOnly } from '@/shared/platform/desktopOnly';

  const { t } = useI18n();

  const router = useRouter()

  const rootPathStore = useRootPathStore()
  const { path, workspaces, activeName } = storeToRefs(rootPathStore)

  // The browser build is a demo without a filesystem: no workspace can be added.
  const tauri = isTauri()

  // The rows of the menu and the one marked as open. The browser demo has no saved
  // workspaces, so it lists the demo itself (path '') as the open one.
  const entries = computed(() =>
    tauri ? workspaces.value : [{ path: '', name: activeName.value ?? '' }],
  )
  const activePath = computed(() => (tauri ? path.value : ''))

  // The name on the button, cut to MAX_NAME_LENGTH characters with an ellipsis so a
  // long name can't push the sidebar's other buttons out. Counted in code points, so
  // an emoji or other non-BMP character isn't split in half.
  const MAX_NAME_LENGTH = 10
  const displayName = computed(() => {
    const name = activeName.value ?? t('workspace.switcher.fallbackName')
    const chars = Array.from(name)
    return chars.length > MAX_NAME_LENGTH ? `${chars.slice(0, MAX_NAME_LENGTH).join('').trimEnd()}…` : name
  })

  // Toggle for the workspace menu that pops up above the button.
  const showMenu = ref(false)
  const menuEl = ref<HTMLElement | null>(null)

  function toggleMenu() {
    showMenu.value = !showMenu.value
  }

  // Switch workspaces when a different entry is picked. On a successful switch,
  // open the new workspace's most recent page, or the home route ("/") when it has
  // none, since the previously open note belongs to the old workspace. When the
  // workspace's folder is gone, the welcome page says so
  // (rootPathStore.switchTo names it there). Errors are logged rather than thrown so
  // a failed switch doesn't break the sidebar. Always closes the menu.
  async function selectWorkspace(root: string) {
    showMenu.value = false
    if (root === activePath.value) return
    try {
      await router.push((await rootPathStore.switchTo(root)) ? rootPathStore.startRoute() : '/welcome')
    } catch (err) {
      console.error('[notes root] failed to switch workspace:', err)
    }
  }

  // Take a workspace off the list. Its folder on disk stays as it is. The menu stays
  // open so the row can be seen to go.
  async function removeWorkspace(root: string) {
    try {
      await rootPathStore.remove(root)
    } catch (err) {
      console.error('[notes root] failed to remove workspace:', err)
    }
  }

  // The welcome page creates and opens workspaces. It opens as on the first start:
  // an earlier missing-workspace notice would show its list view instead.
  // The browser demo has one workspace and no file system, so there it only says that
  // this is a desktop app feature.
  function addWorkspace() {
    showMenu.value = false
    if (!tauri) {
      showDesktopOnly()
      return
    }
    rootPathStore.clearMissing()
    router.push('/welcome')
  }

  // Dismiss the menu on an outside click or Escape. The trigger button and the
  // menu both live inside menuEl, so any click within it is "inside".
  function onDocClick(event: MouseEvent) {
    if (!showMenu.value) return
    if (menuEl.value && event.target instanceof Node && menuEl.value.contains(event.target)) return
    showMenu.value = false
  }
  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') showMenu.value = false
  }
  onMounted(() => {
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKeydown)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('click', onDocClick)
    document.removeEventListener('keydown', onKeydown)
  })
</script>

<template>
  <div ref="menuEl" class="workspace-menu">
    <button
      class="workspace-menu__trigger"
      :aria-label="t('workspace.switcher.label')"
      :title="path ?? undefined"
      @click.prevent="toggleMenu"
    >
      <!-- Current workspace's name, shortened (see displayName); falls back to a
           generic label when none is active. -->
      <span class="workspace-menu__trigger-label">{{ displayName }}</span>

      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
        <path d="M480-120 300-300l58-58 122 122 122-122 58 58-180 180ZM358-598l-58-58 180-180 180 180-58 58-122-122-122 122Z"/>
      </svg>
    </button>

    <!-- Pop-up list of every workspace the user has opened. Opens upward from
         the button; the active workspace is marked with a check. -->
    <div v-if="showMenu" class="workspace-menu__popover">
      <!-- One row per workspace: the name switches to it, the ✕ on the right (shown
           on hover) takes it off the list (not for the open one). -->
      <div
        v-for="workspace in entries"
        :key="workspace.path"
        class="workspace-menu__row"
        :class="{ 'workspace-menu__row--active': workspace.path === activePath }"
      >
        <button
          type="button"
          class="workspace-menu__item workspace-menu__select"
          :title="workspace.path || undefined"
          @click="selectWorkspace(workspace.path)"
        >
          <span class="workspace-menu__check">
            <svg v-if="workspace.path === activePath" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/></svg>
          </span>
          <span class="workspace-menu__label">{{ workspace.name }}</span>
        </button>

        <!-- .stop: the row is gone from the menu by the time the click reaches the
             document, which would otherwise read it as an outside click and close. -->
        <button
          v-if="workspace.path !== activePath"
          type="button"
          class="workspace-menu__remove"
          :title="t('workspace.switcher.removeTitle')"
          :aria-label="t('workspace.switcher.removeLabel', { name: workspace.name })"
          @click.stop="removeWorkspace(workspace.path)"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6.4,19L5,17.6L10.6,12L5,6.4L6.4,5L12,10.6L17.6,5L19,6.4L13.4,12L19,17.6L17.6,19L12,13.4L6.4,19Z"/></svg>
        </button>
      </div>

      <p v-if="!entries.length" class="workspace-menu__empty">{{ t('workspace.switcher.empty') }}</p>

      <div class="workspace-menu__divider" role="separator"></div>

      <!-- Opens the welcome page, which creates or opens a workspace. In the browser
           demo it says that this needs the desktop app. -->
      <button
        type="button"
        class="workspace-menu__item"
        :title="t('workspace.switcher.addTitle')"
        @click="addWorkspace"
      >
        <span class="workspace-menu__check">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z"/></svg>
        </span>
        <span class="workspace-menu__label">{{ t('workspace.switcher.add') }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  .workspace-menu {
    /* Anchor for the absolutely-positioned popover; the button fills the row
       (flex: 1). */
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
  }

  /* The name, then the up-and-down arrows at the far end. */
  .workspace-menu__trigger {
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
    flex: 1;
    min-width: 0;
    gap: 8px;
    width: 100%;
    height: 32px;
    padding: 0 6px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--sidebar-workspace-button-text-color);
    font-family: inherit;
    font-size: var(--font-size-sm);
    font-weight: 500;
    text-decoration: none;
    cursor: pointer;
    transition-property: background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .workspace-menu__trigger:hover {
    background: var(--sidebar-item-background-hover);
    color: var(--sidebar-item-text-color-hover);
  }

  /* Long folder names get trimmed instead of pushing the chevron out. min-width: 0
     lets the flex item shrink below its text width. */
  .workspace-menu__trigger-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    text-align: left;
  }

  .workspace-menu__trigger svg {
    flex: none;
    display: block;
    width: 16px;
    height: 16px;
    fill: var(--sidebar-item-icon-color);
  }


  /* Styled like the app's other menus (NoteMenu.vue, FileTreeContextMenu.vue):
     same theme variables, padding, corner rounding and hover animation. */
  .workspace-menu__popover {
    position: absolute;
    /* Open upward: the button sits at the bottom of the sidebar. */
    bottom: calc(100% + 6px);
    left: 0;
    right: 0;
    z-index: 1000;

    display: flex;
    flex-direction: column;
    /* As the other menus: 210px plus the padding (content-box, unlike the rest of
       this file), so 226px in all. Grows past the button to the right when it's
       narrower. */
    box-sizing: content-box;
    min-width: 210px;
    max-height: 320px;
    overflow-y: auto;
    padding: var(--menu-padding);
    border-radius: var(--menu-radius);
    background: var(--menu-background);
    box-shadow: var(--menu-shadow);
    user-select: none;
  }

  .workspace-menu__item {
    display: flex;
    flex: none; /* rows keep their height when the list scrolls */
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
    cursor: pointer;

    /* Ease the hover highlight in/out instead of snapping instantly. */
    transition-property: background-color, color, transform;
    transition-duration: var(--menu-item-transition-duration);
    transition-timing-function: var(--menu-item-transition-timing-function);
  }

  .workspace-menu__item:hover {
    background: var(--menu-item-background-hover);
    color: var(--menu-item-text-color-hover);
    box-shadow: var(--menu-item-shadow-hover);
    transform: translateX(var(--menu-item-offset-hover));
  }

  .workspace-menu__item:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .workspace-menu__item:disabled:hover {
    background: transparent;
    color: var(--menu-text-color);
    box-shadow: none;
    transform: none;
  }

  /* Thin separator above "Add workspace", as between the bubble menu's sections. */
  .workspace-menu__divider {
    flex: none;
    height: 1px;
    margin: 4px 6px;
    background: var(--menu-separator-color);
    opacity: 0.35;
  }

  /* A saved workspace: its name (which switches to it) and the remove button. The
     row takes the hover highlight and slide, so both move together. */
  .workspace-menu__row {
    display: flex;
    flex: none; /* rows keep their height when the list scrolls */
    align-items: center;
    border-radius: var(--menu-item-radius);
    transition-property: background-color, transform;
    transition-duration: var(--menu-item-transition-duration);
    transition-timing-function: var(--menu-item-transition-timing-function);
  }

  .workspace-menu__row:hover {
    background: var(--menu-item-background-hover);
    box-shadow: var(--menu-item-shadow-hover);
    transform: translateX(var(--menu-item-offset-hover));
  }

  /* The name fills the row. The row does the highlight, so the button doesn't. */
  .workspace-menu__select {
    flex: 1;
    min-width: 0;
  }

  .workspace-menu__select:hover {
    background: transparent;
    box-shadow: none;
    transform: none;
  }

  /* Bright text on hover, and for the open workspace besides its check mark. The
     hover color, not the selected one: the row has the hover fill, not the accent. */
  .workspace-menu__row:hover .workspace-menu__select,
  .workspace-menu__row--active .workspace-menu__select {
    color: var(--menu-item-text-color-hover);
  }

  /* Remove button (✕) at the end of the row. Hidden until the row is hovered (or
     the button gets keyboard focus); muted, red on its own hover. */
  .workspace-menu__remove {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin-right: 4px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--menu-icon-color);
    cursor: pointer;
    opacity: 0;
    transition-property: color, opacity;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .workspace-menu__row:hover .workspace-menu__remove,
  .workspace-menu__remove:focus-visible {
    opacity: 1;
  }

  /* No hover to show it on, and it would still take a tap. */
  @media (hover: none) {
    .workspace-menu__remove {
      opacity: 1;
    }
  }

  .workspace-menu__remove:hover {
    color: var(--menu-item-danger-text-color);
  }

  .workspace-menu__remove svg {
    display: block;
    width: 18px;
    height: 18px;
  }

  .workspace-menu__check {
    display: inline-flex;
    flex: none;
    width: 18px;
    height: 18px;
    color: var(--menu-icon-color); /* muted; brightens with the row on hover */
    transition-property: color; /* fade in step with the row's label */
    transition-duration: var(--menu-item-transition-duration);
    transition-timing-function: var(--menu-item-transition-timing-function);
  }

  .workspace-menu__item:hover .workspace-menu__check,
  .workspace-menu__row:hover .workspace-menu__check,
  .workspace-menu__row--active .workspace-menu__check {
    color: inherit;
  }

  .workspace-menu__check svg {
    display: block;
    width: 18px;
    height: 18px;
    fill: currentColor;
  }

  /* Trim overlong workspace names rather than widening the popover. */
  .workspace-menu__label {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .workspace-menu__empty {
    margin: 0;
    padding: 8px 10px;
    color: var(--menu-text-color);
    font-size: var(--font-size-md);
  }
</style>
