<script setup>
// -----------------------------------------------------------------------
// EditorBubbleMenu
//
// The formatting toolbar that floats above a non-empty text selection.
// Wraps TipTap's <BubbleMenu>, which handles all show/hide + positioning.
//
// Styled like a vertical list of
// icon + label rows sharing the global --toolbar-* theme tokens.
//
// The toolbar is a set of rows that each open a second vertical list to the
// right on hover, or on a tap (see useFlyout):
// Text decorations (the inline marks like bold, italic, etc), Text color, and
// Background color.
//
// The `editor` prop may be null on first render (useEditor's ref starts
// null), so BubbleMenu is guarded with v-if.
// -----------------------------------------------------------------------

import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BubbleMenu } from '@tiptap/vue-3/menus'
import { CellSelection } from '@tiptap/pm/tables'
import { NodeSelection } from '@tiptap/pm/state'
import { editorColors } from './colors'
import { useFlyout } from '@/shared/ui/flyout/useFlyout'
import { isTouchScreen } from '@/shared/screen'
import { menuPadding, menuSize } from '../../menuPlacement'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps({
  editor: {
    type: Object,
    default: null,
  },
})

// Decide when the menu appears
function shouldShow({ editor, state, from, to }) {
  if (!editor.isEditable) return false

  // List of blocks that have no bubble menu
  if (editor.isActive('image')) return false
  if (editor.isActive('codeBlock')) return false
  if (editor.isActive('blockMath')) return false
  if (editor.isActive('mermaidBlock')) return false
  if (editor.isActive('tocBlock')) return false
  // The whiteboard block is an atom; selecting it (on insert, or by arrow-keying
  // onto it) is a non-empty NodeSelection, which would otherwise trip the text
  // toolbar below. It has its own in-canvas toolbar, so suppress this one.
  if (editor.isActive('whiteboardBlock')) return false
  // The same goes for the timeline block, whose items have their own menu.
  if (editor.isActive('timelineBlock')) return false
  // Likewise a page reference, which has no text of its own to format.
  if (editor.isActive('pageReference')) return false
  // And a PDF block, whose name is a text field of its own.
  if (editor.isActive('pdfBlock')) return false
  // And an HTML embed block, which has no text to format either.
  if (editor.isActive('htmlBlock')) return false

  // Selecting whole rows/columns/cells (via the table handles) gets the table's
  // own menu, not the text-formatting one.
  if (state.selection instanceof CellSelection) return false

  // Nothing while something is dragged in the note. A block dragged by its handle is
  // selected whole, as one block (a NodeSelection) or a range of them ('nodeRange',
  // from the drag handle extension), and stays selected after the drop: whole
  // blocks, no text to format.
  if (editor.view.dragging) return false
  if (state.selection instanceof NodeSelection && state.selection.node.isBlock) return false
  if (state.selection.toJSON().type === 'nodeRange') return false

  return !state.selection.empty && from !== to
}

// -----------------------------------------------------------------------
// Fly-out panels (Text decorations / Text color / Background color)
//
// Each of these rows opens a second vertical list to the right. Only one is open at a
// time. On a narrow screen it takes the place of the rows (see useFlyout).
// -----------------------------------------------------------------------

// Which secondary panel is open: 'decorations', 'align', 'text', 'background', 'link',
// or null. The link panel stays open while its input has focus: the pointer often leaves
// the menu while the user is still typing the URL.
const { openPanel, isCompact, onEnter, onLeave, toggle, scheduleClose, close: closeFlyout } = useFlyout(
  (panel) => panel === 'link' && document.activeElement === linkInput.value,
)

const PLUGIN_KEY = 'bubbleMenu'
function placeAgain() {
  const { editor } = props
  if (!editor || editor.isDestroyed || editor.state.selection.empty) return
  editor.view.dispatch(editor.state.tr.setMeta(PLUGIN_KEY, 'updatePosition'))
}

// A list in place of the rows changes the menu's height.
watch(openPanel, () => {
  if (isCompact.value) nextTick(placeAgain)
})

// The on-screen keyboard changes the room for it, on iOS without resizing the window.
onMounted(() => window.visualViewport?.addEventListener('resize', placeAgain))
onBeforeUnmount(() => window.visualViewport?.removeEventListener('resize', placeAgain))

