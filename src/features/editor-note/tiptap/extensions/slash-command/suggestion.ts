// -----------------------------------------------------------------------
// Slash-command suggestion config
//
// This is the object handed to @tiptap/suggestion. It defines:
//   - which items exist and how they filter against the typed query
//   - what happens when an item is chosen (its `command`)
//   - how the popup is rendered (a Vue component, positioned by the plugin)
//
// The v3 suggestion utility owns positioning: `props.mount(element)` appends
// the element to <body>, anchors it to the cursor, and repositions it on
// scroll/resize. It returns an `unmount()` we call on exit.
// -----------------------------------------------------------------------

import { nextTick } from 'vue'
import { VueRenderer } from '@tiptap/vue-3'
import { findParentNode } from '@tiptap/core'
import type { CommandProps, Editor, Range } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { canJoin } from '@tiptap/pm/transform'
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion'
import { exitSuggestion } from '@tiptap/suggestion'

import SlashCommandList from './SlashCommandList.vue'
import { formatDate, formatDateTime, formatTime } from '@/shared/time/dateTime'
import { i18n } from '@/shared/i18n'
import { OPEN_SPECIAL_CHARACTERS, OPEN_PAGE_LINK } from '@/features/editor-note/tiptap/events'
import { suggestionPlacement } from '@/features/editor-note/tiptap/menuPlacement'
import { insertFiles } from '@/features/editor-note/tiptap/extensions/file-handler/fileHandler'
import { useCodeBlockLanguageStore } from '@/features/editor-note/tiptap/extensions/code-block/codeBlockLanguageStore'
import { canSetColumns } from '@/features/editor-note/tiptap/extensions/columns/Columns'
import { EXAMPLE_DIAGRAM } from '@/features/editor-note/tiptap/extensions/mermaid-block/exampleDiagram'
import { useFilesStore, useFileTreeCollapse } from '@/features/pages'
import type { PageType } from '@/features/pages'
import { currentPageUuid, openPage } from '@/features/editor-note/tiptap/extensions/page-context/PageContext'

// Slash "New page" and "New canvas": create a new child page under the page currently
// open in the editor, drop a reference block to it, and open the new page. Navigating after
// the insert lets useContentFile flush the parent (now holding the reference) to
// disk before it loads the child. nextTick ensures the inserted block has reached
// the page content before the route switches. The "/query" is deleted before
// waiting for the new page's files, while `range` is still accurate. If the
// editor has moved on by the time the file is written, the child stays in the tree
// but gets no reference, since that would land in whichever page is open now.
async function createChildPage(editor: Editor, range: Range, type: PageType) {
  const parentUuid = currentPageUuid(editor)
  if (!parentUuid) return

  editor.chain().focus().deleteRange(range).run()

  const child = await useFilesStore().addChildPage(parentUuid, type)
  if (!child) return

  useFileTreeCollapse().expand(parentUuid) // reveal the new child in the sidebar
  if (editor.isDestroyed || currentPageUuid(editor) !== parentUuid) return

  editor.chain().focus().insertPageReference(child.uuid).run()
  nextTick(() => openPage(editor, child.uuid))
}

// Open a native file picker for `accept` (images or PDFs), store each chosen file
// in media/, and insert a block image or PDF block referencing
// its stored file, the same way a drop does (see insertFiles). Kept out of the item
// list so the command entries stay one-liners.
function pickAndInsertFiles(editor: Editor, accept: string) {
  if (!currentPageUuid(editor)) return

  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.multiple = true

  input.addEventListener('change', () => {
    void insertFiles(editor, Array.from(input.files ?? []))
  })

  input.click()
}

// Slash "Alphabetical List" and "Roman List": an ordered list with type 'a' (a., b.,
// c.) or 'i' (i., ii., iii.), based on the list the caret is in, closest first:
//   - none, or a checklist: wrap in a new list of that type. The type is set from the
//     start, so it only merges with a list of the same type right next to it, never
//     with a numbered one (toggleOrderedList() and then setting the type would turn a
//     numbered list above into letters as well);
//   - a list of that type already: remove it, like "Numbered List" does for its own list;
//   - a bullet list or another ordered list: turn that one list into this type, joined
//     with a list of the same type right before or after it so the markers run on.
function toggleTypedList(type: 'a' | 'i') {
  return ({ tr, state, commands }: CommandProps): boolean => {
    const list = findParentNode((node) =>
      ['bulletList', 'orderedList', 'taskList'].includes(node.type.name),
    )(tr.selection)

    if (!list || list.node.type.name === 'taskList') {
      return commands.toggleList('orderedList', 'listItem', false, { type })
    }
    if (list.node.type.name === 'orderedList' && list.node.attrs.type === type) {
      return commands.toggleOrderedList()
    }

    const attrs = list.node.type.name === 'orderedList' ? list.node.attrs : {}
    tr.setNodeMarkup(list.pos, state.schema.nodes.orderedList, { ...attrs, type })

    // The list after first, so the list's own position stays valid for the one before.
    const isSameType = (node: ProseMirrorNode | null | undefined) =>
      node?.type.name === 'orderedList' && node.attrs.type === type
    const after = list.pos + list.node.nodeSize
    if (isSameType(tr.doc.resolve(after).nodeAfter) && canJoin(tr.doc, after)) tr.join(after)
    if (isSameType(tr.doc.resolve(list.pos).nodeBefore) && canJoin(tr.doc, list.pos)) tr.join(list.pos)
    return true
  }
}

