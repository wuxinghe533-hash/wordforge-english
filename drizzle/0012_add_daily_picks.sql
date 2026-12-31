CREATE TABLE daily_picks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL DEFAULT '',
  word TEXT NOT NULL,
  meaning TEXT NOT NULL DEFAULT '',
  phonetic TEXT NOT NULL DEFAULT '',
  pos TEXT NOT NULL DEFAULT '',
  example TEXT NOT NULL DEFAULT '',
  example_cn TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  word_id INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  memorized_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE UNIQUE INDEX daily_picks_word_unique ON daily_picks (word);
