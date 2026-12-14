import {
  labelConfigurationSchema,
  projectLabelInputSchema,
  labelNameKey,
  isBuiltinLabel,
} from "../../domain/labels.js";
import type { ProjectLabelRow } from "../db/project-labels.js";
import { TASK_STATUSES } from "../../domain/task-status.js";
import {
  readPreferences,
  writePreferences,
  writeAttachmentRestriction,
} from "../db/preferences.js";
import {
  DEFAULT_PREFERENCES,
  type WorkspacePreferences,
} from "../../domain/preferences.js";
import { createHash, randomUUID } from "node:crypto";
import { draftFieldsSchema, sendDraftSchema } from "../../domain/drafts.js";
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  rmSync,
  unlinkSync,
  utimesSync,
} from "node:fs";
import {
  dirname,
  isAbsolute,
  join,
  posix,
  relative,
  resolve,
  sep,
} from "node:path";

import Database from "better-sqlite3";
import {
  projectSelectionSchema,
  type ProjectSelection,
  type BackupProject,
} from "../../domain/database-transfer.js";
import { readMigrationFiles } from "drizzle-orm/migrator";

import {
  ACCENT_FAMILIES,
  CONFIGURABLE_LABELS,
  LABELS,
  MAX_ATTACHMENTS_PER_MESSAGE,
} from "../../domain/validation.js";
import { isNeutralAccent } from "../db/project-accent.js";
import {
  applyBundledMigrations,
  CURRENT_SCHEMA_VERSION,
} from "../db/database.js";
import {
  isCanonicalAttachmentFilename,
  isCanonicalAttachmentMediaType,
} from "../attachment-metadata.js";
import {
  ManagedAttachmentChangedError,
  ManagedAttachmentStore,
  type ManagedAttachmentRead,
} from "../attachments/managed-attachment-store.js";

export const SQL_ON_TRACK_BACKUP_APPLICATION_ID = 0x4f545242;
export const SQL_ON_TRACK_BACKUP_FORMAT_VERSION = 1;
export const SQL_ON_TRACK_BACKUP_SCHEMA_VERSION = CURRENT_SCHEMA_VERSION;
const LEGACY_SCHEMA_MIGRATIONS: Readonly<
  Record<number, { migrationAt: number; migrationCount: number }>
> = {
  3: { migrationAt: 1_788_356_400_000, migrationCount: 4 },
  4: { migrationAt: 1_788_516_961_034, migrationCount: 5 },
  5: { migrationAt: 1_788_523_044_823, migrationCount: 6 },
  12: { migrationAt: 1794839960460, migrationCount: 13 },
  14: { migrationAt: 1794908242511, migrationCount: 15 },
  15: { migrationAt: 1794910558350, migrationCount: 16 },
  16: { migrationAt: 1796986625698, migrationCount: 17 },
  17: { migrationAt: 1797026442905, migrationCount: 18 },
  18: { migrationAt: 1797029286538, migrationCount: 19 },
  19: { migrationAt: 1797246358500, migrationCount: 20 },
  13: { migrationAt: 1794905488811, migrationCount: 14 },
  11: { migrationAt: 1793608243633, migrationCount: 12 },
  10: { migrationAt: 1793364000000, migrationCount: 11 },
  9: { migrationAt: 1793269712711, migrationCount: 10 },
  8: { migrationAt: 1793269343386, migrationCount: 9 },
  7: { migrationAt: 1789027200000, migrationCount: 8 },
  6: { migrationAt: 1_788_566_400_000, migrationCount: 7 },
};
const SUPPORTED_SQL_ON_TRACK_BACKUP_SCHEMA_VERSIONS = new Set([
  SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
  ...Object.keys(LEGACY_SCHEMA_MIGRATIONS).map(Number),
]);

export interface SqliteBackupBundleLimits {
  maximumBundleBytes: number;
  maximumAttachmentCount: number;
  maximumAttachmentBytes: number;
  maximumTotalAttachmentBytes: number;
  maximumChangedReadRetries: number;
}

export const DEFAULT_SQLITE_BACKUP_BUNDLE_LIMITS = Object.freeze({
  maximumBundleBytes: 2 * 1024 * 1024 * 1024,
  maximumAttachmentCount: 10_000,
  maximumAttachmentBytes: 100 * 1024 * 1024,
  maximumTotalAttachmentBytes: 1024 * 1024 * 1024,
  maximumChangedReadRetries: 2,
}) satisfies Readonly<SqliteBackupBundleLimits>;

export interface SqliteBackupBundleManifest {
  formatVersion: number;
  schemaVersion: number;
  createdAt: number;
  attachmentCount: number;
  totalBytes: number;
}

export interface CreateSqliteBackupBundleOptions {
  selection?: ProjectSelection;
  sourceDatabase: Database.Database;
  destinationPath: string;
  attachmentStore: Pick<ManagedAttachmentStore, "read">;
  limits?: Partial<SqliteBackupBundleLimits>;
  createdAt?: () => number;
}

export interface PrepareSqliteBackupBundleOptions {
  mode?: "merge" | "replace";
  destinationPreferences?: WorkspacePreferences;
  selection?: ProjectSelection;
  bundlePath: string;
  workspace: SqliteBackupPreparationWorkspace;
  limits?: Partial<SqliteBackupBundleLimits>;
}

export interface SqliteBackupPreparationWorkspace {
  restoreId: string;
  attachmentNamespace: string;
  stagingDirectory: string;
  candidateDatabasePath: string;
  candidateDataDirectory: string;
  stagedNamespacePath: string;
  installedNamespaceRelativePath: string;
}

export interface PreparedSqliteBackupBundle {
  restoreId: string;
  attachmentNamespace: string;
  restoreDirectory: string;
  candidateDatabasePath: string;
  candidateDataDirectory: string;
  stagedNamespacePath: string;
  installedNamespaceRelativePath: string;
  manifest: SqliteBackupBundleManifest;
}

export class SqliteBackupBundleValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SqliteBackupBundleValidationError";
  }
}

interface AttachmentMetadataRow {
  id: string;
  note_id: string | null;
  draft_chat_id?: string | null;
  position?: number | null;
  filename: string;
  media_type: string;
  storage_path: string;
  byte_size: number;
  modified_at: number;
  created_at: number;
}

interface BundlePayloadRow {
  attachment_id: string;
  byte_size: number;
  modified_at: number;
  sha256: string;
  content: Buffer;
}

