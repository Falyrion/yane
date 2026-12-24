// -----------------------------------------------------------------------
// DropCursorAnimation extension
//
// Animates the drop indicator (StarterKit's dropcursor, given the class
// `note-dropcursor`) while something is dragged over the note. Each time it
// shows up on a new line, it starts at 90% of its length and grows to full
// length from its centre, over the theme's --note-drop-cursor-animation-duration
// (300ms). Moving along the same line (the inline caret between letters, or a
// width change) doesn't restart it.
//
// ProseMirror keeps one element for the indicator and only moves it (top/left),
// so a CSS animation would run just once. Instead, after each dragover we look
// at the element once the dropcursor plugin has moved it (a zero-delay timeout:
// its listener runs after ours) and restart a Web Animation when it's new or
// its `top` changed. Skipped when the system asks for reduced motion, or when
// the theme sets the duration to 0.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { readDurationToken } from '@/shared/theme/themeTokens'

export const DROP_CURSOR_CLASS = 'note-dropcursor'

const START_SCALE = 0.9
const DURATION_MS = 300 // when the theme has no --note-drop-cursor-animation-duration

export const DropCursorAnimation = Extension.create({
  name: 'dropCursorAnimation',

  addProseMirrorPlugins() {
    let lastElement: HTMLElement | null = null
    let lastTop = ''
    let timer = 0

    function check(dom: HTMLElement) {
      timer = 0
      const el = dom.offsetParent?.querySelector<HTMLElement>(`.${DROP_CURSOR_CLASS}`) ?? null
      if (!el) {
        lastElement = null
        return
      }
      const top = el.style.top
      if (el === lastElement && top === lastTop) return
      lastElement = el
      lastTop = top
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const duration = readDurationToken('--note-drop-cursor-animation-duration', DURATION_MS)
      if (duration <= 0) return

      // A block indicator is a horizontal line, the inline one a vertical caret.
      const axis = el.classList.contains('prosemirror-dropcursor-inline') ? 'scaleY' : 'scaleX'
      el.getAnimations().forEach((a) => a.cancel())
      el.animate(
        [{ transform: `${axis}(${START_SCALE})` }, { transform: `${axis}(1)` }],
        { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
    }

    return [
      new Plugin({
        key: new PluginKey('dropCursorAnimation'),
        props: {
          handleDOMEvents: {
            dragover(view) {
              if (!timer) timer = window.setTimeout(() => check(view.dom))
              return false
            },
          },
        },
        view() {
          return {
            destroy() {
              if (timer) clearTimeout(timer)
            },
          }
        },
      }),
    ]
  },
})
