# Project structure

The code is organized in a feature-first architecture:

- `src/app/`: the shell that composes features (`App.vue`, router, layout).
- `src/features/`: one folder per feature. Each exposes its public API through its `index.ts`.
- `src/shared/`: code that knows nothing about notes (platform checks, generic UI, global styles).

This results in the folowing project structure schema:

```yaml
src/
├─ main.ts                        # Entry point: global styles, plugins, mounts App
│
├─ app/                           # Shell that composes the features
│  ├─ App.vue                     # Startup loading, window shell
│  ├─ router.ts                   # Routes
│  ├─ EditorHost.vue              # Opens a page in the editor for its type
│  └─ layout/                     # PageWithSidebar, Sidebar and its drawer on narrow screens,
│     │                           #   TitleBar
│     └─ tabs/                    # The open tabs, as a strip (TabStrip) or on narrow screens
│                                 #   as a list (TabList), their drags and shortcuts
│
├─ features/                      # One folder per feature, public API in index.ts
│  ├─ storage/                    # Where workspace data is kept
│  │  ├─ index.ts
│  │  ├─ workspaceStore.ts        # The WorkspaceStore interface and its rules, PAGE_TYPES
│  │  ├─ memoryWorkspaceStore.ts  # The in-memory store (browser demo, unit tests)
│  │  ├─ memorySearch.ts          # The in-memory store's search
│  │  ├─ tauriWorkspaceStore.ts   # The desktop store: the workspace database, through Rust commands
│  │  ├─ activeStore.ts           # The open workspace's store
│  │  ├─ backgroundWrites.ts      # Writes nobody waits for, finished before a workspace switch
│  │  ├─ mediaName.ts             # Media file names (<uuid>.<ext>)
│  │  └─ sortKey.ts               # Sort keys (fractional indexes) that order siblings
│  │
│  ├─ workspace/                  # The notes root, creating, opening and switching workspaces
│  │  ├─ index.ts
│  │  ├─ notesRoot.ts             # Active root, config.json, the workspace commands (create, open,
│  │  │                           #   switch, rename), restoring and making backups
│  │  ├─ appFolder.ts             # themes/ and templates/, the folders users put files in:
│  │  │                           #   path, watch, open; opening the workspace's own folder
│  │  ├─ components/              # WorkspaceSwitcher, CreateWorkspaceCard, OpenWorkspaceCard,
│  │  │                           #   WorkspaceAlert, WorkspaceLocationToast
│  │  ├─ model/                   # workspaceConfig (config.json format, name checks),
│  │  │                           #   workspaceProblem (why a workspace couldn't be opened, the
│  │  │                           #   backup that can replace a damaged database),
│  │  │                           #   workspaceLocation (cloud or network folder warning)
│  │  ├─ stores/                  # rootPathStore
│  │  └─ views/                   # Welcome (create or open a workspace, restore a damaged one)
│  │
│  ├─ updates/                    # Tells the user when a newer release is on GitHub
│  │  ├─ index.ts
│  │  ├─ components/              # UpdateToast
│  │  ├─ model/                   # release (asks GitHub, compares versions)
│  │  └─ stores/                  # updatesStore (the check at startup and from Settings)
│  │
│  ├─ settings/                   # User preferences
│  │  ├─ index.ts
│  │  ├─ settingsState.ts         # Shared in-memory settings, loaded from and saved to the
│  │  │                           #   workspace store
│  │  ├─ model/                   # types, DEFAULT_SETTINGS
│  │  ├─ components/              # ThemeCard (a theme drawn in its own colors)
│  │  ├─ stores/                  # themeStore, imagePrefsStore, graphPrefsStore, sidebarPrefsStore, languageStore,
│  │  │                           #   dateTimePrefsStore
│  │  ├─ themes/                  # Built-in and workspace theme files, the active theme's <style>, the
│  │  │                           #   previews' <style> (themePreviews),
│  │  │                           #   the generated token reference (docs/themes/)
│  │  └─ views/                   # Settings
│  │
│  ├─ pages/                      # Page tree, page bodies, links between pages, recents and favourites
│  │  ├─ index.ts
│  │  ├─ components/              # FileTree, FileTreeContextMenu, PageError, PageIcon,
│  │  │                           #   PageList (the section RecentPages and FavouritePages
│  │  │                           #   share), PagePicker (pick a page by title, for links),
│  │  │                           #   SearchPagesDialog and SearchPagesList, TopBar
│  │  ├─ composables/             # useContentFile (load and autosave), useFileTreeCollapse,
│  │  │                           #   useFileTreeContextMenu, useFileTreeDrag, useFileTreeTouchDrag,
│  │  │                           #   useSearchPages (opens the search), useSearchResults
│  │  ├─ model/                   # types, pageFile (meta.json format, load results),
│  │  │                           #   pageLinks (links by page), boardRefs (refs in a body),
│  │  │                           #   pageList (the tree as a flat list), searchResults,
│  │  │                           #   searchJump (what a page opened from the search was
│  │  │                           #   searched for)
│  │  ├─ persistence/             # Loads and saves pages
│  │  │  ├─ pageContent.ts        # Page bodies and views, through the workspace store
│  │  │  ├─ pageBundle.ts         # Page bundles: a page as a folder (meta.json, content.json,
│  │  │  │                        #   boards/, images/, pdf/, html/), for templates
│  │  │  ├─ pageDates.ts          # When a page was created and last edited
│  │  │  ├─ pendingEdits.ts       # Has open editors save at once, before a search
│  │  │  └─ syncPageLinks.ts      # Saves a page's links apart from its body (on open, after an
│  │  │                           #   import)
│  │  └─ stores/                  # useFilesStore (the page tree, kept in the workspace store),
│  │                              #   useLinksStore (links, kept in the workspace store), useRecentsStore,
│  │                              #   useFavouritesStore, useTabsStore
│  │
│  ├─ media/                      # Media files for all editors: images, PDFs, HTML files, banners
│  │  ├─ index.ts
│  │  ├─ mediaFiles.ts            # The workspace's media/ folder: storing and registering files,
│  │  │                           #   copying them in and out, their URLs
│  │  ├─ images.ts
│  │  ├─ imageProcessing.ts       # Scales and re-encodes imported images
│  │  ├─ pdfs.ts
│  │  ├─ html.ts                  # Files of HTML embed blocks
│  │  └─ banner.ts                # Note banners
│  │
│  ├─ editor-note/                # The note page editor
│  │  ├─ index.ts
│  │  ├─ importMarkdown.ts        # "Import Markdown": picked files become notes
│  │  ├─ exportMarkdown.ts        # "Export as Markdown": saves where the user picks
│  │  │                           #   (writing through the export_markdown command)
│  │  ├─ model/                   # noteDoc (TipTap document helpers)
│  │  ├─ views/                   # EditFile
│  │  └─ tiptap/
│  │     ├─ TipTapEditor.vue
│  │     ├─ events.ts             # DOM events between slash commands and Vue
│  │     ├─ style/                # Editor content styles
│  │     └─ extensions/           # One folder per editor capability:
│  │                              #   bubble-menu, code-block, drag-handle, emoji,
│  │                              #   html-block, image, math, page-context, 
│  │                              #   page-reference, placeholder, slash-command,
│  │                              #   special-characters, table, table-of-contents,
│  │                              #   timeline-block, whiteboard-block
│  │
│  ├─ editor-whiteboard/          # The full-size whiteboard editor
│  │  ├─ index.ts
│  │  ├─ components/              # BoardCanvas, BoardToolbar, ToolIcon
│  │  ├─ dev/                     # Test board generator and panel, dev builds only
│  │  ├─ items/                   # One file per kind of item, and their registry
│  │  ├─ model/                   # scene (the body's format), board (edits, undo),
│  │  │                           #   camera, spatial index, compact pen points
│  │  ├─ renderer/                # The renderer interface, the tiled Canvas2D renderer,
│  │  │                           #   the overlay, the Konva selection handles and image loading
│  │  ├─ tools/                   # BoardSession (tools, selection, commands), shortcuts
│  │  └─ views/                   # EditWhiteboard
│  │
│  ├─ graph/                      # The graph of all pages and the references between them
│  │  ├─ index.ts
│  │  ├─ components/              # GraphMenu
│  │  ├─ model/                   # buildGraph (pages and links to nodes and edges), camera,
│  │  │                           #   graphLayout (d3-force), graphMemory
│  │  ├─ renderer/                # drawGraph (Canvas2D)
│  │  └─ views/                   # GraphView
│  │
│  ├─ home/                       # The start page
│  │  ├─ index.ts
│  │  └─ views/                   # Home
│  │
│  └─ templates/                  # Pages that start with content already in them
│     ├─ index.ts
│     ├─ pageTemplate.ts          # What a template is, makes a page from one
│     ├─ builtInTemplates.ts      # Lists the templates in built-in/
│     ├─ workspaceTemplates.ts    # Reads the workspace's own templates (templates/)
│     ├─ built-in/                # One folder per template, with a page's meta.json and
│     │                           #   content.json. A new folder is picked up by itself
│     ├─ components/              # TemplateCards
│     └─ views/                   # Templates
│
└─ shared/                        # Code that knows nothing about notes
   ├─ i18n/                       # vue-i18n setup, supported languages, setLocale;
   │                              #   locales/ holds one JSON file per language
   ├─ pageBar.ts                  # Where a page's bar goes on narrow screens: the title bar
   ├─ pinchGesture.ts             # Two-finger zoom and pan, for the canvas and the graph
   ├─ platform/                   # Desktop app or browser: isTauri and isMacOS (index.ts), the
   │                              #   notice for desktop-only actions, opening links, showing a
   │                              #   file in the file explorer, downloads in the browser, file
   │                              #   names every platform accepts
   ├─ randomUUID.ts               # crypto.randomUUID for pages without it (plain http)
   ├─ screen.ts                   # Whether the screen is narrow (phones) or used by touch
   ├─ searchWords.ts              # Finds words in a text the way search does
   ├─ repository.ts               # REPOSITORY_URL, the app's GitHub repository
   ├─ styles/                     # main.css, tokens.css (size scales); themes/ holds base.css
   │                              #   (every theme token) and the built-in theme files
   ├─ theme/                      # Reads theme values for code that can't use CSS variables:
   │                              #   tokens (themeTokens.ts) and the app's font (defaultFont.ts)
   ├─ time/                       # dateTime.ts writes dates and times in the format picked in
   │                              #   Settings; calendar.ts has the calendars years are shown in
   └─ ui/                         # LoadingSpinner, checkbox, click-spark, emoji-picker, flyout,
                                  #   rubber-segment, special-character-picker, toast
```

Imports only point in one direction, which `npm run lint` enforces:

- Other features are imported through their `index.ts` (`@/features/pages`), never their internal files.
- Inside a feature, import the file directly, not the feature's own `index.ts`.
- Features never import from `src/app/`, and `src/shared/` never imports from either.
- A feature may only depend on the features listed for it in `FEATURE_DEPENDENCIES` in `eslint.config.js`.

Allowed imports (as enforced by `npm run lint`):

```text
main.ts, app       ──> every feature's index.ts, shared
editor-note        ──> workspace, storage, settings, pages, media, templates, shared
editor-whiteboard  ──> pages, media, shared
graph              ──> workspace, settings, pages, shared
settings           ──> workspace, updates, storage, shared
updates            ──> workspace, shared
pages              ──> workspace, storage, media, shared
media              ──> workspace, settings, storage, shared
workspace          ──> storage, shared
storage            ──> shared
home               ──> pages, media, shared
templates          ──> workspace, pages, shared
shared             ──> no app or feature code
```
