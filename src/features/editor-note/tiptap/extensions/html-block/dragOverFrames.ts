import { Plugin, PluginKey } from '@tiptap/pm/state'

// While something is dragged (a block by its handle, text, or files from outside the
// app), the editor carries this class, and HTML blocks turn off pointer events on
// their iframes (see EditorHtmlBlock). Otherwise the iframe takes every `dragover`
// while the pointer is over it: the drop indicator stops following and nothing can
// be dropped above or below the block, and auto-scrolling stops too.
export const DRAGGING_CLASS = 'is-dragging'

// Drop the class when the last drag event is older than this, in ms: the pointer
// left the window, where neither `dragend` nor `drop` reaches us. The webview keeps
// sending `dragover` while the pointer rests, so a pause never ends a drag early.
const STALE_MS = 400

export function dragOverFramesPlugin(): Plugin {
  return new Plugin({
    key: new PluginKey('htmlBlockDragOverFrames'),
    view(view) {
      let timer = 0

      function end() {
        window.clearTimeout(timer)
        timer = 0
        view.dom.classList.remove(DRAGGING_CLASS)
      }

      function touch() {
        if (!view.dom.classList.contains(DRAGGING_CLASS)) view.dom.classList.add(DRAGGING_CLASS)
        window.clearTimeout(timer)
        timer = window.setTimeout(end, STALE_MS)
      }

      // Capture phase on the document, like DragAutoScroll, so a drag is seen wherever
      // it starts or enters, even over a block that handles drag events itself.
      const starts = ['dragstart', 'dragenter', 'dragover'] as const
      const ends = ['dragend', 'drop'] as const
      for (const type of starts) document.addEventListener(type, touch, true)
      for (const type of ends) document.addEventListener(type, end, true)

      return {
        destroy() {
          end()
          for (const type of starts) document.removeEventListener(type, touch, true)
          for (const type of ends) document.removeEventListener(type, end, true)
        },
      }
    },
  })
}
