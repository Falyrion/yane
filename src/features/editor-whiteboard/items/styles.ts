import { SHAPE_FONT_SIZE } from '@/features/editor-whiteboard/items/shapes'
import { STICKY_NOTE_COLORS, STICKY_NOTE_FONT_SIZE } from '@/features/editor-whiteboard/items/stickyNote'
import { DEFAULT_FONT_SIZE, UNSET_FONT_SIZE } from '@/features/editor-whiteboard/items/text'
import type { ItemStyle, StyleGroup } from '@/features/editor-whiteboard/items/types'

// What can be styled on each group of items. The settings panel draws its controls
// from these lists, so a new setting is one more entry here, plus whatever draws it.

// One value a setting can take. Null means the setting is off, as with no fill.
export type StyleOption = string | number | null

export interface StyleSetting {
  field: keyof ItemStyle // the field on the item
  label: string // the translation key of its name
  none?: string // the translation key of the null option's name, where there is one
  noneMark?: 'auto' // how the null option looks: a slashed circle for "none", unless it means "automatic"
  control: 'color' | 'size' | 'lineStyle' | 'corners' | 'slider'
  options: readonly StyleOption[] // none for a slider, which has a range instead
  unset: StyleOption // what an item without this field is drawn with
  range?: { min: number, max: number }
}

const COLORS = [
  '#ffffff', // White
  '#e0e0e0', // Default grey
  '#ef4444', // Red
  '#f97316', // Orange
  '#eab308', // Yellow
  '#22c55e', // Green
  '#14b8a6', // Teal
  '#3b82f6', // Blue
  '#6366f1', // Indigo
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#9ca3af', // Gray
  '#000000', // Black
]

const COLOR: StyleSetting = {
  field: 'stroke',
  label: 'editorWhiteboard.styles.color',
  control: 'color',
  unset: '#888888',
  options: COLORS,
}

const FILL: StyleSetting = {
  field: 'fill',
  label: 'editorWhiteboard.styles.fill',
  none: 'editorWhiteboard.styles.noFill',
  control: 'color',
  unset: null,
  options: [...COLORS, null],
}

// A frame around an image, in the line colors. Off by default, and at one width.
const BORDER: StyleSetting = {
  field: 'stroke',
  label: 'editorWhiteboard.styles.border',
  none: 'editorWhiteboard.styles.noBorder',
  control: 'color',
  unset: null,
  options: [...COLORS, null],
}

// An image's corners, rounded like the rounded rectangle's unless set square.
const CORNERS: StyleSetting = {
  field: 'corners',
  label: 'editorWhiteboard.styles.corners',
  control: 'corners',
  unset: 'rounded',
  options: ['rounded', 'square'],
}

const THICKNESS: StyleSetting = {
  field: 'strokeWidth',
  label: 'editorWhiteboard.styles.lineThickness',
  control: 'size',
  unset: 2,
  options: [1, 3, 5, 8, 14],
}

const LINE_STYLE: StyleSetting = {
  field: 'lineStyle',
  label: 'editorWhiteboard.styles.lineStyle',
  control: 'lineStyle',
  unset: 'solid',
  options: ['solid', 'dashed', 'dotted'],
}

const STICKY_NOTE_COLOR: StyleSetting = {
  field: 'fill',
  label: 'editorWhiteboard.styles.color',
  control: 'color',
  unset: STICKY_NOTE_COLORS[0],
  options: STICKY_NOTE_COLORS,
}

// A colour option that stands for "a different one of the others each time". It's only
// offered for what the tool draws next, never for an item that's already there.
export const RANDOM_COLOR = 'random'

const STICKY_NOTE_TOOL_COLOR: StyleSetting = {
  ...STICKY_NOTE_COLOR,
  options: [RANDOM_COLOR, ...STICKY_NOTE_COLORS],
}

// The settings for what a tool draws next, which may offer more than an item's do.
export function toolSettings(settings: readonly StyleSetting[]): readonly StyleSetting[] {
  return settings.map((setting) => (setting === STICKY_NOTE_COLOR ? STICKY_NOTE_TOOL_COLOR : setting))
}

const HIGHLIGHTER_COLOR: StyleSetting = {
  ...COLOR,
  options: [
    '#facc15', // Yellow
    '#4ade80', // Green
    '#f472b6', // Pink
    '#38bdf8', // Blue
    '#fb923c', // Orange
  ],
}

const HIGHLIGHTER_THICKNESS: StyleSetting = { ...THICKNESS, options: [12, 18, 24, 36] }

