<!--
Standalone, presentational special-character picker. It loads the custom
character set (data/characters.json) and lets the user search / browse, and
emits the chosen glyph:

    <SpecialCharacterPicker @select="insert($event)" />

  select(char: string) -> a character was picked

Structurally identical to EmojiPicker; the only differences are the data source
(a local JSON you edit) and category tabs that are generated from your groups.
-->

<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { useSpecialCharacterData } from '../composables/useSpecialCharacterData'
import type { SpecialCharacter, SpecialCharacterGroup } from '../model/types'
import { useI18n } from 'vue-i18n'

const { t, te } = useI18n()

// A group's name in the app's language; the one in characters.json for a group
// added there without a translation.
function groupName(group: SpecialCharacterGroup): string {
  const key = `shared.specialPicker.groups.${group.id}`
  return te(key, 'en') ? t(key) : group.name
}

const emit = defineEmits<{
  select: [char: string]
  ready: []  // dataset finished loading and the grid is rendered
}>()

const { loaded, groups, ensureLoaded, search } = useSpecialCharacterData()

// The search input, focused on open so the user can type straight away.
const searchInput = ref<HTMLInputElement | null>(null)

onMounted(() => {
  // Load the character set the first time a picker mounts (shared/cached across mounts).
  ensureLoaded()

  // Focus the search box every time the picker opens. Deferred with nextTick so it
  // runs after any focus the host grabs right after mounting the picker (e.g. the
  // slash menu refocuses the editor immediately after opening the picker, and a
  // synchronous focus here would be stolen back).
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
function setSection(index: number, el: unknown) {
  if (el) sections.set(index, el as HTMLElement)
  else sections.delete(index)
}
function jumpTo(index: number) {
  sections.get(index)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function choose(character: SpecialCharacter) {
  emit('select', character.char)
}
</script>

<template>
  <div class="special-picker">

    <!-- Search -->
    <div class="special-picker__top">
      <input
        ref="searchInput"
        v-model="query"
        type="text"
        class="special-picker__search"
        :placeholder="t('shared.specialPicker.search')"
        autocomplete="off"
        spellcheck="false"
      />
    </div>

    <!-- -----------------------------------------------------------------------------
    Category tabs (browse mode only), one per group, generated from the JSON
    ------------------------------------------------------------------------------ -->

    <div v-if="loaded && !searching && groups.length > 1" class="special-picker__tabs">
      <!-- <button
        v-for="(group, index) in groups"
        :key="group.name"
        type="button"
        class="special-picker__tab"
        :title="group.name"
        @click="jumpTo(index)"
      >{{ group.characters[0]?.char }}</button> -->

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.latin')" @click="jumpTo(0)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="m40-200 210-560h100l210 560h-96l-51-143H187l-51 143H40Zm176-224h168l-82-232h-4l-82 232Zm504 104v-120H600v-80h120v-120h80v120h120v80H800v120h-80Z"/></svg>
      </button>

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.punctuation')" @click="jumpTo(1)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M424-320q0-81 14.5-116.5T500-514q41-36 62.5-62.5T584-637q0-41-27.5-68T480-732q-51 0-77.5 31T365-638l-103-44q21-64 77-111t141-47q105 0 161.5 58.5T698-641q0 50-21.5 85.5T609-475q-49 47-59.5 71.5T539-320H424Zm56 240q-33 0-56.5-23.5T400-160q0-33 23.5-56.5T480-240q33 0 56.5 23.5T560-160q0 33-23.5 56.5T480-80Z"/></svg>
      </button>

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.currency')" @click="jumpTo(2)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M600-120q-118 0-210-67T260-360H120v-80h122q-2-11-2-20v-40q0-9 2-20H120v-80h140q38-106 130-173t210-67q69 0 130.5 24T840-748l-70 70q-35-29-78.5-45.5T600-740q-75 0-136.5 38.5T370-600h230v80H344q-2 11-3 20t-1 20q0 11 1 20t3 20h256v80H370q32 63 93.5 101.5T600-220q48 0 92.5-16.5T770-282l70 70q-48 44-109.5 68T600-120Z"/></svg>
      </button>

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.math')" @click="jumpTo(3)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M400-240v-80h62l105-120-105-120h-66l-64 344q-8 45-37 70.5T221-120q-45 0-73-24t-28-64q0-32 17-51.5t43-19.5q25 0 42.5 17t17.5 41q0 5-.5 9t-1.5 9q5-1 8.5-5.5T252-221l62-339H200v-80h129l21-114q7-38 37.5-62t72.5-24q44 0 72 26t28 65q0 30-17 49.5T500-680q-25 0-42.5-17T440-739q0-5 .5-9t1.5-9q-6 2-9 6t-5 12l-17 99h189v80h-32l52 59 52-59h-32v-80h200v80h-62L673-440l105 120h62v80H640v-80h32l-52-60-52 60h32v80H400Z"/></svg>
      </button>

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.roman')" @click="jumpTo(4)">
        <!-- <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-160q-85 0-142.5-57.5T0-360q0-85 58.5-142.5T200-560q77 0 129.5 46T396-400h26l-72-200h-70v-80h200v80h-44l14 40h192l-58-160H480v-80h104q26 0 46.5 14t29.5 38l68 186h32q83 0 141.5 58.5T960-362q0 84-58 143t-142 59q-72 0-126.5-45T564-320H396q-14 69-68 114.5T200-160Zm0-80q41 0 70.5-22.5T312-320H200v-80h112q-12-36-41.5-58T200-480q-51 0-85.5 34.5T80-360q0 50 34.5 85t85.5 35Zm308-160h56q5-23 13.5-43t22.5-37H478l30 80Zm252 160q51 0 85.5-35t34.5-85q0-51-34.5-85.5T760-480h-4l40 106-76 28-38-106q-20 17-31 40t-11 52q0 50 34.5 85t85.5 35ZM196-360Zm564 0Z"/></svg> -->
        Ⅵ
      </button>

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.symbols')" @click="jumpTo(5)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M400-320h160q17 0 28.5-11.5T600-360v-80h-80v40h-80v-160h80v40h80v-80q0-17-11.5-28.5T560-640H400q-17 0-28.5 11.5T360-600v240q0 17 11.5 28.5T400-320Zm80 240q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></svg>
      </button>

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.arrows')" @click="jumpTo(6)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M647-440H160v-80h487L423-744l57-56 320 320-320 320-57-56 224-224Z"/></svg>
      </button>

      <button type="button" class="special-picker__tab" :title="t('shared.specialPicker.tabs.boxDrawing')" @click="jumpTo(7)">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Z"/></svg>
      </button>

    </div>

    <!-- -----------------------------------------------------------------------------
    Body
    ------------------------------------------------------------------------------ -->

    <div class="special-picker__body">

      <p v-if="!loaded" class="special-picker__status">
        {{ t('common.loading') }}
      </p>

      <!-- Search results: a single flat grid -->
      <template v-else-if="searching">
        <p v-if="!results.length" class="special-picker__status">{{ t('shared.specialPicker.noResults') }}</p>
        <div v-else class="special-picker__grid">
          <button
            v-for="c in results"
            :key="c.char"
            type="button"
            class="special-picker__char"
            :title="c.label"
            @click="choose(c)"
          >{{ c.char }}</button>
        </div>
      </template>

      <!-- Browse: one titled section per group -->
      <template v-else>
        <section
          v-for="(group, index) in groups"
          :key="group.name"
          :ref="(el) => setSection(index, el)"
          class="special-picker__section"
        >
          <h4 class="special-picker__heading">{{ groupName(group) }}</h4>
          <div class="special-picker__grid">
            <button
              v-for="c in group.characters"
              :key="c.char"
              type="button"
              class="special-picker__char"
              :title="c.label"
              @click="choose(c)"
            >{{ c.char }}</button>
          </div>
        </section>
      </template>
    </div>

  </div>
</template>

<style scoped>
.special-picker {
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

.special-picker__top {
  flex: none;
  display: flex;
  margin-bottom: 10px;
  padding: 0 2px;
}

.special-picker__search {
  flex: 1;

  padding: 10px 15px; /* Inner padding between text and border */

  background: var(--picker-search-background);
  border: 1px solid var(--picker-search-border-color);
  border-radius: var(--radius-md);

  color: var(--picker-search-text-color);
  font-size: var(--font-size-md);
  outline: none;
}

/* ------------------------------------------------------------------------------------
Category tabs
------------------------------------------------------------------------------------ */

.special-picker__tabs {
  flex: none;
  display: flex;
  margin-bottom: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--picker-tabs-border-color);
}

.special-picker__tab {
  flex: 1;
  padding: 4px 0;
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  font-size: var(--font-size-xl);
  line-height: 1;
  cursor: pointer;
  opacity: 0.8;
  color: var(--picker-tab-text-color);
}
.special-picker__tab:hover {
  background: var(--picker-tab-background-hover);
  opacity: 1;
  color: var(--picker-tab-text-color-hover);
}

/* ------------------------------------------------------------------------------------
Character grid
------------------------------------------------------------------------------------ */

.special-picker__body {
  flex: 0 1 auto; /* lower where its host has less room */
  min-height: 0;
  max-height: 288px;
  overflow-y: auto;
}

.special-picker__status {
  margin: 0;
  padding: 16px 4px;
  color: var(--picker-status-text-color);
  text-align: center;
}

.special-picker__heading {
  position: sticky;
  top: 0;
  margin: 0;
  padding: 6px 4px;

  background: var(--picker-group-label-background); /* cover characters scrolling underneath */
  color: var(--picker-group-label-text-color);
  font-size: 0.75rem;
  font-weight: bold;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.special-picker__grid {
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr));
  gap: 2px;
  padding: 2px 0;
}

/* ------------------------------------------------------------------------------------
Single character button
------------------------------------------------------------------------------------ */

.special-picker__char {
  aspect-ratio: 1;
  min-width: 0;      /* allow the cell to shrink to the track */
  overflow: hidden;  /* clip any glyph still wider than its (now fixed) cell */
  display: flex;
  align-items: center;
  justify-content: center;

  border: none;
  border-radius: var(--radius-sm);
  background: none;

  color: var(--popover-text-color);
  font-size: var(--font-size-2xl);
  line-height: 1;
  cursor: pointer;
}
.special-picker__char:hover { background: var(--picker-item-background-hover); }

/* Scrollbar (matches the slash-menu / emoji-picker treatment) */
.special-picker__body::-webkit-scrollbar { width: 8px; }
.special-picker__body::-webkit-scrollbar-track { background: transparent; }
.special-picker__body::-webkit-scrollbar-thumb { background: var(--picker-scrollbar-thumb-background); border-radius: var(--radius-xs); }
</style>
