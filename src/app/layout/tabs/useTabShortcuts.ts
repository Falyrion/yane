// ------------------------------------------------------------------------------
// Working with tabs from anywhere in the app, whether they show as a strip or as a list:
//
//   - A Ctrl/Cmd+click or a middle click on any link to a view of the app opens it in a
//     background tab, as in a browser.
//   - Ctrl+Tab goes through the tabs, Ctrl/Cmd+T opens one and Ctrl/Cmd+W closes one.
// ------------------------------------------------------------------------------

import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useTabsStore } from '@/features/pages'
import { isMacOS } from '@/shared/platform'

// A note keeps the focus while its tab is being left, so it knows to give it back when the
// tab returns. Any other field (a title, text on a board) has to lose it first: that is
// what saves what was typed in it.
export function isNoteFocused(): boolean {
  return document.activeElement?.classList.contains('ProseMirror') ?? false
}

function leaveField() {
  if (!isNoteFocused() && document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

// `enabled` is whether there are tabs at all, which the welcome page has none of.
export function useTabShortcuts(enabled: () => boolean) {
  const router = useRouter()
  const tabsStore = useTabsStore()
  const mac = isMacOS()

  // RouterLink leaves a click with a modifier or the middle button to the browser, which
  // has no tabs to open here. Links in a note's text belong to the editor.
  function onLinkClick(event: MouseEvent) {
    const inNewTab = event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))
    if (!enabled() || !inNewTab || event.defaultPrevented || !(event.target instanceof Element)) return

    const path = event.target.closest('a')?.getAttribute('href')
    if (!path?.startsWith('/') || event.target.closest('.ProseMirror')) return
    if (router.resolve(path).matched.length === 0) return

    event.preventDefault()
    void tabsStore.open(path, { background: true })
  }

  // Ctrl+Tab is the same on macOS, where Cmd+Tab switches apps. Not while a dialog is open,
  // as the rest of the app is inert then.
  function onKeydown(event: KeyboardEvent) {
    if (!enabled() || event.altKey || document.querySelector('dialog[open]')) return

    if (event.key === 'Tab' && event.ctrlKey) {
      event.preventDefault()
      leaveField()
      void tabsStore.step(event.shiftKey ? -1 : 1)
      return
    }

    const mod = mac ? event.metaKey : event.ctrlKey
    if (!mod || event.shiftKey) return
    const key = event.key.toLowerCase()
    if (key !== 't' && key !== 'w') return
    event.preventDefault()
    leaveField()
    if (key === 't') void tabsStore.open()
    else void tabsStore.close(tabsStore.activeId)
  }

  // Keys are caught before the editor sees them, which would take Ctrl+Tab for a Tab.
  onMounted(() => {
    document.addEventListener('click', onLinkClick)
    document.addEventListener('auxclick', onLinkClick)
    window.addEventListener('keydown', onKeydown, true)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('click', onLinkClick)
    document.removeEventListener('auxclick', onLinkClick)
    window.removeEventListener('keydown', onKeydown, true)
  })
}
