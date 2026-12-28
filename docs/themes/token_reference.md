# Theme token reference

<!-- Generated from src/shared/styles/themes/base.css by
     src/features/settings/themes/tokenReference.test.ts. Don't edit it by hand: change
     base.css and run `npx vitest run -u`. -->

Every token a theme can set: 510 of them, with the value the Dark theme gives them
(`src/shared/styles/themes/base.css`). How to make a theme is in [README.md](./README.md).

- **Base tokens** (`--color-*`, `--font-family-*`, `--shadow-*`) are the theme's palette. Every
  other token defaults to one of them, so a simple theme only sets these.
- **The other tokens** are for one part of the app. A default like `var(--color-accent)` means
  the token follows that one until a theme sets it itself.
- `color-mix(in srgb, var(--color-tint) 8%, transparent)` is a faint tint of `--color-tint`
  (white in a dark theme, black in a light one).
- A default that is a fixed color (not a `var()`) was made for a dark theme. A light theme
  has to set those itself.

# Table of contents

- [Base tokens](#base-tokens)
- [Shared components](#shared-components)
- [App shell](#app-shell)
- [Note editor](#note-editor)
- [Whiteboard page (drawn on a canvas: read by the renderer)](#whiteboard-page-drawn-on-a-canvas-read-by-the-renderer)
- [Graph (drawn on a canvas: read by the renderer)](#graph-drawn-on-a-canvas-read-by-the-renderer)
- [App pages](#app-pages)

## Base tokens

### Backgrounds

| Token | Default | Used for |
|---|---|---|
| `--color-background-app` | `#202020` | The frame: sidebar, title bar, app pages |
| `--color-background-page` | `#191919` | Note page, graph, whiteboards |
| `--color-background-raised` | `#242425` | Menus, toolbars, popovers, dialogs |
| `--color-background-inset` | `#232323` | Code blocks |
| `--color-background-inset-subtle` | `#1f1f1f` | Callouts |
| `--color-background-input` | `#1e1e1f` | Search fields in pickers |
| `--color-background-control` | `#2a2a2a` | Grips and small controls |
| `--color-background-hover` | `#373739` | Hovered rows in menus and the sidebar |

### Text and icons

| Token | Default | Used for |
|---|---|---|
| `--color-text-strong` | `#f0efed` | Note text, titles |
| `--color-text-emphasis` | `#e3e3e3` | Hovered rows, picker text |
| `--color-text-normal` | `#d6d6d6` | Text on app pages |
| `--color-text-secondary` | `#c9c9cc` | Buttons and rows that aren't menu items |
| `--color-text-quiet` | `#aaaaae` | Sidebar and menu text |
| `--color-text-muted` | `#b0b0b0` | Descriptions, quotes |
| `--color-text-subtle` | `#8a8a8e` | Hints, section labels, menu icons |
| `--color-text-faint` | `#7c7974` | Group labels, sidebar section labels |
| `--color-text-placeholder` | `#6b6b6b` | Placeholders, the drag grip |
| `--color-text-bright` | `#fff` | Text that lights up: hovered and selected rows |
| `--color-icon` | `#737373` | Icons in the sidebar and title bar |
| `--color-text-on-accent` | `#fff` | Text and checkmarks on the accent or on red |

### Lines and fills

| Token | Default | Used for |
|---|---|---|
| `--color-border` | `#333335` | Borders of pickers and inputs |
| `--color-border-strong` | `#444444` | Dashed outlines, separators, the quote bar |
| `--color-divider` | `#383838` | Lines inside toolbars and tables |
| `--color-fill` | `#3a3a3a` | Scrollbar thumbs, handles |
| `--color-fill-hover` | `#4a4a4a` |  |
| `--color-tint` | `#ffffff` | Base of all low-opacity tints |

### Roles

| Token | Default | Used for |
|---|---|---|
| `--color-accent` | `#4442b8` | Selected, checked, primary |
| `--color-focus` | `#6ea8fe` | Focus and selection rings, canvas selection |
| `--color-link` | `#6ea8fe` |  |
| `--color-info` | `#5b9dd9` | Drop indicator, focused search field |
| `--color-danger` | `#FF0E0E` | Destructive actions |
| `--color-error` | `#f06a5d` | Alerts, the timeline's "today" |
| `--color-success` | `#4ade80` | "Copied" |

### Shadows and overlays

| Token | Default | Used for |
|---|---|---|
| `--color-shadow` | `rgb(0 0 0 / 40%)` |  |
| `--color-backdrop` | `rgb(0 0 0 / 50%)` | Behind dialogs |
| `--shadow-raised` | `0 8px 24px var(--color-shadow)` |  |

### Fonts

| Token | Default | Used for |
|---|---|---|
| `--font-family-interface` | `"Figtree Variable", "Segoe UI", -apple-system, sans-serif` |  |
| `--font-family-note` | `var(--font-family-interface)` |  |
| `--font-family-heading` | `var(--font-family-note)` |  |

### Motion

Every hover, focus and selection change, and small panels opening. A duration of 0s turns them all off.

| Token | Default | Used for |
|---|---|---|
| `--transition-duration` | `0.15s` |  |
| `--transition-timing-function` | `ease` |  |

## Shared components

### Menu

Context menus, dropdowns, slash command, emoji suggestions.

| Token | Default | Used for |
|---|---|---|
| `--menu-background` | `var(--color-background-raised)` |  |
| `--menu-shadow` | `var(--shadow-raised)` |  |

#### --menu-radius

Var(--menu-item-radius);.

| Token | Default | Used for |
|---|---|---|
| `--menu-radius` | `var(--radius-2xl)` |  |
| `--menu-text-color` | `var(--color-text-quiet)` |  |
| `--menu-icon-color` | `var(--color-text-subtle)` |  |
| `--menu-muted-text-color` | `var(--menu-icon-color)` | Info lines, e.g. element counts |
| `--menu-section-label-text-color` | `var(--color-text-subtle)` |  |
| `--menu-separator-color` | `var(--menu-icon-color)` | Drawn at reduced opacity |
| `--menu-scrollbar-thumb-background` | `var(--color-fill)` |  |
| `--menu-padding` | `8px` | Between the panel's edge and its rows |
| `--menu-item-height` | `34px` | Taller where a row needs it, e.g. on touch screens |
| `--menu-item-padding` | `0 10px` | Before the icon and after the label |
| `--menu-item-radius` | `var(--radius-sm)` |  |
| `--menu-item-font-weight` | `500` |  |
| `--menu-item-text-color-hover` | `var(--color-text-emphasis)` |  |
| `--menu-item-background-hover` | `var(--color-background-hover)` |  |
| `--menu-item-shadow-hover` | `none` |  |
| `--menu-item-offset-hover` | `2px` | How far a row slides right on hover |
| `--menu-item-transition-duration` | `var(--transition-duration)` | A row's fade and slide |
| `--menu-item-transition-timing-function` | `var(--transition-timing-function)` |  |
| `--menu-item-background-selected` | `var(--color-accent)` |  |
| `--menu-item-text-color-selected` | `var(--color-text-on-accent)` |  |
| `--menu-item-danger-text-color` | `var(--color-danger)` | Destructive rows, e.g. "Delete" |

#### Text fields inside a menu

Language search, timeline dates and titles.

| Token | Default | Used for |
|---|---|---|
| `--menu-input-background` | `var(--menu-background)` |  |
| `--menu-input-border-color` | `var(--color-background-hover)` |  |
| `--menu-input-border-color-focus` | `var(--color-focus)` |  |
| `--menu-input-text-color` | `var(--color-text-bright)` |  |
| `--menu-input-placeholder-text-color` | `var(--menu-icon-color)` |  |

### Toolbar

Floating toolbars and control strips.

| Token | Default | Used for |
|---|---|---|
| `--toolbar-background` | `var(--menu-background)` |  |
| `--toolbar-shadow` | `var(--menu-shadow)` |  |
| `--toolbar-radius` | `var(--radius-2xl)` |  |
| `--toolbar-separator-color` | `var(--menu-separator-color)` |  |
| `--toolbar-section-label-text-color` | `var(--menu-section-label-text-color)` |  |
| `--toolbar-button-text-color` | `var(--menu-text-color)` |  |
| `--toolbar-button-icon-color` | `var(--menu-icon-color)` |  |
| `--toolbar-button-background-hover` | `var(--menu-item-background-hover)` |  |
| `--toolbar-button-text-color-hover` | `var(--menu-item-text-color-hover)` |  |
| `--toolbar-button-shadow-hover` | `var(--menu-item-shadow-hover)` |  |
| `--toolbar-button-offset-hover` | `var(--menu-item-offset-hover)` |  |
| `--toolbar-button-transition-duration` | `var(--menu-item-transition-duration)` |  |
| `--toolbar-button-transition-timing-function` | `var(--menu-item-transition-timing-function)` |  |
| `--toolbar-button-background-selected` | `var(--color-accent)` |  |
| `--toolbar-button-text-color-selected` | `var(--color-text-on-accent)` |  |
| `--toolbar-flyout-background` | `var(--toolbar-background)` |  |
| `--toolbar-flyout-heading-text-color` | `var(--color-text-bright)` |  |

### Popover and pickers

Emoji, special character and page pickers, panels.

| Token | Default | Used for |
|---|---|---|
| `--popover-background` | `var(--menu-background)` |  |
| `--popover-border` | `1px solid var(--color-border)` |  |
| `--popover-shadow` | `var(--menu-shadow)` |  |
| `--popover-radius` | `var(--radius-xl)` |  |
| `--popover-text-color` | `var(--color-text-emphasis)` |  |
| `--picker-search-background` | `var(--color-background-input)` |  |
| `--picker-search-border-color` | `var(--color-border)` |  |
| `--picker-search-border-color-focus` | `var(--color-info)` |  |
| `--picker-search-text-color` | `var(--color-text-emphasis)` |  |
| `--picker-search-placeholder-text-color` | `var(--color-text-faint)` |  |
| `--picker-status-text-color` | `var(--color-text-faint)` | "Loading", "No results" |
| `--picker-tabs-border-color` | `var(--color-border)` |  |
| `--picker-tab-text-color` | `var(--color-text-subtle)` |  |
| `--picker-tab-text-color-hover` | `rgb(218 218 218)` |  |
| `--picker-tab-background-hover` | `var(--color-background-hover)` |  |
| `--picker-group-label-text-color` | `var(--color-text-faint)` |  |
| `--picker-group-label-background` | `var(--popover-background)` |  |
| `--picker-item-background-hover` | `var(--color-background-hover)` | Emoji, character or page under the pointer |
| `--picker-item-icon-color` | `var(--color-text-secondary)` |  |
| `--picker-item-secondary-text-color` | `var(--color-text-faint)` | A page's path |
| `--picker-scrollbar-thumb-background` | `var(--color-fill-hover)` |  |

### Dialog

| Token | Default | Used for |
|---|---|---|
| `--dialog-background` | `var(--color-background-raised)` |  |
| `--dialog-shadow` | `var(--shadow-raised)` |  |
| `--dialog-radius` | `var(--radius-2xl)` |  |
| `--dialog-backdrop-background` | `var(--color-backdrop)` |  |
| `--dialog-title-text-color` | `var(--color-text-bright)` |  |
| `--dialog-body-text-color` | `var(--color-text-quiet)` |  |
| `--dialog-emphasis-text-color` | `var(--color-text-bright)` | Bold words in the body, e.g. a page's name |
| `--dialog-danger-icon-color` | `var(--color-danger)` |  |
| `--dialog-button-outline-color-focus` | `var(--color-accent)` |  |

### Buttons

| Token | Default | Used for |
|---|---|---|
| `--button-radius` | `var(--radius-md)` |  |

#### Quiet

A faint tint, e.g. on the welcome screen.

| Token | Default | Used for |
|---|---|---|
| `--button-quiet-background` | `color-mix(in srgb, var(--color-tint) 6%, transparent)` |  |
| `--button-quiet-background-hover` | `color-mix(in srgb, var(--color-tint) 10%, transparent)` |  |
| `--button-quiet-text-color` | `var(--color-text-normal)` |  |

#### Ghost

No background at all.

| Token | Default | Used for |
|---|---|---|
| `--button-ghost-text-color` | `var(--color-text-muted)` |  |

#### Secondary

A solid fill, e.g. "Cancel" in a dialog.

| Token | Default | Used for |
|---|---|---|
| `--button-secondary-background` | `var(--color-background-hover)` |  |
| `--button-secondary-background-hover` | `var(--color-fill-hover)` |  |
| `--button-secondary-text-color` | `var(--color-text-bright)` |  |
| `--button-primary-background` | `var(--color-accent)` |  |
| `--button-primary-background-hover` | `var(--color-accent)` |  |
| `--button-primary-text-color` | `var(--color-text-on-accent)` |  |
| `--button-danger-background` | `rgb(255 14 14 / 16%)` |  |
| `--button-danger-background-hover` | `rgb(255 14 14 / 26%)` |  |
| `--button-danger-text-color` | `#ff4d4d` |  |

### Inputs and form fields

| Token | Default | Used for |
|---|---|---|
| `--input-radius` | `var(--radius-md)` |  |
| `--input-background` | `color-mix(in srgb, var(--color-tint) 4%, transparent)` |  |
| `--input-background-disabled` | `color-mix(in srgb, var(--color-tint) 2%, transparent)` | Read-only fields |
| `--input-border-color` | `color-mix(in srgb, var(--color-tint) 10%, transparent)` |  |
| `--input-text-color` | `var(--color-text-normal)` |  |
| `--input-text-color-disabled` | `var(--color-text-muted)` |  |
| `--input-label-text-color` | `var(--color-text-muted)` |  |
| `--input-hint-text-color` | `var(--color-text-subtle)` |  |
| `--input-error-text-color` | `#f08a80` | Validation messages |

### Small controls

#### Small inline controls inside content and page headers

Icon buttons, linked rows, the "more" button.

| Token | Default | Used for |
|---|---|---|
| `--control-text-color` | `var(--color-text-quiet)` |  |
| `--control-icon-color` | `var(--color-text-subtle)` |  |
| `--control-border-color` | `var(--color-background-hover)` |  |
| `--control-background-hover` | `var(--color-background-hover)` |  |
| `--control-text-color-hover` | `var(--color-text-bright)` |  |
| `--control-shadow-hover` | `none` |  |
| `--switch-track-background` | `color-mix(in srgb, var(--color-tint) 15%, transparent)` |  |
| `--switch-track-background-checked` | `var(--color-accent)` |  |
| `--switch-thumb-background` | `#fff` |  |
| `--checkbox-radius` | `var(--radius-xs)` |  |
| `--checkbox-border-color` | `var(--color-icon)` |  |
| `--checkbox-background-checked` | `var(--color-accent)` |  |
| `--checkbox-check-color` | `var(--color-text-on-accent)` |  |
| `--slider-label-text-color` | `var(--color-text-subtle)` |  |
| `--slider-value-text-color` | `var(--color-text-bright)` |  |
| `--slider-track-background` | `var(--color-background-hover)` |  |
| `--slider-fill-background` | `var(--color-accent)` |  |
| `--slider-thumb-background` | `#fff` |  |

#### Segmented controls

A row of options with a thumb on the chosen one, in the colors of the sidebar and a hovered row in it.

| Token | Default | Used for |
|---|---|---|
| `--segment-radius` | `var(--radius-lg)` |  |
| `--segment-track-background` | `var(--sidebar-background)` |  |
| `--segment-thumb-background` | `var(--color-background-hover)` |  |
| `--segment-text-color` | `var(--color-icon)` |  |
| `--segment-text-color-hover` | `var(--color-text-emphasis)` |  |
| `--segment-text-color-selected` | `var(--color-text-bright)` |  |

#### Color swatches in pickers and flyouts

| Token | Default | Used for |
|---|---|---|
| `--swatch-border-color` | `var(--color-border-strong)` |  |
| `--swatch-button-background-hover` | `var(--color-background-hover)` |  |
| `--swatch-none-mark-color` | `var(--color-text-quiet)` | The slash on "no color" |
| `--swatch-ring-color-selected` | `#fff` |  |
| `--swatch-ring-gap-color` | `var(--color-background-raised)` | Between swatch and ring: the surface behind |
| `--focus-ring-color` | `var(--color-focus)` |  |
| `--spinner-track-color` | `color-mix(in srgb, var(--color-tint) 14%, transparent)` |  |
| `--spinner-indicator-color` | `var(--color-text-strong)` |  |
| `--keyboard-key-background` | `color-mix(in srgb, var(--color-tint) 6%, transparent)` |  |
| `--keyboard-key-text-color` | `var(--color-text-normal)` |  |
| `--keyboard-key-icon-color` | `#a3a3a8` |  |
| `--tag-background` | `color-mix(in srgb, var(--color-tint) 8%, transparent)` |  |
| `--tag-text-color` | `var(--color-text-muted)` |  |
| `--alert-error-background` | `rgb(240 106 93 / 9%)` |  |
| `--alert-error-icon-color` | `var(--color-error)` |  |
| `--alert-error-text-color` | `var(--color-text-muted)` |  |
| `--alert-error-emphasis-text-color` | `var(--color-text-normal)` |  |
| `--page-section-divider-border` | `1px solid #5454547a` | Between sections on Home, Settings, welcome |

#### The small × that removes a page's icon

| Token | Default | Used for |
|---|---|---|
| `--icon-remove-button-background` | `var(--menu-background)` |  |
| `--icon-remove-button-border` | `1px solid var(--color-border)` |  |
| `--icon-remove-button-icon-color` | `var(--color-text-secondary)` |  |
| `--icon-remove-button-background-hover` | `var(--color-background-hover)` |  |
| `--icon-remove-button-icon-color-hover` | `var(--color-text-bright)` |  |

### Cards

Home and the welcome screen.

| Token | Default | Used for |
|---|---|---|
| `--card-radius` | `var(--radius-2xl)` |  |
| `--card-background` | `color-mix(in srgb, var(--color-tint) 3.5%, transparent)` |  |
| `--card-background-hover` | `color-mix(in srgb, var(--color-tint) 5.5%, transparent)` |  |
| `--card-border-color-hover` | `color-mix(in srgb, var(--color-tint) 14%, transparent)` |  |
| `--card-offset-hover` | `2px` | How far a card moves on hover |
| `--card-transition-duration` | `var(--transition-duration)` |  |
| `--card-transition-timing-function` | `var(--transition-timing-function)` |  |
| `--card-title-text-color` | `var(--color-text-normal)` |  |
| `--card-text-color` | `var(--color-text-subtle)` |  |
| `--card-icon-color` | `#a3a3a8` |  |

### Scrollbars

| Token | Default | Used for |
|---|---|---|
| `--scrollbar-thumb-background` | `var(--color-fill)` |  |
| `--scrollbar-thumb-background-hover` | `var(--color-fill-hover)` |  |

## App shell

| Token | Default | Used for |
|---|---|---|
| `--app-background` | `var(--color-background-app)` |  |
| `--app-page-background` | `var(--color-background-page)` | Home, Settings, the welcome screen, error pages |
| `--app-font-family` | `var(--font-family-interface)` |  |
| `--app-text-color` | `var(--color-text-normal)` |  |
| `--app-hint-text-color` | `var(--color-text-subtle)` | Descriptions and hints on app pages |

### Title bar

| Token | Default | Used for |
|---|---|---|
| `--titlebar-background` | `var(--color-background-app)` |  |
| `--titlebar-title-text-color` | `var(--color-icon)` |  |
| `--titlebar-brand-text-color` | `var(--color-text-quiet)` | "yane." over the sidebar |
| `--titlebar-icon-color` | `var(--color-icon)` |  |
| `--titlebar-button-background-hover` | `color-mix(in srgb, var(--color-tint) 10%, transparent)` |  |
| `--titlebar-button-icon-color-hover` | `var(--color-text-emphasis)` |  |
| `--titlebar-close-button-background-hover` | `#e81123` | Windows close-button red |
| `--titlebar-close-button-icon-color-hover` | `#fff` |  |
| `--titlebar-tab-text-color` | `var(--color-text-quiet)` |  |
| `--titlebar-tab-text-color-hover` | `var(--sidebar-item-text-color-hover)` |  |
| `--titlebar-tab-text-color-active` | `var(--sidebar-item-text-color-selected)` | As the open page's row in the sidebar |
| `--titlebar-tab-font-weight` | `500` |  |
| `--titlebar-tab-font-weight-active` | `var(--sidebar-item-font-weight-selected)` |  |
| `--titlebar-tab-icon-color` | `var(--color-icon)` |  |
| `--titlebar-tab-background-hover` | `var(--sidebar-item-background-hover)` |  |
| `--titlebar-tab-background-active` | `var(--color-background-page)` | The active tab runs into the page below it |
| `--titlebar-tab-separator-color` | `color-mix(in srgb, var(--color-tint) 18%, transparent)` | Line between two inactive tabs, and after the last one |

### Sidebar

| Token | Default | Used for |
|---|---|---|
| `--sidebar-background` | `var(--color-background-app)` |  |
| `--sidebar-width` | `260px` | The title bar's tabs start where it ends |
| `--sidebar-width-collapsed` | `52px` | The rail: the buttons' width (20px icon + 2 × 6px padding) plus the sidebar's padding |
| `--sidebar-section-label-text-color` | `var(--color-text-subtle)` |  |
| `--sidebar-item-text-color` | `var(--color-text-quiet)` |  |
| `--sidebar-item-icon-color` | `var(--color-icon)` |  |
| `--sidebar-item-text-color-hover` | `var(--color-text-emphasis)` |  |
| `--sidebar-item-icon-color-hover` | `var(--sidebar-item-text-color-hover)` | Also the "more" dots on a page row |
| `--sidebar-item-background-hover` | `color-mix(in srgb, var(--color-tint) 4%, transparent)` |  |
| `--sidebar-item-background-selected` | `color-mix(in srgb, var(--color-tint) 8%, transparent)` | The open page's row |
| `--sidebar-item-text-color-selected` | `var(--color-text-strong)` |  |
| `--sidebar-item-font-weight-selected` | `var(--note-paragraph-bold-font-weight)` | As bold text in a note |
| `--sidebar-footer-border-color` | `color-mix(in srgb, var(--color-tint) 6%, transparent)` | The line above the footer |
| `--sidebar-footer-button-text-color` | `var(--color-text-faint)` | Home, Settings at the bottom |
| `--sidebar-workspace-button-text-color` | `var(--color-text-quiet)` |  |
| `--sidebar-file-tree-guide-color` | `color-mix(in srgb, var(--color-tint) 8%, transparent)` | The line beside sub-pages |
| `--sidebar-file-tree-drop-indicator-color` | `var(--color-focus)` | The editor's drop line |
| `--sidebar-file-tree-drop-target-background` | `var(--sidebar-item-background-selected)` | A page a page is dropped into |
| `--sidebar-item-offset-hover` | `2px` | How far a row slides right on hover: sidebar, file tree, recent pages |
| `--sidebar-file-tree-chevron-transition-duration` | `0.25s` | A folder's chevron pops and turns in on hover |

### Top bar

The page header with breadcrumb, icon and "more" button.

| Token | Default | Used for |
|---|---|---|
| `--top-bar-background` | `var(--color-background-page)` |  |
| `--top-bar-breadcrumb-text-color` | `var(--color-text-quiet)` |  |
| `--top-bar-breadcrumb-text-color-hover` | `var(--note-text-color)` |  |
| `--top-bar-breadcrumb-text-color-selected` | `var(--note-text-color)` |  |
| `--top-bar-breadcrumb-separator-color` | `var(--color-icon)` |  |
| `--top-bar-title-input-placeholder-text-color` | `var(--color-icon)` |  |
| `--top-bar-button-icon-color-open` | `var(--note-text-color)` |  |

### A page that can't be opened

| Token | Default | Used for |
|---|---|---|
| `--page-error-text-color` | `var(--color-text-strong)` |  |

## Note editor

### Page and text

| Token | Default | Used for |
|---|---|---|
| `--note-page-background` | `var(--color-background-page)` |  |
| `--note-text-color` | `var(--color-text-strong)` |  |
| `--note-muted-text-color` | `var(--color-text-muted)` |  |
| `--note-placeholder-text-color` | `var(--color-text-placeholder)` |  |
| `--note-caret-color` | `var(--note-text-color)` |  |
| `--note-font-family` | `var(--font-family-note)` |  |
| `--note-paragraph-font-size` | `16px` |  |
| `--note-paragraph-bold-font-weight` | `600` |  |
| `--note-paragraph-line-height` | `1.5` |  |
| `--note-paragraph-letter-spacing` | `0` |  |
| `--note-paragraph-margin` | `0 0 1.2rem` |  |

### Title

| Token | Default | Used for |
|---|---|---|
| `--note-title-font-family` | `var(--font-family-heading)` |  |
| `--note-title-font-size` | `38px` |  |
| `--note-title-font-weight` | `700` |  |
| `--note-title-line-height` | `1.2` |  |
| `--note-title-text-color` | `var(--note-text-color)` |  |
| `--note-title-placeholder-text-color` | `var(--color-icon)` |  |

### Headings

| Token | Default | Used for |
|---|---|---|
| `--note-heading-font-family` | `var(--font-family-heading)` |  |
| `--note-heading-text-color` | `var(--note-text-color)` |  |
| `--note-heading-1-font-size` | `32px` |  |
| `--note-heading-1-line-height` | `1.4` |  |
| `--note-heading-1-letter-spacing` | `0` |  |
| `--note-heading-1-margin` | `2rem 0 1rem` |  |
| `--note-heading-2-font-size` | `24px` |  |
| `--note-heading-2-line-height` | `1.5` |  |
| `--note-heading-2-letter-spacing` | `0` |  |
| `--note-heading-2-margin` | `2rem 0 1rem` |  |
| `--note-heading-3-font-size` | `20px` |  |
| `--note-heading-3-line-height` | `1.5` |  |
| `--note-heading-3-letter-spacing` | `0` |  |
| `--note-heading-3-margin` | `2rem 0 0.9rem` |  |

### Icon and banner

| Token | Default | Used for |
|---|---|---|
| `--note-icon-placeholder-color` | `var(--color-icon)` |  |
| `--note-header-button-text-color` | `var(--color-icon)` | "Add icon", "Add banner" above the title |
| `--note-banner-background` | `var(--color-background-inset)` | Before an image is set or while it loads |
| `--note-banner-busy-overlay-background` | `rgb(0 0 0 / 35%)` |  |
| `--note-banner-hint-background` | `rgb(0 0 0 / 55%)` |  |
| `--note-banner-hint-text-color` | `#fff` |  |

### Bubble menu (the toolbar over selected text): link field and color swatches

| Token | Default | Used for |
|---|---|---|
| `--note-bubble-menu-link-input-background` | `var(--color-background-hover)` |  |
| `--note-bubble-menu-link-input-border-color` | `var(--color-text-subtle)` |  |
| `--note-bubble-menu-link-input-border-color-focus` | `var(--color-accent)` |  |
| `--note-bubble-menu-link-input-text-color` | `var(--color-text-bright)` |  |
| `--note-bubble-menu-link-input-placeholder-text-color` | `var(--color-text-quiet)` |  |
| `--note-bubble-menu-swatch-border-color` | `color-mix(in srgb, var(--color-tint) 15%, transparent)` |  |
| `--note-bubble-menu-swatch-none-mark-color` | `var(--color-text-normal)` |  |

### Inline elements

| Token | Default | Used for |
|---|---|---|
| `--note-link-text-color` | `var(--color-link)` |  |
| `--note-link-text-decoration` | `none` |  |
| `--note-link-text-decoration-hover` | `underline` |  |
| `--note-inline-code-background` | `#292927` |  |
| `--note-inline-code-text-color` | `#d27b2b` |  |
| `--note-inline-code-font-family` | `var(--font-family-mono)` |  |
| `--note-text-marker-strength` | `42%` | How strongly a text's background color shows (mixed with transparent) |
| `--note-text-marker-end-strength` | `60%` | The same at the two ends of the marker stroke, which are darker |
| `--note-spoiler-background` | `#2a2a2a` | The bar over hidden text |
| `--note-spoiler-background-hover` | `#2a2a2a` | The bar under the pointer |
| `--note-spoiler-revealed-background` | `#2a2a2a` | Behind spoiler text once it is shown |
| `--note-search-match-background` | `color-mix(in srgb, var(--color-focus) 35%, transparent)` | Behind the words a search found |

### Lists and task lists

| Token | Default | Used for |
|---|---|---|
| `--note-list-padding-left` | `1.3rem` |  |
| `--note-list-padding-top` | `1px` |  |
| `--note-list-padding-bottom` | `1px` |  |
| `--note-list-item-margin-bottom` | `0.3rem` |  |
| `--note-list-item-margin-left` | `0.2rem` |  |
| `--note-list-marker-color` | `#696969` |  |
| `--note-task-list-checkbox-border-color` | `var(--note-list-marker-color)` |  |
| `--note-task-list-checkbox-background-checked` | `var(--color-accent)` |  |
| `--note-task-list-checkbox-check-color` | `var(--color-text-on-accent)` |  |
| `--note-task-list-checked-item-text-color` | `var(--note-muted-text-color)` |  |

### Blocks in general

| Token | Default | Used for |
|---|---|---|
| `--note-block-radius` | `8px` | PDF, HTML embed, image, callout, code, table, sketch and timeline blocks |
| `--note-framed-block-border` | `1px solid #3a3a3c` | PDF, sketch, timeline, an HTML embed without a file, and an equation while it is edited |
| `--note-block-margin-bottom` | `1.2rem` | Below a non-text block: the paragraph gap |
| `--note-stacked-block-margin-bottom` | `0.25rem` | Between row blocks stacked on one another |
| `--note-block-ring-color-selected` | `var(--color-focus)` |  |
| `--note-drag-handle-icon-color` | `var(--color-text-placeholder)` |  |
| `--note-drag-handle-icon-color-hover` | `var(--color-text-secondary)` |  |
| `--note-drag-handle-background-hover` | `var(--color-background-control)` |  |
| `--note-drag-handle-move-transition-duration` | `0.15s` | The handle slides to the block under the mouse; 0s jumps |
| `--note-drag-handle-move-transition-timing-function` | `ease-out` |  |
| `--note-drop-cursor-color` | `var(--color-focus)` |  |
| `--note-drop-cursor-animation-duration` | `300ms` | It grows into place where a block will land |
| `--note-column-resize-handle-color` | `var(--color-focus)` | The line between two columns while resizing |

### Divider, quote, callout

| Token | Default | Used for |
|---|---|---|
| `--note-divider-border` | `1px solid #5454547a` |  |
| `--note-quote-text-color` | `var(--color-text-muted)` |  |
| `--note-quote-border-color` | `var(--color-border-strong)` |  |
| `--note-callout-background` | `var(--color-background-inset-subtle)` |  |
| `--note-callout-text-color` | `var(--note-text-color)` |  |
| `--note-callout-emoji-background-hover` | `color-mix(in srgb, var(--color-tint) 8%, transparent)` |  |

### Code block

| Token | Default | Used for |
|---|---|---|
| `--note-code-block-background` | `var(--color-background-inset)` |  |
| `--note-code-block-border` | `none` |  |
| `--note-code-block-font-family` | `var(--font-family-mono)` |  |
| `--note-code-block-line-number-text-color` | `#7c7c82` |  |
| `--note-code-block-button-text-color` | `#9a9a9e` |  |
| `--note-code-block-button-text-color-hover` | `var(--color-text-emphasis)` |  |
| `--note-code-block-button-background-hover` | `var(--color-background-hover)` |  |
| `--note-code-block-button-border-color` | `#393a36` |  |
| `--note-code-block-button-separator-color` | `var(--color-divider)` |  |
| `--note-code-block-copied-icon-color` | `var(--color-success)` |  |
| `--note-code-block-language-search-text-color` | `var(--menu-text-color)` |  |
| `--note-code-block-syntax-comment-color` | `#959ba6` |  |
| `--note-code-block-syntax-keyword-color` | `#c678dd` |  |
| `--note-code-block-syntax-string-color` | `#98c379` |  |
| `--note-code-block-syntax-number-color` | `#d19a66` |  |
| `--note-code-block-syntax-title-color` | `#61afef` |  |
| `--note-code-block-syntax-type-color` | `#e5c07b` |  |
| `--note-code-block-syntax-attribute-color` | `#e06c75` |  |
| `--note-code-block-syntax-deletion-color` | `#be5046` |  |

### Table

| Token | Default | Used for |
|---|---|---|
| `--note-table-border-color` | `#383838` |  |
| `--note-table-header-background` | `color-mix(in srgb, var(--color-tint) 4%, transparent)` |  |
| `--note-table-header-font-weight` | `var(--note-paragraph-bold-font-weight)` |  |
| `--note-table-cell-selection-color` | `var(--note-table-selection-border-color)` | Drawn faintly over selected cells |
| `--note-table-cell-background-strength` | `24%` | How strongly a cell's background color shows (mixed with transparent) |
| `--note-table-scrollbar-thumb-background` | `var(--note-table-border-color)` |  |
| `--note-table-resize-handle-color` | `var(--note-table-selection-border-color)` | The line on a column border while resizing |
| `--note-table-drop-indicator-color` | `#2783de` | Where a dragged row or column will land |
| `--note-table-handle-color` | `var(--color-text-muted)` | The small pill on a column's top / a row's left edge |
| `--note-table-handle-border-color-hover` | `var(--color-divider)` | On hover it grows into a framed box with a grip |
| `--note-table-handle-background-hover` | `var(--color-fill)` |  |
| `--note-table-handle-icon-color-hover` | `var(--color-text-emphasis)` |  |
| `--note-table-handle-background-pressed` | `#2783de` | While its menu is open or it is dragged |
| `--note-table-handle-icon-color-pressed` | `var(--color-text-on-accent)` |  |
| `--note-table-selection-border-color` | `var(--note-table-handle-background-pressed)` | The frame around the selected cells |
| `--note-table-cell-button-icon-color` | `var(--color-text-on-accent)` | The cell-menu button on that frame |
| `--note-table-add-button-background` | `var(--color-fill)` | The "+" bars on the right and bottom edge |
| `--note-table-add-button-text-color` | `var(--color-text-muted)` |  |
| `--note-table-add-button-background-hover` | `var(--color-fill-hover)` |  |
| `--note-table-add-button-text-color-hover` | `var(--color-text-bright)` |  |

### Image

| Token | Default | Used for |
|---|---|---|
| `--note-image-toolbar-border` | `1px solid var(--color-border)` |  |
| `--note-image-toolbar-button-text-color` | `var(--color-text-secondary)` |  |
| `--note-image-toolbar-separator-color` | `var(--color-border-strong)` |  |
| `--note-image-resize-handle-background` | `var(--menu-background)` |  |
| `--note-image-resize-handle-border-color` | `#fff` |  |
| `--note-image-broken-border-color` | `var(--color-border-strong)` |  |
| `--note-image-broken-text-color` | `var(--note-muted-text-color)` |  |
| `--note-image-caption-text-color` | `var(--note-muted-text-color)` |  |

### Math

| Token | Default | Used for |
|---|---|---|
| `--note-math-source-text-color` | `var(--note-text-color)` |  |
| `--note-math-source-font-family` | `var(--font-family-mono)` | LaTeX while it is edited, and errors |
| `--note-math-placeholder-text-color` | `var(--note-muted-text-color)` |  |
| `--note-math-hint-text-color` | `var(--note-muted-text-color)` |  |
| `--note-math-error-text-color` | `#ff6b6b` |  |

### Mermaid block

| Token | Default | Used for |
|---|---|---|
| `--note-mermaid-background` | `var(--color-background-page)` | What a diagram is drawn on; how dark it is decides whether Mermaid works out its other colours the dark or the light way |
| `--note-mermaid-node-background` | `var(--color-background-inset)` | Boxes, actors, classes and other shapes in a diagram |

### --note-mermaid-node-border-color

Var(--color-border-strong);.

| Token | Default | Used for |
|---|---|---|
| `--note-mermaid-node-border-color` | `var(--color-background-inset)` |  |
| `--note-mermaid-text-color` | `var(--note-text-color)` | Labels in a diagram |
| `--note-mermaid-line-color` | `var(--color-text-subtle)` | Arrows and lines in a diagram |
| `--note-mermaid-source-text-color` | `var(--note-math-source-text-color)` |  |
| `--note-mermaid-source-font-family` | `var(--note-math-source-font-family)` | Mermaid source while it is edited, and errors |
| `--note-mermaid-placeholder-text-color` | `var(--note-math-placeholder-text-color)` |  |
| `--note-mermaid-hint-text-color` | `var(--note-math-hint-text-color)` |  |
| `--note-mermaid-error-text-color` | `var(--note-math-error-text-color)` |  |

### PDF

| Token | Default | Used for |
|---|---|---|
| `--note-pdf-block-text-color` | `var(--note-text-color)` |  |
| `--note-pdf-block-name-placeholder-text-color` | `var(--color-icon)` |  |

### HTML embed

| Token | Default | Used for |
|---|---|---|
| `--note-html-block-title-text-color` | `var(--note-text-color)` | "Embed HTML", or that the file is missing |
| `--note-html-block-hint-text-color` | `var(--note-muted-text-color)` | The warning and hint under it |
| `--note-html-block-toolbar-border` | `var(--note-image-toolbar-border)` |  |
| `--note-html-block-toolbar-button-text-color` | `var(--note-image-toolbar-button-text-color)` |  |
| `--note-html-block-resize-handle-background` | `var(--note-image-resize-handle-background)` |  |
| `--note-html-block-resize-handle-border-color` | `var(--note-image-resize-handle-border-color)` |  |

### Page reference

| Token | Default | Used for |
|---|---|---|
| `--note-page-reference-text-color` | `var(--note-text-color)` |  |
| `--note-page-reference-deleted-text-color` | `var(--color-icon)` |  |

### Table of contents

| Token | Default | Used for |
|---|---|---|
| `--note-table-of-contents-bar-background` | `var(--note-muted-text-color)` | The bars at the page's edge |
| `--note-table-of-contents-bar-background-selected` | `var(--note-text-color)` |  |
| `--note-table-of-contents-block-label-text-color` | `var(--color-text-subtle)` | The block placed in the text |
| `--note-table-of-contents-block-item-text-color` | `var(--color-text-subtle)` |  |
| `--note-table-of-contents-block-item-text-color-selected` | `var(--color-text-bright)` |  |

### Timeline block

| Token | Default | Used for |
|---|---|---|
| `--note-timeline-background` | `var(--note-page-background)` |  |
| `--note-timeline-border-color` | `color-mix(in srgb, var(--color-tint) 7%, transparent)` |  |
| `--note-timeline-grid-line-color` | `color-mix(in srgb, var(--color-tint) 5%, transparent)` |  |
| `--note-timeline-weekend-background` | `color-mix(in srgb, var(--color-tint) 2.5%, transparent)` |  |
| `--note-timeline-text-color` | `var(--color-text-secondary)` |  |
| `--note-timeline-muted-text-color` | `var(--color-text-subtle)` |  |
| `--note-timeline-today-marker-color` | `var(--color-error)` |  |
| `--note-timeline-today-pill-text-color` | `var(--note-timeline-background)` |  |
| `--note-timeline-title-input-border-color-hover` | `var(--color-background-hover)` |  |
| `--note-timeline-title-input-border-color-focus` | `var(--color-focus)` |  |
| `--note-timeline-input-background` | `#1c1c1c` | Date fields |
| `--note-timeline-bar-text-color` | `#fff` |  |
| `--note-timeline-bar-ring-color-selected` | `var(--color-focus)` |  |
| `--note-timeline-bar-handle-background` | `#fff` |  |
| `--note-timeline-bar-shadow-pressed` | `var(--shadow-raised)` | A bar lifts while it is moved |
| `--note-timeline-control-background` | `#2a2a2b` |  |
| `--note-timeline-scale-button-text-color` | `var(--color-text-bright)` |  |
| `--note-timeline-scale-button-background-open` | `var(--color-background-hover)` |  |
| `--note-timeline-item-menu-page-link-text-color` | `var(--color-text-bright)` |  |
| `--note-timeline-drag-label-background` | `var(--menu-background)` |  |
| `--note-timeline-drag-label-text-color` | `var(--color-text-bright)` |  |
| `--note-timeline-drag-label-shadow` | `var(--shadow-raised)` |  |
| `--note-timeline-scrollbar-track-background` | `#1c1c1c` |  |

### Whiteboard block

The sketch in a note, separate from the whiteboard page.

| Token | Default | Used for |
|---|---|---|
| `--note-whiteboard-block-background` | `var(--color-background-page)` |  |
| `--note-whiteboard-block-grid-line-color` | `color-mix(in srgb, var(--color-tint) 7%, transparent)` |  |
| `--note-whiteboard-block-selection-color` | `var(--color-focus)` |  |
| `--note-whiteboard-block-handle-fill-color` | `#1e1e1e` |  |
| `--note-whiteboard-block-empty-label-background` | `var(--menu-background)` |  |
| `--note-whiteboard-block-empty-label-text-color` | `var(--color-text-subtle)` |  |

### Whiteboard block toolbar

A selected tool is shown with the hover fill, not the accent.

| Token | Default | Used for |
|---|---|---|
| `--note-whiteboard-block-toolbar-button-background-selected` | `var(--color-background-hover)` |  |
| `--note-whiteboard-block-toolbar-separator-color` | `var(--color-background-hover)` |  |
| `--note-whiteboard-block-toolbar-menu-item-text-color` | `var(--color-text-subtle)` |  |
| `--note-whiteboard-block-toolbar-chevron-background` | `var(--color-background-hover)` | Opens a tool's settings |
| `--note-whiteboard-block-toolbar-chevron-background-open` | `var(--color-fill-hover)` |  |
| `--note-whiteboard-block-toolbar-chevron-icon-color` | `var(--color-text-bright)` |  |
| `--note-whiteboard-block-toolbar-chevron-border-color` | `var(--color-border-strong)` |  |

## Whiteboard page (drawn on a canvas: read by the renderer)

| Token | Default | Used for |
|---|---|---|
| `--whiteboard-canvas-background` | `var(--color-background-page)` |  |
| `--whiteboard-canvas-grid-dot-color` | `color-mix(in srgb, var(--color-tint) 20%, transparent)` |  |
| `--whiteboard-selection-color` | `var(--color-focus)` | Outlines and handles |
| `--whiteboard-selection-box-background` | `color-mix(in srgb, var(--whiteboard-selection-color) 12%, transparent)` |  |
| `--whiteboard-selection-handle-fill-color` | `#ffffff` |  |
| `--whiteboard-sticky-note-shadow-color` | `rgb(0 0 0 / 60%)` |  |
| `--whiteboard-shape-text-color` | `var(--color-text-strong)` | Text in a shape without a fill, as in a note |
| `--whiteboard-image-placeholder-fill-color` | `#4a4f55` |  |
| `--whiteboard-image-missing-icon-color` | `#8a8f95` |  |
| `--whiteboard-click-spark-color` | `var(--color-text-bright)` | Sparks where the Select tool clicks on empty space |
| `--whiteboard-toolbar-flyout-scrollbar-thumb-background` | `var(--color-background-hover)` |  |
| `--whiteboard-toolbar-button-offset-hover` | `2px` | How far a toolbar button lifts on hover |
| `--whiteboard-page-reference-card-background` | `var(--menu-background)` |  |
| `--whiteboard-page-reference-card-background-hover` | `#2c2c2e` |  |
| `--whiteboard-page-reference-card-border-color` | `#3a3a3d` |  |
| `--whiteboard-page-reference-card-border-color-hover` | `#55555a` |  |
| `--whiteboard-page-reference-card-shadow-color` | `rgb(0 0 0 / 35%)` |  |
| `--whiteboard-page-reference-card-fold-color` | `#48484c` |  |
| `--whiteboard-page-reference-card-preview-background` | `#323234` |  |
| `--whiteboard-page-reference-card-preview-line-color` | `rgb(240 239 237 / 70%)` |  |
| `--whiteboard-page-reference-card-title-text-color` | `#f0efed` |  |
| `--whiteboard-page-reference-card-icon-color` | `var(--color-text-quiet)` |  |
| `--whiteboard-page-reference-card-arrow-color` | `#8e8e93` |  |
| `--whiteboard-page-reference-card-arrow-color-hover` | `#fff` |  |
| `--whiteboard-page-reference-card-deleted-text-color` | `#8e8e93` |  |

## Graph (drawn on a canvas: read by the renderer)

| Token | Default | Used for |
|---|---|---|
| `--graph-background` | `var(--color-background-page)` |  |
| `--graph-link-line-color` | `#3f3f42` |  |
| `--graph-note-node-fill-color` | `#a3a3a8` |  |
| `--graph-whiteboard-node-fill-color` | `#8583e6` |  |
| `--graph-label-text-color` | `#b4b4b8` |  |
| `--graph-highlight-color` | `#f0efed` |  |
| `--graph-empty-text-color` | `var(--color-text-placeholder)` |  |

## App pages

### Home

| Token | Default | Used for |
|---|---|---|
| `--home-card-glyph-color` | `var(--color-icon)` |  |
| `--home-card-preview-background` | `color-mix(in srgb, var(--color-tint) 2%, transparent)` |  |
| `--home-card-preview-line-color` | `color-mix(in srgb, var(--color-tint) 8%, transparent)` |  |
| `--home-card-preview-heading-line-color` | `color-mix(in srgb, var(--color-tint) 16%, transparent)` |  |
| `--home-card-preview-canvas-background` | `color-mix(in srgb, var(--color-tint) 1.5%, transparent)` |  |
| `--home-card-preview-canvas-dot-color` | `color-mix(in srgb, var(--color-tint) 10%, transparent)` |  |
| `--home-card-preview-note-icon-color` | `#a3a3a8` |  |
| `--home-card-preview-whiteboard-icon-color` | `#8583e6` |  |
| `--home-card-preview-squiggle-color` | `#d27b2b` |  |
| `--home-tips-link-text-color` | `var(--color-link)` |  |
| `--home-tips-link-text-decoration` | `none` |  |

### Welcome screen

| Token | Default | Used for |
|---|---|---|
| `--welcome-back-button-background-hover` | `color-mix(in srgb, var(--color-tint) 5%, transparent)` |  |
| `--welcome-workspace-row-background-hover` | `color-mix(in srgb, var(--color-tint) 5%, transparent)` |  |
| `--welcome-path-text-color` | `#d27b2b` |  |
| `--welcome-path-font-family` | `Consolas, monospace` |  |

### Settings

| Token | Default | Used for |
|---|---|---|
| `--settings-theme-button-background` | `var(--menu-background)` |  |
| `--settings-theme-button-text-color` | `var(--color-text-quiet)` |  |
| `--settings-theme-button-text-color-hover` | `var(--color-text-bright)` |  |
| `--settings-theme-button-shadow-hover` | `none` |  |
| `--settings-theme-details-link-text-color` | `var(--color-link)` | The chosen theme's @url |
| `--settings-info-link-text-color` | `var(--color-link)` | "License" and "Open source licenses" under the version |

### Theme cards

A small drawing of the app in each theme, and its name.

| Token | Default | Used for |
|---|---|---|
| `--settings-theme-card-background` | `var(--menu-background)` |  |
| `--settings-theme-card-name-text-color` | `var(--color-text-quiet)` |  |
| `--settings-theme-card-name-text-color-hover` | `var(--color-text-bright)` |  |
| `--settings-theme-card-name-text-color-selected` | `var(--color-text-bright)` |  |
| `--settings-theme-card-border-color-selected` | `var(--color-accent)` | A ring around the theme in use |
| `--settings-theme-card-offset-hover` | `2px` | How far a card lifts on hover |
| `--settings-theme-card-preview-border-color` | `var(--color-border)` | Drawn in the previewed theme's own color |
| `--settings-theme-button-offset-hover` | `2px` | How far a button lifts on hover |

### Licenses

The license of the app itself and the third-party licenses, both opened from Settings → Info.

| Token | Default | Used for |
|---|---|---|
| `--licenses-back-button-background-hover` | `color-mix(in srgb, var(--color-tint) 5%, transparent)` | The "Back" button |
| `--licenses-text-color` | `var(--color-text-quiet)` |  |
| `--licenses-text-font-family` | `var(--font-family-mono)` |  |
