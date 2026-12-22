// ------------------------------------------------------------------------------
// Holds the page tree, shared between the app-start loader (App.vue) and the
// sidebar that displays it.
//
// Every node is a page (no folder type): it may nest other pages under `children`.
// The workspace store (the workspace database on the desktop) is the source of
// truth for the tree's structure, its order and each page's type, title and icon;
// this keeps the tree in memory for rendering and writes every change through to
// the store. Page-reference blocks are a separate, non-owning link layer handled
// elsewhere.
//
// The tree in memory changes right away; the writes follow in order (see
// `write`), so the sidebar never waits on the disk. A write that fails is logged:
// the page then stays as it was in the store, and shows that way after a restart.
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { activeWorkspaceStore, compareSortKeys, sortKeyBetween, type PageRow } from '@/features/storage'
import { onBeforeRootChange } from '@/features/workspace'
import { createPageOnDisk, readFolderBoards, writePageMeta, removePageFromDisk } from '@/features/pages/persistence'
import { CONTENT_VERSION, INITIAL_CONTENT, META_VERSION, createMeta, type PageMeta } from '@/features/pages/model/pageFile'
import type { NewBoard } from '@/features/storage'
import type { PageBanner, PageNode, PageType } from '../model/types'
import type { DropPosition } from '../composables/useFileTreeDrag'
import { useFileTreeCollapse } from '../composables/useFileTreeCollapse'
import { useFavouritesStore } from './useFavouritesStore'
import { useLinksStore } from './useLinksStore'

// The longest title a page can have.
const MAX_TITLE = 60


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

