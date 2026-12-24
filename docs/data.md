# Documents and Data Structure

All data from this app is saved locally on the users device.

## Workspaces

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

When choosing a location, yane creates all the required directories and files automatically. Some directories (like `media/`, `themes/` and `templates/`) are first created when the user stores or creates a file that belongs in these directories.

`README.txt` is written once, when a workspace is created, in the app's language at that moment. It says what the folder is, what is safe to do with it (e.g. copy or back up the whole folder while the app is closed) and what breaks it (e.g. moving or deleting files).

## Documents and files

Each document a user creates in the app is a page in `workspace.db`, identified by a UUID. The files it contains (e.g. images) are saved in `media/`.

### Preamble: Markdown vs Markup

Many other note-taking apps use Markdown as their primary file format. Markdown is lightweight, human-readable and particularly well suited for exchanging text-based content between different applications.

However, Markdown is primarily a text-formatting syntax, not a comprehensive document data model. Its support for complex structures, rich content, metadata, relationships, and application-specific extensions is limited or dependent on non-standard extensions.

We deliberately chose not to use Markdown as primary data format. A dedicated JSON-based document format provides an explicit, structured data model. Paired with an efficient storage in a SQLite database this gives us greater control over document structure, enables richer content types. It allows us to implement more efficient parsing, manipulation, and application-specific functionality.

Markdown remains excellent for what it was designed for: readable, portable text. The design decision of this app is to explicitly use a JSON-based approach with a SQLite database, to provide a more suitable foundation for a feature-rich and extensible note-taking environment.

### Database

Content besides media files is stored in a SQLite database `.yane/workspace.db`. It holds the following tables:

| Table | Purpose |
| -- | -- |
| `workspace_meta` | Workspace metadata, like the workspace's name and when it was created |
| `pages` | The page tree: each page's type, title, icon, banner, parent page, place among its siblings, and when it was created and last edited |
| `page_contents` | The content of each individual page and the format version it was written in |
| `embedded_boards` | The whiteboards embedded in notes |
| `page_links` | Which pages link to which. This is shown in the graph view |
| `media` | A reference to media files (see [Media files](#media-files)) |
| `media_refs` | A reference on which page uses which page (see [Media files](#media-files)) |
| `favourites` | The favourite/pinned pages, in their order |
| `settings` | The workspace's settings: one row per setting, its value as JSON. A setting that was never saved, or whose value is of the wrong type, uses its default, so adding a setting needs no change to the database and a broken value only resets that one setting |
| `local_recents` | The state of this device: the last 30 opened pages |
| `local_page_views` | How each whiteboard was last looked at |
| `local_state` | The open tabs, and which version of the search index the workspace has |
| `local_page_texts` | The text of each page, for search (see [Search index](#search-index)) |
| `local_page_index` | The full-text index over `local_page_texts` |

A full definition of the tables can be found in [./src-tauri/src/db/migration](./src-tauri/src/db/migrations)

Tables whose names start with `local_` hold the state of the device the workspace is used on, or what the app works out from the workspace's data, not workspace data itself. A future sync must leave them out.

Before anything else, opening a workspace runs SQLite's `quick_check` on its database. A damaged one (a file SQLite can't read as a database, or one the check finds errors in) isn't opened or changed, unless only its search index is damaged (see [Search index](#search-index)): the welcome page says so and offers to restore a backup (see [Backups](#backups)).

While a workspace is open the app holds an OS lock on `.yane/workspace.lock`, so another instance of the app, on this computer or on another one sharing the folder, can't open it at the same time. The file itself may stay behind after the app closes: only the lock counts, and the OS drops it when the app ends, even after a crash. A second start of the app brings the running window to the front instead of opening another one.

### Note documents

A note's body is JSON in the [file format of TipTap](https://tiptap.dev/docs/editor/core-concepts/introduction), the main library for editing notes. The JSON itself is saved in `workspace.db` (in the table `page_contents`).

### Whiteboard documents

A whiteboard's body is its scene as JSON, kept in `workspace.db` like a note's.

### Embeded media files

A note page or whiteboard page can embed different media files. These are saved in the directory `media/` within the workspace, one directory per kind:

- `images/` for images likes WEBP, PNG, JPEG, AVIF, GIF
- `pdf/` for PDF files
- `html/` for HTML files that are embeded in a page as custom blocks

Each file is named `<uuid>.<ext>`, and a page refers to it by that UUID name alone, so a block pasted into another page still shows its file. A file is never changed once it is there (e.g. a new image gets a new file).

Storing a file writes it to `<name>.tmp`, renames it into place, then registers it in the table `media` (its kind, extension and size). A file that can't be registered is deleted again.

A banner on a note page is an image like any other, which the page names in `pages.banner_media`.

Which files a page uses (table `media_refs`) is worked out by the Rust side on every save: every string in the page's body and in its embedded whiteboards that is the name of a registered file counts, and so does its banner. A body or board that can't be read as JSON keeps the files it used before rather than losing them.

A file no page uses is deleted after 24 hours, when a workspace is opened or closed (closing the app closes it too). The grace period lets undo bring back an image whose block was deleted and saved. Files in `media/` that aren't registered at all (left behind by a crash, or put there by hand) are deleted once they are 24 hours old. The row goes before the file, so a file that can't be deleted is only left behind, never named by a row while it's missing.

### Embeded whiteboards

A whiteboard embedded in a note is a row of its own in the table `embedded_boards`; the note holds only the board's uuid, so drawing on it never changes the note. A board's uuid is unique in the workspace: a whiteboard block copied into another note gets its own copy of the board the first time it shows there.

### HTML embed files

An HTML embed block shows a user's own HTML file and runs its scripts. When a file is picked, the app copies it into `media/html/` under a UUID filename, and the block shows that copy. To change the block, edit the copy in `media/html/` (the original file isn't read again): the block's "Reveal in file explorer" button shows it. Every time the page opens, or Reload is pressed, the block reads the file again.

The file must be self-contained: put CSS in `<style>` and JavaScript in `<script>` tags inside the file. The block only reads that one file, so relative links to other files (stylesheets, scripts, images) don't load.

The file runs in a sandboxed frame. Its scripts run, but they can't reach the app, its storage or the notes on disk, and nothing the file stores survives a reload. Markdown export writes a line saying the block can't be exported.

### Custom templates

A note page or whiteboard page can be saved as a template. From that template the page can be recreated as a new copy.

Saved templates are saved in the directory `templates/` in the workspace. A template is a directory that contains all the files it needs as a bundle:

```yaml
templates/<any_name>/
├─ content.json              # Main content of the template
├─ meta.json                 # Title, icon, type and banner
├─ boards/                   # Embedded whiteboards, one <board uuid>.json each
├─ images/                   # <uuid>.<ext>, the banner among them
├─ pdf/
└─ html/
```

The app never changes or deletes a template once it is there.

A page reference in a template works when the page it points at is in the same workspace. In another workspace it shows as a deleted page.

### Search index

The text of every page is kept in the table `local_page_texts`: its title, and its content as plain text. A full-text index over it (`local_page_index`, [using SQLite's FTS5](https://sqlite.org/fts5.html)) finds words by their beginning, regardless of case and accents.

The Rust side works out a page's text on every save, in the same transaction. For a note it is the text of its blocks, including equations, diagram sources, timeline titles, the names of PDFs and the text on its embedded whiteboards. For a whiteboard it is the text of its labels, sticky notes and shapes. Emoji, the titles of referenced pages and the contents of PDF and HTML files don't count. When a page's content can't be read as JSON, the text it had before stays.

A search finds the pages that have every word typed, or words that start with it, in their title and content together. A hit in the title counts more. The search dialog also lists pages with what was typed anywhere in their title, or in the title of a page above them.

The index knows which pages match, not where. A page opened from the results is searched again by its editor, which goes to the first block or board item with the most of the words typed. A page with all of them in its title opens at its top instead.

The index holds nothing that isn't in the pages, so it can always be made again. Opening a workspace indexes all its pages when it has no index yet, or one made by a version of the app that read text differently. When only the search tables are damaged, opening the workspace makes them anew instead of reporting the database as damaged. If the damage shows while the workspace is open, pages can still be changed and deleted, and the index is made again the next time the workspace is opened.

### Backups

When a workspace is opened and its newest backup is a day old or more, the app writes a copy of its database to `.yane/backups/workspace-<date>-<time>.db` (UTC, such as `workspace-2026-12-22-083000.db`), with SQLite's `VACUUM INTO`, which gives a consistent copy while the database is in use. It keeps the newest copy of each of the last 7 days that have one and of each of the last 4 weeks (Monday to Sunday), and deletes the others; other files in the folder are left alone. A copy that can't be made doesn't stop the workspace from opening. Media files aren't copied: they're never changed in place, and a deleted one stays for 24 hours.

When the database is damaged, the welcome page offers the newest copy that passes the same check, naming when it was made. Restoring it moves the damaged `workspace.db` and its `-wal` and `-shm` files aside, as `.yane/workspace-damaged-<date>-<time>.db` and so on (never deleted), then copies the backup into place through a temp file and opens the workspace. Changes made after the copy was made are lost. The welcome page shows the same offer for a damaged workspace picked with "Open existing workspace folder". Without a sound copy it only says the database is damaged.

Manual backups can be created from the settings page, under "Workspace". This will copy all files of the workspace into a choosen directory.

## General app files (Configs)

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
  "checkForUpdates": true,
  "dateFormat": "dmy",
  "timeFormat": "24h",
  "calendar": "gregorian-academic"
}
```

- `appVersion` is the version of the app (from `tauri.conf.json`) that last wrote the file. It's updated whenever the file is saved, not on every start.
- `activePath` contains the path to the currently active workspace. This workspace will open on startup. If the config or the field `activePath` is not available, or when that `activePath` folder is no longer a workspace, the app starts on the welcome page to create or open one.
- `workspaces` contains every workspace the user has opened, with a copy of its name.
- `language` holds the app's language. Until one is picked in Settings, the system's is used.
- `checkForUpdates` defines whether the app looks for a newer release on GitHub when it starts. It counts as on when it's missing. On the first start, when this file doesn't exist yet, the app doesn't check.
- `dateFormat` is how the app writes dates: `dmy` (24.12.2026), `mdy` (12/24/2026) or `ymd` (2026-12-24). It counts as `dmy` until one is picked in Settings.
- `timeFormat` is how the app writes times: `24h` (15:30) or `12h` (3:30 PM). It counts as `24h` until one is picked in Settings.
- `calendar` is how the app counts and marks years: `gregorian-academic` (BCE/CE), `gregorian-traditional` (BC/AD) or `human-era` (BHE/HE, following the holocene calendar system).
