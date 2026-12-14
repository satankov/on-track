import { createHmac, randomBytes } from "node:crypto";
import type { HistoryRequest } from "../domain/workspace-search.js";
import {
  saveDraftSchema,
  sendDraftSchema,
  type ConversationDraft,
} from "../domain/drafts.js";
import { setImmediate as yieldToRequests } from "node:timers/promises";
import type { PreparedAttachment } from "./db/batch-notes.js";
import type {
  Chat,
  ChatDetail,
  Note,
  NoteAttachment,
  ProjectPinState,
  ProjectArchiveState,
  StoredNoteAttachment,
} from "../domain/types.js";
import { z } from "zod";
import { taskStatusChangeSchema } from "../domain/task-status.js";
import type { Label } from "../domain/validation.js";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_ATTACHMENT_BYTES,
  batchNotesSchema,
  editMetadataSchema,
  createChatInputSchema,
  createSubthreadInputSchema,
  updateChatInputSchema,
  labelSchema,
  senderSchema,
} from "../domain/validation.js";
import {
  InvalidAttachmentSelectionError,
  type SqliteChatRepository,
} from "./db/repository.js";
import {
  ManagedAttachmentChangedError,
  ManagedAttachmentTooLargeError,
  ManagedAttachmentUnavailableError,
  type ManagedAttachmentStore,
  type ManagedAttachmentTarget,
} from "./attachments/managed-attachment-store.js";
import {
  MAX_PICTURE_PREVIEW_BYTES,
  picturePreviewMediaType,
} from "../domain/picture-preview.js";
import { inspectPicturePreview } from "./attachments/picture-preview.js";
import { attachmentOpenPolicy } from "./attachment-open-policy.js";
import type { NativeFileActions } from "./native-file-actions.js";
import { NativeFileActionUnsupportedError } from "./native-file-actions.js";
import { NativeFileActionFailedError } from "./native-file-actions.js";

export class ProjectNotFoundError extends Error {
  constructor(message = "Project not found.") {
    super(message);
  }
}

export class InvalidInputError extends Error {
  constructor() {
    super("Please check the submitted values.");
  }
}

export class AttachmentUnavailableError extends Error {
  constructor(readonly status: "missing" | "unreadable" | "unsafe") {
    super(`The attachment is ${status}.`);
    this.name = "AttachmentUnavailableError";
  }
}

export class AttachmentOpenBlockedError extends Error {
  constructor() {
    super(
      "This file type cannot be opened from threadstr. You can still show it in its folder.",
    );
    this.name = "AttachmentOpenBlockedError";
  }
}

export class AttachmentCopyError extends Error {}

export type AttachmentStore = Pick<
  ManagedAttachmentStore,
  "create" | "observe" | "remove"
> &
  Partial<
    Pick<
      ManagedAttachmentStore,
      | "resolveAvailableTarget"
      | "resolveSafeContainingDirectory"
      | "copy"
      | "read"
    >
  >;

const noteWriteAttachmentSchema = z
  .object({
    filename: z.string().min(1).max(255),
    mediaType: z.string().min(1).max(255),
    byteSize: z.number().int().min(1).max(MAX_ATTACHMENT_BYTES),
    content: z.custom<Uint8Array>(
      (value) => value instanceof Uint8Array,
      "Attachment content must be bytes",
    ),
  })
  .refine(
    (attachment) => attachment.content.byteLength === attachment.byteSize,
    {
      message: "Attachment size does not match its content",
    },
  );

export type DraftUploadPart =
  { fields: unknown } | { file: z.input<typeof noteWriteAttachmentSchema> };

const noteBodySchema = z.string().trim().max(10_000);
const noteTimestampSchema = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER);

const appendNoteCommandSchema = z
  .object({
    body: noteBodySchema.optional().default(""),
    sender: senderSchema.nullable().optional(),
    createdAt: noteTimestampSchema.optional(),
    attachments: z
      .array(noteWriteAttachmentSchema)
      .max(MAX_ATTACHMENTS_PER_MESSAGE)
      .optional()
      .default([]),
  })
  .refine((input) => input.body.length > 0 || input.attachments.length > 0, {
    message: "Provide note text or an attachment",
  });

