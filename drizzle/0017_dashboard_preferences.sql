ALTER TABLE workspace_preferences ADD COLUMN dashboard_sort text NOT NULL DEFAULT 'default'
  CONSTRAINT workspace_preferences_dashboard_sort CHECK (dashboard_sort IN ('default','attention','date'));
--> statement-breakpoint
ALTER TABLE workspace_preferences ADD COLUMN dashboard_reversed integer NOT NULL DEFAULT 0
  CONSTRAINT workspace_preferences_dashboard_reversed CHECK (dashboard_reversed IN (0,1));
--> statement-breakpoint
ALTER TABLE workspace_preferences ADD COLUMN dashboard_compact integer NOT NULL DEFAULT 0
  CONSTRAINT workspace_preferences_dashboard_compact CHECK (dashboard_compact IN (0,1));
--> statement-breakpoint
ALTER TABLE workspace_preferences ADD COLUMN dashboard_grouped integer NOT NULL DEFAULT 0
  CONSTRAINT workspace_preferences_dashboard_grouped CHECK (dashboard_grouped IN (0,1));
--> statement-breakpoint
UPDATE app_metadata SET schema_version = 17 WHERE id = 1;
