import type {
  DateRange,
  HistoryRequest,
  MessageSearch,
  SearchPage,
} from "../domain/workspace-search.js";
import type { ConversationDraft, DraftFields } from "../domain/drafts.js";
import type {
  PreferenceInput,
  WorkspacePreferences,
} from "../domain/preferences.js";
import type { HomeCheck, HomeInfo } from "../domain/home.js";
import type {
  ExampleSummary,
  ExampleDetail,
  CopyExampleResult,
} from "../domain/examples.js";
import type {
  Chat,
  ChatDetail,
  DashboardTask,
  Note,
  ProjectPinState,
  ProjectArchiveState,
} from "../domain/types.js";
import type { Label } from "../domain/validation.js";
import {
  TASK_STATUSES,
  type TaskStatus,
  type TaskStatusChange,
} from "../domain/task-status.js";
import type {
  BackupPreview,
  ImportOptions,
  ImportResult,
  ProjectSelection,
} from "../domain/database-transfer.js";
export class NoteBodyConflictError extends Error {}

export class TaskStatusConflictError extends Error {
  constructor(
    readonly taskStatus: TaskStatus | null,
    message?: string,
  ) {
    super(
      message ??
        "The task status changed elsewhere. Choose a status to try again.",
    );
  }
}

export class ImportOutcomeUnknownError extends Error {
  constructor() {
    super(
      "The import result could not be confirmed. Refresh and check your projects before importing again.",
    );
    this.name = "ImportOutcomeUnknownError";
  }
}
import type {
  BatchNotesInput,
  CreateChatInput,
  CreateNoteInput,
  UpdateChatInput,
  UpdateNoteInput,
} from "../domain/validation.js";

export type SaveDraftInput = DraftFields & {
  revision: string | null;
  keepAttachmentIds: string[];
};
export type SentDraft = Note & { draftRevision: string; replayed?: true };