// What new columns start with: "Column 1", "Column 2", ...
function columnTexts(count: number): string[] {
  return Array.from({ length: count }, (_, i) => i18n.global.t('editorNote.columns.text', { number: i + 1 }))
}

export interface SlashCommandItem {
  // The translation key of the entry's name.
  title: string
  // SVG path data (the `d` attribute) for this block's icon, drawn by
  // SlashCommandList in a 0 -960 960 960 viewBox (Material Symbols).
  icon: string
  // The group this entry belongs to. SlashCommandList shows the section's title
  // above its first entry and a divider between sections. Entries of one section
  // must sit next to each other in `items`, or its title appears twice.
  section: string
  // Extra English words the entry is found by, in any language.
  keywords?: string[]
  // The view box of `icon`, where it isn't the one most of these are drawn in.
  iconViewBox?: string
  // Whether the entry is offered where the caret is. Always offered without it.
  isAvailable?: (editor: Editor) => boolean
  command: (props: { editor: Editor; range: Range }) => void
}

// The available blocks. Every command first deletes the "/query" text (the
// suggestion `range`) and then applies the block to the now-empty line.
const items: SlashCommandItem[] = [

  // -----------------------------------------------------------------------
  // Section 'Pages'
  // -----------------------------------------------------------------------

  // Add note page
  {
    title: 'editorNote.slashCommand.items.newPage',
    section: 'editorNote.slashCommand.sections.pages',
    // icon: 'M320-240h320v-80H320v80Zm0-160h320v-80H320v80ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM240-800v200-200 640-640Z',
    icon: 'M11,18h2V15h3V13H13V10H11v3H8v2h3v3ZM6,22q-0.82,0-1.41-0.59T4,20V4Q4,3.17 4.59,2.59T6,2h8l6,6V20q0,0.82-0.59,1.41T18,22H6ZM13,9V4H6V20H18V9H13ZM6,4V9V4V9V20V4Z',
    iconViewBox: '0 0 24 24',
    keywords: ['page', 'subpage', 'child', 'nested', 'new', 'note'],
    command: ({ editor, range }) => createChildPage(editor, range, 'note'),
  },

  // Add canvas
  {
    title: 'editorNote.slashCommand.items.newCanvas',
    section: 'editorNote.slashCommand.sections.pages',
    icon: 'M12.48,16.83l8.38-8.38l-1.3-1.3l-8.38,8.38l1.3,1.3ZM5.95,19q-2.5-0.13-3.73-1.05T1,15.28q0-1.63 1.34-2.64t3.71-1.21q0.97-0.07 1.46-0.31Q8,10.88 8,10.45Q8,9.8 7.26,9.48T4.83,9L5,7Q7.58,7.2 8.79,8.04T10,10.45q0,1.32-0.96,2.07q-0.96,0.75-2.84,0.9q-1.6,0.13-2.4,0.59T3,15.28q0,0.87 0.7,1.26T6.05,17l-0.1,2Zm7,0.18L8.83,15.05L18.38,5.5Q18.88,5 19.56,5t1.19,0.5L22.5,7.25Q23,7.75 23,8.44T22.5,9.63l-9.55,9.55ZM8.98,20q-0.42,0.1-0.75-0.23T8,19.02l0.83-3.97l4.13,4.13L8.98,20Z',
    iconViewBox: '0 0 24 24',
    keywords: ['whiteboard', 'canvas', 'board', 'subpage', 'child', 'new', 'page'],
    command: ({ editor, range }) => createChildPage(editor, range, 'whiteboard'),
  },

  // Link existing page
  {
    title: 'editorNote.slashCommand.items.linkPage',
    section: 'editorNote.slashCommand.sections.pages',
    icon: 'M400-280h160v-80H400v80Zm0-160h280v-80H400v80ZM280-600h400v-80H280v80Zm200 120ZM265-80q-79 0-134.5-55.5T75-270q0-57 29.5-102t77.5-68H80v-80h240v240h-80v-97q-37 8-61 38t-24 69q0 46 32.5 78t77.5 32v80Zm135-40v-80h360v-560H200v160h-80v-160q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H400Z',
    keywords: ['link', 'reference', 'mention', 'existing', "page", "note", "canvas", "whiteboard"],
    command: ({ editor, range }) => {
      // Drop the "/query", then signal the Vue layer to open the page picker at
      // the caret (see features/page-reference/EditorPageLink).
      editor.chain().focus().deleteRange(range).run()
      editor.view.dom.dispatchEvent(new CustomEvent(OPEN_PAGE_LINK))
    },
  },

  // -----------------------------------------------------------------------
  // Section 'Text & Structure'
  // -----------------------------------------------------------------------

  // Headings
  {
    title: 'editorNote.slashCommand.items.heading1',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M200-280v-400h80v160h160v-160h80v400h-80v-160H280v160h-80Zm480 0v-320h-80v-80h160v400h-80Z',
    keywords: ['h1', 'title', 'heading'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 1 }).run(),
  },
  {
    title: 'editorNote.slashCommand.items.heading2',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M120-280v-400h80v160h160v-160h80v400h-80v-160H200v160h-80Zm400 0v-160q0-33 23.5-56.5T600-520h160v-80H520v-80h240q33 0 56.5 23.5T840-600v80q0 33-23.5 56.5T760-440H600v80h240v80H520Z',
    keywords: ['h2', 'subheading', 'heading'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 2 }).run(),
  },
  {
    title: 'editorNote.slashCommand.items.heading3',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M120-280v-400h80v160h160v-160h80v400h-80v-160H200v160h-80Zm400 0v-80h240v-80H600v-80h160v-80H520v-80h240q33 0 56.5 23.5T840-600v240q0 33-23.5 56.5T760-280H520Z',
    keywords: ['h3', 'subheading', 'heading'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setNode('heading', { level: 3 }).run(),
  },

  // Divider
  {
    title: 'editorNote.slashCommand.items.divider',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M160-440v-80h640v80H160Z',
    keywords: ['hr', 'divider', 'rule', 'separator'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
  },

  // 2 columns
  {
    title: 'editorNote.slashCommand.items.columns2',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M5,20q-0.82,0-1.41-0.59T3,18V6Q3,5.18 3.59,4.59T5,4H19q0.83,0 1.41,0.59Q21,5.18 21,6V18q0,0.83-0.59,1.41T19,20H5Zm0-2h6V6H5V18Zm8,0h6V6H13V18Z',
    iconViewBox: '0 0 24 24',
    keywords: ['columns', 'layout', 'side by side', 'split'],
    isAvailable: canSetColumns,
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setColumns(columnTexts(2)).run(),
  },

  // 3 columns
  {
    title: 'editorNote.slashCommand.items.columns3',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M5,20q-0.82,0-1.41-0.59T3,18V6Q3,5.18 3.59,4.59T5,4H19q0.83,0 1.41,0.59Q21,5.18 21,6V18q0,0.83-0.59,1.41T19,20H5Zm0-2H8.33V6H5V18Zm5.33,0h3.33V6H10.33V18Zm5.33,0H19V6H15.67V18Z',
    iconViewBox: '0 0 24 24',
    keywords: ['columns', 'layout', 'side by side', 'split'],
    isAvailable: canSetColumns,
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).setColumns(columnTexts(3)).run(),
  },

  // Emoji
  {
    title: 'editorNote.slashCommand.items.emoji',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M480-480Zm0 400q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q43 0 83 8.5t77 24.5v90q-35-20-75.5-31.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-32-6.5-62T776-600h86q9 29 13.5 58.5T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm320-600v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80ZM620-520q25 0 42.5-17.5T680-580q0-25-17.5-42.5T620-640q-25 0-42.5 17.5T560-580q0 25 17.5 42.5T620-520Zm-280 0q25 0 42.5-17.5T400-580q0-25-17.5-42.5T340-640q-25 0-42.5 17.5T280-580q0 25 17.5 42.5T340-520Zm263.5 221.5Q659-337 684-400H276q25 63 80.5 101.5T480-260q68 0 123.5-38.5Z',
    keywords: ['emoji', 'emoticon', 'smiley', 'reaction'],
    command: ({ editor, range }) =>
      // Delete the "/query" and insert ":" (exactly as typing ":" would) which
      // opens the emoji suggestion menu (see ../emoji).
      editor.chain().focus().deleteRange(range).insertContent(':').run(),
  },

  // Special character
  {
    title: 'editorNote.slashCommand.items.specialCharacter',
    section: 'editorNote.slashCommand.sections.text',
    icon: 'M120-120v-120h200q-84-45-132-125t-48-175q0-142 99-241t241-99q142 0 241 99t99 241q0 95-48 175T640-240h200v120H520v-204q78-14 129-75t51-141q0-92-64-156t-156-64q-92 0-156 64t-64 156q0 80 51 141t129 75v204H120Z',
    keywords: ['special', 'character', 'symbol', 'glyph'],
    command: ({ editor, range }) => {
      // Delete the "/query", then signal the Vue layer to open the special
      // character picker at the caret (see components/EditorSpecialCharacters).
      editor.chain().focus().deleteRange(range).run()
      editor.view.dom.dispatchEvent(new CustomEvent(OPEN_SPECIAL_CHARACTERS))
    },
  },

  // -----------------------------------------------------------------------
  // Section 'Lists & Data'
  // -----------------------------------------------------------------------

  // Lists
  {
    title: 'editorNote.slashCommand.items.bulletList',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M360-200v-80h480v80H360Zm0-240v-80h480v80H360Zm0-240v-80h480v80H360ZM200-160q-33 0-56.5-23.5T120-240q0-33 23.5-56.5T200-320q33 0 56.5 23.5T280-240q0 33-23.5 56.5T200-160Zm0-240q-33 0-56.5-23.5T120-480q0-33 23.5-56.5T200-560q33 0 56.5 23.5T280-480q0 33-23.5 56.5T200-400Zm-56.5-263.5Q120-687 120-720t23.5-56.5Q167-800 200-800t56.5 23.5Q280-753 280-720t-23.5 56.5Q233-640 200-640t-56.5-23.5Z',
    keywords: ['ul', 'bullet', 'unordered', 'list'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleBulletList().run(),
  },
  {
    title: 'editorNote.slashCommand.items.numberedList',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M120-80v-60h100v-30h-60v-60h60v-30H120v-60h120q17 0 28.5 11.5T280-280v40q0 17-11.5 28.5T240-200q17 0 28.5 11.5T280-160v40q0 17-11.5 28.5T240-80H120Zm0-280v-110q0-17 11.5-28.5T160-510h60v-30H120v-60h120q17 0 28.5 11.5T280-560v70q0 17-11.5 28.5T240-450h-60v30h100v60H120Zm60-280v-180h-60v-60h120v240h-60Zm180 440v-80h480v80H360Zm0-240v-80h480v80H360Zm0-240v-80h480v80H360Z',
    keywords: ['ol', 'ordered', 'numbered', 'list'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
  },
  {
    title: 'editorNote.slashCommand.items.alphabeticalList',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M120-80v-60h100v-30h-60v-60h60v-30H120v-60h120q17 0 28.5 11.5T280-280v40q0 17-11.5 28.5T240-200q17 0 28.5 11.5T280-160v40q0 17-11.5 28.5T240-80H120Zm0-280v-110q0-17 11.5-28.5T160-510h60v-30H120v-60h120q17 0 28.5 11.5T280-560v70q0 17-11.5 28.5T240-450h-60v30h100v60H120Zm60-280v-180h-60v-60h120v240h-60Zm180 440v-80h480v80H360Zm0-240v-80h480v80H360Zm0-240v-80h480v80H360Z',
    keywords: ['ol', 'ordered', 'alphabetical', 'letters', 'abc', 'list'],
    // Two steps: a chain's commands see the document as it was when the chain
    // started, so removing the list in the same chain as the delete would fail.
    command: ({ editor, range }) => {
      editor.chain().focus().deleteRange(range).run()
      editor.chain().focus().command(toggleTypedList('a')).run()
    },
  },
  {
    title: 'editorNote.slashCommand.items.romanList',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M120-80v-60h100v-30h-60v-60h60v-30H120v-60h120q17 0 28.5 11.5T280-280v40q0 17-11.5 28.5T240-200q17 0 28.5 11.5T280-160v40q0 17-11.5 28.5T240-80H120Zm0-280v-110q0-17 11.5-28.5T160-510h60v-30H120v-60h120q17 0 28.5 11.5T280-560v70q0 17-11.5 28.5T240-450h-60v30h100v60H120Zm60-280v-180h-60v-60h120v240h-60Zm180 440v-80h480v80H360Zm0-240v-80h480v80H360Zm0-240v-80h480v80H360Z',
    keywords: ['ol', 'ordered', 'roman', 'numerals', 'list'],
    // Two steps, for the same reason as "Alphabetical List" above.
    command: ({ editor, range }) => {
      editor.chain().focus().deleteRange(range).run()
      editor.chain().focus().command(toggleTypedList('i')).run()
    },
  },
  {
    title: 'editorNote.slashCommand.items.checklist',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M222-200 80-342l56-56 85 85 170-170 56 57-225 226Zm0-320L80-662l56-56 85 85 170-170 56 57-225 226Zm298 240v-80h360v80H520Zm0-320v-80h360v80H520Z',
    keywords: ['todo', 'task', 'checkbox', 'checklist', 'check', 'list'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleTaskList().run(),
  },
  {
    title: 'editorNote.slashCommand.items.table',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm240-240H200v160h240v-160Zm80 0v160h240v-160H520Zm-80-80v-160H200v160h240Zm80 0h240v-160H520v160ZM200-680h560v-80H200v80Z',
    keywords: ['table', 'grid', 'rows', 'columns', 'spreadsheet'],
    command: ({ editor, range }) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run(),
  },

  // Tables
  {
    title: 'editorNote.slashCommand.items.table4',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm240-240H200v160h240v-160Zm80 0v160h240v-160H520Zm-80-80v-160H200v160h240Zm80 0h240v-160H520v160ZM200-680h560v-80H200v80Z',
    keywords: ['table', 'grid', 'rows', 'columns', 'spreadsheet'],
    command: ({ editor, range }) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertTable({ rows: 4, cols: 4, withHeaderRow: true })
        .run(),
  },
  {
    title: 'editorNote.slashCommand.items.table5',
    section: 'editorNote.slashCommand.sections.lists',
    icon: 'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm240-240H200v160h240v-160Zm80 0v160h240v-160H520Zm-80-80v-160H200v160h240Zm80 0h240v-160H520v160ZM200-680h560v-80H200v80Z',
    keywords: ['table', 'grid', 'rows', 'columns', 'spreadsheet'],
    command: ({ editor, range }) =>
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertTable({ rows: 5, cols: 5, withHeaderRow: true })
        .run(),
  },

  // -----------------------------------------------------------------------
  // Section 'Callouts & References'
  // -----------------------------------------------------------------------

  // Table of content
  {
    title: 'editorNote.slashCommand.items.toc',
    section: 'editorNote.slashCommand.sections.references',
    icon: 'M120-240v-80h480v80H120Zm0-200v-80h720v80H120Zm0-200v-80h720v80H120Z',
    keywords: ['toc', 'table', 'outline', 'headings', 'contents'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertTocBlock().run(),
  },

  // Quote
  {
    title: 'editorNote.slashCommand.items.quote',
    section: 'editorNote.slashCommand.sections.references',
    icon: 'm228-240 92-160q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 23-5.5 42.5T458-480L320-240h-92Zm360 0 92-160q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 23-5.5 42.5T818-480L680-240h-92ZM362.5-517.5Q380-535 380-560t-17.5-42.5Q345-620 320-620t-42.5 17.5Q260-585 260-560t17.5 42.5Q295-500 320-500t42.5-17.5Zm360 0Q740-535 740-560t-17.5-42.5Q705-620 680-620t-42.5 17.5Q620-585 620-560t17.5 42.5Q655-500 680-500t42.5-17.5ZM680-560Zm-360 0Z',
    keywords: ['blockquote', 'quote', 'citation'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleBlockquote().run(),
  },

  // Callout
  {
    title: 'editorNote.slashCommand.items.callout',
    section: 'editorNote.slashCommand.sections.references',
    icon: 'M10,18q-0.82,0-1.41-0.59T8,16V14.75q-1.42-0.98-2.21-2.5T5,9Q5,6.07 7.04,4.04T12,2t4.96,2.04T19,9q0,1.72-0.79,3.24T16,14.75V16q0,0.82-0.59,1.41T14,18H10Zm0-2h4V13.7l0.85-0.6q1.02-0.7 1.59-1.79T17,9q0-2.07-1.46-3.54T12,4Q9.93,4 8.46,5.46Q7,6.93 7,9q0,1.22 0.56,2.31T9.15,13.1L10,13.7V16Zm0,6q-0.42,0-0.71-0.29Q9,21.43 9,21V20h6v1q0,0.43-0.29,0.71T14,22H10ZM12,9Z',
    iconViewBox: '0 0 24 24',
    keywords: ['callout', 'note', 'info', 'tip', 'warning', 'admonition', 'highlight'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).toggleCallout().run(),
  },

  // -----------------------------------------------------------------------
  // Section 'Advanced & Technical'
  // -----------------------------------------------------------------------

  // Code
  {
    title: 'editorNote.slashCommand.items.codeBlock',
    section: 'editorNote.slashCommand.sections.advanced',
    icon: 'M240-280 40-480l200-200 56 56-143 144 143 144-56 56Zm178 132-76-24 200-640 76 24-200 640Zm302-132-56-56 143-144-143-144 56-56 200 200-200 200Z',
    keywords: ['code', 'codeblock', 'pre', 'snippet', 'python', 'dart', 'javascript'],
    command: ({ editor, range }) =>
      // Start in the language last chosen this session (null = Plain text, which
      // the node's `language` attribute accepts even though the command types it
      // as string).
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .toggleCodeBlock({ language: useCodeBlockLanguageStore().lastLanguage as string })
        .run(),
  },

  // Equation
  {
    title: 'editorNote.slashCommand.items.equation',
    section: 'editorNote.slashCommand.sections.advanced',
    icon: 'M240-160v-80l260-240-260-240v-80h480v120H431l215 200-215 200h289v120H240Z',
    keywords: ['equation', 'math', 'formula', 'latex', 'katex'],
    // Seed a starter formula so the inserted block renders visibly. Until the
    // in-place edit UX lands, change it by deleting the node and retyping via
    // the $$$…$$$ input rule.
    // command: ({ editor, range }) =>
    //   editor.chain().focus().deleteRange(range).insertBlockMath({ latex: 'E = mc^2' }).run(),
    // It needs `pos`: by default it inserts at the cursor as it was before this
    // chain, which is past the "/query" that deleteRange has just removed.
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertBlockMath({ latex: 'F = G \\frac{m_1 m_2}{r^2}', pos: range.from }).run(),
  },

  // Custom block (Embed HTML)
  {
    title: 'editorNote.slashCommand.items.custom',
    section: 'editorNote.slashCommand.sections.advanced',
    icon: 'M18.9,21l-5.48-5.48l2.1-2.1L21,18.9L18.9,21ZM5.1,21L3,18.9L9.9,12L8.2,10.3L7.5,11L6.23,9.73v2.05l-0.7,0.7L2.5,9.45l0.7-0.7H5.25L4,7.5L7.55,3.95q0.5-0.5 1.07-0.73T9.8,3t1.18,0.22t1.07,0.73l-2.3,2.3L11,7.5L10.3,8.2L12,9.9l2.25-2.25q-0.1-0.27-0.16-0.57t-0.06-0.6q0-1.47 1.01-2.49t2.49-1.01q0.38,0 0.71,0.07q0.34,0.08 0.69,0.23L16.45,5.75l1.8,1.8l2.48-2.48q0.18,0.35 0.24,0.69t0.06,0.71q0,1.48-1.01,2.49Q19,9.98 17.53,9.98q-0.3,0-0.6-0.05q-0.3-0.05-0.57-0.17L5.1,21Z',
    iconViewBox: '0 0 24 24',
    keywords: ['html', 'embed', 'iframe', 'custom', 'script', 'widget'],
    // An empty HTML block, which asks for its file itself (see extensions/html-block).
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertHtmlBlock().run(),
  },

  // -----------------------------------------------------------------------
  // Section 'Visualizations'
  // -----------------------------------------------------------------------

  // Whiteboard
  {
    title: 'editorNote.slashCommand.items.sketch',
    section: 'editorNote.slashCommand.sections.visualizations',
    icon: 'M240-120q-45 0-89-22t-71-58q26 0 53-20.5t27-59.5q0-50 35-85t85-35q50 0 85 35t35 85q0 66-47 113t-113 47Zm0-80q33 0 56.5-23.5T320-280q0-17-11.5-28.5T280-320q-17 0-28.5 11.5T240-280q0 23-5.5 42T220-202q5 2 10 2h10Zm230-160L360-470l358-358q11-11 27.5-11.5T774-828l54 54q12 12 12 28t-12 28L470-360Zm-190 80Z',
    keywords: ['whiteboard', 'drawing', 'sketch', 'canvas', 'diagram'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertWhiteboardBlock().run(),
  },

  // Timeline
  {
    title: 'editorNote.slashCommand.items.timeline',
    section: 'editorNote.slashCommand.sections.visualizations',
    icon: 'M160-720h360v80H160v-80Zm200 200h440v80H360v-80ZM240-320h320v80H240v-80Z',
    keywords: ['timeline', 'gantt', 'roadmap', 'schedule', 'history', 'chronology', 'dates'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertTimelineBlock().run(),
  },

  // Mermaid diagram
  {
    title: 'editorNote.slashCommand.items.diagram',
    section: 'editorNote.slashCommand.sections.visualizations',
    // Material icon "flowchart"
    // icon: 'M15,20V18H11V13H9v2H2V9H9v2h2V6h4V4h7v6H15V8H13v8h2V14h7v6H15Zm2-2h3V16H17v2ZM4,13H7V11H4v2ZM17,8h3V6H17V8Zm0,10V16v2ZM7,13V11v2ZM17,8V6V8Z',
    // Material icon "account tree"
    icon: 'M15,21V18H11V8H9v3H2V3H9V6h6V3h7v8H15V8H13v8h2V13h7v8H15ZM4,5V9V5ZM17,15v4V15ZM17,5V9V5Zm0,4h3V5H17V9Zm0,10h3V15H17v4ZM4,9H7V5H4V9Z',
    iconViewBox: '0 0 24 24',
    keywords: ['diagram', 'mermaid', 'flowchart', 'chart', 'graph', 'sequence', 'uml', 'gantt', 'mindmap'],
    // Starts with a small example flowchart, drawn right away with its source field
    // closed (see extensions/mermaid-block). It needs `pos`, like the equation above.
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertMermaidBlock({ code: EXAMPLE_DIAGRAM, pos: range.from }).run(),
  },

  // -----------------------------------------------------------------------
  // Section 'Media & Files'
  // -----------------------------------------------------------------------

  // Image
  {
    title: 'editorNote.slashCommand.items.image',
    section: 'editorNote.slashCommand.sections.media',
    icon: 'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm40-80h480L570-480 450-320l-90-120-120 160Zm-40 80v-560 560Z',
    keywords: ['image', 'picture', 'photo', 'img', 'media', 'gif'],
    command: ({ editor, range }) => {
      // Drop the "/query", then open the file picker; each chosen image is saved
      // to the workspace and inserted as a block image (see pickAndInsertFiles).
      editor.chain().focus().deleteRange(range).run()
      pickAndInsertFiles(editor, 'image/*')
    },
  },
  
  // {
  //   title: 'editorNote.slashCommand.items.video',
  //   section: 'editorNote.slashCommand.sections.media',
  //   icon: 'M9.5,16.5l7-4.5l-7-4.5v9ZM4,20q-0.82,0-1.41-0.59T2,18V6Q2,5.18 2.59,4.59T4,4H20q0.83,0 1.41,0.59Q22,5.18 22,6V18q0,0.82-0.59,1.41T20,20H4Zm0-2H20V6H4V18Zm0,0V6V18Z',
  //   iconViewBox: '0 0 24 24',
  //   keywords: ['video', 'media'],
  //   command: ({ editor, range }) => {},
  // },
  // {
  //   title: 'editorNote.slashCommand.items.audio',
  //   section: 'editorNote.slashCommand.sections.media',
  //   icon: 'M7.18,19.83Q6,18.65 6,17t1.18-2.83T10,13q0.58,0 1.06,0.14T12,13.55V3h6V7H14V17q0,1.65-1.17,2.82T10,21T7.18,19.83Z',
  //   iconViewBox: '0 0 24 24',
  //   keywords: ['audio', 'media'],
  //   command: ({ editor, range }) => {},
  // },

  // PDF
  {
    title: 'editorNote.slashCommand.items.pdf',
    section: 'editorNote.slashCommand.sections.media',
    icon: 'M240 112L128 112C119.2 112 112 119.2 112 128L112 512C112 520.8 119.2 528 128 528L208 528L208 576L128 576C92.7 576 64 547.3 64 512L64 128C64 92.7 92.7 64 128 64L261.5 64C278.5 64 294.8 70.7 306.8 82.7L429.3 205.3C441.3 217.3 448 233.6 448 250.6L448 400.1L400 400.1L400 272.1L312 272.1C272.2 272.1 240 239.9 240 200.1L240 112.1zM380.1 224L288 131.9L288 200C288 213.3 298.7 224 312 224L380.1 224zM272 444L304 444C337.1 444 364 470.9 364 504C364 537.1 337.1 564 304 564L292 564L292 592C292 603 283 612 272 612C261 612 252 603 252 592L252 464C252 453 261 444 272 444zM304 524C315 524 324 515 324 504C324 493 315 484 304 484L292 484L292 524L304 524zM400 444L432 444C460.7 444 484 467.3 484 496L484 560C484 588.7 460.7 612 432 612L400 612C389 612 380 603 380 592L380 464C380 453 389 444 400 444zM432 572C438.6 572 444 566.6 444 560L444 496C444 489.4 438.6 484 432 484L420 484L420 572L432 572zM508 464C508 453 517 444 528 444L576 444C587 444 596 453 596 464C596 475 587 484 576 484L548 484L548 508L576 508C587 508 596 517 596 528C596 539 587 548 576 548L548 548L548 592C548 603 539 612 528 612C517 612 508 603 508 592L508 464z',
    iconViewBox: '0 0 640 640',
    keywords: ['pdf', 'media', 'file', 'document'],
    command: ({ editor, range }) => {
      // Drop the "/query", then open the file picker; each chosen PDF is saved to
      // media/pdf/ and inserted as a PDF block (see pickAndInsertFiles).
      editor.chain().focus().deleteRange(range).run()
      pickAndInsertFiles(editor, 'application/pdf,.pdf')
    },
  },

  // Embed HTML
  {
    title: 'editorNote.slashCommand.items.html',
    section: 'editorNote.slashCommand.sections.media',
    icon: 'M0,15V9H1.5v2h2V9H5v6H3.5V12.5h-2V15H0Zm7.75,0V10.5H6V9h5v1.5H9.25V15H7.75ZM12,15V10q0-0.43 0.29-0.71T13,9h4.5q0.43,0 0.71,0.29T18.5,10v5H17V10.5H16V14H14.5V10.5h-1V15H12Zm8,0V9h1.5v4.5H24V15H20Z',
    iconViewBox: '0 0 24 24',
    keywords: ['html', 'embed', 'iframe', 'custom', 'script', 'widget'],
    // An empty HTML block, which asks for its file itself (see extensions/html-block).
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertHtmlBlock().run(),
  },

  // -----------------------------------------------------------------------
  // Section 'Time & Dates'
  // Inserted as plain text, in the format picked in Settings. A date already in a note
  // stays as it is when the format changes.
  // -----------------------------------------------------------------------

  // Time
  {
    title: 'editorNote.slashCommand.items.time',
    section: 'editorNote.slashCommand.sections.time',
    icon: 'M15.3,16.7l1.4-1.4L13,11.6V7H11v5.4l4.3,4.3ZM12,22q-2.07,0-3.9-0.79q-1.82-0.79-3.17-2.14Q3.58,17.73 2.79,15.9T2,12Q2,9.92 2.79,8.1Q3.58,6.27 4.93,4.93Q6.28,3.57 8.1,2.79Q9.93,2 12,2t3.9,0.79t3.17,2.14q1.35,1.35 2.14,3.17Q22,9.92 22,12t-0.79,3.9t-2.14,3.17q-1.35,1.35-3.17,2.14T12,22Zm0-10Zm0,8q3.33,0 5.66-2.34T20,12q0-3.33-2.34-5.66T12,4Q8.68,4 6.34,6.34T4,12t2.34,5.66T12,20Z',
    iconViewBox: '0 0 24 24',
    keywords: ['time'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertContent(formatTime(new Date())).run(),
  },

  // Date
  {
    title: 'editorNote.slashCommand.items.date',
    section: 'editorNote.slashCommand.sections.time',
    icon: 'M5,22q-0.83,0-1.41-0.59T3,20V6Q3,5.18 3.59,4.59T5,4H6V2H8V4h8V2h2V4h1q0.83,0 1.41,0.59Q21,5.18 21,6V20q0,0.82-0.59,1.41T19,22H5Zm0-2H19V10H5V20ZM5,8H19V6H5V8ZM5,8V6V8Zm7,6q-0.42,0-0.71-0.29Q11,13.43 11,13t0.29-0.71T12,12t0.71,0.29T13,13t-0.29,0.71T12,14ZM7.29,13.71Q7,13.43 7,13t0.29-0.71T8,12t0.71,0.29T9,13T8.71,13.71T8,14q-0.42,0-0.71-0.29ZM16,14q-0.42,0-0.71-0.29Q15,13.43 15,13t0.29-0.71T16,12q0.43,0 0.71,0.29T17,13t-0.29,0.71T16,14Zm-4,4q-0.42,0-0.71-0.29Q11,17.43 11,17t0.29-0.71T12,16t0.71,0.29T13,17t-0.29,0.71T12,18ZM7.29,17.71Q7,17.43 7,17t0.29-0.71T8,16t0.71,0.29T9,17T8.71,17.71T8,18q-0.42,0-0.71-0.29ZM16,18q-0.42,0-0.71-0.29Q15,17.43 15,17t0.29-0.71T16,16q0.43,0 0.71,0.29T17,17t-0.29,0.71T16,18Z',
    iconViewBox: '0 0 24 24',
    keywords: ['date'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertContent(formatDate(new Date())).run(),
  },

  // Datetime
  {
    title: 'editorNote.slashCommand.items.dateTime',
    section: 'editorNote.slashCommand.sections.time',
    icon: 'M5,22q-0.83,0-1.41-0.59T3,20V6Q3,5.18 3.59,4.59T5,4H6V2H8V4h8V2h2V4h1q0.83,0 1.41,0.59Q21,5.18 21,6V20q0,0.82-0.59,1.41T19,22H5Zm0-2H19V10H5V20ZM5,8H19V6H5V8ZM5,8V6V8Zm7,6q-0.42,0-0.71-0.29Q11,13.43 11,13t0.29-0.71T12,12t0.71,0.29T13,13t-0.29,0.71T12,14ZM7.29,13.71Q7,13.43 7,13t0.29-0.71T8,12t0.71,0.29T9,13T8.71,13.71T8,14q-0.42,0-0.71-0.29ZM16,14q-0.42,0-0.71-0.29Q15,13.43 15,13t0.29-0.71T16,12q0.43,0 0.71,0.29T17,13t-0.29,0.71T16,14Zm-4,4q-0.42,0-0.71-0.29Q11,17.43 11,17t0.29-0.71T12,16t0.71,0.29T13,17t-0.29,0.71T12,18ZM7.29,17.71Q7,17.43 7,17t0.29-0.71T8,16t0.71,0.29T9,17T8.71,17.71T8,18q-0.42,0-0.71-0.29ZM16,18q-0.42,0-0.71-0.29Q15,17.43 15,17t0.29-0.71T16,16q0.43,0 0.71,0.29T17,17t-0.29,0.71T16,18Z',
    iconViewBox: '0 0 24 24',
    keywords: ['time', 'date'],
    command: ({ editor, range }) =>
      editor.chain().focus().deleteRange(range).insertContent(formatDateTime(new Date())).run(),
  },

]

export const suggestion: Omit<SuggestionOptions<SlashCommandItem>, 'editor'> = {
  char: '/',
  ...suggestionPlacement,

  // Don't offer the block menu inside tables, like its blocks (headings, lists,
  // code, nested tables, etc.) don't belong in a cell.
  allow: ({ editor }) => !editor.isActive('table'),

  // Filter items against the typed query: by the title in the app's language, the
  // English title and the keywords, so the English words work in every language.
  items: ({ query, editor }) => {
    const available = items.filter((item) => item.isAvailable?.(editor) ?? true)
    const q = query.toLowerCase().trim()
    if (!q) return available
    const { t } = i18n.global
    return available.filter(
      (item) =>
        t(item.title).toLowerCase().includes(q) ||
        t(item.title, {}, { locale: 'en' }).toLowerCase().includes(q) ||
        item.keywords?.some((keyword) => keyword.includes(q)),
    )
  },

  // Called when an item is picked. `props` is the chosen SlashCommandItem;
  // run its own command with the editor + range so it can replace the "/query".
  command: ({ editor, range, props }) => {
    props.command({ editor, range })
  },

  render: () => {
    let component: VueRenderer | null = null
    let unmount: (() => void) | null = null

    return {
      onStart: (props: SuggestionProps<SlashCommandItem>) => {
        component = new VueRenderer(SlashCommandList, {
          props,
          editor: props.editor,
        })
        // Hand the rendered root element to the plugin; it mounts + positions it.
        unmount = props.mount(component.element as HTMLElement)
      },

      onUpdate: (props: SuggestionProps<SlashCommandItem>) => {
        component?.updateProps(props)
      },

      onKeyDown: (props) => {
        if (props.event.key === 'Escape') {
          // Deactivate the suggestion; the plugin then fires onExit for teardown.
          exitSuggestion(props.view)
          return true
        }
        // Forward navigation keys (arrows / Enter) to the list component.
        return component?.ref?.onKeyDown(props) ?? false
      },

      onExit: () => {
        unmount?.()
        unmount = null
        component?.destroy()
        component = null
      },
    }
  },
}
