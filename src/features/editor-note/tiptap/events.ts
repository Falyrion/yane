// Custom DOM event names dispatched on the editor view (editor.view.dom) to let
// a slash-command open UI that lives outside the ProseMirror document. The
// command has only { editor, range }, so it signals the Vue layer this way
// instead of reaching into component state directly.

// Fired by the "Special Character" slash item and the editor's right-click menu;
// EditorSpecialCharacters listens for it and opens the picker anchored at the caret.
export const OPEN_SPECIAL_CHARACTERS = 'tiptap:open-special-characters'

// Fired by the "Link to page" slash item; EditorPageLink listens for it and
// opens a page picker at the caret. Selecting a page inserts a pageReference
// block to that existing page.
export const OPEN_PAGE_LINK = 'tiptap:open-page-link'

// Fired by the editor's right-click menu ("Emoji"); EditorEmojiPicker listens for
// it and opens the emoji picker at the caret. A pick is inserted at the caret.
export const OPEN_EMOJI_PICKER = 'tiptap:open-emoji-picker'
