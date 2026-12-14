import { CURRENT_SCHEMA_VERSION } from "./database.js";
import type Database from "better-sqlite3";
import {
  DEFAULT_PREFERENCES,
  mergePreferences,
  preferenceInputSchema,
  preferencesSchema,
  type PreferenceInput,
  type WorkspacePreferences,
} from "../../domain/preferences.js";

export function readPreferences(
  database: Database.Database,
  schemaVersion = CURRENT_SCHEMA_VERSION,
): WorkspacePreferences {
  const row = database
    .prepare("SELECT * FROM workspace_preferences WHERE id = 1")
    .get() as Record<string, unknown> | undefined;
  if (!row) return structuredClone(DEFAULT_PREFERENCES);
  const boolean = (key: string): boolean => {
    if (row[key] !== 0 && row[key] !== 1)
      throw new Error("Invalid workspace preferences");
    return row[key] === 1;
  };
  if (schemaVersion >= 20) boolean("restrict_attachment_types");
  return preferencesSchema.parse({
    theme: row.theme,
    showExamples: boolean("show_examples"),
    alwaysShowMessageTime:
      schemaVersion >= 12
        ? boolean("always_show_message_time")
        : DEFAULT_PREFERENCES.alwaysShowMessageTime,
    dashboard:
      schemaVersion >= 17
        ? {
            sort: row.dashboard_sort,
            reversed: boolean("dashboard_reversed"),
            compact: boolean("dashboard_compact"),
            grouped: boolean("dashboard_grouped"),
            subthreads:
              schemaVersion >= 18 ? boolean("dashboard_subthreads") : false,
          }
        : DEFAULT_PREFERENCES.dashboard,
    initialized: boolean("initialized"),
    collapsedSections: {
      Pinned: boolean("collapsed_pinned"),
      Projects: boolean("collapsed_projects"),
      Archive: boolean("collapsed_archive"),
      Examples: boolean("collapsed_examples"),
    },
  });
}

export function writePreferences(
  database: Database.Database,
  value: WorkspacePreferences,
): void {
  const p = preferencesSchema.parse(value);
  database
    .prepare(
      `INSERT INTO workspace_preferences (
        id, theme, show_examples, always_show_message_time,
        collapsed_pinned, collapsed_projects, collapsed_archive, collapsed_examples,
        dashboard_sort, dashboard_reversed, dashboard_compact, dashboard_grouped, dashboard_subthreads, initialized
      ) VALUES (
        1, @theme, @showExamples, @alwaysShowMessageTime,
        @pinned, @projects, @archive, @examples,
        @sort, @reversed, @compact, @grouped, @subthreads, @initialized
      ) ON CONFLICT(id) DO UPDATE SET
        theme=excluded.theme, show_examples=excluded.show_examples, always_show_message_time=excluded.always_show_message_time,
        collapsed_pinned=excluded.collapsed_pinned, collapsed_projects=excluded.collapsed_projects,
        collapsed_archive=excluded.collapsed_archive, collapsed_examples=excluded.collapsed_examples,
        dashboard_sort=excluded.dashboard_sort, dashboard_reversed=excluded.dashboard_reversed,
        dashboard_compact=excluded.dashboard_compact, dashboard_grouped=excluded.dashboard_grouped,
        dashboard_subthreads=excluded.dashboard_subthreads, initialized=excluded.initialized`,
    )
    .run({
      theme: p.theme,
      showExamples: +p.showExamples,
      alwaysShowMessageTime: +p.alwaysShowMessageTime,
      pinned: +p.collapsedSections.Pinned,
      projects: +p.collapsedSections.Projects,
      archive: +p.collapsedSections.Archive,
      examples: +p.collapsedSections.Examples,
      sort: p.dashboard.sort,
      reversed: +p.dashboard.reversed,
      compact: +p.dashboard.compact,
      grouped: +p.dashboard.grouped,
      subthreads: +p.dashboard.subthreads,
      initialized: +p.initialized,
    });
}

export function updatePreferences(
  database: Database.Database,
  input: PreferenceInput,
  initialize = false,
): WorkspacePreferences {
  const patch = preferenceInputSchema.parse(input);
  return database.transaction(() => {
    const current = readPreferences(database);
    if (initialize && current.initialized) return current;
    const next = { ...mergePreferences(current, patch), initialized: true };
    writePreferences(database, next);
    return next;
  })();
}

// This setting is deliberately excluded from browser bootstrap and legacy preference writes.
export function readAttachmentRestriction(
  database: Database.Database,
): boolean {
  return (
    database
      .prepare(
        "SELECT restrict_attachment_types FROM workspace_preferences WHERE id=1",
      )
      .pluck()
      .get() !== 0
  );
}

export function writeAttachmentRestriction(
  database: Database.Database,
  restricted: boolean,
): void {
  database
    .prepare(
      `INSERT INTO workspace_preferences (id, restrict_attachment_types) VALUES (1, ?)
    ON CONFLICT(id) DO UPDATE SET restrict_attachment_types=excluded.restrict_attachment_types`,
    )
    .run(Number(restricted));
}
