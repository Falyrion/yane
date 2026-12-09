# Themes

A theme changes the app's colors and fonts. It is one CSS file. The app comes with two (Dark and
Light), and each workspace can have its own.

## Table of contents

- [Adding a theme to a workspace](#adding-a-theme-to-a-workspace)
- [The theme file](#the-theme-file)
- [Tokens](#tokens)
  - [How the tokens work](#how-the-tokens-work)
  - [Available tokens](#available-tokens)
- [Light themes](#light-themes)
- [Fonts](#fonts)
- [Motion](#motion)
- [What a theme doesn't change](#what-a-theme-doesnt-change)
- [Beyond tokens](#beyond-tokens)
- [When something doesn't work](#when-something-doesnt-work)
- [Example themes](#example-themes)

## Adding a theme to a workspace

1. In **Settings**, under **Theme**, click **Open themes folder**. This opens the workspace's
   `.yane/themes/` folder (and creates it the first time).
2. Put the theme's `.css` file into that folder. Only files directly in it count; a subfolder is not
   read.
3. The theme shows up in Settings after the built-in themes, as a card with a small drawing of the app in
   its colors: the title bar, the sidebar and the note page with "Aa" in the note title font. Click it to
   use it.

   The drawing only uses the theme's tokens (and its fonts). Rules in the file that style the app's
   elements directly don't show in it.

Each workspace has its own themes folder and remembers its own choice (in `.yane/settings.json`).

**While you work on a theme,** keep the app open next to your editor: every time you save the file, the
app shows the change. If the chosen file is renamed or removed, the app uses the Dark theme and Settings
says the file is missing. Once it's back, so is the theme.

## The theme file

```css
/*
 * @name Solarized Dark
 * @author Jane Doe
 * @description Calm blues on a deep teal
 * @version 1.2
 * @url https://github.com/jane/solarized-theme
 */

:root {
    --color-background-app: #002b36;
    --color-background-page: #00212b;
    --color-text-strong: #eee8d5;
    --color-accent: #268bd2;
    --note-heading-text-color: #b58900;
}
```

- **The header.** The file starts with a comment that describes the theme. Each field is `@` and its name,
  then the value up to the end of the line:

  | Field          | Required? | What it is used for in the apps settings                                                                                                              |
  |----------------|-----------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
  | `@name`        | Yes       | The theme's button. Without it, the file name is used as a backup.                                                                                                |
  | `@author`      | No        | "By Jane Doe", under the buttons while the theme is chosen                                                                                            |
  | `@description` | No        | One line about the theme, under the buttons while it is chosen                                                                                        |
  | `@version`     | No        | "Version 1.2", next to the author                                                                                                                     |
  | `@url`         | No        | A link to where the theme comes from, such as its repository or website. It opens in your browser. Only `https://` and `http://` addresses are shown. |

  Several fields can share one line (`/* @name Mini @version 2 */`). Other text in the comment is ignored, so it can also hold notes.

- **The tokens.** A theme sets tokens (CSS custom properties) on `:root`. It only needs the ones it
  changes: every theme builds on the Dark theme, which gives every token a value. Tokens that a later
  version of the app adds get their Dark value too, so a theme keeps working.

## Tokens

### How the tokens work

There are two kinds:

- **Base tokens:** `--color-*`, `--font-family-*` and `--shadow-*`. They are the theme's palette: the
  app's backgrounds, text colors, lines, accent and fonts. A simple theme sets only these.
- **Feature tokens:** one for each part of the app, such as `--menu-background` or
  `--note-heading-1-font-size`. Each one defaults to a base token, so it follows the palette until a
  theme sets it on its own.

Every token is named the same way: what it belongs to, then the element, then the property, and a
state at the end:

```
--<feature>-<element>[-<part>]-<property>[-<state>]

--menu-item-background-hover
--note-code-block-syntax-keyword-color
--sidebar-item-text-color-selected
```

The states are `-hover`, `-pressed`, `-selected`, `-focus`, `-checked`, `-disabled` and `-open`.
Shared parts have their own tokens: `--menu-*` is used by every menu, `--dialog-*` by every dialog,
`--button-*` by every button, and so on.

**Tints.** Faint fills and lines (hovered rows, grid lines, timeline weekends) are mixed from
`--color-tint` at a low opacity. It is white in a dark theme; a light theme sets it to black, and all of
them follow.

**Canvases.** The whiteboard, the sketch block in notes and the graph are drawn on a canvas. They read
their tokens like everything else and redraw when the theme changes.

### Available tokens

Check [token_reference.md](./token_reference.md) for a list of every token a theme can set, together with its defaults.

## Light themes

A light theme sets:

1. `--color-tint: #000000`, so tints darken instead of lighten.
2. `color-scheme: light`, so the browser's own parts (some scrollbars, form controls) turn light too.
3. The base tokens. `--color-text-bright` is the text that stands out on hover; in a light theme it is
   the darkest text, not white.
4. The feature tokens whose default is a fixed color rather than a `var(...)`: those were picked for a
   dark background. In the [reference](./token_reference.md) they are the defaults without a `var()`.

The example theme [paper-light.css](./examples/paper-light.css) does all four and can be a starting point.

## Fonts

- `--font-family-interface` is the font of the app itself.
- `--font-family-note` is the font of note text.
- `--font-family-heading` is the font of note headings.
- Code uses `--note-inline-code-font-family` and `--note-code-block-font-family`.

A font must be installed on the computer, or loaded from the web with `@import` at the top of the file:

```css
/* @name Book */
@import url('https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap');

:root {
    --font-family-note: 'Lora', Georgia, serif;
}
```

A web font needs an internet connection, and the font's server sees that the app asked for it. Font
files kept next to the theme don't work yet.

## Motion

Hover, focus and selection changes fade in over `--transition-duration` (0.15s) along
`--transition-timing-function` (`ease`). Menus and toolbars have their own pair
(`--menu-item-transition-duration`, `--toolbar-button-transition-duration`, …), and so do cards.

Some things also move on hover: menu rows and sidebar rows slide right, cards and some buttons lift.
How far is an `-offset-hover` token, such as `--menu-item-offset-hover` (2px).

```css
:root {
    --transition-duration: 0.25s;              /* slower, everywhere */
    --menu-item-offset-hover: 0px;             /* menu rows stay put */
    --menu-item-transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
}
```

`--transition-duration: 0s` turns all of it off. When the system asks for reduced motion, nothing
slides or lifts (colors still fade), unless a theme sets the offsets itself.

## What a theme doesn't change

The colors you give your content are yours, and no theme changes them: pen, shape and text colors on
whiteboards, text colors and highlights in notes, sticky notes and timeline bars. They look the same in
every theme. Some of the picker colors and default pen colors are light, made for dark themes: in a light
theme, pick a darker one.

## Beyond tokens

The file is plain CSS and loaded as it is, so it can also style the app's elements with selectors. That
works, but it can break with any update: class names and the layout change without notice. Tokens are
the part that stays: when one is renamed, the old name keeps working.

## When something doesn't work

- **The theme isn't listed:** the file must end in `.css` and be directly in `.yane/themes/` of
  the workspace that is open.
- **A value has no effect:** check the token's name in the [reference](./token_reference.md). A
  misspelled token is silently ignored. An invalid value (`#12345`, a missing `)`) is worse: the part
  then gets the browser's own default, often no background or black text, instead of the Dark theme's.
- **The theme is half dark, half light:** see [Light themes](#light-themes); a fixed dark default is
  probably still in place.

## Example themes

A set of example themes is located at [./examples](./examples).