const updateNoteCommandSchema = z
  .object({
    body: noteBodySchema.optional(),
    expectedBody: z.string().max(10_000).optional(),
    expectedMetadata: editMetadataSchema.optional(),
    sender: senderSchema.nullable().optional(),
    createdAt: noteTimestampSchema.optional(),
    keepAttachmentIds: z
      .array(z.string())
      .max(MAX_ATTACHMENTS_PER_MESSAGE)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "Attachment IDs must be unique",
      })
      .optional(),
    attachments: z
      .array(noteWriteAttachmentSchema)
      .max(MAX_ATTACHMENTS_PER_MESSAGE)
      .optional()
      .default([]),
    replaceAttachments: z.boolean().optional(),
  })
  .superRefine((input, context) => {
    const attachmentCount =
      (input.keepAttachmentIds?.length ?? 0) + input.attachments.length;
    const replacingAttachments =
      input.replaceAttachments === true ||
      input.keepAttachmentIds !== undefined ||
      input.attachments.length > 0;
    if (
      input.body === undefined &&
      input.sender === undefined &&
      input.createdAt === undefined &&
      !replacingAttachments
    ) {
      context.addIssue({
        code: "custom",
        message: "Provide note text, timestamp, or attachment changes",
      });
    }
    if (
      (input.body !== undefined || replacingAttachments) &&
      (input.body?.length ?? 0) === 0 &&
      attachmentCount === 0
    ) {
      context.addIssue({
        code: "custom",
        message: "An empty message must keep or add an attachment",
      });
    }
    if (attachmentCount > MAX_ATTACHMENTS_PER_MESSAGE) {
      context.addIssue({
        code: "custom",
        message: "A message has too many attachments",
      });
    }
  });

export class ChatService {
  private confirmationKey = randomBytes(32);

  invalidateOpenConfirmations() {
    this.confirmationKey = randomBytes(32);
  }

  constructor(
    private readonly repository: SqliteChatRepository,
    private readonly idFactory: () => string = () => crypto.randomUUID(),
    private readonly clock: () => number = () => Date.now(),
    private readonly attachmentStore?: AttachmentStore,
    private readonly nativeFileActions?: NativeFileActions,
    private readonly restrictOpening: () => boolean = () => true,
  ) {}

  listChats(): Chat[] {
    return this.repository.listChats(this.clock());
  }

  listDashboardTasks() {
    return this.repository.listDashboardTasks();
  }

  locateDashboardSource(noteId: string) {
    const source = this.repository.locateDashboardSource(noteId);
    if (!source)
      throw new ProjectNotFoundError(
        "This message is no longer in an active conversation.",
      );
    return source;
  }

  getChat(id: string, request?: HistoryRequest): ChatDetail {
    // The rail owns whole-chat attention. A page must never scan the full history for it.
    const chat = this.repository.getChat(id, this.clock(), !request);
    if (!chat) throw new ProjectNotFoundError();
    const page = request
      ? this.repository.listHistoryPage(id, request)
      : undefined;
    if (request && !page)
      throw new ProjectNotFoundError(
        "This message is no longer available in this selection.",
      );
    const notes = (page?.notes ?? this.repository.listStoredNotes(id)).map(
      (note) => ({
        ...note,
        attachments: note.attachments.map((attachment) =>
          this.refreshAttachment(attachment),
        ),
      }),
    );
    return { ...chat, notes, ...(page ? { window: page.window } : {}) };
  }

  createChat(input: unknown): Chat {
    const values = createChatInputSchema.parse(input);
    return this.repository.createChat({
      id: this.idFactory(),
      ...values,
      now: this.clock(),
    });
  }

  createSubthread(sourceId: string, input: unknown): Chat {
    const values = createSubthreadInputSchema.parse(input);
    const chat = this.repository.createSubthread(sourceId, {
      ...values,
      id: this.idFactory(),
      now: this.clock(),
    });
    if (!chat) throw new ProjectNotFoundError();
    return chat;
  }

  getProject(id: string): ChatDetail[] {
    const chats = this.repository.listProjectChats(id, this.clock());
    if (!chats) throw new ProjectNotFoundError();
    return chats.map((chat) => this.getChat(chat.id));
  }

  updateChat(id: string, input: unknown): Chat {
    const values = updateChatInputSchema.parse(input);
    const chat = this.repository.updateChat(id, {
      ...values,
      now: this.clock(),
    });
    if (!chat) throw new ProjectNotFoundError();
    return chat;
  }

  setChatAlert(id: string, manualAlert: boolean): Pick<Chat, "manualAlert"> {
    if (!this.repository.setChatAlert(id, manualAlert))
      throw new ProjectNotFoundError();
    return { manualAlert };
  }

