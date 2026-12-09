<script setup lang="ts">
  import { computed, ref, watch } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useRouter } from 'vue-router';
  import { PageIcon, useFilesStore, useRecentsStore, type PageNode, type PageType } from '@/features/pages';
  import { resolveBannerSrc } from '@/features/media';
  import { isMacOS } from '@/shared/platform';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  const filesStore = useFilesStore()
  const { recents } = storeToRefs(useRecentsStore())
  const router = useRouter()

  // The search shortcut as the user presses it on this platform.
  const searchKeys = isMacOS() ? '⌘ K' : 'Ctrl K'

  // -----------------------------------------------------------------------
  // Recent pages ("Jump back in")
  // -----------------------------------------------------------------------
  // Like the sidebar's Recents (RecentPages.vue): resolve each remembered uuid to
  // its live tree node, skip pages that no longer exist, and keep the last 5.
  const RECENTS_SHOWN = 5

  const recentPages = computed(() =>
    recents.value
      .map((uuid) => filesStore.findPage(uuid))
      .filter((node): node is PageNode => node !== null)
      .slice(0, RECENTS_SHOWN),
  )


  // Banner URLs by page uuid, for the recent pages that have one. Resolving a URL
  // is async, so a card shows its icon until its banner URL is ready.
  const bannerSrcs = ref<Record<string, string>>({})

  watch(recentPages, async (pages) => {
    const entries = await Promise.all(
      pages
        .filter((page) => page.banner)
        .map(async (page) => {
          try {
            return [page.uuid, await resolveBannerSrc(page.uuid, page.banner!.file)] as const
          } catch (err) {
            console.error('Failed to resolve banner for', page.uuid, err)
            return [page.uuid, ''] as const
          }
        }),
    )
    bannerSrcs.value = Object.fromEntries(entries)
  }, { immediate: true })

  // -----------------------------------------------------------------------
  // New page / new canvas
  // -----------------------------------------------------------------------
  // Same as the sidebar's "New page" and "New canvas" buttons: add a page at
  // the tree root and open it in the editor.
  async function createPage(type: PageType) {
    const node = await filesStore.addPageAtRoot(type)
    if (node) router.push(`/edit-file/${node.uuid}`)
  }
</script>

