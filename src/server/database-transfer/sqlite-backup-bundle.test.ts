import {
  rewindToSchema7,
  rewindToSchema11,
  rewindToSchema12,
  rewindToSchema13,
  rewindToSchema14,
  rewindToSchema15,
  rewindToSchema16,
  rewindToSchema17,
  rewindToSchema18,
  rewindToSchema19,
} from "../../test/legacy-database.js";
import { insertProjectLabel, seedProjectLabels } from "../db/project-labels.js";
import { readPreferences, writePreferences } from "../db/preferences.js";
import { DEFAULT_PREFERENCES } from "../../domain/preferences.js";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ManagedAttachmentStore,
  ManagedAttachmentChangedError,
  ManagedAttachmentUnavailableError,
} from "../attachments/managed-attachment-store.js";
import {
  DEFAULT_SQLITE_BACKUP_BUNDLE_LIMITS,
  SQL_ON_TRACK_BACKUP_APPLICATION_ID,
  SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
  SqliteBackupBundleValidationError,
  createSqliteBackupBundle,
  prepareSqliteBackupBundle,
  readBackupProjects,
  validatePreparedSqliteBackupDatabase,
  validatePreparedSqliteBackupRestore,
  validateRecoverableSqliteBackupDatabase,
  validateSqliteBackupBundle,
} from "./sqlite-backup-bundle.js";
import { ManagedRestoreCoordinator } from "./restore-journal.js";
import { openDatabase } from "../db/database.js";
import { mergePreparedProjects } from "./project-import.js";

