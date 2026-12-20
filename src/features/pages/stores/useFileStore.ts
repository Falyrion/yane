// ------------------------------------------------------------------------------
// Holds the note page tree parsed from index.json, shared between the app-start
// loader (App.vue) and the sidebar that displays it.
//
// Every node is a page (no folder type): it has a notes/<uuid>/ folder and may
// nest other pages under `children`. The tree in index.json is the single
// source of truth for *structure* (containment + order); page-reference blocks
// are a separate, non-owning link layer handled elsewhere.
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { computed, ref, toRaw } from 'vue'
import { readIndex, writeIndex, createPageOnDisk, writePageMeta, removePageFromDisk } from '@/features/pages/persistence'
import { INITIAL_CONTENT, META_VERSION, createMeta, type PageMeta } from '@/features/pages/model/pageFile'
import type { PageBanner, PageNode, PageType } from '../model/types'
import type { DropPosition } from '../composables/useFileTreeDrag'
import { useFileTreeCollapse } from '../composables/useFileTreeCollapse'
import { useFavouritesStore } from './useFavouritesStore'
import { useLinksStore } from './useLinksStore'


// ----------------------------------------------------------------------------------
// Helper functions
// ----------------------------------------------------------------------------------

// Every page by uuid, plus the uuid of its parent page (null at the tree root).
interface TreeIndex {
  nodes: Map<string, PageNode>
  parents: Map<string, string | null>
}

function buildTreeIndex(pages: PageNode[]): TreeIndex {
  const nodes = new Map<string, PageNode>()
  const parents = new Map<string, string | null>()
  const walk = (list: PageNode[], parent: string | null) => {
    for (const node of list) {
      nodes.set(node.uuid, node)
      parents.set(node.uuid, parent)
      if (node.children) walk(node.children, node.uuid)
    }
  }
  walk(pages, null)
  return { nodes, parents }
}

// Locates the array that directly contains `uuid`, plus the page that owns that
// array (null when the node sits at the tree root).
function findContainer(
  nodes: PageNode[],
  uuid: string,
  parent: PageNode | null = null,
): { list: PageNode[], parent: PageNode | null } | null {
  for (const node of nodes) {
    if (node.uuid === uuid) return { list: nodes, parent }
    if (node.children) {
      const found = findContainer(node.children, uuid, node)
      if (found) return found
    }
  }
  return null
}

// The parent page a drop would land under: the target itself for an 'inside'
// drop, otherwise the target's parent page (null = tree root, for a
// 'before'/'after' drop next to a top-level page). Returns undefined when the
// drop makes no sense (target missing).
function resolveDropParentUuid(
  index: TreeIndex,
  targetUuid: string,
  position: DropPosition,
): string | null | undefined {
  if (!index.nodes.has(targetUuid)) return undefined
  if (position === 'inside') return targetUuid
  return index.parents.get(targetUuid) ?? null
}

// Whether `ancestorUuid` is `uuid` itself or any page above it.
function isSelfOrAncestor(index: TreeIndex, ancestorUuid: string, uuid: string): boolean {
  for (let at: string | null | undefined = uuid; at; at = index.parents.get(at)) {
    if (at === ancestorUuid) return true
  }
  return false
}

// Collects the uuids of `node` and every page under it. Used on delete to know
// which page directories to remove.
function collectPageUuids(node: PageNode, acc: string[] = []): string[] {
  acc.push(node.uuid)
  if (node.children) {
    for (const child of node.children) collectPageUuids(child, acc)
  }
  return acc
}


// ----------------------------------------------------------------------------------
// Define store
// ----------------------------------------------------------------------------------

