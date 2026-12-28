<script setup>
  import { useEditor, EditorContent } from '@tiptap/vue-3'
  import { EditorState, Selection } from '@tiptap/pm/state'
  import { nextTick, ref, watch, onBeforeUnmount } from 'vue'

  import { noteExtensions } from './noteExtensions'
  import { MediaFileHandler } from './extensions/file-handler/fileHandler'
  import { Placeholder } from './extensions/placeholder/Placeholder'
  import { SelectBlock } from './extensions/select-block/SelectBlock'
  import { DropCursorAnimation, DROP_CURSOR_CLASS } from './extensions/drag-blocks/DropCursorAnimation'
  import { DragAutoScroll } from './extensions/drag-blocks/DragAutoScroll'
  import { SideDrop } from './extensions/columns/SideDrop'
  import { DragSelection } from './extensions/drag-blocks/DragSelection'
  import { KeepHandleOverTable } from './extensions/drag-blocks/KeepHandleOverTable'
  import { ColorHighlight } from './extensions/color-highlight/ColorHighlight'
  import { SearchMatch, markMatch } from './extensions/search-match/SearchMatch'
  import { findBoardMatch } from './extensions/search-match/findBoardMatch'
  import { findMatch, nodeMatch } from './extensions/search-match/findMatch'
  import { SelectionRing } from './extensions/selection-ring/SelectionRing'
  import { SlashCommand } from './extensions/slash-command/SlashCommand'
  import { createTableOfContents } from './extensions/table-of-contents/TableOfContents'
  import { PageContext } from './extensions/page-context/PageContext'
  import { parseDoc, serializeDoc, EMPTY_DOC_JSON } from '@/features/editor-note/model/noteDoc'
  import { readNotePosition, restoreNotePosition, scrollToPlace } from './notePosition'
  import { noteToMarkdownExport } from '@/features/editor-note/model/markdownExport'
  import { isNarrowScreen, isTouchScreen } from '@/shared/screen'
  import { typedWords } from '@/shared/searchWords'

  import EditorBubbleMenu from './extensions/bubble-menu/EditorBubbleMenu.vue'
  import EditorTableControls from './extensions/table/EditorTableControls.vue'
  import EditorDragHandle from './extensions/drag-blocks/EditorDragHandle.vue'
  import EditorBlockBar from './extensions/drag-blocks/EditorBlockBar.vue'
  import EditorSpecialCharacters from './extensions/special-characters/EditorSpecialCharacters.vue'
  import EditorPageLink from './extensions/page-reference/EditorPageLink.vue'
  import EditorTableOfContents from './extensions/table-of-contents/EditorTableOfContents.vue'
  import EditorContextMenu from './extensions/context-menu/EditorContextMenu.vue'
  import EditorEmojiPicker from './extensions/emoji/EditorEmojiPicker.vue'

  import '@/shared/ui/checkbox/checkbox.css'
  import './style/main.css'

  // KaTeX glyph styling for the math nodes (extensions/math). Required for equations
  // to render; pulls in the KaTeX web fonts, which Vite bundles from the package.
  import 'katex/dist/katex.min.css'
  import { useI18n } from 'vue-i18n'

  const { t } = useI18n()

  // -----------------------------------------------------------------------
  // Define props
  // -----------------------------------------------------------------------

  // Controlled via v-model: `modelValue` is the note's TipTap document as a
  // serialized JSON string (what useContentFile carries and persists to disk). It's
  // optional so the editor still renders standalone with an empty document.
  const props = defineProps({
    modelValue: {
      type: String,
      default: EMPTY_DOC_JSON,
    },
    // The uuid of the page being edited. Extensions and node views read it through
    // PageContext, e.g. to open pages and link to others.
    pageUuid: {
      type: String,
      default: null,
    },
  })

  // -----------------------------------------------------------------------
  // Define emits
  // -----------------------------------------------------------------------

  // `leaveTop` fires when ArrowUp is pressed on the first visual line of the
  // first block. The parent (EditFile) uses it to move focus up into the page
  // title, so the title and body feel like one continuous text column.
  // `openPage` fires with a page uuid when something in the document asks to open
  // that page (a reference block, or the slash command that creates a child page),
  // and whether it should open in a new tab.
  const emit = defineEmits(['update:modelValue', 'leaveTop', 'openPage'])

  // -----------------------------------------------------------------------
  // Define other variables
  // -----------------------------------------------------------------------

  // List of the documents headings, collected by the table-of-contents 
  // extension. Used to render a mini-map (EditorTableOfContents) in the
  // sidebar. Updated on edits and on scroll, so the active-section 
  // highlight tracks the viewport.
  const tocItems = ref([])

  // Variable to track the last JSON document that was synced in either
  // direction. Needed to guard against the echo when the parent feeds 
  // just-emitted value straight back in as modelValue, so an edit doesn't 
  // bounce into a redundant setContent.
  let lastSynced = props.modelValue

  // Whether no block of the note is above the one at `$pos`: it is the first in all it's
  // in. Cells and columns are beside each other, so any of them will do.
  function isInTopBlock($pos) {
    for (let depth = 0; depth < $pos.depth; depth++) {
      if ($pos.index(depth) > 0 && !['tableRow', 'columnList'].includes($pos.node(depth).type.name)) return false
    }
    return true
  }

  // -----------------------------------------------------------------------
  // Define editor
  // -----------------------------------------------------------------------

  const editor = useEditor({
    content: parseDoc(props.modelValue),
    // Render spellcheck="false" on the editable element so the browser doesn't
    // draw red squiggles under words.
    editorProps: {
      attributes: {
        spellcheck: 'false',
      },
      // Keeps the caret's line clear of the block bar (see EditorBlockBar).
      ...((isNarrowScreen.value || isTouchScreen.value) && {
        scrollThreshold: { top: 0, right: 0, bottom: 64, left: 0 },
        scrollMargin: { top: 5, right: 5, bottom: 72, left: 5 },
      }),
      // Let ArrowUp / ArrowLeft "escape" the editor into the title. Only those
      // two keys can hand focus up. Every other key (Enter, typing,
      // ArrowDown/ArrowRight, shortcuts) must stay in the editor, so this is an
      // allowlist, not a denylist. Both only hand off from a collapsed selection:
      //   - ArrowUp   → with no block above the caret's (isInTopBlock) and on its
      //                 first visual line (endOfTextblock('up'), which stays
      //                 false while a wrapped line sits above the caret).
      //   - ArrowLeft → at the document's very first caret position
      //                 (Selection.atStart). This is read from editor state, not
      //                 probed from the DOM like endOfTextblock, so it stays
      //                 reliable right after a programmatic focus (the title ->
      //                 body hand-off), where endOfTextblock('left') misfires.
      // Returning true stops ProseMirror from also moving the caret before focus
      // leaves.
      handleKeyDown: (view, event) => {
        if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
        const { selection, doc } = view.state
        if (!selection.empty) return false

        let atTopEdge = false
        if (event.key === 'ArrowUp') {
          atTopEdge = isInTopBlock(selection.$from) && view.endOfTextblock('up')
        } else if (event.key === 'ArrowLeft') {
          atTopEdge = selection.$from.pos === Selection.atStart(doc).from
        } else {
          return false
        }
        if (!atTopEdge) return false

        emit('leaveTop')
        return true
      },
    },
    onUpdate: ({ editor }) => {
      const json = serializeDoc(editor.getJSON(), editor.schema)
      if (json === lastSynced) return
      lastSynced = json
      emit('update:modelValue', json)
    },
    extensions: [
      // Which page this editor shows, and how to open another (see extensions/page-context).
      PageContext.configure({
        getPageUuid: () => props.pageUuid,
        openPage: (uuid, inNewTab) => emit('openPage', uuid, inNewTab),
      }),

      // Every node and mark a note can hold (see noteExtensions). The editor's own
      // tools follow.
      ...noteExtensions({
        // Define styling of drop indicator. The class lets DropCursorAnimation
        // find it and grow it in on each new line.
        dropcursor: { color: 'var(--note-drop-cursor-color)', width: 3, class: DROP_CURSOR_CLASS },
      }),

      DropCursorAnimation,
      // Dragging a block to the side of another puts them in columns (see extensions/columns).
      SideDrop,
      // Scrolls the note while a drag is near its top or bottom edge.
      DragAutoScroll,
      // Whether a block was just selected by being dragged, so the equation and diagram
      // blocks keep their source fields closed then (see extensions/drag-blocks).
      DragSelection,
      // Keeps the block drag handle visible while the pointer is on a table's controls.
      KeepHandleOverTable,
      // A colour swatch in front of colour codes like #A975FF.
      ColorHighlight,
      SelectionRing,
      // Marks what a search found, when the note is opened from its results.
      SearchMatch,

      // Catches pasted/dropped images and PDFs, saves them into the open page's
      // directory, and inserts an image or a PDF block (see extensions/file-handler).
      MediaFileHandler,

      // Headless table of contents: collects headings into `tocItems`, which the
      // EditorTableOfContents mini-map renders (see extensions/table-of-contents).
      createTableOfContents((items) => {
        tocItems.value = items
      }),

      // Mod-A selects only the text of the caret's block, never the whole note
      // (see extensions/select-block).
      SelectBlock,

      SlashCommand,
      Placeholder.configure({
        // Only the empty block at the cursor is decorated, so the hint depends on
        // that block's type. And for a plain paragraph, on what it sits inside
        // (a list item or a quote). `parent` is resolved from the live state, so
        // unlike the old approach the context is reliable and no CSS override is
        // needed for the list/quote wording.
        placeholder: ({ node, parent }) => {
          if (parent?.type.name === 'listItem') return t('editorNote.placeholder.listItem')
          if (parent?.type.name === 'taskItem') return t('editorNote.placeholder.todo')
          if (parent?.type.name === 'blockquote') return t('editorNote.placeholder.quote')
          if (parent?.type.name === 'callout') return t('editorNote.placeholder.callout')

          // Table cells stay clean,noo hint inside them.
          if (parent?.type.name === 'tableCell' || parent?.type.name === 'tableHeader') return ''

          switch (node.type.name) {
              case 'paragraph':   
                  return t('editorNote.placeholder.paragraph')

              case 'heading':
                  return t('editorNote.placeholder.heading', { level: node.attrs.level })

              // No placeholder in code
              case 'codeBlock':
                  return ''

              // Default no placeholder
              default:
                  return ''
          }
        },
      }),
    ],
  })

  // -----------------------------------------------------------------------
  // Lifecycle hooks
  // -----------------------------------------------------------------------

  // Start a freshly loaded page: rebuild the editor state with the same doc but
  // freshly-initialised plugins and the caret at the start of the document.
  //
  // - Fresh plugins clear the undo/redo stack (ProseMirror keeps history in plugin
  //   state), so Ctrl+Z can't undo the load itself or reach back into another page.
  // - The caret moves to the start because setContent replaces the whole document,
  //   which maps the previous page's caret to the END of the new one. The editor
  //   isn't focused during a switch, so that stale caret stays invisible, until
  //   ProseMirror restores it: when focus enters the editor and the browser drops
  //   its selection at the document start, ProseMirror puts the state's selection
  //   back and scrolls to it (DOMObserver.flush). On a long note that jumped the
  //   view to the bottom and left the caret there. With the caret at the start,
  //   matching the scroll reset to the top on page switch (see EditFile), that
  //   restore is a no-op.
  //
  // The new state must reach TipTap too, not only the view: @tiptap/vue-3 keeps its
  // own reactive copy of the state (`reactiveState`, what `editor.state` returns),
  // which only transactions update, and TipTap applies every transaction to that
  // copy. Updating the view alone would be undone by the next transaction, which
  // would bring back the old history and the stale caret. TipTap's own
  // registerPlugin syncs the copy the same way after a view.updateState.
  function resetEditorState(ed) {
    const { state } = ed.view
    const fresh = EditorState.create({ doc: state.doc, selection: Selection.atStart(state.doc), plugins: state.plugins })
    ed.view.updateState(fresh)
    if (ed.reactiveState) ed.reactiveState.value = fresh
  }

  // External content changes (switching notes, or the initial load resolving
  // after the editor mounts) replace the whole document. We watch the editor ref
  // too so a value that arrives before the editor is ready still applies once it
  // is. `emitUpdate: false` keeps the swap from firing onUpdate, and we re-baseline
  // `lastSynced` off the editor's normalized JSON so TipTap filling in schema
  // defaults doesn't look like an edit and trigger a spurious save. The swap is an
  // external load (a page open/switch), so we clear the undo history and put the
  // caret at the start after it (see resetEditorState).
  watch(
    [editor, () => props.modelValue],
    ([ed, value]) => {
      if (!ed) return
      if (value === lastSynced) return
      ed.commands.setContent(parseDoc(value), { emitUpdate: false })
      lastSynced = serializeDoc(ed.getJSON(), ed.schema)
      resetEditorState(ed)
    },
  )

  onBeforeUnmount(() => {
    editor.value?.destroy()
  })

  // -----------------------------------------------------------------------
  // Imperative focus (used by the parent to cross from the title into the body)
  // -----------------------------------------------------------------------

  // Move the caret to the start of the document and focus the editor, scrolling
  // it into view. Called from EditFile when Enter / ArrowDown leaves the title.
  //
  // We set the selection with a command but focus the ProseMirror view directly
  // (view.focus()) rather than via TipTap's focus() command: that command defers
  // the actual focus to a requestAnimationFrame and short-circuits on its own
  // hasFocus() check, which loses a focus race on the second hand-off (right
  // after an ArrowUp round-trip left focus in the title). A direct, synchronous
  // view.focus() is reliable.
  function focusStart() {
    const ed = editor.value
    if (!ed) return
    ed.chain().setTextSelection(1).scrollIntoView().run()
    ed.view.focus()
  }

  // The note as a Markdown file and the media files it links to, for "Export as
  // Markdown" (see model/markdownExport). Built from the live document, so edits not
  // yet saved are in it. `options` gives
  // the page's title and how to look up a referenced page's; emoji are resolved
  // here from the emoji extension's list. Null before the editor exists.
  function toMarkdown(options) {
    const ed = editor.value
    if (!ed) return null
    return noteToMarkdownExport(ed.getJSON(), ed.extensionManager.baseExtensions, {
      ...options,
      emoji: (name) => ed.storage.emoji.emojis.find((item) => item.name === name)?.emoji,
    })
  }

  // How many top-level blocks the note has (the ones the drag handle moves; a whole
  // list is one), for the info line in the note's menu. A note that is just the
  // single empty paragraph every new note starts with counts as 0. Null before the
  // editor exists.
  function blockCount() {
    const ed = editor.value
    if (!ed) return null
    const doc = ed.state.doc
    const first = doc.firstChild
    if (doc.childCount === 1 && first.type.name === 'paragraph' && first.content.size === 0) return 0
    return doc.childCount
  }

  // The scroll position and caret, for EditFile to keep while the note's tab is in the
  // background. Null before the editor exists.
  function getPosition() {
    const ed = editor.value
    return ed ? readNotePosition(ed.view) : null
  }

  // Puts the note back at a position from getPosition, or at its start for null. Call it
  // once the note's document is in the editor. A new editor only moves into the page a
  // moment after it's created, hence the wait.
  let releasePosition = () => {}
  let latestPosition = 0
  async function startPositioning() {
    releasePosition()
    const token = ++latestPosition
    for (let i = 0; i < 5 && !editor.value?.view.dom.closest('.main-content'); i++) await nextTick()
    const ed = editor.value
    return { ed: ed && !ed.isDestroyed ? ed : null, outdated: () => token !== latestPosition || ed.isDestroyed }
  }

  async function restorePosition(position) {
    const { ed, outdated } = await startPositioning()
    if (ed && !outdated()) releasePosition = restoreNotePosition(ed.view, position)
  }

  // Scrolls to the place that a search for `typed` most likely found the note by, and marks
  // the words there. False when there is no such place, and the note stays where it is.
  // Call it like restorePosition.
  async function showSearchMatch(typed) {
    const wanted = typedWords(typed)
    const { ed, outdated } = await startPositioning()
    if (!ed) return false

    let match = findMatch(ed.state.doc, wanted)
    if ((match?.count ?? 0) < wanted.length) {
      const board = await findBoardMatch(ed.state.doc, wanted)
      // Another note or position is being shown by now, which this must not undo.
      if (outdated()) return true
      match = findMatch(ed.state.doc, wanted)
      if (board && board.count > (match?.count ?? 0)) {
        ed.state.doc.descendants((node, pos) => {
          if (node.type.name === 'whiteboardBlock' && node.attrs.src === board.src) match = nodeMatch(node, pos, board.count)
        })
      }
    }
    if (outdated()) return true
    if (!match) return false

    ed.view.dispatch(markMatch(ed.view.state, match))
    releasePosition = scrollToPlace(ed.view, match.ranges[0].from, match.ranges[0].node)
    return true
  }

  // Stops holding a position in place, as another note is about to show.
  onBeforeUnmount(() => releasePosition())

  defineExpose({ focusStart, toMarkdown, blockCount, getPosition, restorePosition, showSearchMatch })

  // -----------------------------------------------------------------------
  // Function to add new line by clicking the empty space below the editor
  // -----------------------------------------------------------------------

  function focusTrailingEmptyLine() {
    const ed = editor.value
    if (!ed) return

    const doc = ed.state.doc
    const lastNode = doc.lastChild
    const endsWithEmptyParagraph =
      lastNode?.type.name === 'paragraph' && lastNode.content.size === 0

    if (endsWithEmptyParagraph) {
      // Already an empty line at the end: just move the cursor there.
      ed.chain().focus('end').run()
      
    } else {
      // Append a fresh empty paragraph, then focus it.
      ed.chain()
        .insertContentAt(doc.content.size, { type: 'paragraph' })
        .focus('end')
        .run()
    }
  }
