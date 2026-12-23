use super::*;
use crate::media::MEDIA_DIR;
use std::sync::atomic::{AtomicUsize, Ordering};

const IMG: &str = "00000000-0000-4000-8000-00000000000a.webp";
const GIF: &str = "00000000-0000-4000-8000-00000000000b.gif";
const PDF: &str = "00000000-0000-4000-8000-00000000000c.pdf";
const PNG: &str = "00000000-0000-4000-8000-00000000000d.png";

// A fresh folder in the system's temp folder, deleted again when dropped: the workspace in
// root/, the export's folder in out/.
struct TempDirs(PathBuf);

impl TempDirs {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("yane-export-test-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("root")).unwrap();
        std::fs::create_dir_all(dir.join("out")).unwrap();
        TempDirs(dir)
    }

    fn root(&self) -> PathBuf {
        self.0.join("root")
    }

    fn out(&self, name: &str) -> PathBuf {
        self.0.join("out").join(name)
    }

    // Writes a media file into the workspace, its name as its contents.
    fn media(&self, folder: &str, name: &str) {
        let dir = self.root().join(MEDIA_DIR).join(folder);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(name), name).unwrap();
    }

    // The files in out/, by their path in it, sorted.
    fn listing(&self) -> Vec<String> {
        fn walk(dir: &Path, prefix: &str, acc: &mut Vec<String>) {
            for entry in std::fs::read_dir(dir).unwrap().flatten() {
                let name = format!("{prefix}{}", entry.file_name().to_string_lossy());
                if entry.path().is_dir() {
                    walk(&entry.path(), &format!("{name}/"), acc);
                } else {
                    acc.push(name);
                }
            }
        }
        let mut acc = Vec::new();
        walk(&self.0.join("out"), "", &mut acc);
        acc.sort();
        acc
    }
}

impl Drop for TempDirs {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn file(kind: &str, name: &str) -> ExportedFile {
    ExportedFile { kind: kind.into(), name: name.into() }
}

#[test]
fn writes_the_file_with_its_media_next_to_it() {
    let dirs = TempDirs::new();
    dirs.media("images", IMG);
    dirs.media("images", GIF);
    dirs.media("pdf", PDF);

    let files = [file("image", IMG), file("pdf", PDF), file("image", IMG)];
    let left_out = write_markdown_export(&dirs.root(), &dirs.out("Plan.md"), "# Plan", &files).unwrap();
    assert!(left_out.is_empty());
    assert_eq!(dirs.listing(), ["Plan.md", &format!("images/{IMG}"), &format!("pdf/{PDF}")]);
    assert_eq!(std::fs::read_to_string(dirs.out("Plan.md")).unwrap(), "# Plan");
    assert_eq!(std::fs::read_to_string(dirs.out("images").join(IMG)).unwrap(), IMG);
}

#[test]
fn leaves_out_a_file_missing_from_media() {
    let dirs = TempDirs::new();
    dirs.media("images", IMG);

    let files = [file("image", PNG), file("image", GIF), file("image", IMG), file("pdf", PDF)];
    let left_out = write_markdown_export(&dirs.root(), &dirs.out("Plan.md"), "# Plan", &files).unwrap();
    assert_eq!(left_out, [GIF, PDF, PNG]);
    assert_eq!(dirs.listing(), ["Plan.md", &format!("images/{IMG}")]);
}

#[test]
fn replaces_an_earlier_export_and_leaves_no_temp_file() {
    let dirs = TempDirs::new();
    write_markdown_export(&dirs.root(), &dirs.out("Plan.md"), "old", &[]).unwrap();
    write_markdown_export(&dirs.root(), &dirs.out("Plan.md"), "new", &[]).unwrap();
    assert_eq!(std::fs::read_to_string(dirs.out("Plan.md")).unwrap(), "new");
    assert_eq!(dirs.listing(), ["Plan.md"]);

    // Any case of either extension.
    write_markdown_export(&dirs.root(), &dirs.out("Notes.MARKDOWN"), "x", &[]).unwrap();
}

#[test]
fn refuses_what_it_cant_write_before_writing_anything() {
    let dirs = TempDirs::new();
    dirs.media("images", IMG);
    let root = dirs.root();
    let refused = [
        (dirs.out("Plan.txt"), vec![]),
        (dirs.out("missing/Plan.md"), vec![]),
        (dirs.out("Plan.md"), vec![file("image", IMG), file("image", "../../secret.webp")]),
        (dirs.out("Plan.md"), vec![file("image", IMG), file("image", "IMG.webp")]),
        (dirs.out("Plan.md"), vec![file("image", IMG), file("video", IMG)]),
    ];
    for (path, files) in refused {
        let result = write_markdown_export(&root, &path, "# Plan", &files);
        assert!(matches!(result, Err(WorkspaceError::InvalidInput { .. })), "{} {files:?}", path.display());
    }
    assert!(dirs.listing().is_empty());
}

#[test]
fn keeps_a_media_file_when_exporting_into_media() {
    let dirs = TempDirs::new();
    dirs.media("images", IMG);
    let markdown = dirs.root().join(MEDIA_DIR).join("Plan.md");
    let left_out = write_markdown_export(&dirs.root(), &markdown, "# Plan", &[file("image", IMG)]).unwrap();
    assert!(left_out.is_empty());
    assert_eq!(std::fs::read_to_string(dirs.root().join(MEDIA_DIR).join("images").join(IMG)).unwrap(), IMG);
}