// Fly-outs open to the right, unless that would run out of the window: then they
// open to the left and the chevrons turn to point that way (as in the whiteboard's
// SelectionMenu). Checked each time TipTap shows or moves the menu.
//
// Room a fly-out needs beside the menu: the widest one (the link panel, 220px plus
// its padding) and the gap to the menu. Fly-outs are hidden while closed, so they
// can't be measured in advance.
const FLYOUT_PX = 244
const EDGE_PX = 12

const menuRef = ref(null)
const flyoutsLeft = ref(false)

function updateFlyoutSide() {
  const el = menuRef.value?.$el
  if (!el) return
  const { right } = el.getBoundingClientRect()
  flyoutsLeft.value = right + FLYOUT_PX > document.documentElement.clientWidth - EDGE_PX
}

// On a touch screen the system shows its own menu (Copy, Paste) above a selection, so this
// one goes below, clear of the handles to drag the selection by. The next selection finds
// every list closed again: without a mouse, none was closed by leaving the menu.
const TOUCH_GAP = 28
const menuOptions = {
  onShow: updateFlyoutSide,
  onUpdate: updateFlyoutSide,
  onHide: closeFlyout,
  ...(isTouchScreen.value && {
    placement: 'bottom',
    offset: TOUCH_GAP,
    shift: { padding: 8 },
    // Flips before the offset is added, so the gap counts as room to leave.
    flip: () => {
      const padding = menuPadding()
      return { padding: { ...padding, top: padding.top + TOUCH_GAP, bottom: padding.bottom + TOUCH_GAP }, crossAxis: false }
    },
    size: menuSize,
  }),
}

// A tap on a row would take the focus from the note, which closes the on-screen keyboard.
function keepFocus(event) {
  if (isTouchScreen.value && event.target !== linkInput.value) event.preventDefault()
}

// -----------------------------------------------------------------------
// Text decorations
// -----------------------------------------------------------------------

// The inline marks, and inline math, in their own fly-out. Each entry says how to
// tell it is on (`isActive`, for the check), how to toggle it (`run`) and, if it
// doesn't always apply, when it can (`can`). Toggling leaves the panel open, unlike
// the color pickers, so several can be applied in one visit. `icon` is Material
// Symbols path data.

// A mark: its name is both what isActive asks for and what toggleMark toggles.
function markDecoration(name, mark, icon) {
  return {
    key: mark,
    name,
    icon,
    isActive: (editor) => editor.isActive(mark),
    run: (editor) => editor.chain().focus().toggleMark(mark).run(),
  }
}

