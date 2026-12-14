// -----------------------------------------------------------------------
// Emoji suggestion config
//
// The pieces we hand to @tiptap/extension-emoji's built-in suggestion (which
// already provides `char: ':'`, its insert `command`, `allow`, and a plugin
// key). We only add:
//   - `items`: filter the emoji dataset against the typed query
//   - `render`: the Vue popup, positioned by the suggestion plugin
//
// Mirrors the slash-command suggestion (see ../slash-command/suggestion).
// -----------------------------------------------------------------------

import { VueRenderer } from '@tiptap/vue-3'
import type { SuggestionProps } from '@tiptap/suggestion'
import { exitSuggestion } from '@tiptap/suggestion'

import EmojiSuggestionList from './EmojiSuggestionList.vue'
import { suggestionPlacement } from '../../menuPlacement'

// One entry of the emoji dataset shipped by @tiptap/extension-emoji.
export interface EmojiItem {
  emoji?: string
  name: string
  shortcodes: string[]
  tags: string[]
  group?: string
  emoticons?: string[]
  version?: number
  fallbackImage?: string
}

// How many matches to show at once (the popup scrolls past this).
const MAX_ITEMS = 50

export const suggestion = {
  ...suggestionPlacement,

  // Filter the dataset by name / shortcode / tag against the query. `editor` is
  // passed in so we can read the extension's own emoji list from storage rather
  // than importing a second copy.
  items: ({ editor, query }: { editor: any; query: string }): EmojiItem[] => {
    const all: EmojiItem[] = editor.storage.emoji.emojis
    const q = query.toLowerCase().trim()
    if (!q) return all.slice(0, MAX_ITEMS)
    return all
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.shortcodes.some((code) => code.toLowerCase().includes(q)) ||
          item.tags.some((tag) => tag.toLowerCase().includes(q)),
      )
      .slice(0, MAX_ITEMS)
  },

  render: () => {
    let component: VueRenderer | null = null
    let unmount: (() => void) | null = null

    return {
      onStart: (props: SuggestionProps<EmojiItem>) => {
        component = new VueRenderer(EmojiSuggestionList, {
          props,
          editor: props.editor,
        })
        // Hand the rendered root element to the plugin; it mounts + positions it.
        unmount = props.mount(component.element as HTMLElement)
      },

      onUpdate: (props: SuggestionProps<EmojiItem>) => {
        component?.updateProps(props)
      },

      onKeyDown: (props: { event: KeyboardEvent; view: any }) => {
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
