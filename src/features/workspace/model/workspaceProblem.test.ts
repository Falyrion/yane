import { describe, expect, it } from 'vitest'
import { backupDate, parseBackup, problemMessage } from './workspaceProblem'

// 2026-12-21 08:30 UTC.
const BACKUP = { name: 'workspace-2026-12-21-083000.db', createdAt: Date.UTC(2026, 11, 21, 8, 30) }

describe('parseBackup', () => {
  it('takes a backup as Rust sends it', () => {
    expect(parseBackup({ ...BACKUP, extra: true })).toEqual(BACKUP)
  })

  it('takes anything else for no backup', () => {
    for (const value of [null, undefined, 'workspace.db', { name: BACKUP.name }, { createdAt: 1 }, { name: 1, createdAt: 1 }, { name: 'x', createdAt: '1' }]) {
      expect(parseBackup(value)).toBeNull()
    }
  })
})

describe('problemMessage', () => {
  it('names the date of the backup that can replace a damaged database', () => {
    expect(backupDate(BACKUP)).toMatch(/^21\.12\.2026, \d{2}:\d{2}$/)
    expect(problemMessage({ code: 'damaged', backup: BACKUP })).toContain(backupDate(BACKUP))
    expect(problemMessage({ code: 'damaged', backup: BACKUP })).toMatch(/damaged/)
  })

  it('says when there is no backup to restore', () => {
    expect(problemMessage({ code: 'damaged', backup: null })).toMatch(/no backup/)
  })
})