const textDecorations = [
  // Boldness
  markDecoration('editorNote.bubbleMenu.bold', 'bold', 'M272-200v-560h221q65 0 120 40t55 111q0 51-23 78.5T643-489q25 11 55.5 41t30.5 88q0 82-63 121t-124 39H272Zm121-112h104q48 0 58.5-24.5T566-372q0-11-10.5-35.5T495-432H393v120Zm0-228h93q33 0 48-17t15-38q0-24-17-39t-44-15h-95v109Z'),

  // Italic
  markDecoration('editorNote.bubbleMenu.italic', 'italic', 'M200-200v-100h160l120-360H320v-100h400v100H580L460-300h140v100H200Z'),

  // Underline
  markDecoration('editorNote.bubbleMenu.underline', 'underline', 'M200-120v-80h560v80H200Zm280-160q-101 0-157-63t-56-167v-330h84v336q0 66 34.5 102t94.5 36q60 0 94.5-36t34.5-102v-336h84v330q0 104-56 167t-157 63Z'),

  // Strikethrough
  markDecoration('editorNote.bubbleMenu.strikethrough', 'strike', 'M80-400v-80h800v80H80Zm340-160v-120H200v-120h560v120H540v120H420Zm0 400v-160h120v160H420Z'),

  // Code
  markDecoration('editorNote.bubbleMenu.code', 'code', 'M320-240 80-480l240-240 57 57-184 183 183 183-56 57Zm320 0-57-57 184-183-183-183 56-57 240 240-240 240Z'),

  // Inline math 
  // -> This is a node, not a mark: the selected text becomes an equation, or the
  //    selected equation text again (see Mathematics.ts). Not for a selection across
  //    several blocks.
  {
    key: 'inlineMath',
    name: 'editorNote.bubbleMenu.math',
    icon: 'M240-160v-80l260-240-260-240v-80h480v120H431l215 200-215 200h289v120H240Z',
    isActive: (editor) => editor.isActive('inlineMath'),
    can: (editor) => editor.can().toggleInlineMath(),
    run: (editor) => editor.chain().focus().toggleInlineMath().run(),
  },

  // Superscript
  markDecoration('editorNote.bubbleMenu.superscript', 'superscript', 'M760-600v-80q0-17 11.5-28.5T800-720h80v-40H760v-40h120q17 0 28.5 11.5T920-760v40q0 17-11.5 28.5T880-680h-80v40h120v40H760ZM235-160l185-291-172-269h106l124 200h4l123-200h107L539-451l186 291H618L482-377h-4L342-160H235Z'),

  // Subscript
  markDecoration('editorNote.bubbleMenu.subscript', 'subscript', 'M760-160v-80q0-17 11.5-28.5T800-280h80v-40H760v-40h120q17 0 28.5 11.5T920-320v40q0 17-11.5 28.5T880-240h-80v40h120v40H760Zm-525-80 185-291-172-269h106l124 200h4l123-200h107L539-531l186 291H618L482-457h-4L342-240H235Z'),

  // Spoiler: hidden behind a bar until clicked (see extensions/spoiler)
  markDecoration('editorNote.bubbleMenu.spoiler', 'spoiler', 'm644-428-58-58q9-47-27-88t-93-32l-58-58q17-8 34.5-12t37.5-4q75 0 127.5 52.5T660-500q0 20-4 37.5T644-428Zm128 126-58-56q38-29 67.5-63.5T832-500q-50-101-143.5-160.5T480-720q-29 0-57 4t-55 12l-62-62q41-17 84-25.5t90-8.5q151 0 269 83.5T920-500q-23 59-60.5 109.5T772-302Zm20 246L624-222q-35 11-70.5 16.5T480-200q-151 0-269-83.5T40-500q21-53 53-98.5t73-81.5L56-792l56-56 736 736-56 56ZM222-624q-29 26-53 57t-41 67q50 101 143.5 160.5T480-280q20 0 39-2.5t39-5.5l-36-38q-11 3-21 4.5t-21 1.5q-75 0-127.5-52.5T300-500q0-11 1.5-21t4.5-21l-84-82Zm319 93Zm-151 75Z'),
]

// -----------------------------------------------------------------------
// Text alignment
// -----------------------------------------------------------------------

// Block alignment via the TextAlign extension (configured for headings and
// paragraphs in TipTapEditor). `value` is both the alignment and the isActive
// query. `icon` is Material Symbols path data.
const textAlignments = [
  { name: 'editorNote.bubbleMenu.alignLeft', value: 'left', icon: 'M120-120v-80h720v80H120Zm0-160v-80h480v80H120Zm0-160v-80h720v80H120Zm0-160v-80h480v80H120Zm0-160v-80h720v80H120Z' },
  { name: 'editorNote.bubbleMenu.alignCenter', value: 'center', icon: 'M120-120v-80h720v80H120Zm160-160v-80h400v80H280ZM120-440v-80h720v80H120Zm160-160v-80h400v80H280ZM120-760v-80h720v80H120Z' },
  { name: 'editorNote.bubbleMenu.alignRight', value: 'right', icon: 'M120-760v-80h720v80H120Zm240 160v-80h480v80H360ZM120-440v-80h720v80H120Zm240 160v-80h480v80H360ZM120-120v-80h720v80H120Z' },
  { name: 'editorNote.bubbleMenu.alignJustify', value: 'justify', icon: 'M120-120v-80h720v80H120Zm0-160v-80h720v80H120Zm0-160v-80h720v80H120Zm0-160v-80h720v80H120Zm0-160v-80h720v80H120Z' },
]

// Whether the selected block currently uses this alignment (drives the check).
// A block with no alignment set runs from the left, so Left counts as chosen
// whenever none of the others is.
function activeAlignment(value) {
  const editor = props.editor
  if (!editor) return false
  if (value !== 'left') return editor.isActive({ textAlign: value })
  return !textAlignments.some((a) => a.value !== 'left' && editor.isActive({ textAlign: a.value }))
}

// Apply an alignment. Like the decorations panel, this stays open so switching
// between alignments is quick and the active row updates live.
function setAlignment(value) {
  props.editor.chain().focus().setTextAlign(value).run()
}

