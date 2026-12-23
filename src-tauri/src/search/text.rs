// The plain text of a page's content, as search reads it: what someone reading the page
// sees as text, without the rest of the JSON (colours, uuids, sizes).
//
// Text is separated where the page separates it: every block, table cell and board item
// starts a new line, while formatting inside a word ("no<b>te</b>s") doesn't split it.
//
// Left out:
//  - Emoji. A note only holds their names, and the index has no words for them anyway.
//  - The titles of referenced pages. A page can be renamed without the pages that refer to
//    it being saved, which would leave the old title here.
//  - What is inside embedded PDF and HTML files. A PDF's name counts.
//
// Changing what these functions return needs TEXT_VERSION in search.rs raised.

use serde_json::Value;

// Joins pieces of text, never with more than one separator between them.
#[derive(Default)]
struct Text(String);

impl Text {
    fn push(&mut self, text: &str) {
        self.0.push_str(text);
    }

    fn space(&mut self) {
        if !self.0.is_empty() && !self.0.ends_with(char::is_whitespace) {
            self.0.push(' ');
        }
    }

    fn new_line(&mut self) {
        self.0.truncate(self.0.trim_end().len());
        if !self.0.is_empty() {
            self.0.push('\n');
        }
    }

    fn line(&mut self, value: &Value) {
        if let Some(text) = value.as_str() {
            self.new_line();
            self.push(text.trim());
            self.new_line();
        }
    }

    fn finish(mut self) -> String {
        self.0.truncate(self.0.trim_end().len());
        self.0
    }
}

// The text of a note's body, a TipTap document. Kinds of block it doesn't know count with
// the text in them.
pub fn note_text(doc: &Value) -> String {
    let mut text = Text::default();
    add_node(doc, &mut text);
    text.finish()
}

fn add_node(node: &Value, text: &mut Text) {
    let attrs = &node["attrs"];
    match node["type"].as_str().unwrap_or_default() {
        // Inline: part of the line it is in.
        "text" => text.push(node["text"].as_str().unwrap_or_default()),
        "hardBreak" => text.new_line(),
        "emoji" | "pageReference" => text.space(),
        "inlineMath" => {
            text.space();
            text.push(attrs["latex"].as_str().unwrap_or_default());
            text.space();
        }

        // Blocks that keep their text in attributes.
        "blockMath" => text.line(&attrs["latex"]),
        "mermaidBlock" => text.line(&attrs["code"]),
        "pdfBlock" => text.line(&attrs["name"]),
        "timelineBlock" => {
            text.line(&attrs["title"]);
            for item in attrs["items"].as_array().into_iter().flatten() {
                text.line(&item["title"]);
            }
        }

        _ => {
            text.new_line();
            for child in node["content"].as_array().into_iter().flatten() {
                add_node(child, text);
            }
            text.new_line();
        }
    }
}

// The text on a board: labels, sticky notes and shapes with text in them, which all keep it
// in `text`. A whiteboard page lists what's on it as `items`, a board embedded in a note as
// `shapes`.
pub fn board_text(scene: &Value) -> String {
    let mut text = Text::default();
    for list in ["items", "shapes"] {
        for item in scene[list].as_array().into_iter().flatten() {
            text.line(&item["text"]);
        }
    }
    text.finish()
}
