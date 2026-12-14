import {
  check,
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  foreignKey,
  unique,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { TASK_STATUSES } from "../../domain/task-status.js";

const accentCheck =
  "accent IN ('coral', 'amber', 'moss', 'ocean', 'iris', 'slate')";

export const appMetadata = sqliteTable(
  "app_metadata",
  {
    id: integer("id").primaryKey(),
    schemaVersion: integer("schema_version").notNull(),
  },
  (table) => [
    check("app_metadata_single_row", sql`${table.id} = 1`),
    check("app_metadata_version_positive", sql`${table.schemaVersion} >= 1`),
  ],
);

export const chats = sqliteTable(
  "chats",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    projectId: text("project_id").references((): AnySQLiteColumn => chats.id, {
      onDelete: "cascade",
    }),
    labelConfigurationRevision: integer("label_configuration_revision")
      .notNull()
      .default(0),
    accent: text("accent").notNull(),
    accentStyle: text("accent_style").notNull().default("plain"),
    accentNeutral: text("accent_neutral").notNull().default("none"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    pinnedAt: integer("pinned_at"),
    archivedAt: integer("archived_at"),
    manualAlert: integer("manual_alert").notNull().default(0),
    collapseLongMessages: integer("collapse_long_messages", {
      mode: "boolean",
    })
      .notNull()
      .default(true),
  },
  (table) => [
    check(
      "chats_label_revision",
      sql`${table.labelConfigurationRevision} >= 0 AND ${table.labelConfigurationRevision} <= 9007199254740991`,
    ),
    check(
      "chats_title_length",
      sql`length(trim(${table.title})) BETWEEN 1 AND 80`,
    ),
    check("chats_manual_alert_boolean", sql`${table.manualAlert} IN (0,1)`),
    check("chats_accent_allowed", sql.raw(accentCheck)),
    check(
      "chats_accent_style_allowed",
      sql`${table.accentStyle} IN ('plain', 'gradient')`,
    ),
    check(
      "chats_accent_neutral_allowed",
      sql`${table.accentNeutral} = 'none' OR (${table.accent} = 'slate' AND ${table.accentStyle} = 'plain' AND ${table.accentNeutral} IN ('graphite', 'mist', 'linen'))`,
    ),
    check(
      "chats_pinned_at_nonnegative",
      sql`${table.pinnedAt} IS NULL OR ${table.pinnedAt} >= 0`,
    ),
    check(
      "chats_collapse_long_messages_boolean",
      sql`${table.collapseLongMessages} IN (0, 1)`,
    ),
    check(
      "chats_archive_valid",
      sql`${table.archivedAt} IS NULL OR (typeof(${table.archivedAt}) = 'integer' AND ${table.archivedAt} >= 0 AND ${table.archivedAt} <= 9007199254740991 AND ${table.pinnedAt} IS NULL)`,
    ),
    check(
      "chats_project_not_self",
      sql`${table.projectId} IS NULL OR ${table.projectId} != ${table.id}`,
    ),
    index("chats_project_idx").on(table.projectId),
    index("chats_activity_idx").on(table.updatedAt, table.id),
  ],
);

export const notes = sqliteTable(
  "notes",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    sender: text("sender"),
    createdAt: integer("created_at").notNull(),
    taskStatus: text("task_status", { enum: TASK_STATUSES }),
  },
  (table) => [
    check(
      "notes_task_status_allowed",
      sql`${table.taskStatus} IS NULL OR ${table.taskStatus} IN ('todo','in_progress','done')`,
    ),
    check("notes_body_length", sql`length(${table.body}) <= 10000`),
    check(
      "notes_sender_length",
      sql`${table.sender} IS NULL OR (${table.sender} = trim(${table.sender}, ' ' || char(9) || char(10) || char(11) || char(12) || char(13) || char(160) || char(5760) || char(8192) || char(8193) || char(8194) || char(8195) || char(8196) || char(8197) || char(8198) || char(8199) || char(8200) || char(8201) || char(8202) || char(8232) || char(8233) || char(8239) || char(8287) || char(12288) || char(65279)) AND length(${table.sender}) BETWEEN 1 AND 80)`,
    ),
    unique("notes_project_identity").on(table.id, table.chatId),
    index("notes_chat_history_idx").on(table.chatId, table.createdAt, table.id),
  ],
);