  setChatPinned(id: string, pinned: boolean): ProjectPinState {
    const state = this.repository.setChatPinned(id, pinned, this.clock());
    if (!state) throw new ProjectNotFoundError();
    return state;
  }

  setChatArchived(id: string, archived: boolean): ProjectArchiveState {
    const state = this.repository.setChatArchived(id, archived, this.clock());
    if (!state) throw new ProjectNotFoundError();
    return state;
  }

  deleteChat(id: string): void {
    const result = this.repository.deleteChat(id);
    if (!result.deleted) {
      throw new ProjectNotFoundError();
    }
    this.cleanup(result.storagePaths);
  }

  getDraft(chatId: string): ConversationDraft {
    const draft = this.repository.drafts.read(chatId);
    if (!draft) throw new ProjectNotFoundError();
    return {
      ...draft,
      attachments: draft.attachments.map((file) => {
        const observed = this.requireAttachmentStore().observe(
          file.storagePath,
        );
        return {
          id: file.id,
          filename: file.filename,
          status: observed.status,
          byteSize: observed.byteSize ?? file.byteSize,
        };
      }),
    };
  }

  async saveDraft(
    chatId: string,
    parts: AsyncIterable<DraftUploadPart>,
  ): Promise<ConversationDraft> {
    if (!this.repository.drafts.read(chatId)) throw new ProjectNotFoundError();
    let fields: z.infer<typeof saveDraftSchema> | undefined;
    const installed: ReturnType<ChatService["installAttachments"]> = [];
    let removed: string[] | undefined;
    try {
      for await (const part of parts) {
        if ("fields" in part) {
          if (fields) throw new InvalidInputError();
          fields = saveDraftSchema.parse(part.fields);
        } else {
          if (
            installed.length + (fields?.keepAttachmentIds.length ?? 0) >=
            MAX_ATTACHMENTS_PER_MESSAGE
          )
            throw new InvalidInputError();
          const file = noteWriteAttachmentSchema.parse(part.file);
          installed.push(...this.installAttachments([file], this.clock()));
        }
      }
      if (
        !fields ||
        installed.length + fields.keepAttachmentIds.length >
          MAX_ATTACHMENTS_PER_MESSAGE
      )
        throw new InvalidInputError();
      removed = this.repository.drafts.save(chatId, fields, installed);
      if (!removed) throw new ProjectNotFoundError();
    } catch (error) {
      this.cleanup(installed.map((file) => file.storagePath));
      throw error;
    }
    this.cleanup(removed);
    return this.getDraft(chatId);
  }

  sendDraft(chatId: string, input: unknown) {
    const { revision, createdAt } = sendDraftSchema.parse(input);
    const receipt = this.repository.drafts.consume(
      chatId,
      revision,
      (draft) => {
        const body = draft.body.trim();
        if (!body && !draft.attachments.length) throw new InvalidInputError();
        if (draft.timestampOpen && draft.timestamp && createdAt === undefined)
          throw new InvalidInputError();
        for (const file of draft.attachments) {
          const observed = this.requireAttachmentStore().observe(
            file.storagePath,
          );
          if (observed.status !== "available")
            throw new AttachmentUnavailableError(observed.status);
          if ((observed.byteSize ?? 0) > MAX_ATTACHMENT_BYTES)
            throw new InvalidInputError();
        }
        this.repository.appendNote({
          id: revision,
          chatId,
          body,
          sender: draft.sender.trim() || null,
          createdAt:
            draft.timestampOpen && draft.timestamp ? createdAt : undefined,
          now: this.clock(),
        });
      },
    );
    if (!receipt) throw new ProjectNotFoundError();
    return { ...this.refreshedNote(chatId, revision), ...receipt };
  }

  appendNote(chatId: string, input: unknown): Note {
    const values = appendNoteCommandSchema.parse(input);
    const now = this.clock();
    const noteId = this.idFactory();
    const installed = this.installAttachments(
      values.attachments,
      values.createdAt ?? now,
    );
    try {
      const note = this.repository.appendNote({
        id: noteId,
        chatId,
        body: values.body,
        sender: values.sender,
        createdAt: values.createdAt,
        now,
        attachments: installed,
      });
      if (!note) throw new ProjectNotFoundError();
      return {
        ...note,
        body: values.body,
        attachments: installed.map((attachment) =>
          this.toPublicAttachment({
            ...attachment,
            noteId,
            status: "available",
          }),
        ),
      };
    } catch (error) {
      this.cleanup(installed.map((attachment) => attachment.storagePath));
      throw error;
    }
  }