// -----------------------------------------------------------------------
// Colors
// -----------------------------------------------------------------------

// The color/background currently applied at the selection (null if none/mixed).
// textStyle carries both marks' attributes; getAttributes reads the active one.
function activeTextColor() {
  return props.editor?.getAttributes('textStyle').color || null
}
function activeBackgroundColor() {
  return props.editor?.getAttributes('textStyle').backgroundColor || null
}

function setTextColor(value) {
  props.editor.chain().focus().setColor(value).run()
  closeFlyout()
}
function clearTextColor() {
  props.editor.chain().focus().unsetColor().run()
  closeFlyout()
}
function setBackgroundColor(value) {
  props.editor.chain().focus().setBackgroundColor(value).run()
  closeFlyout()
}
function clearBackgroundColor() {
  props.editor.chain().focus().unsetBackgroundColor().run()
  closeFlyout()
}

// -----------------------------------------------------------------------
// Link
//
// Uses the Link mark already bundled by StarterKit (extension-link). The
// fly-out holds a URL field; unlike the color pickers it stays open while the
// input is focused (see scheduleClose). Focusing the input blurs the editor,
// but TipTap's BubbleMenu keeps showing because the blur's relatedTarget is
// inside the menu.
// -----------------------------------------------------------------------

const linkUrl = ref('')
const linkInput = ref(null)

// The href of the link at the selection (null if the selection isn't a link).
function activeLink() {
  return props.editor?.getAttributes('link').href || null
}

// When the link panel opens, seed the field with any existing href so editing
// starts from the current URL. We deliberately do NOT focus the input here:
// focusing it blurs the editor, which makes the browser drop the selection
// highlight (you'd lose sight of what the link applies to just by hovering the
// row). The user clicks into the field when they're ready to type.
watch(openPanel, (panel) => {
  if (panel !== 'link') return
  linkUrl.value = activeLink() || ''
})

function applyLink() {
  const href = linkUrl.value.trim()
  // An empty field means "remove the link" rather than setting an empty href.
  if (!href) {
    removeLink()
    return
  }
  // extendMarkRange selects the whole link first, so editing works even when
  // only part of it (or just the caret) is inside the existing link.
  props.editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
  closeFlyout()
}

function removeLink() {
  props.editor.chain().focus().extendMarkRange('link').unsetLink().run()
  closeFlyout()
}

// The input blurs both when the user leaves the field (should close the panel)
// and when the panel is hidden because another fly-out opened. In that second
// case openPanel has already moved off 'link', and scheduling a close here would
// wrongly dismiss the fly-out that just opened. So only close if we're still on
// the link panel.
function onLinkInputBlur() {
  if (openPanel.value === 'link') scheduleClose()
}
</script>

