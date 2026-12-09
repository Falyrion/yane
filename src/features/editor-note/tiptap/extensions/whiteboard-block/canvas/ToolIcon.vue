<script setup>
// -----------------------------------------------------------------------
// ToolIcon
//
// One place for every whiteboard toolbar glyph, so the shape icons render
// identically in the toolbar button, the shape flyout, and anywhere else.
// Most icons are hand-authored primitives on a 24×24 grid, but an icon can opt
// into a different coordinate grid (e.g. Material Symbols use 0 -960 960 960)
// by listing its name in VIEWBOX_960, so those SVGs paste in without rescaling.
// Every icon uses currentColor so it inherits the button's hover/active color.
// -----------------------------------------------------------------------

import { computed } from 'vue'

const props = defineProps({
  // Which glyph to draw: a Tool name, plus 'delete' and 'chevron' for the UI.
  name: { type: String, required: true },
  size: { type: Number, default: 18 },
})

// Icons authored on Material Symbols' 960 grid instead of the default 24 grid.
</script>

<template>
  <svg :width="size" :height="size" viewBox='0 -960 960 960' aria-hidden="true">

    <!-- select: an arrow cursor -->
    <!-- <path
      v-if="name === 'select'"
      d="M516-120 402-402 120-516v-56l720-268-268 720h-56Zm26-148 162-436-436 162 196 78 78 196Zm-78-196Z"
      fill="currentColor"
    /> -->
    <path
      v-if="name === 'select'"
      d="M444-120 558-402 840-516v-56L120-840l268 720h56Zm-26-148-162-436 436 162-196 78-78 196Zm78-196Z"
      fill="currentColor"
    />

    <!-- pen: a freehand squiggle -->
    <!-- <path
      v-else-if="name === 'pen'"
      d="M160-120v-170l527-526q12-12 27-18t30-6q16 0 30.5 6t25.5 18l56 56q12 11 18 25.5t6 30.5q0 15-6 30t-18 27L330-120H160Zm80-80h56l393-392-28-29-29-28-392 393v56Zm560-503-57-57 57 57Zm-139 82-29-28 57 57-28-29ZM560-120q74 0 137-37t63-103q0-36-19-62t-51-45l-59 59q23 10 36 22t13 26q0 23-36.5 41.5T560-200q-17 0-28.5 11.5T520-160q0 17 11.5 28.5T560-120ZM183-426l60-60q-20-8-31.5-16.5T200-520q0-12 18-24t76-37q88-38 117-69t29-70q0-55-44-87.5T280-840q-45 0-80.5 16T145-785q-11 13-9 29t15 26q13 11 29 9t27-13q14-14 31-20t42-6q41 0 60.5 12t19.5 28q0 14-17.5 25.5T262-654q-80 35-111 63.5T120-520q0 32 17 54.5t46 39.5Z"
      fill="currentColor"
    /> -->
    <path
      v-else-if="name === 'pen'"
      d="M240-120q-45 0-89-22t-71-58q26 0 53-20.5t27-59.5q0-50 35-85t85-35q50 0 85 35t35 85q0 66-47 113t-113 47Zm0-80q33 0 56.5-23.5T320-280q0-17-11.5-28.5T280-320q-17 0-28.5 11.5T240-280q0 23-5.5 42T220-202q5 2 10 2h10Zm230-160L360-470l358-358q11-11 27.5-11.5T774-828l54 54q12 12 12 28t-12 28L470-360Zm-190 80Z"
      fill="currentColor"
    />
    
    <!-- rect -->
    <!-- roundedRect: the rect's frame, with clearly rounder corners -->
    <path
      v-else-if="name === 'roundedRect'"
      d="M240-160q-66 0-113-47T80-320v-320q0-66 47-113t113-47h480q66 0 113 47t47 113v320q0 66-47 113t-113 47H240Zm0-80h480q33 0 56.5-23.5T800-320v-320q0-33-23.5-56.5T720-720H240q-33 0-56.5 23.5T160-640v320q0 33 23.5 56.5T240-240Z"
      fill="currentColor"
    />

    <path
      v-else-if="name === 'rect'"
      d="M80-160v-640h800v640H80Zm80-80h640v-480H160v480Zm0 0v-480 480Z"
      fill="currentColor"
    />

    <path
      v-else-if="name === 'ellipse'"
      d="M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"
      fill="currentColor"
    />

    <path
      v-else-if="name === 'triangle'"
      d="m80-160 400-640 400 640H80Zm144-80h512L480-650 224-240Zm256-205Z"
      fill="currentColor"
    />

    <path
      v-else-if="name === 'diamond'"
      d="M480-200 200-480l280-280 280 280-280 280Zm0-114 166-166-166-166-166 166 166 166Zm0-166Z"
      fill="currentColor"
    />

    <path
      v-else-if="name === 'hexagon'"
      d="M272-120 64-480l208-360h416l208 360-208 360H272Zm46-80h324l161-280-161-280H318L156-480l162 280Zm162-280Z"
      fill="currentColor"
    />

    <path
      v-else-if="name === 'star'"
      d="m354-287 126-76 126 77-33-144 111-96-146-13-58-136-58 135-146 13 111 97-33 143ZM233-120l65-281L80-590l288-25 112-265 112 265 288 25-218 189 65 281-247-149-247 149Zm247-350Z"
      fill="currentColor"
    />

    <!-- line: a diagonal bar (swap for a Material path if preferred) -->
    <path
      v-else-if="name === 'line'"
      d="M248-192 192-248 712-768 768-712 248-192Z"
      fill="currentColor"
    />
    
    <!-- arrow -->
    <path
      v-else-if="name === 'arrow'"
      d="m216-160-56-56 464-464H360v-80h400v400h-80v-264L216-160Z"
      fill="currentColor"
    />

    <!-- doubleArrow: Material "open_in_full" (heads on both ends) -->
    <path
      v-else-if="name === 'doubleArrow'"
      d="M120-120v-320h80v184l504-504H520v-80h320v320h-80v-184L256-200h184v80H120Z"
      fill="currentColor"
    />

    <!-- text: Material Symbols glyph (960 grid; see VIEWBOX_960) -->
    <path
      v-else-if="name === 'text'"
      d="M280-160v-520H80v-120h520v120H400v520H280Zm360 0v-320H520v-120h360v120H760v320H640Z"
      fill="currentColor"
    />


    <!-- Eraser -->
    <path
      v-else-if="name === 'eraser'"
      d="M690-240h190v80H610l80-80Zm-500 80-85-85q-23-23-23.5-57t22.5-58l440-456q23-24 56.5-24t56.5 23l199 199q23 23 23 57t-23 57L520-160H190Zm296-80 314-322-198-198-442 456 64 64h262Zm-6-240Z"
      fill="currentColor"
    />

    <!-- delete -->
    <path
      v-else-if="name === 'delete'"
      d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"
      fill="currentColor"
    />

    <!-- more: Material Symbols "more_vert" (kebab) -->
    <path
      v-else-if="name === 'more'"
      d="M480-160q-33 0-56.5-23.5T400-240q0-33 23.5-56.5T480-320q33 0 56.5 23.5T560-240q0 33-23.5 56.5T480-160Zm0-240q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm0-240q-33 0-56.5-23.5T400-720q0-33 23.5-56.5T480-800q33 0 56.5 23.5T560-720q0 33-23.5 56.5T480-640Z"
      fill="currentColor"
    />

    <!-- chevron: a dropdown affordance on the active shape button -->
    <path
      v-else-if="name === 'chevron'"
      d="m280-400 200-200 200 200H280Z"
      fill="currentColor"
    />

  </svg>
</template>