</script>

<template>
    <!-- --------------------------------------------------------------------
    BubbleMenu
    --------------------------------------------------------------------- -->

    <EditorBubbleMenu :editor="editor" />

    <!-- --------------------------------------------------------------------
    TableControls
    -> Row/column handles + add buttons around the active table
       (self-contained overlay component)
    --------------------------------------------------------------------- -->

    <EditorTableControls :editor="editor" />

    <!-- --------------------------------------------------------------------
    DragHandle
    -> Grip in the left gutter for reordering blocks (self-contained component)
    --------------------------------------------------------------------- -->

    <EditorDragHandle :editor="editor" />

    <!-- --------------------------------------------------------------------
    BlockBar
    -> Moves, copies and deletes blocks on touch screens, in place of the drag
       handle (self-contained component)
    --------------------------------------------------------------------- -->

    <EditorBlockBar :editor="editor" />

    <!-- --------------------------------------------------------------------
    SpecialCharacters
    -> Caret-anchored special-character picker, opened by the slash menu
       (self-contained overlay component)
    --------------------------------------------------------------------- -->

    <EditorSpecialCharacters :editor="editor" />

    <!-- --------------------------------------------------------------------
    PageLink
    -> Caret-anchored picker for linking to an existing page, opened by the
       "Link to page" slash item (self-contained overlay component)
    --------------------------------------------------------------------- -->

    <EditorPageLink :editor="editor" />

    <!-- --------------------------------------------------------------------
    TableOfContents
    -> Heading mini-map fixed to the right edge (self-contained)
    --------------------------------------------------------------------- -->

    <EditorTableOfContents :editor="editor" :items="tocItems" />

    <!-- --------------------------------------------------------------------
    ContextMenu
    -> Right-click menu: Emoji / Paste / Select all, or Copy / Cut over a
       selection (self-contained overlay component)
    --------------------------------------------------------------------- -->

    <EditorContextMenu :editor="editor" />

    <!-- --------------------------------------------------------------------
    EmojiPicker
    -> Caret-anchored emoji picker, opened by the right-click menu
       (self-contained overlay component)
    --------------------------------------------------------------------- -->

    <EditorEmojiPicker :editor="editor" />

    <!-- --------------------------------------------------------------------
    Content
    --------------------------------------------------------------------- -->

    <EditorContent :editor="editor" />

    <!-- --------------------------------------------------------------------
    New line button
    --------------------------------------------------------------------- -->

    <div class="new-line-button" @click="focusTrailingEmptyLine"></div>

</template>

<style scoped>
  /* Grow to fill whatever height is left under the editor, but never collapse
     below 200px (flex-basis floor + no shrink). Requires the parent <main> to be
     a flex column that is at least as tall as the viewport (see EditFile.vue). */
  .new-line-button {
    flex: 1 0 200px;
    width: 100%;
    background: var(--note-page-background);
    cursor: text;
  }
</style>