<template>
  <BubbleMenu
    v-if="editor"
    ref="menuRef"
    :editor="editor"
    :plugin-key="PLUGIN_KEY"
    :should-show="shouldShow"
    :options="menuOptions"
    class="bubble-menu"
    :class="{
      'bubble-menu--flyouts-left': flyoutsLeft && !isCompact,
      'bubble-menu--compact': isCompact,
      'bubble-menu--panel-open': isCompact && openPanel,
    }"
    @mousedown="keepFocus"
  >
    
    <!-- ------------------------------------------------------------------
    Sub-menu for text decorations
    ------------------------------------------------------------------- -->

    <!-- Button to open text decoration menu -->
    <div
      class="bubble-menu__color"
      :class="{ 'is-open': openPanel === 'decorations' }"
      @pointerenter="onEnter($event, 'decorations')"
      @pointerleave="onLeave"
    >
      <button type="button" class="bubble-menu__item bubble-menu__color-trigger" :aria-expanded="openPanel === 'decorations'" @click="toggle('decorations')">
        <span class="bubble-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M272-200v-560h221q65 0 120 40t55 111q0 51-23 78.5T643-489q25 11 55.5 41t30.5 88q0 82-63 121t-124 39H272Zm121-112h104q48 0 58.5-24.5T566-372q0-11-10.5-35.5T495-432H393v120Zm0-228h93q33 0 48-17t15-38q0-24-17-39t-44-15h-95v109Z"/></svg>
        </span>
        <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.format') }}</span>
        <span class="bubble-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Text decoration menu -->
      <div
        v-show="openPanel === 'decorations'"
        class="bubble-menu__colors"
        @pointerenter="onEnter($event, 'decorations')"
        @pointerleave="onLeave"
      >
        <button
          v-for="d in textDecorations"
          :key="d.key"
          type="button"
          class="bubble-menu__item"
          :class="{ 'is-active': d.isActive(editor) }"
          :aria-pressed="d.isActive(editor)"
          :disabled="d.can && !d.can(editor)"
          @click="d.run(editor)"
        >
          <span class="bubble-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path :d="d.icon"/></svg>
          </span>
          <span class="bubble-menu__label">{{ t(d.name) }}</span>
          <span class="bubble-menu__check" :class="{ 'is-shown': d.isActive(editor) }" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M9.55,18l-5.7-5.7l1.43-1.42l4.28,4.28l9.18-9.18L20.15,7.4L9.55,18Z"/></svg>
          </span>
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for text alignment
    ------------------------------------------------------------------- -->

    <!-- Button to open text alignment menu -->
    <div
      class="bubble-menu__color"
      :class="{ 'is-open': openPanel === 'align' }"
      @pointerenter="onEnter($event, 'align')"
      @pointerleave="onLeave"
    >
      <button type="button" class="bubble-menu__item bubble-menu__color-trigger" :aria-expanded="openPanel === 'align'" @click="toggle('align')">
        <span class="bubble-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M120-120v-80h720v80H120Zm0-160v-80h480v80H120Zm0-160v-80h720v80H120Zm0-160v-80h480v80H120Zm0-160v-80h720v80H120Z"/></svg>
        </span>
        <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.alignment') }}</span>
        <span class="bubble-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Text alignment menu -->
      <div
        v-show="openPanel === 'align'"
        class="bubble-menu__colors"
        @pointerenter="onEnter($event, 'align')"
        @pointerleave="onLeave"
      >
        <button
          v-for="a in textAlignments"
          :key="a.value"
          type="button"
          class="bubble-menu__item"
          :class="{ 'is-active': activeAlignment(a.value) }"
          :aria-pressed="activeAlignment(a.value)"
          @click="setAlignment(a.value)"
        >
          <span class="bubble-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path :d="a.icon"/></svg>
          </span>
          <span class="bubble-menu__label">{{ t(a.name) }}</span>
          <span class="bubble-menu__check" :class="{ 'is-shown': activeAlignment(a.value) }" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M9.55,18l-5.7-5.7l1.43-1.42l4.28,4.28l9.18-9.18L20.15,7.4L9.55,18Z"/></svg>
          </span>
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Sub-menu for links
    ------------------------------------------------------------------- -->

    <!-- Button to open link menu -->
    <div
      class="bubble-menu__color"
      :class="{ 'is-open': openPanel === 'link' }"
      @pointerenter="onEnter($event, 'link')"
      @pointerleave="onLeave"
    >
      <button type="button" class="bubble-menu__item bubble-menu__color-trigger" :aria-expanded="openPanel === 'link'" @click="toggle('link')" :class="{ 'is-active': !!activeLink() }">
        <span class="bubble-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M440-280H280q-83 0-141.5-58.5T80-480q0-83 58.5-141.5T280-680h160v80H280q-50 0-85 35t-35 85q0 50 35 85t85 35h160v80ZM320-440v-80h320v80H320Zm200 160v-80h160q50 0 85-35t35-85q0-50-35-85t-85-35H520v-80h160q83 0 141.5 58.5T880-480q0 83-58.5 141.5T680-280H520Z"/></svg>
        </span>
        <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.link') }}</span>
        <span v-if="activeLink()" class="bubble-menu__check is-shown" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M9.55,18l-5.7-5.7l1.43-1.42l4.28,4.28l9.18-9.18L20.15,7.4L9.55,18Z"/></svg>
        </span>
        <span class="bubble-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <!-- Link menu -->
      <div
        v-show="openPanel === 'link'"
        class="bubble-menu__colors bubble-menu__link-panel"
        @pointerenter="onEnter($event, 'link')"
        @pointerleave="onLeave"
      >
        <input
          ref="linkInput"
          v-model="linkUrl"
          type="url"
          class="bubble-menu__link-input"
          :placeholder="t('editorNote.bubbleMenu.urlPlaceholder')"
          @keydown.enter.prevent="applyLink"
          @keydown.esc.prevent="closeFlyout"
          @blur="onLinkInputBlur"
        />

        <!-- <button type="button" class="bubble-menu__color-item" @click="applyLink">
          <span class="bubble-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/></svg>
          </span>
          <span class="bubble-menu__label">{{ activeLink() ? t('editorNote.bubbleMenu.updateLink') : t('editorNote.bubbleMenu.applyLink') }}</span>
        </button> -->

        <button v-if="activeLink()" type="button" class="bubble-menu__color-item" @click="removeLink">
          <span class="bubble-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="m770-302-60-62q40-11 65-42.5t25-73.5q0-50-35-85t-85-35H520v-80h160q83 0 141.5 58.5T880-480q0 57-29.5 105T770-302ZM634-440l-80-80h86v80h-6ZM792-56 56-792l56-56 736 736-56 56ZM440-280H280q-83 0-141.5-58.5T80-480q0-69 42-123t108-71l74 74h-24q-50 0-85 35t-35 85q0 50 35 85t85 35h160v80ZM320-440v-80h65l79 80H320Z"/></svg>
          </span>
          <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.removeLink') }}</span>
        </button>
      </div>
    </div>

    <!-- ------------------------------------------------------------------
    Divider
    ------------------------------------------------------------------- -->

    <!-- <span class="bubble-menu__divider"></span> -->

    <!-- ------------------------------------------------------------------
    Sub-menu for text color and background color
    ------------------------------------------------------------------- -->

    <!-- Button to open text color menu -->
    <div
      class="bubble-menu__color"
      :class="{ 'is-open': openPanel === 'text' }"
      @pointerenter="onEnter($event, 'text')"
      @pointerleave="onLeave"
    >
      <button type="button" class="bubble-menu__item bubble-menu__color-trigger" :aria-expanded="openPanel === 'text'" @click="toggle('text')">
        <span class="bubble-menu__icon" :style="{ color: activeTextColor() || '' }">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M80 0v-160h800V0H80Zm140-280 210-560h100l210 560h-96l-50-144H368l-52 144h-96Zm176-224h168l-82-232h-4l-82 232Z"/></svg>
        </span>

        <!-- Label -->
        <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.color') }}</span>

        <!-- Chevron svg -->
        <span class="bubble-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <div
        v-show="openPanel === 'text'"
        class="bubble-menu__colors"
        @pointerenter="onEnter($event, 'text')"
        @pointerleave="onLeave"
      >
        <button
          v-for="c in editorColors"
          :key="c.value"
          type="button"
          class="bubble-menu__color-item"
          :class="{ 'is-active': activeTextColor() === c.value }"
          :aria-pressed="activeTextColor() === c.value"
          :title="t(c.name)"
          @click="setTextColor(c.value)"
        >
          <span class="bubble-menu__swatch" :style="{ background: c.value }"></span>
          <span class="bubble-menu__label">{{ t(c.name) }}</span>
          <span class="bubble-menu__check" :class="{ 'is-shown': activeTextColor() === c.value }" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M9.55,18l-5.7-5.7l1.43-1.42l4.28,4.28l9.18-9.18L20.15,7.4L9.55,18Z"/></svg>
          </span>
        </button>

        <button type="button" class="bubble-menu__color-item" :title="t('editorNote.bubbleMenu.removeColor')" @click="clearTextColor">
          <span class="bubble-menu__swatch bubble-menu__swatch--clear">✕</span>
          <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.removeColor') }}</span>
        </button>
      </div>
    </div>

    <!-- Button to open background color menu -->
    <div
      class="bubble-menu__color"
      :class="{ 'is-open': openPanel === 'background' }"
      @pointerenter="onEnter($event, 'background')"
      @pointerleave="onLeave"
    >
      <button type="button" class="bubble-menu__item bubble-menu__color-trigger" :aria-expanded="openPanel === 'background'" @click="toggle('background')">
        <span class="bubble-menu__icon" :style="{ color: activeBackgroundColor() || '' }">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M80 0v-160h800V0H80Zm504-480L480-584 320-424l103 104 161-160Zm-47-160 103 103 160-159-104-104-159 160Zm-84-29 216 216-189 190q-24 24-56.5 24T367-263l-27 23H140l126-125q-24-24-25-57.5t23-57.5l189-189Zm0 0 187-187q24-24 56.5-24t56.5 24l104 103q24 24 24 56.5T857-640L669-453 453-669Z"/></svg>
        </span>
        <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.background') }}</span>
        <span class="bubble-menu__chevron" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
        </span>
      </button>

      <div
        v-show="openPanel === 'background'"
        class="bubble-menu__colors"
        @pointerenter="onEnter($event, 'background')"
        @pointerleave="onLeave"
      >
        <button
          v-for="c in editorColors"
          :key="c.value"
          type="button"
          class="bubble-menu__color-item"
          :class="{ 'is-active': activeBackgroundColor() === c.value }"
          :aria-pressed="activeBackgroundColor() === c.value"
          :title="t(c.name)"
          @click="setBackgroundColor(c.value)"
        >
          <span class="bubble-menu__swatch" :style="{ background: c.value }"></span>
          <span class="bubble-menu__label">{{ t(c.name) }}</span>
          <span class="bubble-menu__check" :class="{ 'is-shown': activeBackgroundColor() === c.value }" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M9.55,18l-5.7-5.7l1.43-1.42l4.28,4.28l9.18-9.18L20.15,7.4L9.55,18Z"/></svg>
          </span>
        </button>

        <button type="button" class="bubble-menu__color-item" :title="t('editorNote.bubbleMenu.removeColor')" @click="clearBackgroundColor">
          <span class="bubble-menu__swatch bubble-menu__swatch--clear">✕</span>
          <span class="bubble-menu__label">{{ t('editorNote.bubbleMenu.removeColor') }}</span>
        </button>
      </div>
    </div>
  </BubbleMenu>
