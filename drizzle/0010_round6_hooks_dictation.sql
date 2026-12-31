ALTER TABLE words ADD COLUMN hook_sound TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE words ADD COLUMN hook_scene TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE words ADD COLUMN hook_story TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE dictation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL DEFAULT 'example',
  sentence_id INTEGER NOT NULL DEFAULT 0,
  word_id INTEGER NOT NULL DEFAULT 0,
  en TEXT NOT NULL DEFAULT '',
  cn TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT 'auto',
  accent TEXT NOT NULL DEFAULT 'us',
  answer TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT -1,
  correct_words INTEGER NOT NULL DEFAULT 0,
  total_words INTEGER NOT NULL DEFAULT 0,
  case_errors INTEGER NOT NULL DEFAULT 0,
  extra_words INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '{}',
  target_word_ids TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER NOT NULL DEFAULT 0
);
