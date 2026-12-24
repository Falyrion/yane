import { describe, expect, it } from 'vitest'
import {
  folderName,
  emptyAppConfig,
  parseAppConfig,
  pathSeparator,
  renameError,
  workspaceNameError,
} from './workspaceConfig'

describe('parseAppConfig', () => {
  it('reads the active path and the workspace list', () => {
    const raw = JSON.stringify({
      activePath: 'C:\\Notes\\Work',
      workspaces: [
        { path: 'C:\\Notes\\Work', name: 'Work' },
        { path: 'D:\\Private', name: 'Private' },
      ],
    })
    expect(parseAppConfig(raw)).toEqual({
      appVersion: null,
      activePath: 'C:\\Notes\\Work',
      workspaces: [
        { path: 'C:\\Notes\\Work', name: 'Work' },
        { path: 'D:\\Private', name: 'Private' },
      ],
      language: null,
      checkForUpdates: true,
      dateFormat: null,
      timeFormat: null,
      calendar: null,
    })
  })

  it('reads the language', () => {
    expect(parseAppConfig('{"language": "de"}')).toEqual({ ...emptyAppConfig(), language: 'de' })
  })

  it('reads the date and time formats, which are none when empty or not a string', () => {
    expect(parseAppConfig('{"dateFormat": "mdy", "timeFormat": "12h"}')).toEqual({ ...emptyAppConfig(), dateFormat: 'mdy', timeFormat: '12h' })
    expect(parseAppConfig('{"dateFormat": "", "timeFormat": 12}')).toEqual(emptyAppConfig())
  })

  it('reads the calendar, which is none when empty or not a string', () => {
    expect(parseAppConfig('{"calendar": "human-era"}')).toEqual({ ...emptyAppConfig(), calendar: 'human-era' })
    expect(parseAppConfig('{"calendar": ""}')).toEqual(emptyAppConfig())
    expect(parseAppConfig('{"calendar": 1}')).toEqual(emptyAppConfig())
  })

  it('reads the version that last wrote the file', () => {
    expect(parseAppConfig('{"appVersion": "0.1.0"}').appVersion).toBe('0.1.0')
  })

  it('treats a version that is empty or not a string as unknown', () => {
    expect(parseAppConfig('{"appVersion": ""}').appVersion).toBeNull()
    expect(parseAppConfig('{"appVersion": 1}').appVersion).toBeNull()
  })

  it('checks for updates unless that was turned off', () => {
    expect(parseAppConfig('{"checkForUpdates": false}').checkForUpdates).toBe(false)
    expect(parseAppConfig('{"checkForUpdates": true}').checkForUpdates).toBe(true)
    expect(parseAppConfig('{}').checkForUpdates).toBe(true)
    expect(parseAppConfig('{"checkForUpdates": "no"}').checkForUpdates).toBe(true)
  })

  it('treats a language that is empty or not a string as none', () => {
    expect(parseAppConfig('{"language": ""}').language).toBeNull()
    expect(parseAppConfig('{"language": 7}').language).toBeNull()
  })

  it('treats text that is not a config object as no config', () => {
    const empty = { appVersion: null, activePath: null, workspaces: [], language: null, checkForUpdates: true, dateFormat: null, timeFormat: null, calendar: null }
    expect(parseAppConfig('not json')).toEqual(empty)
    expect(parseAppConfig('[]')).toEqual(empty)
    expect(parseAppConfig('null')).toEqual(empty)
  })

  it('drops bad entries, repeated paths and extra fields', () => {
    const raw = JSON.stringify({
      activePath: '',
      workspaces: [
        { path: '/a', name: 'A', extra: true },
        { path: '/a', name: 'Again' },
        { path: '', name: 'No path' },
        { path: '/b' },
        'nope',
      ],
    })
    expect(parseAppConfig(raw)).toEqual({ ...emptyAppConfig(), workspaces: [{ path: '/a', name: 'A' }] })
  })
})

describe('folderName', () => {
  it('returns the last part of Windows and POSIX paths', () => {
    expect(folderName('C:\\Users\\me\\Documents\\My notes')).toBe('My notes')
    expect(folderName('/home/me/notes/')).toBe('notes')
  })
})

describe('pathSeparator', () => {
  it('uses the separator the path already uses', () => {
    expect(pathSeparator('C:\\Users\\me')).toBe('\\')
    expect(pathSeparator('/home/me')).toBe('/')
  })
})

describe('renameError', () => {
  it('accepts any characters, since the folder keeps its name', () => {
    expect(renameError('Work: 2026 / Q4?')).toBeNull()
  })

  it('rejects empty and long names', () => {
    expect(renameError('')).not.toBeNull()
    expect(renameError('a'.repeat(101))).not.toBeNull()
  })
})

describe('workspaceNameError', () => {
  it('accepts ordinary names', () => {
    expect(workspaceNameError('My notes')).toBeNull()
    expect(workspaceNameError('Work 2026 (draft)')).toBeNull()
  })

  it('rejects empty, long and dotted names', () => {
    expect(workspaceNameError('')).not.toBeNull()
    expect(workspaceNameError('a'.repeat(101))).not.toBeNull()
    expect(workspaceNameError('notes.')).not.toBeNull()
  })

  it('rejects characters Windows does not allow', () => {
    for (const name of ['a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b']) {
      expect(workspaceNameError(name)).not.toBeNull()
    }
  })

  it('rejects names Windows reserves', () => {
    expect(workspaceNameError('CON')).not.toBeNull()
    expect(workspaceNameError('nul.txt')).not.toBeNull()
    expect(workspaceNameError('com1')).not.toBeNull()
    expect(workspaceNameError('Console')).toBeNull()
  })
})