// Builds the tree from the store's rows: children under their parents, siblings by their
// sort keys (ties, which only a hand-edited database has, by uuid so the order is stable).
// A page whose parent isn't there, which the database's foreign key rules out, goes to the
// tree root rather than vanishing.
function buildTree(rows: PageRow[]): { pages: PageNode[], sortKeys: Map<string, string> } {
  const sortKeys = new Map<string, string>()
  const nodes = new Map<string, PageNode>()
  for (const row of rows) {
    nodes.set(row.uuid, { uuid: row.uuid, type: row.type, title: row.title, ...(row.icon ? { icon: row.icon } : {}) })
    sortKeys.set(row.uuid, row.sortKey)
  }

  const ordered = [...rows].sort((a, b) => compareSortKeys(a.sortKey, b.sortKey) || compareSortKeys(a.uuid, b.uuid))
  const pages: PageNode[] = []
  for (const row of ordered) {
    const node = nodes.get(row.uuid)!
    const parent = row.parentUuid === null ? undefined : nodes.get(row.parentUuid)
    if (parent) (parent.children ??= []).push(node)
    else pages.push(node)
  }
  return { pages, sortKeys }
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

    // Each page's sort key, which orders it among its siblings. Kept beside the tree
    // rather than on the nodes, which are what the sidebar renders.
    let sortKeys = new Map<string, string>()

    // ------------------------------------------------------------------------------
    // Writes to the store
    // ------------------------------------------------------------------------------
    // The tree in memory changes first; its writes go to the store one after the
    // other, in the order the changes were made. A new sort key is worked out from
    // its neighbours' keys, so a later write must not overtake the one that gave a
    // neighbour its key. A failed write doesn't stop the ones after it.
    //
    // A task must not wait for `settled`, which would wait for the task itself.

    let writes: Promise<unknown> = Promise.resolve()

    function write<T>(task: () => Promise<T>): Promise<T> {
        const result = writes.then(task)
        writes = result.catch(() => {})
        return result
    }

    // Resolves once every change made so far has been saved (or has failed).
    function settled(): Promise<void> {
        return writes.then(() => {})
    }

    // The workspace store goes to the next workspace on a switch, so every change
    // must be saved before, or it would land there.
    onBeforeRootChange(settled)

    // ------------------------------------------------------------------------------
    // Load the tree
    // ------------------------------------------------------------------------------

    // Reads the tree from the open workspace's store. This runs both at startup and
    // when the workspace changes. A tree that can't be read leaves it empty.
    async function load() {
        try {
            const tree = buildTree(await activeWorkspaceStore().loadTree())
            pages.value = tree.pages
            sortKeys = tree.sortKeys
        } catch (err) {
            console.error('[page tree] failed to load:', err)
            pages.value = []
            sortKeys = new Map()
        }

        // A load is always a fresh tree (startup / workspace switch / folder pick),
        // so start with every page that has children collapsed. Deterministic here,
        // unlike relying on a sidebar watch that may fire before the tree arrives.
        useFileTreeCollapse().collapseAll(pages.value)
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
    // Sort keys
    // ------------------------------------------------------------------------------

    // A key that places a page between two siblings (null for an open end).
    // Neighbours with keys out of order, which only a hand-edited database has,
    // can't take a key between them; the page then goes right after the one
    // before, which is the closest the keys allow.
    function keyBetween(before: PageNode | undefined, after: PageNode | undefined): string {
        const low = before ? sortKeys.get(before.uuid) ?? null : null
        const high = after ? sortKeys.get(after.uuid) ?? null : null
        try {
            return sortKeyBetween(low, high)
        } catch {
            return sortKeyBetween(low, null)
        }
    }

    // A key after the last page of `list`.
    function keyAtEnd(list: PageNode[]): string {
        return keyBetween(list[list.length - 1], undefined)
    }

    // ------------------------------------------------------------------------------
    // Title / icon / banner
    // ------------------------------------------------------------------------------
    // The editor calls setPageMeta when the open page's title, icon or banner change.
    // The title and icon go to the store. The banner is a file in the page's folder
    // and is still described by its meta.json, which is written whole with the
    // page's current title and icon.
    //
    // Resolves to whether everything was saved, for callers that must order other
    // file work after it (the banner). Never rejects.

    function setPageMeta(
        uuid: string,
        meta: { title?: string, icon?: string | undefined, banner?: PageBanner | undefined },
    ): Promise<boolean> {
        const node = findPage(uuid)
        if (!node) return Promise.resolve(false)

        const saves: Promise<boolean>[] = []
        const patch: { title?: string, icon?: string | null } = {}
        if (meta.title !== undefined) {
            node.title = meta.title.length > MAX_TITLE ? meta.title.slice(0, MAX_TITLE) : meta.title
            patch.title = node.title
        }
        if ('icon' in meta) {
            if (meta.icon) node.icon = meta.icon
            else delete node.icon
            patch.icon = meta.icon ?? null
        }
        if (Object.keys(patch).length > 0) {
            saves.push(write(() => activeWorkspaceStore().updatePageMeta(uuid, patch)).then(
                (row) => row !== null,
                (err) => {
                    console.error('Failed to save the page title or icon', err)
                    return false
                },
            ))
        }
        if ('banner' in meta) {
            const page: PageMeta = { version: META_VERSION, type: node.type, title: node.title }
            if (node.icon) page.icon = node.icon
            if (meta.banner) page.banner = meta.banner
            saves.push(writePageMeta(uuid, page).catch((err) => {
                console.error('Failed to save meta.json on set page meta', err)
                return false
            }))
        }
        return Promise.all(saves).then((saved) => saved.every(Boolean))
    }

    // ------------------------------------------------------------------------------
    // Create pages
    // ------------------------------------------------------------------------------

    // Creates a page under `parentUuid` (null: the tree root), at the end of its
    // siblings, and returns its node, placed in the tree. The page is empty, or a
    // copy of `template`'s title, icon and content, and with `filesFrom` (a folder
    // laid out like a page's) its banner, files and embedded boards too. Its folder
    // (meta.json and those files) is written first, then the store's page with its
    // body and boards, both in the write queue: the sort key is taken from the siblings as they are once
    // every earlier change has been saved, and the node joins them before the next
    // write works out its own. Resolves only once both are saved, so opening the
    // page can't race the writes and report it as missing (see loadPage).
    //
    // `orRoot`: when the parent is gone by the time the page is saved, put it at the
    // tree root instead. Otherwise that returns null, as does a failed write; either
    // leaves nothing behind (the folder goes, with anything already saved into it).
    // `uuid` is a new one unless given.
    async function makePage(
        type: PageType,
        parentUuid: string | null,
        options: {
            template?: { meta: PageMeta, content: string, filesFrom?: string },
            uuid?: string,
            orRoot?: boolean,
        } = {},
    ): Promise<PageNode | null> {
        const { template, uuid = crypto.randomUUID(), orRoot = false } = options

        // A banner is a file, so it only comes along with the others.
        const { icon, banner } = template?.meta ?? {}
        const meta: PageMeta = template
            ? { version: META_VERSION, type, title: template.meta.title, ...(icon ? { icon } : {}), ...(banner && template.filesFrom ? { banner } : {}) }
            : createMeta(type)
        let content = template?.content ?? INITIAL_CONTENT[type]
        let boards: NewBoard[] = []

        const discard = () => {
            removePageFromDisk(uuid).catch((err) => console.error('Failed to remove page directory', err))
        }

        const node = await write(async () => {
            try {
                await createPageOnDisk(uuid, meta, template?.filesFrom)
                if (template?.filesFrom) ({ content, boards } = await readFolderBoards(template.filesFrom, content))
            } catch (err) {
                console.error('Failed to create page files', err)
                return null
            }

            let parent = parentUuid === null ? null : findPage(parentUuid)
            if (parentUuid !== null && !parent) {
                if (!orRoot) return null
                parent = null
            }
            const list = parent ? (parent.children ?? []) : pages.value
            const sortKey = keyAtEnd(list)

            const row = await activeWorkspaceStore().createPage({
                uuid,
                type,
                title: meta.title,
                icon: meta.icon ?? null,
                parentUuid: parent?.uuid ?? null,
                sortKey,
                content,
                contentVersion: CONTENT_VERSION,
                // Worked out by the editor: the page's first open records them.
                links: [],
                media: [],
                boards,
            })
            if (!row) return null

            // Looked up again: the parent may have been deleted while the page was
            // saved. The page goes with it then, as the delete queued after this
            // write takes it out of the store with the rest of the subtree.
            const home = parent ? findPage(parent.uuid) : null
            if (parent && !home) return null

            const created: PageNode = { uuid, type, title: row.title, ...(row.icon ? { icon: row.icon } : {}) }
            sortKeys.set(uuid, sortKey)
            if (home) (home.children ??= []).push(created)
            else pages.value.push(created)
            return created
        }).catch((err) => {
            console.error('Failed to create the page', err)
            return null
        })

        if (!node) {
            discard()
            return null
        }
        // A copied note keeps its title: only an empty one opens to name it.
        if (type === 'note' && !template) newNotes.add(uuid)
        return node
    }

    // Notes created in this session that haven't been opened yet. The note editor
    // opens one with an empty, focused title, which goes back to "Untitled" if it's
    // left empty. The saved title still starts as "Untitled", so nothing stored
    // depends on this, and it isn't saved.
    const newNotes = new Set<string>()

    // Whether `uuid` is a note that was just created and is being opened for the
    // first time. Asking clears the mark.
    function takeNewNote(uuid: string): boolean {
        return newNotes.delete(uuid)
    }

    // Create a new page at the bottom of the tree root. Returns the new page, or
    // null when it couldn't be saved.
    function addPageAtRoot(type: PageType): Promise<PageNode | null> {
        return makePage(type, null)
    }

    // Create a copy of a template page (its meta and serialized content, and the files
    // in its folder `filesFrom` when it has any) at the bottom of the tree root.
    // Returns the new page, or null when it couldn't be saved.
    function addPageFromTemplate(meta: PageMeta, content: string, filesFrom?: string): Promise<PageNode | null> {
        return makePage(meta.type, null, { template: { meta, content, filesFrom } })
    }

    // Create a page from an imported file (see the note editor's Markdown import) as
    // the last child of `parentUuid`, or at the bottom of the tree root without one or
    // once that page is gone. `uuid` is chosen beforehand, so the page's files (its
    // images, say) can be saved into its folder first; they're deleted with it when
    // the page can't be saved. Returns the new page, or null when it couldn't be.
    function addImportedPage(parentUuid: string | null, page: { uuid: string, meta: PageMeta, content: string }): Promise<PageNode | null> {
        return makePage(page.meta.type, parentUuid, {
            template: { meta: page.meta, content: page.content },
            uuid: page.uuid,
            orRoot: true,
        })
    }

    // Create a new page as the last child of `parentUuid`. Returns the new page,
    // or null when the parent doesn't exist (anymore) or the page couldn't be saved.
    async function addChildPage(parentUuid: string, type: PageType): Promise<PageNode | null> {
        if (!findPage(parentUuid)) return null
        return makePage(type, parentUuid)
    }

    // ------------------------------------------------------------------------------
    // Delete pages
    // ------------------------------------------------------------------------------

    // Deletes the page `uuid` and its entire subtree from the tree and the store,
    // removes every affected page directory from disk, and forgets their links. The
    // pages are no longer favourites either.
    // Page-reference blocks elsewhere that pointed into the subtree become dead links
    // (rendered as a tombstone by the reference node view), which no longer count as
    // connections. No-op if the page doesn't exist.
    function deleteNode(uuid: string) {
        const container = findContainer(pages.value, uuid)
        if (!container) return

        const index = container.list.findIndex((node) => node.uuid === uuid)
        if (index === -1) return

        const [removed] = container.list.splice(index, 1)

        // The folders go at once: from here on no late save can write into them.
        const removedUuids = collectPageUuids(removed)
        for (const pageUuid of removedUuids) {
            sortKeys.delete(pageUuid)
            removePageFromDisk(pageUuid).catch((err) => console.error('Failed to remove page directory on delete', err))
        }

        write(() => activeWorkspaceStore().deletePage(uuid))
            .catch((err) => console.error('Failed to delete the page', err))
        useFavouritesStore().removePages(removedUuids)
        useLinksStore().removePages(removedUuids)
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
    // The page gets a sort key between its new neighbours' and is saved with its new
    // parent: one write, whatever the size of its subtree. No-op if the move is
    // invalid.
    function moveNode(sourceUuid: string, targetUuid: string, position: DropPosition) {
        if (!canMoveNode(sourceUuid, targetUuid, position)) return

        const parentUuid = resolveDropParentUuid(treeIndex.value, targetUuid, position) ?? null

        // Detach the source from its current parent first, so its own key isn't one
        // of the neighbours when it's dropped next to where it was.
        const source = findContainer(pages.value, sourceUuid)!
        const [moved] = source.list.splice(
            source.list.findIndex((node) => node.uuid === sourceUuid),
            1,
        )

        // Insert. For a sibling drop, find the target index now. Removing the
        // source above may have shifted it when both share the same list.
        let destList: PageNode[]
        let at: number
        if (position === 'inside') {
            destList = (findPage(targetUuid)!.children ??= [])
            at = destList.length
        } else {
            destList = findContainer(pages.value, targetUuid)!.list
            at = destList.findIndex((node) => node.uuid === targetUuid) + (position === 'after' ? 1 : 0)
        }
        const sortKey = keyBetween(destList[at - 1], destList[at])
        destList.splice(at, 0, moved)
        sortKeys.set(sourceUuid, sortKey)

        write(() => activeWorkspaceStore().movePage(sourceUuid, parentUuid, sortKey))
            .then((saved) => {
                if (!saved) console.error(`The move of page ${sourceUuid} was refused`)
            })
            .catch((err) => console.error('Failed to save the move', err))
    }

    // ------------------------------------------------------------------------------
    // Return
    // ------------------------------------------------------------------------------

    return {
        pages,
        load,
        settled,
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
