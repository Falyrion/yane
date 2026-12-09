import { WHITEBOARD_INITIAL_CONTENT } from '@/features/pages'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'

// The canonical empty board.
export const EMPTY_SCENE_JSON = WHITEBOARD_INITIAL_CONTENT

// A board has no background setting: it always uses the theme's. Older boards may
// still have `background: 'light' | 'dark'` here; it's kept on save and ignored.
export interface BoardSettings {
  showGrid?: boolean
  snapToGrid?: boolean // moving and resizing snap to the grid, shown or not
}

// A board's content.json. Anything this build doesn't know about, on the scene or
// on its items, stays on these objects and so gets written back on save.
export interface Scene {
  version: 1
  settings: BoardSettings
  items: BoardItem[]
}

// Whether a parsed content.json is a whiteboard scene of a version this build
// understands.
export function isScene(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const scene = value as Record<string, unknown>
  return scene.version === 1 && Array.isArray(scene.items)
}

// Reads content.json text that isScene has already accepted.
export function parseScene(text: string): Scene {
  const scene = JSON.parse(text) as Scene
  if (!scene.settings || typeof scene.settings !== 'object') scene.settings = {}
  return scene
}

export function serializeScene(scene: Scene): string {
  return JSON.stringify(scene)
}
