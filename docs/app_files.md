# Documents and Data Structure

# Workspaces

User created notes are saved in a folder called a "workspace". This can be any folder on the device the user selects.

A workspace folder has the following structure:

```yaml
<workspace>/
├─ .yane/                    # Folder to hold workspace specific settings and configs
│  ├─ workspace.db           # The workspace's database (see below)
│  └─ workspace.lock         # Locked while the workspace is open
│
├─ notes/                    # One sub-folder per page, for its banner and media files
├─ themes/                   # Folder for custom themes
│  └─ <custom_theme>.css
├─ templates/                # Folder for custom templates. One sub-folder per template.
└─ README.txt                # Explains the folder to someone browsing it
```

All required files will be created by the app when creating a new workspace. `themes/` and `templates/` are created when the user first opens them from the app or saves a template; they sit at the root, outside `.yane/`, as the only folders users are meant to put files in. A folder counts as a workspace when it has `.yane/workspace.db`.

`README.txt` is written once, when a workspace is created, in the app's language at that moment. It says what the folder is, what is safe to do with it (copy or back up the whole folder while the app is closed, move it, add themes and templates) and what breaks it (keeping it in a cloud-synced folder or on a network drive, renaming or moving the page folders in `notes/`, editing files by hand). The app never reads it and never rewrites it: a workspace that is opened rather than created doesn't get one, and a user may edit or delete it.

## Cloud-synced folders and network drives

The app warns when a workspace is in a folder a cloud service syncs (OneDrive, Dropbox, Google Drive, iCloud Drive and others) or on a network drive: the sync client copies `workspace.db` and its log files one by one while the app uses them, and network file systems often don't honour the locks the database relies on. Either can damage the workspace or lose changes. The warning shows in the create card before a workspace is created there, as a toast after opening or switching to one, and in Settings. It's advice only: the workspace still opens.

Cloud folders are recognised by their usual names and places (`src-tauri/src/location.rs`): a folder named like a sync client's (`OneDrive`, `Dropbox`, `Google Drive`, `iCloud Drive`...), the folders OneDrive announces in environment variables on Windows, and `~/Library/CloudStorage` and `~/Library/Mobile Documents` on macOS. Network drives are recognised by asking the OS: UNC paths and mapped drives on Windows, the file system type on macOS and Linux. A folder synced some other way, such as macOS syncing Documents to iCloud, isn't recognised.

## workspace.db

`.yane/workspace.db` is a SQLite database. For now it holds:

- the workspace's name and when it was created (table `workspace_meta`);
- the page tree (table `pages`): each page's type, title, icon, parent page and place among its siblings;
- each page's body (table `page_contents`), saved with the format version it was written in;
- the whiteboards embedded in notes (table `embedded_boards`), each owned by its note;
- which pages link to which (table `page_links`), which the graph view shows;
- the favourite pages, in their order (table `favourites`);
- the workspace's settings (table `settings`): one row per setting, its value as JSON. A setting that was never saved, or whose value is of the wrong type, uses its default, so adding a setting needs no change to the database and a broken value only resets that one setting;
- the state of this device: the last 30 opened pages (table `local_recents`), how each whiteboard was last looked at (table `local_page_views`) and the open tabs (table `local_state`, key `tabs`).

Tables whose names start with `local_` hold the state of the device the workspace is used on, not workspace data. A future sync must leave them out.

Only the Rust side reads and writes the database (`src-tauri/src/db/`, `src-tauri/src/workspace.rs`, `src-tauri/src/pages.rs`, `src-tauri/src/content.rs` and `src-tauri/src/state.rs`); the WebView goes through commands. A page's banner and media files are still kept in its folder in `notes/` (see [Note documents](#note-documents)).

A page's body, its links and the media files it uses are saved in one transaction, so they always match. A save never creates a page: one that comes in after the page was deleted changes nothing. Deleting a page deletes its body, its embedded boards, its links, its favourite, its recent entry and its saved view along with it.

A page's place among its siblings is a sort key, a short string such as `a0` or `a0V`: siblings are ordered by comparing their keys character by character. A page moved between two others gets a key between theirs, so a move changes only that one page, never its siblings. The keys are made in the WebView (`src/features/storage/sortKey.ts`) and checked by the Rust side, which also refuses a move that would put a page inside itself.

Its schema version is SQLite's `user_version`. Opening a workspace brings an older schema up to date; a workspace saved by a newer app version is refused instead of being opened. `application_id` marks the file as a yane workspace, so a database of another app isn't taken for one.

While a workspace is open the app holds an OS lock on `.yane/workspace.lock`, so another instance of the app, on this computer or on another one sharing the folder, can't open it at the same time. The file itself may stay behind after the app closes: only the lock counts, and the OS drops it when the app ends, even after a crash. A second start of the app brings the running window to the front instead of opening another one.

# Documents

Each document a user creates in the app is saved as a own folder within the `/notes` folder of the workspace. The name of the folder is a UUID. This UUID is the main identifier of the note. The structure of the files depends on the type of the document.

## Preamble: Markdown vs Markup

Many other note-taking apps use Markdown as their primary file format. Markdown is lightweight, human-readable and particularly well suited for exchanging text-based content between different applications.

However, Markdown is primarily a text-formatting syntax, not a comprehensive document data model. Its support for complex structures, rich content, metadata, relationships, and application-specific extensions is limited or dependent on non-standard extensions.

We deliberately chose not to use Markdown as primary data format. A dedicated JSON-based document format provides an explicit, structured data model. This gives us greater control over document structure, enables richer content types, and allows us to implement more efficient parsing, manipulation, and application-specific functionality.

