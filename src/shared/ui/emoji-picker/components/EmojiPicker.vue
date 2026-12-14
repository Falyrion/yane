<!--
Standalone, presentational emoji picker. It loads the emoji dataset and
lets the user search / browse, and emits the chosen glyph:

    <EmojiPicker @select="node.icon = $event" />

  select(emoji: string) -> a glyph was picked
-->

<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { useEmojiData } from '../composables/useEmojiData'
import type { Emoji } from '../model/types'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const emit = defineEmits<{
  select: [emoji: string]
  ready: []  // dataset finished loading and the grid is rendered
}>()

const { loaded, groups, ensureLoaded, search } = useEmojiData()

// The search input, focused on open so the user can type straight away.
const searchInput = ref<HTMLInputElement | null>(null)

onMounted(() => {
  // Load the dataset the first time a picker mounts (shared/cached across mounts).
  ensureLoaded()

  // Focus the search box every time the picker opens. Deferred with nextTick so it
  // runs after any focus the host grabs right after mounting the emoji picker 
  // (e.g. the slash menu refocuses the editor immediately after opening the 
  // picker, and a synchronous focus here would be stolen back).
  nextTick(() => searchInput.value?.focus())
})

// Signal consumers once the dataset is ready. The picker's height jumps from the
// small "Loading" state to the full grid, so a floating host needs to re-measure
// or re-position. `flush: 'post'` fires the emit AFTER the grid has been rendered,
// so a host that measures our height sees the final size, not the loading box.
// `immediate` covers the case where the data was already cached.
watch(loaded, (isLoaded) => { if (isLoaded) emit('ready') }, { immediate: true, flush: 'post' })

const query = ref('')
const searching = computed(() => query.value.trim().length > 0)
const results = computed(() => search(query.value))

