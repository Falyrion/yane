import { TableKit } from '@tiptap/extension-table'

/**
 * The editor's table support. TableKit bundles the four nodes a table needs
 * (`table`, `tableRow`, `tableHeader`, `tableCell`) so registering this one
 * extension is enough.
 *
 * `resizable` turns on the drag handles between columns (ProseMirror's column
 * resizing). Cells then carry an explicit `colwidth`, which the styling in
 * theme/main.css renders via the <colgroup> TableKit injects.
 */
export const Table = TableKit.configure({
  table: { resizable: true },
})