Markdown remains excellent for what it was designed for: readable, portable text. The design decicion of this app is to explicitily use a JSON-based approach, to provide a more suitable foundation for a feature-rich and extensible note-taking environment.

## Note documents

A note's body is JSON in the [file format of TipTap](https://tiptap.dev/docs/editor/core-concepts/introduction), the main library for editing notes, kept in `workspace.db` (table `page_contents`). A whiteboard embedded in a note is a row of its own (table `embedded_boards`); the note holds only the board's uuid, so drawing on it never changes the note. A board's uuid is unique in the workspace: a whiteboard block copied into another note gets its own copy of the board the first time it shows there.

Additional data, like images or pdfs, are saved in dedicated data folders within the page's folder, `notes/<uuid>/`. These data folders only exist when the page holds the respective file type. For example, if an image is imported to a page, this image will be saved into `<page_directory>/images`. The image file will get a UUID as filename.

This creates the following file structure for a note page:

```yaml
<uuid>/
├─ meta.json                 # Metadata about the document: its banner (the type, title and icon
│                            #   are repeated there, but the ones in workspace.db count)
│
├─ images/                   # Optional folder to hold images (including gifs)
├─ video/                    # Optional folder to hold videos
├─ audio/                    # Optional folder to hold audio files
├─ pdf/                      # Optional folder to hold pdfs
└─ html/                     # Optional folder to hold the files of HTML embed blocks
```

### Embeded media

A picked media file (images, video, audio, pdf) is copied into `<page_directory>/<media_type>` under a UUID filename, and the block shows that copy. Because embeded files stay with the page, it is save to move and copy the whole page directory.

### HTML embed files

An HTML embed block shows a user's own HTML file and runs its scripts. When a file is picked, the app copies it into `<page_directory>/html` under a UUID filename, and the block shows that copy. To change the block, edit the copy in `html/` (the original file isn't read again). Every time the page opens, or Reload is pressed, the block reads the file again.

The file must be self-contained: put CSS in `<style>` and JavaScript in `<script>` tags inside the file. The block only reads that one file, so relative links to other files (stylesheets, scripts, images) don't load.

The file runs in a sandboxed frame. Its scripts run, but they can't reach the app, its storage or the notes on disk, and nothing the file stores survives a reload. Markdown export writes a line saying the block can't be exported.

## Whiteboard documents

A whiteboard's body is its scene as JSON, kept in `workspace.db` like a note's. Its folder is the same as a note's.

## Syncronization of note files

The app does not currently have an integrated synchronization feature, as it works offline and does not require a user account. A synchronization option will be added at a later date.

The workspace is a folder on your device, so you keep full control over it. Don't keep it in a folder a cloud service syncs (see [Cloud-synced folders and network drives](#cloud-synced-folders-and-network-drives)); copy the whole folder while the app is closed to back it up or move it to another device.

## Custom templates

Each folder in `templates/` is a template the Templates page can create a page from. It can have any name and is laid out like a copy of a page: the files of the page's folder (see [Note documents](#note-documents)) plus its body as `content.json` and its embedded whiteboards in `boards/`:

```yaml
templates/<any_name>/
├─ content.json              # Main content of the template
├─ meta.json                 # Title, icon, type and banner
│
├─ banner.<ext>              # Optional banner, named in meta.json
├─ images/, pdf/, html/
└─ boards/                   # Embedded whiteboards, one <board uuid>.json each
```

A new page gets a copy of the banner and the files in `images/`, `pdf/` and `html/` under the same names. Its embedded whiteboards are copied into `workspace.db` under new uuids, so two pages made from one template don't share a board. Anything else in the folder is ignored. A folder without a readable `meta.json` or without a `content.json` isn't listed. The app creates the folder when it is opened from the Templates page.

"Save as template" in a note's menu adds a template: it writes the page's body as `content.json`, its embedded whiteboards into `boards/`, and its `meta.json` with the current title and icon, and copies its banner and asset folders, into a new folder named after the page's title (with a number added when that name is taken). The app never changes or deletes a template once it is there.

A page reference in a template works when the page it points at is in the same workspace. In another workspace it shows as a deleted page.

# General app files (Configs)

The App creates a main config file `$APPCONFIG/config.json` that is independent of workspaces. The config will be saved at:
- Windows: `C:\Users\<username>\AppData\Roaming\io.github.falyrion.yane\config.json`
- macOS: `~/Library/Application Support/io.github.falyrion.yane/config.json`
- Linux: `$XDG_CONFIG_HOME/io.github.falyrion.yane/config.json` (usually `~/.config/io.github.falyrion.yane/config.json`)

The config file has the following structure:

```json
{
  "appVersion": "1.0.0",
  "activePath": "C:\\Users\\<username>\\Documents\\My notes",
  "workspaces": [
    { 
      "path": "C:\\Users\\<username>\\Documents\\My notes", 
      "name": "My notes" 
    }
  ],
  "language": "de",
  "checkForUpdates": true
}
```

- `appVersion` is the version of the app (from `tauri.conf.json`) that last wrote the file. It's updated whenever the file is saved, not on every start.
- `activePath` contains the path to the currently active workspace. This workspace will open on startup. If the config or the field `activePath` is not available, or when that `activePath` folder is no longer a workspace, the app starts on the welcome page to create or open one.
- `workspaces` contains every workspace the user has opened, with a copy of its name.
- `language` holds the app's language. Until one is picked in Settings, the system's is used.
- `checkForUpdates` defines whether the app looks for a newer release on GitHub when it starts. It counts as on when it's missing. On the first start, when this file doesn't exist yet, the app doesn't check.