// Group section elements, for the category tab bar to scroll-jump to.
const sections = new Map<number, HTMLElement>()
function setSection(key: number, el: unknown) {
  if (el) sections.set(key, el as HTMLElement)
  else sections.delete(key)
}
function jumpTo(key: number) {
  sections.get(key)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function choose(emoji: Emoji) {
  emit('select', emoji.emoji)
}
</script>

<template>
  <div class="emoji-picker">

    <!-- Search + remove-icon -->
    <div class="emoji-picker__top">
      <input
        ref="searchInput"
        v-model="query"
        type="text"
        class="emoji-picker__search"
        :placeholder="t('shared.emojiPicker.search')"
        autocomplete="off"
        spellcheck="false"
      />
    </div>

    <!-- -----------------------------------------------------------------------------
    Category tabs (browse mode only)
    ------------------------------------------------------------------------------ -->

    <div v-if="loaded && !searching" class="emoji-picker__tabs">
      <!-- <button
        v-for="group in groups"
        :key="group.key"
        type="button"
        class="emoji-picker__tab"
        :title="group.name"
        @click="jumpTo(group.key)"
      >{{ group.emojis[0]?.emoji }}</button> -->

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.emotions')" @click="jumpTo(0)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M620-520q25 0 42.5-17.5T680-580q0-25-17.5-42.5T620-640q-25 0-42.5 17.5T560-580q0 25 17.5 42.5T620-520Zm-280 0q25 0 42.5-17.5T400-580q0-25-17.5-42.5T340-640q-25 0-42.5 17.5T280-580q0 25 17.5 42.5T340-520Zm263.5 221.5Q659-337 684-400H276q25 63 80.5 101.5T480-260q68 0 123.5-38.5ZM324-111.5Q251-143 197-197t-85.5-127Q80-397 80-480t31.5-156Q143-709 197-763t127-85.5Q397-880 480-880t156 31.5Q709-817 763-763t85.5 127Q880-563 880-480t-31.5 156Q817-251 763-197t-127 85.5Q563-80 480-80t-156-31.5ZM480-480Zm227 227q93-93 93-227t-93-227q-93-93-227-93t-227 93q-93 93-93 227t93 227q93 93 227 93t227-93Z"/></svg>
      </button>

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.people')" @click="jumpTo(1)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M720-120H280v-520l280-280 50 50q7 7 11.5 19t4.5 23v14l-44 174h258q32 0 56 24t24 56v80q0 7-2 15t-4 15L794-168q-9 20-30 34t-44 14Zm-360-80h360l120-280v-80H480l54-220-174 174v406Zm0-406v406-406Zm-80-34v80H160v360h120v80H80v-520h200Z"/></svg>
      </button>

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.nature')" @click="jumpTo(3)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M440-120v-319q-64 0-123-24.5T213-533q-45-45-69-104t-24-123v-80h80q63 0 122 24.5T426-746q31 31 51.5 68t31.5 79q5-7 11-13.5t13-13.5q45-45 104-69.5T760-720h80v80q0 64-24.5 123T746-413q-45 45-103.5 69T520-320v200h-80Zm0-400q0-48-18.5-91.5T369-689q-34-34-77.5-52.5T200-760q0 48 18 92t52 78q34 34 78 52t92 18Zm80 120q48 0 91.5-18t77.5-52q34-34 52.5-78t18.5-92q-48 0-92 18.5T590-569q-34 34-52 77.5T520-400Zm0 0Zm-80-120Z"/></svg>
      </button>

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.food')" @click="jumpTo(4)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M533-440q-32-45-84.5-62.5T340-520q-56 0-108.5 17.5T147-440h386ZM40-360q0-109 91-174.5T340-600q118 0 209 65.5T640-360H40Zm0 160v-80h600v80H40ZM720-40v-80h56l56-560H450l-10-80h200v-160h80v160h200L854-98q-3 25-22 41.5T788-40h-68Zm0-80h56-56ZM80-40q-17 0-28.5-11.5T40-80v-40h600v40q0 17-11.5 28.5T600-40H80Zm260-400Z"/></svg>
      </button>

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.travel')" @click="jumpTo(5)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-160q-85 0-142.5-57.5T0-360q0-85 58.5-142.5T200-560q77 0 129.5 46T396-400h26l-72-200h-70v-80h200v80h-44l14 40h192l-58-160H480v-80h104q26 0 46.5 14t29.5 38l68 186h32q83 0 141.5 58.5T960-362q0 84-58 143t-142 59q-72 0-126.5-45T564-320H396q-14 69-68 114.5T200-160Zm0-80q41 0 70.5-22.5T312-320H200v-80h112q-12-36-41.5-58T200-480q-51 0-85.5 34.5T80-360q0 50 34.5 85t85.5 35Zm308-160h56q5-23 13.5-43t22.5-37H478l30 80Zm252 160q51 0 85.5-35t34.5-85q0-51-34.5-85.5T760-480h-4l40 106-76 28-38-106q-20 17-31 40t-11 52q0 50 34.5 85t85.5 35ZM196-360Zm564 0Z"/></svg>
      </button>

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.activities')" @click="jumpTo(6)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M162-520h114q-6-38-23-71t-43-59q-18 29-30.5 61.5T162-520Zm522 0h114q-5-36-17.5-68.5T750-650q-26 26-43 59t-23 71ZM210-310q26-26 43-59t23-71H162q5 36 17.5 68.5T210-310Zm540 0q18-29 30.5-61.5T798-440H684q6 38 23 71t43 59ZM358-520h82v-278q-53 8-98.5 29.5T260-712q39 38 64.5 86.5T358-520Zm162 0h82q8-57 33.5-105.5T700-712q-36-35-81.5-56.5T520-798v278Zm-80 358v-278h-82q-8 57-33.5 105.5T260-248q36 35 81.5 56.5T440-162Zm80 0q53-8 98.5-29.5T700-248q-39-38-64.5-86.5T602-440h-82v278Zm-40-318Zm0 400q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></svg>
      </button>

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.objects')" @click="jumpTo(7)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M520-120v-80h320v80H520ZM221-600h139v-160h-69l-70 160Zm419 360v-400q0-17-11.5-28.5T600-680H440v120q0 17-11.5 28.5T400-520H160q-22 0-34-18t-3-38l95-216q10-22 29.5-35t43.5-13h69q33 0 56.5 23.5T440-760h160q50 0 85 35t35 85v400h-80ZM221-600h139-139Z"/></svg>
      </button>

      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.symbols')" @click="jumpTo(8)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="m480-120-58-52q-101-91-167-157T150-447.5Q111-500 95.5-544T80-634q0-94 63-157t157-63q52 0 99 22t81 62q34-40 81-62t99-22q94 0 157 63t63 157q0 46-15.5 90T810-447.5Q771-395 705-329T538-172l-58 52Zm0-108q96-86 158-147.5t98-107q36-45.5 50-81t14-70.5q0-60-40-100t-100-40q-47 0-87 26.5T518-680h-76q-15-41-55-67.5T300-774q-60 0-100 40t-40 100q0 35 14 70.5t50 81q36 45.5 98 107T480-228Zm0-273Z"/></svg>
      </button>
      
      <button type="button" class="emoji-picker__tab" :title="t('shared.emojiPicker.tabs.flags')" @click="jumpTo(9)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120v-680h360l16 80h224v400H520l-16-80H280v280h-80Zm300-440Zm86 160h134v-240H510l-16-80H280v240h290l16 80Z"/></svg>
      </button>

    </div>

    <!-- -----------------------------------------------------------------------------
    Body
    ------------------------------------------------------------------------------ -->

    <div class="emoji-picker__body">
      
      <p v-if="!loaded" class="emoji-picker__status">
        {{ t('common.loading') }}
      </p>

      <!-- Search results: a single flat grid -->
      <template v-else-if="searching">
        <p v-if="!results.length" class="emoji-picker__status">{{ t('shared.emojiPicker.noResults') }}</p>
        <div v-else class="emoji-picker__grid">
          <button
            v-for="e in results"
            :key="e.emoji"
            type="button"
            class="emoji-picker__emoji"
            :title="e.label"
            @click="choose(e)"
          >{{ e.emoji }}</button>
        </div>
      </template>

      <!-- Browse: one titled section per group -->
      <template v-else>
        <section
          v-for="group in groups"
          :key="group.key"
          :ref="(el) => setSection(group.key, el)"
          class="emoji-picker__section"
        >
          <h4 class="emoji-picker__heading">{{ group.name }}</h4>
          <div class="emoji-picker__grid">
            <button
              v-for="e in group.emojis"
              :key="e.emoji"
              type="button"
              class="emoji-picker__emoji"
              :title="e.label"
              @click="choose(e)"
            >{{ e.emoji }}</button>
          </div>
        </section>
      </template>
    </div>

  </div>
</template>

<style scoped>
.emoji-picker {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 400px;
  max-width: 100%;

  background: var(--popover-background);
  border: var(--popover-border);
  border-radius: var(--popover-radius);
  padding: 8px;

  color: var(--popover-text-color);
  font-size: var(--font-size-md);
}

/* ------------------------------------------------------------------------------------
Search
------------------------------------------------------------------------------------ */

.emoji-picker__top {
  flex: none;
  display: flex;
  margin-bottom: 10px;
  padding: 0 2px;
}

.emoji-picker__search {
  flex: 1;

  padding: 10px 15px; /* Inner padding between text and border */

  background: var(--picker-search-background);
  border: 1px solid var(--picker-search-border-color);
  border-radius: var(--radius-md);

  color: var(--picker-search-text-color);
  font-size: var(--font-size-md);
  outline: none;
}

/* .emoji-picker__search::placeholder {
  color: var(--picker-search-placeholder-text-color); 
}

.emoji-picker__search:focus {
  border-color: var(--picker-search-border-color-focus); 
} */

/* ------------------------------------------------------------------------------------
Category tabs
------------------------------------------------------------------------------------ */

.emoji-picker__tabs {
  flex: none;
  display: flex;
  /* gap: 2px; */
  margin-bottom: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--picker-tabs-border-color);
}