// Any size in a range, rather than a few to pick from. A sticky note's text has less
// room, so its range is narrower.
const TEXT_FONT_SIZE: StyleSetting = {
  field: 'fontSize',
  label: 'editorWhiteboard.styles.fontSize',
  control: 'slider',
  unset: UNSET_FONT_SIZE,
  options: [],
  range: { min: 8, max: 96 },
}

const STICKY_NOTE_FONT_SIZE_SETTING: StyleSetting = {
  ...TEXT_FONT_SIZE,
  unset: STICKY_NOTE_FONT_SIZE,
  range: { min: 10, max: 40 },
}

// The text in a shape: its size, and a colour, or else one picked to read on the fill.
// Only a shape with text shows these (see BoardSession.styleSettings).
const SHAPE_TEXT_SIZE: StyleSetting = {
  ...TEXT_FONT_SIZE,
  unset: SHAPE_FONT_SIZE,
  range: { min: 8, max: 72 },
}

const TEXT_COLOR: StyleSetting = {
  field: 'textColor',
  label: 'editorWhiteboard.styles.textColor',
  none: 'editorWhiteboard.styles.autoTextColor',
  noneMark: 'auto',
  control: 'color',
  unset: null,
  options: [null, ...COLORS],
}

const SETTINGS: Record<StyleGroup, readonly StyleSetting[]> = {
  shape: [COLOR, FILL, THICKNESS, LINE_STYLE, SHAPE_TEXT_SIZE, TEXT_COLOR],
  connector: [COLOR, THICKNESS, LINE_STYLE],
  pen: [COLOR, THICKNESS, LINE_STYLE],
  highlighter: [HIGHLIGHTER_COLOR, HIGHLIGHTER_THICKNESS],
  text: [COLOR, TEXT_FONT_SIZE],
  stickyNote: [STICKY_NOTE_COLOR, STICKY_NOTE_FONT_SIZE_SETTING],
  image: [BORDER, CORNERS],
  pageReference: [],
}

// What each group's next new item is drawn with.
export interface GroupStyles {
  shape: ItemStyle
  connector: ItemStyle
  pen: ItemStyle
  highlighter: Pick<ItemStyle, 'stroke' | 'strokeWidth'>
  text: Pick<ItemStyle, 'stroke'> & { fontSize: number }
  stickyNote: { fill: string, fontSize: number } // a fill of RANDOM_COLOR picks one per note
  image: Partial<ItemStyle>
  pageReference: Partial<ItemStyle>
}

export function defaultStyles(): GroupStyles {
  const line: ItemStyle = { stroke: '#e0e0e0', strokeWidth: 3, lineStyle: 'solid' }
  return {
    shape: { ...line, fill: null },
    connector: { ...line },
    pen: { ...line },
    highlighter: { stroke: '#facc15', strokeWidth: 24 },
    text: { stroke: line.stroke, fontSize: DEFAULT_FONT_SIZE },
    stickyNote: { fill: RANDOM_COLOR, fontSize: STICKY_NOTE_FONT_SIZE },
    image: {},
    pageReference: {},
  }
}

// This group's version of a setting: the same one, or for a slider, one on the same
// field, which may have another range.
function counterpart(group: StyleGroup, setting: StyleSetting): StyleSetting | undefined {
  return SETTINGS[group].find((own) => own === setting || (own.control === 'slider' && setting.control === 'slider' && own.field === setting.field))
}

// The settings every one of these groups has, in the first group's order. A slider
// they share only goes as far as all their ranges do.
export function sharedSettings(groups: Iterable<StyleGroup>): readonly StyleSetting[] {
  const [first, ...rest] = groups
  if (!first) return []
  const shared: StyleSetting[] = []
  for (const setting of SETTINGS[first]) {
    const others = rest.map((group) => counterpart(group, setting))
    if (others.some((other) => !other)) continue
    if (others.every((other) => other === setting)) {
      shared.push(setting)
      continue
    }
    const ranges = [setting, ...others].map((own) => own!.range!)
    shared.push({ ...setting, range: { min: Math.max(...ranges.map((r) => r.min)), max: Math.min(...ranges.map((r) => r.max)) } })
  }
  return shared
}

// Only the part of a change that this group has settings for, with a slider's value
// kept within this group's range.
export function styleForGroup(group: StyleGroup, patch: Partial<ItemStyle>): Partial<ItemStyle> {
  const out: Record<string, unknown> = {}
  for (const { field, range } of SETTINGS[group]) {
    if (!(field in patch)) continue
    const value = patch[field]
    out[field] = range && typeof value === 'number' ? Math.min(Math.max(value, range.min), range.max) : value
  }
  return out as Partial<ItemStyle>
}
