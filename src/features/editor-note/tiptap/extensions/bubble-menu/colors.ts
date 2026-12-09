// Shared color palette for the text-color and background-color controls in the
// bubble menu. Chosen to stay legible on the dark editor background.
export interface ColorSwatch {
  name: string // the translation key of its name
  value: string
}

export const editorColors: ColorSwatch[] = [
  { name: 'common.colors.red', value: '#ef4444' },
  { name: 'common.colors.orange', value: '#f97316' },
  { name: 'common.colors.yellow', value: '#eab308' },
  { name: 'common.colors.green', value: '#22c55e' },
  { name: 'common.colors.teal', value: '#14b8a6' },
  { name: 'common.colors.blue', value: '#3b82f6' },
  { name: 'common.colors.indigo', value: '#6366f1' },
  { name: 'common.colors.purple', value: '#a855f7' },
  { name: 'common.colors.pink', value: '#ec4899' },
  { name: 'common.colors.gray', value: '#9ca3af' },
]
