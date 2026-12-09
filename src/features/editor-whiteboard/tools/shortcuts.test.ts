import { describe, expect, it } from 'vitest'
import { commandFor } from './shortcuts'

interface KeyOptions {
  code?: string
  ctrl?: boolean
  meta?: boolean
  shift?: boolean
  alt?: boolean
}

function press(key: string, options: KeyOptions = {}) {
  return {
    key,
    code: options.code ?? `Key${key.toUpperCase()}`,
    ctrlKey: !!options.ctrl,
    metaKey: !!options.meta,
    shiftKey: !!options.shift,
    altKey: !!options.alt,
  }
}

describe('commandFor', () => {
  it('treats Ctrl and Cmd alike', () => {
    expect(commandFor(press('z', { ctrl: true }))).toBe('undo')
    expect(commandFor(press('z', { meta: true }))).toBe('undo')
  })

  it('maps the edit commands', () => {
    expect(commandFor(press('Z', { ctrl: true, shift: true }))).toBe('redo')
    expect(commandFor(press('y', { ctrl: true }))).toBe('redo')
    expect(commandFor(press('a', { ctrl: true }))).toBe('selectAll')
    expect(commandFor(press('d', { ctrl: true }))).toBe('duplicate')
    expect(commandFor(press('Delete', { code: 'Delete' }))).toBe('delete')
    expect(commandFor(press('Backspace', { code: 'Backspace' }))).toBe('delete')
    expect(commandFor(press('Escape', { code: 'Escape' }))).toBe('escape')
  })

  it('goes by the letter typed, so Z and Y are right on a German keyboard', () => {
    expect(commandFor(press('z', { code: 'KeyY', ctrl: true }))).toBe('undo')
    expect(commandFor(press('y', { code: 'KeyZ', ctrl: true }))).toBe('redo')
  })

  it('goes by position on a keyboard that types no Latin letters', () => {
    expect(commandFor(press('я', { code: 'KeyZ', ctrl: true }))).toBe('undo')
    expect(commandFor(press('к', { code: 'KeyR' }))).toEqual({ tool: 'roundedRect' })
  })

  it('copes with a key event with no position', () => {
    expect(commandFor(press('d', { code: '', ctrl: true }))).toBe('duplicate')
  })

  it('reads brackets by position, since Shift changes the character', () => {
    expect(commandFor(press(']', { code: 'BracketRight', ctrl: true }))).toBe('bringForward')
    expect(commandFor(press('}', { code: 'BracketRight', ctrl: true, shift: true }))).toBe('bringToFront')
    expect(commandFor(press('[', { code: 'BracketLeft', ctrl: true }))).toBe('sendBackward')
    expect(commandFor(press('{', { code: 'BracketLeft', ctrl: true, shift: true }))).toBe('sendToBack')
  })

  it('maps the view commands', () => {
    expect(commandFor(press('!', { code: 'Digit1', shift: true }))).toBe('fit')
    expect(commandFor(press('0', { code: 'Digit0', ctrl: true }))).toBe('zoomTo100')
  })

  it('picks tools by plain letters only', () => {
    expect(commandFor(press('v'))).toEqual({ tool: 'select' })
    expect(commandFor(press('p'))).toEqual({ tool: 'pen' })
    expect(commandFor(press('h'))).toEqual({ tool: 'highlighter' })
    expect(commandFor(press('e'))).toEqual({ tool: 'eraser' })
    expect(commandFor(press('r'))).toEqual({ tool: 'roundedRect' })
    expect(commandFor(press('o'))).toEqual({ tool: 'ellipse' })
    expect(commandFor(press('a'))).toEqual({ tool: 'arrow' })
    expect(commandFor(press('l'))).toEqual({ tool: 'line' })
    expect(commandFor(press('t'))).toEqual({ tool: 'text' })
    expect(commandFor(press('n'))).toEqual({ tool: 'stickyNote' })
    expect(commandFor(press('V', { shift: true }))).toBeNull()
  })

  it('opens the image picker', () => {
    expect(commandFor(press('i'))).toBe('addImage')
  })

  it('leaves copy, cut and paste to the clipboard events', () => {
    expect(commandFor(press('c', { ctrl: true }))).toBeNull()
    expect(commandFor(press('x', { ctrl: true }))).toBeNull()
    expect(commandFor(press('v', { ctrl: true }))).toBeNull()
  })

  it('leaves everything else alone', () => {
    expect(commandFor(press('q'))).toBeNull()
    expect(commandFor(press('q', { ctrl: true }))).toBeNull()
    expect(commandFor(press('C', { ctrl: true, shift: true }))).toBeNull() // devtools
    expect(commandFor(press('z', { ctrl: true, alt: true }))).toBeNull()
  })
})