interface ColumnDescription {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

interface IndexDescription {
  name: string;
  unique: number;
  origin: string;
  columns: string[];
}

interface ForeignKeyDescription {
  table: string;
  from: string;
  to: string;
  onUpdate: string;
  onDelete: string;
  match: string;
}

interface SchemaDescriptor {
  objects: string[];
  columns: Record<string, ColumnDescription[]>;
  foreignKeys: Record<string, ForeignKeyDescription[]>;
  indexes: Record<string, IndexDescription[]>;
  definitions: Record<string, string | null>;
  owningTables: Record<string, string>;
  migrationTimestamps: number[];
}

const GENERATED_COMPONENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const ALLOWED_ACCENTS = new Set<string>(ACCENT_FAMILIES);
const SQLITE_MAGIC = Buffer.from("SQLite format 3\0", "binary");

const BUNDLE_SCHEMA_OBJECTS = [
  "_on_track_bundle:table",
  "_on_track_bundle_files:table",
  "sqlite_autoindex__on_track_bundle_files_1:index",
] as const;

const BUNDLE_TABLE_COLUMNS: Readonly<Record<string, ColumnDescription[]>> = {
  _on_track_bundle: [
    { name: "id", type: "INTEGER", notnull: 0, pk: 1 },
    { name: "format_version", type: "INTEGER", notnull: 1, pk: 0 },
    { name: "schema_version", type: "INTEGER", notnull: 1, pk: 0 },
    { name: "created_at", type: "INTEGER", notnull: 1, pk: 0 },
    { name: "attachment_count", type: "INTEGER", notnull: 1, pk: 0 },
    { name: "total_bytes", type: "INTEGER", notnull: 1, pk: 0 },
  ],
  _on_track_bundle_files: [
    { name: "attachment_id", type: "TEXT", notnull: 0, pk: 1 },
    { name: "byte_size", type: "INTEGER", notnull: 1, pk: 0 },
    { name: "modified_at", type: "INTEGER", notnull: 1, pk: 0 },
    { name: "sha256", type: "TEXT", notnull: 1, pk: 0 },
    { name: "content", type: "BLOB", notnull: 1, pk: 0 },
  ],
};

const BUNDLE_FOREIGN_KEYS: Readonly<Record<string, ForeignKeyDescription[]>> = {
  _on_track_bundle: [],
  _on_track_bundle_files: [
    foreignKey("note_attachments", "attachment_id", "id", "CASCADE"),
  ],
};

const BUNDLE_INDEXES: Readonly<Record<string, IndexDescription[]>> = {
  _on_track_bundle: [],
  _on_track_bundle_files: [
    index("sqlite_autoindex__on_track_bundle_files_1", 1, "pk", [
      "attachment_id",
    ]),
  ],
};

const BUNDLE_TABLE_DEFINITIONS: Readonly<Record<string, string>> = {
  _on_track_bundle:
    "CREATE TABLE _on_track_bundle (id INTEGER PRIMARY KEY CHECK (id = 1), format_version INTEGER NOT NULL, schema_version INTEGER NOT NULL, created_at INTEGER NOT NULL CHECK (created_at >= 0), attachment_count INTEGER NOT NULL CHECK (attachment_count >= 0), total_bytes INTEGER NOT NULL CHECK (total_bytes >= 0))",
  _on_track_bundle_files:
    "CREATE TABLE _on_track_bundle_files (attachment_id TEXT PRIMARY KEY REFERENCES note_attachments(id) ON DELETE CASCADE, byte_size INTEGER NOT NULL CHECK (byte_size >= 0), modified_at INTEGER NOT NULL CHECK (modified_at >= 0), sha256 TEXT NOT NULL CHECK (length(sha256) = 64), content BLOB NOT NULL, CHECK (length(content) = byte_size))",
};

export async function createSqliteBackupBundle(
  options: CreateSqliteBackupBundleOptions,
): Promise<SqliteBackupBundleManifest> {
  const limits = resolveLimits(options.limits);
  const createdAt = (options.createdAt ?? Date.now)();
  requireNonnegativeSafeInteger(createdAt, "bundle creation time");
  requireAbsolutePath(options.destinationPath, "bundle destination");
  if (directoryEntryExists(options.destinationPath)) {
    throw new Error("The backup bundle destination already exists.");
  }
  assertPrivateDestinationDirectory(dirname(options.destinationPath));

  let bundle: Database.Database | undefined;
  try {
    await options.sourceDatabase.backup(options.destinationPath);
    chmodSync(options.destinationPath, 0o600);
    bundle = new Database(options.destinationPath);
    bundle.pragma("trusted_schema = OFF");
    bundle.pragma("foreign_keys = ON");
    bundle.pragma("journal_mode = DELETE");
    // Check the snapshot before a DELETE can invoke an imported trigger.
    validateExactSchema(bundle, trustedActiveSchemaDescriptor());
    validateSubthreadData(bundle);
    if (!options.selection || options.selection === "all") {
      writePreferences(bundle, {
        ...readPreferences(bundle),
        initialized: true,
      });
      writeAttachmentRestriction(bundle, true);
    } else bundle.prepare("DELETE FROM workspace_preferences").run();
    pruneProjects(bundle, options.selection ?? "all");
    bundle.exec("VACUUM");
    validateApplicationDatabase(
      bundle,
      limits,
      SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
    );

    const attachments = bundle
      .prepare(
        `SELECT * FROM note_attachments
         ORDER BY id`,
      )
      .all() as AttachmentMetadataRow[];
    if (attachments.length > limits.maximumAttachmentCount) {
      throw validationError("The attachment count exceeds the bundle limit.");
    }

    bundle.exec(`
      CREATE TABLE _on_track_bundle (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        format_version INTEGER NOT NULL,
        schema_version INTEGER NOT NULL,
        created_at INTEGER NOT NULL CHECK (created_at >= 0),
        attachment_count INTEGER NOT NULL CHECK (attachment_count >= 0),
        total_bytes INTEGER NOT NULL CHECK (total_bytes >= 0)
      );
      CREATE TABLE _on_track_bundle_files (
        attachment_id TEXT PRIMARY KEY
          REFERENCES note_attachments(id) ON DELETE CASCADE,
        byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
        modified_at INTEGER NOT NULL CHECK (modified_at >= 0),
        sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
        content BLOB NOT NULL,
        CHECK (length(content) = byte_size)
      );
    `);

    let totalBytes = 0;
    const insertPayload = bundle.prepare(
      `INSERT INTO _on_track_bundle_files
       (attachment_id, byte_size, modified_at, sha256, content)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const updateMetadata = bundle.prepare(
      `UPDATE note_attachments
       SET byte_size = ?, modified_at = ?
       WHERE id = ?`,
    );
    const insertPayloads = bundle.transaction(() => {
      for (const attachment of attachments) {
        validateAttachmentMetadata(attachment, limits);
        const read = readManagedAttachmentWithRetries(
          options.attachmentStore,
          attachment.storage_path,
          limits.maximumChangedReadRetries,
        );
        validateAttachmentRead(read, limits);
        totalBytes = safeTotal(
          totalBytes,
          read.byteSize,
          limits.maximumTotalAttachmentBytes,
        );
        insertPayload.run(
          attachment.id,
          read.byteSize,
          read.modifiedAt,
          sha256(read.content),
          read.content,
        );
        updateMetadata.run(read.byteSize, read.modifiedAt, attachment.id);
      }
    });
    insertPayloads();

    bundle
      .prepare(
        `INSERT INTO _on_track_bundle
         (id, format_version, schema_version, created_at,
          attachment_count, total_bytes)
         VALUES (1, ?, ?, ?, ?, ?)`,
      )
      .run(
        SQL_ON_TRACK_BACKUP_FORMAT_VERSION,
        SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
        createdAt,
        attachments.length,
        totalBytes,
      );
    bundle.pragma(`application_id = ${SQL_ON_TRACK_BACKUP_APPLICATION_ID}`);
    bundle.close();
    bundle = undefined;

    const manifest = validateSqliteBackupBundle(
      options.destinationPath,
      limits,
    );
    return manifest;
  } catch (error) {
    if (bundle?.open) bundle.close();
    removeDatabaseFiles(options.destinationPath);
    throw error;
  }
}

export function validateSqliteBackupBundle(
  bundlePath: string,
  limitOverrides?: Partial<SqliteBackupBundleLimits>,
): SqliteBackupBundleManifest {
  const limits = resolveLimits(limitOverrides);
  validateSqliteFileEnvelope(bundlePath, limits.maximumBundleBytes);

  const database = openReadOnlyDatabase(bundlePath);
  try {
    const applicationId = database.pragma("application_id", {
      simple: true,
    });
    if (applicationId !== SQL_ON_TRACK_BACKUP_APPLICATION_ID) {
      throw validationError(
        "This is not a supported versioned threadstr backup bundle.",
      );
    }
    validateIntegrity(database);
    const schemaVersion = requireSupportedSchemaVersion(
      database,
      "_on_track_bundle",
    );
    validateExactSchema(database, bundleSchemaDescriptor(schemaVersion));
    validateSchemaVersion(database, schemaVersion);
    validateApplicationData(database, limits, schemaVersion);

    const rows = database
      .prepare(
        `SELECT format_version, schema_version, created_at,
                attachment_count, total_bytes
         FROM _on_track_bundle
         WHERE id = 1`,
      )
      .all() as Array<{
      format_version: number;
      schema_version: number;
      created_at: number;
      attachment_count: number;
      total_bytes: number;
    }>;
    const manifestRowCount = database
      .prepare("SELECT count(*) FROM _on_track_bundle")
      .pluck()
      .get() as number;
    if (rows.length !== 1 || manifestRowCount !== 1) {
      throw validationError(
        "The backup manifest must contain exactly one row.",
      );
    }
    const row = rows[0];
    if (
      row.format_version !== SQL_ON_TRACK_BACKUP_FORMAT_VERSION ||
      row.schema_version !== schemaVersion
    ) {
      throw validationError("The backup bundle version is unsupported.");
    }
    requireNonnegativeSafeInteger(row.created_at, "bundle creation time");
    requireNonnegativeSafeInteger(row.attachment_count, "attachment count");
    requireNonnegativeSafeInteger(row.total_bytes, "total attachment bytes");
    if (row.attachment_count > limits.maximumAttachmentCount) {
      throw validationError("The attachment count exceeds the bundle limit.");
    }
    if (row.total_bytes > limits.maximumTotalAttachmentBytes) {
      throw validationError(
        "The total attachment bytes exceed the bundle limit.",
      );
    }

    const metadataCount = database
      .prepare("SELECT count(*) FROM note_attachments")
      .pluck()
      .get() as number;
    const payloadCount = database
      .prepare("SELECT count(*) FROM _on_track_bundle_files")
      .pluck()
      .get() as number;
    requireNonnegativeSafeInteger(metadataCount, "attachment row count");
    requireNonnegativeSafeInteger(payloadCount, "attachment payload count");
    if (
      metadataCount !== row.attachment_count ||
      payloadCount !== row.attachment_count ||
      metadataCount > limits.maximumAttachmentCount
    ) {
      throw validationError(
        "The attachment count does not match the manifest.",
      );
    }

    const metadata = database
      .prepare(
        `SELECT * FROM note_attachments
         ORDER BY id`,
      )
      .all() as AttachmentMetadataRow[];
    const payloadSizes = database
      .prepare(
        `SELECT attachment_id, byte_size, modified_at, sha256,
                length(content) AS content_length
         FROM _on_track_bundle_files
         ORDER BY attachment_id`,
      )
      .all() as Array<
      Omit<BundlePayloadRow, "content"> & { content_length: number }
    >;
    if (
      metadata.length !== metadataCount ||
      payloadSizes.length !== payloadCount
    ) {
      throw validationError(
        "The attachment count does not match the manifest.",
      );
    }

    let actualTotal = 0;
    for (let index = 0; index < metadata.length; index += 1) {
      const attachment = metadata[index];
      const payload = payloadSizes[index];
      validateAttachmentMetadata(attachment, limits);
      if (payload.attachment_id !== attachment.id) {
        throw validationError(
          "Backup payload IDs do not exactly match attachment metadata.",
        );
      }
      requireNonnegativeSafeInteger(payload.byte_size, "attachment byte size");
      requireNonnegativeSafeInteger(
        payload.modified_at,
        "attachment modification time",
      );
      if (
        payload.byte_size > limits.maximumAttachmentBytes ||
        payload.content_length !== payload.byte_size ||
        attachment.byte_size !== payload.byte_size ||
        attachment.modified_at !== payload.modified_at
      ) {
        throw validationError(
          "An attachment payload size or metadata is invalid.",
        );
      }
      actualTotal = safeTotal(
        actualTotal,
        payload.byte_size,
        limits.maximumTotalAttachmentBytes,
      );
    }
    if (actualTotal !== row.total_bytes) {
      throw validationError(
        "The total attachment bytes do not match the manifest.",
      );
    }

    const payloadStatement = database.prepare(
      `SELECT attachment_id, byte_size, modified_at, sha256, content
       FROM _on_track_bundle_files
       ORDER BY attachment_id`,
    );
    let payloadIndex = 0;
    for (const payload of payloadStatement.iterate() as Iterable<BundlePayloadRow>) {
      const metadataRow = metadata[payloadIndex];
      if (
        !Buffer.isBuffer(payload.content) ||
        payload.content.length !== payload.byte_size ||
        sha256(payload.content) !== payload.sha256.toLowerCase()
      ) {
        throw validationError(
          `The SHA-256 value for attachment ${metadataRow.id} is invalid.`,
        );
      }
      payloadIndex += 1;
    }

    return {
      formatVersion: row.format_version,
      schemaVersion: row.schema_version,
      createdAt: row.created_at,
      attachmentCount: row.attachment_count,
      totalBytes: row.total_bytes,
    };
  } catch (error) {
    throw asValidationError(error);
  } finally {
    database.close();
  }
}

export function prepareSqliteBackupBundle(
  options: PrepareSqliteBackupBundleOptions,
): PreparedSqliteBackupBundle {
  const limits = resolveLimits(options.limits);
  const workspace = validatePreparationWorkspace(options.workspace);
  const restoreId = workspace.restoreId;
  const restoreDirectory = workspace.stagingDirectory;
  const candidateDatabasePath = workspace.candidateDatabasePath;
  const attachmentNamespace = workspace.attachmentNamespace;

  let candidate: Database.Database | undefined;
  try {
    validateSqliteBackupBundle(options.bundlePath, limits);
    copyFileSync(
      options.bundlePath,
      candidateDatabasePath,
      constants.COPYFILE_EXCL,
    );
    chmodSync(candidateDatabasePath, 0o600);
    const copiedManifest = validateSqliteBackupBundle(
      candidateDatabasePath,
      limits,
    );
    candidate = new Database(candidateDatabasePath);
    candidate.pragma("trusted_schema = OFF");
    candidate.pragma("foreign_keys = ON");
    candidate.pragma("journal_mode = DELETE");
    const sourcePreferences =
      copiedManifest.schemaVersion >= 8
        ? readPreferences(candidate, copiedManifest.schemaVersion)
        : undefined;
    pruneProjects(
      candidate,
      options.selection ?? "all",
      copiedManifest.schemaVersion,
    );
    const retained = candidate
      .prepare(
        "SELECT count(*) AS attachmentCount, coalesce(sum(byte_size), 0) AS totalBytes FROM _on_track_bundle_files",
      )
      .get() as { attachmentCount: number; totalBytes: number };
    candidate
      .prepare(
        "UPDATE _on_track_bundle SET attachment_count = ?, total_bytes = ? WHERE id = 1",
      )
      .run(retained.attachmentCount, retained.totalBytes);
    const store = new ManagedAttachmentStore(workspace.candidateDataDirectory, {
      namespaceFactory: () => attachmentNamespace,
      maximumReadableBytes: limits.maximumAttachmentBytes,
    });

    const attachmentStatement = candidate.prepare(
      `SELECT a.id, a.filename, f.byte_size, f.modified_at, f.content
       FROM note_attachments AS a
       JOIN _on_track_bundle_files AS f ON f.attachment_id = a.id
       ORDER BY a.id`,
    );
    type RestoredAttachmentRow = {
      id: string;
      filename: string;
      byte_size: number;
      modified_at: number;
      content: Buffer;
    };
    const update = candidate.prepare(
      `UPDATE note_attachments
       SET storage_path = ?, byte_size = ?, modified_at = ?
       WHERE id = ?`,
    );
    const restoredMetadata: Array<{
      id: string;
      storagePath: string;
      byteSize: number;
      modifiedAt: number;
    }> = [];
    for (const attachment of attachmentStatement.iterate() as Iterable<RestoredAttachmentRow>) {
      const created = store.create({
        attachmentId: attachment.id,
        filename: attachment.filename,
        content: attachment.content,
      });
      const absolutePath = store.resolveAvailablePath(created.storagePath);
      const modifiedAt = new Date(attachment.modified_at);
      utimesSync(absolutePath, modifiedAt, modifiedAt);
      const observed = store.observe(created.storagePath);
      if (
        observed.status !== "available" ||
        observed.byteSize === undefined ||
        observed.modifiedAt === undefined
      ) {
        throw validationError("A restored attachment became unavailable.");
      }
      restoredMetadata.push({
        id: attachment.id,
        storagePath: created.storagePath,
        byteSize: observed.byteSize,
        modifiedAt: observed.modifiedAt,
      });
    }
    const rewriteMetadata = candidate.transaction(() => {
      for (const restored of restoredMetadata) {
        update.run(
          restored.storagePath,
          restored.byteSize,
          restored.modifiedAt,
          restored.id,
        );
      }
    });
    rewriteMetadata();

    candidate.exec(`
      DROP TABLE _on_track_bundle_files;
      DROP TABLE _on_track_bundle;
    `);
    candidate.pragma("application_id = 0");
    if (copiedManifest.schemaVersion !== SQL_ON_TRACK_BACKUP_SCHEMA_VERSION) {
      applyBundledMigrations(candidate);
    }
    if (options.mode !== "merge") renewRestoredDraftRevisions(candidate);
    writePreferences(candidate, {
      ...(sourcePreferences?.initialized
        ? sourcePreferences
        : (options.destinationPreferences ?? DEFAULT_PREFERENCES)),
      initialized: true,
    });
    // Never carry a relaxation from a backup into the destination.
    writeAttachmentRestriction(candidate, true);
    candidate.exec("VACUUM");
    candidate.close();
    candidate = undefined;
    validatePreparedSqliteBackupDatabase(candidateDatabasePath);
    validatePreparedSqliteBackupRestore(
      candidateDatabasePath,
      workspace.candidateDataDirectory,
      workspace.installedNamespaceRelativePath,
    );

    return {
      restoreId,
      attachmentNamespace,
      restoreDirectory,
      candidateDatabasePath,
      candidateDataDirectory: workspace.candidateDataDirectory,
      stagedNamespacePath: workspace.stagedNamespacePath,
      installedNamespaceRelativePath: workspace.installedNamespaceRelativePath,
      manifest: { ...copiedManifest, ...retained },
    };
  } catch (error) {
    if (candidate?.open) candidate.close();
    chmodSync(restoreDirectory, 0o700);
    rmSync(restoreDirectory, { recursive: true, force: true });
    throw error;
  }
}

function renewRestoredDraftRevisions(database: Database.Database): void {
  // Even an untouched conversation may have a browser tab holding revision null.
  const renew = database.prepare(`INSERT INTO conversation_drafts
    (chat_id,revision,body,sender,timestamp,sender_open,timestamp_open)
    VALUES(?,?,'','','',0,0)
    ON CONFLICT(chat_id) DO UPDATE SET revision=excluded.revision`);
  const chats = database
    .prepare("SELECT id FROM chats")
    .pluck()
    .all() as string[];
  database.transaction(() => {
    for (const chatId of chats) renew.run(chatId, randomUUID());
  })();
}

function pruneProjects(
  database: Database.Database,
  input: ProjectSelection,
  schemaVersion = SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
): void {
  const selection = projectSelectionSchema.parse(input);
  if (selection === "all") return;
  const ids = database
    .prepare(
      `SELECT id FROM chats ${schemaVersion >= 10 ? "WHERE project_id IS NULL" : ""} ORDER BY id`,
    )
    .pluck()
    .all() as string[];
  const existing = new Set(ids);
  if (selection.some((id) => !existing.has(id)))
    throw validationError("A selected project no longer exists.");
  const selected = new Set(selection);
  const remove = database.prepare("DELETE FROM chats WHERE id = ?");
  database.transaction(() => {
    for (const id of ids) if (!selected.has(id)) remove.run(id);
  })();
}

/** The caller must validate the complete bundle before reading its catalog. */
export function readBackupProjects(
  bundlePath: string,
  schemaVersion: number,
): BackupProject[] {
  const database = openReadOnlyDatabase(bundlePath);
  const family =
    schemaVersion >= 10
      ? "IN (SELECT id FROM chats WHERE id = c.id OR project_id = c.id)"
      : "= c.id";
  const draftFiles =
    schemaVersion >= 15
      ? `+ (SELECT count(*) FROM note_attachments WHERE draft_chat_id ${family})`
      : "";
  try {
    return database
      .prepare(
        `SELECT c.id, c.title, c.created_at AS createdAt,
      ${schemaVersion >= 4 ? "c.pinned_at" : "NULL"} AS pinnedAt,
      ${schemaVersion >= 7 ? "c.archived_at" : "NULL"} AS archivedAt,
      (SELECT count(*) FROM notes n WHERE n.chat_id ${family}) AS messageCount,
      (SELECT count(*) FROM note_attachments a JOIN notes n ON a.note_id = n.id WHERE n.chat_id ${family}) ${draftFiles} AS attachmentCount
      FROM chats c ${schemaVersion >= 10 ? "WHERE c.project_id IS NULL" : ""} ORDER BY c.title, c.id`,
      )
      .all() as BackupProject[];
  } finally {
    database.close();
  }
}

export function validatePreparedSqliteBackupDatabase(
  databasePath: string,
): void {
  validateRestoredDatabaseFile(databasePath, "prepared");
}

function validateRestoredDatabaseFile(
  databasePath: string,
  state: "prepared" | "committed",
): void {
  validateSqliteFileEnvelope(
    databasePath,
    DEFAULT_SQLITE_BACKUP_BUNDLE_LIMITS.maximumBundleBytes,
  );
  const database = openReadOnlyDatabase(databasePath);
  try {
    if (database.pragma("application_id", { simple: true }) !== 0) {
      throw validationError("A prepared database retains the bundle identity.");
    }
    // Recovery runs before openDatabase can upgrade a restore committed by an older release.
    const version =
      state === "committed"
        ? requireSupportedSchemaVersion(database, "app_metadata")
        : SQL_ON_TRACK_BACKUP_SCHEMA_VERSION;
    validateApplicationDatabase(
      database,
      DEFAULT_SQLITE_BACKUP_BUNDLE_LIMITS,
      version,
    );
  } catch (error) {
    throw asValidationError(error);
  } finally {
    database.close();
  }
}

export function validatePreparedSqliteBackupRestore(
  databasePath: string,
  dataDirectory: string,
  installedNamespaceRelativePath: string,
): void {
  validatePreparedSqliteBackupDatabase(databasePath);
  requireAbsolutePath(dataDirectory, "prepared attachment data directory");
  if (
    !/^attachments\/v1\/restore-[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(
      installedNamespaceRelativePath,
    )
  ) {
    throw validationError("The prepared attachment namespace is invalid.");
  }

  const store = new ManagedAttachmentStore(dataDirectory);
  const database = openReadOnlyDatabase(databasePath);
  try {
    const rows = database
      .prepare(
        `SELECT storage_path, byte_size, modified_at
         FROM note_attachments
         ORDER BY storage_path`,
      )
      .all() as Array<{
      storage_path: string;
      byte_size: number;
      modified_at: number;
    }>;
    const expectedPaths: string[] = [];
    for (const row of rows) {
      if (!row.storage_path.startsWith(`${installedNamespaceRelativePath}/`)) {
        throw validationError(
          "The prepared attachment inventory uses an unexpected namespace.",
        );
      }
      const observed = store.observe(row.storage_path);
      if (
        observed.status !== "available" ||
        observed.byteSize !== row.byte_size ||
        observed.modifiedAt !== row.modified_at
      ) {
        throw validationError(
          "The prepared attachment inventory does not match its metadata.",
        );
      }
      expectedPaths.push(store.resolveAvailablePath(row.storage_path));
    }

    const namespacePath = join(
      dataDirectory,
      ...installedNamespaceRelativePath.split("/"),
    );
    const actualPaths = listManagedNamespaceFiles(namespacePath);
    if (
      JSON.stringify(actualPaths.sort()) !==
      JSON.stringify(expectedPaths.sort())
    ) {
      throw validationError(
        "The prepared attachment inventory contains missing or extra files.",
      );
    }
  } catch (error) {
    throw asValidationError(error);
  } finally {
    database.close();
  }
}

export function validateRecoverableSqliteBackupDatabase(
  databasePath: string,
  dataDirectory: string,
): void {
  validateRestoredDatabaseFile(databasePath, "committed");
  requireAbsolutePath(dataDirectory, "managed attachment data directory");
  const store = new ManagedAttachmentStore(dataDirectory);
  const database = openReadOnlyDatabase(databasePath);
  try {
    const storagePaths = database
      .prepare(
        "SELECT storage_path FROM note_attachments ORDER BY storage_path",
      )
      .pluck()
      .all() as string[];
    for (const storagePath of storagePaths) {
      const observation = store.observe(storagePath);
      if (observation.status === "unsafe") {
        throw validationError(
          "The committed database contains an unsafe attachment path.",
        );
      }
    }
  } catch (error) {
    throw asValidationError(error);
  } finally {
    database.close();
  }
}

function validateApplicationDatabase(
  database: Database.Database,
  limits: SqliteBackupBundleLimits,
  schemaVersion: number,
): void {
  validateIntegrity(database);
  validateExactSchema(database, trustedApplicationSchema(schemaVersion));
  validateSchemaVersion(database, schemaVersion);
  validateApplicationData(database, limits, schemaVersion);
}

function validateApplicationData(
  database: Database.Database,
  limits: SqliteBackupBundleLimits,
  schemaVersion: number,
): void {
  if (schemaVersion >= 8) {
    const rows = database
      .prepare("SELECT id FROM workspace_preferences")
      .all() as { id: unknown }[];
    if (rows.length > 1 || rows.some((row) => row.id !== 1))
      throw validationError("Workspace preferences are invalid.");
    try {
      readPreferences(database, schemaVersion);
    } catch {
      throw validationError("Workspace preferences are invalid.");
    }
  }
  const chats = database
    .prepare(
      `SELECT id, title, accent, created_at, updated_at${schemaVersion >= 4 ? ", pinned_at" : ""}${schemaVersion >= 5 ? ", collapse_long_messages" : ""}${schemaVersion >= 7 ? ", archived_at" : ""}${schemaVersion >= 12 ? ", manual_alert" : ""}${schemaVersion >= 13 ? ", accent_style" : ""}${schemaVersion >= 19 ? ", accent_neutral" : ""}
       FROM chats`,
    )
    .all() as Array<{
    id: unknown;
    title: unknown;
    accent: unknown;
    accent_style?: unknown;
    accent_neutral?: unknown;
    created_at: unknown;
    updated_at: unknown;
    pinned_at?: unknown;
    manual_alert?: unknown;
    archived_at?: unknown;
    collapse_long_messages?: unknown;
  }>;
  for (const chat of chats) {
    if (
      typeof chat.id !== "string" ||
      !GENERATED_COMPONENT.test(chat.id) ||
      typeof chat.title !== "string" ||
      chat.title !== chat.title.trim() ||
      chat.title.length < 1 ||
      chat.title.length > 80 ||
      typeof chat.accent !== "string" ||
      !ALLOWED_ACCENTS.has(chat.accent)
    ) {
      throw validationError("Project metadata is invalid.");
    }
    if (
      schemaVersion >= 13 &&
      chat.accent_style !== "plain" &&
      chat.accent_style !== "gradient"
    )
      throw validationError("Project accent style is invalid.");
    if (
      schemaVersion >= 19 &&
      chat.accent_neutral !== "none" &&
      (chat.accent !== "slate" ||
        chat.accent_style !== "plain" ||
        !isNeutralAccent(chat.accent_neutral))
    ) {
      throw validationError("Project neutral accent is invalid.");
    }
    requireNonnegativeSafeInteger(chat.created_at, "project creation time");
    requireNonnegativeSafeInteger(chat.updated_at, "project update time");
    if (
      schemaVersion >= 12 &&
      chat.manual_alert !== 0 &&
      chat.manual_alert !== 1
    )
      throw validationError("Project manual alert is invalid.");
    if (schemaVersion >= 4 && chat.pinned_at !== null) {
      requireNonnegativeSafeInteger(chat.pinned_at, "project pin time");
    }
    if (schemaVersion >= 7 && chat.archived_at !== null) {
      requireNonnegativeSafeInteger(chat.archived_at, "project archive time");
      if (chat.pinned_at !== null)
        throw validationError("An archived project cannot be pinned.");
    }
    if (
      schemaVersion >= 5 &&
      chat.collapse_long_messages !== 0 &&
      chat.collapse_long_messages !== 1
    ) {
      throw validationError("Project message collapse preference is invalid.");
    }
  }

  const notes = database
    .prepare(
      `SELECT id, chat_id, body, created_at${schemaVersion >= 6 ? ", sender" : ""}${schemaVersion >= 16 ? ", task_status" : ""}
       FROM notes`,
    )
    .all() as Array<{
    id: unknown;
    chat_id: unknown;
    body: unknown;
    created_at: unknown;
    sender?: unknown;
    task_status?: unknown;
  }>;
  const noteIdsWithAttachments = new Set(
    database
      .prepare("SELECT DISTINCT note_id FROM note_attachments")
      .pluck()
      .all() as string[],
  );
  for (const note of notes) {
    if (
      typeof note.id !== "string" ||
      !GENERATED_COMPONENT.test(note.id) ||
      typeof note.chat_id !== "string" ||
      !GENERATED_COMPONENT.test(note.chat_id) ||
      typeof note.body !== "string"
    ) {
      throw validationError("Message metadata is invalid.");
    }
    if (
      note.body !== note.body.trim() ||
      note.body.length > 10_000 ||
      (note.body.length === 0 && !noteIdsWithAttachments.has(note.id))
    ) {
      throw validationError("Message metadata is invalid.");
    }
    if (
      schemaVersion >= 6 &&
      note.sender !== null &&
      (typeof note.sender !== "string" ||
        note.sender !== note.sender.trim() ||
        Array.from(note.sender).length < 1 ||
        Array.from(note.sender).length > 80)
    ) {
      throw validationError("Message sender metadata is invalid.");
    }
    requireNonnegativeSafeInteger(note.created_at, "message creation time");
    if (
      schemaVersion >= 16 &&
      note.task_status !== null &&
      !TASK_STATUSES.some((status) => status === note.task_status)
    ) {
      throw validationError("Message task status is invalid.");
    }
  }

  const attachments = database
    .prepare(`SELECT * FROM note_attachments`)
    .all() as AttachmentMetadataRow[];
  for (const attachment of attachments) {
    validateAttachmentMetadata(attachment, limits);
  }
  const overfullNote = database
    .prepare(
      `SELECT note_id
       FROM note_attachments
       WHERE note_id IS NOT NULL
       GROUP BY note_id
       HAVING count(*) > ?
       LIMIT 1`,
    )
    .pluck()
    .get(MAX_ATTACHMENTS_PER_MESSAGE);
  if (overfullNote !== undefined) {
    throw validationError(
      "A message exceeds the attachments per message limit.",
    );
  }
  if (schemaVersion >= 10) validateSubthreadData(database);
  if (schemaVersion >= 11) {
    const origins = database
      .prepare(
        "SELECT source_note_created_at, source_note_position_id FROM subthread_origins",
      )
      .all() as Array<{
      source_note_created_at: unknown;
      source_note_position_id: unknown;
    }>;
    for (const origin of origins) {
      if (origin.source_note_created_at !== null) {
        requireNonnegativeSafeInteger(
          origin.source_note_created_at,
          "subthread source time",
        );
        if (
          typeof origin.source_note_position_id !== "string" ||
          origin.source_note_position_id.length === 0 ||
          origin.source_note_position_id.length > 200
        )
          throw validationError("Subthread history anchor is invalid.");
      } else if (origin.source_note_position_id !== null) {
        throw validationError("Subthread history anchor is invalid.");
      }
    }
  }
  if (schemaVersion >= 9) validateProjectLabelData(database);
  else validateLabelData(database);
  if (schemaVersion >= 14) validateMessageLabelSnapshots(database);
  if (schemaVersion >= 15) validateConversationDrafts(database);
  if (
    schemaVersion >= 16 &&
    database
      .prepare("SELECT 1 FROM note_labels WHERE label='todo' LIMIT 1")
      .get()
  ) {
    throw validationError("A task status is stored as a message label.");
  }
}

function validateConversationDrafts(database: Database.Database): void {
  const rows = database
    .prepare("SELECT * FROM conversation_drafts")
    .iterate() as Iterable<{
    body: unknown;
    sender: unknown;
    timestamp: unknown;
    revision: unknown;
    sender_open: unknown;
    timestamp_open: unknown;
  }>;
  for (const row of rows) {
    if (
      (row.sender_open !== 1 && row.sender_open !== 0) ||
      (row.timestamp_open !== 1 && row.timestamp_open !== 0) ||
      !sendDraftSchema.shape.revision.safeParse(row.revision).success ||
      !draftFieldsSchema.safeParse({
        body: row.body,
        sender: row.sender,
        timestamp: row.timestamp,
        senderOpen: row.sender_open === 1,
        timestampOpen: row.timestamp_open === 1,
      }).success
    )
      throw validationError("Conversation draft metadata is invalid.");
  }
  if (
    database
      .prepare(
        `SELECT revision FROM conversation_drafts GROUP BY revision HAVING count(*) > 1
      UNION ALL SELECT revision FROM conversation_drafts JOIN notes ON notes.id=revision LIMIT 1`,
      )
      .get()
  )
    throw validationError("Conversation draft revision is invalid.");
  // Within a draft, bounding and de-duplicating positions also caps the count.
  if (
    database
      .prepare(
        `SELECT 1 FROM note_attachments WHERE draft_chat_id IS NOT NULL
      GROUP BY draft_chat_id, position HAVING count(*) > 1 LIMIT 1`,
      )
      .get()
  )
    throw validationError("Draft attachment ordering is invalid.");
}

function validateMessageLabelSnapshots(database: Database.Database): void {
  const rows = database
    .prepare(
      `
    SELECT s.label, s.name, s.symbol, s.position, p.id AS collision
    FROM note_label_snapshots s JOIN notes n ON n.id=s.note_id
    LEFT JOIN project_labels p ON p.chat_id=n.chat_id AND p.id=s.label
  `,
    )
    .iterate() as Iterable<{
    label: string;
    name: string;
    symbol: string | null;
    position: number;
    collision: string | null;
  }>;
  for (const row of rows) {
    const result = projectLabelInputSchema.safeParse({
      id: row.label,
      name: row.name,
      symbol: row.symbol,
      enabled: false,
    });
    if (
      !result.success ||
      row.collision !== null ||
      isBuiltinLabel(row.label) ||
      row.name !== result.data.name ||
      !Number.isSafeInteger(row.position) ||
      row.position < 0
    )
      throw validationError("Message label metadata is invalid.");
  }
}

/** Foreign keys establish existence; these checks establish project ownership. */
function validateSubthreadData(database: Database.Database): void {
  const invalidRoot = database
    .prepare(
      `
    SELECT c.id FROM chats c LEFT JOIN chats root ON root.id = c.project_id
    WHERE c.project_id IS NOT NULL AND (
      c.project_id = c.id OR root.id IS NULL OR root.project_id IS NOT NULL
    ) LIMIT 1
  `,
    )
    .get();
  const invalidOrigin = database
    .prepare(
      `
    SELECT o.chat_id FROM subthread_origins o
    LEFT JOIN chats child ON child.id = o.chat_id
    LEFT JOIN chats source ON source.id = o.source_chat_id
    LEFT JOIN notes note ON note.id = o.source_note_id
    WHERE child.project_id IS NULL
      OR (o.source_chat_id IS NOT NULL AND (
        source.id IS NULL OR COALESCE(source.project_id, source.id) != child.project_id
      ))
      OR (o.source_note_id IS NOT NULL AND (
        o.source_chat_id IS NULL OR note.id IS NULL OR note.chat_id != o.source_chat_id
      ))
    LIMIT 1
  `,
    )
    .get();
  if (invalidRoot || invalidOrigin)
    throw validationError("Subthread project or origin metadata is invalid.");
}

function validateProjectLabelData(database: Database.Database): void {
  const projects = database
    .prepare("SELECT id, label_configuration_revision FROM chats")
    .all() as { id: string; label_configuration_revision: unknown }[];
  const statement = database.prepare(
    "SELECT * FROM project_labels WHERE chat_id=? ORDER BY position",
  );
  for (const project of projects) {
    requireNonnegativeSafeInteger(
      project.label_configuration_revision,
      "label configuration revision",
    );
    const rows = statement.all(project.id) as ProjectLabelRow[];
    const valid = labelConfigurationSchema.safeParse({
      revision: 0,
      labels: rows.map((row) => ({
        id: row.id,
        name: row.name,
        symbol: row.symbol,
        enabled: row.enabled === 1,
      })),
    });
    if (
      !valid.success ||
      rows.some(
        (row, i) =>
          row.position !== i ||
          ![0, 1].includes(row.enabled) ||
          ![0, 1].includes(row.builtin) ||
          Boolean(row.builtin) !== isBuiltinLabel(row.id) ||
          row.name !== valid.data.labels[i]!.name ||
          row.name_key !== labelNameKey(row.name),
      )
    )
      throw validationError("Project label metadata is invalid.");
  }
}

function validateLabelData(database: Database.Database): void {
  const configurable = new Set<string>(CONFIGURABLE_LABELS);
  const labels = new Set<string>(LABELS);
  const enabledRows = database
    .prepare("SELECT chat_id, label FROM chat_enabled_labels")
    .all() as Array<{ chat_id: unknown; label: unknown }>;
  for (const row of enabledRows) {
    if (
      typeof row.chat_id !== "string" ||
      !GENERATED_COMPONENT.test(row.chat_id) ||
      typeof row.label !== "string" ||
      !configurable.has(row.label)
    ) {
      throw validationError("Project label metadata is invalid.");
    }
  }
  const noteRows = database
    .prepare("SELECT note_id, label FROM note_labels")
    .all() as Array<{ note_id: unknown; label: unknown }>;
  for (const row of noteRows) {
    if (
      typeof row.note_id !== "string" ||
      !GENERATED_COMPONENT.test(row.note_id) ||
      typeof row.label !== "string" ||
      !labels.has(row.label)
    ) {
      throw validationError("Message label metadata is invalid.");
    }
  }
}

function validateSchemaVersion(
  database: Database.Database,
  expectedSchemaVersion: number,
): void {
  const rows = database
    .prepare("SELECT id, schema_version FROM app_metadata")
    .all() as Array<{ id: number; schema_version: number }>;
  if (
    rows.length !== 1 ||
    rows[0].id !== 1 ||
    rows[0].schema_version !== expectedSchemaVersion
  ) {
    throw validationError("The database schema version is unsupported.");
  }
}

function validateIntegrity(database: Database.Database): void {
  const integrityRows = database.pragma("integrity_check") as Array<{
    integrity_check: string;
  }>;
  if (integrityRows.length !== 1 || integrityRows[0].integrity_check !== "ok") {
    throw validationError("The SQLite integrity check failed.");
  }
  if ((database.pragma("foreign_key_check") as unknown[]).length !== 0) {
    throw validationError("The SQLite foreign-key check failed.");
  }
}

let trustedActiveSchema: SchemaDescriptor | undefined;
const trustedLegacySchemas = new Map<number, SchemaDescriptor>();

function trustedActiveSchemaDescriptor(): SchemaDescriptor {
  if (trustedActiveSchema) return trustedActiveSchema;
  const database = new Database(":memory:");
  try {
    database.pragma("foreign_keys = ON");
    applyBundledMigrations(database);
    trustedActiveSchema = describeSchema(database);
    return trustedActiveSchema;
  } finally {
    database.close();
  }
}

function trustedLegacySchemaDescriptor(
  schemaVersion: number,
): SchemaDescriptor {
  const cached = trustedLegacySchemas.get(schemaVersion);
  if (cached) return cached;
  const legacy = LEGACY_SCHEMA_MIGRATIONS[schemaVersion];
  if (!legacy) {
    throw validationError("The backup bundle version is unsupported.");
  }
  const database = new Database(":memory:");
  try {
    database.pragma("foreign_keys = ON");
    database.exec(`
      CREATE TABLE IF NOT EXISTS __drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash TEXT NOT NULL,
        created_at numeric
      );
    `);
    const migrations = readMigrationFiles({
      migrationsFolder: resolve(process.cwd(), "drizzle"),
    }).filter((migration) => migration.folderMillis <= legacy.migrationAt);
    if (
      migrations.length !== legacy.migrationCount ||
      migrations.at(-1)?.folderMillis !== legacy.migrationAt
    ) {
      throw validationError(
        `The trusted schema-${schemaVersion} migration set is missing.`,
      );
    }
    const insertMigration = database.prepare(
      `INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)`,
    );
    const applyLegacyMigrations = database.transaction(() => {
      for (const migration of migrations) {
        for (const statement of migration.sql) database.exec(statement);
        insertMigration.run(migration.hash, migration.folderMillis);
      }
    });
    applyLegacyMigrations();
    const descriptor = describeSchema(database);
    trustedLegacySchemas.set(schemaVersion, descriptor);
    return descriptor;
  } finally {
    database.close();
  }
}

function trustedApplicationSchema(schemaVersion: number): SchemaDescriptor {
  return schemaVersion === SQL_ON_TRACK_BACKUP_SCHEMA_VERSION
    ? trustedActiveSchemaDescriptor()
    : trustedLegacySchemaDescriptor(schemaVersion);
}

function bundleSchemaDescriptor(schemaVersion: number): SchemaDescriptor {
  const active = trustedApplicationSchema(schemaVersion);
  return {
    objects: [...active.objects, ...BUNDLE_SCHEMA_OBJECTS].sort(),
    columns: { ...active.columns, ...BUNDLE_TABLE_COLUMNS },
    foreignKeys: { ...active.foreignKeys, ...BUNDLE_FOREIGN_KEYS },
    indexes: { ...active.indexes, ...BUNDLE_INDEXES },
    definitions: {
      ...active.definitions,
      ...BUNDLE_TABLE_DEFINITIONS,
      sqlite_autoindex__on_track_bundle_files_1: null,
    },
    owningTables: {
      ...active.owningTables,
      _on_track_bundle: "_on_track_bundle",
      _on_track_bundle_files: "_on_track_bundle_files",
      sqlite_autoindex__on_track_bundle_files_1: "_on_track_bundle_files",
    },
    migrationTimestamps: active.migrationTimestamps,
  };
}

function requireSupportedSchemaVersion(
  database: Database.Database,
  table: "_on_track_bundle" | "app_metadata",
): number {
  const unsupported =
    table === "_on_track_bundle"
      ? "The backup bundle version is unsupported."
      : "The database schema version is unsupported.";
  let rows: Array<{ id: unknown; schema_version: unknown }>;
  try {
    if (
      database
        .prepare(
          "SELECT type FROM pragma_table_list WHERE schema='main' AND name=?",
        )
        .pluck()
        .get(table) !== "table"
    ) {
      throw validationError(unsupported);
    }
    rows = database
      .prepare(`SELECT id, schema_version FROM ${table} LIMIT 2`)
      .all() as Array<{ id: unknown; schema_version: unknown }>;
  } catch {
    throw validationError(unsupported);
  }
  if (rows.length !== 1 || rows[0].id !== 1) {
    throw validationError(
      table === "_on_track_bundle"
        ? "The backup manifest must contain exactly one row."
        : unsupported,
    );
  }
  if (
    typeof rows[0].schema_version !== "number" ||
    !SUPPORTED_SQL_ON_TRACK_BACKUP_SCHEMA_VERSIONS.has(rows[0].schema_version)
  ) {
    throw validationError(unsupported);
  }
  return rows[0].schema_version as number;
}

function schemaObjects(database: Database.Database): string[] {
  return database
    .prepare(
      `SELECT name || ':' || type
       FROM sqlite_schema
       ORDER BY name`,
    )
    .pluck()
    .all() as string[];
}

function schemaObjectCount(database: Database.Database): number {
  return database
    .prepare(
      `SELECT count(*)
       FROM sqlite_schema`,
    )
    .pluck()
    .get() as number;
}

function migrationCount(database: Database.Database): number {
  return database
    .prepare("SELECT count(*) FROM __drizzle_migrations")
    .pluck()
    .get() as number;
}

function describeSchema(
  database: Database.Database,
  objects: string[] = schemaObjects(database),
): SchemaDescriptor {
  const columns: Record<string, ColumnDescription[]> = {};
  const foreignKeys: Record<string, ForeignKeyDescription[]> = {};
  const indexes: Record<string, IndexDescription[]> = {};
  const rows = database
    .prepare("SELECT name, tbl_name, sql FROM sqlite_schema ORDER BY name")
    .all() as Array<{ name: string; tbl_name: string; sql: string | null }>;
  const definitions = Object.fromEntries(
    rows.map((row) => [row.name, row.sql]),
  );
  const owningTables = Object.fromEntries(
    rows.map((row) => [row.name, row.tbl_name]),
  );

  for (const object of objects) {
    if (!object.endsWith(":table")) continue;
    const table = object.slice(0, -":table".length);
    columns[table] = (
      database
        .prepare("SELECT * FROM pragma_table_xinfo(?) ORDER BY cid")
        .all(table) as Array<ColumnDescription & { cid: number }>
    ).map(({ name, type, notnull, pk }) => ({ name, type, notnull, pk }));
    foreignKeys[table] = (
      database
        .prepare("SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq")
        .all(table) as Array<{
        table: string;
        from: string;
        to: string;
        on_update: string;
        on_delete: string;
        match: string;
      }>
    ).map((row) => ({
      table: row.table,
      from: row.from,
      to: row.to,
      onUpdate: row.on_update,
      onDelete: row.on_delete,
      match: row.match,
    }));
    indexes[table] = (
      database
        .prepare(
          "SELECT name, [unique], origin FROM pragma_index_list(?) ORDER BY name",
        )
        .all(table) as Array<{ name: string; unique: number; origin: string }>
    ).map((row) => ({
      name: row.name,
      unique: row.unique,
      origin: row.origin,
      columns: database
        .prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno")
        .pluck()
        .all(row.name) as string[],
    }));
  }

  const migrationRows = database
    .prepare(
      `SELECT hash, created_at AS createdAt
       FROM __drizzle_migrations
       ORDER BY created_at, hash`,
    )
    .all() as Array<{ hash: unknown; createdAt: unknown }>;
  if (
    migrationRows.some(
      (row) =>
        typeof row.hash !== "string" ||
        !/^[a-f0-9]{64}$/.test(row.hash) ||
        typeof row.createdAt !== "number" ||
        !Number.isSafeInteger(row.createdAt) ||
        row.createdAt < 0,
    )
  ) {
    throw validationError("The migration metadata is not exactly allowed.");
  }
  const migrationTimestamps = migrationRows.map(
    (row) => row.createdAt as number,
  );

  return {
    objects,
    columns,
    foreignKeys,
    indexes,
    definitions,
    owningTables,
    migrationTimestamps,
  };
}

function validateExactSchema(
  database: Database.Database,
  allowed: SchemaDescriptor,
): void {
  if (schemaObjectCount(database) !== allowed.objects.length) {
    throw validationError("The SQLite schema objects are not exactly allowed.");
  }
  const objects = schemaObjects(database);
  if (JSON.stringify(objects) !== JSON.stringify(allowed.objects)) {
    throw validationError("The SQLite schema objects are not exactly allowed.");
  }
  if (migrationCount(database) !== allowed.migrationTimestamps.length) {
    throw validationError("The migration metadata is not exactly allowed.");
  }
  const actual = describeSchema(database, objects);
  if (
    Object.entries(allowed.owningTables).some(
      ([name, table]) => actual.owningTables[name] !== table,
    )
  ) {
    throw validationError(
      "The SQLite schema object ownership is not exactly allowed.",
    );
  }
  if (
    JSON.stringify(actual.migrationTimestamps) !==
    JSON.stringify(allowed.migrationTimestamps)
  ) {
    throw validationError("The migration metadata is not exactly allowed.");
  }

  for (const [table, expected] of Object.entries(allowed.columns)) {
    if (JSON.stringify(actual.columns[table]) !== JSON.stringify(expected)) {
      throw validationError(`The columns for table ${table} are not allowed.`);
    }
    if (
      JSON.stringify(actual.foreignKeys[table]) !==
      JSON.stringify(allowed.foreignKeys[table] ?? [])
    ) {
      throw validationError(
        `The foreign keys for table ${table} are not allowed.`,
      );
    }
    if (
      JSON.stringify(actual.indexes[table]) !==
      JSON.stringify(allowed.indexes[table] ?? [])
    ) {
      throw validationError(`The indexes for table ${table} are not allowed.`);
    }
  }

  for (const [object, expected] of Object.entries(allowed.definitions)) {
    if (
      normalizeSchemaSql(actual.definitions[object]) !==
      normalizeSchemaSql(expected)
    ) {
      throw validationError(`The definition for ${object} is not allowed.`);
    }
  }
}

function openReadOnlyDatabase(path: string): Database.Database {
  let database: Database.Database | undefined;
  try {
    database = new Database(path, { readonly: true, fileMustExist: true });
    database.pragma("trusted_schema = OFF");
    database.pragma("query_only = ON");
    if (database.pragma("trusted_schema", { simple: true }) !== 0) {
      throw validationError("SQLite trusted-schema protection is unavailable.");
    }
    if (database.pragma("query_only", { simple: true }) !== 1) {
      throw validationError("SQLite read-only validation is unavailable.");
    }
    return database;
  } catch (error) {
    if (database?.open) database.close();
    throw asValidationError(error);
  }
}

function validateSqliteFileEnvelope(path: string, maximumBytes: number): void {
  requireAbsolutePath(path, "backup bundle");
  let descriptor: number | undefined;
  try {
    const file = lstatSync(path);
    if (file.isSymbolicLink() || !file.isFile()) {
      throw validationError("The backup bundle must be a regular file.");
    }
    if (file.size <= SQLITE_MAGIC.length || file.size > maximumBytes) {
      throw validationError(
        "The backup bundle size exceeds the allowed limit.",
      );
    }
    descriptor = openSync(path, constants.O_RDONLY);
    const magic = Buffer.alloc(SQLITE_MAGIC.length);
    if (
      readSync(descriptor, magic, 0, magic.length, 0) !== magic.length ||
      !magic.equals(SQLITE_MAGIC)
    ) {
      throw validationError(
        "The backup does not have the SQLite file signature.",
      );
    }
  } catch (error) {
    throw asValidationError(error);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function validateAttachmentMetadata(
  row: AttachmentMetadataRow,
  limits: SqliteBackupBundleLimits,
): void {
  const ownerId = row.note_id ?? row.draft_chat_id;
  if (
    typeof row.id !== "string" ||
    !GENERATED_COMPONENT.test(row.id) ||
    typeof ownerId !== "string" ||
    !GENERATED_COMPONENT.test(ownerId) ||
    (row.note_id != null && row.draft_chat_id != null)
  ) {
    throw validationError("An attachment ID is invalid.");
  }
  if (row.position != null || row.draft_chat_id != null) {
    if (
      !Number.isSafeInteger(row.position) ||
      row.position == null ||
      row.position < 0 ||
      row.position >= MAX_ATTACHMENTS_PER_MESSAGE
    )
      throw validationError("Attachment ordering is invalid.");
  }
  if (
    typeof row.filename !== "string" ||
    !isCanonicalAttachmentFilename(row.filename) ||
    typeof row.media_type !== "string" ||
    !isCanonicalAttachmentMediaType(row.media_type) ||
    typeof row.storage_path !== "string" ||
    row.storage_path.length < 1 ||
    row.storage_path.length > 1024
  ) {
    throw validationError("Attachment metadata is invalid.");
  }
  requireNonnegativeSafeInteger(row.byte_size, "attachment byte size");
  requireNonnegativeSafeInteger(
    row.modified_at,
    "attachment modification time",
  );
  requireNonnegativeSafeInteger(row.created_at, "attachment creation time");
  if (row.byte_size > limits.maximumAttachmentBytes) {
    throw validationError("An attachment exceeds the per-file limit.");
  }
}

function validateAttachmentRead(
  read: ManagedAttachmentRead,
  limits: SqliteBackupBundleLimits,
): void {
  requireNonnegativeSafeInteger(read.byteSize, "attachment byte size");
  requireNonnegativeSafeInteger(
    read.modifiedAt,
    "attachment modification time",
  );
  if (
    !Buffer.isBuffer(read.content) ||
    read.content.length !== read.byteSize ||
    read.byteSize > limits.maximumAttachmentBytes
  ) {
    throw validationError("A managed attachment read is invalid or too large.");
  }
}

function readManagedAttachmentWithRetries(
  store: Pick<ManagedAttachmentStore, "read">,
  storagePath: string,
  maximumRetries: number,
): ManagedAttachmentRead {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return store.read(storagePath);
    } catch (error) {
      if (
        !(error instanceof ManagedAttachmentChangedError) ||
        attempt >= maximumRetries
      ) {
        throw error;
      }
    }
  }
}

function resolveLimits(
  overrides?: Partial<SqliteBackupBundleLimits>,
): SqliteBackupBundleLimits {
  const limits = { ...DEFAULT_SQLITE_BACKUP_BUNDLE_LIMITS, ...overrides };
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new TypeError(`The SQLite backup limit ${name} is invalid.`);
    }
  }
  if (limits.maximumBundleBytes < SQLITE_MAGIC.length + 1) {
    throw new TypeError("The SQLite backup limits are inconsistent.");
  }
  return limits;
}

function safeTotal(current: number, addition: number, maximum: number): number {
  const total = current + addition;
  if (!Number.isSafeInteger(total) || total > maximum) {
    throw validationError(
      "The total attachment bytes exceed the bundle limit.",
    );
  }
  return total;
}

function requireNonnegativeSafeInteger(value: unknown, label: string): void {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw validationError(`The ${label} is invalid.`);
  }
}

function requireGeneratedComponent(value: string, label: string): string {
  if (!GENERATED_COMPONENT.test(value)) {
    throw new TypeError(`The generated ${label} is invalid.`);
  }
  return value;
}

function validatePreparationWorkspace(
  workspace: SqliteBackupPreparationWorkspace,
): SqliteBackupPreparationWorkspace {
  requireGeneratedComponent(workspace.restoreId, "restore ID");
  requireGeneratedComponent(
    workspace.attachmentNamespace,
    "attachment namespace",
  );
  requireAbsolutePath(workspace.stagingDirectory, "restore staging directory");
  const expectedCandidate = join(
    workspace.stagingDirectory,
    "candidate.sqlite",
  );
  const expectedCandidateData = join(workspace.stagingDirectory, "data");
  const expectedAttachmentNamespace = `restore-${workspace.restoreId}`;
  const expectedStagedNamespace = join(
    expectedCandidateData,
    "attachments",
    "v1",
    expectedAttachmentNamespace,
  );
  const expectedInstalledNamespace = posix.join(
    "attachments",
    "v1",
    expectedAttachmentNamespace,
  );
  if (
    workspace.candidateDatabasePath !== expectedCandidate ||
    workspace.candidateDataDirectory !== expectedCandidateData ||
    workspace.attachmentNamespace !== expectedAttachmentNamespace ||
    workspace.stagedNamespacePath !== expectedStagedNamespace ||
    workspace.installedNamespaceRelativePath !== expectedInstalledNamespace
  ) {
    throw new TypeError("The restore workspace paths are inconsistent.");
  }
  for (const [path, label] of [
    [workspace.stagingDirectory, "restore staging directory"],
    [workspace.candidateDataDirectory, "candidate data directory"],
    [workspace.stagedNamespacePath, "staged attachment namespace"],
  ] as const) {
    const metadata = lstatSync(path);
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
      throw new TypeError(`The ${label} is unsafe.`);
    }
  }
  const canonicalStagingDirectory = realpathSync(workspace.stagingDirectory);
  if (
    realpathSync(workspace.candidateDataDirectory) !==
      join(canonicalStagingDirectory, "data") ||
    realpathSync(workspace.stagedNamespacePath) !==
      join(
        canonicalStagingDirectory,
        "data",
        "attachments",
        "v1",
        expectedAttachmentNamespace,
      )
  ) {
    throw new TypeError(
      "The restore workspace resolves outside its known paths.",
    );
  }
  if (
    existsSync(workspace.candidateDatabasePath) ||
    readdirSync(workspace.stagedNamespacePath).length !== 0
  ) {
    throw new TypeError("The restore workspace is not fresh.");
  }
  return workspace;
}

function foreignKey(
  table: string,
  from: string,
  to: string,
  onDelete: string,
): ForeignKeyDescription {
  return {
    table,
    from,
    to,
    onUpdate: "NO ACTION",
    onDelete,
    match: "NONE",
  };
}

function index(
  name: string,
  unique: number,
  origin: string,
  columns: string[],
): IndexDescription {
  return { name, unique, origin, columns };
}

function normalizeSchemaSql(sql: string | null): string | null {
  if (sql === null) return null;
  return sql
    .toLowerCase()
    .replace(/["`[\]\s;]/g, "")
    .replace(
      /\b(?:app_metadata|chats|notes|note_attachments|chat_enabled_labels|note_labels)\./g,
      "",
    )
    .replace(/constraint[a-z0-9_]+/g, "");
}

