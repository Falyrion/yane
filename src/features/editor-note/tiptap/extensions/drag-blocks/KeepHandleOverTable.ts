// -----------------------------------------------------------------------
// KeepHandleOverTable extension
//
// Keeps the block drag handle in place while the pointer is over the table
// controls (row/column handles, "+" bars, the selection frame's buttons, menus).
//
// TipTap hides the handle on the editor's `mouseleave`. The table controls lie on
// top of the table but are an overlay outside the editor's DOM (see
// EditorTableControls.vue), so moving onto one counts as leaving: the handle would
// vanish on the way from a cell to the gutter, where the row handles are.
//
// That `mouseleave` is stopped here, before TipTap's drag handle plugin gets it.
// When the pointer then leaves the controls for somewhere outside the editor, the
// editor gets no `mouseleave` of its own, so the handle is hidden from here.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'

const CONTROLS_SELECTOR = '.table-controls'

export const KeepHandleOverTable = Extension.create({
  name: 'keepHandleOverTable',

  // Runs after the other extensions' plugins, so they still get the `mouseleave`
  // (column resizing clears its resize line on it). The drag handle's plugin is
  // registered once the editor exists, which puts it after this one.
  priority: 1,

  addProseMirrorPlugins() {
    const { editor } = this
    let controls: Element | null = null

    function stopWatching() {
      controls?.removeEventListener('mouseleave', onControlsLeave)
      controls = null
    }

    function onControlsLeave(event: Event) {
      stopWatching()
      if (editor.isDestroyed) return
      // The editor's parent holds both the editable element and the drag handle.
      const to = (event as MouseEvent).relatedTarget
      if (to instanceof Node && editor.view.dom.parentElement?.contains(to)) return
      editor.view.dispatch(editor.state.tr.setMeta('hideDragHandle', true))
    }

    return [
      new Plugin({
        key: new PluginKey('keepHandleOverTable'),
        props: {
          handleDOMEvents: {
            mouseleave(_view, event) {
              const to = event.relatedTarget
              const entered = to instanceof Element ? to.closest(CONTROLS_SELECTOR) : null
              if (!entered) return false
              stopWatching()
              controls = entered
              controls.addEventListener('mouseleave', onControlsLeave)
              return true
            },
          },
        },
        view: () => ({ destroy: stopWatching }),
      }),
    ]
  },
})
