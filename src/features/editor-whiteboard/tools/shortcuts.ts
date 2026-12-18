import type { ToolName } from '@/features/editor-whiteboard/tools/boardSession'

// The board's keyboard shortcuts. Listed in the README too.

export type BoardCommand =
  | 'undo' | 'redo'
  | 'selectAll' | 'delete' | 'escape'
  | 'duplicate' | 'addImage'
  | 'bringToFront' | 'sendToBack' | 'bringForward' | 'sendBackward'
  | 'fit' | 'zoomTo100'
  | 'editText'
  | { tool: ToolName }

type KeyInput = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

const TOOL_KEYS: Record<string, ToolName> = {
  v: 'select',
  p: 'pen',
  h: 'highlighter',
  e: 'eraser',
  r: 'roundedRect',
  o: 'ellipse',
  a: 'arrow',
  l: 'line',
  t: 'text',
  n: 'stickyNote',
}

// The letter a key stands for. It goes by what the key types, since Z and Y swap
// places on a German keyboard, and only falls back to its position on a keyboard that
// doesn't type Latin letters.
function letterOf({ key, code }: KeyInput): string | null {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase()
  return /^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : null
}

// Copy, cut and paste aren't here: they come as clipboard events, which can also see
// what the system clipboard holds. Brackets and digits go by position, since Shift
// changes what `key` reports for them.
export function commandFor(event: KeyInput): BoardCommand | null {
  if (event.altKey) return null
  const mod = event.ctrlKey || event.metaKey
  const { code, shiftKey: shift } = event
  const letter = letterOf(event)

  if (mod) {
    switch (letter) {
      case 'z': return shift ? 'redo' : 'undo'
      case 'y': return 'redo'
      case 'a': return shift ? null : 'selectAll'
      case 'd': return shift ? null : 'duplicate'
    }
    if (code === 'BracketRight') return shift ? 'bringToFront' : 'bringForward'
    if (code === 'BracketLeft') return shift ? 'sendToBack' : 'sendBackward'
    return code === 'Digit0' && !shift ? 'zoomTo100' : null
  }

  if (event.key === 'Delete' || event.key === 'Backspace') return 'delete'
  if (event.key === 'Escape') return 'escape'
  if (event.key === 'Enter') return shift ? null : 'editText'
  if (shift) return code === 'Digit1' ? 'fit' : null
  if (letter === 'i') return 'addImage'
  const tool = letter ? TOOL_KEYS[letter] : undefined
  return tool ? { tool } : null
}
