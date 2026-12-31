ALTER TABLE words ADD COLUMN stability INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN difficulty INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN last_review_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE attempts ADD COLUMN error_kind TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE wordbooks (
  level TEXT PRIMARY KEY,
  words TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE vocab_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL DEFAULT '',
  correct_count INTEGER NOT NULL DEFAULT 0,
  total_count INTEGER NOT NULL DEFAULT 0,
  estimate_low INTEGER NOT NULL DEFAULT 0,
  estimate_high INTEGER NOT NULL DEFAULT 0,
  known_words TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  words TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scene TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT '',
  target_words TEXT NOT NULL DEFAULT '[]',
  used_words TEXT NOT NULL DEFAULT '[]',
  messages TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL DEFAULT '',
  ended INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE exam_examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word_id INTEGER NOT NULL DEFAULT 0,
  word TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL DEFAULT '',
  en TEXT NOT NULL DEFAULT '',
  cn TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0
);
