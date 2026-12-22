import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryWorkspaceStore } from './memoryWorkspaceStore'
import { setActiveWorkspaceStore } from './activeStore'
import { settleBackgroundWrites, writeInBackground } from './backgroundWrites'

afterEach(() => {
  setActiveWorkspaceStore(null)
  vi.restoreAllMocks()
})

describe('writeInBackground', () => {
  it('writes to the store that was open when it was called', async () => {
    const first = new MemoryWorkspaceStore()
    setActiveWorkspaceStore(first)
    writeInBackground('state', (store) => store.saveLocalState('k', 1))
    setActiveWorkspaceStore(new MemoryWorkspaceStore())
    await settleBackgroundWrites()
    expect(await first.loadLocalState('k')).toBe(1)
  })

  it('is waited for by settleBackgroundWrites', async () => {
    setActiveWorkspaceStore(new MemoryWorkspaceStore())
    let finish!: () => void
    const write = new Promise<void>((resolve) => { finish = resolve })
    let settled = false
    writeInBackground('state', () => write)
    const settling = settleBackgroundWrites().then(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    finish()
    await settling
    expect(settled).toBe(true)
  })

  it('logs a failure, also when no workspace is open, and still settles', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    writeInBackground('nothing', async () => {})
    setActiveWorkspaceStore(new MemoryWorkspaceStore())
    writeInBackground('state', () => { throw new Error('disk full') })
    await settleBackgroundWrites()
    expect(error).toHaveBeenCalledTimes(2)
    expect(error.mock.calls[1][0]).toBe('Failed to save state:')
  })
})
