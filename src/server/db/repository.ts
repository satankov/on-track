import type {
  DateRange,
  HistoryRequest,
  HistoryCursor,
} from "../../domain/workspace-search.js";
import { DraftRepository } from "./drafts.js";
import { randomUUID } from "node:crypto";
import {
  copyNote,
  detachNoteOrigins,
  moveNote,
  BatchContentsChangedError,
  type PreparedAttachment,
} from "./batch-notes.js";
import {
  storedAccent,
  type AccentStyle,
  type StoredNeutral,
} from "./project-accent.js";
import {
  insertProjectLabel,
  readProjectLabels,
  saveProjectLabels,
  seedProjectLabels,
  InvalidLabelConfigurationError,
} from "./project-labels.js";
import type { LabelConfiguration, ProjectLabel } from "../../domain/labels.js";
import type { TaskStatus, TaskStatusChange } from "../../domain/task-status.js";
import { readNoteLabelFields } from "./message-label-transfer.js";
import type Database from "better-sqlite3";

import type {
  Chat,
  DashboardTask,
  Note,
  NoteAttachment,
  ProjectPinState,
  ProjectArchiveState,
  StoredNoteAttachment,
} from "../../domain/types.js";
import {
  PERMANENT_LABELS,
  type Accent,
  type AccentFamily,
  type ConfigurableLabel,
  type BatchNotesInput,
  type EditMetadata,
  type Label,
} from "../../domain/validation.js";

interface ChatRow {
  project_id: string | null;
  effective_accent: AccentFamily;
  effective_accent_style: AccentStyle;
  effective_accent_neutral: StoredNeutral;
  origin_id: string | null;
  source_chat_id: string | null;
  source_note_id: string | null;
  source_note_created_at: number | null;
  source_note_position_id: string | null;
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
  pinned_at: number | null;
  manual_alert: 0 | 1;
  collapse_long_messages: 0 | 1;
  label_configuration_revision: number;
}

interface ChatSidebarSummary {
  latestAttentionAt: number | null;
  nextAttentionAt: number | null;
}

interface NoteRow {
  id: string;
  chat_id: string;
  body: string;
  sender: string | null;
  created_at: number;
  task_status: TaskStatus | null;
}

interface NoteAttachmentRow {
  id: string;
  note_id: string;
  filename: string;
  media_type: string;
  storage_path: string;
  byte_size: number;
  modified_at: number;
  created_at: number;
}

function toChat(
  row: ChatRow,
  definitions: ProjectLabel[] = [],
  summary: ChatSidebarSummary = {
    latestAttentionAt: null,
    nextAttentionAt: null,
  },
): Chat {
  return {
    id: row.id,
    title: row.title,
    accent:
      row.effective_accent_neutral !== "none"
        ? row.effective_accent_neutral
        : row.effective_accent_style === "gradient"
          ? `${row.effective_accent}-gradient`
          : row.effective_accent,
    projectId: row.project_id,
    origin:
      row.origin_id == null
        ? null
        : {
            sourceChatId: row.source_chat_id,
            sourceNoteId: row.source_note_id,
            sourceNoteCreatedAt: row.source_note_created_at,
            sourceNotePositionId: row.source_note_position_id,
          },
    enabledLabels: definitions
      .filter(
        (label) =>
          label.enabled && !PERMANENT_LABELS.includes(label.id as never),
      )
      .map((label) => label.id as ConfigurableLabel),
    labelDefinitions: definitions,
    labelConfigurationRevision: row.label_configuration_revision,
    collapseLongMessages: row.collapse_long_messages === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    pinnedAt: row.pinned_at,
    manualAlert: row.manual_alert === 1,
    ...summary,
  };
}

function toAttachment(row: NoteAttachmentRow): NoteAttachment {
  return {
    id: row.id,
    noteId: row.note_id,
    filename: row.filename,
    mediaType: row.media_type,
    byteSize: row.byte_size,
    modifiedAt: row.modified_at,
    createdAt: row.created_at,
    status: "available",
  };
}

function toStoredAttachment(row: NoteAttachmentRow): StoredNoteAttachment {
  return {
    ...toAttachment(row),
    storagePath: row.storage_path,
  };
}

function toNote(
  row: NoteRow,
  attachments: NoteAttachment[] = [],
  labelFields: Pick<Note, "labels" | "labelSnapshots"> = { labels: [] },
): Note {
  return {
    id: row.id,
    chatId: row.chat_id,
    body: row.body,
    sender: row.sender,
    createdAt: row.created_at,
    taskStatus: row.task_status,
    ...labelFields,
    attachments,
  };
}

