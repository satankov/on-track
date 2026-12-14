import {
  dateRangeSchema,
  historySchema,
  messageSearchSchema,
} from "../domain/workspace-search.js";
import { WorkspaceSearch } from "./workspace-search.js";
import { registerDraftRoutes } from "./draft-routes.js";
import { DraftConflictError, DraftFileSelectionError } from "./db/drafts.js";
import {
  InvalidSubthreadError,
  NoteBodyConflictError,
  TaskStatusConflictError,
} from "./db/repository.js";
import { BatchContentsChangedError } from "./db/batch-notes.js";
import {
  LabelConfigurationConflictError,
  InvalidLabelConfigurationError,
} from "./db/project-labels.js";
import {
  readAttachmentRestriction,
  writeAttachmentRestriction,
} from "./db/preferences.js";
import { registerPreferenceRoutes } from "./preferences-routes.js";
import { createHomeService, type HomeService } from "./home/service.js";
import { registerHomeRoutes } from "./home/routes.js";
import { registerExampleRoutes } from "./examples/routes.js";
import { ArchivedProjectPinError } from "./db/repository.js";
import type Database from "better-sqlite3";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";
import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { z, ZodError } from "zod";

import {
  AttachmentCopyError,
  AttachmentUnavailableError,
  AttachmentOpenBlockedError,
  ChatService,
  InvalidInputError,
  ProjectNotFoundError,
  type AttachmentStore,
} from "./chat-service.js";
import {
  NativeFileActionFailedError,
  NativeFileActionUnsupportedError,
  SystemNativeFileActions,
  type NativeFileActions,
} from "./native-file-actions.js";
import { registerPicturePreviewRoute } from "./attachments/picture-preview-route.js";
import { ManagedAttachmentStore } from "./attachments/managed-attachment-store.js";
import {
  sanitizeAttachmentFilename,
  sanitizeAttachmentMediaType,
} from "./attachment-metadata.js";
import { openDatabase } from "./db/database.js";
import { SqliteChatRepository } from "./db/repository.js";
import {
  MaintenanceBusyError,
  MaintenanceGate,
} from "./database-transfer/maintenance-gate.js";
import { registerDatabaseTransferRoutes } from "./database-transfer/routes.js";
import type { StagedUpload } from "./database-transfer/staged-upload.js";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_ATTACHMENT_BYTES,
  editMetadataSchema,
  type EditMetadata,
} from "../domain/validation.js";

interface BuildAppOptions {
  homeService?: HomeService;
  database: Database.Database;
  databasePath?: string;
  dataDirectory?: string;
  attachmentStore?: AttachmentStore & Pick<ManagedAttachmentStore, "read">;
  maintenanceGate?: MaintenanceGate;
  onDatabaseClosed?: () => void | Promise<void>;
  exportDirectoryCleanup?: (path: string) => void;
  stagedUploadCleanup?: (staged: StagedUpload) => void;
  idFactory?: () => string;
  clock?: () => number;
  nativeFileActions?: NativeFileActions;
}

const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;
const NATIVE_ACTION_RATE_LIMIT_WINDOW_MS = 60_000;
const MULTIPART_BODY_LIMIT_BYTES = 128 * 1024 * 1024;

function isDatabaseTransferRateLimitError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    error.statusCode === 429 &&
    "code" in error &&
    error.code === "rate_limited"
  );
}