export const useFilesStore = defineStore('files', () => {
    // ------------------------------------------------------------------------------
    // Page tree
    // ------------------------------------------------------------------------------

    const pages = ref<PageNode[]>([])

    // ------------------------------------------------------------------------------
    // Load index.json from disk
    // ------------------------------------------------------------------------------
    // Reads index.json and stores its "pages" tree. Outside Tauri (or if the file
    // is missing) readIndex returns null, leaving the tree empty.

    async function load() {
        // A missing/unreadable index (first run, or a freshly chosen empty notes
        // folder) leaves the tree empty rather than throwing. This runs both at
        // startup and when the storage location changes.
        try {
            const index = await readIndex()
            pages.value = index?.pages ?? []
        } catch {
            pages.value = []
        }

        // A load is always a fresh tree (startup / workspace switch / folder pick),
        // so start with every page that has children collapsed. Deterministic here,
        // unlike relying on a sidebar watch that may fire before the tree arrives.
        useFileTreeCollapse().collapseAll(pages.value)
    }

    // ------------------------------------------------------------------------------
    // Save index.json to disk
    // ------------------------------------------------------------------------------
    // Persists the current tree back to index.json. Fire-and-forget from mutators;
    // outside Tauri writeIndex is a no-op.

    // Stringifies the raw tree: going through the reactive proxies is several
    // times slower, which adds up on a large workspace.
    async function saveIndex() {
        await writeIndex({ pages: toRaw(pages.value) })
    }

    // ------------------------------------------------------------------------------
    // Lookups by uuid
    // ------------------------------------------------------------------------------
    // Built once per change to the tree's shape (it only reads uuids and children,
    // so a rename doesn't rebuild it). Lookups are then O(1), and a computed that
    // looks a page up depends on this map and that one page, not on every page a
    // tree search would have walked past.

    const treeIndex = computed(() => buildTreeIndex(pages.value))

    // The node for `uuid`, or null when it isn't in the tree. Reactive over the tree.
    function findPage(uuid: string): PageNode | null {
        return treeIndex.value.nodes.get(uuid) ?? null
    }

    // The chain of pages from the tree root down to and including `uuid`, or null
    // when it isn't in the tree. Reactive over the tree.
    function findPath(uuid: string): PageNode[] | null {
        const { nodes, parents } = treeIndex.value
        if (!nodes.has(uuid)) return null
        const path: PageNode[] = []
        for (let at: string | null | undefined = uuid; at; at = parents.get(at)) {
            path.push(nodes.get(at)!)
        }
        return path.reverse()
    }

    // ------------------------------------------------------------------------------
    // Title / icon (index copy)
    // ------------------------------------------------------------------------------
    // meta.json is the source of truth for title, icon and banner. The editor calls
    // setPageMeta when the open page's title/icon/banner change: this saves meta.json
    // right away and keeps the index node (the fast-render copy) in sync. meta.json is
    // rebuilt from the node, so every meta field must live on the node too, or a title
    // edit would drop it.
    //
    // Resolves to whether meta.json was written, for callers that must order other
    // file work after it (the banner). Never rejects.

    function setPageMeta(
        uuid: string,
        meta: { title?: string, icon?: string | undefined, banner?: PageBanner | undefined },
    ): Promise<boolean> {
        const node = findPage(uuid)
        if (!node) return Promise.resolve(false)

        if (meta.title !== undefined) {
            node.title = meta.title.length > 60 ? meta.title.slice(0, 60) : meta.title
        }
        if ('icon' in meta) {
            node.icon = meta.icon
        }
        if ('banner' in meta) {
            node.banner = meta.banner
        }

        const written = writePageMeta(uuid, { version: META_VERSION, type: node.type, title: node.title, icon: node.icon, banner: node.banner })
            .catch((err) => {
                console.error('Failed to save meta.json on set page meta', err)
                return false
            })
        saveIndex().catch((err) => console.error('Failed to save index.json on set page meta', err))
        return written
    }

    // ------------------------------------------------------------------------------
    // Create pages
    // ------------------------------------------------------------------------------

    // Writes a fresh page (meta.json + content.json) and returns a new node (not yet
    // linked into the tree, the callers below place it). The page is empty, or a
    // copy of `template`'s title, icon and content, and with `filesFrom` (a folder
    // laid out like a page's) its banner and files too. The node mirrors the new page's
    // meta. Resolves only once the files are on disk, so opening the page can't race
    // the write and report it as missing (see loadPage). Returns null when the files
    // couldn't be written, leaving nothing behind on disk (its whole folder goes, with
    // anything already saved into it). `uuid` is a new one unless given.
    async function makePage(
        type: PageType,
        template?: { meta: PageMeta, content: string, filesFrom?: string },
        uuid: string = crypto.randomUUID(),
    ): Promise<PageNode | null> {
        // A banner is a file, so it only comes along with the others.
        const { icon, banner } = template?.meta ?? {}
        const look = { ...(icon ? { icon } : {}), ...(banner && template?.filesFrom ? { banner } : {}) }
        const meta: PageMeta = template
            ? { version: META_VERSION, type, title: template.meta.title, ...look }
            : createMeta(type)
        try {
            await createPageOnDisk(uuid, meta, template?.content ?? INITIAL_CONTENT[type], template?.filesFrom)
        } catch (err) {
            console.error('Failed to create page files', err)
            removePageFromDisk(uuid).catch(() => {})
            return null
        }
        // A copied note keeps its title: only an empty one opens to name it.
        if (type === 'note' && !template) newNotes.add(uuid)
        return { uuid, type: meta.type, title: meta.title, ...look }
    }

    // Notes created in this session that haven't been opened yet. The note editor
    // opens one with an empty, focused title, which goes back to "Untitled" if it's
    // left empty. meta.json still starts as "Untitled", so nothing on disk depends
    // on this, and it isn't saved.
    const newNotes = new Set<string>()

    // Whether `uuid` is a note that was just created and is being opened for the
    // first time. Asking clears the mark.
    function takeNewNote(uuid: string): boolean {
        return newNotes.delete(uuid)
    }

    // Create a new page at the bottom of the tree root. Returns the new page, or
    // null when its file couldn't be written.
    async function addPageAtRoot(type: PageType): Promise<PageNode | null> {
        const node = await makePage(type)
        if (!node) return null

        pages.value.push(node)
        saveIndex().catch((err) => console.error('Failed to save index.json on add page', err))
        return node
    }

    // Create a copy of a template page (its meta and serialized content, and the files
    // in its folder `filesFrom` when it has any) at the bottom of the tree root.
    // Returns the new page, or null when its files couldn't be written.
    async function addPageFromTemplate(meta: PageMeta, content: string, filesFrom?: string): Promise<PageNode | null> {
        const node = await makePage(meta.type, { meta, content, filesFrom })
        if (!node) return null

        pages.value.push(node)
        saveIndex().catch((err) => console.error('Failed to save index.json on add page', err))
        return node
    }

    // Create a page from an imported file (see the note editor's Markdown import) as
    // the last child of `parentUuid`, or at the bottom of the tree root without one or
    // once that page is gone. `uuid` is chosen beforehand, so the page's files (its
    // images, say) can be saved into its folder first; they're deleted with it when
    // the page can't be written. Returns the new page, or null when it couldn't be.
    async function addImportedPage(parentUuid: string | null, page: { uuid: string, meta: PageMeta, content: string }): Promise<PageNode | null> {
        const node = await makePage(page.meta.type, { meta: page.meta, content: page.content }, page.uuid)
        if (!node) return null

        // Looked up after the write: the parent may have been deleted meanwhile.
        const parent = parentUuid ? findPage(parentUuid) : null
        if (parent) (parent.children ??= []).push(node)
        else pages.value.push(node)
        saveIndex().catch((err) => console.error('Failed to save index.json on import', err))
        return node
    }

    // Create a new page as the last child of `parentUuid`. Returns the new page,
    // or null when the parent doesn't exist or the file couldn't be written.
    async function addChildPage(parentUuid: string, type: PageType): Promise<PageNode | null> {
        if (!findPage(parentUuid)) return null

        const node = await makePage(type)
        if (!node) return null

        // Look the parent up after the write: it may have been deleted meanwhile,
        // in which case the new page has nowhere to go.
        const parent = findPage(parentUuid)
        if (!parent) {
            removePageFromDisk(node.uuid).catch((err) => console.error('Failed to remove page directory on add child page', err))
            return null
        }

        ;(parent.children ??= []).push(node)
        saveIndex().catch((err) => console.error('Failed to save index.json on add child page', err))
        return node
    }

    // ------------------------------------------------------------------------------
    // Delete pages
    // ------------------------------------------------------------------------------

    // Deletes the page `uuid` and its entire subtree from the tree, removes every
    // affected page directory from disk, and saves index.json and graph.json. The pages
    // are no longer favourites either.
    // Page-reference blocks elsewhere that pointed into the subtree become dead links
    // (rendered as a tombstone by the reference node view), which no longer count as
    // connections. No-op if the page doesn't exist.
    function deleteNode(uuid: string) {
        const container = findContainer(pages.value, uuid)
        if (!container) return

        const index = container.list.findIndex((node) => node.uuid === uuid)
        if (index === -1) return

        const [removed] = container.list.splice(index, 1)

        const removedUuids = collectPageUuids(removed)
        for (const pageUuid of removedUuids) {
            removePageFromDisk(pageUuid).catch((err) => console.error('Failed to remove page directory on delete', err))
        }

        saveIndex().catch((err) => console.error('Failed to save index.json on delete', err))
        useFavouritesStore().removePages(removedUuids)
        useLinksStore().removePages(removedUuids).catch((err) => console.error('Failed to save graph.json on delete', err))
    }

    // ------------------------------------------------------------------------------
    // Move page (drag-and-drop reorder / reparent)
    // ------------------------------------------------------------------------------

    // Whether `sourceUuid` may be dropped `position` relative to `targetUuid`.
    // Rejects the drop onto itself and, crucially, moving a page into itself or
    // any of its own descendants (which would detach that subtree from the tree).
    // Used both to gate the drop indicator while dragging and to guard moveNode.
    function canMoveNode(sourceUuid: string, targetUuid: string, position: DropPosition): boolean {
        if (sourceUuid === targetUuid) return false

        // Runs on every dragover, so it walks up from the drop's parent rather
        // than searching the tree.
        const index = treeIndex.value
        if (!index.nodes.has(sourceUuid)) return false

        const destParentUuid = resolveDropParentUuid(index, targetUuid, position)
        if (destParentUuid === undefined) return false

        // Can't drop a page into itself or one of its descendants.
        if (destParentUuid && isSelfOrAncestor(index, sourceUuid, destParentUuid)) return false

        return true
    }

    // Moves `sourceUuid` to sit `position` relative to `targetUuid`:
    //  - 'before' / 'after' : reorder as a sibling of the target (same parent);
    //  - 'inside'           : append into the target page's children (reparent).
    // No disk blobs move, a page keeps its uuid and notes/<uuid>/ directory; only the
    // tree shape in index.json changes. No-op if the move is invalid.
    function moveNode(sourceUuid: string, targetUuid: string, position: DropPosition) {
        if (!canMoveNode(sourceUuid, targetUuid, position)) return

        // Resolve the destination list first (before detaching the source, so
        // 'inside' can lazily create the target's children array).
        let destList: PageNode[]
        if (position === 'inside') {
            const targetNode = findPage(targetUuid)!
            destList = (targetNode.children ??= [])
        } else {
            destList = findContainer(pages.value, targetUuid)!.list
        }

        // Detach the source from its current parent.
        const source = findContainer(pages.value, sourceUuid)!
        const [moved] = source.list.splice(
            source.list.findIndex((node) => node.uuid === sourceUuid),
            1,
        )

        // Insert. For a sibling drop, re-find the target index now. Removing the
        // source above may have shifted it when both share the same list.
        if (position === 'inside') {
            destList.push(moved)
        } else {
            let index = destList.findIndex((node) => node.uuid === targetUuid)
            if (position === 'after') index += 1
            destList.splice(index, 0, moved)
        }

        saveIndex().catch((err) => console.error('Failed to save index.json on move', err))
    }

    // ------------------------------------------------------------------------------
    // Return
    // ------------------------------------------------------------------------------

    return {
        pages,
        load,
        save: saveIndex,
        findPage,
        findPath,
        setPageMeta,
        addPageAtRoot,
        addPageFromTemplate,
        addImportedPage,
        addChildPage,
        takeNewNote,
        deleteNode,
        canMoveNode,
        moveNode,
    }
})