</template>

<style scoped>
.bubble-menu {
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: var(--menu-padding);
  border-radius: var(--menu-radius);
  background: var(--toolbar-background);
  box-shadow: var(--toolbar-shadow);
  font-size: var(--font-size-md);
  z-index: 30;
}

/* One row: icon + label. */
.bubble-menu__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--toolbar-button-text-color);
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  cursor: pointer;

  /* Ease the hover highlight in/out instead of snapping instantly. */
  transition-property: background-color, color, transform;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

/* An option that doesn't apply to the selection (Math across several blocks). */
.bubble-menu__item:disabled {
  opacity: 0.4;
  cursor: default;
  pointer-events: none;
}

.bubble-menu__item:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
  box-shadow: var(--toolbar-button-shadow-hover);
  transform: translateX(var(--toolbar-button-offset-hover));
}

/* A chosen option (e.g. Bold, the alignment in use): brighter text and a check at
   the end, as in the table menus. No fill, so it reads apart from the hovered row. */
.bubble-menu__item.is-active,
.bubble-menu__color-item.is-active {
  color: var(--toolbar-button-text-color-hover);
}

/* Takes the free width, so the check and chevron sit at the row's end. */
.bubble-menu__label {
  flex: 1;
  min-width: 0;
}

/* The check after a chosen option's label. Every option row keeps its room, so a
   panel doesn't change width when an option is turned on or off. */
