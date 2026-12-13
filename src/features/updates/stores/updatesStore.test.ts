import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const workspace = vi.hoisted(() => ({ checkForUpdates: true }))
const platform = vi.hoisted(() => ({ tauri: true }))
const check = vi.hoisted(() => vi.fn())

vi.mock('@/features/workspace', () => ({ useRootPathStore: () => workspace }))
vi.mock('@/shared/platform', () => ({ isTauri: () => platform.tauri }))
vi.mock('@/features/updates/model/release', () => ({ checkLatestRelease: check }))

import { useUpdatesStore } from './updatesStore'

beforeEach(() => {
  setActivePinia(createPinia())
  workspace.checkForUpdates = true
  platform.tauri = true
  check.mockReset()
  check.mockResolvedValue({ kind: 'available', version: '99.1.0' })
})

describe('checkOnStart', () => {
  it('shows the toast for a newer release', async () => {
    const store = useUpdatesStore()
    await store.checkOnStart()
    expect(store.toastOpen).toBe(true)
  })

  it('checks only once, so switching workspaces does not check again', async () => {
    const store = useUpdatesStore()
    await store.checkOnStart()
    store.closeToast()
    await store.checkOnStart()
    expect(check).toHaveBeenCalledTimes(1)
    expect(store.toastOpen).toBe(false)
  })

  it('stays silent when it fails or there is nothing newer', async () => {
    for (const kind of ['failed', 'current']) {
      setActivePinia(createPinia())
      check.mockResolvedValue({ kind })
      const store = useUpdatesStore()
      await store.checkOnStart()
      expect(store.toastOpen).toBe(false)
      expect(store.result).toBeNull()
    }
  })

  it('sends nothing when turned off or in the browser demo', async () => {
    workspace.checkForUpdates = false
    await useUpdatesStore().checkOnStart()

    setActivePinia(createPinia())
    workspace.checkForUpdates = true
    platform.tauri = false
    await useUpdatesStore().checkOnStart()

    expect(check).not.toHaveBeenCalled()
  })
})

describe('checkNow', () => {
  it('works while the check at startup is turned off, and shows no toast', async () => {
    workspace.checkForUpdates = false
    const store = useUpdatesStore()
    await store.checkNow()
    expect(store.result).toEqual({ kind: 'available', version: '99.1.0' })
    expect(store.toastOpen).toBe(false)
    expect(store.checking).toBe(false)
  })

  it('reports a failure', async () => {
    check.mockResolvedValue({ kind: 'failed' })
    const store = useUpdatesStore()
    await store.checkNow()
    expect(store.result).toEqual({ kind: 'failed' })
  })
})