function listManagedNamespaceFiles(namespacePath: string): string[] {
  const root = lstatSync(namespacePath);
  if (!root.isDirectory() || root.isSymbolicLink()) {
    throw validationError("The prepared attachment namespace is unsafe.");
  }
  const files: string[] = [];
  for (const attachmentEntry of readdirSync(namespacePath, {
    withFileTypes: true,
  })) {
    const attachmentDirectory = join(namespacePath, attachmentEntry.name);
    const attachmentStat = lstatSync(attachmentDirectory);
    if (
      attachmentEntry.isSymbolicLink() ||
      !attachmentEntry.isDirectory() ||
      !attachmentStat.isDirectory() ||
      attachmentStat.isSymbolicLink()
    ) {
      throw validationError("The prepared attachment inventory is unsafe.");
    }
    for (const fileEntry of readdirSync(attachmentDirectory, {
      withFileTypes: true,
    })) {
      const filePath = join(attachmentDirectory, fileEntry.name);
      const fileStat = lstatSync(filePath);
      if (
        fileEntry.isSymbolicLink() ||
        !fileEntry.isFile() ||
        !fileStat.isFile() ||
        fileStat.isSymbolicLink()
      ) {
        throw validationError("The prepared attachment inventory is unsafe.");
      }
      files.push(realpathSync(filePath));
    }
  }
  return files;
}

function directoryEntryExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (isFileError(error, "ENOENT")) return false;
    throw error;
  }
}

function assertPrivateDestinationDirectory(path: string): void {
  const metadata = lstatSync(path);
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new Error("The backup bundle destination directory is unsafe.");
  }
  if (process.platform !== "win32" && (metadata.mode & 0o077) !== 0) {
    throw new Error("The backup bundle destination directory is not private.");
  }
  const canonical = realpathSync(path);
  const parent = realpathSync(dirname(path));
  const fromParent = relative(parent, canonical);
  if (!fromParent || fromParent === ".." || fromParent.startsWith(`..${sep}`)) {
    throw new Error("The backup bundle destination directory is unsafe.");
  }
}

function requireAbsolutePath(path: string, label: string): void {
  if (!isAbsolute(path))
    throw new TypeError(`The ${label} path must be absolute.`);
}

function sha256(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function removeDatabaseFiles(path: string): void {
  for (const candidate of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      unlinkSync(candidate);
    } catch (error) {
      if (!isFileError(error, "ENOENT")) throw error;
    }
  }
}

function isFileError(error: unknown, code: string): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === code
  );
}

function validationError(message: string): SqliteBackupBundleValidationError {
  return new SqliteBackupBundleValidationError(message);
}

function asValidationError(error: unknown): SqliteBackupBundleValidationError {
  if (error instanceof SqliteBackupBundleValidationError) return error;
  return validationError("The SQLite backup bundle is invalid or unreadable.");
}