.bubble-menu__check {
  display: inline-flex;
  flex: none;
  margin-left: 6px;
  visibility: hidden;
}

.bubble-menu__check.is-shown {
  visibility: visible;
}

.bubble-menu__check svg {
  width: 16px;
  height: 16px;
}

/* The link row's check sits just before its chevron. */
.bubble-menu__check + .bubble-menu__chevron {
  margin-left: 6px;
}

/* Icon shown before each label. */
.bubble-menu__icon {
  display: inline-flex;
  flex: none;
  color: var(--toolbar-button-icon-color); /* muted; brightens with the row on hover */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.bubble-menu__item:hover .bubble-menu__icon {
  color: inherit;
}

.bubble-menu__icon svg {
  width: 18px;
  height: 18px;
}

.bubble-menu__item.is-active .bubble-menu__icon {
  color: inherit;  /* match the chosen row's brighter text */
}

/* --------------------------------------------------------------------------
Color section
-------------------------------------------------------------------------- */

/* Thin separator between the mark buttons and the color rows. */
.bubble-menu__divider {
  display: block;
  height: 1px;
  margin: 4px 6px;
  background: var(--toolbar-separator-color);
  opacity: 0.35;
}

/* Groups a trigger row with its fly-out list for hover handling, and is the
   positioning context for that fly-out: `position: relative` makes the
   absolutely-positioned panel inside anchor to this row, so the panel's top
   lines up with its trigger button rather than with the menu's top. */
.bubble-menu__color {
  position: relative;
  width: 100%;
}

/* A chevron pushed to the right edge, hinting the row opens a submenu. */
.bubble-menu__chevron {
  display: inline-flex;
  flex: none;
  margin-left: auto;
  color: var(--toolbar-button-icon-color);
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.bubble-menu__chevron svg {
  width: 16px;
  height: 16px;
}

.bubble-menu__color-trigger:hover .bubble-menu__chevron {
  color: inherit;
}

/* The second list (swatch + color name), opening to the right of the toolbar. */
.bubble-menu__colors {
  position: absolute;
  top: calc(-1 * var(--menu-padding));  /* Its own padding, so its first row lines up with the trigger row (see .bubble-menu__color). */
  left: 100%;
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: var(--menu-padding);
  /* margin-left: 8px; */
  transform: translateX(8px);
  border-radius: var(--menu-radius);
  background: var(--toolbar-flyout-background);
  box-shadow: var(--toolbar-shadow);
  z-index: 30;
}

/* Near the window's right edge they open to the left instead, with the chevrons
   turned (see updateFlyoutSide). */
.bubble-menu--flyouts-left .bubble-menu__colors {
  left: auto;
  right: 100%;
  transform: translateX(-8px);
}

.bubble-menu--flyouts-left .bubble-menu__chevron {
  transform: scaleX(-1);
}

/* The link fly-out is a little wider to fit a URL, with the input sitting above
   the Apply / Remove rows. */
.bubble-menu__link-panel {
  min-width: 180px;
  gap: 6px;
}

.bubble-menu__link-input {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 10px;
  border: 1px solid var(--note-bubble-menu-link-input-border-color);
  border-radius: var(--radius-lg);
  background: var(--note-bubble-menu-link-input-background);
  color: var(--note-bubble-menu-link-input-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
}

.bubble-menu__link-input::placeholder {
  color: var(--note-bubble-menu-link-input-placeholder-text-color);
}

.bubble-menu__link-input:focus {
  outline: none;
  border-color: var(--note-bubble-menu-link-input-border-color-focus);
}

/* One color row: colored square + name (mirrors .bubble-menu__item). */
.bubble-menu__color-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--toolbar-button-text-color);
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--toolbar-button-transition-duration);
  transition-timing-function: var(--toolbar-button-transition-timing-function);
}

