ALTER TABLE words ADD COLUMN level TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE words ADD COLUMN image_blob_key TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
