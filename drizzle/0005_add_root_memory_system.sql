ALTER TABLE words ADD COLUMN root_key text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN root_meaning text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN root_parts text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN root_mnemonic text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN root_origin text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN root_family text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
CREATE TABLE root_progress (
  root_key text PRIMARY KEY NOT NULL,
  root_meaning text DEFAULT '' NOT NULL,
  correct_count integer DEFAULT 0 NOT NULL,
  wrong_count integer DEFAULT 0 NOT NULL,
  streak integer DEFAULT 0 NOT NULL,
  mastered integer DEFAULT 0 NOT NULL,
  due_at integer DEFAULT 0 NOT NULL,
  updated_at integer NOT NULL
);
