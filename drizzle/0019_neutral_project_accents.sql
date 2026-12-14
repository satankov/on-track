ALTER TABLE chats ADD COLUMN accent_neutral text NOT NULL DEFAULT 'none'
  CONSTRAINT chats_accent_neutral_allowed CHECK (
    accent_neutral = 'none' OR
    (accent = 'slate' AND accent_style = 'plain' AND accent_neutral IN ('graphite', 'mist', 'linen'))
  );
--> statement-breakpoint
UPDATE app_metadata SET schema_version = 19 WHERE id = 1;