.emoji-picker__tab {
  flex: 1;
  padding: 4px 0;
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  font-size: var(--font-size-lg);
  line-height: 1;
  cursor: pointer;
  filter: grayscale(0.4);
  opacity: 0.8;
  color: var(--picker-tab-text-color);
}
.emoji-picker__tab:hover { 
  background: var(--picker-tab-background-hover); 
  opacity: 1; 
  filter: none; 
  color: var(--picker-tab-text-color-hover);
}

/* ------------------------------------------------------------------------------------
Emoji grid
------------------------------------------------------------------------------------ */

.emoji-picker__body {
  flex: 0 1 auto; /* lower where its host has less room */
  min-height: 0;
  max-height: 288px;
  overflow-y: auto;
}

.emoji-picker__status {
  margin: 0;
  padding: 16px 4px;
  color: var(--picker-status-text-color);
  text-align: center;
}

.emoji-picker__heading {
  position: sticky;
  top: 0;
  margin: 0;
  padding: 6px 4px;

  background: var(--picker-group-label-background); /* cover emoji scrolling underneath */
  color: var(--picker-group-label-text-color);
  font-size: 0.75rem;
  font-weight: bold;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.emoji-picker__grid {
  display: grid;
  /* minmax(0, 1fr) (not plain 1fr) so wide multi-person/ZWJ glyphs (families,
     "holding hands" in People & Body) can't stretch their track to their own
     width and blow the grid out past the panel. Every category gets identical
     columns and there's no horizontal overflow. */
  grid-template-columns: repeat(9, minmax(0, 1fr));
  gap: 2px;
  padding: 2px 0;
}

/* ------------------------------------------------------------------------------------
Single emoji button
------------------------------------------------------------------------------------ */

.emoji-picker__emoji {
  aspect-ratio: 1;
  min-width: 0;      /* allow the cell to shrink to the track */
  overflow: hidden;  /* clip any glyph still wider than its (now fixed) cell */
  display: flex;
  align-items: center;
  justify-content: center;

  border: none;
  border-radius: var(--radius-sm);
  background: none;

  font-size: var(--font-size-3xl);
  line-height: 1;
  cursor: pointer;
}
.emoji-picker__emoji:hover { background: var(--picker-item-background-hover); }

/* Scrollbar (matches the slash-menu treatment) */
.emoji-picker__body::-webkit-scrollbar { width: 8px; }
.emoji-picker__body::-webkit-scrollbar-track { background: transparent; }
.emoji-picker__body::-webkit-scrollbar-thumb { background: var(--picker-scrollbar-thumb-background); border-radius: var(--radius-xs); }
</style>