export const subthreadOrigins = sqliteTable(
  "subthread_origins",
  {
    chatId: text("chat_id")
      .primaryKey()
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    sourceNoteCreatedAt: integer("source_note_created_at"),
    sourceNotePositionId: text("source_note_position_id"),
    sourceChatId: text("source_chat_id").references(() => chats.id, {
      onDelete: "set null",
    }),
    sourceNoteId: text("source_note_id").references(() => notes.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    check(
      "subthread_origin_not_self",
      sql`${table.sourceChatId} IS NULL OR ${table.sourceChatId} != ${table.chatId}`,
    ),
    index("subthread_origins_source_chat_idx").on(table.sourceChatId),
    index("subthread_origins_source_note_idx").on(table.sourceNoteId),
  ],
);

export const conversationDrafts = sqliteTable(
  "conversation_drafts",
  {
    chatId: text("chat_id")
      .primaryKey()
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    revision: text("revision").notNull(),
    body: text("body").notNull(),
    sender: text("sender").notNull(),
    timestamp: text("timestamp").notNull(),
    senderOpen: integer("sender_open").notNull(),
    timestampOpen: integer("timestamp_open").notNull(),
  },
  (table) => [
    check(
      "draft_bounds",
      sql`length(${table.revision}) = 36 AND length(${table.body}) <= 10000 AND length(${table.sender}) <= 80 AND length(${table.timestamp}) <= 32 AND ${table.senderOpen} IN (0,1) AND ${table.timestampOpen} IN (0,1)`,
    ),
  ],
);

export const noteAttachments = sqliteTable(
  "note_attachments",
  {
    id: text("id").primaryKey(),
    draftChatId: text("draft_chat_id").references(
      () => conversationDrafts.chatId,
      { onDelete: "cascade" },
    ),
    position: integer("position"),
    noteId: text("note_id").references(() => notes.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mediaType: text("media_type").notNull(),
    storagePath: text("storage_path").notNull().unique(),
    byteSize: integer("byte_size").notNull(),
    modifiedAt: integer("modified_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    check(
      "attachment_owner",
      sql`(${table.noteId} IS NULL) <> (${table.draftChatId} IS NULL)`,
    ),
    check(
      "attachment_position",
      sql`(${table.noteId} IS NOT NULL AND ${table.position} IS NULL) OR (typeof(${table.position}) = 'integer' AND ${table.position} BETWEEN 0 AND 9)`,
    ),
    index("note_attachments_draft_idx").on(table.draftChatId, table.position),
    check(
      "note_attachments_filename_length",
      sql`length(trim(${table.filename})) BETWEEN 1 AND 255`,
    ),
    check(
      "note_attachments_media_type_length",
      sql`length(trim(${table.mediaType})) BETWEEN 1 AND 255`,
    ),
    check(
      "note_attachments_storage_path_length",
      sql`length(${table.storagePath}) BETWEEN 1 AND 1024`,
    ),
    check(
      "note_attachments_byte_size_nonnegative",
      sql`${table.byteSize} >= 0`,
    ),
    check(
      "note_attachments_modified_at_nonnegative",
      sql`${table.modifiedAt} >= 0`,
    ),
    index("note_attachments_note_idx").on(
      table.noteId,
      table.createdAt,
      table.id,
    ),
  ],
);

export const projectLabels = sqliteTable(
  "project_labels",
  {
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull(),
    symbol: text("symbol"),
    enabled: integer("enabled").notNull(),
    position: integer("position").notNull(),
    builtin: integer("builtin").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.chatId, table.id] }),
    unique("project_labels_name").on(table.chatId, table.nameKey),
    unique("project_labels_position").on(table.chatId, table.position),
    check(
      "project_labels_bounds",
      sql`length(${table.name}) BETWEEN 1 AND 256 AND length(${table.nameKey}) BETWEEN 1 AND 256 AND (${table.symbol} IS NULL OR length(${table.symbol}) BETWEEN 1 AND 64) AND ${table.enabled} IN (0,1) AND ${table.builtin} IN (0,1) AND ${table.position} >= 0 AND ${table.position} <= 9007199254740991`,
    ),
    check(
      "project_labels_kind",
      sql`(${table.builtin} = 1 AND ${table.id} IN ('pin','attention','todo','decision','open-question','risk','milestone')) OR (${table.builtin} = 0 AND length(${table.id}) = 43 AND substr(${table.id},1,7) = 'custom-')`,
    ),
    check(
      "project_labels_permanent",
      sql`(${table.id} NOT IN ('pin','attention')) OR (${table.enabled} = 1 AND ((${table.id} = 'pin' AND ${table.position} = 0) OR (${table.id} = 'attention' AND ${table.position} = 1)))`,
    ),
  ],
);
export const noteLabels = sqliteTable(
  "note_labels",
  {
    noteId: text("note_id").notNull(),
    chatId: text("chat_id").notNull(),
    label: text("label").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.noteId, table.label] }),
    check("note_labels_descriptive_only", sql`${table.label} <> 'todo'`),
    foreignKey({
      columns: [table.noteId, table.chatId],
      foreignColumns: [notes.id, notes.chatId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.chatId, table.label],
      foreignColumns: [projectLabels.chatId, projectLabels.id],
    }).onDelete("cascade"),
  ],
);