<template>
  <main class="home">
    <div class="home__inner">

      <!-- <h1 class="home__title">Good evening</h1> -->
      <!-- <h2 class="home__section-title">Welcome</h2> -->

      <!-- ------------------------------------------------------------------
      New page / new canvas
      ------------------------------------------------------------------- -->

      <section class="home__section">
        <h1 class="home__title">{{ t('home.title') }}</h1>
        <!-- <h2 class="home__section-title">Start with a blank page</h2> -->

        <!-- <p class="home__section-text">
          Everything you make here is saved as files in this workspace folder. Pick where to begin.
        </p> -->
      </section>

      <section class="home__cards">

        <button type="button" class="home-card" @click="createPage('note')">
          <!-- A few lines of "text": a heading and paragraph lines -->
          <span class="home-card__preview home-card__preview--note" aria-hidden="true">
            <span class="home-card__line home-card__line--heading"></span>
            <span class="home-card__line" style="width: 88%"></span>
            <span class="home-card__line" style="width: 76%"></span>
            <span class="home-card__line" style="width: 82%"></span>
            <span class="home-card__line" style="width: 40%"></span>
          </span>

          <span class="home-card__body">
            <span class="home-card__name">
              <svg class="home-card__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M320-240h320v-80H320v80Zm0-160h320v-80H320v80ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM240-800v200-200 640-640Z"/></svg>
              {{ t('home.newPage') }}
            </span>
            <span class="home-card__text">{{ t('home.newPageText') }}</span>
          </span>
        </button>

        <button type="button" class="home-card" @click="createPage('whiteboard')">
          <!-- A small board: two boxes joined by a line and a pen stroke -->
          <span class="home-card__preview home-card__preview--canvas" aria-hidden="true">
            <svg width="200" height="96" viewBox="0 0 200 96">
              <rect x="14" y="14" width="64" height="40" rx="6" fill="none" stroke="var(--home-card-preview-whiteboard-icon-color)" stroke-width="1.6" />
              <rect x="120" y="44" width="64" height="40" rx="6" fill="none" stroke="var(--home-card-preview-note-icon-color)" stroke-width="1.6" />
              <path d="M78 34 C100 34 98 64 120 64" fill="none" stroke="var(--home-card-preview-note-icon-color)" stroke-width="1.6" />
              <path d="M24 80 q10 -10 20 0 t20 0 t20 0" fill="none" stroke="var(--home-card-preview-squiggle-color)" stroke-width="1.6" />
            </svg>
          </span>

          <span class="home-card__body">
            <span class="home-card__name">
              <svg class="home-card__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.48,16.83l8.38-8.38l-1.3-1.3l-8.38,8.38l1.3,1.3ZM5.95,19q-2.5-0.13-3.73-1.05T1,15.28q0-1.63 1.34-2.64t3.71-1.21q0.97-0.07 1.46-0.31Q8,10.88 8,10.45Q8,9.8 7.26,9.48T4.83,9L5,7Q7.58,7.2 8.79,8.04T10,10.45q0,1.32-0.96,2.07q-0.96,0.75-2.84,0.9q-1.6,0.13-2.4,0.59T3,15.28q0,0.87 0.7,1.26T6.05,17l-0.1,2Zm7,0.18L8.83,15.05L18.38,5.5Q18.88,5 19.56,5t1.19,0.5L22.5,7.25Q23,7.75 23,8.44T22.5,9.63l-9.55,9.55ZM8.98,20q-0.42,0.1-0.75-0.23T8,19.02l0.83-3.97l4.13,4.13L8.98,20Z"/></svg>
              {{ t('home.newCanvas') }}
            </span>
            <span class="home-card__text">{{ t('home.newCanvasText') }}</span>
          </span>
        </button>

      </section>

      <!-- ------------------------------------------------------------------
      Recent pages (only when there are any)
      ------------------------------------------------------------------- -->

      <section v-if="recentPages.length" class="home__section">
        <h1 class="home__title">{{ t('home.recentTitle') }}</h1>
        <!-- <h2 class="home__section-title">Jump back in</h2> -->

        <div class="home__cards home__cards--recent">
          <RouterLink
            v-for="page in recentPages"
            :key="page.uuid"
            :to="`/edit-file/${page.uuid}`"
            class="home-card home-card--compact"
          >
            <!-- The banner when the note has one, else the page's icon (on a dot grid
                 for a canvas). -->
            <span v-if="bannerSrcs[page.uuid]" class="home-card__preview" aria-hidden="true">
              <img
                class="home-card__banner"
                :src="bannerSrcs[page.uuid]"
                alt=""
                :style="{ objectPosition: `center ${page.banner?.offsetY ?? 50}%` }"
              />
            </span>
            <span
              v-else
              class="home-card__preview home-card__preview--icon"
              :class="{ 'home-card__preview--canvas': page.type === 'whiteboard' }"
              aria-hidden="true"
            >
              <i class="home-card__glyph">
                <PageIcon :type="page.type" :icon="page.icon" />
              </i>
            </span>

            <span class="home-card__body">
              <span class="home-card__name">{{ page.title || t('common.untitled') }}</span>
            </span>
          </RouterLink>
        </div>
      </section>

      <!-- ------------------------------------------------------------------
      Tips
      ------------------------------------------------------------------- -->

      <section class="home__section">
        <h2 class="home__section-title">{{ t('home.tips.title') }}</h2>

        <ul class="tips">
          <li class="tips__row">
            <kbd class="tips__key">/</kbd>
            <span>{{ t('home.tips.slash') }}</span>
          </li>
          <li class="tips__row">
            <kbd class="tips__key">{{ searchKeys }}</kbd>
            <span>{{ t('home.tips.search') }}</span>
          </li>
          <li class="tips__row">
            <span class="tips__key tips__key--icon">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M480-80q-50 0-85-35t-35-85q0-5 .5-11t1.5-11l-83-47q-16 14-36 21.5t-43 7.5q-50 0-85-35t-35-85q0-50 35-85t85-35q24 0 45 9t38 25l119-60q-3-23 2.5-45t19.5-41l-34-52q-7 2-14.5 3t-15.5 1q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 20-6.5 38.5T456-688l35 52q8-2 15-3t15-1q17 0 32 4t29 12l66-54q-4-10-6-20.5t-2-21.5q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35q-17 0-32-4.5T699-617l-66 55q4 10 6 20.5t2 21.5q0 50-35 85t-85 35q-24 0-45.5-9T437-434l-118 59q2 9 1.5 18t-2.5 18l84 48q16-14 35.5-21.5T480-320q50 0 85 35t35 85q0 50-35 85t-85 35ZM200-320q17 0 28.5-11.5T240-360q0-17-11.5-28.5T200-400q-17 0-28.5 11.5T160-360q0 17 11.5 28.5T200-320Zm160-400q17 0 28.5-11.5T400-760q0-17-11.5-28.5T360-800q-17 0-28.5 11.5T320-760q0 17 11.5 28.5T360-720Zm120 560q17 0 28.5-11.5T520-200q0-17-11.5-28.5T480-240q-17 0-28.5 11.5T440-200q0 17 11.5 28.5T480-160Zm40-320q17 0 28.5-11.5T560-520q0-17-11.5-28.5T520-560q-17 0-28.5 11.5T480-520q0 17 11.5 28.5T520-480Zm240-200q17 0 28.5-11.5T800-720q0-17-11.5-28.5T760-760q-17 0-28.5 11.5T720-720q0 17 11.5 28.5T760-680Z"/></svg>
            </span>
            <i18n-t keypath="home.tips.graph" tag="span">
              <template #graph><RouterLink to="/graph" class="tips__link">{{ t('home.tips.graphLink') }}</RouterLink></template>
            </i18n-t>
          </li>
        </ul>
      </section>

    </div>
  </main>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  /* ------------------------------------------------------------------------------------
  Layout
  ------------------------------------------------------------------------------------ */

  .home {
    width: 100%;
    min-width: 0;      /* VERY important for overflow */

    /* Scroll like the note editor (EditFile.vue): fill the pane when short, grow past
       it when long, and let .main-content (PageWithSidebar.vue) do the scrolling so
       its scrollbar is used. flex-shrink: 0 stops .main-content's flex column from
       squeezing this back to the pane's height. */
    min-height: 100%;
    flex-shrink: 0;

    padding: 50px 3rem 80px;

    /* The editors' page color. The rounded top-left corner comes from .main-content
       (PageWithSidebar.vue), which clips this background to it. */
    background: var(--app-page-background);
    color: var(--app-text-color);
  }

  .home__inner {
    max-width: 760px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 40px;
  }

  .home__title {
    margin: 0;
    font-size: var(--font-size-3xl);
    font-weight: 700;
    color: var(--app-text-color);
    /* color: var() */
  }

  /* ------------------------------------------------------------------------------------
  Sections: a divider line, a title and the section's content
  ------------------------------------------------------------------------------------ */

  .home__section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 24px;
    border-top: var(--page-section-divider-border);
  }

  /* The first section opens the page, so there's nothing above it to divide off. */
  .home__section:first-child {
    border-top: none;
  }

  .home__section-title {
    margin: 0 0 4px;
    font-size: var(--font-size-2xl);
    font-weight: 700;
    color: var(--app-text-color);
  }

  .home__section-text {
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: 400;
    line-height: 1.6;
    color: var(--app-hint-text-color);
  }

  /* ------------------------------------------------------------------------------------
  Cards: the recent pages and the new page / new canvas buttons
  ------------------------------------------------------------------------------------ */

  .home__cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 16px;
  }

  /* Up to 5 small cards in a row. auto-fill (not auto-fit) keeps a card its normal
     size when there are fewer recent pages than fit. */
  .home__cards--recent {
    grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
    gap: 12px;
    /* With the section's 12px gap, 40px below the title: the same space the first
       section leaves above its cards (.home__inner's gap). */
    margin-top: 28px;
  }

  /* Translucent fills so the cards read on every theme's page color. */
  .home-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 0;
    overflow: hidden;

    border: none;
    border-radius: var(--card-radius);
    background: var(--card-background);

    color: inherit;
    font: inherit;
    text-align: left;
    text-decoration: none;
    cursor: pointer;

    /* transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease; */
  }

  .home-card:hover {
    background: var(--card-background-hover);
    border-color: var(--card-border-color-hover);
    transform: translateY(calc(-1 * var(--card-offset-hover)));
    /* box-shadow: var(--menu-shadow, 0 8px 24px rgb(0 0 0 / 40%)); */
  }

  .home-card:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }

  .home-card__preview {
    height: 150px;
    display: flex;
  }

  .home-card__preview--note {
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    padding: 0 32px;
    background: var(--home-card-preview-background);
  }

  .home-card__line {
    display: block;
    height: 7px;
    border-radius: var(--radius-xs);
    background: var(--home-card-preview-line-color);
  }

  .home-card__line--heading {
    width: 46%;
    height: 12px;
    background: var(--home-card-preview-heading-line-color);
  }

  /* The page's icon, centered. */
  .home-card__preview--icon {
    align-items: center;
    justify-content: center;
    background: var(--home-card-preview-background);
  }

  /* Dot grid like an empty board. */
  .home-card__preview--canvas {
    align-items: center;
    justify-content: center;
    background-color: var(--home-card-preview-canvas-background);
    background-image: radial-gradient(var(--home-card-preview-canvas-dot-color) 1px, transparent 1px);
    background-size: 14px 14px;
  }

  .home-card__banner {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  /* The page's emoji, or its type's icon when it has none. */
  .home-card__glyph {
    display: flex;
    font-style: normal;
    font-size: var(--font-size-3xl);
    line-height: 1;
    color: var(--home-card-glyph-color);
  }

  .home-card__glyph :deep(svg) {
    width: 32px;
    height: 32px;
  }

  .home-card__body {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 18px 20px 20px;
  }

  .home-card__name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--font-size-lg);
    font-weight: 700;
    color: var(--card-title-text-color);
  }

  .home-card__icon {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
  }

  .home-card__text {
    font-size: var(--font-size-md);
    line-height: 1.5;
    color: var(--card-text-color);
  }

  /* Small card for the recent pages: shorter preview, smaller title on one line. */
  .home-card--compact .home-card__preview {
    height: 96px;
  }

  .home-card--compact .home-card__body {
    padding: 12px 14px 14px;
  }

  .home-card--compact .home-card__name {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--font-size-md);
  }

  /* ------------------------------------------------------------------------------------
  Tips
  ------------------------------------------------------------------------------------ */

  .tips {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 12px;
    font-size: var(--font-size-md);
    color: var(--app-hint-text-color);
  }

  .tips__row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .tips__key {
    min-width: 56px;
    padding: 4px 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--keyboard-key-background);

    font-family: inherit;
    font-size: var(--font-size-xs);
    text-align: center;
    color: var(--keyboard-key-text-color);
  }

  .tips__key--icon {
    display: flex;
    justify-content: center;
    border: 0;
    background: none;
    color: var(--keyboard-key-icon-color);
  }

  .tips__key--icon svg {
    width: 18px;
    height: 18px;
  }

  .tips__link {
    color: var(--home-tips-link-text-color);
    text-decoration: var(--home-tips-link-text-decoration);
  }

  .tips__link:hover {
    text-decoration: underline;
  }
</style>
