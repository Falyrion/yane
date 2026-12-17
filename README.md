<div align="center">
   <h1><b>yane.</b></h1>
</div>

> **Yet another note-taking editor**

A feature-rich, all-in-one workspace that combines writing and visual thinking in one app.

# ✨ Table of contents

- [What it is](#-what-it-is)
  - [Features](#features)
  - [Who it is for](#who-it-is-for)
  - [Compatibility](#compatibility)
- [Project architecture](#-project-architecture)
- [Data format, app files, synchronization between devices](#-data-format-app-files-synchronization-between-devices)
- [Translations](#-translations)
- [Running the app in a development environment](#-running-the-app-in-a-development-environment)
- [Building the app](#-building-the-app)
  - [Version numbers](#version-numbers)
- [Keyboard shortcuts](#-keyboard-shortcuts)
- [Themes](#-themes)
- [Upstreams and dependencies](#-upstreams-and-dependencies)
- [Contributing](#-contributing)
- [License](#-license)

# ✨ What it is

A feature-rich, all-in-one workspace that combines writing and visual thinking in one app.

![Screenshot of the note editor](./docs/images/note-editor.png)

## Features

- **Feature-rich note editor**: Structure notes with different blocks, that allow fine-grained, block-level control. The feature-rich editor support many different blocks, like headings, checklists, tables, code blocks, formulas, images, sketches, timelines and much more.

- **Whiteboard canvas**: An infinite canvas for brainstorming, diagrams and organizing your thoughts in a visual way. Draw freehand, add shapes, text, sticky notes and images.

- **Graph-View** to show how your notes are connected. Cross-reference notes and canvases in any direction.

- **Offline‑first, local storage**: Everything stays on your computer. A workspace is just a folder on your disk, with plain files you own and can back up however you like. There is no account and no cloud, and nothing gets locked in. You own your notes and can export them freely to markdown and pdf.

- **Custom themes** can be created as CSS-File and dropped into the workspace

- **Multilanguage-support**: Currently translated into English and German

- **Cross‑platform desktop client** built with Tauri + TypeScript (Windows, MacOS, Linux)

- **Ressource efficient app** that uses an average of 20 mb RAM

- **Source-available and free to use**, for personal use and at work (see [License](#-license))


## Who it is for

- **Students, Researchers and Academics**: Lecture notes with formulas, code and tables, and whiteboards inside notes for diagrams.

- **Software Developers**: Code blocks for snippets and documentation, canvases for architecture sketches and flowcharts, and checklists for tasks.

- **Writers and worldbuilders**: Pages for characters, places and plot lines, linked to each other in the text, with the graph view showing how they connect. Canvases work for maps and plot boards.

- **Designers and visual thinkers**: Create mood boards, sketches and mind maps, with images and sticky notes. Writing and drawing sit in the same page tree.

- **Privacy-minded people**: Everything stays in a folder on their own computer, with no account and no cloud, and the files can be backed up however they like.

## Compatibility

| OS               | Status                                                                           |
|------------------|----------------------------------------------------------------------------------|
| Windows          | ✅ Fully working (Windows 11)                                                     |
| MacOS            | ✅ Fully working (MacOS 26.0+)                                                    |
| Linux            | ✔️ Should be working, not tested yet. Fully dedicated implementation will follow. |
| Browser          | ✅ Working (Demo Mode only as files need to be saved on the device)               |
| Browser (Mobile) | ✔️ Working, but not completely optimized                                          |
| Android          | ❌ Not yet implemented                                                            |
| iOS              | ❌ Not yet implemented                                                            |

# ✨ Project architecture

[Read more about the project architecture here](./docs/project_structure.md).

# ✨ Data format, app files, synchronization between devices

Files are stored locally on your device. You own all your files and are responsible for them.

[Read more about the data format and structure of files, workspaces and notes here](./docs/app_files.md).

The app does not currently have an integrated synchronization feature, as it works offline and does not require a user account. A synchronization option will be added at a later date.

However, since each note is stored as an individual file on your device, you retain full control over them. You can synchronize your notes across your devices using any cloud storage service, such as Google Drive, Microsoft OneDrive, Dropbox, etc.

# ✨ Translations

This app supports localized languages. Currently implemented are english and german.

[Read more about adding translations here](./docs/translations.md).

# ✨ Running the app in a development environment

```bash
# Install packages
npm install

# Run Tauri App
npm run tauri dev

# Check types and import rules
npm run typecheck
npm run lint

# Run tests
npm run test
```

# ✨ Building the app

`npm run tauri build` builds the frontend (`npm run build` into `dist/`), compiles `src-tauri/` in release mode with `dist/` embedded, and then wraps the result in installers. The first build compiles every Rust dependency and takes a few minutes; later ones are faster.

```bash
# Only the executable, no installers
npm run tauri build -- --no-bundle

# Executable and installers (on Windows: NSIS setup .exe and MSI)
npm run tauri build

# Only one kind of installer
npm run tauri build -- --bundles nsis

# With devtools, to look into something that only happens in a built app
npm run tauri build -- --no-bundle --debug
```

The output lands in `src-tauri/target/release/` (`target/debug/` with `--debug`):

- `yane.exe`: the app itself, a single file with the frontend inside. It needs nothing else but WebView2, which Windows 11 always has. So it can be shared between devices and runs from any folder.

  > ⚠️ The executable isn't signed, so Windows SmartScreen may show a warning when it's started on another PC.

- `bundle/nsis/`: The full windows installer suitable for normal users
- `bundle/msi/`: Windows installer package

The built app uses the same identifier as `npm run tauri dev`, so both read and write the same config.json (see section [Data format and app files](#-data-format-app-files-synchronization-between-devices)), however the executable was started.

## Version numbers

Versions follow the calendar: `YY.M.PATCH`. `26.12.0` is the first release in December 2026, and `26.12.1` the first fix for it. The month is written without a leading zero (`26.1.0`, not `26.01.0`), because npm, Cargo and Tauri only accept valid SemVer, which doesn't allow one.

The version is set in one place, `package.json`: `tauri.conf.json` reads it from there.

The app finds updates through the newest GitHub release, so a release's tag must be its version, with or without a leading `v` (`v26.12.1`).

A version number says when a release was made, not whether it can still read older workspaces. That is tracked separately by `formatVersion` in each workspace's `workspace.json` (see [Data format, app files](./docs/app_files.md#workspacejson-and-the-format-version)).

## Updates

The app checks for the most recent release on github each time it starts. If a new version is found, a message will be displayed in the app.

New versions must be downloaded manually. There is no auto-update feature yet.

> If you want a true offline app, you can disable the automatic check in the settings.

# ✨ Keyboard shortcuts

[Find a list of keyboard shortcuts usable in the app here](./docs/keyboard_shortcuts.md)

# ✨ Themes

Custom themes can be created to with full control over color schemas, fonts, spacings and more. A theme is a CSS-File that can be dropped into the workspace directory and shared with other users.

[Read more about creating custom themes](./docs/themes/README.md)

# ✨ Upstreams and dependencies

A thanks and shoutout to the major open-source projects that make this app possible:

- [Vue.js](https://github.com/vuejs/core): A progressive, incrementally-adoptable JavaScript framework for building UI
- [Vite](https://github.com/vitejs/vite): Next generation frontend tooling.
- [Tauri](https://github.com/tauri-apps/tauri): Framework to create small, fast and secure cross-platform applications
- [TipTap](https://github.com/ueberdosis/tiptap): Headless, rich text editor framework
- [d3-force](https://github.com/d3/d3-force): To create interactive graph visualizations
- [mermaid-js](https://github.com/mermaid-js/mermaid): To create flowcharts and diagrams

# ✨ Contributing

Contributions of all types are welcome.

[Read more about contributing](./docs/contributing.md)

# ✨ License

yane is source-available. You may use it under either of these licenses, whichever fits:

- [PolyForm Noncommercial 1.0.0](./LICENSES/PolyForm-Noncommercial-1.0.0.md): personal and other noncommercial use, and sharing changed copies and forks for noncommercial purposes. Forks come with the same terms.
- [PolyForm Internal Use 1.0.0](./LICENSES/PolyForm-Internal-Use-1.0.0.md): use at work, for the internal operations of your company.

Neither license allows selling yane, offering it as a commercial hosted service, or including it in a commercial product. For uses the licenses don't cover, ask for a separate license. See [LICENSE](./LICENSE) for details.

The licenses of the third-party software yane is built with are listed in [THIRD-PARTY-LICENSES.txt](./THIRD-PARTY-LICENSES.txt).