export class ArchivedProjectPinError extends Error {
  constructor() {
    super("Restore this project before pinning it.");
  }
}

export class NoteBodyConflictError extends Error {}

export class TaskStatusConflictError extends Error {
  constructor(readonly taskStatus: TaskStatus | null) {
    super(
      "This task changed in another window. Review its current status before choosing again.",
    );
  }
}

export class InvalidAttachmentSelectionError extends Error {
  constructor() {
    super("An attachment selection does not belong to this message.");
    this.name = "InvalidAttachmentSelectionError";
  }
}

export class InvalidSubthreadError extends Error {
  constructor() {
    super("Please check the subthread source and settings.");
  }
}

const CHAT_SELECT = `SELECT chats.*, COALESCE(root.accent, chats.accent) AS effective_accent,
  COALESCE(root.accent_style, chats.accent_style) AS effective_accent_style,
  COALESCE(root.accent_neutral, chats.accent_neutral) AS effective_accent_neutral,
  origin.chat_id AS origin_id, origin.source_chat_id, origin.source_note_id,
  COALESCE(source_note.created_at, origin.source_note_created_at) AS source_note_created_at, origin.source_note_position_id
  FROM chats LEFT JOIN chats AS root ON root.id = chats.project_id
  LEFT JOIN subthread_origins AS origin ON origin.chat_id = chats.id
  LEFT JOIN notes AS source_note ON source_note.id = origin.source_note_id`;

const ACTIVE_DASHBOARD_SOURCES = `FROM notes
  JOIN chats AS owner ON owner.id = notes.chat_id
  JOIN chats AS root ON root.id = COALESCE(owner.project_id, owner.id)
  WHERE owner.archived_at IS NULL AND root.archived_at IS NULL`;

export class SqliteChatRepository {
  readonly drafts: DraftRepository;
  constructor(private readonly database: Database.Database) {
    this.drafts = new DraftRepository(database);
  }

