import { describe, expect, it } from 'vitest'
import {
  folderName,
  parseAppConfig,
  parseWorkspaceFile,
  pathSeparator,
  renameError,
  WORKSPACE_FORMAT_VERSION,
  workspaceFileText,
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
    })
  })

  it('reads the language', () => {
    expect(parseAppConfig('{"language": "de"}')).toEqual({ appVersion: null, activePath: null, workspaces: [], language: 'de', checkForUpdates: true })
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
    const empty = { appVersion: null, activePath: null, workspaces: [], language: null, checkForUpdates: true }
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
    expect(parseAppConfig(raw)).toEqual({ appVersion: null, activePath: null, workspaces: [{ path: '/a', name: 'A' }], language: null, checkForUpdates: true })
  })
})

describe('parseWorkspaceFile', () => {
  it('reads and trims the name', () => {
    expect(parseWorkspaceFile('{"name": "  My notes "}')).toEqual({ formatVersion: null, name: 'My notes' })
  })

  it('reads the format version', () => {
    expect(parseWorkspaceFile('{"formatVersion": 3, "name": "A"}')).toEqual({ formatVersion: 3, name: 'A' })
  })

  it('treats a format version that is not a whole number from 1 up as unknown', () => {
    for (const version of ['"1"', '0', '-1', '1.5', 'null']) {
      expect(parseWorkspaceFile(`{"formatVersion": ${version}, "name": "A"}`)?.formatVersion).toBeNull()
    }
  })

  it('returns null without a usable name', () => {
    expect(parseWorkspaceFile('{"name": "   "}')).toBeNull()
    expect(parseWorkspaceFile('{"formatVersion": 1}')).toBeNull()
    expect(parseWorkspaceFile('{}')).toBeNull()
    expect(parseWorkspaceFile('oops')).toBeNull()
  })
})

describe('workspaceFileText', () => {
  it('writes the format version first, then the name', () => {
    expect(workspaceFileText('My notes')).toBe(`{\n  "formatVersion": ${WORKSPACE_FORMAT_VERSION},\n  "name": "My notes"\n}`)
  })

  it('reads back as it was written', () => {
    expect(parseWorkspaceFile(workspaceFileText('My notes'))).toEqual({ formatVersion: WORKSPACE_FORMAT_VERSION, name: 'My notes' })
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
