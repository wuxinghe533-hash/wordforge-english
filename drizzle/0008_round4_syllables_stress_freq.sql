ALTER TABLE words ADD COLUMN syllables TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE words ADD COLUMN stress_index INTEGER NOT NULL DEFAULT -1;
--> statement-breakpoint
ALTER TABLE words ADD COLUMN pron_tips TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE words ADD COLUMN freq_band TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE words ADD COLUMN exam_freq TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE words ADD COLUMN exam_levels TEXT NOT NULL DEFAULT '';