  updateNote(chatId: string, noteId: string, input: unknown): Note {
    const values = updateNoteCommandSchema.parse(input);
    const replaceAttachments =
      values.replaceAttachments === true ||
      values.keepAttachmentIds !== undefined ||
      values.attachments.length > 0;
    const now = this.clock();
    const installed = this.installAttachments(values.attachments, now);
    let result: ReturnType<SqliteChatRepository["updateNote"]>;
    try {
      result = this.repository.updateNote(chatId, noteId, {
        body: values.body,
        expectedBody: values.expectedBody,
        expectedMetadata: values.expectedMetadata,
        sender: values.sender,
        createdAt: values.createdAt,
        now,
        keepAttachmentIds: replaceAttachments
          ? (values.keepAttachmentIds ?? [])
          : undefined,
        attachments: replaceAttachments ? installed : undefined,
      });
    } catch (error) {
      this.cleanup(installed.map((attachment) => attachment.storagePath));
      if (error instanceof InvalidAttachmentSelectionError) {
        throw new InvalidInputError();
      }
      throw error;
    }
    if (!result) {
      this.cleanup(installed.map((attachment) => attachment.storagePath));
      throw new ProjectNotFoundError();
    }
    this.cleanup(result.removedStoragePaths);
    return this.refreshedNote(chatId, noteId);
  }

  deleteNote(chatId: string, noteId: string): void {
    const result = this.repository.deleteNote(chatId, noteId);
    if (!result.deleted) {
      throw new ProjectNotFoundError();
    }
    this.cleanup(result.storagePaths);
  }

  async batchNotes(chatId: string, input: unknown): Promise<void> {
    const values = batchNotesSchema.parse(input);
    if (values.action !== "delete" && values.destinationChatId === chatId)
      throw new InvalidInputError();
    const prepared = new Map<string, PreparedAttachment>();
    try {
      if (values.action === "copy") {
        const files = this.repository.attachmentsForCopy(chatId, values);
        if (!files)
          throw new ProjectNotFoundError(
            "The selected messages or conversation are no longer available.",
          );
        if (files.length) await this.prepareAttachmentCopies(files, prepared);
      }
      const removed = this.repository.batchNotes(
        chatId,
        values,
        this.idFactory,
        prepared,
      );
      if (!removed)
        throw new ProjectNotFoundError(
          "The selected messages or conversation are no longer available.",
        );
      this.cleanup(removed);
    } catch (error) {
      this.cleanup(Array.from(prepared.values(), (e) => e.target.storagePath));
      throw error;
    }
  }

  private async prepareAttachmentCopies(
    files: StoredNoteAttachment[],
    prepared: Map<string, PreparedAttachment>,
  ) {
    const store = this.requireAttachmentStore();
    if (!store.copy)
      throw new AttachmentCopyError(
        "Managed attachment copying is unavailable.",
      );
    const ids = files.map(() => this.idFactory()).sort();
    try {
      for (const [i, source] of files.entries()) {
        const copy = store.copy(source.storagePath, ids[i]);
        prepared.set(source.id, {
          source,
          target: {
            ...source,
            storagePath: copy.storagePath,
            id: ids[i],
            byteSize: copy.byteSize,
            modifiedAt: copy.modifiedAt,
          },
          verify: copy.verify,
        });
        await yieldToRequests();
      }
      for (const entry of prepared.values()) entry.verify();
    } catch (error) {
      if (error instanceof ManagedAttachmentUnavailableError)
        throw new AttachmentUnavailableError(error.status);
      if (
        error instanceof ManagedAttachmentChangedError ||
        error instanceof ManagedAttachmentTooLargeError
      )
        throw new AttachmentCopyError(error.message);
      throw new AttachmentCopyError(
        "A file could not be copied. Check available space and file access, then try again.",
      );
    }
  }

  setTaskStatus(chatId: string, noteId: string, input: unknown) {
    const change = taskStatusChangeSchema.parse(input);
    const result = this.repository.setTaskStatus(chatId, noteId, change);
    if (result === undefined) throw new ProjectNotFoundError();
    if (result === null) throw new InvalidInputError();
    return result;
  }

  setNoteLabel(
    chatId: string,
    noteId: string,
    input: unknown,
    applied: boolean,
  ): Label[] {
    const label = labelSchema.parse(input);
    const labels = this.repository.setNoteLabel(chatId, noteId, label, applied);
    if (labels === undefined) throw new ProjectNotFoundError();
    if (labels === null) throw new InvalidInputError();
    return labels;
  }