describe("SQLite backup bundle", () => {
  let directory: string;
  let sourcePath: string;
  let sourceDatabase: Database.Database;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "threadstr-bundle-"));
    sourcePath = join(directory, "source.sqlite");
    sourceDatabase = openDatabase(sourcePath);
    sourceDatabase.exec(`
      INSERT INTO chats (id, title, accent, created_at, updated_at)
        VALUES ('chat-a', 'Roadmap', 'ocean', 1, 1);
      INSERT INTO notes (id, chat_id, body, created_at)
        VALUES ('note-a', 'chat-a', 'Plan', 1);

    `);
    seedProjectLabels(sourceDatabase, "chat-a");
  });

  afterEach(() => {
    if (sourceDatabase.open) sourceDatabase.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("recovers an exact previously committed schema-15 restore before startup migrates it", () => {
    sourceDatabase.exec("UPDATE notes SET task_status='in_progress'");
    rewindToSchema15(sourceDatabase);
    expect(() => validatePreparedSqliteBackupDatabase(sourcePath)).toThrow(
      SqliteBackupBundleValidationError,
    );
    validateRecoverableSqliteBackupDatabase(sourcePath, directory);
    sourceDatabase.exec("CREATE INDEX unexpected ON notes(body)");
    expect(() =>
      validateRecoverableSqliteBackupDatabase(sourcePath, directory),
    ).toThrow(SqliteBackupBundleValidationError);
    sourceDatabase.exec("DROP INDEX unexpected");
    sourceDatabase.close();
    sourceDatabase = openDatabase(sourcePath);
    expect(
      sourceDatabase.prepare("SELECT task_status FROM notes").pluck().all(),
    ).toEqual(["todo"]);
  });

  it.each([
    "UPDATE subthread_origins SET source_note_created_at=-1, source_note_position_id='note-a'",
    "UPDATE subthread_origins SET source_note_created_at=1.5, source_note_position_id='note-a'",
    "UPDATE subthread_origins SET source_note_created_at=1, source_note_position_id=NULL",
    "UPDATE subthread_origins SET source_note_created_at=NULL, source_note_position_id='note-a'",
    "UPDATE chats SET project_id='child' WHERE id='child'",
    "UPDATE chats SET project_id='child' WHERE id='sibling'",
    "INSERT INTO subthread_origins(chat_id,source_chat_id,source_note_id) VALUES('chat-a',NULL,NULL)",
    "UPDATE subthread_origins SET source_chat_id='other' WHERE chat_id='child'",
    "UPDATE subthread_origins SET source_note_id='other-note' WHERE chat_id='child'",
    "UPDATE subthread_origins SET source_chat_id=NULL WHERE chat_id='child'",
  ])(
    "rejects invalid subthread graphs before selective import: %s",
    async (mutation) => {
      sourceDatabase.exec(`
      INSERT INTO chats(id,title,accent,created_at,updated_at,project_id) VALUES
        ('child','Child','ocean',2,2,'chat-a'), ('sibling','Sibling','ocean',3,3,'chat-a'),
        ('other','Other','moss',1,1,NULL);
      INSERT INTO notes(id,chat_id,body,created_at) VALUES('other-note','other','Unrelated note',1);
      INSERT INTO subthread_origins(chat_id,source_chat_id,source_note_id) VALUES('child','chat-a','note-a');
    `);
      for (const id of ["child", "sibling", "other"])
        seedProjectLabels(sourceDatabase, id);
      const bundlePath = join(directory, "invalid-subthread.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: { read: vi.fn() },
      });
      mutateBundle(bundlePath, (bundle) => {
        bundle.pragma("ignore_check_constraints = ON");
        bundle.exec(mutation);
      });
      expect(() =>
        prepareSqliteBackupBundle({
          bundlePath,
          workspace: createRestoreWorkspace(directory, "invalid-subthread"),
          selection: ["other"],
        }),
      ).toThrow();
      expect(
        sourceDatabase
          .prepare("SELECT project_id FROM chats WHERE id='child'")
          .pluck()
          .get(),
      ).toBe("chat-a");
    },
  );

  it("cannot export or restore a relaxed attachment opening policy", async () => {
    const bundlePath = join(directory, "policy.on-track-backup");
    const read = (database: Database.Database) =>
      database
        .prepare("SELECT restrict_attachment_types FROM workspace_preferences")
        .pluck()
        .get();
    sourceDatabase.exec(
      "UPDATE workspace_preferences SET restrict_attachment_types=0",
    );
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: new ManagedAttachmentStore(directory),
    });
    expect(read(sourceDatabase)).toBe(0);
    mutateBundle(bundlePath, (bundle) => {
      expect(read(bundle)).toBe(1);
      bundle.exec(
        "UPDATE workspace_preferences SET restrict_attachment_types=0",
      );
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "policy"),
    });
    const candidate = new Database(prepared.candidateDatabasePath);
    try {
      expect(read(candidate)).toBe(1);
    } finally {
      candidate.close();
    }
  });

  it.each([11, 12, 13, 14, 15, 16, 17, 18, 19])(
    "restores schema %i projects with the original plain accent and note attachment",
    async (version) => {
      sourceDatabase.exec(
        "UPDATE workspace_preferences SET theme='dark', initialized=1, dashboard_compact=1, dashboard_subthreads=1; UPDATE notes SET task_status='todo'",
      );
      const store = new ManagedAttachmentStore(directory);
      const legacyFile = store.create({
        attachmentId: "old-file",
        filename: "old.txt",
        content: Buffer.from("existing bytes"),
      });
      insertAttachment(sourceDatabase, {
        ...legacyFile,
        id: "old-file",
        filename: "old.txt",
      });
      const bundlePath = join(directory, "v0.2.0.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: store,
      });
      mutateBundle(bundlePath, (legacy) => {
        if (version === 19) rewindToSchema19(legacy);
        else if (version === 18) rewindToSchema18(legacy);
        else if (version === 17) rewindToSchema17(legacy);
        else if (version === 16) rewindToSchema16(legacy);
        else if (version === 15) rewindToSchema15(legacy);
        else if (version === 14) rewindToSchema14(legacy);
        else if (version === 13) rewindToSchema13(legacy);
        else if (version === 12) rewindToSchema12(legacy);
        else rewindToSchema11(legacy);
        legacy
          .prepare("UPDATE _on_track_bundle SET schema_version=?")
          .run(version);
      });
      expect(validateSqliteBackupBundle(bundlePath).schemaVersion).toBe(
        version,
      );
      const prepared = prepareSqliteBackupBundle({
        bundlePath,
        workspace: createRestoreWorkspace(directory, "v020"),
      });
      const candidate = new Database(prepared.candidateDatabasePath);
      try {
        expect(
          candidate.prepare("SELECT accent, accent_style FROM chats").get(),
        ).toEqual({ accent: "ocean", accent_style: "plain" });
        const savedFile = candidate
          .prepare(
            "SELECT id,note_id,draft_chat_id,storage_path FROM note_attachments",
          )
          .get() as { storage_path: string };
        expect(savedFile).toMatchObject({
          id: "old-file",
          note_id: "note-a",
          draft_chat_id: null,
        });
        expect(
          new ManagedAttachmentStore(prepared.candidateDataDirectory)
            .read(savedFile.storage_path)
            .content.toString(),
        ).toBe("existing bytes");
        expect(readPreferences(candidate)).toMatchObject({
          theme: "dark",
          alwaysShowMessageTime: true,
          dashboard: {
            ...DEFAULT_PREFERENCES.dashboard,
            compact: version >= 17,
            subthreads: version >= 18,
          },
        });
        expect(
          candidate.prepare("SELECT manual_alert FROM chats").pluck().all(),
        ).toEqual([0]);
        expect(
          candidate.prepare("SELECT body,task_status FROM notes").all(),
        ).toEqual([{ body: "Plan", task_status: "todo" }]);
      } finally {
        candidate.close();
      }
    },
  );

  it.each([
    ["all", "all"],
    ["all", "selected"],
    ["selected", "all"],
  ] as const)(
    "preserves each note's status and owner through a %s export and %s import with restore or merge",
    async (exportScope, importScope) => {
      sourceDatabase.exec(`
        INSERT INTO chats(id,title,accent,created_at,updated_at,project_id) VALUES
          ('child','Child','ocean',2,2,'chat-a'), ('other','Other','ocean',1,1,NULL);
        UPDATE notes SET task_status='in_progress' WHERE id='note-a';
        INSERT INTO notes(id,chat_id,body,created_at,task_status) VALUES
          ('done','child','File booking',2,'done'), ('todo','child','Get tickets',3,'todo'),
          ('plain','child','Train times',4,NULL), ('exclude','other','Outside selection',5,'todo');
      `);
      for (const id of ["child", "other"])
        seedProjectLabels(sourceDatabase, id);
      const bundlePath = join(directory, "tasks.on-track-backup");
      const manifest = await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        selection: exportScope === "all" ? "all" : ["chat-a"],
        attachmentStore: { read: vi.fn() },
      });
      expect(manifest.schemaVersion).toBe(SQL_ON_TRACK_BACKUP_SCHEMA_VERSION);
      const prepared = prepareSqliteBackupBundle({
        bundlePath,
        workspace: createRestoreWorkspace(directory, "tasks"),
        selection: importScope === "all" ? "all" : ["chat-a"],
      });
      const restored = new Database(prepared.candidateDatabasePath, {
        readonly: true,
      });
      const target = openDatabase(join(directory, "merge.sqlite"));
      const statuses = (db: Database.Database) =>
        db
          .prepare(
            "SELECT c.title, n.body, n.task_status FROM notes n JOIN chats c ON c.id=n.chat_id ORDER BY n.body",
          )
          .all();
      const expected = [
        { title: "Child", body: "File booking", task_status: "done" },
        { title: "Child", body: "Get tickets", task_status: "todo" },
        ...(exportScope === "all" && importScope === "all"
          ? [{ title: "Other", body: "Outside selection", task_status: "todo" }]
          : []),
        { title: "Roadmap", body: "Plan", task_status: "in_progress" },
        { title: "Child", body: "Train times", task_status: null },
      ];
      try {
        expect(statuses(restored)).toEqual(expected);
        mergePreparedProjects({
          database: target,
          candidateDatabasePath: prepared.candidateDatabasePath,
          candidateDataDirectory: prepared.candidateDataDirectory,
          dataDirectory: directory,
          now: 1,
        });
        expect(statuses(target)).toEqual(expected);
        expect(
          target
            .prepare("SELECT id FROM notes WHERE body='File booking'")
            .pluck()
            .get(),
        ).not.toBe("done");
      } finally {
        target.close();
        restored.close();
      }
    },
  );

  it.each([
    "UPDATE notes SET task_status='unknown'",
    "INSERT INTO note_labels(note_id,chat_id,label) VALUES('note-a','chat-a','todo')",
  ])(
    "rejects invalid task data before staging a bundle: %s",
    async (mutation) => {
      const bundlePath = join(directory, "invalid-task.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: { read: vi.fn() },
      });
      mutateBundle(bundlePath, (bundle) => {
        bundle.pragma("ignore_check_constraints=ON");
        bundle.exec(mutation);
      });
      expect(() => validateSqliteBackupBundle(bundlePath)).toThrow(
        SqliteBackupBundleValidationError,
      );
    },
  );

  it.each(["all", "selected"] as const)(
    "restores draft text, pickers and ordered files in their owning project from a %s backup",
    async (scope) => {
      sourceDatabase.exec(`
        INSERT INTO chats(id,title,accent,created_at,updated_at,project_id) VALUES
          ('child','Child','ocean',2,2,'chat-a'), ('excluded','Excluded','moss',1,1,NULL);
        INSERT INTO conversation_drafts(chat_id,revision,body,sender,timestamp,sender_open,timestamp_open) VALUES
          ('child','90407dec-4a84-40fb-bb06-2a620ef5ee53','  unfinished  ',' Niki ','2026-11-17T09:13',1,1),
          ('excluded','4f68fea4-f731-480c-91b4-07d22c5976be','other draft','','',0,0);
      `);
      for (const id of ["child", "excluded"])
        seedProjectLabels(sourceDatabase, id);
      const store = new ManagedAttachmentStore(directory);
      const saveFile = sourceDatabase.prepare(`INSERT INTO note_attachments
        (id,draft_chat_id,position,filename,media_type,storage_path,byte_size,modified_at,created_at)
        VALUES (?,?,?,?,'text/plain',?,?,?,1)`);
      for (const [id, chat, position] of [
        ["second", "child", 1],
        ["first", "child", 0],
        ["private", "excluded", 0],
      ] as const) {
        const filename = id + ".txt";
        const file = store.create({
          attachmentId: id,
          filename,
          content: Buffer.from(id + " bytes"),
        });
        saveFile.run(
          id,
          chat,
          position,
          filename,
          file.storagePath,
          file.byteSize,
          file.modifiedAt,
        );
      }

      const bundlePath = join(directory, "drafts.on-track-backup");
      const manifest = await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: store,
        selection: scope === "all" ? "all" : ["chat-a"],
      });
      expect(manifest.attachmentCount).toBe(scope === "all" ? 3 : 2);
      expect(
        readBackupProjects(bundlePath, manifest.schemaVersion),
      ).toContainEqual(
        expect.objectContaining({
          id: "chat-a",
          messageCount: 1,
          attachmentCount: 2,
        }),
      );
      const prepared = prepareSqliteBackupBundle({
        bundlePath,
        selection: ["chat-a"],
        workspace: createRestoreWorkspace(directory, "drafts"),
      });
      expect(prepared.manifest.attachmentCount).toBe(2);
      function checkDraft(
        db: Database.Database,
        chat: string,
        fileStore: ManagedAttachmentStore,
      ) {
        const row = db
          .prepare("SELECT * FROM conversation_drafts WHERE chat_id=?")
          .get(chat) as { revision: string };
        expect(row).toMatchObject({
          body: "  unfinished  ",
          sender: " Niki ",
          sender_open: 1,
          timestamp: "2026-11-17T09:13",
          timestamp_open: 1,
        });
        const files = db
          .prepare(
            "SELECT id, filename, storage_path FROM note_attachments WHERE draft_chat_id=? ORDER BY position",
          )
          .all(chat) as {
          id: string;
          filename: string;
          storage_path: string;
        }[];
        expect(files.map((file) => file.filename)).toEqual([
          "first.txt",
          "second.txt",
        ]);
        expect(
          files.map((file) =>
            fileStore.read(file.storage_path).content.toString(),
          ),
        ).toEqual(["first bytes", "second bytes"]);
        return files.map((file) => file.id);
      }
      const candidate = new Database(prepared.candidateDatabasePath, {
        readonly: true,
      });
      try {
        expect(
          candidate
            .prepare("SELECT chat_id FROM conversation_drafts WHERE body != ''")
            .pluck()
            .all(),
        ).toEqual(["child"]);
        expect(
          candidate
            .prepare(
              "SELECT revision FROM conversation_drafts WHERE chat_id='child'",
            )
            .pluck()
            .get(),
        ).not.toBe("90407dec-4a84-40fb-bb06-2a620ef5ee53");
        expect(
          checkDraft(
            candidate,
            "child",
            new ManagedAttachmentStore(prepared.candidateDataDirectory),
          ),
        ).toEqual(["first", "second"]);
      } finally {
        candidate.close();
      }
      mergePreparedProjects({
        database: sourceDatabase,
        candidateDatabasePath: prepared.candidateDatabasePath,
        candidateDataDirectory: prepared.candidateDataDirectory,
        dataDirectory: directory,
        now: 1,
      });
      const copiedId = sourceDatabase
        .prepare("SELECT id FROM chats WHERE title='Child' AND id!='child'")
        .pluck()
        .get() as string;
      const copy = checkDraft(sourceDatabase, copiedId, store);
      expect(copy).toHaveLength(2);
      expect(copy.some((id) => id === "first" || id === "second")).toBe(false);
      expect(checkDraft(sourceDatabase, "child", store)).toEqual([
        "first",
        "second",
      ]);
      expect(
        new Set(
          sourceDatabase
            .prepare(
              "SELECT revision FROM conversation_drafts WHERE body != ''",
            )
            .pluck()
            .all(),
        ).size,
      ).toBe(3);
    },
  );

  it.each([
    ["timestamp", "UPDATE conversation_drafts SET timestamp='later'"],
    [
      "revision",
      "UPDATE conversation_drafts SET revision='xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'",
    ],
    [
      "sent note identity",
      "UPDATE notes SET id='90407dec-4a84-40fb-bb06-2a620ef5ee53'",
    ],
    [
      "duplicate draft revision",
      `INSERT INTO conversation_drafts SELECT 'chat-a',revision,body,sender,timestamp,sender_open,timestamp_open FROM conversation_drafts WHERE chat_id='private'`,
    ],
  ])(
    "validates an excluded conversation's draft %s before preparing a selected import",
    async (_field, mutation) => {
      sourceDatabase.exec(`INSERT INTO chats(id,title,accent,created_at,updated_at) VALUES('private','Private','moss',1,1);
      INSERT INTO conversation_drafts(chat_id,revision,body,sender,timestamp,sender_open,timestamp_open)
      VALUES('private','90407dec-4a84-40fb-bb06-2a620ef5ee53','text','','',0,0)`);
      seedProjectLabels(sourceDatabase, "private");
      const path = join(directory, "invalid-draft.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: path,
        attachmentStore: { read: vi.fn() },
      });
      mutateBundle(path, (db) => db.exec(mutation));
      expect(() =>
        prepareSqliteBackupBundle({
          bundlePath: path,
          selection: ["chat-a"],
          workspace: createRestoreWorkspace(directory, "bad-draft"),
        }),
      ).toThrow(/draft/i);
    },
  );

  it("preserves message-only labels in selected backup, replacement, and independent merge", async () => {
    const id = "custom-914ca7cb-3c2e-4eb6-b350-b5be7c604673";
    sourceDatabase
      .prepare(
        "INSERT INTO note_label_snapshots(note_id,label,name,symbol,position) VALUES('note-a',?,'Review','🪴',0)",
      )
      .run(id);
    const bundlePath = join(directory, "snapshots.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: { read: vi.fn() },
      selection: ["chat-a"],
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "snapshots"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate.prepare("SELECT * FROM note_label_snapshots").all(),
      ).toEqual([
        {
          note_id: "note-a",
          label: id,
          name: "Review",
          symbol: "🪴",
          position: 0,
        },
      ]);
    } finally {
      candidate.close();
    }
    mergePreparedProjects({
      database: sourceDatabase,
      candidateDatabasePath: prepared.candidateDatabasePath,
      candidateDataDirectory: prepared.candidateDataDirectory,
      dataDirectory: directory,
      now: 200,
    });
    expect(
      sourceDatabase
        .prepare(
          "SELECT name,symbol FROM note_label_snapshots WHERE note_id!='note-a' AND label!=?",
        )
        .all(id),
    ).toEqual([{ name: "Review", symbol: "🪴" }]);
    expect(sourceDatabase.pragma("foreign_key_check")).toEqual([]);
  });

  it("migrates schema-10 backup provenance into persistent history anchors", async () => {
    sourceDatabase.exec(`INSERT INTO chats(id,title,accent,created_at,updated_at,project_id) VALUES('child','Child','ocean',2,2,'chat-a');
      INSERT INTO subthread_origins(chat_id,source_chat_id,source_note_id) VALUES('child','chat-a','note-a');`);
    seedProjectLabels(sourceDatabase, "child");
    const bundlePath = join(directory, "schema-10.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: { read: vi.fn() },
    });
    mutateBundle(bundlePath, (legacy) => {
      rewindToSchema11(legacy);
      legacy.exec(`
      ALTER TABLE subthread_origins DROP COLUMN source_note_created_at;
      ALTER TABLE subthread_origins DROP COLUMN source_note_position_id;
      DELETE FROM __drizzle_migrations WHERE created_at > 1793364000000;
      UPDATE app_metadata SET schema_version=10;
      UPDATE _on_track_bundle SET schema_version=10;`);
    });
    expect(validateSqliteBackupBundle(bundlePath).schemaVersion).toBe(10);
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "schema-10"),
      selection: ["chat-a"],
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate
          .prepare(
            "SELECT source_note_created_at,source_note_position_id FROM subthread_origins",
          )
          .get(),
      ).toEqual({
        source_note_created_at: 1,
        source_note_position_id: "note-a",
      });
    } finally {
      candidate.close();
    }
  });

  it("migrates a schema-9 backup into root conversations without changing message content", async () => {
    const bundlePath = join(directory, "schema-9.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: { read: vi.fn() },
    });
    mutateBundle(bundlePath, (legacy) => {
      rewindToSchema11(legacy);
      legacy.exec(`DROP TABLE subthread_origins; DROP INDEX chats_project_idx;
        ALTER TABLE chats DROP COLUMN project_id;
        DELETE FROM __drizzle_migrations WHERE created_at > 1793269712711;
        UPDATE app_metadata SET schema_version=9;
        UPDATE _on_track_bundle SET schema_version=9;`);
    });
    expect(validateSqliteBackupBundle(bundlePath).schemaVersion).toBe(9);
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "schema-9"),
      selection: ["chat-a"],
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate.prepare("SELECT id,project_id FROM chats").all(),
      ).toEqual([{ id: "chat-a", project_id: null }]);
      expect(candidate.prepare("SELECT body FROM notes").pluck().get()).toBe(
        "Plan",
      );
      expect(
        candidate.prepare("SELECT * FROM subthread_origins").all(),
      ).toEqual([]);
      expect(
        candidate
          .prepare("SELECT schema_version FROM app_metadata")
          .pluck()
          .get(),
      ).toBe(SQL_ON_TRACK_BACKUP_SCHEMA_VERSION);
      expect(candidate.pragma("foreign_key_check")).toEqual([]);
    } finally {
      candidate.close();
    }
  });

  it.each([-1, 1.5, "bad", 9007199254740992, "pinned"])(
    "rejects malformed archive state %s",
    async (value) => {
      const bundlePath = join(directory, "invalid-archive.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: {
          read: () => {
            throw new Error("no files");
          },
        },
      });
      const database = new Database(bundlePath);
      database.pragma("ignore_check_constraints = ON");
      if (value === "pinned")
        database.exec("UPDATE chats SET archived_at = 10, pinned_at = 20");
      else database.prepare("UPDATE chats SET archived_at = ?").run(value);
      database.close();
      expect(() => validateSqliteBackupBundle(bundlePath)).toThrow();
      expect(
        sourceDatabase.prepare("SELECT archived_at FROM chats").pluck().get(),
      ).toBeNull();
    },
  );

  it.each([7, 8])(
    "migrates a schema-%s bundle with the correct preference precedence",
    async (schema) => {
      const sourcePreferences = {
        ...DEFAULT_PREFERENCES,
        initialized: true,
        theme: "dark" as const,
      };
      const destinationPreferences = {
        ...DEFAULT_PREFERENCES,
        initialized: true,
        theme: "neutral" as const,
      };
      writePreferences(sourceDatabase, sourcePreferences);
      const bundlePath = join(directory, `legacy-${schema}.on-track-backup`);
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: {
          read: () => {
            throw new Error("No attachments");
          },
        },
      });
      mutateBundle(bundlePath, (legacy) => {
        const preferenceMigration = legacy
          .prepare(
            "SELECT hash, created_at FROM __drizzle_migrations WHERE created_at = 1793269343386",
          )
          .get() as { hash: string; created_at: number };
        rewindToSchema7(legacy);
        if (schema === 8) {
          for (const statement of readFileSync(
            "drizzle/0008_workspace_preferences.sql",
            "utf8",
          ).split("--> statement-breakpoint"))
            legacy.exec(statement);
          legacy
            .prepare(
              "INSERT INTO __drizzle_migrations(hash,created_at) VALUES(?,?)",
            )
            .run(preferenceMigration.hash, preferenceMigration.created_at);
          legacy
            .prepare(
              "UPDATE workspace_preferences SET theme=?, initialized=1 WHERE id=1",
            )
            .run(sourcePreferences.theme);
        }
        legacy
          .prepare("UPDATE _on_track_bundle SET schema_version=?")
          .run(schema);
      });
      expect(validateSqliteBackupBundle(bundlePath).schemaVersion).toBe(schema);
      const prepared = prepareSqliteBackupBundle({
        bundlePath,
        workspace: createRestoreWorkspace(directory, `restore-${schema}`),
        destinationPreferences,
      });
      const candidate = new Database(prepared.candidateDatabasePath);
      try {
        expect(readPreferences(candidate)).toEqual(
          schema === 8 ? sourcePreferences : destinationPreferences,
        );
        expect(
          candidate
            .prepare("SELECT COUNT(*) FROM project_labels")
            .pluck()
            .get(),
        ).toBe(7);
        expect(candidate.pragma("foreign_key_check")).toEqual([]);
        expect(
          candidate
            .prepare("SELECT schema_version FROM app_metadata")
            .pluck()
            .get(),
        ).toBe(SQL_ON_TRACK_BACKUP_SCHEMA_VERSION);
      } finally {
        candidate.close();
      }
    },
  );

  it.each([
    "UPDATE workspace_preferences SET theme='invalid'",
    "UPDATE workspace_preferences SET initialized=2",
    "UPDATE workspace_preferences SET restrict_attachment_types=2",
    "UPDATE workspace_preferences SET always_show_message_time=2",
    "UPDATE workspace_preferences SET dashboard_sort='invalid'",
    "UPDATE workspace_preferences SET dashboard_grouped=2",
    "UPDATE workspace_preferences SET dashboard_subthreads=2",
    "UPDATE chats SET manual_alert=2 WHERE id='chat-b'",
    "UPDATE chats SET accent_style='unknown' WHERE id='chat-b'",
    "UPDATE chats SET accent_neutral='ink' WHERE id='chat-b'",
    "UPDATE chats SET accent='ocean',accent_neutral='linen' WHERE id='chat-b'",
    "UPDATE project_labels SET name_key='wrong' WHERE chat_id='chat-b' AND id='todo'",
    "UPDATE project_labels SET position=99 WHERE chat_id='chat-b' AND id='todo'",
    "UPDATE project_labels SET name='123456789',name_key='123456789' WHERE chat_id='chat-b' AND builtin=0",
    "UPDATE project_labels SET symbol='ab' WHERE chat_id='chat-b' AND builtin=0",
    "UPDATE note_label_snapshots SET name=char(7)",
    "UPDATE note_label_snapshots SET symbol='ab'",
    "UPDATE note_label_snapshots SET position=1.5",
    "UPDATE note_label_snapshots SET label='custom-00000000-0000-4000-8000-000000000001'",
  ])(
    "rejects hostile preference/label metadata before excluding projects: %s",
    async (sql) => {
      sourceDatabase.exec(
        "INSERT INTO chats(id,title,accent,created_at,updated_at) VALUES('chat-b','Excluded','ocean',1,1)",
      );
      seedProjectLabels(sourceDatabase, "chat-b");
      insertProjectLabel(sourceDatabase, "chat-b", {
        id: "custom-00000000-0000-4000-8000-000000000001",
        name: "Review",
        symbol: null,
        enabled: true,
        position: 7,
        builtin: false,
      });
      sourceDatabase.exec(`INSERT INTO notes(id,chat_id,body,created_at) VALUES('note-b','chat-b','Private',1);
        INSERT INTO note_label_snapshots(note_id,label,name,symbol,position) VALUES('note-b','custom-00000000-0000-4000-8000-000000000002','Review','🪴',0)`);
      const bundlePath = join(directory, "hostile.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: {
          read: () => {
            throw new Error("No attachments");
          },
        },
      });
      mutateBundle(bundlePath, (bundle) => {
        bundle.pragma("ignore_check_constraints=ON");
        bundle.exec(sql);
      });
      expect(() => validateSqliteBackupBundle(bundlePath)).toThrow();
      expect(() =>
        prepareSqliteBackupBundle({
          bundlePath,
          workspace: createRestoreWorkspace(directory, "hostile"),
          selection: ["chat-a"],
        }),
      ).toThrow();
      expect(
        sourceDatabase.prepare("SELECT COUNT(*) FROM chats").pluck().get(),
      ).toBe(2);
    },
  );

  it("creates one self-validating bundle from snapshot metadata and managed bytes", async () => {
    insertAttachment(sourceDatabase, {
      id: "attachment-a",
      filename: "roadmap.pptx",
      storagePath: "attachments/v1/source-namespace/attachment-a/roadmap.pptx",
      byteSize: 1,
      modifiedAt: 1,
    });
    const read = vi.fn(() => ({
      content: Buffer.from("presentation"),
      byteSize: 12,
      modifiedAt: 1_725_000_000_123,
    }));
    const bundlePath = join(directory, "backup.on-track-backup");

    const manifest = await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: { read },
      createdAt: () => 1_725_000_100_000,
    });

    expect(read).toHaveBeenCalledWith(
      "attachments/v1/source-namespace/attachment-a/roadmap.pptx",
    );
    expect(manifest).toEqual({
      formatVersion: 1,
      schemaVersion: SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
      createdAt: 1_725_000_100_000,
      attachmentCount: 1,
      totalBytes: 12,
    });
    expect(validateSqliteBackupBundle(bundlePath)).toEqual(manifest);

    const bundle = new Database(bundlePath, { readonly: true });
    try {
      expect(bundle.pragma("application_id", { simple: true })).toBe(
        SQL_ON_TRACK_BACKUP_APPLICATION_ID,
      );
      expect(
        bundle
          .prepare(
            "SELECT storage_path, byte_size, modified_at FROM note_attachments WHERE id = ?",
          )
          .get("attachment-a"),
      ).toEqual({
        storage_path:
          "attachments/v1/source-namespace/attachment-a/roadmap.pptx",
        byte_size: 12,
        modified_at: 1_725_000_000_123,
      });
      expect(
        bundle
          .prepare(
            "SELECT attachment_id, byte_size, length(sha256) AS hash_length, content FROM _on_track_bundle_files",
          )
          .get(),
      ).toEqual({
        attachment_id: "attachment-a",
        byte_size: 12,
        hash_length: 64,
        content: Buffer.from("presentation"),
      });
    } finally {
      bundle.close();
    }
  });

  it("exports only selected project records and removes excluded bytes", async () => {
    const secret = "EXCLUDED_PROJECT_PRIVATE_SENTINEL_912367";
    sourceDatabase
      .prepare(
        "INSERT INTO chats (id,title,accent,created_at,updated_at) VALUES ('excluded',?,'ocean',1,1)",
      )
      .run(secret);
    seedProjectLabels(sourceDatabase, "excluded");
    sourceDatabase
      .prepare(
        "INSERT INTO notes (id,chat_id,body,created_at) VALUES ('excluded-note','excluded',?,1)",
      )
      .run(secret.repeat(100));
    const destinationPath = join(directory, "selected.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath,
      attachmentStore: { read: vi.fn() },
      selection: ["chat-a"],
    });
    const result = new Database(destinationPath);
    expect(result.prepare("SELECT id FROM chats").all()).toEqual([
      { id: "chat-a" },
    ]);
    result.close();
    expect(readFileSync(destinationPath).includes(Buffer.from(secret))).toBe(
      false,
    );
    expect(
      sourceDatabase.prepare("SELECT count(*) FROM chats").pluck().get(),
    ).toBe(2);
  });

  it("does not read an excluded project's broken attachments", async () => {
    sourceDatabase.exec(
      "INSERT INTO chats (id,title,accent,created_at,updated_at) VALUES ('other','Other','ocean',1,1)",
    );
    seedProjectLabels(sourceDatabase, "other", []);
    insertAttachment(sourceDatabase, {
      id: "broken",
      filename: "private.txt",
      storagePath: "attachments/v1/source/broken/private.txt",
      byteSize: 1,
      modifiedAt: 1,
    });
    const read = vi.fn(() => {
      throw new Error("missing file");
    });
    const destinationPath = join(directory, "subset.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath,
      attachmentStore: { read },
      selection: ["other"],
    });
    expect(read).not.toHaveBeenCalled();
    expect(
      readFileSync(destinationPath).includes(Buffer.from("private.txt")),
    ).toBe(false);
    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: join(directory, "broken.on-track-backup"),
        attachmentStore: { read },
        selection: ["chat-a"],
      }),
    ).rejects.toThrow("missing file");
  });

  it.each([3, 4, 5, 6])(
    "selects and merges schema-%i projects through trusted migrations",
    async (schema) => {
      sourceDatabase.exec(
        "INSERT INTO chats (id,title,accent,created_at,updated_at) VALUES ('other','Other','ocean',1,1)",
      );
      seedProjectLabels(sourceDatabase, "other", []);
      const bundlePath = join(directory, `legacy-${schema}.on-track-backup`);
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: { read: vi.fn() },
      });
      mutateBundle(bundlePath, (legacy) => {
        rewindToSchema7(legacy);
        legacy.exec(
          "ALTER TABLE chats DROP COLUMN archived_at; DELETE FROM __drizzle_migrations WHERE created_at = 1789027200000;",
        );
        if (schema < 6)
          legacy.exec(
            "ALTER TABLE notes DROP COLUMN sender; DELETE FROM __drizzle_migrations WHERE created_at = 1788566400000;",
          );
        if (schema < 5)
          legacy.exec(
            "ALTER TABLE chats DROP COLUMN collapse_long_messages; DELETE FROM __drizzle_migrations WHERE created_at = 1788523044823;",
          );
        if (schema < 4)
          legacy.exec(
            "ALTER TABLE chats DROP COLUMN pinned_at; DELETE FROM __drizzle_migrations WHERE created_at = 1788516961034;",
          );
        legacy
          .prepare("UPDATE app_metadata SET schema_version = ?")
          .run(schema);
        legacy
          .prepare("UPDATE _on_track_bundle SET schema_version = ?")
          .run(schema);
      });
      const prepared = prepareSqliteBackupBundle({
        bundlePath,
        workspace: createRestoreWorkspace(directory, `legacy-${schema}`),
        selection: ["chat-a"],
      });
      const result = mergePreparedProjects({
        database: sourceDatabase,
        candidateDatabasePath: prepared.candidateDatabasePath,
        candidateDataDirectory: prepared.candidateDataDirectory,
        dataDirectory: directory,
        now: 1000,
      });
      expect(result.importedCount).toBe(1);
      expect(
        sourceDatabase.prepare("SELECT count(*) FROM chats").pluck().get(),
      ).toBe(3);
      expect(
        sourceDatabase
          .prepare("SELECT body,sender FROM notes WHERE id != 'note-a'")
          .get(),
      ).toEqual({ body: "Plan", sender: null });
      expect(
        sourceDatabase
          .prepare(
            "SELECT count(*) FROM project_labels WHERE enabled=1 AND id NOT IN ('pin','attention')",
          )
          .pluck()
          .get(),
      ).toBe(4);
    },
  );

  it.each([
    { selection: [] },
    { selection: ["unknown"] },
    { selection: ["chat-a", "chat-a"] },
  ])("rejects invalid export selection $selection", async ({ selection }) => {
    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: join(directory, "invalid-selection.on-track-backup"),
        attachmentStore: { read: vi.fn() },
        selection,
      }),
    ).rejects.toThrow();
  });

  it("retries only a bounded number of concurrent attachment changes", async () => {
    insertAttachment(sourceDatabase, {
      id: "attachment-a",
      filename: "roadmap.pptx",
      storagePath: "attachments/v1/source/a/roadmap.pptx",
      byteSize: 4,
      modifiedAt: 100,
    });
    const changedThenStable = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new ManagedAttachmentChangedError();
      })
      .mockReturnValue({
        content: Buffer.from("stable"),
        byteSize: 6,
        modifiedAt: 200,
      });

    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: join(directory, "retry.on-track-backup"),
      attachmentStore: { read: changedThenStable },
      limits: { maximumChangedReadRetries: 1 },
    });
    expect(changedThenStable).toHaveBeenCalledTimes(2);

    const alwaysChanging = vi.fn(() => {
      throw new ManagedAttachmentChangedError();
    });
    const failedPath = join(directory, "changing.on-track-backup");
    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: failedPath,
        attachmentStore: { read: alwaysChanging },
        limits: { maximumChangedReadRetries: 2 },
      }),
    ).rejects.toBeInstanceOf(ManagedAttachmentChangedError);
    expect(alwaysChanging).toHaveBeenCalledTimes(3);
    expect(existsSync(failedPath)).toBe(false);
    expect(existsSync(`${failedPath}-wal`)).toBe(false);
  });

  it("fails without retry and cleans up when a managed file is broken", async () => {
    insertAttachment(sourceDatabase, {
      id: "attachment-a",
      filename: "roadmap.pptx",
      storagePath: "attachments/v1/source/a/roadmap.pptx",
      byteSize: 4,
      modifiedAt: 100,
    });
    const read = vi.fn(() => {
      throw new ManagedAttachmentUnavailableError(
        "missing",
        "attachments/v1/source/a/roadmap.pptx",
      );
    });
    const failedPath = join(directory, "broken.on-track-backup");

    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: failedPath,
        attachmentStore: { read },
      }),
    ).rejects.toBeInstanceOf(ManagedAttachmentUnavailableError);
    expect(read).toHaveBeenCalledTimes(1);
    expect(existsSync(failedPath)).toBe(false);
  });

  it.each(
    [
      ["table", "CREATE TABLE sqliteXstash (body TEXT)"],
      ["view", "CREATE VIEW sqliteXview AS SELECT body FROM notes"],
      ["index", "CREATE INDEX sqliteXindex ON notes(body)"],
      [
        "trigger",
        "CREATE TRIGGER sqliteXtrigger AFTER INSERT ON notes BEGIN UPDATE chats SET title = NEW.body; END",
      ],
    ].flatMap(([kind, sql]) => [
      { kind, sql, reserved: false },
      { kind, sql, reserved: true },
    ]),
  )(
    "rejects hidden $kind (reserved=$reserved) before preview or preparation can mutate data",
    async ({ sql, reserved }) => {
      const bundlePath = join(directory, "hidden.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: { read: vi.fn() },
      });
      mutateBundle(bundlePath, (database) => database.exec(sql));
      if (reserved) {
        // Equal-length byte patching models an external SQLite file; SQLite's
        // CREATE statement normally prohibits reserved object names.
        const bytes = readFileSync(bundlePath);
        for (
          let offset = bytes.indexOf("sqliteX");
          offset >= 0;
          offset = bytes.indexOf("sqliteX", offset + 7)
        ) {
          bytes[offset + 6] = "_".charCodeAt(0);
        }
        writeFileSync(bundlePath, bytes);
      }
      const original = readFileSync(bundlePath);
      expect(() => validateSqliteBackupBundle(bundlePath)).toThrow(
        SqliteBackupBundleValidationError,
      );
      const workspace = createRestoreWorkspace(directory, "hidden");
      expect(() =>
        prepareSqliteBackupBundle({
          bundlePath,
          workspace,
          selection: ["chat-a"],
        }),
      ).toThrow(SqliteBackupBundleValidationError);
      expect(existsSync(workspace.stagingDirectory)).toBe(false);
      expect(readFileSync(bundlePath)).toEqual(original);
      expect(
        sourceDatabase.prepare("SELECT body FROM notes").pluck().all(),
      ).toEqual(["Plan"]);
      expect(
        sourceDatabase.prepare("SELECT title FROM chats").pluck().get(),
      ).toBe("Roadmap");
    },
  );

  it.each([
    ["owner", "tbl_name = 'chats'"],
    ["name", "name = 'sqlite_autoindex__on_track_bundle_files_9'"],
    ["SQL", "sql = ''"],
  ])(
    "rejects a forged internal index %s before accepting a bundle",
    async (_field, assignment) => {
      const bundlePath = join(directory, "forged-index.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: { read: vi.fn() },
      });
      mutateBundle(bundlePath, (database) => {
        database.unsafeMode(true);
        database.pragma("writable_schema = ON");
        database.exec(
          `UPDATE sqlite_schema SET ${assignment} WHERE name = 'sqlite_autoindex__on_track_bundle_files_1'`,
        );
      });
      expect(() => validateSqliteBackupBundle(bundlePath)).toThrow(
        SqliteBackupBundleValidationError,
      );
    },
  );

  it("rejects a hidden trigger before a selected export can execute it", async () => {
    sourceDatabase.exec(`
      INSERT INTO chats (id,title,accent,created_at,updated_at) VALUES ('excluded','Private','ocean',1,1);
      CREATE TRIGGER sqliteXabort BEFORE DELETE ON chats BEGIN SELECT RAISE(ABORT, 'UNTRUSTED_TRIGGER_EXECUTED'); END;
    `);
    const destinationPath = join(directory, "unsafe-export.on-track-backup");
    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath,
        selection: ["chat-a"],
        attachmentStore: { read: vi.fn() },
      }),
    ).rejects.toThrow(/schema objects/i);
    expect(existsSync(destinationPath)).toBe(false);
    expect(
      sourceDatabase.prepare("SELECT count(*) FROM chats").pluck().get(),
    ).toBe(2);
  });

  it("rejects hidden schema objects in a prepared database before activation", async () => {
    const bundlePath = join(
      directory,
      "valid-before-preparation.on-track-backup",
    );
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: { read: vi.fn() },
    });
    const closeDatabase = vi.fn();
    const openRestoredDatabase = vi.fn();
    const coordinator = new ManagedRestoreCoordinator({
      dataDirectory: directory,
      databasePath: sourcePath,
      closeDatabase,
      openDatabase: openRestoredDatabase,
    });
    const workspace = coordinator.createWorkspace();
    const prepared = prepareSqliteBackupBundle({ bundlePath, workspace });
    mutateBundle(prepared.candidateDatabasePath, (database) =>
      database.exec(
        "CREATE TRIGGER sqliteXtrigger AFTER INSERT ON notes BEGIN UPDATE chats SET title = NEW.body; END",
      ),
    );
    expect(() =>
      validatePreparedSqliteBackupDatabase(prepared.candidateDatabasePath),
    ).toThrow(/schema objects/i);
    const liveAttachment = join(
      directory,
      "attachments",
      "v1",
      "live",
      "attachment-a",
    );
    mkdirSync(liveAttachment, { recursive: true });
    const attachmentPath = join(liveAttachment, "private.txt");
    writeFileSync(attachmentPath, "PRIVATE_ATTACHMENT_SENTINEL");
    expect(() => coordinator.activate(workspace.restoreId)).toThrow(
      /schema objects/i,
    );
    expect(closeDatabase).not.toHaveBeenCalled();
    expect(openRestoredDatabase).not.toHaveBeenCalled();
    expect(readFileSync(attachmentPath, "utf8")).toBe(
      "PRIVATE_ATTACHMENT_SENTINEL",
    );
    expect(
      sourceDatabase.prepare("SELECT body FROM notes").pluck().all(),
    ).toEqual(["Plan"]);
    expect(existsSync(workspace.installedNamespacePath)).toBe(false);
  });

  it("rejects raw SQLite, schema additions, payload tampering, and declared limit violations", async () => {
    const rawPath = join(directory, "raw.sqlite");
    await sourceDatabase.backup(rawPath);
    expect(() => validateSqliteBackupBundle(rawPath)).toThrow(
      SqliteBackupBundleValidationError,
    );

    insertAttachment(sourceDatabase, {
      id: "attachment-a",
      filename: "deck.pptx",
      storagePath: "attachments/v1/source/a/deck.pptx",
      byteSize: 4,
      modifiedAt: 100,
    });
    const originalPath = join(directory, "original.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: originalPath,
      attachmentStore: {
        read: () => ({
          content: Buffer.from("deck"),
          byteSize: 4,
          modifiedAt: 100,
        }),
      },
    });

    const extraSchemaPath = copyBundle(originalPath, directory, "extra");
    mutateBundle(extraSchemaPath, (database) =>
      database.exec("CREATE TABLE attacker_controlled (value TEXT)"),
    );
    expect(() => validateSqliteBackupBundle(extraSchemaPath)).toThrow(
      /schema objects/i,
    );

    const extraColumnPath = copyBundle(originalPath, directory, "column");
    mutateBundle(extraColumnPath, (database) =>
      database.exec("ALTER TABLE notes ADD COLUMN attacker_controlled TEXT"),
    );
    expect(() => validateSqliteBackupBundle(extraColumnPath)).toThrow(
      /columns.*notes/i,
    );

    const alteredIndexPath = copyBundle(
      originalPath,
      directory,
      "altered-index",
    );
    mutateBundle(alteredIndexPath, (database) =>
      database.exec(`
        DROP INDEX chats_activity_idx;
        CREATE INDEX chats_activity_idx ON chats(updated_at, id)
          WHERE updated_at >= 0;
      `),
    );
    expect(() => validateSqliteBackupBundle(alteredIndexPath)).toThrow(
      /definition.*chats_activity_idx/i,
    );

    const alteredMigrationPath = copyBundle(
      originalPath,
      directory,
      "altered-migration",
    );
    mutateBundle(alteredMigrationPath, (database) =>
      database.exec(`
        UPDATE __drizzle_migrations
        SET created_at = created_at + 1
        WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations);
      `),
    );
    expect(() => validateSqliteBackupBundle(alteredMigrationPath)).toThrow(
      /migration metadata/i,
    );

    const malformedMigrationPath = copyBundle(
      originalPath,
      directory,
      "malformed-migration",
    );
    mutateBundle(malformedMigrationPath, (database) =>
      database.exec(
        "UPDATE __drizzle_migrations SET hash = 'not-a-sha256' WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)",
      ),
    );
    expect(() => validateSqliteBackupBundle(malformedMigrationPath)).toThrow(
      /migration metadata/i,
    );

    const missingPayloadPath = copyBundle(originalPath, directory, "missing");
    mutateBundle(missingPayloadPath, (database) =>
      database.exec("DELETE FROM _on_track_bundle_files"),
    );
    expect(() => validateSqliteBackupBundle(missingPayloadPath)).toThrow(
      /attachment count/i,
    );

    const understatedCountPath = copyBundle(
      originalPath,
      directory,
      "understated-count",
    );
    mutateBundle(understatedCountPath, (database) =>
      database.exec(
        "UPDATE _on_track_bundle SET attachment_count = 0, total_bytes = 0",
      ),
    );
    expect(() =>
      validateSqliteBackupBundle(understatedCountPath, {
        maximumAttachmentCount: 0,
        maximumTotalAttachmentBytes: 0,
      }),
    ).toThrow(/attachment count/i);

    const tamperedPath = copyBundle(originalPath, directory, "tampered");
    mutateBundle(tamperedPath, (database) =>
      database
        .prepare("UPDATE _on_track_bundle_files SET content = ?, byte_size = ?")
        .run(Buffer.from("evil"), 4),
    );
    expect(() => validateSqliteBackupBundle(tamperedPath)).toThrow(/SHA-256/i);

    expect(() =>
      validateSqliteBackupBundle(originalPath, {
        maximumAttachmentCount: 0,
      }),
    ).toThrow(/attachment count/i);
    expect(() =>
      validateSqliteBackupBundle(originalPath, {
        maximumTotalAttachmentBytes: 3,
      }),
    ).toThrow(/total attachment bytes/i);
    expect(() =>
      validateSqliteBackupBundle(originalPath, {
        maximumBundleBytes: 100,
      }),
    ).toThrow(/bundle size/i);
  }, 15_000);

  it("rejects unsafe envelopes, destinations, and invalid limit configuration", async () => {
    const notSqlite = join(directory, "not-sqlite.on-track-backup");
    writeFileSync(notSqlite, Buffer.alloc(128, 1));
    expect(() => validateSqliteBackupBundle(notSqlite)).toThrow(
      /SQLite file signature/i,
    );
    expect(() =>
      validateSqliteBackupBundle("relative.on-track-backup"),
    ).toThrow(/absolute/i);
    expect(() =>
      validateSqliteBackupBundle(notSqlite, {
        maximumChangedReadRetries: -1,
      }),
    ).toThrow(/limit/i);

    const existingDestination = join(directory, "existing.on-track-backup");
    writeFileSync(existingDestination, "occupied");
    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: existingDestination,
        attachmentStore: {
          read: () => {
            throw new Error("unexpected read");
          },
        },
      }),
    ).rejects.toThrow(/already exists/i);
    expect(readFileSync(existingDestination, "utf8")).toBe("occupied");
  });

  it.runIf(process.platform !== "win32")(
    "does not follow a dangling bundle destination symlink",
    async () => {
      const redirectedPath = join(directory, "redirected.sqlite");
      const bundlePath = join(directory, "dangling.on-track-backup");
      symlinkSync(redirectedPath, bundlePath);

      await expect(
        createSqliteBackupBundle({
          sourceDatabase,
          destinationPath: bundlePath,
          attachmentStore: {
            read: () => {
              throw new Error("an empty snapshot must not read attachments");
            },
          },
        }),
      ).rejects.toThrow(/destination/i);
      expect(existsSync(redirectedPath)).toBe(false);
      expect(existsSync(bundlePath)).toBe(false);
      expect(() => unlinkSync(bundlePath)).not.toThrow();
    },
  );

  it.each([
    {
      name: "missing foreign key",
      schema: { attachmentForeignKey: false },
      expected: /foreign keys.*note_attachments/i,
    },
    {
      name: "misdirected index",
      schema: { attachmentIndexColumns: "id" },
      expected: /indexes.*note_attachments/i,
    },
    {
      name: "missing checks",
      schema: { includeChecks: false },
      expected: /definition/i,
    },
    {
      name: "fake default checks",
      schema: { fakeMetadataChecks: true },
      expected: /definition/i,
    },
    {
      name: "missing path uniqueness",
      schema: { uniqueStoragePath: false },
      expected: /schema objects/i,
    },
  ])(
    "rejects a lookalike schema with $name",
    async ({ name, schema, expected }) => {
      const lookalikePath = join(
        directory,
        `${name.replaceAll(" ", "-")}.sqlite`,
      );
      const lookalike = createMetadataOnlyCurrentDatabase(
        lookalikePath,
        schema,
      );
      try {
        await expect(
          createSqliteBackupBundle({
            sourceDatabase: lookalike,
            destinationPath: join(directory, `${name}.on-track-backup`),
            attachmentStore: {
              read: () => {
                throw new Error("an empty snapshot must not read attachments");
              },
            },
          }),
        ).rejects.toThrow(expected);
      } finally {
        lookalike.close();
      }
    },
    // Includes schema setup, a real online backup, and durable disk writes.
    // Preserve the existing larger Windows allowance for native ACL checks.
    process.platform === "win32" ? 30_000 : 15_000,
  );

  it("rejects unsupported manifests, foreign-key damage, and inconsistent managed reads", async () => {
    insertAttachment(sourceDatabase, {
      id: "attachment-a",
      filename: "deck.pptx",
      storagePath: "attachments/v1/source/a/deck.pptx",
      byteSize: 4,
      modifiedAt: 100,
    });
    const countLimitedPath = join(directory, "count-limited.on-track-backup");
    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: countLimitedPath,
        attachmentStore: {
          read: () => ({
            content: Buffer.from("deck"),
            byteSize: 4,
            modifiedAt: 100,
          }),
        },
        limits: { maximumAttachmentCount: 0 },
      }),
    ).rejects.toThrow(/attachment count/i);
    expect(existsSync(countLimitedPath)).toBe(false);

    const failedPath = join(directory, "inconsistent.on-track-backup");
    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: failedPath,
        attachmentStore: {
          read: () => ({
            content: Buffer.from("bad"),
            byteSize: 4,
            modifiedAt: 100,
          }),
        },
      }),
    ).rejects.toThrow(/read is invalid/i);
    expect(existsSync(failedPath)).toBe(false);

    const originalPath = join(directory, "valid.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: originalPath,
      attachmentStore: {
        read: () => ({
          content: Buffer.from("deck"),
          byteSize: 4,
          modifiedAt: 100,
        }),
      },
    });
    const unsupported = copyBundle(originalPath, directory, "unsupported");
    mutateBundle(unsupported, (database) =>
      database.exec("UPDATE _on_track_bundle SET format_version = 2"),
    );
    expect(() => validateSqliteBackupBundle(unsupported)).toThrow(
      /version is unsupported/i,
    );

    const invalidTimestamp = copyBundle(
      originalPath,
      directory,
      "invalid-timestamp",
    );
    mutateBundle(invalidTimestamp, (database) =>
      database.exec("UPDATE chats SET created_at = 'not-a-timestamp'"),
    );
    expect(() => validateSqliteBackupBundle(invalidTimestamp)).toThrow(
      /project creation time/i,
    );

    const invalidMediaType = copyBundle(
      originalPath,
      directory,
      "invalid-media-type",
    );
    mutateBundle(invalidMediaType, (database) =>
      database
        .prepare("UPDATE note_attachments SET media_type = ?")
        .run("text/plain\r\nx-injected: value"),
    );
    expect(() => validateSqliteBackupBundle(invalidMediaType)).toThrow(
      /attachment metadata/i,
    );

    const unsafeFilename = copyBundle(
      originalPath,
      directory,
      "unsafe-filename",
    );
    mutateBundle(unsafeFilename, (database) =>
      database
        .prepare("UPDATE note_attachments SET filename = ?")
        .run("../deck.pptx"),
    );
    expect(() => validateSqliteBackupBundle(unsafeFilename)).toThrow(
      /attachment metadata/i,
    );

    const missingManifest = copyBundle(originalPath, directory, "no-manifest");
    mutateBundle(missingManifest, (database) =>
      database.exec("DELETE FROM _on_track_bundle"),
    );
    expect(() => validateSqliteBackupBundle(missingManifest)).toThrow(
      /manifest must contain exactly one row/i,
    );

    const foreignKeyDamage = copyBundle(originalPath, directory, "foreign-key");
    mutateBundle(foreignKeyDamage, (database) => {
      database.pragma("foreign_keys = OFF");
      database.exec(
        "INSERT INTO notes (id, chat_id, body, created_at) VALUES ('orphan', 'missing', '', 1)",
      );
    });
    expect(() => validateSqliteBackupBundle(foreignKeyDamage)).toThrow(
      /foreign-key check/i,
    );
  });

  it("rejects a canonical bundle with more than ten attachments on one note", async () => {
    const bundlePath = join(directory, "too-many.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("an empty snapshot must not read attachments");
        },
      },
    });
    mutateBundle(bundlePath, (database) => {
      const insertAttachmentRow = database.prepare(
        `INSERT INTO note_attachments
         (id, note_id, filename, media_type, storage_path, byte_size, modified_at, created_at)
         VALUES (?, 'note-a', ?, 'application/octet-stream', ?, 0, 1, 1)`,
      );
      const insertPayload = database.prepare(
        `INSERT INTO _on_track_bundle_files
         (attachment_id, byte_size, modified_at, sha256, content)
         VALUES (?, 0, 1, ?, ?)`,
      );
      const insertRows = database.transaction(() => {
        for (let index = 0; index < 11; index += 1) {
          const id = `attachment-${index}`;
          insertAttachmentRow.run(
            id,
            `file-${index}.txt`,
            `attachments/v1/source/${id}/file-${index}.txt`,
          );
          insertPayload.run(
            id,
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            Buffer.alloc(0),
          );
        }
        database.exec(
          "UPDATE _on_track_bundle SET attachment_count = 11, total_bytes = 0",
        );
      });
      insertRows();
    });

    expect(() => validateSqliteBackupBundle(bundlePath)).toThrow(
      /attachments per message/i,
    );
  });

  it("exports and prepares a valid attachment-only message", async () => {
    sourceDatabase.exec("UPDATE notes SET body = '' WHERE id = 'note-a'");
    insertAttachment(sourceDatabase, {
      id: "attachment-only",
      filename: "context.txt",
      storagePath: "attachments/v1/source/attachment-only/context.txt",
      byteSize: 7,
      modifiedAt: 100,
    });
    const bundlePath = join(directory, "attachment-only.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => ({
          content: Buffer.from("context"),
          byteSize: 7,
          modifiedAt: 100,
        }),
      },
    });
    const workspace = createRestoreWorkspace(directory, "attachment-only");

    const prepared = prepareSqliteBackupBundle({ bundlePath, workspace });

    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(
        candidate
          .prepare("SELECT body FROM notes WHERE id = 'note-a'")
          .pluck()
          .get(),
      ).toBe("");
    } finally {
      candidate.close();
    }
  });

  it("rejects an empty message that owns no attachments", async () => {
    sourceDatabase.exec("UPDATE notes SET body = '' WHERE id = 'note-a'");

    await expect(
      createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: join(directory, "empty-message.on-track-backup"),
        attachmentStore: {
          read: () => {
            throw new Error("an empty snapshot must not read attachments");
          },
        },
      }),
    ).rejects.toThrow(/message metadata/i);
  });

  it("prepares a compact metadata-only candidate with generated restore paths", async () => {
    insertAttachment(sourceDatabase, {
      id: "attachment-a",
      filename: "quarterly roadmap.pptx",
      storagePath: "../../attacker-selected/location",
      byteSize: 4,
      modifiedAt: 1_725_000_000_123,
    });
    const bundlePath = join(directory, "restore.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => ({
          content: Buffer.from("deck"),
          byteSize: 4,
          modifiedAt: 1_725_000_000_123,
        }),
      },
    });
    const workspace = createRestoreWorkspace(directory, "restore-a");

    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace,
    });

    expect(prepared).toMatchObject({
      restoreId: "restore-a",
      attachmentNamespace: "restore-restore-a",
      candidateDatabasePath: workspace.candidateDatabasePath,
      candidateDataDirectory: workspace.candidateDataDirectory,
      stagedNamespacePath: workspace.stagedNamespacePath,
      installedNamespaceRelativePath: "attachments/v1/restore-restore-a",
    });
    expect(
      validatePreparedSqliteBackupDatabase(prepared.candidateDatabasePath),
    ).toBeUndefined();

    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    let storagePath: string;
    try {
      storagePath = candidate
        .prepare(
          "SELECT storage_path FROM note_attachments WHERE id = 'attachment-a'",
        )
        .pluck()
        .get() as string;
      expect(storagePath).toBe(
        "attachments/v1/restore-restore-a/attachment-a/quarterly roadmap.pptx",
      );
      expect(
        candidate
          .prepare(
            "SELECT name FROM sqlite_schema WHERE name LIKE '_on_track_bundle%'",
          )
          .all(),
      ).toEqual([]);
      expect(candidate.pragma("application_id", { simple: true })).toBe(0);
      expect(
        candidate
          .prepare(
            "SELECT 1 FROM pragma_table_info('note_attachments') WHERE name = 'content'",
          )
          .get(),
      ).toBeUndefined();
    } finally {
      candidate.close();
    }

    expect(
      readFileSync(
        join(
          prepared.stagedNamespacePath,
          "attachment-a",
          "quarterly roadmap.pptx",
        ),
      ),
    ).toEqual(Buffer.from("deck"));
    expect(() =>
      validatePreparedSqliteBackupRestore(
        prepared.candidateDatabasePath,
        prepared.candidateDataDirectory,
        prepared.installedNamespaceRelativePath,
      ),
    ).not.toThrow();

    unlinkSync(
      join(
        prepared.stagedNamespacePath,
        "attachment-a",
        "quarterly roadmap.pptx",
      ),
    );
    expect(() =>
      validatePreparedSqliteBackupRestore(
        prepared.candidateDatabasePath,
        prepared.candidateDataDirectory,
        prepared.installedNamespaceRelativePath,
      ),
    ).toThrow(/inventory/i);
  });

  it("prepares an empty namespace for a bundle without attachments", async () => {
    const bundlePath = join(directory, "empty.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("an empty snapshot must not read attachments");
        },
      },
    });
    const workspace = createRestoreWorkspace(directory, "restore-empty");

    const prepared = prepareSqliteBackupBundle({ bundlePath, workspace });

    expect(readdirSync(prepared.stagedNamespacePath)).toEqual([]);
    expect(
      validatePreparedSqliteBackupDatabase(prepared.candidateDatabasePath),
    ).toBeUndefined();
  });

  it("preserves project pin and message-collapse settings through export and restore preparation", async () => {
    sourceDatabase
      .prepare("UPDATE chats SET pinned_at = ? WHERE id = 'chat-a'")
      .run(1_725_000_100_000);
    sourceDatabase
      .prepare(
        "UPDATE chats SET collapse_long_messages = 0 WHERE id = 'chat-a'",
      )
      .run();
    const bundlePath = join(directory, "pinned.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
    });

    expect(validateSqliteBackupBundle(bundlePath)).toMatchObject({
      schemaVersion: SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "pinned"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate
          .prepare("SELECT pinned_at FROM chats WHERE id = 'chat-a'")
          .pluck()
          .get(),
      ).toBe(1_725_000_100_000);
      expect(
        candidate
          .prepare(
            "SELECT collapse_long_messages FROM chats WHERE id = 'chat-a'",
          )
          .pluck()
          .get(),
      ).toBe(0);
    } finally {
      candidate.close();
    }
  });

  it("preserves archived projects, attribution and attachment bytes through restore preparation", async () => {
    sourceDatabase.exec(
      "UPDATE chats SET archived_at = 123; UPDATE notes SET sender = 'Maya';",
    );
    insertAttachment(sourceDatabase, {
      id: "file",
      filename: "plan.txt",
      storagePath: "attachments/v1/source/file/plan.txt",
      byteSize: 4,
      modifiedAt: 1,
    });
    const bundlePath = join(directory, "archive.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => ({
          content: Buffer.from("Plan"),
          byteSize: 4,
          modifiedAt: 1,
        }),
      },
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "archive"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate
          .prepare("SELECT archived_at, pinned_at, updated_at FROM chats")
          .get(),
      ).toEqual({ archived_at: 123, pinned_at: null, updated_at: 1 });
      expect(candidate.prepare("SELECT body, sender FROM notes").get()).toEqual(
        { body: "Plan", sender: "Maya" },
      );
      const path = candidate
        .prepare("SELECT storage_path FROM note_attachments")
        .pluck()
        .get() as string;
      expect(
        readFileSync(join(prepared.candidateDataDirectory, path), "utf8"),
      ).toBe("Plan");
    } finally {
      candidate.close();
    }
  });

  it("strictly accepts schema-6 backups and migrates their projects unarchived", async () => {
    sourceDatabase.exec(
      "UPDATE chats SET pinned_at = 123; UPDATE notes SET sender = 'Maya';",
    );
    const bundlePath = join(directory, "schema-6.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
    });
    mutateBundle(bundlePath, (legacy) => {
      rewindToSchema7(legacy);
      legacy.exec(`ALTER TABLE chats DROP COLUMN archived_at;
      DELETE FROM __drizzle_migrations WHERE created_at = 1789027200000;
      UPDATE app_metadata SET schema_version = 6;
      UPDATE _on_track_bundle SET schema_version = 6;`);
    });
    expect(validateSqliteBackupBundle(bundlePath).schemaVersion).toBe(6);
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "schema-6"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate.prepare("SELECT archived_at, pinned_at FROM chats").get(),
      ).toEqual({ archived_at: null, pinned_at: 123 });
      expect(candidate.prepare("SELECT sender FROM notes").pluck().get()).toBe(
        "Maya",
      );
    } finally {
      candidate.close();
    }
  });

  it("preserves an 80-code-point participant sender through export and restore preparation", async () => {
    const sender = "😀".repeat(80);
    sourceDatabase
      .prepare("UPDATE notes SET sender = ? WHERE id = 'note-a'")
      .run(sender);
    const bundlePath = join(directory, "senders.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
    });

    expect(validateSqliteBackupBundle(bundlePath)).toMatchObject({
      schemaVersion: SQL_ON_TRACK_BACKUP_SCHEMA_VERSION,
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath,
      workspace: createRestoreWorkspace(directory, "senders"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate
          .prepare("SELECT sender FROM notes WHERE id = 'note-a'")
          .pluck()
          .get(),
      ).toBe(sender);
    } finally {
      candidate.close();
    }
  });

  it("rejects a bundle containing whitespace-only sender metadata", async () => {
    const bundlePath = join(directory, "invalid-sender.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
    });
    mutateBundle(bundlePath, (bundle) => {
      bundle.pragma("ignore_check_constraints = ON");
      bundle
        .prepare("UPDATE notes SET sender = ? WHERE id = 'note-a'")
        .run("\u00a0");
      bundle.pragma("ignore_check_constraints = OFF");
    });

    expect(() => validateSqliteBackupBundle(bundlePath)).toThrow(
      SqliteBackupBundleValidationError,
    );
  });

  it("strictly accepts a schema-5 bundle and migrates existing notes to You", async () => {
    const legacyPath = join(directory, "schema-5.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: legacyPath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
      createdAt: () => 100,
    });
    mutateBundle(legacyPath, (legacy) => {
      rewindToSchema7(legacy);
      legacy.exec(`
        ALTER TABLE chats DROP COLUMN archived_at;
        DELETE FROM __drizzle_migrations WHERE created_at = 1789027200000;
        ALTER TABLE notes DROP COLUMN sender;
        UPDATE app_metadata SET schema_version = 5 WHERE id = 1;
        UPDATE _on_track_bundle SET schema_version = 5 WHERE id = 1;
        DELETE FROM __drizzle_migrations WHERE created_at = 1788566400000;
      `);
    });

    expect(validateSqliteBackupBundle(legacyPath)).toMatchObject({
      schemaVersion: 5,
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath: legacyPath,
      workspace: createRestoreWorkspace(directory, "schema-5"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate
          .prepare("SELECT schema_version FROM app_metadata WHERE id = 1")
          .pluck()
          .get(),
      ).toBe(SQL_ON_TRACK_BACKUP_SCHEMA_VERSION);
      expect(
        candidate
          .prepare("SELECT sender FROM notes WHERE id = 'note-a'")
          .pluck()
          .get(),
      ).toBeNull();
    } finally {
      candidate.close();
    }
  });

  it("strictly accepts a schema-4 bundle and enables message collapsing during preparation", async () => {
    const legacyPath = join(directory, "schema-4.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: legacyPath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
      createdAt: () => 100,
    });
    mutateBundle(legacyPath, (legacy) => {
      rewindToSchema7(legacy);
      legacy.exec(`
        ALTER TABLE chats DROP COLUMN archived_at;
        DELETE FROM __drizzle_migrations WHERE created_at = 1789027200000;
        ALTER TABLE notes DROP COLUMN sender;
        ALTER TABLE chats DROP COLUMN collapse_long_messages;
        UPDATE app_metadata SET schema_version = 4 WHERE id = 1;
        UPDATE _on_track_bundle SET schema_version = 4 WHERE id = 1;
        DELETE FROM __drizzle_migrations
        WHERE created_at IN (1788523044823, 1788566400000);
      `);
    });

    expect(validateSqliteBackupBundle(legacyPath)).toMatchObject({
      schemaVersion: 4,
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath: legacyPath,
      workspace: createRestoreWorkspace(directory, "schema-4"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate
          .prepare("SELECT schema_version FROM app_metadata WHERE id = 1")
          .pluck()
          .get(),
      ).toBe(SQL_ON_TRACK_BACKUP_SCHEMA_VERSION);
      expect(
        candidate
          .prepare(
            "SELECT collapse_long_messages FROM chats WHERE id = 'chat-a'",
          )
          .pluck()
          .get(),
      ).toBe(1);
    } finally {
      candidate.close();
    }
  });

  it("preserves current labels and rejects an exact schema-2 bundle", async () => {
    sourceDatabase.exec(`
      UPDATE project_labels SET enabled = CASE WHEN id IN ('pin','attention','decision','risk') THEN 1 ELSE 0 END;
      INSERT INTO note_labels (note_id, chat_id, label) VALUES
        ('note-a', 'chat-a', 'pin'), ('note-a', 'chat-a', 'decision');
    `);
    const currentPath = join(directory, "labels.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: currentPath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
      createdAt: () => 100,
    });
    const currentPrepared = prepareSqliteBackupBundle({
      bundlePath: currentPath,
      workspace: createRestoreWorkspace(directory, "labels-current"),
    });
    const current = new Database(currentPrepared.candidateDatabasePath, {
      readonly: true,
    });
    expect(
      current
        .prepare(
          "SELECT id FROM project_labels WHERE enabled=1 AND id NOT IN ('pin','attention') ORDER BY id",
        )
        .pluck()
        .all(),
    ).toEqual(["decision", "risk"]);
    expect(
      current
        .prepare("SELECT label FROM note_labels ORDER BY label")
        .pluck()
        .all(),
    ).toEqual(["decision", "pin"]);
    current.close();

    const legacyPath = copyBundle(currentPath, directory, "labels-legacy");
    mutateBundle(legacyPath, (legacy) => {
      rewindToSchema7(legacy);
      legacy.exec(`
        DROP TABLE note_labels;
        DROP TABLE chat_enabled_labels;
        UPDATE app_metadata SET schema_version = 2;
        UPDATE _on_track_bundle SET schema_version = 2;
        DELETE FROM __drizzle_migrations WHERE created_at = 1788356400000;
      `);
    });
    expect(() => validateSqliteBackupBundle(legacyPath)).toThrow(
      /unsupported/i,
    );
    const legacyWorkspace = createRestoreWorkspace(directory, "labels-legacy");
    expect(() =>
      prepareSqliteBackupBundle({
        bundlePath: legacyPath,
        workspace: legacyWorkspace,
      }),
    ).toThrow(/unsupported/i);
    expect(existsSync(legacyWorkspace.stagingDirectory)).toBe(false);
  });

  it("strictly accepts a schema-3 bundle and migrates its prepared database", async () => {
    const legacyPath = join(directory, "schema-3.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: legacyPath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
      createdAt: () => 100,
    });
    mutateBundle(legacyPath, (legacy) => {
      rewindToSchema7(legacy);
      legacy.exec(`
        ALTER TABLE chats DROP COLUMN archived_at;
        DELETE FROM __drizzle_migrations WHERE created_at = 1789027200000;
        ALTER TABLE notes DROP COLUMN sender;
        ALTER TABLE chats DROP COLUMN collapse_long_messages;
        ALTER TABLE chats DROP COLUMN pinned_at;
        UPDATE app_metadata SET schema_version = 3 WHERE id = 1;
        UPDATE _on_track_bundle SET schema_version = 3 WHERE id = 1;
        DELETE FROM __drizzle_migrations
        WHERE created_at IN (1788516961034, 1788523044823, 1788566400000);
      `);
    });

    expect(validateSqliteBackupBundle(legacyPath)).toMatchObject({
      schemaVersion: 3,
    });
    const prepared = prepareSqliteBackupBundle({
      bundlePath: legacyPath,
      workspace: createRestoreWorkspace(directory, "schema-3"),
    });
    const candidate = new Database(prepared.candidateDatabasePath, {
      readonly: true,
    });
    try {
      expect(
        candidate
          .prepare("SELECT schema_version FROM app_metadata WHERE id = 1")
          .pluck()
          .get(),
      ).toBe(SQL_ON_TRACK_BACKUP_SCHEMA_VERSION);
      expect(
        candidate
          .prepare("SELECT pinned_at FROM chats WHERE id = 'chat-a'")
          .pluck()
          .get(),
      ).toBeNull();
      expect(
        candidate
          .prepare(
            "SELECT collapse_long_messages FROM chats WHERE id = 'chat-a'",
          )
          .pluck()
          .get(),
      ).toBe(1);
    } finally {
      candidate.close();
    }
  });

  it("rejects invalid persisted project pin values in a bundle", async () => {
    const bundlePath = join(directory, "invalid-pin.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
    });
    mutateBundle(bundlePath, (database) => {
      database.pragma("ignore_check_constraints = ON");
      database.exec("UPDATE chats SET pinned_at = -1");
    });

    expect(() => validateSqliteBackupBundle(bundlePath)).toThrow(
      /project pin time/i,
    );
  });

  it("rejects invalid persisted message-collapse preferences in a bundle", async () => {
    const bundlePath = join(directory, "invalid-collapse.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("no files");
        },
      },
    });
    mutateBundle(bundlePath, (database) => {
      database.pragma("ignore_check_constraints = ON");
      database.exec("UPDATE chats SET collapse_long_messages = 2");
    });

    expect(() => validateSqliteBackupBundle(bundlePath)).toThrow(
      /message collapse preference/i,
    );
  });

  it("rolls back activation when the installed attachment inventory changes", async () => {
    insertAttachment(sourceDatabase, {
      id: "attachment-a",
      filename: "roadmap.pptx",
      storagePath: "attachments/v1/source/a/roadmap.pptx",
      byteSize: 4,
      modifiedAt: 100,
    });
    const bundlePath = join(directory, "inventory.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => ({
          content: Buffer.from("deck"),
          byteSize: 4,
          modifiedAt: 100,
        }),
      },
    });

    const liveDataDirectory = join(directory, "live");
    mkdirSync(liveDataDirectory, { mode: 0o700 });
    const liveDatabasePath = join(liveDataDirectory, "on-track.sqlite");
    writeFileSync(liveDatabasePath, "old database", { mode: 0o600 });
    const restoreId = "123e4567-e89b-42d3-a456-426614174000";
    let installedFilePath = "";
    const coordinator = new ManagedRestoreCoordinator({
      dataDirectory: liveDataDirectory,
      databasePath: liveDatabasePath,
      restoreIdFactory: () => restoreId,
      closeDatabase: vi.fn(),
      openDatabase: vi.fn(),
      failpoint: (point) => {
        if (point === "after_candidate_opened") unlinkSync(installedFilePath);
      },
    });
    const workspace = coordinator.createWorkspace();
    const prepared = prepareSqliteBackupBundle({ bundlePath, workspace });
    installedFilePath = join(
      workspace.installedNamespacePath,
      "attachment-a",
      "roadmap.pptx",
    );

    expect(() => coordinator.activate(restoreId)).toThrow(/inventory/i);
    expect(readFileSync(liveDatabasePath, "utf8")).toBe("old database");
    expect(existsSync(workspace.installedNamespacePath)).toBe(false);
    expect(existsSync(prepared.restoreDirectory)).toBe(false);
  });

  it("rejects a preparation workspace whose namespace escapes its staging tree", async () => {
    const bundlePath = join(directory, "workspace.on-track-backup");
    await createSqliteBackupBundle({
      sourceDatabase,
      destinationPath: bundlePath,
      attachmentStore: {
        read: () => {
          throw new Error("an empty snapshot must not read attachments");
        },
      },
    });
    const workspace = createRestoreWorkspace(directory, "restore-a");
    const outside = join(directory, "outside");
    mkdirSync(outside, { mode: 0o700 });

    expect(() =>
      prepareSqliteBackupBundle({
        bundlePath,
        workspace: { ...workspace, stagedNamespacePath: outside },
      }),
    ).toThrow(/workspace paths/i);
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(workspace.candidateDatabasePath)).toBe(false);
  });

  it("removes generated preparation state when bundle validation fails", () => {
    const invalidBundlePath = join(directory, "invalid.on-track-backup");
    writeFileSync(invalidBundlePath, "not a backup bundle");
    const workspace = createRestoreWorkspace(directory, "restore-invalid");

    expect(() =>
      prepareSqliteBackupBundle({
        bundlePath: invalidBundlePath,
        workspace,
      }),
    ).toThrow(/SQLite file signature/i);
    expect(existsSync(workspace.stagingDirectory)).toBe(false);
  });

  it.runIf(process.platform !== "win32")(
    "removes all generated preparation state if candidate creation fails",
    async () => {
      insertAttachment(sourceDatabase, {
        id: "attachment-a",
        filename: "deck.pptx",
        storagePath: "attachments/v1/source/a/deck.pptx",
        byteSize: 4,
        modifiedAt: 100,
      });
      const bundlePath = join(directory, "failed.on-track-backup");
      await createSqliteBackupBundle({
        sourceDatabase,
        destinationPath: bundlePath,
        attachmentStore: {
          read: () => ({
            content: Buffer.from("deck"),
            byteSize: 4,
            modifiedAt: 100,
          }),
        },
      });
      const workspace = createRestoreWorkspace(directory, "restore-a");
      chmodSync(workspace.stagingDirectory, 0o500);

      expect(() =>
        prepareSqliteBackupBundle({
          bundlePath,
          workspace,
        }),
      ).toThrow();
      expect(existsSync(workspace.stagingDirectory)).toBe(false);
    },
  );

  it("publishes explicit conservative defaults", () => {
    expect(DEFAULT_SQLITE_BACKUP_BUNDLE_LIMITS).toEqual({
      maximumBundleBytes: 2 * 1024 * 1024 * 1024,
      maximumAttachmentCount: 10_000,
      maximumAttachmentBytes: 100 * 1024 * 1024,
      maximumTotalAttachmentBytes: 1024 * 1024 * 1024,
      maximumChangedReadRetries: 2,
    });
  });
});