  createChat(input: {
    id: string;
    title: string;
    accent: Accent;
    now: number;
  }): Chat {
    const create = this.database.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO chats (id, title, accent, accent_style, accent_neutral, created_at, updated_at)
           VALUES (@id, @title, @accent, @accent_style, @accent_neutral, @now, @now)`,
        )
        .run({ ...input, ...storedAccent(input.accent) });
      seedProjectLabels(this.database, input.id);
    });
    create();

    return this.getChat(input.id, input.now)!;
  }

  createSubthread(
    sourceId: string,
    input: { id: string; title: string; sourceNoteId?: string; now: number },
  ): Chat | undefined {
    return this.database.transaction(() => {
      const source = this.getChat(sourceId, input.now);
      if (!source) return undefined;
      const root = source.projectId
        ? this.getChat(source.projectId, input.now)
        : source;
      if (!root || root.projectId != null) throw new InvalidSubthreadError();
      if (
        input.sourceNoteId !== undefined &&
        !this.database
          .prepare("SELECT 1 FROM notes WHERE id = ? AND chat_id = ?")
          .get(input.sourceNoteId, sourceId)
      )
        throw new InvalidSubthreadError();
      this.database
        .prepare(
          `INSERT INTO chats (id, title, accent, accent_style, accent_neutral, created_at, updated_at, project_id, collapse_long_messages)
        VALUES (@id, @title, @accent, @accent_style, @accent_neutral, @now, @now, @projectId, @collapseLongMessages)`,
        )
        .run({
          id: input.id,
          title: input.title,
          now: input.now,
          ...storedAccent(root.accent),
          projectId: root.id,
          collapseLongMessages: Number(root.collapseLongMessages),
        });
      for (const label of readProjectLabels(this.database, root.id))
        insertProjectLabel(this.database, input.id, {
          ...label,
          id: label.builtin ? label.id : `custom-${randomUUID()}`,
        });
      if (input.sourceNoteId !== undefined)
        this.database
          .prepare(
            "INSERT INTO subthread_origins (chat_id, source_chat_id, source_note_id, source_note_created_at, source_note_position_id) SELECT ?, ?, id, created_at, id FROM notes WHERE id = ?",
          )
          .run(input.id, sourceId, input.sourceNoteId);
      return this.getChat(input.id, input.now)!;
    })();
  }

  listProjectChats(id: string, now = Date.now()): Chat[] | undefined {
    const chat = this.getChat(id, now);
    if (!chat) return undefined;
    const rootId = chat.projectId ?? chat.id;
    return this.listChats(now).filter(
      (candidate) => candidate.id === rootId || candidate.projectId === rootId,
    );
  }

  listChats(now = Date.now()): Chat[] {
    const rows = this.database
      .prepare(
        `${CHAT_SELECT}
         ORDER BY chats.archived_at IS NOT NULL ASC,
                  chats.archived_at DESC,
                  chats.pinned_at IS NULL ASC,
                  chats.pinned_at DESC,
                  CASE WHEN chats.pinned_at IS NULL AND chats.archived_at IS NULL THEN chats.updated_at END DESC,
                  chats.id ASC`,
      )
      .all() as ChatRow[];
    const labelsByChat = this.listDefinitionsForChats(
      rows.map((row) => row.id),
    );
    const summariesByChat = this.listSidebarSummariesForChats(
      rows.map((row) => row.id),
      now,
    );
    return rows.map((row) =>
      toChat(row, labelsByChat.get(row.id) ?? [], summariesByChat.get(row.id)),
    );
  }

  listDashboardTasks(): DashboardTask[] {
    const tasks = this.database
      .prepare<[], Omit<DashboardTask, "attention"> & { attention: number }>(
        `SELECT notes.id, notes.chat_id AS chatId, root.id AS projectId,
                substr(notes.body, 1, 512) AS body, notes.created_at AS createdAt,
                notes.task_status AS taskStatus,
                EXISTS(SELECT 1 FROM note_labels
                       WHERE note_id = notes.id AND label = 'attention') AS attention,
                (SELECT filename FROM note_attachments WHERE note_id = notes.id
                 ORDER BY position IS NULL, position, created_at, id LIMIT 1) AS firstFilename,
                (SELECT COUNT(*) FROM note_attachments WHERE note_id = notes.id) AS fileCount
         ${ACTIVE_DASHBOARD_SOURCES} AND notes.task_status IS NOT NULL`,
      )
      .all();
    return tasks.map((task) => ({
      ...task,
      attention: Boolean(task.attention),
    }));
  }

  locateDashboardSource(noteId: string): { chatId: string } | undefined {
    return this.database
      .prepare<[string], { chatId: string }>(
        `SELECT notes.chat_id AS chatId ${ACTIVE_DASHBOARD_SOURCES} AND notes.id = ?`,
      )
      .get(noteId);
  }

  getChat(
    id: string,
    now = Date.now(),
    includeAttention = true,
  ): Chat | undefined {
    const row = this.database
      .prepare(`${CHAT_SELECT} WHERE chats.id = ?`)
      .get(id) as ChatRow | undefined;
    if (!row) return undefined;
    return toChat(
      row,
      readProjectLabels(this.database, id),
      includeAttention
        ? this.listSidebarSummariesForChats([id], now).get(id)
        : undefined,
    );
  }

  updateChat(
    id: string,
    input: {
      title?: string;
      accent?: Accent;
      enabledLabels?: ConfigurableLabel[];
      labelConfiguration?: LabelConfiguration;
      collapseLongMessages?: boolean;
      now: number;
    },
  ): Chat | undefined {
    const update = this.database.transaction(() => {
      if (
        input.accent !== undefined &&
        this.getChat(id, input.now)?.projectId != null
      )
        throw new InvalidSubthreadError();
      const result = this.database
        .prepare(
          `UPDATE chats
           SET title = COALESCE(@title, title),
               accent = COALESCE(@accent, accent),
               accent_style = COALESCE(@accent_style, accent_style),
               accent_neutral = COALESCE(@accent_neutral, accent_neutral),
               collapse_long_messages = COALESCE(
                 @collapseLongMessages,
                 collapse_long_messages
               ),
               updated_at = CASE WHEN (@title IS NOT NULL AND @title != title)
                 OR (@accent IS NOT NULL AND (@accent != accent OR @accent_style != accent_style OR @accent_neutral != accent_neutral))
                 OR (@collapseLongMessages IS NOT NULL AND @collapseLongMessages != collapse_long_messages) THEN @now ELSE updated_at END
           WHERE id = @id`,
        )
        .run({
          id,
          title: input.title ?? null,
          ...(input.accent === undefined
            ? { accent: null, accent_style: null, accent_neutral: null }
            : storedAccent(input.accent)),
          collapseLongMessages:
            input.collapseLongMessages === undefined
              ? null
              : Number(input.collapseLongMessages),
          now: input.now,
        });
      if (result.changes === 0) return false;
      if (input.labelConfiguration !== undefined)
        saveProjectLabels(this.database, id, input.labelConfiguration);
      if (input.enabledLabels !== undefined) {
        const definitions = readProjectLabels(this.database, id);
        if (
          input.enabledLabels.some(
            (label) =>
              !definitions.some((definition) => definition.id === label),
          )
        )
          throw new InvalidLabelConfigurationError();
        saveProjectLabels(this.database, id, {
          revision: this.getChat(id)!.labelConfigurationRevision!,
          labels: definitions.map((label) => ({
            id: label.id,
            name: label.name,
            symbol: label.symbol,
            enabled: label.builtin
              ? PERMANENT_LABELS.includes(label.id as never) ||
                input.enabledLabels!.includes(label.id as ConfigurableLabel)
              : label.enabled,
          })),
        });
      }
      return true;
    });

    return update() ? this.getChat(id, input.now) : undefined;
  }

  setChatAlert(id: string, manualAlert: boolean): boolean {
    return (
      this.database
        .prepare("UPDATE chats SET manual_alert = ? WHERE id = ?")
        .run(Number(manualAlert), id).changes > 0
    );
  }

  setChatPinned(
    id: string,
    pinned: boolean,
    now: number,
  ): ProjectPinState | undefined {
    if (pinned && this.getChat(id, now)?.archivedAt != null) {
      throw new ArchivedProjectPinError();
    }
    this.database
      .prepare(
        pinned
          ? `UPDATE chats
             SET pinned_at = COALESCE(pinned_at, @now)
             WHERE id = @id`
          : `UPDATE chats
             SET pinned_at = NULL
             WHERE id = @id`,
      )
      .run({ id, now });
    const row = this.database
      .prepare("SELECT pinned_at FROM chats WHERE id = ?")
      .get(id) as { pinned_at: number | null } | undefined;
    return row ? { pinnedAt: row.pinned_at } : undefined;
  }

  setChatArchived(
    id: string,
    archived: boolean,
    now: number,
  ): ProjectArchiveState | undefined {
    this.database
      .prepare(
        archived
          ? `UPDATE chats SET archived_at = COALESCE(archived_at, @now), pinned_at = NULL WHERE id = @id`
          : `UPDATE chats SET archived_at = NULL WHERE id = @id`,
      )
      .run({ id, now });
    const row = this.database
      .prepare("SELECT archived_at, pinned_at FROM chats WHERE id = ?")
      .get(id) as
      { archived_at: number | null; pinned_at: number | null } | undefined;
    return row
      ? { archivedAt: row.archived_at, pinnedAt: row.pinned_at }
      : undefined;
  }

  deleteChat(id: string): { deleted: boolean; storagePaths: string[] } {
    const remove = this.database.transaction(() => {
      const storagePaths = this.database
        .prepare(
          `SELECT note_attachments.storage_path
           FROM note_attachments
           LEFT JOIN notes ON notes.id = note_attachments.note_id
           WHERE COALESCE(notes.chat_id,note_attachments.draft_chat_id) IN (SELECT id FROM chats WHERE id = ? OR project_id = ?)
           ORDER BY note_attachments.storage_path`,
        )
        .pluck()
        .all(id, id) as string[];
      const result = this.database
        .prepare("DELETE FROM chats WHERE id = ?")
        .run(id);
      return { deleted: result.changes > 0, storagePaths };
    });

    return remove();
  }

  appendNote(input: {
    id: string;
    chatId: string;
    body: string;
    sender?: string | null;
    createdAt?: number;
    now: number;
    attachments?: {
      id: string;
      filename: string;
      mediaType: string;
      storagePath: string;
      byteSize: number;
      modifiedAt: number;
      createdAt?: number;
    }[];
  }): Note | undefined {
    const append = this.database.transaction(() => {
      const chat = this.getChat(input.chatId);
      if (!chat) return undefined;
      const createdAt = input.createdAt ?? input.now;

      this.database
        .prepare(
          `INSERT INTO notes (id, chat_id, body, sender, created_at)
           VALUES (@id, @chatId, @body, @sender, @createdAt)`,
        )
        .run({ ...input, sender: input.sender ?? null, createdAt });
      for (const attachment of input.attachments ?? []) {
        this.database
          .prepare(
            `INSERT INTO note_attachments
             (id, note_id, filename, media_type, storage_path, byte_size, modified_at, created_at)
             VALUES
             (@id, @noteId, @filename, @mediaType, @storagePath, @byteSize, @modifiedAt, @createdAt)`,
          )
          .run({
            ...attachment,
            noteId: input.id,
            createdAt: attachment.createdAt ?? createdAt,
          });
      }
      this.refreshChatActivity(input.chatId, input.now);

      return this.database
        .prepare("SELECT * FROM notes WHERE id = ?")
        .get(input.id) as NoteRow;
    });

    const row = append();
    return row ? toNote(row, this.listAttachments(row.id)) : undefined;
  }

  listNotes(chatId: string): Note[] {
    return this.listStoredNotes(chatId);
  }

  listStoredNotes(
    chatId: string,
  ): Array<
    Omit<Note, "attachments"> & { attachments: StoredNoteAttachment[] }
  > {
    const rows = this.database
      .prepare(
        `SELECT * FROM notes
         WHERE chat_id = ?
         ORDER BY created_at ASC, id ASC`,
      )
      .all(chatId) as NoteRow[];
    return this.hydrateNotes(rows, chatId);
  }

  matchingChats({ from, until }: DateRange): string[] {
    return this.database
      .prepare(
        `SELECT c.id FROM chats c WHERE EXISTS (
      SELECT 1 FROM notes n WHERE n.chat_id=c.id AND n.created_at>=? AND n.created_at<?
    )`,
      )
      .pluck()
      .all(from, until) as string[];
  }

  listHistoryPage(chatId: string, request: HistoryRequest) {
    const { range, around, before, after } = request;
    const bounds = range ? " AND created_at>=? AND created_at<?" : "";
    const values = range ? [range.from, range.until] : [];
    function cursor(row: NoteRow) {
      return { id: row.id, createdAt: row.created_at };
    }
    const read = (
      direction: "<" | ">" | ">=",
      limit: number,
      anchor?: HistoryCursor,
    ) => {
      const order = direction === "<" ? "DESC" : "ASC";
      const bound = anchor ? ` AND (created_at,id) ${direction} (?,?)` : "";
      return this.database
        .prepare(
          `SELECT * FROM notes WHERE chat_id=?${bound}${bounds}
        ORDER BY created_at ${order},id ${order} LIMIT ?`,
        )
        .all(
          chatId,
          ...(anchor ? [anchor.createdAt, anchor.id] : []),
          ...values,
          limit,
        ) as NoteRow[];
    };
    let rows: NoteRow[];
    if (around) {
      const target = this.database
        .prepare(`SELECT * FROM notes WHERE chat_id=?${bounds} AND id=?`)
        .get(chatId, ...values, around) as NoteRow | undefined;
      if (!target) return undefined;
      const point = cursor(target);
      rows = [...read("<", 50, point).reverse(), ...read(">=", 50, point)];
    } else
      rows = after ? read(">", 100, after) : read("<", 100, before).reverse();
    const first = rows[0],
      last = rows.at(-1);
    return {
      notes: this.hydrateNotes(rows),
      window: {
        first: first && cursor(first),
        last: last && cursor(last),
        earlier: !!first && read("<", 1, cursor(first)).length > 0,
        later: !!last && read(">", 1, cursor(last)).length > 0,
      },
    };
  }

  private hydrateNotes(rows: NoteRow[], chatId?: string) {
    if (!rows.length) return [];
    const filter =
      chatId === undefined
        ? "WHERE a.note_id IN (SELECT value FROM json_each(?))"
        : "INNER JOIN notes n ON n.id=a.note_id WHERE n.chat_id=?";
    const key = chatId ?? JSON.stringify(rows.map((row) => row.id));
    const attachmentRows = this.database
      .prepare(
        `SELECT a.* FROM note_attachments a ${filter}
         ORDER BY a.position IS NULL, a.position, a.created_at ASC, a.id ASC`,
      )
      .all(key) as NoteAttachmentRow[];
    const attachmentsByNote = new Map<string, StoredNoteAttachment[]>();
    for (const row of attachmentRows) {
      const current = attachmentsByNote.get(row.note_id) ?? [];
      current.push(toStoredAttachment(row));
      attachmentsByNote.set(row.note_id, current);
    }
    const labelsByNote = readNoteLabelFields(
      this.database,
      chatId === undefined ? "notes" : "chat",
      key,
    );
    return rows.map((row) => ({
      ...toNote(row, [], labelsByNote.get(row.id)),
      attachments: attachmentsByNote.get(row.id) ?? [],
    }));
  }

  updateNote(
    chatId: string,
    noteId: string,
    input: {
      body?: string;
      expectedBody?: string;
      expectedMetadata?: EditMetadata;
      sender?: string | null;
      createdAt?: number;
      now: number;
      keepAttachmentIds?: string[];
      attachments?: {
        id: string;
        filename: string;
        mediaType: string;
        storagePath: string;
        byteSize: number;
        modifiedAt: number;
        createdAt?: number;
      }[];
    },
  ): { note: Note; removedStoragePaths: string[] } | undefined {
    const update = this.database.transaction(() => {
      const existing = this.database
        .prepare("SELECT * FROM notes WHERE id = ? AND chat_id = ?")
        .get(noteId, chatId) as NoteRow | undefined;
      if (!existing) return undefined;
      if (
        input.expectedBody !== undefined &&
        existing.body !== input.expectedBody
      ) {
        throw new NoteBodyConflictError();
      }
      const existingAttachments = this.listStoredAttachments(noteId);
      // A full edit replaces the file list. A body-only comparison cannot
      // detect files added in another window since the editor opened.
      const expected = input.expectedMetadata;
      if (
        expected &&
        (existing.created_at !== expected.createdAt ||
          existing.sender !== expected.sender ||
          existingAttachments.length !== expected.attachmentIds.length ||
          existingAttachments.some(
            (file) => !expected.attachmentIds.includes(file.id),
          ))
      )
        throw new NoteBodyConflictError();
      if (input.keepAttachmentIds !== undefined) {
        const existingAttachmentIds = new Set(
          existingAttachments.map((attachment) => attachment.id),
        );
        if (
          input.keepAttachmentIds.some(
            (attachmentId) => !existingAttachmentIds.has(attachmentId),
          )
        ) {
          throw new InvalidAttachmentSelectionError();
        }
      }

      this.database
        .prepare(
          `UPDATE notes
           SET body = COALESCE(@body, body),
               sender = CASE WHEN @updateSender = 1 THEN @sender ELSE sender END,
               created_at = COALESCE(@createdAt, created_at)
           WHERE id = @noteId AND chat_id = @chatId`,
        )
        .run({
          noteId,
          chatId,
          body: input.body ?? null,
          sender: input.sender ?? null,
          updateSender: Number(input.sender !== undefined),
          createdAt: input.createdAt ?? null,
        });
      if (input.keepAttachmentIds || input.attachments?.length) {
        const kept = input.keepAttachmentIds ?? [];
        if (kept.length > 0) {
          const placeholders = kept.map(() => "?").join(", ");
          this.database
            .prepare(
              `DELETE FROM note_attachments
               WHERE note_id = ?
                 AND id NOT IN (${placeholders})`,
            )
            .run(noteId, ...kept);
        } else {
          this.database
            .prepare("DELETE FROM note_attachments WHERE note_id = ?")
            .run(noteId);
        }
        for (const attachment of input.attachments ?? []) {
          this.database
            .prepare(
              `INSERT INTO note_attachments
              (id, note_id, filename, media_type, storage_path, byte_size, modified_at, created_at)
               VALUES
               (@id, @noteId, @filename, @mediaType, @storagePath, @byteSize, @modifiedAt, @createdAt)`,
            )
            .run({
              ...attachment,
              noteId,
              createdAt:
                attachment.createdAt ?? input.createdAt ?? existing.created_at,
            });
        }
      }
      this.refreshChatActivity(chatId, input.now);

      const row = this.database
        .prepare("SELECT * FROM notes WHERE id = ? AND chat_id = ?")
        .get(noteId, chatId) as NoteRow;
      const kept = new Set(
        input.keepAttachmentIds ??
          existingAttachments.map((attachment) => attachment.id),
      );
      return {
        row,
        removedStoragePaths: existingAttachments
          .filter((attachment) => !kept.has(attachment.id))
          .map((attachment) => attachment.storagePath),
      };
    });

    const result = update();
    return result
      ? {
          note: toNote(
            result.row,
            this.listAttachments(result.row.id),
            readNoteLabelFields(this.database, "note", result.row.id).get(
              result.row.id,
            ),
          ),
          removedStoragePaths: result.removedStoragePaths,
        }
      : undefined;
  }

  deleteNote(
    chatId: string,
    noteId: string,
  ): { deleted: boolean; storagePaths: string[] } {
    const remove = this.database.transaction(() => {
      const storagePaths = this.listStoredAttachments(noteId).map(
        (attachment) => attachment.storagePath,
      );
      detachNoteOrigins(this.database, chatId, [noteId]);
      const result = this.database
        .prepare("DELETE FROM notes WHERE id = ? AND chat_id = ?")
        .run(noteId, chatId);
      if (result.changes === 0) return { deleted: false, storagePaths: [] };
      this.refreshChatActivity(chatId);
      return { deleted: true, storagePaths };
    });

    return remove();
  }

  private selectedNoteIds(
    chatId: string,
    input: BatchNotesInput,
  ): string[] | undefined {
    if (
      input.action !== "delete" &&
      (input.destinationChatId === chatId ||
        !this.database
          .prepare("SELECT 1 FROM chats WHERE id = ?")
          .get(input.destinationChatId))
    )
      return undefined;
    const ids = this.database
      .prepare(
        `SELECT id FROM notes WHERE chat_id = ?
      AND id IN (SELECT value FROM json_each(?)) ORDER BY created_at, id`,
      )
      .pluck()
      .all(chatId, JSON.stringify(input.noteIds)) as string[];
    return ids.length && ids.length === input.noteIds.length ? ids : undefined;
  }

  attachmentsForCopy(
    chatId: string,
    input: BatchNotesInput,
  ): StoredNoteAttachment[] | undefined {
    const ids = this.selectedNoteIds(chatId, input);
    return ids?.flatMap((id) => this.listStoredAttachments(id));
  }

  batchNotes(
    chatId: string,
    input: BatchNotesInput,
    newId: () => string,
    prepared: ReadonlyMap<string, PreparedAttachment>,
  ): string[] | undefined {
    return this.database
      .transaction(() => {
        const encodedIds = JSON.stringify(input.noteIds);
        const ids = this.selectedNoteIds(chatId, input);
        if (!ids) return undefined;
        if (input.action !== "copy")
          detachNoteOrigins(this.database, chatId, ids);

        if (input.action === "delete") {
          const paths = this.database
            .prepare(
              "SELECT storage_path FROM note_attachments WHERE note_id IN (SELECT value FROM json_each(?))",
            )
            .pluck()
            .all(encodedIds) as string[];
          this.database
            .prepare(
              "DELETE FROM notes WHERE chat_id = ? AND id IN (SELECT value FROM json_each(?))",
            )
            .run(chatId, encodedIds);
          this.refreshChatActivity(chatId);
          return paths;
        }

        const destination = input.destinationChatId;
        if (input.action === "copy") {
          // IDs break equal-time ties in history. Assign fresh IDs in that order.
          const newIds = ids.map(() => newId()).sort();
          let consumed = 0;
          ids.forEach((id, index) => {
            const files = this.listStoredAttachments(id);
            consumed += files.length;
            copyNote(
              this.database,
              id,
              destination,
              newIds[index],
              files,
              prepared,
            );
          });
          if (consumed !== prepared.size) throw new BatchContentsChangedError();
        } else {
          for (const id of ids)
            moveNote(this.database, chatId, destination, id);
          this.refreshChatActivity(chatId);
        }
        this.refreshChatActivity(destination);
        return [];
      })
      .immediate();
  }

  private storedTaskStatus(
    chatId: string,
    noteId: string,
  ): TaskStatus | null | undefined {
    return this.database
      .prepare("SELECT task_status FROM notes WHERE id = ? AND chat_id = ?")
      .pluck()
      .get(noteId, chatId) as TaskStatus | null | undefined;
  }

  private labelEnabled(chatId: string, label: Label): boolean {
    return Boolean(
      this.database
        .prepare(
          "SELECT 1 FROM project_labels WHERE chat_id = ? AND id = ? AND enabled = 1",
        )
        .pluck()
        .get(chatId, label),
    );
  }

  /** The caller holds an immediate transaction from the scoped read through the write. */
  private changeTaskStatus(
    chatId: string,
    noteId: string,
    current: TaskStatus | null,
    change: TaskStatusChange,
  ) {
    if (current === change.status) return { taskStatus: current };
    if (current !== change.expected) throw new TaskStatusConflictError(current);
    if (current === null && !this.labelEnabled(chatId, "todo")) return null;
    this.database
      .prepare("UPDATE notes SET task_status = ? WHERE id = ? AND chat_id = ?")
      .run(change.status, noteId, chatId);
    return { taskStatus: change.status };
  }

  setTaskStatus(chatId: string, noteId: string, change: TaskStatusChange) {
    return this.database
      .transaction(() => {
        const current = this.storedTaskStatus(chatId, noteId);
        if (current === undefined) return undefined;
        return this.changeTaskStatus(chatId, noteId, current, change);
      })
      .immediate();
  }

  setNoteLabel(
    chatId: string,
    noteId: string,
    label: Label,
    applied: boolean,
  ): Label[] | null | undefined {
    const change = this.database.transaction(() => {
      const current = this.storedTaskStatus(chatId, noteId);
      if (current === undefined) return undefined;
      if (label === "todo") {
        // A legacy add can acknowledge any task. A legacy remove knows only the To do state.
        const change: TaskStatusChange = applied
          ? { expected: null, status: current ?? "todo" }
          : { expected: "todo", status: null };
        if (!this.changeTaskStatus(chatId, noteId, current, change))
          return null;
      } else if (applied) {
        if (!this.labelEnabled(chatId, label)) return null;
        this.database
          .prepare(
            "INSERT OR IGNORE INTO note_labels (note_id, chat_id, label) VALUES (?, ?, ?)",
          )
          .run(noteId, chatId, label);
      } else {
        this.database
          .prepare("DELETE FROM note_labels WHERE note_id = ? AND label = ?")
          .run(noteId, label);
        this.database
          .prepare(
            "DELETE FROM note_label_snapshots WHERE note_id = ? AND label = ?",
          )
          .run(noteId, label);
      }
      return (
        readNoteLabelFields(this.database, "note", noteId).get(noteId)
          ?.labels ?? []
      );
    });
    return change.immediate();
  }

  private refreshChatActivity(chatId: string, fallbackNow?: number): void {
    const newestNoteAt = this.database
      .prepare("SELECT max(created_at) FROM notes WHERE chat_id = ?")
      .pluck()
      .get(chatId) as number | null;
    this.database
      .prepare(
        `UPDATE chats
         SET updated_at = COALESCE(@newestNoteAt, @fallbackNow, created_at)
         WHERE id = @chatId`,
      )
      .run({
        chatId,
        newestNoteAt,
        fallbackNow: fallbackNow ?? null,
      });
  }

  getAttachment(
    chatId: string,
    noteId: string,
    attachmentId: string,
  ): StoredNoteAttachment | undefined {
    const row = this.database
      .prepare(
        `SELECT note_attachments.*
         FROM note_attachments
         INNER JOIN notes ON notes.id = note_attachments.note_id
         WHERE notes.chat_id = ?
           AND notes.id = ?
           AND note_attachments.id = ?`,
      )
      .get(chatId, noteId, attachmentId) as NoteAttachmentRow | undefined;
    return row ? toStoredAttachment(row) : undefined;
  }

  updateAttachmentMetadata(
    attachmentId: string,
    byteSize: number,
    modifiedAt: number,
  ): void {
    this.database
      .prepare(
        `UPDATE note_attachments
         SET byte_size = ?, modified_at = ?
         WHERE id = ?`,
      )
      .run(byteSize, modifiedAt, attachmentId);
  }

  listAllAttachmentStoragePaths(): string[] {
    return this.database
      .prepare(
        "SELECT storage_path FROM note_attachments ORDER BY storage_path",
      )
      .pluck()
      .all() as string[];
  }

  private listAttachments(noteId: string): NoteAttachment[] {
    const rows = this.database
      .prepare(
        `SELECT *
         FROM note_attachments
         WHERE note_id = ?
         ORDER BY position IS NULL, position, created_at ASC, id ASC`,
      )
      .all(noteId) as NoteAttachmentRow[];
    return rows.map(toAttachment);
  }

  private listStoredAttachments(noteId: string): StoredNoteAttachment[] {
    const rows = this.database
      .prepare(
        `SELECT * FROM note_attachments
         WHERE note_id = ?
         ORDER BY position IS NULL, position, created_at ASC, id ASC`,
      )
      .all(noteId) as NoteAttachmentRow[];
    return rows.map(toStoredAttachment);
  }

  private listSidebarSummariesForChats(
    chatIds: string[],
    now: number,
  ): Map<string, ChatSidebarSummary> {
    const result = new Map<string, ChatSidebarSummary>();
    for (const chatId of chatIds) {
      result.set(chatId, {
        latestAttentionAt: null,
        nextAttentionAt: null,
      });
    }
    if (chatIds.length === 0) return result;

    const placeholders = chatIds.map(() => "?").join(", ");
    const attentionRows = this.database
      .prepare(
        `SELECT notes.chat_id,
                max(CASE WHEN notes.created_at <= ? THEN notes.created_at END)
                  AS latest_attention_at,
                min(CASE WHEN notes.created_at > ? THEN notes.created_at END)
                  AS next_attention_at
         FROM notes
         INNER JOIN note_labels ON note_labels.note_id = notes.id
         WHERE note_labels.label = 'attention'
           AND notes.chat_id IN (${placeholders})
         GROUP BY notes.chat_id`,
      )
      .all(now, now, ...chatIds) as Array<{
      chat_id: string;
      latest_attention_at: number | null;
      next_attention_at: number | null;
    }>;
    for (const row of attentionRows) {
      const summary = result.get(row.chat_id)!;
      summary.latestAttentionAt = row.latest_attention_at;
      summary.nextAttentionAt = row.next_attention_at;
    }
    return result;
  }

  private listDefinitionsForChats(
    chatIds: string[],
  ): Map<string, ProjectLabel[]> {
    return new Map(
      chatIds.map((id) => [id, readProjectLabels(this.database, id)]),
    );
  }
}
