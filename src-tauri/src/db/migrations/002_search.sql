-- Schema version 2: full-text search over the pages.
--
-- Both tables are worked out from the pages (see ../../search.rs) and can be made again at
-- any time, so their names start with `local_`: a sync must leave them out.

-- What search reads of each page: its title and its content as plain text. `id` is declared
-- because the index refers to rows by it, and SQLite may renumber rowids that aren't.
CREATE TABLE local_page_texts (
  id        INTEGER PRIMARY KEY,
  page_uuid TEXT NOT NULL UNIQUE REFERENCES pages(uuid) ON DELETE CASCADE,
  title     TEXT NOT NULL,
  body      TEXT NOT NULL
);

-- The full-text index. It keeps no text of its own but reads it from local_page_texts.
-- Words match regardless of case and accents.
CREATE VIRTUAL TABLE local_page_index USING fts5(
  title,
  body,
  content = 'local_page_texts',
  content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'
);

-- The index has to be told of every change, with the old text to take out. Triggers do that,
-- which also run for the rows a deleted page's cascade takes.
CREATE TRIGGER local_page_texts_inserted AFTER INSERT ON local_page_texts BEGIN
  INSERT INTO local_page_index (rowid, title, body) VALUES (new.id, new.title, new.body);
END;
CREATE TRIGGER local_page_texts_deleted AFTER DELETE ON local_page_texts BEGIN
  INSERT INTO local_page_index (local_page_index, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
END;
CREATE TRIGGER local_page_texts_updated AFTER UPDATE ON local_page_texts BEGIN
  INSERT INTO local_page_index (local_page_index, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
  INSERT INTO local_page_index (rowid, title, body) VALUES (new.id, new.title, new.body);
END;