.bubble-menu__color-item:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
  box-shadow: var(--toolbar-button-shadow-hover);
  transform: translateX(var(--toolbar-button-offset-hover));
}

/* The colored dot. */
.bubble-menu__swatch {
  width: 16px;
  height: 16px;
  flex: none;
  border: 1px solid var(--note-bubble-menu-swatch-border-color);
  border-radius: 50%;
}

/* The "remove color" dot shows an ✕ instead of a color. */
.bubble-menu__swatch--clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--note-bubble-menu-swatch-none-mark-color);
  font-size: var(--font-size-xs);
}

/* --------------------------------------------------------------------------
Narrow and touch screens
-------------------------------------------------------------------------- */

/* Larger, for fingers. */
@media (pointer: coarse) {
  .bubble-menu__item,
  .bubble-menu__color-item {
    padding: 12px 10px;
  }
}

/* No room beside the menu: an open list replaces its rows. The row that opened it stays
   on top, with its chevron pointing back. */
.bubble-menu--panel-open .bubble-menu__color:not(.is-open) {
  display: none;
}

/* As tall as the room allows (see menuPlacement.ts), scrolling beyond that: all the rows,
   or the open list below the row that leads back. */
.bubble-menu--compact {
  box-sizing: border-box;
  max-height: min(400px, var(--menu-room, 100vh));
  overflow: hidden auto;
  scrollbar-width: none;
}

.bubble-menu--compact .bubble-menu__color {
  flex: none;
}

.bubble-menu--panel-open .bubble-menu__color {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  min-height: 0;
}

.bubble-menu--compact .bubble-menu__colors {
  position: static;
  min-height: 0;
  overflow: hidden auto; /* a hovered row moves a little to the right */
  scrollbar-width: none;
  padding: 0;
  transform: none;
  border-radius: 0;
  background: none;
  box-shadow: none;
}

.bubble-menu--panel-open .bubble-menu__chevron {
  order: -1;
  margin-left: 0;
  transform: scaleX(-1);
}
</style>