export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface ApiClient {
  getDraft(id: string): Promise<ConversationDraft>;
  saveDraft(
    id: string,
    input: SaveDraftInput,
    files: File[],
  ): Promise<ConversationDraft>;
  sendDraft(
    id: string,
    revision: string,
    createdAt?: number,
  ): Promise<SentDraft>;
  getAttachmentRestriction(): Promise<{ restricted: boolean }>;
  setAttachmentRestriction(
    restricted: boolean,
  ): Promise<{ restricted: boolean }>;
  openConfirmedAttachment(
    chatId: string,
    noteId: string,
    attachmentId: string,
    revision: string,
  ): Promise<void>;
  getPreferences(): Promise<WorkspacePreferences>;
  initializePreferences(input: PreferenceInput): Promise<WorkspacePreferences>;
  updatePreferences(input: PreferenceInput): Promise<WorkspacePreferences>;
  homeInfo(): Promise<HomeInfo>;
  checkReleases(): Promise<HomeCheck>;
  listExamples(): Promise<ExampleSummary[]>;
  getExample(slug: string): Promise<ExampleDetail>;
  copyExample(slug: string, revision: number): Promise<CopyExampleResult>;
  matchingChats(range: DateRange, signal: AbortSignal): Promise<string[]>;
  searchMessages(
    input: MessageSearch,
    signal: AbortSignal,
  ): Promise<SearchPage>;
  getHistory(
    id: string,
    input: HistoryRequest,
    signal?: AbortSignal,
  ): Promise<ChatDetail>;
  listChats(): Promise<Chat[]>;
  listDashboardTasks(): Promise<DashboardTask[]>;
  locateDashboardSource(noteId: string): Promise<{ chatId: string }>;
  getChat(id: string): Promise<ChatDetail>;
  createSubthread(
    id: string,
    input: { title: string; sourceNoteId?: string },
  ): Promise<Chat>;
  getProject(id: string): Promise<ChatDetail[]>;
  createChat(input: CreateChatInput): Promise<Chat>;
  updateChat(id: string, input: UpdateChatInput): Promise<Chat>;
  setChatArchived(id: string, archived: boolean): Promise<ProjectArchiveState>;
  setChatAlert(
    id: string,
    enabled: boolean,
  ): Promise<Pick<Chat, "manualAlert">>;
  setChatPinned(id: string, pinned: boolean): Promise<ProjectPinState>;
  deleteChat(id: string): Promise<void>;
  appendNote(id: string, input: CreateNoteInput): Promise<Note>;
  updateNote(
    chatId: string,
    noteId: string,
    input: UpdateNoteInput,
  ): Promise<Note>;
  deleteNote(chatId: string, noteId: string): Promise<void>;
  batchNotes(chatId: string, input: BatchNotesInput): Promise<void>;
  setTaskStatus(
    chatId: string,
    noteId: string,
    change: TaskStatusChange,
  ): Promise<{ taskStatus: TaskStatus | null }>;
  setNoteLabel(
    chatId: string,
    noteId: string,
    label: Label,
    applied: boolean,
  ): Promise<Label[]>;
  openAttachment(
    chatId: string,
    noteId: string,
    attachmentId: string,
  ): Promise<void>;
  revealAttachment(
    chatId: string,
    noteId: string,
    attachmentId: string,
  ): Promise<void>;
  exportDatabase(selection?: ProjectSelection): Promise<Blob>;
  previewDatabase(file: Blob): Promise<BackupPreview>;
  importDatabase(file: Blob, options: ImportOptions): Promise<ImportResult>;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData =
    typeof FormData !== "undefined" && init?.body instanceof FormData;
  const response = await fetch(path, {
    ...init,
    headers:
      init?.body && !isFormData
        ? { "Content-Type": "application/json", ...init.headers }
        : init?.headers,
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
      code?: string;
      taskStatus?: unknown;
    } | null;
    if (response.status === 409 && payload?.code === "note_body_conflict")
      throw new NoteBodyConflictError(payload.message);
    if (
      response.status === 409 &&
      payload?.code === "task_status_conflict" &&
      (payload.taskStatus === null ||
        TASK_STATUSES.some((status) => status === payload.taskStatus))
    ) {
      throw new TaskStatusConflictError(
        payload.taskStatus as TaskStatus | null,
        payload.message,
      );
    }
    throw new RequestError(
      response.status,
      payload?.message ?? "The local service could not complete that request.",
      payload?.code,
    );
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

const draftPath = (id: string) => `/api/chats/${encodeURIComponent(id)}/draft`;

export const apiClient: ApiClient = {
  getDraft: (id) => request(draftPath(id), { cache: "no-store" }),
  saveDraft: (id, input, files) => {
    const form = new FormData();
    form.set("draft", JSON.stringify(input));
    for (const file of files) form.append("files", file);
    return request(draftPath(id), { method: "PUT", body: form });
  },
  sendDraft: (id, revision, createdAt) =>
    request(`${draftPath(id)}/send`, {
      method: "POST",
      body: JSON.stringify({ revision, createdAt }),
    }),
  getAttachmentRestriction: () =>
    request("/api/preferences/attachment-opening", { cache: "no-store" }),
  setAttachmentRestriction: (restricted) =>
    request("/api/preferences/attachment-opening", {
      method: "POST",
      body: JSON.stringify({ restricted }),
    }),
  openConfirmedAttachment: (chatId, noteId, attachmentId, revision) =>
    request<void>(
      attachmentPath(chatId, noteId, attachmentId, "open-confirmed"),
      { method: "POST", body: JSON.stringify({ revision }) },
    ),
  getPreferences: () =>
    request("/api/preferences?dashboard=2", { cache: "no-store" }),
  initializePreferences: (input) =>
    request("/api/preferences/initialize?dashboard=2", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updatePreferences: (input) =>
    request("/api/preferences?dashboard=2", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  homeInfo: () => request<HomeInfo>("/api/home/info"),
  checkReleases: () =>
    request<HomeCheck>("/api/home/releases/check", {
      method: "POST",
      body: "{}",
    }),
  listExamples: () => request<ExampleSummary[]>("/api/examples"),
  getExample: (slug) =>
    request<ExampleDetail>(`/api/examples/${encodeURIComponent(slug)}`),
  copyExample: async (slug, revision) => {
    let response: Response;
    const unknown = () =>
      new Error(
        "The copy result could not be confirmed. Refresh and check Projects before trying again.",
      );
    try {
      response = await fetch(
        `/api/examples/${encodeURIComponent(slug)}/copies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision }),
        },
      );
    } catch {
      throw unknown();
    }
    if (response.status >= 500) throw unknown();
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      throw new Error(body?.message ?? "The example could not be copied.");
    }
    try {
      return (await response.json()) as CopyExampleResult;
    } catch {
      throw unknown();
    }
  },
  matchingChats: (range, signal) =>
    request<string[]>("/api/search/dates", {
      method: "POST",
      body: JSON.stringify(range),
      signal,
    }),
  searchMessages: (input, signal) =>
    request<SearchPage>("/api/search/messages", {
      method: "POST",
      body: JSON.stringify(input),
      signal,
    }),
  getHistory: (id, input, signal) =>
    request<ChatDetail>(`/api/chats/${encodeURIComponent(id)}/history`, {
      method: "POST",
      body: JSON.stringify(input),
      signal,
    }),
  listChats: () => request<Chat[]>("/api/chats"),
  listDashboardTasks: () => request<DashboardTask[]>("/api/dashboard/tasks"),
  locateDashboardSource: (noteId) =>
    request<{ chatId: string }>(
      `/api/dashboard/sources/${encodeURIComponent(noteId)}`,
    ),
  getChat: (id) => request<ChatDetail>(`/api/chats/${encodeURIComponent(id)}`),
  createSubthread: (id, input) =>
    request<Chat>(`/api/chats/${encodeURIComponent(id)}/subthreads`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  getProject: (id) =>
    request<ChatDetail[]>(`/api/chats/${encodeURIComponent(id)}/project`),
  createChat: (input) =>
    request<Chat>("/api/chats", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateChat: (id, input) =>
    request<Chat>(`/api/chats/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  setChatArchived: (id, archived) =>
    request<ProjectArchiveState>(
      `/api/chats/${encodeURIComponent(id)}/archive`,
      {
        method: archived ? "PUT" : "DELETE",
      },
    ),
  setChatAlert: (id, enabled) =>
    request<Pick<Chat, "manualAlert">>(
      `/api/chats/${encodeURIComponent(id)}/alert`,
      {
        method: enabled ? "PUT" : "DELETE",
      },
    ),
  setChatPinned: (id, pinned) =>
    request<ProjectPinState>(`/api/chats/${encodeURIComponent(id)}/pin`, {
      method: pinned ? "PUT" : "DELETE",
    }),
  deleteChat: async (id) => {
    await request<void>(`/api/chats/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  appendNote: (id, input) => {
    const form = noteFormData(input);
    return request<Note>(`/api/chats/${encodeURIComponent(id)}/notes`, {
      method: "POST",
      body: form,
    });
  },
  updateNote: (chatId, noteId, input) => {
    const path = `/api/chats/${encodeURIComponent(chatId)}/notes/${encodeURIComponent(noteId)}`;
    return request<Note>(path, {
      method: "PATCH",
      body: noteFormData(input),
    });
  },
  deleteNote: async (chatId, noteId) => {
    await request<void>(
      `/api/chats/${encodeURIComponent(chatId)}/notes/${encodeURIComponent(noteId)}`,
      { method: "DELETE" },
    );
  },
  batchNotes: async (chatId, input) => {
    const unknown = () =>
      new Error(
        "The result could not be confirmed. Refresh and check your messages before trying again.",
      );
    let response: Response;
    try {
      response = await fetch(
        `/api/chats/${encodeURIComponent(chatId)}/notes/batch`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
    } catch {
      throw unknown();
    }
    if (response.status === 204) return;
    if (response.ok || response.status >= 500) throw unknown();
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new Error(
      payload?.message ?? "The selected messages could not be processed.",
    );
  },
  setTaskStatus: (chatId, noteId, change) =>
    request(
      `/api/chats/${encodeURIComponent(chatId)}/notes/${encodeURIComponent(noteId)}/task-status`,
      {
        method: "PUT",
        body: JSON.stringify(change),
      },
    ),
  setNoteLabel: (chatId, noteId, label, applied) =>
    request<Label[]>(
      `/api/chats/${encodeURIComponent(chatId)}/notes/${encodeURIComponent(noteId)}/labels/${encodeURIComponent(label)}`,
      { method: applied ? "PUT" : "DELETE" },
    ),
  openAttachment: async (chatId, noteId, attachmentId) => {
    await request<void>(attachmentPath(chatId, noteId, attachmentId, "open"), {
      method: "POST",
      body: "{}",
    });
  },
  revealAttachment: async (chatId, noteId, attachmentId) => {
    await request<void>(
      attachmentPath(chatId, noteId, attachmentId, "reveal"),
      { method: "POST", body: "{}" },
    );
  },
  exportDatabase: async (selection = "all") => {
    const response = await fetch("/api/database/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection }),
    });
    if (!response.ok) throw new Error("The database could not be exported.");
    return response.blob();
  },
  previewDatabase: async (file) => {
    const response = await fetch("/api/database/import/preview", {
      method: "POST",
      headers: {
        "Content-Type": "application/vnd.on-track.backup+sqlite",
      },
      body: file,
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      throw new Error(payload?.message ?? "The backup could not be previewed.");
    }
    return response.json() as Promise<BackupPreview>;
  },
  importDatabase: async (file, options) => {
    const form = new FormData();
    form.set("options", JSON.stringify(options));
    form.append("file", file, "backup.on-track-backup");
    let response: Response;
    try {
      response = await fetch("/api/database/import", {
        method: "POST",
        body: form,
      });
    } catch {
      throw new ImportOutcomeUnknownError();
    }
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      throw new Error(
        payload?.message ?? "The database could not be imported.",
      );
    }
    try {
      return (await response.json()) as ImportResult;
    } catch {
      throw new ImportOutcomeUnknownError();
    }
  },
};

function noteFormData(input: CreateNoteInput | UpdateNoteInput): FormData {
  const form = new FormData();
  if ("expectedBody" in input && input.expectedBody !== undefined) {
    form.set(
      "bodyChange",
      JSON.stringify({
        body: input.body,
        expectedBody: input.expectedBody,
        expectedMetadata: input.expectedMetadata,
      }),
    );
  } else if (input.body !== undefined) form.set("body", input.body);
  if (input.sender !== undefined) form.set("sender", input.sender ?? "");
  if (input.createdAt !== undefined) {
    form.set("createdAt", String(input.createdAt));
  }
  if ("keepAttachmentIds" in input) {
    if (input.keepAttachmentIds !== undefined) {
      form.set("replaceAttachments", "true");
    }
    for (const id of input.keepAttachmentIds ?? []) {
      form.append("keepAttachmentIds", id);
    }
  }
  for (const file of input.files ?? []) form.append("files", file);
  return form;
}

export function attachmentPath(
  chatId: string,
  noteId: string,
  attachmentId: string,
  action: "open" | "open-confirmed" | "reveal" | "preview",
): string {
  return `/api/chats/${encodeURIComponent(chatId)}/notes/${encodeURIComponent(noteId)}/attachments/${encodeURIComponent(attachmentId)}/${action}`;
}
