import { describe, expect, it } from 'vitest'

import { codeExportExtension, codeExportFileName, codeExportText } from './codeExport'
import { CODE_BLOCK_LANGUAGES } from './lowlight'

describe('codeExportFileName', () => {
  it('uses the language extension', () => {
    expect(codeExportFileName('python')).toBe('code_export.py')
    expect(codeExportFileName('typescript')).toBe('code_export.ts')
    expect(codeExportFileName('html')).toBe('code_export.html')
    expect(codeExportFileName('xml')).toBe('code_export.xml')
  })

  it('resolves aliases typed into a fence', () => {
    expect(codeExportFileName('ts')).toBe('code_export.ts')
    expect(codeExportFileName('py')).toBe('code_export.py')
    expect(codeExportFileName('yml')).toBe('code_export.yaml')
    expect(codeExportFileName('TS')).toBe('code_export.ts')
  })

  it('uses the fixed name for Docker and make', () => {
    expect(codeExportFileName('dockerfile')).toBe('Dockerfile')
    expect(codeExportFileName('docker')).toBe('Dockerfile')
    expect(codeExportFileName('makefile')).toBe('Makefile')
  })

  it('falls back to .txt for plain text, unknown and file-less languages', () => {
    expect(codeExportFileName(null)).toBe('code_export.txt')
    expect(codeExportFileName(undefined)).toBe('code_export.txt')
    expect(codeExportFileName('brainfuck')).toBe('code_export.txt')
    expect(codeExportFileName('excel')).toBe('code_export.txt')
    expect(codeExportFileName('shell')).toBe('code_export.txt')
  })

  it('has a file type for every language in the picker', () => {
    const unmapped = CODE_BLOCK_LANGUAGES
      .map((l) => l.value)
      .filter((v) => v !== 'null' && v !== 'excel' && v !== 'shell')
      .filter((v) => codeExportFileName(v) === 'code_export.txt')
    expect(unmapped).toEqual([])
  })
})

describe('codeExportExtension', () => {
  it('gives the extension without the dot', () => {
    expect(codeExportExtension('python')).toBe('py')
    expect(codeExportExtension('ts')).toBe('ts')
    expect(codeExportExtension(null)).toBe('txt')
  })

  it('gives none for fixed-name languages', () => {
    expect(codeExportExtension('dockerfile')).toBeNull()
    expect(codeExportExtension('makefile')).toBeNull()
  })
})

describe('codeExportText', () => {
  it('adds a final newline once', () => {
    expect(codeExportText('python', 'print(1)')).toBe('print(1)\n')
    expect(codeExportText('python', 'print(1)\n')).toBe('print(1)\n')
  })

  it('starts PowerShell scripts with a BOM', () => {
    expect(codeExportText('powershell', 'Write-Host "ä"')).toBe('﻿Write-Host "ä"\n')
    expect(codeExportText('bash', 'echo')).toBe('echo\n')
  })
})
