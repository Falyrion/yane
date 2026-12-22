import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryWorkspaceStore, setActiveWorkspaceStore } from '@/features/storage'

vi.mock('@/features/pages', () => ({ CONTENT_VERSION: 1 }))

import { createEmptyScene } from './canvas/scene'
import { duplicateBoard, loadScene, pruneUnreferencedBoards, saveScene, trackPendingSave, withCopiedBoards } from './whiteboardBlockStore'

const board = (src: string) => ({ type: 'whiteboardBlock', attrs: { src } })
const stored = (scene: unknown) => ({ scene: JSON.stringify(scene), contentVersion: 1 })

let db: MemoryWorkspaceStore

async function addPage(uuid: string) {
  await db.createPage({ uuid, type: 'note', title: uuid, parentUuid: null, sortKey: 'a0', content: '{}', contentVersion: 1, links: [], media: [] })
}

beforeEach(async () => {
  db = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(db)
  await addPage('page')
  await addPage('other')
})

describe('loadScene', () => {
  it("loads the page's own board under its ref", async () => {
    const scene = { ...createEmptyScene(), showGrid: true }
    await db.saveBoard('page', 'b1', stored(scene))
    expect(await loadScene('b1', 'page')).toEqual({ scene, ref: 'b1' })
  })

  it('opens empty for a board never drawn on, or one that cannot be read', async () => {
    expect(await loadScene('never-drawn', 'page')).toEqual({ scene: createEmptyScene(), ref: 'never-drawn' })

    await db.saveBoard('page', 'broken', { scene: '{ nope', contentVersion: 1 })
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    expect(await loadScene('broken', 'page')).toEqual({ scene: createEmptyScene(), ref: 'broken' })
  })

  it("copies another page's board into this one, under a new ref", async () => {
    const scene = { ...createEmptyScene(), showGrid: true }
    await db.saveBoard('other', 'pasted', stored(scene))

    const loaded = await loadScene('pasted', 'page')
    expect(loaded.scene).toEqual(scene)
    expect(loaded.ref).not.toBe('pasted')
    expect(await db.loadBoard(loaded.ref)).toMatchObject({ pageUuid: 'page', scene: JSON.stringify(scene) })
    expect(await db.loadBoard('pasted'), 'the original stays').toMatchObject({ pageUuid: 'other' })
  })
})

describe('saveScene', () => {
  it('saves the board under its page, creating it on the first save', async () => {
    const scene = createEmptyScene()
    expect(await saveScene('b1', scene, 'page')).toBe(true)
    expect(await db.loadBoard('b1')).toEqual({ ...stored(scene), pageUuid: 'page' })
  })

  it("refuses a page that is gone, or another page's board", async () => {
    await db.saveBoard('other', 'theirs', stored(createEmptyScene()))
    expect(await saveScene('b1', createEmptyScene(), 'gone')).toBe(false)
    expect(await saveScene('theirs', createEmptyScene(), 'page')).toBe(false)
    expect(await saveScene('', createEmptyScene(), 'page')).toBe(false)
  })
})

describe('pruneUnreferencedBoards', () => {
  it('deletes the boards of the page that the document no longer has', async () => {
    for (const ref of ['kept', 'deleted']) await db.saveBoard('page', ref, stored(createEmptyScene()))
    await db.saveBoard('other', 'foreign', stored(createEmptyScene()))

    await pruneUnreferencedBoards('page', { type: 'doc', content: [board('kept')] })
    expect(await db.loadBoard('kept')).not.toBeNull()
    expect(await db.loadBoard('deleted')).toBeNull()
    expect(await db.loadBoard('foreign')).not.toBeNull()
  })

  it("doesn't reject when the store fails", async () => {
    vi.spyOn(db, 'deleteBoardsExcept').mockRejectedValueOnce(new Error('disk I/O error'))
    const logged = vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    await expect(pruneUnreferencedBoards('page', { type: 'doc' })).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalled()
  })
})

describe('duplicateBoard', () => {
  it('copies the board under a new id', async () => {
    await db.saveBoard('page', 'old', stored({ scene: 1 }))
    const copy = await duplicateBoard('old', 'page')
    expect(copy).not.toBe('old')
    expect(await db.loadBoard(copy)).toEqual({ ...stored({ scene: 1 }), pageUuid: 'page' })
    expect(await db.loadBoard('old')).toEqual({ ...stored({ scene: 1 }), pageUuid: 'page' })
  })

  it('saves nothing for a board that was never drawn on', async () => {
    const copy = await duplicateBoard('never-drawn', 'page')
    expect(copy).not.toBe('never-drawn')
    expect(await db.loadBoard(copy)).toBeNull()
  })

  it('saves an edit still waiting in the board before copying it', async () => {
    await db.saveBoard('page', 'old', stored('before'))
    const stop = trackPendingSave('old', async () => {
      await db.saveBoard('page', 'old', stored('after'))
    })
    const copy = await duplicateBoard('old', 'page')
    stop()
    expect(await db.loadBoard(copy)).toMatchObject(stored('after'))
  })

  it('throws when the page is gone', async () => {
    await db.saveBoard('page', 'old', stored({ scene: 1 }))
    await db.deletePage('other')
    await expect(duplicateBoard('old', 'other')).rejects.toThrow()
  })
})

describe('withCopiedBoards', () => {
  it('gives every whiteboard, at any depth, its own copy', async () => {
    await db.saveBoard('page', 'a', stored('A'))
    await db.saveBoard('page', 'b', stored('B'))
    const node = {
      type: 'callout',
      attrs: { emoji: '💡' },
      content: [board('a'), { type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }, board('b')],
    }

    const copy = await withCopiedBoards(node, 'page')
    const [first, paragraph, second] = copy.content!

    expect(copy.attrs).toEqual({ emoji: '💡' })
    expect(paragraph).toEqual(node.content[1])
    expect(first.attrs!.src).not.toBe('a')
    expect(second.attrs!.src).not.toBe('b')
    expect(await db.loadBoard(first.attrs!.src)).toMatchObject(stored('A'))
    expect(await db.loadBoard(second.attrs!.src)).toMatchObject(stored('B'))
    // The original is left as it was.
    expect(node.content[0]).toEqual(board('a'))
  })
})