function isNativeActionRateLimitError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    error.statusCode === 429 &&
    "code" in error &&
    error.code === "native_action_rate_limited"
  );
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: MULTIPART_BODY_LIMIT_BYTES });
  let database = options.database;
  let search: WorkspaceSearch | undefined;
  const dataDirectory =
    options.dataDirectory ??
    (options.databasePath ? dirname(options.databasePath) : undefined);
  const attachmentStore =
    options.attachmentStore ??
    (dataDirectory ? new ManagedAttachmentStore(dataDirectory) : undefined);
  const maintenanceGate = options.maintenanceGate ?? new MaintenanceGate();
  const nativeFileActions =
    options.nativeFileActions ?? new SystemNativeFileActions();
  const exportDirectoryCleanup =
    options.exportDirectoryCleanup ??
    ((path: string) => rmSync(path, { recursive: true, force: true }));
  const stagedUploadCleanup =
    options.stagedUploadCleanup ?? ((staged: StagedUpload) => staged.dispose());
  let repository = new SqliteChatRepository(database);
  let service = createService();

  function createService(): ChatService {
    return new ChatService(
      repository,
      options.idFactory,
      options.clock,
      attachmentStore,
      nativeFileActions,
      () => readAttachmentRestriction(database),
    );
  }

  function reopenDatabase(databasePath: string): void {
    search?.close();
    search = undefined;
    database = openDatabase(databasePath);
    repository = new SqliteChatRepository(database);
    service = createService();
  }

  app.addContentTypeParser(
    ["application/octet-stream", "application/vnd.on-track.backup+sqlite"],
    (_request, payload, done) => done(null, payload),
  );

  void app.register(multipart, {
    limits: {
      fileSize: MAX_ATTACHMENT_BYTES,
      files: MAX_ATTACHMENTS_PER_MESSAGE,
      parts: MAX_ATTACHMENTS_PER_MESSAGE + 4,
    },
  });

  const conditionalBody = z
    .object({
      body: z.string().max(10_000),
      expectedBody: z.string().max(10_000),
      expectedMetadata: editMetadataSchema.optional(),
    })
    .strict();

  async function parseMultipartNote(request: {
    parts: () => AsyncIterableIterator<
      | {
          type: "file";
          filename?: string;
          mimetype?: string;
          toBuffer: () => Promise<Buffer>;
        }
      | { type: "field"; fieldname: string; value: unknown }
    >;
  }): Promise<{
    body?: string;
    expectedBody?: string;
    expectedMetadata?: EditMetadata;
    sender?: string | null;
    createdAt?: number;
    keepAttachmentIds?: string[];
    replaceAttachments?: true;
    attachments: {
      filename: string;
      mediaType: string;
      byteSize: number;
      content: Buffer;
    }[];
  }> {
    let body: string | undefined;
    let expectedBody: string | undefined;
    let expectedMetadata: EditMetadata | undefined;
    let sender: string | null | undefined;
    let senderSeen = false;
    let createdAt: number | undefined;
    let keepAttachmentIds: string[] | undefined;
    let replaceAttachments: true | undefined;
    const attachments = [];
    try {
      for await (const part of request.parts()) {
        if (part.type === "file") {
          const content = await part.toBuffer();
          attachments.push({
            filename: sanitizeAttachmentFilename(part.filename),
            mediaType: sanitizeAttachmentMediaType(part.mimetype),
            byteSize: content.byteLength,
            content,
          });
          continue;
        }
        if (part.fieldname === "body" && typeof part.value === "string") {
          if (expectedBody !== undefined) throw new InvalidInputError();
          body = part.value.replace(/\r\n?/g, "\n");
        }
        if (part.fieldname === "bodyChange") {
          if (body !== undefined || typeof part.value !== "string")
            throw new InvalidInputError();
          // FormData normalizes line endings in plain string fields. JSON keeps
          // both the original source and its proposed replacement byte-for-byte.
          const change = conditionalBody.parse(JSON.parse(part.value));
          body = change.body;
          expectedBody = change.expectedBody;
          expectedMetadata = change.expectedMetadata;
        }
        if (part.fieldname === "sender") {
          if (senderSeen || typeof part.value !== "string") {
            throw new InvalidInputError();
          }
          senderSeen = true;
          sender = part.value === "" ? null : part.value;
        }
        if (part.fieldname === "createdAt") {
          const timestamp = Number(part.value);
          if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
            throw new InvalidInputError();
          }
          createdAt = timestamp;
        }
        if (
          part.fieldname === "keepAttachmentIds" &&
          typeof part.value === "string"
        ) {
          (keepAttachmentIds ??= []).push(part.value);
        }
        if (part.fieldname === "replaceAttachments") {
          if (part.value !== "true") throw new InvalidInputError();
          replaceAttachments = true;
        }
      }
    } catch {
      throw new InvalidInputError();
    }
    return {
      body,
      expectedBody,
      expectedMetadata,
      sender,
      createdAt,
      keepAttachmentIds,
      replaceAttachments,
      attachments,
    };
  }

  const requestLeases = new WeakMap<object, () => void>();
  app.addHook("onResponse", async (request) => {
    requestLeases.get(request)?.();
    requestLeases.delete(request);
  });
  app.addHook("onRequestAbort", async (request) => {
    requestLeases.get(request)?.();
    requestLeases.delete(request);
  });

  app.addHook("onRequest", async (request, reply) => {
    reply
      .header(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      )
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .header("X-Frame-Options", "DENY");

    if (!request.headers.host || !LOOPBACK_HOST.test(request.headers.host)) {
      return reply.code(421).send({
        code: "invalid_host",
        message: "Request host is not allowed.",
      });
    }

    const origin = request.headers.origin;
    if (origin !== undefined && origin !== `http://${request.headers.host}`) {
      return reply.code(403).send({
        code: "invalid_origin",
        message: "Request origin is not allowed.",
      });
    }
    // Route identity is decoded by the router; the raw URL is not a boundary.
    const route = request.routeOptions.url;
    if (!route?.startsWith("/api/")) return;
    const site = request.headers["sec-fetch-site"];
    if (site !== undefined && site !== "same-origin" && site !== "none") {
      return reply.code(403).send({
        code: "invalid_origin",
        message: "Request origin is not allowed.",
      });
    }
    if (route !== "/api/health") {
      requestLeases.set(request, maintenanceGate.enterRequest());
    }
  });

  registerPreferenceRoutes(app, () => database);
  registerDraftRoutes(app, () => service, maintenanceGate);

  app.setErrorHandler((error, _request, reply) => {
    if (
      error instanceof ZodError ||
      error instanceof DraftFileSelectionError ||
      error instanceof InvalidInputError ||
      error instanceof InvalidSubthreadError ||
      error instanceof InvalidLabelConfigurationError
    ) {
      return reply.code(400).send({
        code: "invalid_input",
        message: "Please check the submitted values.",
      });
    }
    if (error instanceof DraftConflictError)
      return reply
        .code(409)
        .send({ code: "draft_conflict", message: error.message });
    if (error instanceof NoteBodyConflictError)
      return reply.code(409).send({
        code: "note_body_conflict",
        message:
          "This message changed in another window. Review the latest message before trying again.",
      });
    if (error instanceof TaskStatusConflictError)
      return reply.code(409).send({
        code: "task_status_conflict",
        taskStatus: error.taskStatus,
        message: error.message,
      });
    if (error instanceof LabelConfigurationConflictError)
      return reply.code(409).send({
        code: "label_conflict",
        message:
          "Project labels changed in another window. Reload the project before saving.",
      });
    if (error instanceof ArchivedProjectPinError) {
      return reply
        .code(409)
        .send({ code: "project_archived", message: error.message });
    }
    if (error instanceof ProjectNotFoundError) {
      return reply
        .code(404)
        .send({ code: "not_found", message: error.message });
    }
    if (error instanceof AttachmentUnavailableError) {
      return reply.code(409).send({
        code: "attachment_unavailable",
        message: error.message,
        status: error.status,
      });
    }
    if (error instanceof BatchContentsChangedError)
      return reply
        .code(409)
        .send({ code: "batch_changed", message: error.message });
    if (error instanceof AttachmentCopyError)
      return reply
        .code(409)
        .send({ code: "attachment_copy_failed", message: error.message });
    if (error instanceof AttachmentOpenBlockedError) {
      return reply.code(409).send({
        code: "attachment_open_blocked",
        message: error.message,
      });
    }
    if (error instanceof NativeFileActionUnsupportedError) {
      return reply.code(501).send({
        code: "native_action_unsupported",
        message: error.message,
      });
    }
    if (error instanceof NativeFileActionFailedError) {
      return reply.code(503).send({
        code: "native_action_failed",
        message: error.message,
      });
    }
    if (error instanceof MaintenanceBusyError) {
      return reply.code(503).send({
        code: "maintenance_busy",
        message: error.message,
      });
    }
    if (isDatabaseTransferRateLimitError(error)) {
      return reply.code(429).send({
        code: "rate_limited",
        message: "Database transfer is temporarily rate-limited.",
      });
    }
    if (isNativeActionRateLimitError(error)) {
      return reply.code(429).send({
        code: "native_action_rate_limited",
        message: "Native file actions are temporarily rate-limited.",
      });
    }

    app.log.error(error);
    return reply
      .code(500)
      .send({ code: "internal_error", message: "Something went wrong." });
  });

  registerHomeRoutes(
    app,
    options.homeService ??
      createHomeService({ version: null, platform: process.platform }),
  );

  app.get("/api/health", async () => ({ status: "ok" }));
  void app.register(async (examples) =>
    registerExampleRoutes(examples, {
      database: () => database,
      detail: (id) => service.getChat(id),
      store: attachmentStore,
      gate: maintenanceGate,
      clock: options.clock ?? Date.now,
    }),
  );

  app.post("/api/search/dates", { bodyLimit: 4096 }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const range = dateRangeSchema.parse(request.body);
    return maintenanceGate.runRead(() => repository.matchingChats(range));
  });
  app.post(
    "/api/search/messages",
    { bodyLimit: 4096 },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const input = messageSearchSchema.parse(request.body);
      return maintenanceGate.runRead(() =>
        (search ??= new WorkspaceSearch(database)).search(input),
      );
    },
  );
  app.post<{ Params: { id: string } }>(
    "/api/chats/:id/history",
    { bodyLimit: 4096 },
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const input = historySchema.parse(request.body);
      return maintenanceGate.runMutation(() =>
        service.getChat(request.params.id, input),
      );
    },
  );
  app.get("/api/chats", async () =>
    maintenanceGate.runRead(() => service.listChats()),
  );
  app.get("/api/dashboard/tasks", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return maintenanceGate.runRead(() => service.listDashboardTasks());
  });
  app.get<{ Params: { noteId: string } }>(
    "/api/dashboard/sources/:noteId",
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      return maintenanceGate.runRead(() =>
        service.locateDashboardSource(request.params.noteId),
      );
    },
  );
  app.post("/api/chats", async (request, reply) => {
    const chat = await maintenanceGate.runMutation(() =>
      service.createChat(request.body),
    );
    return reply.code(201).send(chat);
  });
  app.get<{ Params: { id: string } }>("/api/chats/:id", async (request) =>
    maintenanceGate.runMutation(() => service.getChat(request.params.id)),
  );
  app.post<{ Params: { id: string } }>(
    "/api/chats/:id/subthreads",
    async (request, reply) => {
      const chat = await maintenanceGate.runMutation(() =>
        service.createSubthread(request.params.id, request.body),
      );
      return reply.code(201).send(chat);
    },
  );
  app.get<{ Params: { id: string } }>(
    "/api/chats/:id/project",
    async (request) =>
      maintenanceGate.runMutation(() => service.getProject(request.params.id)),
  );
  app.patch<{ Params: { id: string } }>("/api/chats/:id", async (request) =>
    maintenanceGate.runMutation(() =>
      service.updateChat(request.params.id, request.body),
    ),
  );
  app.put<{ Params: { id: string } }>(
    "/api/chats/:id/archive",
    async (request) =>
      maintenanceGate.runMutation(() =>
        service.setChatArchived(request.params.id, true),
      ),
  );
  app.delete<{ Params: { id: string } }>(
    "/api/chats/:id/archive",
    async (request) =>
      maintenanceGate.runMutation(() =>
        service.setChatArchived(request.params.id, false),
      ),
  );
  app.put<{ Params: { id: string } }>("/api/chats/:id/alert", async (request) =>
    maintenanceGate.runMutation(() =>
      service.setChatAlert(request.params.id, true),
    ),
  );
  app.delete<{ Params: { id: string } }>(
    "/api/chats/:id/alert",
    async (request) =>
      maintenanceGate.runMutation(() =>
        service.setChatAlert(request.params.id, false),
      ),
  );
  app.put<{ Params: { id: string } }>("/api/chats/:id/pin", async (request) =>
    maintenanceGate.runMutation(() =>
      service.setChatPinned(request.params.id, true),
    ),
  );
  app.delete<{ Params: { id: string } }>(
    "/api/chats/:id/pin",
    async (request) =>
      maintenanceGate.runMutation(() =>
        service.setChatPinned(request.params.id, false),
      ),
  );
  app.delete<{ Params: { id: string } }>(
    "/api/chats/:id",
    async (request, reply) => {
      await maintenanceGate.runMutation(() =>
        service.deleteChat(request.params.id),
      );
      return reply.code(204).send();
    },
  );
  app.post<{ Params: { id: string } }>(
    "/api/chats/:id/notes/batch",
    { bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      await maintenanceGate.runMutation(() =>
        service.batchNotes(request.params.id, request.body),
      );
      return reply.code(204).send();
    },
  );
  app.post<{ Params: { id: string } }>(
    "/api/chats/:id/notes",
    async (request, reply) => {
      if (!request.isMultipart()) throw new InvalidInputError();
      const parsed = await parseMultipartNote(request);
      const note = await maintenanceGate.runMutation(() =>
        service.appendNote(request.params.id, parsed),
      );
      return reply.code(201).send(note);
    },
  );
  app.patch<{ Params: { id: string; noteId: string } }>(
    "/api/chats/:id/notes/:noteId",
    async (request) => {
      if (!request.isMultipart()) throw new InvalidInputError();
      const parsed = await parseMultipartNote(request);
      return maintenanceGate.runMutation(() =>
        service.updateNote(request.params.id, request.params.noteId, parsed),
      );
    },
  );
  app.delete<{ Params: { id: string; noteId: string } }>(
    "/api/chats/:id/notes/:noteId",
    async (request, reply) => {
      await maintenanceGate.runMutation(() =>
        service.deleteNote(request.params.id, request.params.noteId),
      );
      return reply.code(204).send();
    },
  );
  app.put<{ Params: { id: string; noteId: string } }>(
    "/api/chats/:id/notes/:noteId/task-status",
    async (request) =>
      maintenanceGate.runMutation(() =>
        service.setTaskStatus(
          request.params.id,
          request.params.noteId,
          request.body,
        ),
      ),
  );
  app.put<{ Params: { id: string; noteId: string; label: string } }>(
    "/api/chats/:id/notes/:noteId/labels/:label",
    async (request) =>
      maintenanceGate.runMutation(() =>
        service.setNoteLabel(
          request.params.id,
          request.params.noteId,
          request.params.label,
          true,
        ),
      ),
  );
  app.delete<{ Params: { id: string; noteId: string; label: string } }>(
    "/api/chats/:id/notes/:noteId/labels/:label",
    async (request) =>
      maintenanceGate.runMutation(() =>
        service.setNoteLabel(
          request.params.id,
          request.params.noteId,
          request.params.label,
          false,
        ),
      ),
  );

  registerPicturePreviewRoute(app, (chatId, noteId, attachmentId) =>
    maintenanceGate.runRead(() =>
      service.getPicturePreview(chatId, noteId, attachmentId),
    ),
  );

  void app.register(async (nativeApp) => {
    await nativeApp.register(rateLimit, {
      global: false,
      errorResponseBuilder: () => ({
        statusCode: 429,
        code: "native_action_rate_limited",
        message: "Native file actions are temporarily rate-limited.",
      }),
    });

    async function nativeRequestPreHandler(
      request: FastifyRequest,
      reply: FastifyReply,
    ) {
      const host = request.headers.host;
      const contentType = request.headers["content-type"]?.split(";", 1)[0];
      if (
        !host ||
        request.headers.origin !== `http://${host}` ||
        request.headers["sec-fetch-site"] !== "same-origin" ||
        request.headers["sec-fetch-mode"] !== "cors" ||
        request.headers["sec-fetch-dest"] !== "empty"
      ) {
        return reply.code(403).send({
          code: "native_action_forbidden",
          message: "Native file action request is not allowed.",
        });
      }
      if (
        contentType !== "application/json" ||
        typeof request.body !== "object" ||
        request.body === null ||
        Array.isArray(request.body)
      ) {
        return reply.code(400).send({
          code: "invalid_input",
          message: "Please check the submitted values.",
        });
      }
    }

    const setting = "/api/preferences/attachment-opening";
    const protection = z.strictObject({ restricted: z.boolean() });
    const nativeRateLimit = nativeApp.rateLimit({
      // Re-enabling protection is always available, including after many launches.
      allowList: (request) =>
        request.routeOptions.url === setting &&
        protection.safeParse(request.body).data?.restricted === true,
      max: 10,
      timeWindow: NATIVE_ACTION_RATE_LIMIT_WINDOW_MS,
    });
    const guarded = {
      bodyLimit: 2048,
      preHandler: [nativeRequestPreHandler, nativeRateLimit],
    };
    const routeOptions = {
      ...guarded,
      preHandler: [
        nativeRequestPreHandler,
        async (request: FastifyRequest) => {
          z.strictObject({}).parse(request.body);
        },
        nativeRateLimit,
      ],
    };
    nativeApp.get(setting, async (_request, reply) => {
      const restricted = await maintenanceGate.runRead(() =>
        readAttachmentRestriction(database),
      );
      return reply.header("Cache-Control", "no-store").send({ restricted });
    });
    nativeApp.post(setting, guarded, async (request, reply) => {
      const { restricted } = protection.parse(request.body);
      await maintenanceGate.runMutation(() => {
        writeAttachmentRestriction(database, restricted);
        service.invalidateOpenConfirmations();
      });
      return reply.header("Cache-Control", "no-store").send({ restricted });
    });
    nativeApp.post<{
      Params: { id: string; noteId: string; attachmentId: string };
    }>(
      "/api/chats/:id/notes/:noteId/attachments/:attachmentId/open-confirmed",
      guarded,
      async (request, reply) => {
        const { revision } = z
          .strictObject({ revision: z.string().regex(/^[a-f0-9]{64}$/) })
          .parse(request.body);
        const { id, noteId, attachmentId } = request.params;
        await maintenanceGate.runMutation(() =>
          service.openAttachment(id, noteId, attachmentId, revision),
        );
        return reply.code(204).send();
      },
    );

    nativeApp.post<{
      Params: { id: string; noteId: string; attachmentId: string };
    }>(
      "/api/chats/:id/notes/:noteId/attachments/:attachmentId/open",
      routeOptions,
      async (request, reply) => {
        await maintenanceGate.runMutation(() =>
          service.openAttachment(
            request.params.id,
            request.params.noteId,
            request.params.attachmentId,
          ),
        );
        return reply.code(204).send();
      },
    );

    nativeApp.post<{
      Params: { id: string; noteId: string; attachmentId: string };
    }>(
      "/api/chats/:id/notes/:noteId/attachments/:attachmentId/reveal",
      routeOptions,
      async (request, reply) => {
        await maintenanceGate.runMutation(() =>
          service.revealAttachment(
            request.params.id,
            request.params.noteId,
            request.params.attachmentId,
          ),
        );
        return reply.code(204).send();
      },
    );
  });

  void app.register(async (transferApp) => {
    await registerDatabaseTransferRoutes(transferApp, {
      database: () => database,
      databasePath: options.databasePath,
      dataDirectory,
      attachmentStore,
      maintenanceGate,
      reopenDatabase,
      oldStoragePaths: () => repository.listAllAttachmentStoragePaths(),
      exportDirectoryCleanup,
      stagedUploadCleanup,
      clock: options.clock,
      idFactory: options.idFactory,
    });
  });

  app.addHook("onClose", async () => {
    try {
      search?.close();
      if (database.open) database.close();
    } finally {
      await options.onDatabaseClosed?.();
    }
  });

  return app;
}
