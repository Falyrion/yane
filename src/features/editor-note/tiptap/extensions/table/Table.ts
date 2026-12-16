import { Extension } from '@tiptap/core'
import {
  TableKit,
  TableCell,
  TableHeader,
  Table as TableNode,
  renderTableToMarkdown,
} from '@tiptap/extension-table'

/**
 * The editor's table support. TableKit bundles the four nodes a table needs
 * (`table`, `tableRow`, `tableHeader`, `tableCell`). Its two cell nodes are
 * swapped for versions with the extra attributes below, so registering this one
 * extension is still enough. The table node is swapped too, so that a `|` in a
 * cell's text is escaped when it is written to Markdown (see escapeCellPipes).
 *
 * `resizable` turns on the drag handles between columns (ProseMirror's column
 * resizing). Cells then carry an explicit `colwidth`, which the styling in
 * style/main.css renders via the <colgroup> TableKit injects.
 *
 * Cell attributes, set from the table controls' Color and Alignment menus:
 *   - `align` (left | center | right): horizontal alignment. Built into
 *     TableKit, which also writes it to Markdown as the column's alignment.
 *   - `verticalAlign` (top | middle | bottom): added here.
 *   - `backgroundColor` (a CSS color): added here. Rendered as a custom
 *     property, not a plain background, so the stylesheet can tone the swatch
 *     down behind text (see "Tables" in style/main.css).
 */

export type CellVerticalAlign = 'top' | 'middle' | 'bottom'

const VERTICAL_ALIGNS: readonly string[] = ['top', 'middle', 'bottom']

export function normalizeVerticalAlign(value: unknown): CellVerticalAlign | null {
  return typeof value === 'string' && VERTICAL_ALIGNS.includes(value) ? (value as CellVerticalAlign) : null
}

// The attributes both cell nodes gain. A function, so each node gets its own
// objects.
function extraCellAttributes() {
  return {
    verticalAlign: {
      default: null,
      parseHTML: (element: HTMLElement) =>
        normalizeVerticalAlign(element.getAttribute('data-vertical-align') || element.style.verticalAlign),
      renderHTML: (attributes: Record<string, unknown>) => {
        const value = normalizeVerticalAlign(attributes.verticalAlign)
        return value ? { 'data-vertical-align': value, style: `vertical-align: ${value}` } : {}
      },
    },
    backgroundColor: {
      default: null,
      parseHTML: (element: HTMLElement) => element.getAttribute('data-background-color') || null,
      renderHTML: (attributes: Record<string, unknown>) => {
        const value = attributes.backgroundColor
        if (typeof value !== 'string' || !value) return {}
        return { 'data-background-color': value, style: `--note-table-cell-background: ${value}` }
      },
    },
  }
}

const NoteTableCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...extraCellAttributes() }
  },
})

const NoteTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...extraCellAttributes() }
  },
})

// A cell's Markdown with each bare `|` escaped as `\|`, which GFM reads as a pipe in
// the text instead of the end of the cell. Escapes already there (`\|`, `\\`) are
// kept as they are. TableKit only does this inside code spans, so text like `a|b`
// or a spoiler's `||` would otherwise split the cell.
export function escapeCellPipes(markdown: string): string {
  return markdown.replace(/\\[\s\S]|\|/g, (match) => (match === '|' ? '\\|' : match))
}

const NoteTableNode = TableNode.extend({
  renderMarkdown: (node, h) =>
    renderTableToMarkdown(node, {
      ...h,
      renderChildren: (nodes, separator) => escapeCellPipes(h.renderChildren(nodes, separator)),
    }),
})

/** The cell attributes the controls can reset ("clear contents and formatting"). */
export const CELL_FORMAT_ATTRS = ['align', 'verticalAlign', 'backgroundColor'] as const

export const Table = Extension.create({
  name: 'noteTable',

  addExtensions() {
    return [
      TableKit.configure({
        table: false,
        tableCell: false,
        tableHeader: false,
      }),
      NoteTableNode.configure({ resizable: true }),
      NoteTableCell,
      NoteTableHeader,
    ]
  },
})
