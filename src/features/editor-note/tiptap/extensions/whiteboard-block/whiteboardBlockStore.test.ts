import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@/features/workspace', () => ({ getNotesRoot: () => 'root' }))
vi.mock('@/features/pages', () => ({ isPageRemoved: () => false }))
vi.mock('@/features/media', () => ({ pruneFolder: vi.fn() }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))

// A fake disk: board files by path.
const files = new Map<string, string>()
vi.mock('@tauri-apps/plugin-fs', () => ({
  readTextFile: vi.fn(async (path: string) => {
    if (!files.has(path)) throw new Error('no such file')
    return files.get(path)!
  }),
  writeTextFile: vi.fn(async (path: string, text: string) => {
    files.set(path, text)
  }),
  mkdir: vi.fn(async () => {}),
}))

import { duplicateBoard, trackPendingSave, withCopiedBoards } from './whiteboardBlockStore'

const BOARDS = 'root/notes/page/boards'
const board = (src: string) => ({ type: 'whiteboardBlock', attrs: { src } })

beforeEach(() => files.clear())

describe('duplicateBoard', () => {
  it('copies the board file under a new id', async () => {
    files.set(`${BOARDS}/old.json`, '{"scene":1}')
    const copy = await duplicateBoard('old', 'page')
    expect(copy).not.toBe('old')
    expect(files.get(`${BOARDS}/${copy}.json`)).toBe('{"scene":1}')
    expect(files.get(`${BOARDS}/old.json`)).toBe('{"scene":1}')
  })

  it('writes no file for a board that was never drawn on', async () => {
    const copy = await duplicateBoard('never-drawn', 'page')
    expect(copy).not.toBe('never-drawn')
    expect(files.size).toBe(0)
  })

  it('saves an edit still waiting in the board before copying it', async () => {
    files.set(`${BOARDS}/old.json`, 'before')
    const stop = trackPendingSave('old', async () => {
      files.set(`${BOARDS}/old.json`, 'after')
    })
    const copy = await duplicateBoard('old', 'page')
    stop()
    expect(files.get(`${BOARDS}/${copy}.json`)).toBe('after')
  })
})

describe('withCopiedBoards', () => {
  it('gives every whiteboard, at any depth, its own copy', async () => {
    files.set(`${BOARDS}/a.json`, 'A')
    files.set(`${BOARDS}/b.json`, 'B')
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
    expect(files.get(`${BOARDS}/${first.attrs!.src}.json`)).toBe('A')
    expect(files.get(`${BOARDS}/${second.attrs!.src}.json`)).toBe('B')
    // The original is left as it was.
    expect(node.content[0]).toEqual(board('a'))
  })
})
