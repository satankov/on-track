ALTER TABLE workspace_preferences ADD COLUMN restrict_attachment_types integer NOT NULL DEFAULT 1
  CONSTRAINT workspace_preferences_restrict_attachment_types CHECK (restrict_attachment_types IN (0,1));
--> statement-breakpoint
UPDATE app_metadata SET schema_version = 20 WHERE id = 1;