// Change the current schema after migrations so a table rebuild cannot heal the
// deliberately missing constraint before export validates the fixture.
function createMetadataOnlyCurrentDatabase(
  path: string,
  options: {
    attachmentForeignKey?: boolean;
    attachmentIndexColumns?: string;
    fakeMetadataChecks?: boolean;
    includeChecks?: boolean;
    uniqueStoragePath?: boolean;
  },
): Database.Database {
  const database = openDatabase(path);
  if (options.attachmentIndexColumns) {
    database.exec(
      "DROP INDEX note_attachments_note_idx; CREATE INDEX note_attachments_note_idx ON note_attachments(id)",
    );
  } else if (options.uniqueStoragePath === false) {
    database.exec("DROP INDEX note_attachments_storage_path_unique");
  } else if (options.attachmentForeignKey === false) {
    const definitions = database
      .prepare(
        "SELECT sql FROM sqlite_schema WHERE tbl_name='note_attachments' AND sql IS NOT NULL ORDER BY type DESC",
      )
      .pluck()
      .all() as string[];
    database.exec("DROP TABLE note_attachments");
    for (const definition of definitions) {
      database.exec(
        definition
          .split("\n")
          .filter((line) => !line.includes("REFERENCES `notes`"))
          .join("\n"),
      );
    }
  } else {
    database.exec(`DROP TABLE app_metadata;
      CREATE TABLE app_metadata (id INTEGER PRIMARY KEY NOT NULL, schema_version INTEGER NOT NULL
      ${options.fakeMetadataChecks ? ", CONSTRAINT app_metadata_version_positive CHECK (1)" : ""});
      INSERT INTO app_metadata(id,schema_version) VALUES(1,15);`);
  }
  return database;
}

