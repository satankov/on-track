ALTER TABLE workspace_preferences ADD COLUMN dashboard_subthreads integer NOT NULL DEFAULT 0
  CONSTRAINT workspace_preferences_dashboard_subthreads CHECK (dashboard_subthreads IN (0,1));
--> statement-breakpoint
UPDATE app_metadata SET schema_version = 18 WHERE id = 1;