export const noteLabelSnapshots = sqliteTable(
  "note_label_snapshots",
  {
    noteId: text("note_id")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    name: text("name").notNull(),
    symbol: text("symbol"),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.noteId, table.label] }),
    check(
      "note_label_snapshots_custom_id",
      sql`length(${table.label}) = 43 AND substr(${table.label},1,7) = 'custom-'`,
    ),
    check(
      "note_label_snapshots_bounds",
      sql`length(${table.name}) BETWEEN 1 AND 256 AND (${table.symbol} IS NULL OR length(${table.symbol}) BETWEEN 1 AND 64) AND typeof(${table.position}) = 'integer' AND ${table.position} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);

export const workspacePreferences = sqliteTable(
  "workspace_preferences",
  {
    id: integer("id").primaryKey(),
    theme: text("theme").notNull().default("light"),
    alwaysShowMessageTime: integer("always_show_message_time")
      .notNull()
      .default(1),
    restrictAttachmentTypes: integer("restrict_attachment_types")
      .notNull()
      .default(1),
    dashboardSort: text("dashboard_sort").notNull().default("default"),
    dashboardReversed: integer("dashboard_reversed").notNull().default(0),
    dashboardCompact: integer("dashboard_compact").notNull().default(0),
    dashboardGrouped: integer("dashboard_grouped").notNull().default(0),
    dashboardSubthreads: integer("dashboard_subthreads").notNull().default(0),
    showExamples: integer("show_examples").notNull().default(1),
    collapsedPinned: integer("collapsed_pinned").notNull().default(0),
    collapsedProjects: integer("collapsed_projects").notNull().default(0),
    collapsedArchive: integer("collapsed_archive").notNull().default(0),
    collapsedExamples: integer("collapsed_examples").notNull().default(0),
    initialized: integer("initialized").notNull().default(0),
  },
  (table) => [
    check(
      "workspace_preferences_restrict_attachment_types",
      sql`${table.restrictAttachmentTypes} IN (0,1)`,
    ),
    check(
      "workspace_preferences_dashboard_sort",
      sql`${table.dashboardSort} IN ('default','attention','date')`,
    ),
    check(
      "workspace_preferences_dashboard_reversed",
      sql`${table.dashboardReversed} IN (0,1)`,
    ),
    check(
      "workspace_preferences_dashboard_compact",
      sql`${table.dashboardCompact} IN (0,1)`,
    ),
    check(
      "workspace_preferences_dashboard_grouped",
      sql`${table.dashboardGrouped} IN (0,1)`,
    ),
    check(
      "workspace_preferences_dashboard_subthreads",
      sql`${table.dashboardSubthreads} IN (0,1)`,
    ),
    check(
      "workspace_preferences_message_time_boolean",
      sql`${table.alwaysShowMessageTime} IN (0,1)`,
    ),
    check("workspace_preferences_single_row", sql`${table.id} = 1`),
    check(
      "workspace_preferences_theme",
      sql`${table.theme} IN ('light', 'neutral', 'dark')`,
    ),
    check(
      "workspace_preferences_booleans",
      sql`${table.showExamples} IN (0,1) AND ${table.collapsedPinned} IN (0,1) AND ${table.collapsedProjects} IN (0,1) AND ${table.collapsedArchive} IN (0,1) AND ${table.collapsedExamples} IN (0,1) AND ${table.initialized} IN (0,1)`,
    ),
  ],
);