function insertAttachment(
  database: Database.Database,
  input: {
    id: string;
    filename: string;
    storagePath: string;
    byteSize: number;
    modifiedAt: number;
  },
): void {
  database
    .prepare(
      `INSERT INTO note_attachments
       (id, note_id, filename, media_type, storage_path, byte_size, modified_at, created_at)
       VALUES (?, 'note-a', ?, 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ?, ?, ?, 1)`,
    )
    .run(
      input.id,
      input.filename,
      input.storagePath,
      input.byteSize,
      input.modifiedAt,
    );
}

function copyBundle(source: string, directory: string, name: string): string {
  const destination = join(directory, `${name}.on-track-backup`);
  writeFileSync(destination, readFileSync(source));
  return destination;
}

function mutateBundle(
  path: string,
  mutation: (database: Database.Database) => void,
): void {
  const database = new Database(path);
  try {
    mutation(database);
  } finally {
    database.close();
  }
}

function createRestoreWorkspace(directory: string, restoreId: string) {
  const stagingDirectory = join(directory, `.on-track-restore-${restoreId}`);
  const attachmentNamespace = `restore-${restoreId}`;
  const candidateDataDirectory = join(stagingDirectory, "data");
  const stagedNamespacePath = join(
    candidateDataDirectory,
    "attachments",
    "v1",
    attachmentNamespace,
  );
  mkdirSync(stagedNamespacePath, { recursive: true, mode: 0o700 });
  return {
    restoreId,
    attachmentNamespace,
    stagingDirectory,
    candidateDatabasePath: join(stagingDirectory, "candidate.sqlite"),
    candidateDataDirectory,
    stagedNamespacePath,
    installedNamespaceRelativePath: `attachments/v1/restore-${restoreId}`,
  };
}
