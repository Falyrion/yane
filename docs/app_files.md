# Documents and Data Structure

# Workspaces

User created notes are saved in a folder called a **workspace**. This can be any folder on the device the user selects.

A workspace folder has the following structure:

```yaml
<workspace>/
├─ .yane/                    # The app's database files
│  ├─ workspace.db           # The workspace's database (see below)
│  ├─ workspace.lock         # Locked while the workspace is open
│  └─ backups/               # Daily copies of workspace.db (see Backups)
│
├─ media/                    # Files embeded in a page, each named by a UUID (see Media files)
│  ├─ images/                # Images
│  ├─ pdf/                   # PDFs
│  └─ html/                  # The files of HTML embed blocks
│
├─ themes/                   # Folder for custom themes
│  └─ <custom_theme>.css
│
├─ templates/                # Folder for custom templates. One sub-folder per template.
│
└─ README.txt                # Explains the folder to someone browsing it
```

Creating a workspace makes the folder, `.yane/` with `workspace.db` in it, and `README.txt`; everything else is made when it's first needed. `media/` and its folders are created when the first file of their kind is stored; `themes/` and `templates/` are created when the user first opens them from the app or saves a template; they sit at the root, outside `.yane/`, as the only folders users are meant to put files in. A folder counts as a workspace when it has `.yane/workspace.db`.

`README.txt` is written once, when a workspace is created, in the app's language at that moment. It says what the folder is, what is safe to do with it (copy or back up the whole folder while the app is closed, move it, add themes and templates) and what breaks it (keeping it in a cloud-synced folder or on a network drive, renaming, moving or deleting files in `media/`, editing the files in `.yane/` by hand). The app never reads it and never rewrites it: a workspace that is opened rather than created doesn't get one, and a user may edit or delete it.

## Cloud-synced folders and network drives

The app warns when a workspace is in a folder a cloud service syncs (OneDrive, Dropbox, Google Drive, iCloud Drive and others) or on a network drive: the sync client copies `workspace.db` and its log files one by one while the app uses them, and network file systems often don't honour the locks the database relies on. Either can damage the workspace or lose changes. The warning shows in the create card before a workspace is created there, as a toast after opening or switching to one, and in Settings. It's advice only: the workspace still opens.

Cloud folders are recognised by their usual names and places (`src-tauri/src/location.rs`): a folder named like a sync client's (`OneDrive`, `Dropbox`, `Google Drive`, `iCloud Drive`...), the folders OneDrive announces in environment variables on Windows, and `~/Library/CloudStorage` and `~/Library/Mobile Documents` on macOS. Network drives are recognised by asking the OS: UNC paths and mapped drives on Windows, the file system type on macOS and Linux. A folder synced some other way, such as macOS syncing Documents to iCloud, isn't recognised.

## Synchronization of files

The app does not currently have an integrated synchronization feature, as it works offline and does not require a user account. A synchronization option will be added at a later date.

The workspace is a folder on your device, so you keep full control over it. Don't keep it in a folder a cloud service syncs (see [Cloud-synced folders and network drives](#cloud-synced-folders-and-network-drives)); copy the whole folder while the app is closed to back it up or move it to another device.

## Database

`.yane/workspace.db` is a SQLite database. It holds the following tables:

| Table | Purpose |
| -- | -- |
| `workspace_meta` | Workspace metadata, like the workspace's name and when it was created |
| `pages` | The page tree: each page's type, title, icon, banner, parent page and place among its siblings |
| `page_contents` | The content of each individual page and the format version it was written in |
| `embedded_boards` | The whiteboards embedded in notes |
| `page_links` | Which pages link to which. This is shown in the graph view |
| `media` | A reference to media files (see [Media files](#media-files)) |
| `media_refs` | A reference on which page uses which page (see [Media files](#media-files)) |
| `favourites` | The favourite/pinned pages, in their order |
| `settings` | The workspace's settings: one row per setting, its value as JSON. A setting that was never saved, or whose value is of the wrong type, uses its default, so adding a setting needs no change to the database and a broken value only resets that one setting |
| `local_recents` | The state of this device: the last 30 opened pages |
| `local_page_views` | How each whiteboard was last looked at |
| `local_state` | The open tabs |

Tables whose names start with `local_` hold the state of the device the workspace is used on, not workspace data. A future sync must leave them out.

Only the Rust side reads and writes the database (`src-tauri/src/db/`, `src-tauri/src/workspace.rs`, `src-tauri/src/pages.rs`, `src-tauri/src/content.rs`, `src-tauri/src/state.rs`, `src-tauri/src/media.rs` and `src-tauri/src/backup.rs`); the WebView goes through commands (see [What the WebView can reach](#what-the-webview-can-reach)).

A page's body, its links and the media files it uses are saved in one transaction, so they always match. A save never creates a page: one that comes in after the page was deleted changes nothing. Deleting a page deletes its body, its embedded boards, its links, its favourite, its recent entry and its saved view along with it.

A page's place among its siblings is a sort key, a short string such as `a0` or `a0V`: siblings are ordered by comparing their keys character by character. A page moved between two others gets a key between theirs, so a move changes only that one page, never its siblings. The keys are made in the WebView (`src/features/storage/sortKey.ts`) and checked by the Rust side, which also refuses a move that would put a page inside itself.

Its schema version is SQLite's `user_version`. Opening a workspace brings an older schema up to date; a workspace saved by a newer app version is refused instead of being opened. `application_id` marks the file as a yane workspace, so a database of another app isn't taken for one.

Before anything else, opening a workspace runs SQLite's `quick_check` on its database. A damaged one (a file SQLite can't read as a database, or one the check finds errors in) isn't opened or changed: the welcome page says so and offers to restore a backup (see [Backups](#backups)).

While a workspace is open the app holds an OS lock on `.yane/workspace.lock`, so another instance of the app, on this computer or on another one sharing the folder, can't open it at the same time. The file itself may stay behind after the app closes: only the lock counts, and the OS drops it when the app ends, even after a crash. A second start of the app brings the running window to the front instead of opening another one.

## What the WebView can reach

The app's interface runs in a WebView, which reaches files only through Tauri's fs plugin and asset protocol, each limited to a scope. Since a workspace can be any folder, their static scopes leave workspaces out: the fs plugin's covers only `config.json` (see [General app files](#general-app-files-configs)), the asset protocol's nothing. When a workspace is opened or created, the Rust side widens them for the rest of the session (`set_notes_root`, `grant_webview_access` in `src-tauri/src/workspace.rs`):

- the fs plugin may reach the workspace folder and the files right in it (`README.txt`), and `media/`, `themes/` and `templates/` with everything in them;
- the asset protocol, which shows images, PDFs and HTML files, serves `media/` only;
- `.yane/` is forbidden to both. A forbidden path stays out of reach even when the open dialog has granted the folder it's in, as it does for a picked folder and everything in it.

So the WebView can't overwrite `workspace.db` or its backups, even by mistake; it asks the Rust side whether a folder holds a workspace (`is_workspace`). The commands that take a path check it against the same scope: `open_pdf`, `reveal_path` and `open_app_folder` only act on files the WebView may reach, and the workspace commands only on a folder it was given.

## Media files

Images, PDFs and the files of HTML embed blocks are kept in `media/`, one folder per kind:
- `media/images/` for images likes WEBP, PNG, JPEG, AVIF, GIF
- `media/pdf/` for PDF files
- `media/html/` for HTML files that are embeded in a page as custom blocks

Each file is named `<uuid>.<ext>`, and a page refers to it by that name alone, so a block pasted into another page still shows its file. A file is never changed once it is there: a new image gets a new file.

Storing a file writes it to `<name>.tmp`, renames it into place, then registers it in the table `media` (its kind, extension and size). A file that can't be registered is deleted again. A banner is an image like any other, which the page names in `pages.banner_media`.

Which files a page uses (table `media_refs`) is worked out by the Rust side on every save: every string in the page's body and in its embedded whiteboards that is the name of a registered file counts, and so does its banner. A body or board that can't be read as JSON keeps the files it used before rather than losing them.

A file no page uses is deleted after 24 hours, when a workspace is opened or closed (closing the app closes it too). The grace period lets undo bring back an image whose block was deleted and saved. Files in `media/` that aren't registered at all (left behind by a crash, or put there by hand) are deleted once they are 24 hours old. The row goes before the file, so a file that can't be deleted is only left behind, never named by a row while it's missing.

## Backups

When a workspace is opened and its newest backup is a day old or more, the app writes a copy of its database to `.yane/backups/workspace-<date>-<time>.db` (UTC, such as `workspace-2026-12-22-083000.db`), with SQLite's `VACUUM INTO`, which gives a consistent copy while the database is in use. It keeps the newest copy of each of the last 7 days that have one and of each of the last 4 weeks (Monday to Sunday), and deletes the others; other files in the folder are left alone. A copy that can't be made doesn't stop the workspace from opening. Media files aren't copied: they're never changed in place, and a deleted one stays for 24 hours (see [Media files](#media-files)).

When the database is damaged, the welcome page offers the newest copy that passes the same check, naming when it was made. Restoring it moves the damaged `workspace.db` and its `-wal` and `-shm` files aside, as `.yane/workspace-damaged-<date>-<time>.db` and so on (never deleted), then copies the backup into place through a temp file and opens the workspace. Changes made after the copy was made are lost. The welcome page shows the same offer for a damaged workspace picked with "Open existing workspace folder". Without a sound copy it only says the database is damaged.

"Back up workspace" in Settings copies the open workspace into a new folder, `<name> backup <date>`, in a folder the user picks (one inside the workspace is refused). The copy is a workspace of its own, named `<name> (backup <date>)`, that can be opened alongside the original. With "Include media files, themes and templates" (on by default) `media/`, `themes/`, `templates/` and `README.txt` are copied too; without it the pages are there, but not the files they show.

# Documents

Each document a user creates in the app is a page in `workspace.db`, identified by a UUID. The files it contains are in `media/` (see [Media files](#media-files)). A page has no folder or file of its own.

## Preamble: Markdown vs Markup

Many other note-taking apps use Markdown as their primary file format. Markdown is lightweight, human-readable and particularly well suited for exchanging text-based content between different applications.

However, Markdown is primarily a text-formatting syntax, not a comprehensive document data model. Its support for complex structures, rich content, metadata, relationships, and application-specific extensions is limited or dependent on non-standard extensions.

We deliberately chose not to use Markdown as primary data format. A dedicated JSON-based document format provides an explicit, structured data model. Paired with an efficient storage in a SQLite database this gives us greater control over document structure, enables richer content types. It allows us to implement more efficient parsing, manipulation, and application-specific functionality.

Markdown remains excellent for what it was designed for: readable, portable text. The design decision of this app is to explicitly use a JSON-based approach with a SQLite database, to provide a more suitable foundation for a feature-rich and extensible note-taking environment.

## Note documents

A note's body is JSON in the [file format of TipTap](https://tiptap.dev/docs/editor/core-concepts/introduction), the main library for editing notes. The JSON itself is saved in `workspace.db` (table `page_contents`).

A whiteboard embedded in a note is a row of its own (table `embedded_boards`); the note holds only the board's uuid, so drawing on it never changes the note. A board's uuid is unique in the workspace: a whiteboard block copied into another note gets its own copy of the board the first time it shows there.

Images, PDFs and HTML files a note shows are media files (see [Media files](#media-files)): a picked, pasted or dropped file is copied into `media/` under a UUID filename, and the block shows that copy. Its banner is an image in `media/images/` too, named by the page.

"Export as Markdown" asks where to save the file, starting in Downloads with the note's title as its name. It writes `<title>.md` there, with copies of the images and PDFs it shows in `images/` and `pdf/` next to it, so its links work in any Markdown editor. Files already in those folders are replaced when they have the same name (the same UUID is the same file), and an image or PDF missing from `media/` is left out. The browser version downloads the `.md` file alone.

"Import Markdown" (in the page tree's menu) makes a note of each picked Markdown file. The images and PDFs it shows, found next to the file or anywhere in the Obsidian vault it's in, are copied into `media/` under new UUID filenames, so the note keeps working when the originals are moved. One that isn't found is left as text.

### HTML embed files

An HTML embed block shows a user's own HTML file and runs its scripts. When a file is picked, the app copies it into `media/html/` under a UUID filename, and the block shows that copy. To change the block, edit the copy in `media/html/` (the original file isn't read again): the block's "Reveal in file explorer" button shows it. Every time the page opens, or Reload is pressed, the block reads the file again.

The file must be self-contained: put CSS in `<style>` and JavaScript in `<script>` tags inside the file. The block only reads that one file, so relative links to other files (stylesheets, scripts, images) don't load.

The file runs in a sandboxed frame. Its scripts run, but they can't reach the app, its storage or the notes on disk, and nothing the file stores survives a reload. Markdown export writes a line saying the block can't be exported.

## Whiteboard documents

A whiteboard's body is its scene as JSON, kept in `workspace.db` like a note's. Its images are media files, like a note's.

## Custom templates

Each folder in `templates/` is a template the Templates page can create a page from. It can have any name and holds one page as a page bundle: its body as `content.json`, its `meta.json`, its embedded whiteboards in `boards/`, and the media files it uses in `images/`, `pdf/` and `html/`, named as in the workspace's `media/` folder:

```yaml
templates/<any_name>/
├─ content.json              # Main content of the template
├─ meta.json                 # Title, icon, type and banner
├─ boards/                   # Embedded whiteboards, one <board uuid>.json each
├─ images/                   # <uuid>.<ext>, the banner among them
├─ pdf/
└─ html/
```

`meta.json` names the banner by its file name in `images/`. A banner whose image isn't there is left out, and a banner not named `<uuid>.<ext>` makes the whole `meta.json` unreadable.

A new page's media files are copied into the workspace's `media/` under the same names, which its body and banner refer to. A file that is in `media/` already is kept as it is, so a template used ten times stores its files once. A file not named `<uuid>.<ext>` is left out. Its embedded whiteboards are copied into `workspace.db` under new uuids, so two pages made from one template don't share a board. Anything else in the folder is ignored. A folder without a readable `meta.json` or without a `content.json` isn't listed. The app creates the folder when it is opened from the Templates page.

"Save as template" in a note's menu adds a template: it writes the page as a bundle into a new folder named after the page's title (with a number added when that name is taken): its body as `content.json`, its own embedded whiteboards into `boards/`, the media files its body, boards and banner use into `images/`, `pdf/` and `html/`, and its `meta.json` with the current title and icon. A media file that is missing from the workspace is left out. The app never changes or deletes a template once it is there.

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
