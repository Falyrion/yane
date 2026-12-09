import type { ToolName } from '@/features/editor-whiteboard/tools/boardSession'

// Tools that share one toolbar button. The button shows the last one used, and its
// flyout picks between them while one of them is active.

export interface ToolChoice {
  value: ToolName
  label: string // the translation key of its name
}

// The first one is what the button draws until another is picked.
export const SHAPES: ToolChoice[] = [
  { value: 'roundedRect', label: 'editorWhiteboard.tools.roundedRect' },
  { value: 'rect', label: 'editorWhiteboard.tools.rect' },
  { value: 'ellipse', label: 'editorWhiteboard.tools.ellipse' },
  { value: 'triangle', label: 'editorWhiteboard.tools.triangle' },
  { value: 'diamond', label: 'editorWhiteboard.tools.diamond' },
  { value: 'hexagon', label: 'editorWhiteboard.tools.hexagon' },
  { value: 'star', label: 'editorWhiteboard.tools.star' },
]

export const LINES: ToolChoice[] = [
  { value: 'arrow', label: 'editorWhiteboard.tools.arrow' },
  { value: 'doubleArrow', label: 'editorWhiteboard.tools.doubleArrow' },
  { value: 'line', label: 'editorWhiteboard.tools.line' },
]

export const isShapeTool = (tool: ToolName) => SHAPES.some((shape) => shape.value === tool)
export const isLineTool = (tool: ToolName) => LINES.some((line) => line.value === tool)
