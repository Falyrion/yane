import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const router = vi.hoisted(() => ({
  currentRoute: { value: { params: {} as Record<string, string> } },
  push: vi.fn(),
  afterEach: vi.fn(),
}))

vi.mock('vue-router', () => ({ useRouter: () => router }))

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => null, onBeforeRootChange: () => () => {} }))

// Making a page from a template reaches the media feature, whose index holds components.
vi.mock('@/features/pages/persistence/pageBundle', () => ({ importBundle: vi.fn() }))
vi.mock('@/features/pages/persistence/pageContent', () => ({
  removePageFromDisk: vi.fn(async () => true),
  writeGraph: vi.fn(async () => true),
}))

import { MemoryWorkspaceStore, setActiveWorkspaceStore } from '@/features/storage'
import { useFilesStore } from '../stores/useFilesStore'
import { countSubPages, useConfirmDeletePage } from './useConfirmDeletePage'
import { useDeletePage } from './useDeletePage'
import type { PageNode } from '../model/types'

const confirm = useConfirmDeletePage()

// Deletes a page, answering the dialog it asks with `answer`.
async function deleteAnswering(uuid: string, answer: boolean) {
  const deleted = useDeletePage()(uuid)
  confirm.answer(answer)
  return deleted
}

beforeEach(() => {
  setActivePinia(createPinia())
  setActiveWorkspaceStore(new MemoryWorkspaceStore())
  vi.clearAllMocks()
  router.currentRoute.value.params = {}
  confirm.answer(false)
})

describe('useDeletePage', () => {
  it('leaves the editor when the open page is deleted', async () => {
    const store = useFilesStore()
    const page = await store.addPageAtRoot('note')
    router.currentRoute.value.params = { uuid: page!.uuid }

    expect(await deleteAnswering(page!.uuid, true)).toBe(true)

    expect(store.findPage(page!.uuid)).toBeNull()
    expect(router.push).toHaveBeenCalledWith('/')
  })

  it('leaves the editor when the open page is inside the deleted one', async () => {
    const store = useFilesStore()
    const parent = await store.addPageAtRoot('note')
    const child = await store.addChildPage(parent!.uuid, 'note')
    router.currentRoute.value.params = { uuid: child!.uuid }

    await deleteAnswering(parent!.uuid, true)

    expect(store.findPage(child!.uuid)).toBeNull()
    expect(router.push).toHaveBeenCalledWith('/')
  })

  it('stays on the open page when another page is deleted', async () => {
    const store = useFilesStore()
    const open = await store.addPageAtRoot('note')
    const other = await store.addPageAtRoot('note')
    router.currentRoute.value.params = { uuid: open!.uuid }

    await deleteAnswering(other!.uuid, true)

    expect(store.findPage(other!.uuid)).toBeNull()
    expect(store.findPage(open!.uuid)).not.toBeNull()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('asks first, and deletes nothing until the answer', async () => {
    const store = useFilesStore()
    const page = await store.addPageAtRoot('whiteboard')
    await store.addChildPage(page!.uuid, 'note')

    const deleted = useDeletePage()(page!.uuid)
    expect(confirm.state.page?.uuid).toBe(page!.uuid)
    expect(confirm.state.subPages).toBe(1)
    expect(store.findPage(page!.uuid)).not.toBeNull()

    confirm.answer(true)
    expect(await deleted).toBe(true)
    expect(confirm.state.page).toBeNull()
    expect(store.findPage(page!.uuid)).toBeNull()
  })

  it('keeps the page when the dialog is cancelled', async () => {
    const store = useFilesStore()
    const page = await store.addPageAtRoot('note')
    router.currentRoute.value.params = { uuid: page!.uuid }

    expect(await deleteAnswering(page!.uuid, false)).toBe(false)

    expect(store.findPage(page!.uuid)).not.toBeNull()
    expect(router.push).not.toHaveBeenCalled()
    expect(confirm.state.page).toBeNull()
  })

  it('cancels the earlier question when asked about another page', async () => {
    const store = useFilesStore()
    const first = await store.addPageAtRoot('note')
    const second = await store.addPageAtRoot('note')

    const firstDeleted = useDeletePage()(first!.uuid)
    const secondDeleted = useDeletePage()(second!.uuid)
    confirm.answer(true)

    expect(await firstDeleted).toBe(false)
    expect(await secondDeleted).toBe(true)
    expect(store.findPage(first!.uuid)).not.toBeNull()
    expect(store.findPage(second!.uuid)).toBeNull()
  })

  it('does nothing for a page that is gone by the time it is confirmed', async () => {
    const store = useFilesStore()
    const page = await store.addPageAtRoot('note')

    const deleted = useDeletePage()(page!.uuid)
    store.deleteNode(page!.uuid)
    confirm.answer(true)

    expect(await deleted).toBe(false)
  })

  it('asks nothing for a page that is not in the tree', async () => {
    expect(await useDeletePage()('missing')).toBe(false)
    expect(confirm.state.page).toBeNull()
  })
})

describe('countSubPages', () => {
  const node = (uuid: string, children?: PageNode[]): PageNode => ({ uuid, type: 'note', title: '', children })

  it('counts every page underneath, at every depth', () => {
    expect(countSubPages(node('a'))).toBe(0)
    expect(countSubPages(node('a', []))).toBe(0)
    expect(countSubPages(node('a', [node('b', [node('c'), node('d', [node('e')])]), node('f')]))).toBe(5)
  })
})