  getPicturePreview(chatId: string, noteId: string, attachmentId: string) {
    const attachment = this.requireScopedAttachment(
      chatId,
      noteId,
      attachmentId,
    );
    if (!picturePreviewMediaType(attachment.filename)) return;
    const store = this.requireAttachmentStore();
    if (!store.read)
      throw new Error("Managed attachment reads are unavailable.");
    const { content } = store.read(
      attachment.storagePath,
      MAX_PICTURE_PREVIEW_BYTES,
    );
    const mediaType = inspectPicturePreview(content, attachment.filename);
    if (mediaType) return { content, mediaType };
  }

  private opening(
    attachment: StoredNoteAttachment,
    target: ManagedAttachmentTarget,
  ) {
    const open = attachmentOpenPolicy(
      {
        displayFilename: attachment.filename,
        managedFilename: target.managedFilename,
        mode: target.mode,
        platform: this.requireNativeFileActions().platform,
      },
      this.restrictOpening,
    );
    if (open !== "confirm") return { open };
    // Bind the confirmation to this service lifetime, policy, attachment and file.
    // Never expose the path or filesystem identity in the public representation.
    const revision = createHmac("sha256", this.confirmationKey)
      .update(
        JSON.stringify([
          attachment.noteId,
          attachment.id,
          attachment.filename,
          attachment.storagePath,
          target.revision,
        ]),
      )
      .digest("hex");
    return { open: "confirm" as const, revision };
  }

  async openAttachment(
    chatId: string,
    noteId: string,
    attachmentId: string,
    revision?: string,
  ): Promise<void> {
    const attachment = this.requireScopedAttachment(
      chatId,
      noteId,
      attachmentId,
    );
    const refreshed = this.refreshAttachment(attachment);
    if (refreshed.status !== "available") {
      throw new AttachmentUnavailableError(refreshed.status);
    }
    const target = this.resolveAvailableTarget(attachment.storagePath);
    const current = this.opening(attachment, target);
    if (
      revision === undefined
        ? current.open !== "available"
        : current.open !== "confirm" || revision !== current.revision
    ) {
      throw new AttachmentOpenBlockedError();
    }
    const actions = this.requireNativeFileActions();
    if (!actions.supported) throw new NativeFileActionUnsupportedError();
    await this.runNativeAction(() => actions.open(target.absolutePath));
  }

  async revealAttachment(
    chatId: string,
    noteId: string,
    attachmentId: string,
  ): Promise<void> {
    const attachment = this.requireScopedAttachment(
      chatId,
      noteId,
      attachmentId,
    );
    const refreshed = this.refreshAttachment(attachment);
    const actions = this.requireNativeFileActions();
    if (!actions.supported) throw new NativeFileActionUnsupportedError();
    const containingDirectory = this.resolveSafeContainingDirectory(
      attachment.storagePath,
    );
    const path =
      refreshed.status === "available"
        ? this.resolveAvailableTarget(attachment.storagePath).absolutePath
        : containingDirectory;
    await this.runNativeAction(() => actions.reveal(path, containingDirectory));
  }

  private refreshAttachment(attachment: StoredNoteAttachment): NoteAttachment {
    const observation = this.requireAttachmentStore().observe(
      attachment.storagePath,
    );
    if (observation.status !== "available") {
      return this.toPublicAttachment({
        ...attachment,
        status: observation.status,
      });
    }
    const { byteSize, modifiedAt } = observation;
    if (byteSize === undefined || modifiedAt === undefined) {
      throw new Error("Managed attachment metadata is unavailable.");
    }
    if (
      byteSize !== attachment.byteSize ||
      modifiedAt !== attachment.modifiedAt
    ) {
      this.repository.updateAttachmentMetadata(
        attachment.id,
        byteSize,
        modifiedAt,
      );
    }
    return this.toPublicAttachment({
      ...attachment,
      byteSize,
      modifiedAt,
      status: "available",
    });
  }

  private requireScopedAttachment(
    chatId: string,
    noteId: string,
    attachmentId: string,
  ): StoredNoteAttachment {
    const attachment = this.repository.getAttachment(
      chatId,
      noteId,
      attachmentId,
    );
    if (!attachment) throw new ProjectNotFoundError();
    return attachment;
  }

