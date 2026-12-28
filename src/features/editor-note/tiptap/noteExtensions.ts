import type { AnyExtension } from '@tiptap/core'
import StarterKit, { type StarterKitOptions } from '@tiptap/starter-kit'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { TextStyle, Color } from '@tiptap/extension-text-style'
import { TaskList } from '@tiptap/extension-list'
import TextAlign from '@tiptap/extension-text-align'

// Lists that also join a matching list right below when typed (see list-join).
import { BulletList, OrderedList, TaskItem } from './extensions/list-join/ListJoin'
import { BackgroundColor } from './extensions/background-color/BackgroundColor'
import { Callout } from './extensions/callout/Callout'
import { CodeBlock } from './extensions/code-block/CodeBlock'
import { Column, ColumnList, NoteDocument } from './extensions/columns/Columns'
import { Emoji } from './extensions/emoji/Emoji'
import { Image } from './extensions/image/Image'
import { Mathematics } from './extensions/math/Mathematics'
import { MermaidBlock } from './extensions/mermaid-block/MermaidBlock'
import { PdfBlock } from './extensions/pdf-block/PdfBlock'
import { HtmlBlock } from './extensions/html-block/HtmlBlock'
import { Spoiler } from './extensions/spoiler/Spoiler'
import { Table } from './extensions/table/Table'
import { TocBlock } from './extensions/table-of-contents/TocBlock'
import { WhiteboardBlock } from './extensions/whiteboard-block/WhiteboardBlock'
import { TimelineBlock } from './extensions/timeline-block/TimelineBlock'
import { PageReference } from './extensions/page-reference/PageReference'

// The extensions that make up a note's document: every node, mark and attribute a
// note's body can hold, and how each is read from and written to Markdown. The
// editor adds its tools on top of these (drag handles, menus, placeholders, ...),
// and the Markdown import parses with them alone, so a page it creates holds
// exactly what the editor can open.
//
// Their order is the schema's: it decides which mark wraps which and which parse
// rule wins. Keep new nodes and marks in here, in the editor's order.
export function noteExtensions(options: { dropcursor?: StarterKitOptions['dropcursor'] } = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      // Replaced by NoteDocument (added below), which also takes columns.
      document: false,

      // Disable startkit codeblock. We use the extension CodeBlockLowlight
      // for more controll and functionalities.
      codeBlock: false,

      // Replaced by the versions in list-join (added below), which also join a
      // new list with a matching list right below it.
      bulletList: false,
      orderedList: false,

      // How the drop indicator looks, which only the editor shows.
      ...(options.dropcursor !== undefined ? { dropcursor: options.dropcursor } : {}),
    }),

    // The note itself, and blocks side by side in it (see extensions/columns).
    NoteDocument,
    ColumnList,
    Column,

    // Textstyling
    Subscript,  // Extension for subscript
    Superscript,  // Extension for superscript
    TextStyle,  // Extension for textcolor and background color
    Color,
    BackgroundColor,  // Drawn as a text marker's stroke (see extensions/background-color)
    // Text hidden behind a bar until clicked, set from the bubble menu (see extensions/spoiler).
    Spoiler,

    CodeBlock,
    Emoji,
    Table,

    // A quote-like box with an emoji in its own column on the left; the Vue
    // node view holds the emoji picker (see extensions/callout).
    Callout,

    // Block images. `Image` is the base image node with a Vue node view that
    // resolves our stored `<uuid>.<ext>` file name in media/images/ to a loadable
    // asset URL (see extensions/image).
    Image,

    // A PDF icon and an editable name. Clicking the icon opens the PDF, stored in
    // media/pdf/, in the system's viewer (see extensions/pdf-block).
    PdfBlock,

    // A user's own HTML file with its scripts, in a sandboxed iframe, stored in
    // media/html/. Only the slash menu adds one (see extensions/html-block).
    HtmlBlock,

    // Inline + block math equations rendered with KaTeX. Registers the
    // `inlineMath` ($$…$$) and `blockMath` ($$$…$$$) nodes; blockMath has a Vue
    // node view for click-to-edit LaTeX (see extensions/math).
    ...Mathematics,

    // Diagrams drawn by Mermaid from their text source, click-to-edit like a block
    // equation. Mermaid itself loads with the first diagram (see extensions/mermaid-block).
    MermaidBlock,

    // In-document table-of-contents block; renders the same heading list inline
    // (see extensions/table-of-contents/TocBlock).
    TocBlock,

    // Konva-backed drawing block. Atom node whose Vue node view hosts the
    // editor-agnostic WhiteboardBlockCanvas; the scene is stored apart from the
    // note's body, as a board of its page (see extensions/whiteboard-block).
    WhiteboardBlock,

    // Timeline of coloured bars over days to hundreds of millions of years. Atom
    // node whose items live in its attributes; the editor-agnostic TimelineView
    // draws it (see extensions/timeline-block).
    TimelineBlock,

    // Non-owning link block to another page. Stores only the target pageId and
    // resolves its title/icon from the index at render (see extensions/page-reference).
    PageReference,

    // Checkbox to-do lists. `nested: true` lets a task item hold a nested task
    // list (so Tab indents to-dos the same way it does bullet/numbered lists).
    BulletList,
    OrderedList,
    TaskList,
    TaskItem.configure({ nested: true }),

    // Block alignment (left/center/right/justify) as a `textAlign` attribute on
    // headings and paragraphs. Adds setTextAlign/toggleTextAlign commands and
    // Mod-Shift-L/E/R/J shortcuts.
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
  ]
}
