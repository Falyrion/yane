import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, settleBackgroundWrites } from '@/features/storage'
import { currentSettings, loadSettings, persistSettings } from './settingsState'
import { DEFAULT_SETTINGS } from './model/types'

let db: MemoryWorkspaceStore

beforeEach(async () => {
  db = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(db)
  await loadSettings()
})

describe('loadSettings', () => {
  it('uses the defaults when nothing was saved', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('reads saved settings over the defaults', async () => {
    await db.saveSettings({ theme: 'light', graphArrows: false })
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, theme: 'light', graphArrows: false })
    expect(currentSettings().theme).toBe('light')
  })

  it('keeps the default of a setting saved as another type, and ignores unknown ones', async () => {
    await db.saveSettings({ theme: 3, optimizeImages: 'yes', graphArrows: false, retired: true })
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, graphArrows: false })
  })

  it('uses the defaults when the settings can\'t be read', async () => {
    await db.saveSettings({ theme: 'light' })
    await loadSettings()
    vi.spyOn(db, 'loadSettings').mockRejectedValueOnce(new Error('locked'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('persistSettings', () => {
  it('saves only the given settings, and keeps them in the snapshot', async () => {
    await db.saveSettings({ theme: 'light' })
    await loadSettings()
    persistSettings({ graphArrows: false })
    expect(currentSettings()).toEqual({ ...DEFAULT_SETTINGS, theme: 'light', graphArrows: false })

    await settleBackgroundWrites()
    expect(await db.loadSettings()).toEqual({ theme: 'light', graphArrows: false })
  })

  it('saves to the workspace that was open when it was called', async () => {
    persistSettings({ theme: 'light' })
    setActiveWorkspaceStore(new MemoryWorkspaceStore())
    await settleBackgroundWrites()
    expect(await db.loadSettings()).toEqual({ theme: 'light' })
  })
})