  private actionCapabilities(
    attachment: StoredNoteAttachment,
    status: NoteAttachment["status"],
  ): NoteAttachment["actions"] {
    const actions = this.nativeFileActions;
    if (!actions?.supported) {
      return { open: "unsupported", reveal: "unsupported" };
    }
    let reveal: NonNullable<NoteAttachment["actions"]>["reveal"] =
      "unavailable";
    try {
      this.resolveSafeContainingDirectory(attachment.storagePath);
      reveal = "available";
    } catch {
      // Unsafe or unavailable ancestors cannot be revealed.
    }
    if (status !== "available") return { open: "unavailable", reveal };
    try {
      const target = this.resolveAvailableTarget(attachment.storagePath);
      return { ...this.opening(attachment, target), reveal };
    } catch {
      return { open: "unavailable", reveal };
    }
  }

  private refreshedNote(chatId: string, noteId: string): Note {
    const note = this.getChat(chatId).notes.find(
      (candidate) => candidate.id === noteId,
    );
    if (!note) throw new ProjectNotFoundError();
    return note;
  }

  private installAttachments(
    attachments: Array<{
      filename: string;
      mediaType: string;
      byteSize: number;
      content: Uint8Array;
    }>,
    createdAt: number,
  ): Array<{
    id: string;
    filename: string;
    mediaType: string;
    storagePath: string;
    byteSize: number;
    modifiedAt: number;
    createdAt: number;
  }> {
    // Reads order equal creation times by ID. Assign those IDs in upload order.
    const ids = attachments.map(() => this.idFactory()).sort();
    const installed = [];
    try {
      for (const [index, attachment] of attachments.entries()) {
        const id = ids[index];
        const created = this.requireAttachmentStore().create({
          attachmentId: id,
          filename: attachment.filename,
          content: attachment.content,
        });
        installed.push({
          id,
          filename: attachment.filename,
          mediaType: attachment.mediaType,
          storagePath: created.storagePath,
          byteSize: created.byteSize,
          modifiedAt: created.modifiedAt,
          createdAt,
        });
      }
      return installed;
    } catch (error) {
      this.cleanup(installed.map((attachment) => attachment.storagePath));
      throw error;
    }
  }

  private cleanup(storagePaths: string[]): void {
    if (!this.attachmentStore) return;
    for (const storagePath of storagePaths) {
      try {
        this.attachmentStore.remove(storagePath);
      } catch {
        // Reference changes are already committed; cleanup is best effort.
      }
    }
  }

  private requireAttachmentStore(): AttachmentStore {
    if (!this.attachmentStore) {
      throw new Error("Managed attachment storage is unavailable.");
    }
    return this.attachmentStore;
  }

  private resolveAvailableTarget(storagePath: string) {
    const resolver = this.requireAttachmentStore().resolveAvailableTarget;
    if (!resolver)
      throw new Error("Native attachment actions are unavailable.");
    try {
      return resolver.call(this.attachmentStore, storagePath);
    } catch (error) {
      if (error instanceof ManagedAttachmentUnavailableError) {
        throw new AttachmentUnavailableError(error.status);
      }
      throw error;
    }
  }

  private resolveSafeContainingDirectory(storagePath: string): string {
    const resolver =
      this.requireAttachmentStore().resolveSafeContainingDirectory;
    if (!resolver)
      throw new Error("Native attachment actions are unavailable.");
    try {
      return resolver.call(this.attachmentStore, storagePath);
    } catch (error) {
      if (error instanceof ManagedAttachmentUnavailableError) {
        throw new AttachmentUnavailableError(error.status);
      }
      throw error;
    }
  }

  private requireNativeFileActions(): NativeFileActions {
    if (!this.nativeFileActions) {
      throw new NativeFileActionUnsupportedError();
    }
    return this.nativeFileActions;
  }

  private async runNativeAction(operation: () => Promise<void>): Promise<void> {
    try {
      await operation();
    } catch (error) {
      if (
        error instanceof NativeFileActionUnsupportedError ||
        error instanceof NativeFileActionFailedError
      ) {
        throw error;
      }
      throw new NativeFileActionFailedError();
    }
  }

  private toPublicAttachment(attachment: StoredNoteAttachment): NoteAttachment {
    return {
      id: attachment.id,
      noteId: attachment.noteId,
      filename: attachment.filename,
      mediaType: attachment.mediaType,
      byteSize: attachment.byteSize,
      modifiedAt: attachment.modifiedAt,
      createdAt: attachment.createdAt,
      status: attachment.status,
      actions: this.actionCapabilities(attachment, attachment.status),
    };
  }
}
