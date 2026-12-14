import {
  EMPTY_DRAFT_FIELDS,
  type ConversationDraft,
} from "../domain/drafts.js";
import { defaultProjectLabels } from "../domain/labels.js";
import {
  DEFAULT_PREFERENCES,
  mergePreferences,
} from "../domain/preferences.js";
// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getExample, listExamples } from "../server/examples/catalog.js";
import { App } from "./App.js";
import {
  NoteBodyConflictError,
  TaskStatusConflictError,
  type ApiClient,
} from "./api.js";
import { useMessageSelection } from "./useMessageSelection.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function chooseMessageAction(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  row?: HTMLElement,
) {
  const scope = row ? within(row) : screen;
  await user.click(scope.getByRole("button", { name: "More message actions" }));
  await user.click(scope.getByRole("menuitem", { name }));
}

function createApi(overrides: Partial<ApiClient> = {}): ApiClient {
  let preferences = structuredClone(DEFAULT_PREFERENCES);
  const drafts = new Map<string, ConversationDraft>();
  const fileContents = new Map<string, File>();
  const empty = (): ConversationDraft => ({
    ...EMPTY_DRAFT_FIELDS,
    revision: null,
    attachments: [],
  });
  const appendNote = overrides.appendNote ?? vi.fn();
  return {
    getAttachmentRestriction: vi.fn(async () => ({ restricted: true })),
    setAttachmentRestriction: vi.fn(async (restricted: boolean) => ({
      restricted,
    })),
    openConfirmedAttachment: vi.fn(),
    getPreferences: vi.fn(async () => preferences),
    initializePreferences: vi.fn(
      async (input) =>
        (preferences = preferences.initialized
          ? preferences
          : { ...mergePreferences(preferences, input), initialized: true }),
    ),
    updatePreferences: vi.fn(
      async (input) =>
        (preferences = {
          ...mergePreferences(preferences, input),
          initialized: true,
        }),
    ),
    homeInfo: vi
      .fn()
      .mockResolvedValue({ version: "0.0.8", installation: "manual" }),
    checkReleases: vi.fn(),
    listExamples: vi.fn().mockResolvedValue([]),
    getExample: vi.fn(),
    copyExample: vi.fn(),
    matchingChats: vi.fn(),
    searchMessages: vi.fn(),
    getHistory: vi.fn(),
    listChats: vi.fn().mockResolvedValue([]),
    listDashboardTasks: vi.fn().mockResolvedValue([]),
    locateDashboardSource: vi.fn(),
    getChat: vi.fn(),
    createSubthread: vi.fn(),
    getProject: vi.fn(),
    createChat: vi.fn().mockResolvedValue({
      id: "chat-1",
      title: "Launch",
      accent: "coral",
      enabledLabels: ["todo", "milestone"],
      createdAt: 1,
      updatedAt: 1,
    }),
    updateChat: vi.fn(),
    setChatAlert: vi.fn(),
    setChatPinned: vi.fn(),
    setChatArchived: vi.fn(),
    deleteChat: vi.fn(),
    appendNote,
    getDraft: vi.fn(async (id) => drafts.get(id) ?? empty()),
    saveDraft: async (id, input, files) => {
      const attachments = (drafts.get(id)?.attachments ?? []).filter((item) =>
        input.keepAttachmentIds.includes(item.id),
      );
      for (const file of files) {
        const key = crypto.randomUUID();
        fileContents.set(key, file);
        attachments.push({
          id: key,
          filename: file.name,
          byteSize: file.size,
          status: "available",
        });
      }
      const draft = { ...input, revision: crypto.randomUUID(), attachments };
      drafts.set(id, draft);
      return draft;
    },
    sendDraft: async (id, _revision, createdAt) => {
      const draft = drafts.get(id)!;
      const note = await appendNote(id, {
        body: draft.body,
        ...(draft.sender.trim() ? { sender: draft.sender.trim() } : {}),
        ...(createdAt === undefined ? {} : { createdAt }),
        ...(draft.attachments.length
          ? {
              files: draft.attachments.map((item) =>
                fileContents.get(item.id)!,
              ),
            }
          : {}),
      });
      const draftRevision = crypto.randomUUID();
      drafts.set(id, { ...empty(), revision: draftRevision });
      return { ...note, draftRevision };
    },
    updateNote: vi.fn(),
    deleteNote: vi.fn(),
    batchNotes: vi.fn(),
    setNoteLabel: vi.fn(),
    setTaskStatus: vi.fn(),
    openAttachment: vi.fn(),
    revealAttachment: vi.fn(),
    exportDatabase: vi.fn(),
    previewDatabase: vi.fn().mockResolvedValue({
      digest: "a".repeat(64),
      projects: [
        {
          id: "source",
          title: "Source",
          createdAt: 1,
          pinnedAt: null,
          archivedAt: null,
          messageCount: 0,
          attachmentCount: 0,
        },
      ],
    }),
    importDatabase: vi.fn(async (_file, options) => {
      if (options.mode === "replace") {
        drafts.clear();
        fileContents.clear();
      }
      return { importedCount: 1, renames: [] };
    }),
    ...overrides,
  };
}

describe("personal project chat workspace", () => {
  beforeEach(() => localStorage.clear());

  it("keeps the conversation and its draft while the dashboard uses the rail for scope", async () => {
    const user = userEvent.setup();
    const root = {
      id: "move",
      title: "Move",
      accent: "moss",
      createdAt: 1,
      updatedAt: 2,
      enabledLabels: ["todo"],
    };
    const child = { ...root, projectId: root.id, id: "keys", title: "Keys" };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([root, child]),
      getChat: vi.fn().mockResolvedValue({ ...root, notes: [] }),
      listDashboardTasks: vi.fn().mockResolvedValue([]),
    });
    render(<App api={api} />);
    const project = await screen.findByRole("button", { name: "Open Move" });
    await user.click(project);
    expect(
      screen.queryByRole("button", { name: /Clear selection/ }),
    ).toBeNull();
    await user.type(
      await screen.findByLabelText("Add a note"),
      "Keep this draft",
    );
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(
      await screen.findByRole("main", { name: "Dashboard" }),
    ).toBeVisible();
    const board = within(screen.getByRole("main", { name: "Dashboard" }));
    const rail = within(screen.getByRole("navigation", { name: "Projects" }));
    expect(rail.queryByRole("button", { name: /Clear selection/ })).toBeNull();
    expect(board.queryByRole("button", { name: "Clear selection" })).toBeNull();
    expect(project).toHaveAttribute("aria-expanded", "false");
    await user.click(project);
    expect(
      board.getByRole("button", { name: "Clear selection" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open Keys" }));
    await user.click(screen.getByRole("button", { name: "Chats" }));
    expect(project).toHaveAttribute("aria-current", "page");
    expect(rail.getByRole("button", { name: "Open Keys" })).not.toHaveAttribute(
      "aria-current",
    );
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(rail.getByRole("button", { name: "Open Keys" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await user.click(board.getByRole("button", { name: "Clear selection" }));
    expect(board.getByRole("button", { name: "View" })).toHaveFocus();
    expect(project).toHaveAttribute("aria-expanded", "true");
    expect(api.getChat).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Back to dashboard" }));
    expect(screen.getByRole("main", { name: "Dashboard" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Chats" }));
    expect(await screen.findByLabelText("Add a note")).toHaveValue(
      "Keep this draft",
    );
    const openMain = screen.getByRole("button", { name: "Open Move" });
    await user.click(openMain);
    expect(openMain).toHaveAttribute("aria-expanded", "false");
    expect(api.getChat).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    expect(openMain).toHaveAttribute("aria-expanded", "true");
    expect(board.queryByRole("button", { name: "Clear selection" })).toBeNull();
  });

  it.each(["unsaved", "saving"])(
    "retains the Chats project settings while the dashboard is open (%s)",
    async (state) => {
      window.history.replaceState(null, "", "/");
      const user = userEvent.setup();
      const root = {
        id: "move",
        title: "Move",
        accent: "moss" as const,
        createdAt: 1,
        updatedAt: 2,
        enabledLabels: [],
        collapseLongMessages: false,
        archivedAt: null,
        pinnedAt: null,
        manualAlert: false,
        latestAttentionAt: null,
        nextAttentionAt: null,
      };
      const saved = deferred<typeof root>();
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([root]),
        getChat: vi.fn().mockResolvedValue({ ...root, notes: [] }),
        updateChat: vi.fn(() => saved.promise),
      });
      render(<App api={api} />);
      await user.click(
        await screen.findByRole("button", { name: "Open Move" }),
      );
      await user.click(await screen.findByRole("button", { name: "Edit" }));
      const title = screen.getByLabelText("Project name");
      await user.clear(title);
      await user.type(title, "New title");
      if (state === "saving")
        await user.click(screen.getByRole("button", { name: "Save changes" }));
      await user.click(screen.getByRole("button", { name: "Dashboard" }));
      const board = within(
        await screen.findByRole("main", { name: "Dashboard" }),
      );
      const view = board.getByRole("button", { name: "View" });
      act(() => view.focus());
      if (state === "saving")
        await act(async () => saved.resolve({ ...root, title: "New title" }));
      expect(screen.getByRole("main", { name: "Dashboard" })).toBeVisible();
      expect(view).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Chats" }));
      if (state === "unsaved")
        expect(screen.getByLabelText("Project name")).toHaveValue("New title");
      else
        expect(
          screen.getByRole("heading", { name: "New title" }),
        ).toBeVisible();
    },
  );

  it.each(["before", "after"])(
    "returns Chats to Home when a deleted conversation's list arrives %s leaving the dashboard",
    async (arrival) => {
      window.history.replaceState(null, "", "/");
      const user = userEvent.setup();
      const root = {
        id: "move",
        title: "Move",
        accent: "moss",
        createdAt: 1,
        updatedAt: 2,
      };
      const listChats = vi.fn().mockResolvedValue([root]);
      const getChat = vi.fn().mockResolvedValue({ ...root, notes: [] });
      const api = createApi({ listChats, getChat });
      render(<App api={api} />);
      await user.click(
        await screen.findByRole("button", { name: "Open Move" }),
      );
      await user.click(await screen.findByRole("button", { name: "Edit" }));
      await user.click(screen.getByRole("button", { name: "Dashboard" }));
      const refreshed = deferred<never[]>();
      listChats.mockReturnValue(refreshed.promise);
      getChat.mockRejectedValue(new Error("Project no longer exists"));
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
      });
      if (arrival === "before") await act(async () => refreshed.resolve([]));
      await user.click(screen.getByRole("button", { name: "Chats" }));
      if (arrival === "after") await act(async () => refreshed.resolve([]));
      expect(screen.queryByRole("button", { name: "Open Move" })).toBeNull();
      expect(
        screen.getByRole("heading", {
          name: "A quiet place for every moving project.",
        }),
      ).toBeVisible();
    },
  );

  it.each(["Settings", "Clear selection"])(
    "ignores an unfinished source lookup after %s",
    async (action) => {
      const user = userEvent.setup();
      const root = {
        id: "move",
        title: "Move",
        accent: "moss",
        createdAt: 1,
        updatedAt: 2,
      };
      const task = {
        id: "keys",
        chatId: root.id,
        projectId: root.id,
        body: "Collect keys",
        createdAt: 2,
        taskStatus: "todo",
        attention: false,
        firstFilename: null,
        fileCount: 0,
      };
      const lookup = deferred<{ chatId: string }>();
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([root]),
        listDashboardTasks: vi.fn().mockResolvedValue([task]),
        locateDashboardSource: vi.fn(() => lookup.promise),
      });
      render(<App api={api} />);
      await user.click(screen.getByRole("button", { name: "Dashboard" }));
      await user.click(
        await screen.findByRole("button", { name: "Open Move" }),
      );
      await user.click(
        await screen.findByRole("button", {
          name: /Open message in Move.*Collect keys/i,
        }),
      );
      await user.click(screen.getByRole("button", { name: action }));
      await act(async () => lookup.resolve({ chatId: root.id }));
      if (action === "Settings") {
        expect(
          screen.getByRole("navigation", { name: "Settings sections" }),
        ).toBeVisible();
      } else {
        expect(screen.getByRole("main", { name: "Dashboard" })).toBeVisible();
        expect(screen.queryByRole("button", { name: action })).toBeNull();
        await user.click(screen.getByRole("button", { name: "Chats" }));
      }
      expect(api.getChat).not.toHaveBeenCalled();
    },
  );

  it("reconciles a board write that committed before its reply was lost with the open conversation", async () => {
    const user = userEvent.setup();
    const root = {
      id: "move",
      title: "Move",
      accent: "moss",
      enabledLabels: ["todo"],
      createdAt: 1,
      updatedAt: 2,
      archivedAt: null,
    };
    const note = {
      id: "keys",
      chatId: root.id,
      body: "Collect keys",
      createdAt: 2,
      taskStatus: "todo",
      labels: [],
      sender: null,
    };
    const getChat = vi
      .fn()
      .mockResolvedValueOnce({ ...root, notes: [note] })
      .mockResolvedValue({ ...root, notes: [{ ...note, taskStatus: "done" }] });
    const task = {
      ...note,
      projectId: root.id,
      attention: false,
      firstFilename: null,
      fileCount: 0,
    };
    const api = createApi({
      getChat,
      listChats: vi.fn().mockResolvedValue([root]),
      listDashboardTasks: vi
        .fn()
        .mockResolvedValueOnce([task])
        .mockResolvedValue([{ ...task, taskStatus: "done" }]),
      setTaskStatus: vi.fn().mockRejectedValue(new Error("Connection lost")),
    });
    render(<App api={api} />);
    await user.click(await screen.findByRole("button", { name: "Open Move" }));
    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    const board = within(
      await screen.findByRole("main", { name: "Dashboard" }),
    );
    const control = await board.findByRole("button", {
      name: "Change task status, To do",
    });
    act(() => control.focus());
    await user.keyboard("{ArrowRight}{ArrowRight}{Enter}");
    expect(api.setTaskStatus).toHaveBeenCalledExactlyOnceWith("move", "keys", {
      expected: "todo",
      status: "done",
    });
    await waitFor(() => expect(getChat).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Chats" }));
    expect(
      await screen.findByRole("button", { name: "Change task status, Done" }),
    ).toBeVisible();
  });

  it("exposes the attachment input only after the conversation can accept files", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "loading",
      title: "Loading files",
      accent: "moss",
      createdAt: 1,
      updatedAt: 1,
    };
    const pending = deferred<ConversationDraft>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      getDraft: vi.fn(() => pending.promise),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Loading files" }),
    );
    expect(screen.getByLabelText("Open file picker")).toBeDisabled();
    expect(screen.queryByLabelText("Attach files", { exact: true })).toBeNull();
    await act(async () =>
      pending.resolve({
        ...EMPTY_DRAFT_FIELDS,
        revision: null,
        attachments: [],
      }),
    );
    await user.upload(
      screen.getByLabelText("Attach files", { exact: true }),
      new File(["file"], "early.txt"),
    );
    expect(
      screen.getByRole("button", { name: "Remove early.txt" }),
    ).toBeVisible();
  });

  it.each(["", "2026-11-18T09:00:43.678"])(
    "sends a legacy draft with its original timestamp precision (%s)",
    async (timestamp) => {
      const user = userEvent.setup();
      const chat = {
        id: "legacy",
        title: "Legacy",
        accent: "iris",
        createdAt: 1,
        updatedAt: 2,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
        getDraft: vi.fn().mockResolvedValue({
          ...EMPTY_DRAFT_FIELDS,
          revision: "restored",
          body: "Draft",
          timestampOpen: true,
          timestamp,
          attachments: [],
        }),
        sendDraft: vi.fn().mockResolvedValue({
          id: "sent",
          chatId: chat.id,
          body: "Draft",
          createdAt: 2,
          draftRevision: "sent",
        }),
      });
      render(<App api={api} />);
      await user.click(
        await screen.findByRole("button", { name: "Open Legacy" }),
      );
      await waitFor(() =>
        expect(screen.getByLabelText("Add a note")).toHaveValue("Draft"),
      );
      if (timestamp)
        expect(
          screen.getByRole("button", { name: /Change timestamp/ }),
        ).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Add note" }));
      await waitFor(() =>
        expect(api.sendDraft).toHaveBeenCalledWith(
          chat.id,
          "restored",
          timestamp ? new Date(timestamp).getTime() : undefined,
        ),
      );
    },
  );

  it("restores the saved outgoing draft and its files after editing another message", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "drafts",
      title: "Drafts",
      accent: "moss",
      createdAt: 1,
      updatedAt: 2,
    };
    const original = {
      id: "existing",
      chatId: chat.id,
      body: "Existing message",
      sender: null,
      createdAt: 2,
      labels: [],
    };
    const saved = {
      revision: "saved",
      body: "  Work in progress\n",
      sender: "Maya",
      senderOpen: true,
      timestamp: "2026-11-18T09:00",
      timestampOpen: true,
      attachments: [
        {
          id: "attachment",
          filename: "outline.txt",
          byteSize: 4,
          status: "available" as const,
        },
      ],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [original] }),
      getDraft: vi.fn().mockResolvedValue(saved),
      saveDraft: vi.fn(async (_id, fields) => ({
        ...saved,
        ...fields,
        revision: "new",
      })),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Drafts" }),
    );
    const composer = await screen.findByLabelText("Add a note");
    await waitFor(() => expect(composer).toHaveValue(saved.body));
    expect(screen.getByLabelText("Sender name")).toHaveValue("Maya");
    expect(
      screen.getByRole("button", {
        name: /Change timestamp, November 18, 2026.*09:00/,
      }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByRole("button", { name: "Remove outline.txt" }),
    ).toBeVisible();
    fireEvent.change(composer, { target: { value: "New draft text  " } });
    await waitFor(() =>
      expect(api.saveDraft).toHaveBeenCalledWith(
        chat.id,
        expect.objectContaining({
          body: "New draft text  ",
          keepAttachmentIds: ["attachment"],
          revision: "saved",
        }),
        [],
      ),
    );
    await chooseMessageAction(user, "Edit message");
    expect(screen.getByLabelText("Edit message")).toHaveValue(
      "Existing message",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("Add a note")).toHaveValue("New draft text  ");
    expect(
      screen.getByRole("button", { name: "Remove outline.txt" }),
    ).toBeVisible();
  });

  it("expands ordered rail shortcuts and keeps a manual Alert independent of message attention", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "flag",
      title: "Flagged",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
      latestAttentionAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      setChatAlert: vi.fn(async (_id, enabled) => ({ manualAlert: enabled })),
    });
    render(<App api={api} />);
    const open = await screen.findByRole("button", { name: "Open Flagged" });
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Flagged" }),
    );
    const shortcuts = within(
      screen.getByRole("group", { name: "Shortcuts for Flagged" }),
    );
    expect(
      shortcuts
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual([
      "Alert Flagged",
      "Pin Flagged",
      "Archive Flagged",
      "Delete Flagged",
    ]);
    await user.click(shortcuts.getByRole("button", { name: "Alert Flagged" }));
    expect(api.setChatAlert).toHaveBeenCalledWith("flag", true);
    expect(open).toHaveAccessibleDescription(/Manual alert/);
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("group", { name: "Shortcuts for Flagged" }),
    ).toBeNull();
    expect(open).toHaveAccessibleDescription(/Manual alert/);
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Flagged" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Alert Flagged", pressed: true }),
    );
    expect(open).toHaveAccessibleDescription(/Earlier attention/);
    expect(open).not.toHaveAccessibleDescription(/Manual alert/);
  });

  it.each(["touch", "pen"])(
    "keeps the project title target stable when %s focuses it before activation",
    async (pointerType) => {
      const user = userEvent.setup();
      const chat = {
        id: "pointer",
        title: "Pointer project",
        accent: "ocean",
        createdAt: 1,
        updatedAt: 1,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      });
      render(<App api={api} />);
      const title = await screen.findByRole("button", {
        name: "Open Pointer project",
      });

      fireEvent.pointerDown(title, { pointerType });
      act(() => title.focus());
      expect(
        screen.queryByRole("group", { name: "Shortcuts for Pointer project" }),
      ).toBeNull();
      fireEvent.pointerUp(title, { pointerType });
      fireEvent.click(title);
      await waitFor(() => expect(api.getChat).toHaveBeenCalledWith(chat.id));
      expect(await screen.findByLabelText("Add a note")).toBeVisible();

      act(() => title.focus());
      await user.tab();
      await user.tab({ shift: true });
      expect(
        screen.getByRole("group", { name: "Shortcuts for Pointer project" }),
      ).toBeVisible();
      await user.keyboard("{Escape}");

      const disclosure = screen.getByRole("button", {
        name: "Shortcuts for Pointer project",
      });
      fireEvent.pointerDown(disclosure, { pointerType });
      act(() => disclosure.focus());
      fireEvent.pointerUp(disclosure, { pointerType });
      fireEvent.click(disclosure);
      expect(
        screen.getByRole("button", { name: "Alert Pointer project" }),
      ).toHaveFocus();
    },
  );

  it("dismisses mouse shortcuts after opening the project or setting its Alert", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "mouse",
      title: "Mouse project",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("hover: hover"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    try {
      render(
        <App
          api={createApi({
            listChats: vi.fn().mockResolvedValue([chat]),
            getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
            setChatAlert: vi.fn(async (_id, enabled) => ({
              manualAlert: enabled,
            })),
          })}
        />,
      );
      const title = await screen.findByRole("button", {
        name: "Open Mouse project",
      });
      const shortcuts = () =>
        screen.queryByRole("group", { name: "Shortcuts for Mouse project" });
      await user.click(title);
      await user.unhover(title);
      expect(shortcuts()).toBeNull();
      await user.hover(title);
      const alert = within(shortcuts()!).getByRole("button", {
        name: "Alert Mouse project",
      });
      await user.click(alert);
      expect(alert).toHaveAttribute("aria-pressed", "true");
      await user.unhover(alert);
      expect(shortcuts()).toBeNull();
      expect(title).toHaveAccessibleDescription(/Manual alert/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("confirms the clicked rail project and preserves the other project's draft through cancel, failure and delete", async () => {
    const user = userEvent.setup();
    const current = {
      id: "current",
      title: "Current",
      accent: "moss",
      createdAt: 1,
      updatedAt: 1,
    };
    const target = { ...current, id: "target", title: "Remove me" };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([current, target]),
      getChat: vi.fn().mockResolvedValue({ ...current, notes: [] }),
      deleteChat: vi
        .fn()
        .mockRejectedValueOnce(new Error("Try again"))
        .mockResolvedValue(undefined),
    });
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValue(true);
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Current" }),
    );
    await user.type(screen.getByLabelText("Add a note"), "Keep this draft");
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Remove me" }),
    );
    const remove = screen.getByRole("button", { name: "Delete Remove me" });
    await user.click(remove);
    expect(confirm).toHaveBeenCalledWith(
      'Delete "Remove me" and all of its subthreads, messages and files?',
    );
    expect(api.deleteChat).not.toHaveBeenCalled();
    await user.click(remove);
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    await user.click(remove);
    expect(api.deleteChat).toHaveBeenLastCalledWith("target");
    expect(screen.queryByRole("button", { name: "Open Remove me" })).toBeNull();
    expect(screen.getByLabelText("Add a note")).toHaveValue("Keep this draft");
    expect(screen.getByRole("button", { name: "Projects" })).toHaveFocus();
  });

  it("focuses the first shortcut from reverse Tab and retains it while another row is hovered", async () => {
    const user = userEvent.setup();
    const root = {
      id: "a",
      title: "First",
      accent: "moss",
      createdAt: 1,
      updatedAt: 1,
    };
    const next = { ...root, id: "b", title: "Second" };
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("hover: hover"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    try {
      render(
        <App
          api={createApi({
            listChats: vi.fn().mockResolvedValue([root, next]),
          })}
        />,
      );
      await screen.findByRole("button", { name: "Open Second" });
      act(() => screen.getByRole("button", { name: "Archive" }).focus());
      await user.tab({ shift: true });
      expect(
        screen.getByRole("button", { name: "Shortcuts for Second" }),
      ).toHaveFocus();
      await user.keyboard("{Enter}");
      const alert = screen.getByRole("button", { name: "Alert Second" });
      expect(alert).toHaveFocus();
      await user.hover(screen.getByRole("button", { name: "Open First" }));
      expect(alert).toBeVisible();
      expect(alert).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "Pin Second" })).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("holds family deletion while a subthread is created from a child", async () => {
    const root = {
      id: "lock-root",
      title: "Family",
      accent: "moss",
      createdAt: 1,
      updatedAt: 1,
    };
    const source = {
      ...root,
      id: "lock-child",
      projectId: root.id,
      title: "Child",
    };
    const created = { ...source, id: "new-child", title: "New child" };
    const creation = deferred<typeof created>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([root, source]),
      getChat: vi
        .fn()
        .mockResolvedValueOnce({ ...root, notes: [] })
        .mockResolvedValueOnce({ ...source, notes: [] }),
      createSubthread: vi.fn().mockReturnValue(creation.promise),
    });
    render(<App api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Family" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Child" }));
    await screen.findByRole("heading", { name: "Family / Child" });
    fireEvent.click(screen.getByRole("button", { name: "New subthread" }));
    fireEvent.change(screen.getByLabelText("Subthread name"), {
      target: { value: "New child" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create subthread" }));
    expect(api.createSubthread).toHaveBeenCalledOnce();
    for (const name of ["Family", "Child"]) {
      const row = screen
        .getByRole("button", { name: `Open ${name}` })
        .closest("li")!;
      expect(
        row.querySelector('[data-project-action="delete"]'),
      ).toBeDisabled();
    }
    await act(async () => creation.resolve(created));
    expect(
      await screen.findByRole("heading", { name: "Family / New child" }),
    ).toBeVisible();
  });

  it("blocks child creation during root deletion and preserves navigation into Settings", async () => {
    const root = {
      id: "lock-root",
      title: "Family",
      accent: "moss",
      createdAt: 1,
      updatedAt: 1,
    };
    const child = {
      ...root,
      id: "lock-child",
      projectId: root.id,
      title: "Child",
    };
    const deletion = deferred<void>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([root, child]),
      getChat: vi
        .fn()
        .mockResolvedValueOnce({ ...root, notes: [] })
        .mockResolvedValueOnce({ ...child, notes: [] }),
      deleteChat: vi.fn().mockReturnValue(deletion.promise),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Family" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Child" }));
    await screen.findByRole("heading", { name: "Family / Child" });
    fireEvent.click(
      screen.getByRole("button", { name: "Shortcuts for Family" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete Family" }));
    expect(
      screen.getByRole("button", { name: "New subthread" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    await act(async () => deletion.resolve());
    expect(screen.getByRole("heading", { name: "General" })).toBeVisible();
    expect(api.createSubthread).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "mobile navigation preserves a newer attachment focus (moved: %s)",
    async (moved) => {
      vi.stubGlobal("matchMedia", () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      const frames: FrameRequestCallback[] = [];
      const frame = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((callback) => {
          frames.push(callback);
          return frames.length;
        });
      try {
        const chat = {
          id: "focus",
          title: "Attachment focus",
          accent: "ocean",
          createdAt: 1,
          updatedAt: 1,
        };
        const api = createApi({
          listChats: vi.fn().mockResolvedValue([chat]),
          getChat: vi.fn().mockResolvedValue({
            ...chat,
            notes: [
              {
                id: "note",
                chatId: chat.id,
                body: "File",
                createdAt: 1,
                labels: [],
                attachments: [
                  {
                    id: "file",
                    noteId: "note",
                    filename: "profile.terminal",
                    mediaType: "text/plain",
                    byteSize: 1,
                    createdAt: 1,
                    modifiedAt: 1,
                    status: "available",
                    actions: { open: "blocked", reveal: "available" },
                  },
                ],
              },
            ],
          }),
          revealAttachment: vi.fn().mockResolvedValue(undefined),
        });
        render(<App api={api} />);
        const project = await screen.findByRole("button", {
          name: "Open Attachment focus",
        });
        project.focus();
        fireEvent.click(project);
        const reveal = await screen.findByRole("button", {
          name: "Show profile.terminal in Folder",
        });
        if (moved) reveal.focus();
        // Drain both navigation frames only after a user can reach the file.
        for (let i = 0; i < 3; i++) {
          await act(async () => {
            for (const callback of frames.splice(0)) callback(0);
          });
        }
        expect(
          moved
            ? reveal
            : screen.getByRole("button", { name: "Back to projects" }),
        ).toHaveFocus();
        expect(
          screen.getByRole("button", { name: "Open profile.terminal" }),
        ).toBeDisabled();
      } finally {
        frame.mockRestore();
        vi.unstubAllGlobals();
      }
    },
  );

  it.each([false, true])(
    "mobile project creation handles native dialog focus restoration (moved: %s)",
    async (moved) => {
      vi.stubGlobal("matchMedia", () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      const frames: FrameRequestCallback[] = [];
      const frame = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((callback) => {
          frames.push(callback);
          return frames.length;
        });
      const prototype = HTMLDialogElement.prototype;
      const originalShow = Object.getOwnPropertyDescriptor(
        prototype,
        "showModal",
      );
      const originalClose = Object.getOwnPropertyDescriptor(prototype, "close");
      let opener: HTMLElement | null = null;
      Object.defineProperties(prototype, {
        showModal: {
          configurable: true,
          value(this: HTMLDialogElement) {
            opener = document.activeElement as HTMLElement | null;
            this.setAttribute("open", "");
            this.querySelector<HTMLInputElement>("input")?.focus();
          },
        },
        close: {
          configurable: true,
          value(this: HTMLDialogElement) {
            this.removeAttribute("open");
            opener?.focus();
          },
        },
      });
      try {
        render(<App api={createApi()} />);
        const create = await screen.findByRole("button", {
          name: "New project",
        });
        act(() => create.focus());
        fireEvent.click(create);
        fireEvent.change(screen.getByLabelText("Project name"), {
          target: { value: "Launch" },
        });
        const submit = screen.getByRole("button", { name: "Create project" });
        act(() => submit.focus());
        fireEvent.click(submit);
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(create).toHaveFocus();
        const composer = screen.getByLabelText("Add a note");
        if (moved) act(() => composer.focus());
        for (let i = 0; i < 3; i++) {
          await act(async () => {
            for (const callback of frames.splice(0)) callback(0);
          });
        }
        expect(
          moved
            ? composer
            : screen.getByRole("button", { name: "Back to projects" }),
        ).toHaveFocus();
      } finally {
        frame.mockRestore();
        vi.unstubAllGlobals();
        if (originalShow)
          Object.defineProperty(prototype, "showModal", originalShow);
        else Reflect.deleteProperty(prototype, "showModal");
        if (originalClose)
          Object.defineProperty(prototype, "close", originalClose);
        else Reflect.deleteProperty(prototype, "close");
      }
    },
  );

  it("announces successful edits and sends hidden by search while refreshing membership", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "search",
      title: "Search saves",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const original = {
      id: "n1",
      chatId: chat.id,
      body: "Hotel budget",
      createdAt: 1,
      labels: [],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [original] }),
      updateNote: vi
        .fn()
        .mockResolvedValue({ ...original, body: "Museum tickets" }),
      appendNote: vi
        .fn()
        .mockResolvedValue({ ...original, id: "n2", body: "Train tickets" }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Search saves" }),
    );
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    await user.type(
      screen.getByRole("searchbox", { name: "Search messages" }),
      "hotel",
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Matching messages")).toHaveTextContent("1"),
    );
    await chooseMessageAction(user, "Edit message");
    await user.clear(screen.getByRole("textbox", { name: "Edit message" }));
    await user.type(
      screen.getByRole("textbox", { name: "Edit message" }),
      "Museum tickets",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("No matching messages")).toBeVisible();
    expect(
      screen.getByText("Saved. Hidden by the current search."),
    ).toHaveAttribute("role", "status");
    await user.type(screen.getByLabelText("Add a note"), "Train tickets");
    await user.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Add a note")).toHaveValue(""),
    );
    expect(
      screen.getByText("Saved. Hidden by the current search."),
    ).toHaveAttribute("role", "status");
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByText("Museum tickets")).toBeVisible();
    expect(
      within(
        screen.getByRole("region", { name: "Search saves messages" }),
      ).getByText("Train tickets"),
    ).toBeVisible();
  });

  it("renders soft lines within prose and preserves Markdown block structure", async () => {
    const chat = {
      id: "breaks",
      title: "Breaks",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const body =
      "one\n**two**  \nthree\n\nfour\n\n- first\n  second\n\n```\na\nb\n```";
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [{ id: "note", chatId: chat.id, body, createdAt: 1 }],
      }),
    });
    const user = userEvent.setup();
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Breaks" }),
    );
    const article = await screen.findByRole("article");
    expect(article.querySelectorAll("p:first-child br")).toHaveLength(2);
    expect(article.querySelectorAll(".note-body > p")).toHaveLength(2);
    expect(article.querySelectorAll(".note-body li br")).toHaveLength(1);
    expect(article.querySelector("pre code")?.textContent).toBe("a\nb\n");
  });

  it("toggles a single nested task and preserves the unfinished composer", async () => {
    const chat = {
      id: "tasks",
      title: "Tasks",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const body = "> - [ ] Repeat\n>   1. [X] **Repeat**\n\n`- [ ] literal`";
    const note = {
      id: "note",
      chatId: chat.id,
      body,
      sender: "Maya",
      createdAt: 1,
    };
    const updated = { ...note, body: body.replace("[X]", "[ ]") };
    const firstSave = deferred<typeof note>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
      updateNote: vi
        .fn()
        .mockReturnValueOnce(firstSave.promise)
        .mockRejectedValueOnce(new Error("Could not save checkbox.")),
    });
    const user = userEvent.setup();
    render(<App api={api} />);
    await user.click(await screen.findByRole("button", { name: "Open Tasks" }));
    const draft = screen.getByLabelText("Add a note");
    await user.type(draft, "Unsent");
    const tasks = within(await screen.findByRole("article")).getAllByRole(
      "checkbox",
      { name: "Repeat" },
    );
    expect(tasks).toHaveLength(2);
    tasks[1].focus();
    await user.keyboard(" ");
    await waitFor(() =>
      expect(api.updateNote).toHaveBeenCalledWith(chat.id, note.id, {
        body: updated.body,
        expectedBody: body,
      }),
    );
    expect(tasks[1]).not.toBeChecked();
    expect(tasks[1]).toHaveAttribute("aria-disabled", "true");
    await act(async () => firstSave.resolve(updated));
    expect(tasks[0]).not.toBeChecked();
    expect(draft).toHaveValue("Unsent");
    await user.click(tasks[0]);
    const failure = await screen.findByText("Could not save checkbox.");
    expect(failure).toBeVisible();
    expect(failure.closest(".message-body-viewport")).toBeNull();
    expect(tasks[0]).not.toBeChecked();
  });

  it("searches loaded messages with compact icon controls and opens a result in history", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "search",
      title: "Search trip",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const notes = [
      {
        id: "n1",
        chatId: chat.id,
        body: "**Hotel** budget agreed",
        createdAt: 1,
        labels: [],
      },
      {
        id: "n2",
        chatId: chat.id,
        body: "Museum tickets",
        createdAt: 2,
        labels: [],
      },
      {
        id: "n3",
        chatId: chat.id,
        body: "Our budget shortlist",
        sender: "Maya",
        createdAt: 3,
        labels: [],
        attachments: [
          {
            id: "f1",
            noteId: "n3",
            filename: "hotel.pdf",
            status: "missing",
            byteSize: 1,
            mediaType: "application/pdf",
            createdAt: 3,
            modifiedAt: 3,
          },
        ],
      },
    ];
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Search trip" }),
    );
    await user.type(screen.getByLabelText("Add a note"), "Keep my draft");
    const toggle = screen.getByRole("button", { name: "Search messages" });
    expect(toggle.textContent).toBe("");
    await user.click(toggle);
    const input = screen.getByRole("searchbox", { name: "Search messages" });
    expect(input).toHaveFocus();
    expect(screen.queryByText("Search this project")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear" }),
    ).not.toBeInTheDocument();
    await user.type(input, "HOTEL budget");
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(2));
    expect(screen.getByLabelText("Matching messages")).toHaveTextContent("2");
    expect(
      document.querySelector(".message-body strong mark"),
    ).toHaveTextContent("Hotel");
    expect(screen.queryByText("Museum tickets")).not.toBeInTheDocument();
    expect(screen.queryByText(/MATCH/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Files 1" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(document.querySelector(".attachment-list strong")).toHaveTextContent(
      "hotel.pdf",
    );
    expect(document.querySelector(".attachment-list mark")).toHaveTextContent(
      "hotel",
    );
    expect(screen.getByLabelText("Matching messages")).toHaveTextContent("1");
    await chooseMessageAction(user, "Open message in history");
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute("data-note-id", "n3"),
    );
    expect(document.querySelectorAll("[data-search-destination]")).toHaveLength(
      1,
    );
    expect(document.activeElement).toHaveAttribute("data-search-destination");
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(
      screen.queryByRole("searchbox", { name: "Search messages" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Add a note")).toHaveValue("Keep my draft");
    expect(api.getChat).toHaveBeenCalledTimes(1);
    await user.click(toggle);
    expect(
      screen.getByRole("searchbox", { name: "Search messages" }),
    ).toHaveValue("HOTEL budget");
    expect(screen.getAllByRole("article")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await user.keyboard("{Escape}");
    await user.click(toggle);
    expect(
      screen.getByRole("searchbox", { name: "Search messages" }),
    ).toHaveValue("");
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });

  it("recovers from empty filtered search and remembers queries on project navigation", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "search",
      title: "Search trip",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "n1",
            chatId: chat.id,
            body: "Hotel budget",
            createdAt: 1,
            labels: [],
          },
        ],
      }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Search trip" }),
    );
    await user.click(screen.getByRole("button", { name: "Files 0" }));
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    await user.type(
      screen.getByRole("searchbox", { name: "Search messages" }),
      "hotel",
    );
    await user.click(
      await screen.findByRole("button", { name: "Search all messages" }),
    );
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(
      screen.getByRole("searchbox", { name: "Search messages" }),
    ).toHaveValue("");
    expect(
      screen.getByRole("searchbox", { name: "Search messages" }),
    ).toHaveFocus();
    await user.type(
      screen.getByRole("searchbox", { name: "Search messages" }),
      "absent",
    );
    expect(await screen.findByText("No matching messages")).toBeVisible();
    await user.keyboard("{Escape}");
    expect(
      screen.getByRole("button", { name: "Search messages" }),
    ).toHaveFocus();
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    expect(
      screen.getByRole("searchbox", { name: "Search messages" }),
    ).toHaveValue("absent");
    await user.clear(
      screen.getByRole("searchbox", { name: "Search messages" }),
    );
    await user.type(
      screen.getByRole("searchbox", { name: "Search messages" }),
      "hotel",
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Back to project" }));
    expect(
      screen.queryByRole("searchbox", { name: "Search messages" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    expect(
      screen.getByRole("searchbox", { name: "Search messages" }),
    ).toHaveValue("hotel");
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search messages" }),
      {
        target: { value: "pending draft" },
      },
    );
    fireEvent.keyDown(
      screen.getByRole("searchbox", { name: "Search messages" }),
      { key: "Escape" },
    );
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    expect(
      screen.getByRole("searchbox", { name: "Search messages" }),
    ).toHaveValue("pending draft");
    expect(screen.getByText("No matching messages")).toBeVisible();
  });

  it("remembers all sidebar disclosures after remount", async () => {
    const user = userEvent.setup();
    const api = createApi({
      listExamples: vi.fn().mockResolvedValue(listExamples()),
    });
    const first = render(<App api={api} />);
    for (const name of ["Pinned", "Projects", "Archive", "Examples"]) {
      await user.click(await screen.findByRole("button", { name }));
    }
    first.unmount();
    render(<App api={api} />);
    for (const name of ["Pinned", "Projects", "Archive", "Examples"]) {
      expect(await screen.findByRole("button", { name })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    }
  });
  it("keeps Home primary and reserves a quiet future reporting block", async () => {
    render(<App api={createApi()} />);
    expect(
      await screen.findByRole("button", { name: "Create your first project" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Check releases" }),
    ).toBeVisible();
    expect(screen.getByText("Report a bug — coming soon")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /report a bug/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/satankov/on-track",
    );
  });
  it("presents the approved threadstr wordmark without changing Home navigation", async () => {
    render(<App api={createApi()} />);
    const home = screen.getByRole("link", { name: "Home" });
    expect(home).toHaveAttribute("href", "/");
    expect(home.querySelector("img")).toHaveAttribute(
      "src",
      "/branding/threadstr-wordmark-on-light.svg",
    );
    expect(home).toHaveTextContent("threadstr");
  });
  it("uses the regular inactive composer and highlights it for every blocked action", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    render(
      <App
        api={createApi({
          listExamples: vi.fn().mockResolvedValue(listExamples()),
          getExample: vi.fn().mockResolvedValue(getExample("weekend-trip")),
        })}
      />,
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Open example 🇳🇱 Trip to Amsterdam",
      }),
    );
    const header = document.querySelector(".chat-header") as HTMLElement;
    expect(
      within(header).getByRole("button", { name: "Create editable copy" }),
    ).toBeVisible();
    expect(
      within(header).queryByRole("button", { name: "Edit" }),
    ).not.toBeInTheDocument();
    const composer = document.querySelector(".composer") as HTMLElement;
    expect(within(composer).getByText(/Read-only example/)).toBeVisible();
    expect(
      screen.queryByText("Create a copy to edit", { exact: true }),
    ).not.toBeInTheDocument();
    expect(composer.querySelector(".composer-content")).not.toBeNull();
    expect(
      within(composer).getByRole("textbox", { name: "Add a note" }),
    ).toBeDisabled();
    for (const button of within(composer).getAllByRole("button"))
      expect(button).toBeDisabled();
    vi.useFakeTimers();
    try {
      fireEvent.click(
        screen.getAllByRole("button", { name: "More message actions" })[0],
      );
      fireEvent.click(screen.getByRole("menuitem", { name: "Edit message" }));
      expect(composer).toHaveAttribute("data-readonly-highlight", "true");
      act(() => vi.advanceTimersByTime(500));
      expect(composer).toHaveAttribute("data-readonly-highlight", "true");
      fireEvent.click(composer);
      act(() => vi.advanceTimersByTime(500));
      expect(composer).toHaveAttribute("data-readonly-highlight", "true");
      act(() => vi.advanceTimersByTime(300));
      expect(composer).not.toHaveAttribute("data-readonly-highlight", "true");
      fireEvent.click(
        screen.getAllByRole("button", { name: "More message actions" })[0],
      );
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete message" }));
      expect(composer).toHaveAttribute("data-readonly-highlight", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("explores read-only examples and creates an independent editable project", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const example = getExample("weekend-trip")!;
    const project = {
      ...example,
      id: "copied-trip",
      title: "🇳🇱 Trip to Amsterdam (copy)",
      manualAlert: false,
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const listChats = vi.fn().mockResolvedValue([]);
    const api = createApi({
      listExamples: vi.fn().mockResolvedValue(listExamples()),
      getExample: vi.fn().mockResolvedValue(example),
      copyExample: vi.fn(async () => {
        listChats.mockResolvedValue([project]);
        return { id: project.id, project };
      }),
      listChats,
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", {
        name: "Open example 🇳🇱 Trip to Amsterdam",
      }),
    );
    expect(screen.getByText(/Read-only example/)).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Add a note" })).toBeDisabled();
    for (const button of screen.getAllByRole("button", {
      name: /^(Edit message|Delete message|Change labels|Open packing-list.txt|Show packing-list.txt in Folder)$/,
    })) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      await user.click(button);
    }
    fireEvent(window, new Event("focus"));
    expect(api.getChat).not.toHaveBeenCalled();
    expect(api.updateNote).not.toHaveBeenCalled();
    expect(api.deleteNote).not.toHaveBeenCalled();
    expect(api.setNoteLabel).not.toHaveBeenCalled();
    expect(api.openAttachment).not.toHaveBeenCalled();
    expect(api.revealAttachment).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Files 2" }));
    expect(
      screen.queryByText("Amsterdam, at our own pace"),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Create editable copy" }),
    );
    expect(
      await screen.findByRole("heading", { name: project.title }),
    ).toBeVisible();
    expect(api.copyExample).toHaveBeenCalledExactlyOnceWith(
      "weekend-trip",
      example.revision,
    );
    expect(screen.queryByText(/Read-only example/)).not.toBeInTheDocument();
    await user.click(
      screen.getAllByRole("button", { name: "More message actions" })[0],
    );
    expect(
      screen.getByRole("menuitem", { name: "Edit message" }),
    ).not.toHaveAttribute("aria-disabled");
  });

  it("does not reopen a delayed example after navigating to Settings", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const pending = deferred<NonNullable<ReturnType<typeof getExample>>>();
    const api = createApi({
      listExamples: vi.fn().mockResolvedValue(listExamples()),
      getExample: vi.fn().mockReturnValue(pending.promise),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", {
        name: "Open example 🇳🇱 Trip to Amsterdam",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await act(async () => pending.resolve(getExample("weekend-trip")!));
    expect(screen.getByRole("heading", { name: "General" })).toBeVisible();
  });

  it("preserves an ordinary project filter when another tab hides Examples", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const project = {
      ...getExample("weekend-trip")!,
      id: "user-trip",
      title: "My trip",
      createdAt: 1,
      updatedAt: 2,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([project]),
      getChat: vi.fn().mockResolvedValue(project),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open My trip" }),
    );
    await user.click(screen.getByRole("button", { name: "Files 2" }));
    vi.mocked(api.getPreferences).mockResolvedValue({
      ...DEFAULT_PREFERENCES,
      initialized: true,
      showExamples: false,
    });
    fireEvent(window, new Event("focus"));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: "Open example 🇳🇱 Trip to Amsterdam",
        }),
      ).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "Files 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    localStorage.clear();
  });

  it("reports a committed copy even when its detail cannot be opened", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const api = createApi({
      listExamples: vi.fn().mockResolvedValue(listExamples()),
      getExample: vi.fn().mockResolvedValue(getExample("weekend-trip")),
      copyExample: vi.fn().mockResolvedValue({ id: "created" }),
      getChat: vi.fn().mockRejectedValue(new Error("refresh failed")),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", {
        name: "Open example 🇳🇱 Trip to Amsterdam",
      }),
    );
    await user.click(
      screen.getByRole("button", { name: "Create editable copy" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your editable copy was created",
    );
    expect(api.copyExample).toHaveBeenCalledTimes(1);
    expect(api.getChat).toHaveBeenCalledWith("created");
  });

  it("recovers the saved file restriction after a failed read without writing a default", async () => {
    const user = userEvent.setup();
    const api = createApi({
      getAttachmentRestriction: vi
        .fn()
        .mockRejectedValueOnce(new Error("Offline"))
        .mockResolvedValue({ restricted: false }),
    });
    render(<App api={api} />);
    await user.click(await screen.findByRole("button", { name: /^Settings/ }));
    const toggle = screen.getByRole("checkbox", {
      name: "Restrict opening by file type",
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /could not be loaded/i,
    );
    expect(toggle).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.setAttachmentRestriction).not.toHaveBeenCalled();
  });

  it("sends only the confirmed file revision through the additional file type action", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "file-review",
      title: "File review",
      accent: "iris",
      createdAt: 1,
      updatedAt: 2,
    };
    const revision = "a".repeat(64);
    const note = {
      id: "review",
      chatId: chat.id,
      body: "",
      createdAt: 2,
      labels: [],
      attachments: [
        {
          id: "file",
          noteId: "review",
          filename: "measurements.json",
          status: "available",
          byteSize: 5,
          mediaType: "application/json",
          createdAt: 2,
          modifiedAt: 2,
          actions: { open: "confirm", revision, reveal: "available" },
        },
      ],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open File review" }),
    );
    const open = await screen.findByRole("button", {
      name: "Open measurements.json",
    });
    await user.click(open);
    const dialog = await screen.findByRole("dialog", {
      name: "Open this file?",
    });
    expect(dialog).toHaveTextContent("measurements.json");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.openConfirmedAttachment).not.toHaveBeenCalled();
    await user.click(open);
    await user.click(
      await screen.findByRole("button", { name: "Open anyway" }),
    );
    expect(api.openConfirmedAttachment).toHaveBeenCalledExactlyOnceWith(
      chat.id,
      note.id,
      "file",
      revision,
    );
    expect(api.openAttachment).not.toHaveBeenCalled();
  });

  it("keeps protection checked after a failed write and offers an explicit retry", async () => {
    const user = userEvent.setup();
    const api = createApi();
    vi.mocked(api.setAttachmentRestriction)
      .mockRejectedValueOnce(new Error("Offline"))
      .mockImplementationOnce(async (restricted) => {
        vi.mocked(api.getAttachmentRestriction).mockResolvedValue({
          restricted,
        });
        return { restricted };
      });
    render(<App api={api} />);
    await user.click(await screen.findByRole("button", { name: /^Settings/ }));
    const toggle = screen.getByRole("checkbox", {
      name: "Restrict opening by file type",
    });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /could not be saved/i,
    );
    expect(toggle).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(api.setAttachmentRestriction).toHaveBeenCalledTimes(2);
  });

  it("saves the message time preference from General", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<App api={api} />);
    await user.click(await screen.findByRole("button", { name: /^Settings/ }));
    const toggle = screen.getByRole("checkbox", {
      name: "Always show message time",
    });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(api.updatePreferences).toHaveBeenCalledWith({
      alwaysShowMessageTime: false,
    });
  });

  it("shows General settings and lets the user hide the Examples group", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    render(<App api={createApi()} />);
    expect(
      await screen.findByRole("button", { name: "Examples" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "General" })).toBeVisible();
    const toggle = screen.getByRole("checkbox", { name: "Show examples" });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: "Back to projects" }));
    expect(
      screen.queryByRole("button", { name: "Examples" }),
    ).not.toBeInTheDocument();
    expect(localStorage.getItem("on-track-show-examples")).toBeNull();
    localStorage.clear();
  });

  it.each([false, true])(
    "attaches dropped files in the shared composer (editing: %s)",
    async (editing) => {
      const user = userEvent.setup();
      const chat = {
        id: "drop-chat",
        title: "File drops",
        accent: "ocean" as const,
        createdAt: 1,
        updatedAt: 2,
      };
      const note = {
        id: "drop-note",
        chatId: chat.id,
        body: "Original context",
        createdAt: 2,
        attachments: [
          {
            id: "kept-file",
            noteId: "drop-note",
            filename: "kept.txt",
            mediaType: "text/plain",
            byteSize: 1,
            createdAt: 2,
          },
        ],
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
        appendNote: vi.fn().mockResolvedValue({ ...note, id: "new-note" }),
        updateNote: vi.fn().mockResolvedValue(note),
      });
      render(<App api={api} />);
      await user.click(
        await screen.findByRole("button", { name: "Open File drops" }),
      );
      if (editing) await chooseMessageAction(user, "Edit message");
      const draft = screen.getByRole("textbox", {
        name: editing ? "Edit message" : "Add a note",
      });
      if (!editing) await user.type(draft, "New context");
      const files = [
        new File(["dropped"], "dropped.txt", { type: "text/plain" }),
      ];
      const transfer = {
        types: ["Files"],
        items: [{ kind: "file" }],
        files: [],
      };
      fireEvent.dragEnter(window, { dataTransfer: transfer });
      expect(
        screen.getByText(
          editing
            ? "Drop files here to attach to this message"
            : "Drop files here to attach",
        ),
      ).toBeVisible();
      fireEvent.drop(draft, { dataTransfer: { ...transfer, files } });
      expect(
        within(screen.getByLabelText("Pending files")).getByText("dropped.txt"),
      ).toBeVisible();
      expect(draft).toHaveValue(editing ? "Original context" : "New context");
      if (editing)
        expect(
          within(screen.getByLabelText("Pending files")).getByText("kept.txt"),
        ).toBeVisible();
      expect(api.appendNote).not.toHaveBeenCalled();
      expect(api.updateNote).not.toHaveBeenCalled();
      await user.click(
        screen.getByRole("button", {
          name: editing ? "Save" : "Add note",
        }),
      );
      if (editing)
        expect(api.updateNote).toHaveBeenCalledWith(
          chat.id,
          note.id,
          expect.objectContaining({
            body: note.body,
            files,
            keepAttachmentIds: ["kept-file"],
          }),
        );
      else
        expect(api.appendNote).toHaveBeenCalledWith(
          chat.id,
          expect.objectContaining({ body: "New context", files }),
        );
    },
  );

  it("serializes changed backup previews to respect the server import guard", async () => {
    const user = userEvent.setup();
    const first = deferred<Awaited<ReturnType<ApiClient["previewDatabase"]>>>();
    const api = createApi({
      previewDatabase: vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockResolvedValue({ digest: "b".repeat(64), projects: [] }),
    });
    render(<App api={api} />);
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Backups/ }));
    await user.upload(
      screen.getByLabelText("Choose threadstr backup"),
      new File(["one"], "one.on-track-backup"),
    );
    await user.upload(
      screen.getByLabelText("Choose threadstr backup"),
      new File(["two"], "two.on-track-backup"),
    );
    expect(api.previewDatabase).toHaveBeenCalledTimes(1);
    await act(async () => first.reject(new Error("old error")));
    await waitFor(() => expect(api.previewDatabase).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByText("No projects in this backup."),
    ).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it.each(["resolve", "reject"])(
    "ignores a late initial list %s after a successful import",
    async (outcome) => {
      const user = userEvent.setup();
      const initial = deferred<Awaited<ReturnType<ApiClient["listChats"]>>>();
      const chat = {
        id: "imported",
        title: "Imported",
        accent: "ocean" as const,
        createdAt: 1,
        updatedAt: 1,
      };
      const api = createApi({
        listChats: vi
          .fn()
          .mockReturnValueOnce(initial.promise)
          .mockResolvedValue([chat]),
      });
      render(<App api={api} />);
      await user.click(screen.getByRole("button", { name: /Settings/ }));
      await user.click(screen.getByRole("button", { name: /Backups/ }));
      await user.upload(
        screen.getByLabelText("Choose threadstr backup"),
        new File(["data"], "data.on-track-backup"),
      );
      await user.click(
        await screen.findByRole("button", { name: "Merge selected (1)" }),
      );
      await screen.findByText("1 projects imported.");
      await act(async () => {
        if (outcome === "resolve") initial.resolve([]);
        else initial.reject(new Error("stale failure"));
      });
      await user.click(
        screen.getByRole("button", { name: "Back to projects" }),
      );
      expect(
        screen.queryByRole("heading", { name: "Loading your projects." }),
      ).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Open Imported" }),
      ).toBeVisible();
    },
  );
  it.each(["merge", "replace"])(
    "reports committed %s when refresh fails and preserves the correct draft state",
    async (mode) => {
      const user = userEvent.setup();
      const chat = {
        id: "original",
        title: "Original",
        accent: "ocean" as const,
        createdAt: 1,
        updatedAt: 1,
      };
      const api = createApi({
        listChats: vi
          .fn()
          .mockResolvedValueOnce([chat])
          .mockRejectedValue(new Error("refresh failed")),
        getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      });
      vi.spyOn(window, "confirm").mockReturnValue(true);
      render(<App api={api} />);
      await user.click(
        await screen.findByRole("button", { name: "Open Original" }),
      );
      await user.type(
        screen.getByRole("textbox", { name: "Add a note" }),
        "Keep my draft",
      );
      await user.click(screen.getByRole("button", { name: /Settings/ }));
      await user.click(screen.getByRole("button", { name: /Backups/ }));
      await user.upload(
        screen.getByLabelText("Choose threadstr backup"),
        new File(["data"], "data.on-track-backup"),
      );
      if (mode === "replace")
        await user.click(
          await screen.findByRole("radio", { name: "Replace whole DB" }),
        );
      await user.click(
        await screen.findByRole("button", {
          name:
            mode === "merge"
              ? "Merge selected (1)"
              : "Replace with selected (1)",
        }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Import completed",
      );
      expect(
        screen.getByRole("button", {
          name:
            mode === "merge"
              ? "Merge selected (1)"
              : "Replace with selected (1)",
        }),
      ).toBeDisabled();
      await user.click(
        screen.getByRole("button", { name: "Back to projects" }),
      );
      if (mode === "merge")
        expect(screen.getByRole("textbox", { name: "Add a note" })).toHaveValue(
          "Keep my draft",
        );
      else
        expect(screen.queryByRole("heading", { name: "Original" })).toBeNull();
    },
  );
  it("defaults to merge and all imported projects, and imports only checked IDs", async () => {
    const user = userEvent.setup();
    const preview = {
      digest: "a".repeat(64),
      projects: ["one", "two"].map((id) => ({
        id,
        title: id,
        createdAt: 1,
        pinnedAt: null,
        archivedAt: null,
        messageCount: 0,
        attachmentCount: 0,
      })),
    };
    const api = createApi({
      previewDatabase: vi.fn().mockResolvedValue(preview),
      importDatabase: vi.fn().mockResolvedValue({
        importedCount: 1,
        renames: [{ original: "one", renamed: "one_timestamp" }],
      }),
    });
    render(<App api={api} />);
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Backups/ }));
    await user.upload(
      screen.getByLabelText("Choose threadstr backup"),
      new File(["data"], "data.on-track-backup"),
    );
    expect(
      await screen.findByRole("radio", { name: "Merge DB" }),
    ).toBeChecked();
    const group = await screen.findByRole("group", {
      name: "Projects to import",
    });
    expect(within(group).getByRole("checkbox", { name: /one/ })).toBeChecked();
    await user.click(within(group).getByRole("checkbox", { name: /two/ }));
    await user.click(
      screen.getByRole("button", { name: "Merge selected (1)" }),
    );
    await waitFor(() =>
      expect(api.importDatabase).toHaveBeenCalledWith(expect.any(File), {
        mode: "merge",
        selection: ["one"],
        digest: preview.digest,
      }),
    );
    expect(await screen.findByText("one → one_timestamp")).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Backup settings" }),
    ).toBeVisible();
  });
  it("keeps all three empty project groups visible and independently collapsible", async () => {
    const user = userEvent.setup();
    render(<App api={createApi()} />);
    for (const name of ["Pinned", "Projects", "Archive"]) {
      const header = await screen.findByRole("button", { name });
      expect(header).toHaveTextContent(new RegExp(`^${name}$`));
      expect(header).toHaveAttribute("aria-expanded", "true");
      await user.click(header);
      expect(header).toHaveAttribute("aria-expanded", "false");
    }
  });

  it("keeps settings drafts and group state on archive failure and associates the error", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "archive",
      title: "Failed archive",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const pending = deferred<{ archivedAt: number; pinnedAt: null }>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      setChatArchived: vi.fn().mockReturnValue(pending.promise),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Failed archive" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.type(screen.getByLabelText("Project name"), " draft");
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Failed archive" }),
    );
    const button = screen.getByRole("button", {
      name: "Archive Failed archive",
    });
    await user.click(button);
    expect(
      screen
        .getByRole("button", { name: "Open Failed archive" })
        .closest("li")
        ?.querySelector('[data-project-action="pin"]'),
    ).toBeDisabled();
    for (const name of ["Save changes", "Delete Failed archive"])
      expect(screen.getByRole("button", { name })).toBeDisabled();
    await act(async () => pending.reject(new Error("Try again")));
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleDescription("Try again");
    expect(screen.getByLabelText("Project name")).toHaveValue(
      "Failed archive draft",
    );
    expect(
      within(screen.getByRole("region", { name: "Archive" })).queryAllByRole(
        "button",
        { name: /^Open /, hidden: true },
      ),
    ).toHaveLength(0);
  });

  it("ignores stale archive reads started during a restore and preserves the selected draft", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "archive",
      title: "Restore race",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
      archivedAt: 20,
      pinnedAt: null,
    };
    const pending = deferred<{ archivedAt: null; pinnedAt: null }>();
    const list = deferred<(typeof chat)[]>();
    const detail = deferred<typeof chat & { notes: [] }>();
    const api = createApi({
      listChats: vi
        .fn()
        .mockResolvedValueOnce([chat])
        .mockReturnValue(list.promise),
      getChat: vi
        .fn()
        .mockResolvedValueOnce({ ...chat, notes: [] })
        .mockReturnValue(detail.promise),
      setChatArchived: vi.fn().mockReturnValue(pending.promise),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Restore race" }),
    );
    await user.type(screen.getByLabelText("Add a note"), "Keep my draft");
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Restore race" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Restore Restore race from archive" }),
    );
    fireEvent(window, new Event("focus"));
    await act(async () =>
      pending.resolve({ archivedAt: null, pinnedAt: null }),
    );
    await act(async () => {
      list.resolve([chat]);
      detail.resolve({ ...chat, notes: [] });
    });
    expect(
      within(screen.getByRole("region", { name: "Archive" })).queryAllByRole(
        "button",
        { name: /^Open /, hidden: true },
      ),
    ).toHaveLength(0);
    expect(
      screen.getByRole("button", { name: "Pin Restore race" }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("Add a note")).toHaveValue("Keep my draft");
  });

  it("keeps failed sidebar restores in Archive with a retryable error", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "archive",
      title: "Retry restore",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
      archivedAt: 20,
      pinnedAt: null,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      setChatArchived: vi
        .fn()
        .mockRejectedValueOnce(new Error("Try again"))
        .mockResolvedValueOnce({ archivedAt: null, pinnedAt: null }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", {
        name: "Shortcuts for Retry restore",
      }),
    );
    const button = await screen.findByRole("button", {
      name: "Restore Retry restore from archive",
    });
    await user.click(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleDescription("Try again");
    expect(screen.getByRole("button", { name: "Archive" })).toBeVisible();
    await user.click(button);
    expect(
      within(screen.getByRole("region", { name: "Archive" })).queryAllByRole(
        "button",
        { name: /^Open /, hidden: true },
      ),
    ).toHaveLength(0);
  });

  it("keeps Save changes before the first Edit field and preserves its fields while using rail shortcuts", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "archive",
      title: "Archive journey",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
      archivedAt: null,
      pinnedAt: 10,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      setChatArchived: vi
        .fn()
        .mockResolvedValueOnce({ archivedAt: 20, pinnedAt: null })
        .mockResolvedValueOnce({ archivedAt: null, pinnedAt: null }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Archive journey" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const editor = within(screen.getByRole("main", { name: "Edit project" }));
    expect(
      editor.queryByRole("button", { name: /Archive|Restore|Delete/ }),
    ).not.toBeInTheDocument();
    expect(editor.getByRole("textbox", { name: "Project name" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(editor.getByRole("button", { name: "Save changes" })).toHaveFocus();
    await user.clear(screen.getByLabelText("Project name"));
    await user.type(screen.getByLabelText("Project name"), "Unsaved name");
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Archive journey" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Archive Archive journey" }),
    );
    expect(api.setChatArchived).toHaveBeenCalledWith("archive", true);
    expect(screen.getByRole("button", { name: "Archive" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(
      screen.getByRole("button", {
        name: "Restore Archive journey from archive",
      }),
    ).toHaveFocus();
    expect(screen.getByLabelText("Project name")).toHaveValue("Unsaved name");
    expect(
      screen.queryByRole("button", { name: "Pin Archive journey" }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", {
        name: "Restore Archive journey from archive",
      }),
    );
    expect(api.setChatArchived).toHaveBeenLastCalledWith("archive", false);
    expect(
      within(screen.getByRole("region", { name: "Archive" })).queryAllByRole(
        "button",
        { name: /^Open /, hidden: true },
      ),
    ).toHaveLength(0);
    expect(screen.getByLabelText("Project name")).toHaveValue("Unsaved name");
    expect(
      screen.getByRole("button", { name: "Archive Archive journey" }),
    ).toHaveFocus();
  });

  it.each([false, true])(
    "restores an archived row with post-commit focus (Projects collapsed: %s)",
    async (collapsed) => {
      const user = userEvent.setup();
      const chat = {
        id: "archive",
        title: "Archive journey",
        accent: "ocean" as const,
        createdAt: 1,
        updatedAt: 1,
        archivedAt: 20,
        pinnedAt: null,
      };
      const pending = deferred<{ archivedAt: null; pinnedAt: null }>();
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        setChatArchived: vi.fn().mockReturnValue(pending.promise),
      });
      render(<App api={api} />);
      if (collapsed)
        await user.click(
          await screen.findByRole("button", { name: "Projects" }),
        );
      await user.click(
        await screen.findByRole("button", {
          name: "Shortcuts for Archive journey",
        }),
      );
      const restore = screen.getByRole("button", {
        name: "Restore Archive journey from archive",
      });
      await user.click(restore);
      expect(restore).toBeDisabled();
      await act(async () =>
        pending.resolve({ archivedAt: null, pinnedAt: null }),
      );
      expect(api.getChat).not.toHaveBeenCalled();
      expect(
        within(screen.getByRole("region", { name: "Archive" })).queryAllByRole(
          "button",
          { name: /^Open /, hidden: true },
        ),
      ).toHaveLength(0);
      expect(
        screen.getByRole("button", {
          name: collapsed ? "Projects" : "Archive Archive journey",
        }),
      ).toHaveFocus();
    },
  );

  it("returns Home from a project and its editor, cancelling stale selections", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "home",
      title: "Home journey",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const pending = deferred<typeof chat & { notes: [] }>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi
        .fn()
        .mockResolvedValueOnce({ ...chat, notes: [] })
        .mockResolvedValueOnce({ ...chat, notes: [] })
        .mockReturnValueOnce(pending.promise),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Home journey" }),
    );
    await user.type(screen.getByLabelText("Add a note"), "Draft");
    await user.click(screen.getByRole("link", { name: "Home" }));
    expect(
      screen.getByRole("heading", { name: "Choose a project to continue." }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open Home journey" }));
    expect(screen.getByLabelText("Add a note")).toHaveValue("Draft");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("link", { name: "Home" }));
    expect(
      screen.getByRole("heading", { name: "Choose a project to continue." }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open Home journey" }));
    await user.click(screen.getByRole("link", { name: "Home" }));
    await act(async () => pending.resolve({ ...chat, notes: [] }));
    expect(
      screen.getByRole("heading", { name: "Choose a project to continue." }),
    ).toBeVisible();
  });

  it("collapses sidebar sections independently and retains them through Settings", async () => {
    const user = userEvent.setup();
    const chats = [
      {
        id: "pinned",
        title: "Priority",
        accent: "ocean" as const,
        createdAt: 1,
        updatedAt: 1,
        pinnedAt: 2,
      },
      {
        id: "other",
        title: "Other",
        accent: "moss" as const,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    render(
      <App api={createApi({ listChats: vi.fn().mockResolvedValue(chats) })} />,
    );
    const pinned = await screen.findByRole("button", { name: "Pinned" });
    expect(pinned).toHaveAttribute("aria-expanded", "true");
    pinned.focus();
    await user.keyboard("{Enter}");
    expect(pinned).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Open Priority" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Other" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.queryByRole("button", { name: "Open Other" })).toBeNull();
    await user.click(
      screen.getByRole("button", {
        name: "Settings",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Back to projects" }));
    expect(screen.getByRole("button", { name: "Pinned" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await user.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.getByRole("button", { name: "Open Other" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open Priority" })).toBeNull();
  });

  it("keeps footnote references and backlinks in the current project", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "footnotes",
      title: "Footnotes",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
      archivedAt: null,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "fn",
            chatId: chat.id,
            body: "Note[^1]\n\n[^1]: Detail",
            createdAt: 1,
          },
        ],
      }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Footnotes" }),
    );
    const links = document.querySelectorAll('.note-body a[href^="#"]');
    expect(links).toHaveLength(2);
    for (const link of links)
      expect(link).not.toHaveAttribute("target", "_blank");
  });

  it("omits sidebar message text and automatically filters messages containing links", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "links",
      title: "References",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
      archivedAt: null,
      latestMessagePreview:
        "### Header\n\n**bold text** [Guide](https://example.com)",
    };
    const notes = [
      "Visit https://example.com",
      "[Guide][ref]\n\n[ref]: https://example.org",
      "`https://code.example`",
      "No link",
    ].map((body, i) => ({
      id: `n${i}`,
      chatId: chat.id,
      body,
      createdAt: i + 1,
    }));
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes }),
      updateNote: vi
        .fn()
        .mockResolvedValue({ ...notes[0], body: "Link removed" }),
    });
    render(<App api={api} />);
    const project = await screen.findByRole("button", {
      name: "Open References",
    });
    expect(project).toHaveTextContent(/^References$/);
    expect(within(project).queryByRole("link")).toBeNull();
    await user.click(project);
    for (const link of document.querySelectorAll(".note-body a")) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(screen.getByRole("link", { name: "Guide" })).toHaveAttribute(
      "target",
      "_blank",
    );
    const filters = within(
      screen.getByRole("navigation", { name: "History filters" }),
    ).getAllByRole("button");
    expect(
      filters.slice(0, 4).map((button) => button.getAttribute("aria-label")),
    ).toEqual(["All 4", "Tasks, 0", "Files 0", "Links 2"]);
    await user.click(screen.getByRole("button", { name: "Links 2" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.queryByText("No link")).toBeNull();
    expect(screen.queryByText("https://code.example")).toBeNull();
    const first = screen.getAllByRole("article")[0].closest("li")!;
    await chooseMessageAction(user, "Edit message", first);
    await user.clear(screen.getByRole("textbox", { name: "Edit message" }));
    await user.type(
      screen.getByRole("textbox", { name: "Edit message" }),
      "Link removed",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByRole("button", { name: "Links 1" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("keeps the editor's original revision after another tab changes definitions", async () => {
    const chat = {
      id: "stale",
      title: "Stale",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
      labelDefinitions: defaultProjectLabels(),
      labelConfigurationRevision: 0,
      notes: [],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue(chat),
      updateChat: vi
        .fn()
        .mockRejectedValue(
          new Error(
            "Labels changed in another tab. Reopen this project before saving.",
          ),
        ),
    });
    const user = userEvent.setup();
    render(<App api={api} />);
    await user.click(await screen.findByRole("button", { name: "Open Stale" }));
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.type(
      screen.getByRole("textbox", { name: "Label name 1" }),
      "Review",
    );
    api.getChat = vi
      .fn()
      .mockResolvedValue({ ...chat, labelConfigurationRevision: 1 });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.updateChat).toHaveBeenCalledWith(
      "stale",
      expect.objectContaining({
        labelConfiguration: expect.objectContaining({ revision: 0 }),
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("another tab");
    expect(screen.getByRole("textbox", { name: "Label name 1" })).toHaveValue(
      "Review",
    );
  });

  it("removes externally disabled filters while retaining the rest of the combination", async () => {
    const chat = {
      id: "disabled",
      title: "Disabled",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
      labelDefinitions: defaultProjectLabels(["decision", "todo"]),
      notes: [
        {
          id: "n",
          chatId: "disabled",
          body: "https://example.com",
          createdAt: 1,
          labels: ["decision" as const],
          taskStatus: "done",
        },
        {
          id: "n2",
          chatId: "disabled",
          body: "https://example.org",
          createdAt: 2,
          labels: [],
        },
      ],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue(chat),
    });
    render(<App api={api} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Open Disabled" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Links 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Decision 1" }), {
      ctrlKey: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Tasks, 1" }), {
      ctrlKey: true,
    });
    act(() => screen.getByRole("button", { name: "Done" }).focus());
    expect(screen.getAllByRole("article")).toHaveLength(1);
    api.getChat = vi.fn().mockResolvedValue({
      ...chat,
      labelDefinitions: defaultProjectLabels([]),
    });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(screen.queryByRole("button", { name: "Decision 1" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Tasks,/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Links 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "All 2" })).toHaveFocus();
  });

  it("clears a disabled task filter when a conflicting message edit reloads the conversation", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "agenda",
      title: "Agenda",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 2,
      notes: [
        {
          id: "task",
          chatId: "agenda",
          body: "- [ ] Call supplier",
          createdAt: 1,
          labels: [],
          taskStatus: "todo",
        },
        {
          id: "ordinary",
          chatId: "agenda",
          body: "Meeting notes",
          createdAt: 2,
          labels: [],
        },
      ],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue(chat),
      updateNote: vi
        .fn()
        .mockRejectedValue(
          new NoteBodyConflictError("Message changed in another window."),
        ),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Agenda" }),
    );
    await user.click(screen.getByRole("button", { name: "Tasks, 1" }));
    expect(screen.queryByText("Meeting notes")).toBeNull();
    api.getChat = vi.fn().mockResolvedValue({
      ...chat,
      labelDefinitions: defaultProjectLabels([]),
    });
    await user.click(screen.getByRole("checkbox", { name: "Call supplier" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^Tasks,/ })).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "All 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("Meeting notes")).toBeVisible();
  });

  it("reconciles a stale task change and retries from the saved status without losing the draft or labels", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "shipping",
      title: "Shipping",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const note = {
      id: "call",
      chatId: chat.id,
      body: "Confirm the handover",
      createdAt: 1,
      labels: ["pin", "todo"],
      taskStatus: "todo",
    };
    const write = deferred<{ taskStatus: "done" }>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
      setTaskStatus: vi
        .fn()
        .mockReturnValueOnce(write.promise)
        .mockResolvedValueOnce({ taskStatus: "done" }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Shipping" }),
    );
    const composer = screen.getByRole("textbox", { name: "Add a note" });
    await user.type(composer, "Waiting for a reply");
    const labels = screen.getByRole("list", { name: "Message labels" });
    await user.click(
      within(labels).getByRole("button", { name: "Change task status, To do" }),
    );
    const done = within(labels).getByRole("button", { name: "Done" });
    fireEvent.click(done, { detail: 0 });
    expect(api.setTaskStatus).toHaveBeenCalledWith("shipping", "call", {
      expected: "todo",
      status: "done",
    });
    expect(done).toHaveAttribute("aria-disabled", "true");
    await act(async () =>
      write.reject(
        new TaskStatusConflictError(
          "in_progress",
          "Status changed in another tab.",
        ),
      ),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Current status is In progress.",
    );
    expect(
      within(labels).getByRole("button", { name: "In progress" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(done, { detail: 0 });
    expect(api.setTaskStatus).toHaveBeenLastCalledWith("shipping", "call", {
      expected: "in_progress",
      status: "done",
    });
    await waitFor(() => expect(done).toHaveAttribute("aria-pressed", "true"));
    expect(within(labels).getByRole("listitem", { name: "Pin" })).toBeVisible();
    expect(composer).toHaveValue("Waiting for a reply");
  });

  it.each(["refresh", "conflict"])(
    "keeps the current status when a %s removes a task from the filtered conversation",
    async (source) => {
      const user = userEvent.setup();
      const chat = {
        id: "handover",
        title: "Handover",
        accent: "ocean",
        createdAt: 1,
        updatedAt: 1,
      };
      const note = {
        id: "keys",
        chatId: chat.id,
        body: "Collect the keys",
        createdAt: 1,
        labels: ["pin"],
        taskStatus: "todo",
      };
      const write = deferred<{ taskStatus: "done" }>();
      const getChat = vi.fn().mockResolvedValue({ ...chat, notes: [note] });
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat,
        setTaskStatus: vi.fn().mockReturnValue(write.promise),
      });
      render(<App api={api} />);
      await user.click(
        await screen.findByRole("button", { name: "Open Handover" }),
      );
      fireEvent.focus(screen.getByRole("button", { name: "Tasks, 1" }));
      fireEvent.click(
        within(screen.getByRole("toolbar", { name: "Filter tasks" })).getByRole(
          "button",
          { name: "To do" },
        ),
      );
      const labels = screen.getByRole("list", { name: "Message labels" });
      fireEvent.focus(
        within(labels).getByRole("button", {
          name: "Change task status, To do",
        }),
      );
      fireEvent.click(within(labels).getByRole("button", { name: "Done" }));
      expect(api.setTaskStatus).toHaveBeenCalledOnce();
      if (source === "refresh") {
        getChat.mockResolvedValueOnce({
          ...chat,
          notes: [{ ...note, taskStatus: "in_progress" }],
        });
        await act(async () => {
          window.dispatchEvent(new Event("focus"));
        });
        expect(screen.queryByText(note.body)).toBeNull();
        await act(async () => write.resolve({ taskStatus: "done" }));
      } else {
        await act(async () =>
          write.reject(new TaskStatusConflictError("in_progress")),
        );
        expect(await screen.findByRole("alert")).toHaveTextContent(
          "Current status is In progress.",
        );
      }
      expect(screen.queryByText(note.body)).toBeNull();
      await user.click(screen.getByRole("button", { name: "All 1" }));
      expect(
        screen.getByRole("button", { name: "Change task status, In progress" }),
      ).toBeVisible();
    },
  );

  it("keeps a newer task status when an earlier full message edit returns last", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "shipping",
      title: "Shipping",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const note = {
      id: "call",
      chatId: chat.id,
      body: "Confirm the handover",
      sender: null,
      createdAt: 1,
      labels: ["pin"],
      taskStatus: "in_progress",
    };
    const saved = deferred<typeof note>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
      updateNote: vi.fn().mockReturnValue(saved.promise),
      setTaskStatus: vi.fn().mockResolvedValue({ taskStatus: "done" }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Shipping" }),
    );
    await chooseMessageAction(user, "Edit message");
    await user.type(
      screen.getByRole("textbox", { name: "Edit message" }),
      " today",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(api.updateNote).toHaveBeenCalled();
    const labels = screen.getByRole("list", { name: "Message labels" });
    fireEvent.focus(
      within(labels).getByRole("button", {
        name: "Change task status, In progress",
      }),
    );
    fireEvent.click(within(labels).getByRole("button", { name: "Done" }), {
      detail: 0,
    });
    await waitFor(() =>
      expect(
        within(labels).getByRole("button", { name: "Done" }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    await act(async () =>
      saved.resolve({ ...note, body: "Confirm the handover today" }),
    );
    expect(screen.getByText("Confirm the handover today")).toBeVisible();
    expect(
      within(labels).getByRole("button", { name: "Done" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("reorders and disables a saved custom label while discarding only an unsaved draft", async () => {
    const custom = {
      id: "custom-00000000-0000-4000-8000-000000000001" as const,
      name: "Review",
      symbol: null,
      enabled: true,
      position: 7,
      builtin: false,
    };
    const chat = {
      id: "ordered",
      title: "Ordered",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
      labelDefinitions: [...defaultProjectLabels(), custom],
      labelConfigurationRevision: 1,
      notes: [],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue(chat),
      updateChat: vi.fn().mockResolvedValue(chat),
    });
    const user = userEvent.setup();
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Ordered" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByRole("button", { name: "Discard Review" })).toBeNull();
    screen.getByRole("button", { name: "Reorder Review" }).focus();
    await user.keyboard("{ArrowUp}");
    expect(
      within(screen.getByRole("group", { name: "Project labels" })).getByRole(
        "status",
      ),
    ).toHaveTextContent("Review moved to position 4");
    await user.keyboard("{ArrowDown}");
    await user.click(screen.getByRole("checkbox", { name: "Enable Review" }));
    await user.type(
      screen.getByRole("textbox", { name: "Label name 2" }),
      "Temp",
    );
    await user.click(screen.getByRole("button", { name: "Discard Temp" }));
    expect(screen.getByRole("textbox", { name: "Label name 2" })).toHaveValue(
      "",
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api.updateChat).toHaveBeenCalledWith(
        "ordered",
        expect.objectContaining({
          labelConfiguration: {
            revision: 1,
            labels: [
              ...defaultProjectLabels(),
              { ...custom, enabled: false },
            ].map(({ id, name, symbol, enabled }) => ({
              id,
              name,
              symbol,
              enabled,
            })),
          },
        }),
      ),
    );
  });

  it("creates custom labels directly from the trailing empty row and saves no placeholder", async () => {
    const chat = {
      id: "inline",
      title: "Inline",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
      notes: [],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue(chat),
      updateChat: vi.fn().mockResolvedValue(chat),
    });
    const user = userEvent.setup();
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Inline" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const first = screen.getByRole("textbox", { name: "Label name 1" });
    expect(screen.queryByRole("button", { name: "Add label" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Reorder new label" }),
    ).toBeNull();
    await user.type(first, "Review");
    expect(first).toHaveFocus();
    expect(first).toHaveValue("Review");
    expect(
      screen.getByRole("button", { name: "Reorder Review" }),
    ).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Label name 2" })).toHaveValue(
      "",
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateChat).toHaveBeenCalled());
    const configuration = vi.mocked(api.updateChat).mock.calls[0][1]
      .labelConfiguration!;
    expect(configuration.labels).toHaveLength(8);
    expect(configuration.labels.at(-1)).toMatchObject({
      name: "Review",
      enabled: true,
    });
  });

  it("edits short custom labels without changing built-in names", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "custom",
      title: "Custom",
      accent: "ocean",
      enabledLabels: ["todo", "milestone"],
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      updateChat: vi.fn().mockResolvedValue(chat),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Custom" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const name = screen.getByRole("textbox", { name: "Label name 1" });
    await user.type(name, "123456789");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.updateChat).not.toHaveBeenCalled();
    for (const alert of await screen.findAllByRole("alert"))
      expect(alert).toHaveTextContent("1–8");
    await user.clear(name);
    await user.type(name, "Review");
    await user.type(
      screen.getByRole("textbox", { name: "Label symbol 1" }),
      "✓",
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api.updateChat).toHaveBeenCalledWith(
        "custom",
        expect.objectContaining({
          labelConfiguration: expect.objectContaining({
            revision: 0,
            labels: expect.arrayContaining([
              expect.objectContaining({
                name: "Review",
                symbol: "✓",
                enabled: true,
              }),
            ]),
          }),
        }),
      ),
    );
  });

  it("loads database preferences after browser storage is cleared and saves field-scoped changes", async () => {
    localStorage.clear();
    const api = createApi({
      getPreferences: vi.fn().mockResolvedValue({
        ...DEFAULT_PREFERENCES,
        initialized: true,
        theme: "dark",
        showExamples: false,
      }),
    });
    render(<App api={api} />);
    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute("data-theme", "dark"),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Appearance/ }));
    await user.click(screen.getByRole("radio", { name: /Neutral/ }));
    await waitFor(() =>
      expect(api.updatePreferences).toHaveBeenCalledWith({ theme: "neutral" }),
    );
    expect(localStorage.getItem("on-track-theme")).toBeNull();
  });

  it("combines filters with platform modifiers and displays a compact hint without a checkbox", async () => {
    const chat = {
      id: "combined",
      title: "Combined",
      accent: "ocean",
      createdAt: 1,
      updatedAt: 1,
    };
    const notes = [
      { id: "both", body: "Pinned https://example.com", labels: ["pin"] },
      { id: "link", body: "Other https://example.org", labels: [] },
      { id: "pin", body: "Pinned plain", labels: ["pin"] },
    ].map((note) => ({ ...note, chatId: chat.id, createdAt: 1 }));
    render(
      <App
        api={createApi({
          listChats: vi.fn().mockResolvedValue([chat]),
          getChat: vi.fn().mockResolvedValue({ ...chat, notes }),
        })}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Open Combined" }),
    );
    const links = await screen.findByRole("button", { name: "Links 2" });
    const pin = screen.getByRole("button", { name: "Pin 2" });
    fireEvent.click(links);
    const mac = /Mac|iPhone|iPad|iPod/i.test(
      navigator.platform || navigator.userAgent,
    );
    fireEvent.click(pin, { metaKey: mac, ctrlKey: !mac });
    expect(links).toHaveAttribute("aria-pressed", "true");
    expect(pin).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.queryByText("Pinned plain")).toBeNull();
    expect(
      screen.queryByRole("checkbox", { name: "Select multiple" }),
    ).toBeNull();
    expect(
      screen.getByText(/multiple/, { selector: ".history-filter-help" }),
    ).toHaveTextContent("⌘/Ctrl + multiple");
    fireEvent.click(pin, { metaKey: mac, ctrlKey: !mac });
    expect(screen.getAllByRole("article")).toHaveLength(2);
    fireEvent.click(links, { metaKey: mac, ctrlKey: !mac });
    expect(screen.getByRole("button", { name: "All 3" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });

  it("offers an empty Links filter without adding a message label", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "empty-links",
      title: "Empty links",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    render(
      <App
        api={createApi({
          listChats: vi.fn().mockResolvedValue([chat]),
          getChat: vi.fn().mockResolvedValue({
            ...chat,
            notes: [
              {
                id: "plain",
                chatId: chat.id,
                body: "Plain text",
                createdAt: 1,
              },
            ],
          }),
        })}
      />,
    );
    await user.click(
      await screen.findByRole("button", { name: "Open Empty links" }),
    );
    await user.click(screen.getByRole("button", { name: "Links 0" }));
    expect(
      screen.getByRole("heading", { name: "No links yet." }),
    ).toBeVisible();
  });

  it("shows a loading workspace while projects are still being fetched", () => {
    const listRequest = deferred<[]>();
    const api = createApi({
      listChats: vi.fn(() => listRequest.promise),
    });
    render(<App api={api} />);

    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading your projects",
    );
    expect(
      screen.queryByRole("button", { name: "Create your first project" }),
    ).not.toBeInTheDocument();
  });

  it("shows the first-project call to action only after a successful empty list", async () => {
    const api = createApi();
    render(<App api={api} />);

    expect(
      await screen.findByRole("button", { name: "Create your first project" }),
    ).toBeVisible();
    expect(
      screen.getByText("A quiet place for every moving project."),
    ).toBeVisible();
  });

  it("asks desktop users to choose a project when projects exist but none is open", async () => {
    const chat = {
      id: "chat-1",
      title: "Existing project",
      accent: "moss" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
    });
    render(<App api={api} />);

    expect(
      await screen.findByRole("heading", {
        name: "Choose a project to continue.",
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Create your first project" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open Existing project" }),
    ).toBeVisible();
    expect(api.getChat).not.toHaveBeenCalled();
  });

  it("groups title-only pinned projects with current and older Attention states", async () => {
    const now = new Date(2026, 8, 4, 12).getTime();
    const dateNow = vi.spyOn(Date, "now").mockReturnValue(now);
    const shared = {
      accent: "moss" as const,
      enabledLabels: ["todo"] as ["todo"],
      createdAt: 1,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([
        {
          ...shared,
          id: "recent",
          title: "Recent",
          updatedAt: 30,
          pinnedAt: null,
          archivedAt: null,
          latestAttentionAt: now - 60_000,
        },
        {
          ...shared,
          id: "pinned",
          title: "Pinned",
          updatedAt: 10,
          pinnedAt: 20,
          archivedAt: null,
          latestAttentionAt: now - 86_400_000,
        },
      ]),
    });
    const { container } = render(<App api={api} />);

    expect(
      await screen.findByRole("button", { name: "Open Pinned" }),
    ).toHaveTextContent(/^Pinned$/);
    expect(
      screen.getByRole("button", { name: "Open Recent" }),
    ).toHaveTextContent(/^Recent$/);
    expect(
      screen.getByText("Pinned", { selector: ".rail-section-label span" }),
    ).toBeVisible();
    for (const label of ["Pinned", "Projects", "Archive", "Examples"]) {
      expect(screen.getByRole("button", { name: label })).toHaveTextContent(
        new RegExp(`^${label}$`),
      );
    }
    expect(
      screen.getByRole("button", { name: "Open Pinned" }).closest("li"),
    ).toHaveAttribute("data-attention-state", "earlier");
    expect(
      screen.getByRole("button", { name: "Open Recent" }).closest("li"),
    ).toHaveAttribute("data-attention-state", "today");
    expect(container.querySelector(".project-dot")).toBeNull();
    expect(container.querySelector(".project-arrow")).toBeNull();
    dateNow.mockRestore();
  });

  it.each([false, true])(
    "pins without blocking navigation and restores focus (collapsed: %s)",
    async (collapsed) => {
      // A browser frame may run before React commits an async state update.
      const frame = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((callback) => {
          callback(0);
          return 0;
        });
      const user = userEvent.setup();
      const pinRequest = deferred<{ pinnedAt: number | null }>();
      const chat = {
        id: "alpha",
        title: "Alpha",
        accent: "coral" as const,
        enabledLabels: ["todo"] as ["todo"],
        createdAt: 1,
        updatedAt: 2,
        pinnedAt: null,
        archivedAt: null,
        latestAttentionAt: null,
        nextAttentionAt: null,
      };
      const api = createApi({
        listChats: vi
          .fn()
          .mockResolvedValue([
            chat,
            { ...chat, id: "beta", title: "Beta", pinnedAt: 1 },
          ]),
        setChatPinned: vi.fn(() => pinRequest.promise),
      });
      render(<App api={api} />);

      const header = await screen.findByRole("button", {
        name: "Pinned",
      });
      if (collapsed) await user.click(header);
      await user.click(
        await screen.findByRole("button", { name: "Shortcuts for Alpha" }),
      );
      const pin = screen.getByRole("button", { name: "Pin Alpha" });
      await user.click(pin);
      expect(api.setChatPinned).toHaveBeenCalledWith("alpha", true);
      expect(screen.getByRole("button", { name: "Open Alpha" })).toBeEnabled();
      expect(pin).toBeDisabled();

      await act(async () => pinRequest.resolve({ pinnedAt: 123 }));
      const pinnedControl = document.querySelector(
        '[data-project-row="alpha"] [data-project-action="pin"]',
      );
      expect(pinnedControl).toHaveAttribute("aria-pressed", "true");
      await waitFor(() =>
        expect(collapsed ? header : pinnedControl).toHaveFocus(),
      );
      frame.mockRestore();
    },
  );

  it("does not let older project refreshes overwrite a completed pin", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo"] as ["todo"],
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const detail = { ...chat, notes: [] };
    const staleList = deferred<(typeof chat)[]>();
    const staleDetail = deferred<typeof detail>();
    const listChats = vi
      .fn()
      .mockResolvedValueOnce([chat])
      .mockImplementationOnce(() => staleList.promise);
    const getChat = vi
      .fn()
      .mockResolvedValueOnce(detail)
      .mockImplementationOnce(() => staleDetail.promise);
    const api = createApi({
      listChats,
      getChat,
      setChatPinned: vi.fn().mockResolvedValue({ pinnedAt: 123 }),
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => {
      expect(listChats).toHaveBeenCalledTimes(2);
      expect(getChat).toHaveBeenCalledTimes(2);
    });

    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Alpha" }),
    );
    await user.click(screen.getByRole("button", { name: "Pin Alpha" }));
    expect(screen.getByRole("button", { name: "Pin Alpha" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await act(async () => {
      staleList.resolve([chat]);
      staleDetail.resolve(detail);
    });
    expect(screen.getByRole("button", { name: "Pin Alpha" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("keeps a project in place and exposes a row alert when pinning fails", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo"] as ["todo"],
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      setChatPinned: vi.fn().mockRejectedValue(new Error("Database busy")),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Shortcuts for Alpha" }),
    );
    const pin = screen.getByRole("button", { name: "Pin Alpha" });
    await user.click(pin);

    expect(await screen.findByRole("alert")).toHaveTextContent("Database busy");
    expect(pin).toHaveAttribute("aria-pressed", "false");
    expect(
      within(screen.getByRole("region", { name: "Pinned" })).queryAllByRole(
        "button",
        { name: /^Open /, hidden: true },
      ),
    ).toHaveLength(0);
    await waitFor(() => expect(pin).toHaveFocus());
  });

  it("clears deleted message Attention after navigating to another project", async () => {
    const user = userEvent.setup();
    const deletion = deferred<void>();
    const now = Date.now();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo"] as ["todo"],
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: now - 3_000,
      updatedAt: now - 1_000,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: now - 1_000,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      archivedAt: null,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn((id: string) =>
        Promise.resolve(
          id === alpha.id
            ? {
                ...alpha,
                notes: [
                  {
                    id: "keep",
                    chatId: alpha.id,
                    body: "Keep me",
                    sender: null,
                    createdAt: now - 2_000,
                    labels: [],
                  },
                  {
                    id: "remove",
                    chatId: alpha.id,
                    body: "Remove me",
                    sender: null,
                    createdAt: now - 1_000,
                    labels: ["attention" as const],
                  },
                ],
              }
            : { ...beta, notes: [] },
        ),
      ),
      deleteNote: vi.fn(() => deletion.promise),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    const removeMessage = within(
      document.querySelector<HTMLElement>(".message-list")!,
    )
      .getByText("Remove me")
      .closest("li")!;
    await chooseMessageAction(user, "Delete message", removeMessage);
    await waitFor(() => expect(api.deleteNote).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Open Beta" }));

    await act(async () => deletion.resolve());
    const alphaButton = screen.getByRole("button", { name: "Open Alpha" });
    expect(alphaButton).toHaveTextContent(/^Alpha$/);
    expect(alphaButton.closest("li")).not.toHaveAttribute(
      "data-attention-state",
    );
  });

  it("updates inactive project Attention after navigating during a label change", async () => {
    const user = userEvent.setup();
    const labelChange = deferred<Array<"attention">>();
    const now = Date.now();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo"] as ["todo"],
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: now - 2_000,
      updatedAt: now - 1_000,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      archivedAt: null,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn((id: string) =>
        Promise.resolve(
          id === alpha.id
            ? {
                ...alpha,
                notes: [
                  {
                    id: "attention-note",
                    chatId: alpha.id,
                    body: "Needs attention",
                    sender: null,
                    createdAt: now - 1_000,
                    labels: [],
                  },
                ],
              }
            : { ...beta, notes: [] },
        ),
      ),
      setNoteLabel: vi.fn(() => labelChange.promise),
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    await user.click(screen.getByRole("button", { name: "Change labels" }));
    await user.click(screen.getByRole("checkbox", { name: "Attention" }));
    await waitFor(() => expect(api.setNoteLabel).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Open Beta" }));

    await act(async () => labelChange.resolve(["attention"]));
    expect(
      screen.getByRole("button", { name: "Open Alpha" }).closest("li"),
    ).toHaveAttribute("data-attention-state", "today");
  });

  it("activates future Attention at its timestamp and refreshes summaries", async () => {
    vi.useFakeTimers();
    const now = new Date(2026, 8, 4, 12).getTime();
    vi.setSystemTime(now);
    const chat = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo"] as ["todo"],
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: now + 1_000,
    };
    const listChats = vi.fn().mockResolvedValue([chat]);

    try {
      render(<App api={createApi({ listChats })} />);
      await act(async () => Promise.resolve());
      const row = screen
        .getByRole("button", { name: "Open Alpha" })
        .closest("li");
      expect(row).not.toHaveAttribute("data-attention-state");

      await act(async () => vi.advanceTimersByTime(1_001));
      await act(async () => Promise.resolve());

      expect(row).toHaveAttribute("data-attention-state", "today");
      expect(listChats).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["midnight", "focus"])(
    "refreshes Attention across %s",
    async (boundary) => {
      vi.useFakeTimers();
      const now = new Date(2026, 8, 4, 23, 59, 59).getTime();
      vi.setSystemTime(now);
      const chat = {
        id: "attention-boundary",
        title: "Boundary",
        accent: "ocean",
        createdAt: 1,
        updatedAt: now,
        pinnedAt: null,
        archivedAt: null,
        latestAttentionAt: now,
        nextAttentionAt: null,
      };
      const listChats = vi.fn().mockResolvedValue([chat]);
      try {
        render(<App api={createApi({ listChats })} />);
        await act(async () => Promise.resolve());
        const row = screen
          .getByRole("button", { name: "Open Boundary" })
          .closest("li");
        expect(row).toHaveAttribute("data-attention-state", "today");
        if (boundary === "midnight") {
          await act(async () => vi.advanceTimersByTime(1_001));
        } else {
          vi.setSystemTime(now + 86_400_000);
          await act(async () => {
            fireEvent(window, new Event("focus"));
          });
        }
        await act(async () => Promise.resolve());
        expect(row).toHaveAttribute("data-attention-state", "earlier");
        expect(listChats).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("does not refresh sidebar summaries for ordinary future messages", async () => {
    vi.useFakeTimers();
    const now = new Date(2026, 8, 4, 12).getTime();
    vi.setSystemTime(now);
    const chat = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo"] as ["todo"],
      createdAt: 1,
      updatedAt: now + 1_000,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const listChats = vi
      .fn()
      .mockResolvedValueOnce([chat])
      .mockResolvedValueOnce([
        {
          ...chat,
          archivedAt: null,
        },
      ]);

    try {
      render(<App api={createApi({ listChats })} />);
      await act(async () => Promise.resolve());
      expect(
        screen.getByRole("button", { name: "Open Alpha" }),
      ).toHaveTextContent(/^Alpha$/);
      expect(screen.queryByText("Scheduled update")).toBeNull();

      await act(async () => vi.advanceTimersByTime(1_001));
      await act(async () => Promise.resolve());

      expect(
        screen.getByRole("button", { name: "Open Alpha" }),
      ).toHaveTextContent(/^Alpha$/);
      expect(listChats).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refreshes overdue Attention when returning from Settings", async () => {
    vi.useFakeTimers();
    const now = new Date(2026, 8, 4, 12).getTime();
    vi.setSystemTime(now);
    const chat = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo"] as ["todo"],
      createdAt: 1,
      updatedAt: now + 1_000,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: now + 1_000,
    };
    const listChats = vi
      .fn()
      .mockResolvedValueOnce([chat])
      .mockResolvedValueOnce([
        {
          ...chat,
          archivedAt: null,
          latestAttentionAt: now + 1_000,
          nextAttentionAt: null,
        },
      ]);

    try {
      render(<App api={createApi({ listChats })} />);
      await act(async () => Promise.resolve());
      fireEvent.click(screen.getByRole("button", { name: /Settings/ }));
      act(() => vi.advanceTimersByTime(1_001));
      fireEvent.click(screen.getByRole("button", { name: "Back to projects" }));
      await act(async () => Promise.resolve());

      expect(
        screen.getByRole("button", { name: "Open Alpha" }).closest("li"),
      ).toHaveAttribute("data-attention-state", "today");
      expect(listChats).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a recoverable local-service error when the project list fails", async () => {
    const api = createApi({
      listChats: vi.fn().mockRejectedValue(new Error("offline")),
    });
    render(<App api={api} />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The local project list could not be loaded.",
    );
    expect(
      screen.queryByRole("button", { name: "Create your first project" }),
    ).not.toBeInTheDocument();
  });

  it("creates a customized project from the useful empty state", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<App api={api} />);

    expect(
      await screen.findByText("A quiet place for every moving project."),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "New project" }));
    expect(
      screen.getByRole("dialog", { name: "Create project" }),
    ).toBeVisible();
    await user.type(screen.getByLabelText("Project name"), "Launch");
    const picker = screen.getByRole("group", { name: "Accent" });
    expect(
      within(picker)
        .getAllByRole("radio")
        .map((input) => input.getAttribute("aria-label")),
    ).toEqual([
      "Coral",
      "Amber",
      "Moss",
      "Ocean",
      "Iris",
      "Slate",
      "Guava",
      "Honey",
      "Jade",
      "Lagoon",
      "Orchid",
      "Periwinkle",
      "Graphite",
      "Mist",
      "Linen",
    ]);
    expect(within(picker).getByRole("radio", { name: "Coral" })).toBeChecked();
    await user.click(within(picker).getByRole("radio", { name: "Guava" }));
    await user.click(screen.getByRole("button", { name: "Create project" }));

    await waitFor(() =>
      expect(api.createChat).toHaveBeenCalledWith({
        title: "Launch",
        accent: "coral-gradient",
      }),
    );
    expect(screen.getByRole("heading", { name: "Launch" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Back to projects" }),
    ).toBeInTheDocument();
  });

  it("loads a project and persists title and accent customization", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Discovery",
      accent: "moss" as const,
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      updateChat: vi
        .fn()
        .mockResolvedValue({ ...chat, title: "Research", accent: "iris" }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Discovery" }),
    );
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByRole("main", { name: "Edit project" })).toBeVisible();
    expect(
      screen.queryByRole("dialog", { name: "Customize project" }),
    ).toBeNull();
    expect(screen.queryByRole("heading", { name: "Edit project" })).toBeNull();
    expect(screen.queryByText(/Change project settings/)).toBeNull();
    expect(
      screen.getByRole("group", { name: "Project labels" }),
    ).toHaveAccessibleDescription(
      "Up to 5 custom labels, 8 characters per name, and one optional symbol or emoji. Turning a label off keeps it on existing messages.",
    );
    const name = screen.getByLabelText("Project name");
    await user.clear(name);
    await user.type(name, "Research");
    await user.click(screen.getByRole("radio", { name: "Iris" }));
    const collapseLongMessages = screen.getByRole("checkbox", {
      name: "Collapse long messages by default",
    });
    expect(collapseLongMessages).toBeChecked();
    await user.click(collapseLongMessages);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(api.updateChat).toHaveBeenCalledWith("chat-1", {
      title: "Research",
      accent: "iris",
      labelConfiguration: expect.objectContaining({ revision: 0 }),
      collapseLongMessages: false,
    });
    expect(
      await screen.findByRole("heading", { name: "Research" }),
    ).toBeVisible();
  });

  it("shows save failures beside the pinned Save button and preserves edits for retry", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Discovery",
      accent: "moss" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      updateChat: vi
        .fn()
        .mockRejectedValueOnce(new Error("Database busy"))
        .mockResolvedValue({ ...chat, title: "Research" }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Discovery" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const name = screen.getByLabelText("Project name");
    await user.clear(name);
    await user.type(name, "Research");
    const save = screen.getByRole("button", { name: "Save changes" });
    await user.click(save);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Database busy");
    expect(save).toHaveAccessibleDescription("Database busy");
    expect(alert.previousElementSibling).toBe(save);
    expect(name).toHaveValue("Research");
    await user.click(save);
    expect(
      await screen.findByRole("heading", { name: "Research" }),
    ).toBeVisible();
  });

  it("configures only project labels and preserves their catalog order", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Discovery",
      accent: "moss" as const,
      enabledLabels: ["todo", "milestone"] as ("todo" | "milestone")[],
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      updateChat: vi.fn().mockResolvedValue({
        ...chat,
        enabledLabels: ["todo", "decision", "milestone"],
      }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Discovery" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("group", { name: "Project labels" })).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Task status" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Milestone" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Pin" })).toBeNull();
    expect(screen.queryByText(/Always available/i)).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Decision" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(api.updateChat).toHaveBeenCalledWith("chat-1", {
      title: "Discovery",
      accent: "moss",
      labelConfiguration: expect.objectContaining({
        labels: expect.arrayContaining([
          expect.objectContaining({ id: "decision", enabled: true }),
        ]),
      }),
      collapseLongMessages: true,
    });
  });

  it("displays and removes a carried label alongside a differently marked local label of the same name", async () => {
    const user = userEvent.setup();
    const local = {
      id: "custom-00000000-0000-4000-8000-000000000001",
      name: "Review",
      symbol: "🍎",
      enabled: true,
      builtin: false,
      position: 7,
    };
    const carried = {
      ...local,
      id: "custom-00000000-0000-4000-8000-000000000002",
      symbol: "📎",
      enabled: false,
    };
    const chat = {
      id: "chat",
      title: "Launch",
      accent: "ocean",
      labelDefinitions: [...defaultProjectLabels(), local],
      enabledLabels: [local.id],
      createdAt: 100,
      updatedAt: 200,
    };
    const note = {
      id: "note",
      body: "Copied message",
      chatId: "chat",
      sender: null,
      createdAt: 200,
      labels: [carried.id],
      labelSnapshots: [carried],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
      setNoteLabel: vi.fn().mockResolvedValue([]),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Launch" }),
    );
    const row = within((await screen.findByText(note.body)).closest("li")!);
    expect(row.getByRole("listitem")).toHaveTextContent("📎Review");
    await user.click(row.getByRole("button", { name: "Change labels" }));
    expect(row.getByRole("checkbox", { name: "Review" })).not.toBeChecked();
    const applied = row.getByRole("checkbox", { name: "Review (inactive)" });
    expect(applied).toBeChecked();
    await user.click(applied);
    expect(api.setNoteLabel).toHaveBeenCalledWith(
      "chat",
      "note",
      carried.id,
      false,
    );
    await waitFor(() => expect(row.queryByRole("listitem")).toBeNull());
  });

  it("shows, changes, and filters multiple labels with inactive assignments retained", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Launch",
      accent: "ocean" as const,
      enabledLabels: ["todo", "risk", "milestone"] as const,
      createdAt: 100,
      updatedAt: 200,
    };
    const note = {
      id: "note-1",
      chatId: "chat-1",
      body: "Prepare rollout",
      createdAt: 200,
      labels: ["decision", "risk"] as const,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
      setNoteLabel: vi.fn().mockResolvedValue(["pin", "decision", "risk"]),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Launch" }),
    );
    const filters = screen.getByRole("navigation", { name: "History filters" });
    expect(
      within(filters)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual([
      "All 1",
      "Tasks, 0",
      "Files 0",
      "Links 0",
      "Pin 0",
      "Attention 0",
      "Risk 1",
      "Milestone 0",
    ]);
    expect(
      within(filters).queryByRole("button", { name: /Decision/ }),
    ).toBeNull();
    expect(
      screen.getByText("Decision").closest(".message-label"),
    ).toBeVisible();
    expect(
      screen.getByText("⚠️", {
        selector: '.message-label[data-label="risk"] .label-glyph--emoji',
      }),
    ).toBeVisible();

    const message = screen.getByText("Prepare rollout").closest("li")!;
    expect(
      within(within(message).getByLabelText("Message actions"))
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Change labels", "More message actions"]);
    const more = within(message).getByRole("button", {
      name: "More message actions",
    });
    more.focus();
    await user.keyboard("{Enter}");
    const actions = within(message).getByRole("menu", {
      name: "More message actions",
    });
    expect(
      within(actions)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Select messages",
      "Continue in subthread",
      "Copy message",
      "Edit message",
      "Delete message",
    ]);
    expect(
      within(actions).getByRole("menuitem", { name: "Select messages" }),
    ).toHaveFocus();
    await user.keyboard("{End}");
    expect(
      within(actions).getByRole("menuitem", { name: "Delete message" }),
    ).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(more).toHaveFocus();
    await user.click(
      within(message).getByRole("button", { name: "Change labels" }),
    );
    expect(
      within(message).getByRole("checkbox", { name: "Risk" }),
    ).toBeChecked();
    expect(
      within(message).getByRole("checkbox", { name: "Decision (inactive)" }),
    ).toBeChecked();
    expect(
      within(message).queryByRole("checkbox", { name: "Question" }),
    ).toBeNull();
    // Mobile WebKit focuses the enclosing row between pointerdown and click.
    act(() => message.focus());
    expect(
      within(message).getByRole("group", { name: "Message labels" }),
    ).toBeVisible();
    await user.click(within(message).getByRole("checkbox", { name: "Pin" }));

    await waitFor(() =>
      expect(api.setNoteLabel).toHaveBeenCalledWith(
        "chat-1",
        "note-1",
        "pin",
        true,
      ),
    );
    expect(
      within(filters).getByRole("button", { name: "Pin 1" }),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    expect(
      within(message).getByRole("button", { name: "Change labels" }),
    ).toHaveFocus();
    expect(
      within(message).queryByRole("group", { name: "Message labels" }),
    ).toBeNull();
  });

  it("uses compact icon-led filters and icon-only permanent message markers", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Launch",
      accent: "ocean" as const,
      enabledLabels: [
        "todo",
        "decision",
        "open-question",
        "risk",
        "milestone",
      ] as const,
      createdAt: 100,
      updatedAt: 200,
    };
    const note = {
      id: "note-1",
      chatId: "chat-1",
      body: "Prepare rollout",
      createdAt: 200,
      labels: [
        "pin",
        "attention",
        "todo",
        "decision",
        "open-question",
      ] as const,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Launch" }),
    );

    const filters = screen.getByRole("navigation", { name: "History filters" });
    const filesFilter = within(filters).getByRole("button", {
      name: "Files 0",
    });
    const attentionFilter = within(filters).getByRole("button", {
      name: "Attention 1",
    });
    const questionFilter = within(filters).getByRole("button", {
      name: "Question 1",
    });
    const decisionFilter = within(filters).getByRole("button", {
      name: "Decision 1",
    });
    const milestoneFilter = within(filters).getByRole("button", {
      name: "Milestone 0",
    });

    expect(
      filesFilter.querySelector(".history-filter-icon svg"),
    ).not.toBeNull();
    expect(attentionFilter).toHaveTextContent("Alert");
    expect(decisionFilter).toHaveTextContent("Decision");
    expect(questionFilter).toHaveTextContent("Question");
    expect(questionFilter).not.toHaveTextContent("Open question");
    expect(milestoneFilter).toHaveTextContent("Milestone");
    for (const filter of within(filters).getAllByRole("button")) {
      expect(filter.querySelector(".history-filter-count")).not.toBeNull();
    }

    const message = screen.getByText("Prepare rollout").closest("li")!;
    const pin = message.querySelector<HTMLElement>(
      '.message-label[data-label="pin"]',
    )!;
    const attention = message.querySelector<HTMLElement>(
      '.message-label[data-label="attention"]',
    )!;
    expect(pin).toHaveAccessibleName("Pin");
    expect(attention).toHaveAccessibleName("Attention");
    expect(pin).not.toHaveTextContent("Pin");
    expect(attention).not.toHaveTextContent("Attention");
    expect(pin.querySelector("svg")).not.toBeNull();
    expect(attention.textContent).toBe("");
    expect(attention.querySelector(".attention-dot--today")).not.toBeNull();

    expect(
      within(message).getByRole("button", {
        name: "Change task status, To do",
      }),
    ).toBeVisible();
    for (const label of ["decision", "open-question"]) {
      expect(
        message.querySelector(
          `.message-label[data-label="${label}"] .label-glyph svg`,
        ),
      ).not.toBeNull();
    }
  });

  it("collapses long rendered messages while keeping visible links keyboard-accessible", async () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollHeight",
    );
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("message-body") ? 300 : 0;
      },
    });
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    const rect = (top: number, height: number) =>
      ({
        x: 0,
        y: top,
        top,
        bottom: top + height,
        left: 0,
        right: 100,
        width: 100,
        height,
        toJSON: () => ({}),
      }) as DOMRect;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.textContent === "Visible reference") return rect(40, 20);
        if (
          this.textContent === "Clipped reference" ||
          this.getAttribute("aria-label") === "Clipped task"
        )
          return rect(240, 20);
        return originalRect.call(this);
      });
    try {
      const user = userEvent.setup();
      const chat = {
        id: "chat-1",
        title: "Research",
        accent: "ocean" as const,
        enabledLabels: ["todo"] as "todo"[],
        collapseLongMessages: true,
        manualAlert: false,
        createdAt: 100,
        updatedAt: 200,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({
          ...chat,
          notes: [
            {
              id: "note-1",
              chatId: "chat-1",
              body: "[Visible reference](https://example.com/visible)\n\nFirst paragraph\n\n[Clipped reference](https://example.com/clipped)\n\n- [ ] Clipped task",
              createdAt: 200,
              labels: [],
            },
          ],
        }),
      });
      render(<App api={api} />);

      await user.click(
        await screen.findByRole("button", { name: "Open Research" }),
      );
      const showMore = await screen.findByRole("button", {
        name: "Show more",
      });
      const visibleLink = screen.getByRole("link", {
        name: "Visible reference",
      });
      const clippedLink = screen.getByRole("link", {
        name: "Clipped reference",
      });
      expect(showMore).toHaveAttribute("aria-expanded", "false");
      expect(showMore).toHaveAttribute("aria-controls");
      expect(clippedLink.closest(".message-body-viewport")).toHaveClass(
        "message-body-viewport--collapsed",
      );
      expect(visibleLink).not.toHaveAttribute("tabindex");
      const clippedTask = screen.getByRole("checkbox", {
        name: "Clipped task",
      });
      expect(clippedTask).toHaveAttribute("tabindex", "-1");
      expect(clippedLink).toHaveAttribute("tabindex", "-1");
      expect(clippedLink).not.toHaveAttribute("aria-disabled");

      showMore.focus();
      await user.keyboard("{Enter}");
      const showLess = screen.getByRole("button", { name: "Show less" });
      expect(showLess).toHaveAttribute("aria-expanded", "true");
      expect(clippedLink.closest(".message-body-viewport")).not.toHaveClass(
        "message-body-viewport--collapsed",
      );
      expect(visibleLink).not.toHaveAttribute("tabindex");
      expect(clippedTask).not.toHaveAttribute("tabindex");
      expect(clippedLink).not.toHaveAttribute("tabindex");

      await chooseMessageAction(user, "Edit message");
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    } finally {
      rectSpy.mockRestore();
      if (originalScrollHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollHeight",
          originalScrollHeight,
        );
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      }
    }
  });

  it("does not add a disclosure at the collapsed-height threshold", async () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollHeight",
    );
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("message-body") ? 192 : 0;
      },
    });
    try {
      const user = userEvent.setup();
      const chat = {
        id: "chat-1",
        title: "Research",
        accent: "ocean" as const,
        enabledLabels: ["todo"] as "todo"[],
        collapseLongMessages: true,
        manualAlert: false,
        createdAt: 100,
        updatedAt: 200,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({
          ...chat,
          notes: [
            {
              id: "note-1",
              chatId: "chat-1",
              body: "A message at the threshold",
              createdAt: 200,
              labels: [],
            },
          ],
        }),
      });
      render(<App api={api} />);

      await user.click(
        await screen.findByRole("button", { name: "Open Research" }),
      );
      expect(
        screen.queryByRole("button", { name: /Show (more|less)/ }),
      ).not.toBeInTheDocument();
    } finally {
      if (originalScrollHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollHeight",
          originalScrollHeight,
        );
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      }
    }
  });

  it("remeasures message length when observed layout changes", async () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollHeight",
    );
    const originalResizeObserver = globalThis.ResizeObserver;
    let messageHeight = 192;
    const resizeObservers: Array<{
      callback: ResizeObserverCallback;
      observer: ResizeObserver;
    }> = [];
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeObservers.push({
          callback,
          observer: this as unknown as ResizeObserver,
        });
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver =
      TestResizeObserver as unknown as typeof ResizeObserver;
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("message-body") ? messageHeight : 0;
      },
    });
    try {
      const user = userEvent.setup();
      const chat = {
        id: "chat-1",
        title: "Research",
        accent: "ocean" as const,
        enabledLabels: ["todo"] as "todo"[],
        collapseLongMessages: true,
        manualAlert: false,
        createdAt: 100,
        updatedAt: 200,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({
          ...chat,
          notes: [
            {
              id: "note-1",
              chatId: "chat-1",
              body: "Responsive message",
              createdAt: 200,
              labels: [],
            },
          ],
        }),
      });
      render(<App api={api} />);

      await user.click(
        await screen.findByRole("button", { name: "Open Research" }),
      );
      expect(
        screen.queryByRole("button", { name: "Show more" }),
      ).not.toBeInTheDocument();

      messageHeight = 300;
      act(() => {
        for (const { callback, observer } of resizeObservers) {
          callback([], observer);
        }
      });
      expect(
        await screen.findByRole("button", { name: "Show more" }),
      ).toHaveAttribute("aria-expanded", "false");
    } finally {
      if (originalResizeObserver) {
        globalThis.ResizeObserver = originalResizeObserver;
      } else {
        Reflect.deleteProperty(globalThis, "ResizeObserver");
      }
      if (originalScrollHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollHeight",
          originalScrollHeight,
        );
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      }
    }
  });

  it("starts long messages expanded when the project default is disabled", async () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollHeight",
    );
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("message-body") ? 300 : 0;
      },
    });
    try {
      const user = userEvent.setup();
      const chat = {
        id: "chat-1",
        title: "Research",
        accent: "ocean" as const,
        enabledLabels: ["todo"] as "todo"[],
        collapseLongMessages: false,
        createdAt: 100,
        updatedAt: 200,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({
          ...chat,
          notes: [
            {
              id: "note-1",
              chatId: "chat-1",
              body: "A long message",
              createdAt: 200,
              labels: [],
            },
          ],
        }),
      });
      render(<App api={api} />);

      await user.click(
        await screen.findByRole("button", { name: "Open Research" }),
      );
      const showLess = await screen.findByRole("button", {
        name: "Show less",
      });
      expect(showLess).toHaveAttribute("aria-expanded", "true");
      await user.click(showLess);
      expect(screen.getByRole("button", { name: "Show more" })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    } finally {
      if (originalScrollHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollHeight",
          originalScrollHeight,
        );
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      }
    }
  });

  it("keeps each long-message disclosure independent across parent rerenders", async () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollHeight",
    );
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("message-body") ? 300 : 0;
      },
    });
    try {
      const user = userEvent.setup();
      const chat = {
        id: "chat-1",
        title: "Research",
        accent: "ocean" as const,
        enabledLabels: ["todo"] as "todo"[],
        collapseLongMessages: true,
        manualAlert: false,
        createdAt: 100,
        updatedAt: 200,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({
          ...chat,
          notes: [
            {
              id: "note-1",
              chatId: "chat-1",
              body: "First long message",
              createdAt: 200,
              labels: [],
            },
            {
              id: "note-2",
              chatId: "chat-1",
              body: "Second long message",
              createdAt: 201,
              labels: [],
            },
          ],
        }),
      });
      const rendered = render(<App api={api} />);

      await user.click(
        await screen.findByRole("button", { name: "Open Research" }),
      );
      const firstMessage = screen
        .getByText("First long message")
        .closest("li")!;
      const secondMessage = screen
        .getByText("Second long message")
        .closest("li")!;
      await user.click(
        within(firstMessage).getByRole("button", { name: "Show more" }),
      );
      expect(
        within(firstMessage).getByRole("button", { name: "Show less" }),
      ).toHaveAttribute("aria-expanded", "true");
      expect(
        within(secondMessage).getByRole("button", { name: "Show more" }),
      ).toHaveAttribute("aria-expanded", "false");

      rendered.rerender(<App api={api} />);
      expect(
        within(firstMessage).getByRole("button", { name: "Show less" }),
      ).toBeInTheDocument();
      expect(
        within(secondMessage).getByRole("button", { name: "Show more" }),
      ).toBeInTheDocument();
    } finally {
      if (originalScrollHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollHeight",
          originalScrollHeight,
        );
      } else {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      }
    }
  });

  it("keeps the previous label state and reports a recoverable mutation error", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Launch",
      accent: "ocean" as const,
      enabledLabels: ["todo"] as "todo"[],
      createdAt: 100,
      updatedAt: 200,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "Prepare rollout",
            createdAt: 200,
            labels: [],
          },
        ],
      }),
      setNoteLabel: vi.fn().mockRejectedValue(new Error("Database busy")),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Launch" }),
    );
    const message = screen.getByText("Prepare rollout").closest("li")!;
    await user.click(
      within(message).getByRole("button", { name: "Change labels" }),
    );
    await user.click(within(message).getByRole("checkbox", { name: "Pin" }));

    expect(await within(message).findByRole("alert")).toHaveTextContent(
      "Database busy",
    );
    expect(
      within(message).getByRole("checkbox", { name: "Pin" }),
    ).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Pin 0" })).toBeVisible();
  });

  it("deletes the active project through its rail shortcut", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      deleteChat: vi.fn().mockResolvedValue(undefined),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Delivery" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete Delivery" }));

    expect(api.deleteChat).toHaveBeenCalledWith("chat-1");
    expect(
      screen.queryByRole("button", { name: "Open Delivery" }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Create your first project" }),
    ).toBeVisible();
  });

  it("keeps the inline project editor open for cancelled and failed rail deletes", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      deleteChat: vi.fn().mockRejectedValue(new Error("Delete failed")),
    });
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    confirm.mockClear();
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Delivery" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete Delivery" }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(api.deleteChat).not.toHaveBeenCalled();
    expect(screen.getByRole("main", { name: "Edit project" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Delete Delivery" }));

    expect(api.deleteChat).toHaveBeenCalledWith("chat-1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Delete failed");
    expect(screen.getByRole("main", { name: "Edit project" })).toBeVisible();
  });

  it("keeps a failed draft, then saves multiline text with Cmd/Ctrl+Enter", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const appendNote = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce({
        id: "note-1",
        chatId: "chat-1",
        body: "**Decision** recorded\n<img src=x>",
        sender: "Maya Chen",
        createdAt: 2,
        labels: [],
      });
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      appendNote,
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.click(
      screen.getByRole("button", {
        name: "Show sender options. Current sender: You",
      }),
    );
    const sender = screen.getByRole("textbox", { name: "Sender name" });
    await user.type(sender, "Maya Chen");
    const composer = await screen.findByLabelText("Add a note");
    await user.type(composer, "**Decision** recorded{enter}<img src=x>");
    await user.click(screen.getByRole("button", { name: "Expand composer" }));
    await user.keyboard("{Control>}{Enter}{/Control}");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your note is still here",
    );
    expect(
      screen.getByRole("button", { name: "Collapse composer" }),
    ).toBeVisible();
    expect(composer).toHaveValue("**Decision** recorded\n<img src=x>");
    expect(sender).toHaveValue("Maya Chen");
    expect(appendNote).toHaveBeenLastCalledWith("chat-1", {
      body: "**Decision** recorded\n<img src=x>",
      sender: "Maya Chen",
    });
    expect(document.querySelector(".composer")).toHaveAttribute(
      "data-send-feedback",
    );
    expect(document.querySelector(".message-row--arriving")).toBeNull();

    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(await screen.findByText("Decision")).toBeVisible();
    expect(screen.getByText("Decision").tagName).toBe("STRONG");
    expect(document.querySelector(".history img")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Expand composer" }),
    ).toBeVisible();
    expect(composer).toHaveValue("");
    expect(sender).toHaveValue("Maya Chen");
    expect(document.querySelector('[data-note-id="note-1"]')).toHaveClass(
      "message-row--arriving",
    );
  });

  it.each(["Save", "Control", "Meta"])(
    "glows when an edited message is submitted with %s without replaying its entrance",
    async (trigger) => {
      const user = userEvent.setup();
      const chat = {
        id: "chat-1",
        title: "Delivery",
        accent: "ocean" as const,
        createdAt: 1,
        updatedAt: 2,
      };
      const note = {
        id: "note-1",
        chatId: chat.id,
        body: "Original message",
        createdAt: new Date("2026-03-12T11:15:24.765").getTime(),
        labels: [],
      };
      const saved = deferred<typeof note>();
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
        updateNote: vi.fn().mockReturnValue(saved.promise),
      });
      render(<App api={api} />);
      await user.click(
        await screen.findByRole("button", { name: "Open Delivery" }),
      );
      await chooseMessageAction(user, "Edit message");
      const editor = screen.getByRole("textbox", { name: "Edit message" });
      await user.clear(editor);
      await user.type(editor, "Revised message");
      if (trigger === "Save") {
        await user.click(
          screen.getByRole("button", { name: "Choose timestamp" }),
        );
        fireEvent.change(screen.getByLabelText("Message time"), {
          target: { value: "14:23" },
        });
        await user.click(screen.getByRole("button", { name: "Apply" }));
        await user.click(
          screen.getByRole("button", { name: "Clear timestamp" }),
        );
      }
      expect(document.querySelector(".composer")).not.toHaveAttribute(
        "data-send-feedback",
      );
      if (trigger === "Save")
        await user.click(screen.getByRole("button", { name: "Save" }));
      else await user.keyboard(`{${trigger}>}{Enter}{/${trigger}}`);
      expect(api.updateNote).toHaveBeenCalledOnce();
      expect(api.updateNote).toHaveBeenCalledWith(
        chat.id,
        note.id,
        expect.objectContaining({ createdAt: note.createdAt }),
      );
      expect(document.querySelector(".composer")).toHaveAttribute(
        "data-send-feedback",
      );
      expect(editor).toHaveValue("Revised message");
      await act(async () =>
        saved.resolve({ ...note, body: "Revised message" }),
      );
      expect(
        await screen.findByText("Revised message", {
          selector: ".message-bubble p",
        }),
      ).toBeVisible();
      expect(document.querySelector(".composer")).toHaveAttribute(
        "data-send-feedback",
      );
      expect(document.querySelector(".message-row--arriving")).toBeNull();
    },
  );

  it("resizes the composer for multiline drafts and edit-prefilled messages", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 2,
    };
    const note = {
      id: "note-1",
      chatId: "chat-1",
      body: "First line\nSecond line\nThird line\nFourth line",
      createdAt: 2,
    };
    let simulatedScrollHeight: number | undefined;
    const scrollHeight = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "scrollHeight",
    );
    Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", {
      configurable: true,
      get() {
        return (
          simulatedScrollHeight ?? 48 + (this.value.split("\n").length - 1) * 24
        );
      },
    });

    try {
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
      });
      render(<App api={api} />);

      await user.click(
        await screen.findByRole("button", { name: "Open Delivery" }),
      );
      const composer = screen.getByLabelText("Add a note");
      expect(composer).toHaveStyle({ height: "48px" });

      await user.type(composer, "One{enter}Two{enter}Three");
      expect(composer).toHaveStyle({ height: "96px" });
      (composer as HTMLTextAreaElement).setSelectionRange(2, 5);
      await user.click(screen.getByRole("button", { name: "Expand composer" }));
      expect(composer).toHaveFocus();
      expect(composer).toHaveStyle({ height: "312px" });
      expect(composer).toMatchObject({ selectionStart: 2, selectionEnd: 5 });
      await user.click(
        screen.getByRole("button", { name: "Collapse composer" }),
      );
      expect(composer).toHaveStyle({ height: "96px" });

      await user.clear(composer);
      expect(composer).toHaveStyle({ height: "48px" });

      await user.type(
        composer,
        "One{enter}Two{enter}Three{enter}Four{enter}Five{enter}Six{enter}Seven{enter}Eight",
      );
      expect(composer).toHaveStyle({
        height: "216px",
        overflowY: "hidden",
      });

      await user.type(composer, "{enter}Nine");
      expect(composer).toHaveStyle({ height: "216px", overflowY: "auto" });

      simulatedScrollHeight = 72;
      window.dispatchEvent(new Event("resize"));
      expect(composer).toHaveStyle({ height: "72px", overflowY: "hidden" });
      simulatedScrollHeight = undefined;
      await user.clear(composer);

      const noteItem = screen.getByRole("article").closest("li")!;
      await chooseMessageAction(user, "Edit message", noteItem);
      expect(screen.getByRole("textbox", { name: "Edit message" })).toHaveStyle(
        { height: "120px" },
      );

      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.getByLabelText("Add a note")).toHaveStyle({
        height: "48px",
      });
    } finally {
      if (scrollHeight) {
        Object.defineProperty(
          HTMLTextAreaElement.prototype,
          "scrollHeight",
          scrollHeight,
        );
      }
    }
  });

  it("opens a compact Markdown strip and formats the selected draft text", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const toggle = screen.getByRole("button", {
      name: "Show Markdown assistance",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("group", { name: "Markdown assistance" }),
    ).not.toBeInTheDocument();

    await user.click(toggle);
    const tools = screen.getByRole("group", {
      name: "Markdown assistance",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAccessibleName("Hide Markdown assistance");
    expect(
      within(tools).getByRole("button", { name: /Inline code/ }),
    ).toBeVisible();
    expect(
      within(tools).getByRole("button", { name: "Code block" }),
    ).toBeVisible();

    const bold = within(tools).getByRole("button", { name: /Bold/ });
    expect(bold).toHaveAttribute("aria-keyshortcuts", "Meta+B Control+B");
    fireEvent.focus(bold);
    expect(within(tools).getByText("**text**")).toBeVisible();
    expect(within(tools).getByText("⌘B / Ctrl+B")).toBeVisible();

    const composer = screen.getByLabelText<HTMLTextAreaElement>("Add a note");
    await user.type(composer, "Make this important");
    composer.setSelectionRange(10, 19);
    await user.click(bold);

    expect(composer).toHaveValue("Make this **important**");
    expect(composer).toHaveFocus();
    expect(composer).toHaveProperty("selectionStart", 12);
    expect(composer).toHaveProperty("selectionEnd", 21);

    fireEvent.focus(bold);
    fireEvent.keyDown(bold, { key: "Escape" });
    expect(
      screen.queryByRole("group", { name: "Markdown assistance" }),
    ).not.toBeInTheDocument();
    expect(composer).toHaveFocus();
  });

  it("uses the compact composer disclosure to keep posting as one sender until You is selected", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const appendNote = vi.fn(
      async (
        _chatId: string,
        input: { body: string; sender?: string | null },
      ) => ({
        id: `note-${input.body}`,
        chatId: "chat-1",
        body: input.body,
        sender: input.sender ?? null,
        createdAt: 2,
        labels: [],
      }),
    );
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      appendNote,
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const toggle = screen.getByRole("button", {
      name: "Show sender options. Current sender: You",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);

    const senderGroup = screen.getByRole("group", { name: "Message sender" });
    const you = within(senderGroup).getByRole("button", { name: "You" });
    const sender = within(senderGroup).getByRole("textbox", {
      name: "Sender name",
    });
    expect(you).toHaveAttribute("aria-pressed", "true");
    expect(sender).toHaveAttribute("maxlength", "80");

    await user.type(sender, "Maya Chen");
    expect(you).toHaveAttribute("aria-pressed", "false");
    expect(toggle).toHaveClass("composer-icon-button--active");
    expect(toggle).toHaveAccessibleName(
      "Hide sender options. Current sender: Maya Chen",
    );
    await user.click(toggle);
    expect(
      screen.queryByRole("group", { name: "Message sender" }),
    ).not.toBeInTheDocument();
    expect(toggle).toHaveAccessibleName(
      "Show sender options. Current sender: Maya Chen",
    );
    await user.type(screen.getByLabelText("Add a note"), "First update");
    await user.click(screen.getByRole("button", { name: "Add note" }));
    expect(appendNote).toHaveBeenLastCalledWith("chat-1", {
      body: "First update",
      sender: "Maya Chen",
    });
    await user.click(toggle);
    const persistedSender = screen.getByRole("textbox", {
      name: "Sender name",
    });
    expect(persistedSender).toHaveValue("Maya Chen");

    await user.type(screen.getByLabelText("Add a note"), "Second update");
    await user.click(screen.getByRole("button", { name: "Add note" }));
    expect(appendNote).toHaveBeenLastCalledWith("chat-1", {
      body: "Second update",
      sender: "Maya Chen",
    });

    await user.click(screen.getByRole("button", { name: "You" }));
    expect(persistedSender).toHaveValue("");
    await user.type(screen.getByLabelText("Add a note"), "My update");
    await user.click(screen.getByRole("button", { name: "Add note" }));
    expect(appendNote).toHaveBeenLastCalledWith("chat-1", {
      body: "My update",
    });
  });

  it("applies familiar Markdown shortcuts while the strip is closed", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const composer = screen.getByLabelText<HTMLTextAreaElement>("Add a note");
    await user.type(composer, "important");
    composer.setSelectionRange(0, 9);

    expect(fireEvent.keyDown(composer, { key: "b", ctrlKey: true })).toBe(
      false,
    );
    expect(composer).toHaveValue("**important**");
    expect(composer).toHaveProperty("selectionStart", 2);
    expect(composer).toHaveProperty("selectionEnd", 11);
    expect(
      screen.queryByRole("group", { name: "Markdown assistance" }),
    ).not.toBeInTheDocument();

    fireEvent.keyDown(composer, {
      key: "i",
      ctrlKey: true,
      repeat: true,
    });
    expect(composer).toHaveValue("**important**");
  });

  it("closes Markdown assistance with Escape from its disclosure", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const composer = screen.getByLabelText<HTMLTextAreaElement>("Add a note");
    await user.type(composer, "important");
    composer.setSelectionRange(0, 9);
    const toggle = screen.getByRole("button", {
      name: "Show Markdown assistance",
    });
    await user.click(toggle);
    fireEvent.focus(toggle);
    composer.setSelectionRange(0, 0);
    fireEvent.keyDown(toggle, { key: "Escape" });

    expect(
      screen.queryByRole("group", { name: "Markdown assistance" }),
    ).not.toBeInTheDocument();
    expect(composer).toHaveFocus();
    fireEvent.keyDown(composer, { key: "b", ctrlKey: true });
    expect(composer).toHaveValue("**important**");
  });

  it("preserves the draft and explains formatting that exceeds the limit", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const note = {
      id: "note-1",
      chatId: "chat-1",
      body: "Existing note",
      createdAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const composer = screen.getByLabelText<HTMLTextAreaElement>("Add a note");
    const draftAtLimit = "a".repeat(9_999);
    fireEvent.change(composer, { target: { value: draftAtLimit } });
    composer.setSelectionRange(0, 1);

    await user.click(
      screen.getByRole("button", { name: "Show Markdown assistance" }),
    );
    await user.click(screen.getByRole("button", { name: /Bold/ }));

    expect(composer).toHaveValue(draftAtLimit);
    expect(composer).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This formatting would exceed the 10,000-character message limit.",
    );

    await chooseMessageAction(user, "Edit message");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends a new message with an optional composer timestamp", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const createdAt = new Date(Date.now()).setHours(10, 15, 0, 0);
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      appendNote: vi.fn().mockResolvedValue({
        id: "note-1",
        chatId: "chat-1",
        body: "Backfilled message",
        createdAt,
      }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.type(screen.getByLabelText("Add a note"), "Backfilled message");
    await user.click(screen.getByRole("button", { name: "Choose timestamp" }));
    const dialog = screen.getByRole("dialog", { name: "Choose timestamp" });
    const today = dialog.querySelector('[aria-current="date"]')!;
    expect(today).toHaveFocus();
    await user.keyboard("{ArrowRight}{Enter}{Escape}");
    expect(
      screen.getByRole("button", { name: "Choose timestamp" }),
    ).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Choose timestamp" }));
    fireEvent.change(screen.getByLabelText("Message time"), {
      target: { value: "10:15" },
    });
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(
      screen.getByRole("button", { name: "Clear timestamp" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add note" }));

    expect(api.appendNote).toHaveBeenCalledWith("chat-1", {
      body: "Backfilled message",
      createdAt,
    });
    expect(
      await within(screen.getByRole("main")).findByText("Backfilled message"),
    ).toBeVisible();
    expect(screen.getByLabelText("Add a note")).toHaveValue("");
  });

  it("sends selected files with caption text and can remove a pending attachment", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 1,
    };
    const uploaded = new File(["deck"], "roadmap.pptx", {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });
    const removed = new File(["draft"], "draft.pdf", {
      type: "application/pdf",
    });
    const appendNote = vi.fn().mockResolvedValue({
      id: "note-1",
      chatId: "chat-1",
      body: "Deck context",
      createdAt: 2,
      attachments: [
        {
          id: "attachment-1",
          noteId: "note-1",
          filename: "roadmap.pptx",
          mediaType:
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          byteSize: 4,
          createdAt: 2,
        },
      ],
    });
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      appendNote,
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.upload(screen.getByLabelText("Attach files"), [
      uploaded,
      removed,
    ]);
    expect(screen.getByText("roadmap.pptx")).toBeVisible();
    expect(screen.getByText("draft.pdf")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Remove draft.pdf" }));
    await user.type(screen.getByLabelText("Add a note"), "Deck context");
    await user.click(screen.getByRole("button", { name: "Add note" }));

    expect(appendNote).toHaveBeenCalledWith("chat-1", {
      body: "Deck context",
      files: [uploaded],
    });
    expect(await screen.findByText("roadmap.pptx")).toBeVisible();
    expect(screen.queryByText("draft.pdf")).not.toBeInTheDocument();
  });

  it("opens settings as a rail mode and exports from the main workspace", async ({
    onTestFinished,
  }) => {
    const user = userEvent.setup();
    const api = createApi({
      exportDatabase: vi.fn().mockResolvedValue(
        new Blob(["SQLite format 3"], {
          type: "application/vnd.on-track.backup+sqlite",
        }),
      ),
    });
    const createObjectURL = vi.fn(() => "blob:threadstr-export");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = createObjectURL;
        static revokeObjectURL = revokeObjectURL;
      },
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toMatch(
          /^threadstr-\d{4}-\d{2}-\d{2}\.on-track-backup$/,
        );
      });
    onTestFinished(() => {
      click.mockRestore();
      vi.unstubAllGlobals();
    });
    render(<App api={api} />);

    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Backups/ }));
    expect(
      screen.getByRole("navigation", { name: "Settings sections" }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Backup settings" }),
    ).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    expect(screen.getByLabelText("Choose threadstr backup")).toHaveAttribute(
      "accept",
      ".on-track-backup,application/vnd.on-track.backup+sqlite",
    );
    expect(
      screen.getByText(/Backups are plaintext and readable/),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Export all" }));

    await waitFor(() => expect(api.exportDatabase).toHaveBeenCalled());
    expect(createObjectURL).toHaveBeenCalled();
  });

  it("switches and persists appearance themes from preview radio cards", async () => {
    const user = userEvent.setup();
    const themeColor = document.createElement("meta");
    themeColor.name = "theme-color";
    document.head.append(themeColor);
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
    const view = render(<App api={createApi()} />);

    try {
      await user.click(screen.getByRole("button", { name: /Settings/ }));
      await user.click(screen.getByRole("button", { name: /Backups/ }));
      expect(
        screen.getByRole("heading", { name: "Backup settings" }),
      ).toBeVisible();

      await user.click(screen.getByRole("button", { name: /Appearance/ }));
      expect(screen.getByRole("heading", { name: "Appearance" })).toBeVisible();
      expect(screen.getByRole("radio", { name: /Light/ })).toBeChecked();
      expect(screen.getAllByTestId("theme-preview")).toHaveLength(3);

      await user.click(screen.getByRole("radio", { name: /Neutral/ }));
      expect(document.documentElement).toHaveAttribute("data-theme", "neutral");
      expect(document.documentElement.style.colorScheme).toBe("dark");
      expect(themeColor).toHaveAttribute("content", "#30343a");
      expect(localStorage.getItem("on-track-theme")).toBeNull();
      expect(screen.getByText("Selected", { selector: "small" })).toBeVisible();

      await user.click(screen.getByRole("button", { name: /Backups/ }));
      expect(
        screen.getByRole("heading", { name: "Backup settings" }),
      ).toBeVisible();
    } finally {
      view.unmount();
      themeColor.remove();
      localStorage.clear();
      delete document.documentElement.dataset.theme;
      document.documentElement.style.colorScheme = "";
    }
  });

  it("restores a stored theme and falls back from invalid appearance values", () => {
    const themeColor = document.createElement("meta");
    themeColor.name = "theme-color";
    document.head.append(themeColor);
    localStorage.setItem("on-track-theme", "dark");
    const darkView = render(<App api={createApi()} />);

    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    darkView.unmount();

    localStorage.setItem("on-track-theme", "unsupported-theme");
    const fallbackView = render(<App api={createApi()} />);
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(document.documentElement.style.colorScheme).toBe("light");

    fallbackView.unmount();
    themeColor.remove();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
  });

  it("returns from settings to projects without losing the active project", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Backups/ }));
    expect(
      screen.getByRole("heading", { name: "Backup settings" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Back to projects" }));

    expect(screen.getByRole("heading", { name: "Delivery" })).toBeVisible();
  });

  it("shows settings export and import errors in the settings workspace", async () => {
    const user = userEvent.setup();
    const api = createApi({
      exportDatabase: vi.fn().mockRejectedValue(new Error("Export failed")),
      importDatabase: vi.fn().mockRejectedValue(new Error("Import failed")),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);

    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Backups/ }));
    await user.click(screen.getByRole("button", { name: "Export all" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Export failed");

    await user.upload(
      screen.getByLabelText("Choose threadstr backup"),
      new File(["bad"], "bad.on-track-backup", {
        type: "application/vnd.on-track.backup+sqlite",
      }),
    );
    await user.click(
      await screen.findByRole("radio", { name: "Replace whole DB" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Replace with selected (1)" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Import failed");
    expect(
      screen.getByRole("heading", { name: "Backup settings" }),
    ).toBeVisible();
  });

  it("does not import a selected database when replacement is cancelled", async () => {
    const user = userEvent.setup();
    const api = createApi({ importDatabase: vi.fn() });
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<App api={api} />);

    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Backups/ }));
    await user.upload(
      screen.getByLabelText("Choose threadstr backup"),
      new File(["SQLite format 3"], "backup.on-track-backup", {
        type: "application/vnd.on-track.backup+sqlite",
      }),
    );
    await user.click(
      await screen.findByRole("radio", { name: "Replace whole DB" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Replace with selected (1)" }),
    );

    expect(api.importDatabase).not.toHaveBeenCalled();
  });

  it("imports a selected database after confirmation and refreshes the project list", async () => {
    const user = userEvent.setup();
    const api = createApi({
      listChats: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: "restored",
            title: "Restored",
            accent: "ocean",
            createdAt: 1,
            updatedAt: 1,
          },
        ]),
      importDatabase: vi
        .fn()
        .mockResolvedValue({ importedCount: 1, renames: [] }),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);

    await user.click(screen.getByRole("button", { name: /Settings/ }));
    await user.click(screen.getByRole("button", { name: /Backups/ }));
    await user.upload(
      screen.getByLabelText("Choose threadstr backup"),
      new File(["SQLite format 3"], "backup.on-track-backup", {
        type: "application/vnd.on-track.backup+sqlite",
      }),
    );
    await user.click(
      await screen.findByRole("radio", { name: "Replace whole DB" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Replace with selected (1)" }),
    );

    await waitFor(() => expect(api.importDatabase).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Back to projects" }),
      ).toBeEnabled(),
    );
    await user.click(screen.getByRole("button", { name: "Back to projects" }));
    expect(
      await screen.findByRole("button", { name: "Open Restored" }),
    ).toBeVisible();
  });

  it("groups messages into right-aligned chat bubbles with one date per day", async () => {
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 90_000_000,
    };
    const firstDay = new Date("2026-09-01T09:00:00").getTime();
    const secondSameDay = new Date("2026-09-01T11:00:00").getTime();
    const nextDay = new Date("2026-09-02T09:00:00").getTime();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "First",
            createdAt: firstDay,
          },
          {
            id: "note-2",
            chatId: "chat-1",
            body: "Second",
            createdAt: secondSameDay,
          },
          {
            id: "note-3",
            chatId: "chat-1",
            body: "Third",
            createdAt: nextDay,
          },
        ],
      }),
    });
    render(<App api={api} />);

    await userEvent.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );

    const separators = screen.getAllByText(/September/);
    expect(separators).toHaveLength(2);
    expect(
      within(
        document.querySelector<HTMLElement>(".message-groups")!,
      ).getAllByRole("listitem"),
    ).toHaveLength(3);
    expect(document.querySelectorAll(".message-row--own")).toHaveLength(3);
    expect(document.querySelectorAll(".message-time")).toHaveLength(3);
  });

  it("renders participant messages on the left with stable colored names and the standard message functions", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      enabledLabels: ["todo"] as ["todo"],
      createdAt: 1,
      updatedAt: 3,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-own",
            chatId: "chat-1",
            body: "My update",
            sender: null,
            createdAt: 1,
            labels: [],
          },
          {
            id: "note-maya-one",
            chatId: "chat-1",
            body: "Participant update",
            sender: "Maya Chen",
            createdAt: 2,
            labels: ["todo"],
          },
          {
            id: "note-maya-two",
            chatId: "chat-1",
            body: "Another participant update",
            sender: "Maya Chen",
            createdAt: 3,
            labels: [],
          },
        ],
      }),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const participant = screen.getByText("Participant update").closest("li")!;
    expect(participant).toHaveClass("message-row--participant");
    expect(participant).not.toHaveClass("message-row--own");
    expect(
      within(participant).getByText("Maya Chen", {
        selector: ".message-sender",
      }),
    ).toBeVisible();
    expect(
      within(participant).getByRole("button", { name: "Change labels" }),
    ).toBeVisible();
    await user.click(
      within(participant).getByRole("button", { name: "More message actions" }),
    );
    for (const name of ["Copy message", "Edit message", "Delete message"]) {
      expect(within(participant).getByRole("menuitem", { name })).toBeVisible();
    }
    expect(document.querySelector(".message-avatar")).toBeNull();

    const mayaNames = screen.getAllByText("Maya Chen", {
      selector: ".message-sender",
    });
    expect(mayaNames).toHaveLength(2);
    expect(mayaNames[0]).toHaveAttribute(
      "data-sender-color",
      mayaNames[1]?.getAttribute("data-sender-color"),
    );

    await user.click(screen.getByRole("button", { name: "Tasks, 1" }));
    fireEvent.click(
      within(screen.getByRole("toolbar", { name: "Filter tasks" })).getByRole(
        "button",
        { name: "To do" },
      ),
      { detail: 0 },
    );
    expect(screen.getByText("Participant update")).toBeVisible();
    expect(screen.queryByText("My update")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Another participant update"),
    ).not.toBeInTheDocument();
  });

  it("can edit a participant message back to You and restores the new-message sender", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 1,
      updatedAt: 2,
    };
    const note = {
      id: "note-1",
      chatId: "chat-1",
      body: "Participant update",
      sender: "Maya Chen",
      createdAt: 3_600_000,
      labels: [],
    };
    const updateNote = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce({ ...note, sender: null });
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [note] }),
      updateNote,
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.click(
      screen.getByRole("button", {
        name: "Show sender options. Current sender: You",
      }),
    );
    await user.type(
      screen.getByRole("textbox", { name: "Sender name" }),
      "Omar Haddad",
    );

    const participant = screen.getByText("Participant update").closest("li")!;
    await chooseMessageAction(user, "Edit message", participant);
    expect(screen.getByRole("textbox", { name: "Sender name" })).toHaveValue(
      "Maya Chen",
    );
    await user.click(screen.getByRole("button", { name: "You" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your note is still here",
    );
    expect(screen.getByRole("textbox", { name: "Edit message" })).toHaveValue(
      "Participant update",
    );
    expect(screen.getByRole("textbox", { name: "Sender name" })).toHaveValue(
      "",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("textbox", { name: "Sender name" })).toHaveValue(
      "Omar Haddad",
    );

    await chooseMessageAction(user, "Edit message", participant);
    await user.click(screen.getByRole("button", { name: "You" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(updateNote).toHaveBeenLastCalledWith("chat-1", "note-1", {
      body: "Participant update",
      expectedBody: "Participant update",
      expectedMetadata: {
        createdAt: 3_600_000,
        sender: "Maya Chen",
        attachmentIds: [],
      },
      sender: null,
      createdAt: 3_600_000,
      keepAttachmentIds: [],
      files: [],
    });
    expect(
      screen
        .getByText("Participant update", { selector: ".note-body p" })
        .closest("li"),
    ).toHaveClass("message-row--own");
    expect(screen.getByRole("textbox", { name: "Sender name" })).toHaveValue(
      "Omar Haddad",
    );
  });

  it("marks future messages with one divider without repeating a same-day date", async () => {
    const now = new Date("2026-09-04T12:00:00").getTime();
    const dateNow = vi.spyOn(Date, "now").mockReturnValue(now);
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: now - 10_000,
      updatedAt: now + 86_400_000,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-past",
            chatId: "chat-1",
            body: "Earlier today",
            createdAt: now - 3_600_000,
          },
          {
            id: "note-future-today",
            chatId: "chat-1",
            body: "Later today",
            createdAt: now + 3_600_000,
          },
          {
            id: "note-future-tomorrow",
            chatId: "chat-1",
            body: "Tomorrow",
            createdAt: now + 86_400_000,
          },
        ],
      }),
    });

    try {
      render(<App api={api} />);
      await userEvent.click(
        await screen.findByRole("button", { name: "Open Delivery" }),
      );

      const futureBoundary = screen.getByRole("separator", {
        name: "Future message",
      });
      const laterToday = screen.getByText("Later today");
      expect(
        futureBoundary.compareDocumentPosition(laterToday) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(futureBoundary).toHaveTextContent("Future message");
      expect(
        document.querySelectorAll(".message-footer .future-clock"),
      ).toHaveLength(2);
      expect(document.querySelectorAll(".message-date-separator")).toHaveLength(
        2,
      );
    } finally {
      dateNow.mockRestore();
    }
  });

  it.each([1_000, 30 * 86_400_000])(
    "removes the future divider only when its timestamp arrives after %i ms",
    async (delay) => {
      vi.useFakeTimers();
      const now = new Date("2026-09-04T12:00:00").getTime();
      vi.setSystemTime(now);
      const chat = {
        id: "chat-1",
        title: "Delivery",
        accent: "ocean" as const,
        createdAt: now,
        updatedAt: now + delay,
      };
      const api = createApi({
        listChats: vi.fn().mockResolvedValue([chat]),
        getChat: vi.fn().mockResolvedValue({
          ...chat,
          notes: [
            {
              id: "note-future",
              chatId: "chat-1",
              body: "Arrives shortly",
              createdAt: now + delay,
            },
          ],
        }),
      });

      try {
        render(<App api={api} />);
        await act(async () => Promise.resolve());
        fireEvent.click(screen.getByRole("button", { name: "Open Delivery" }));
        await act(async () => Promise.resolve());
        expect(
          screen.getByRole("separator", { name: "Future message" }),
        ).toBeVisible();
        const futureMessage = screen
          .getByText("Arrives shortly")
          .closest("li")!;
        fireEvent.click(
          within(futureMessage).getByRole("button", { name: "Change labels" }),
        );
        const pin = within(futureMessage).getByRole("checkbox", {
          name: "Pin",
        });
        pin.focus();
        expect(pin).toHaveFocus();

        const first = Math.min(2_147_483_647, delay - 1);
        act(() => vi.advanceTimersByTime(first));
        expect(
          screen.getByRole("separator", { name: "Future message" }),
        ).toBeVisible();
        act(() => vi.advanceTimersByTime(delay - first + 1));
        expect(
          screen.queryByRole("img", { name: "Future message" }),
        ).toBeNull();

        expect(
          screen.queryByRole("separator", { name: "Future message" }),
        ).toBeNull();
        expect(screen.getByText("Arrives shortly")).toBeVisible();
        expect(pin).toBeVisible();
        expect(pin).toHaveFocus();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("does not classify a newly added present-time message using a stale clock", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-09-04T12:00:00").getTime();
    vi.setSystemTime(now);
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: now,
      updatedAt: now,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes: [] }),
      appendNote: vi.fn().mockResolvedValue({
        id: "note-now",
        chatId: "chat-1",
        body: "Written now",
        createdAt: now + 60_000,
      }),
    });

    try {
      render(<App api={api} />);
      await act(async () => Promise.resolve());
      fireEvent.click(screen.getByRole("button", { name: "Open Delivery" }));
      await act(async () => Promise.resolve());
      act(() => vi.advanceTimersByTime(60_000));

      fireEvent.change(screen.getByLabelText("Add a note"), {
        target: { value: "Written now" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Add note" }));
      await act(async () => Promise.resolve());

      expect(
        within(screen.getByRole("main")).getByText("Written now"),
      ).toBeVisible();
      expect(
        screen.queryByRole("separator", { name: "Future message" }),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("previews a saved picture before opening its browser viewer and refreshes edited bytes", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Gallery",
      accent: "slate",
      createdAt: 1,
      updatedAt: 2,
    };
    const file = {
      id: "pic",
      filename: "proof.PNG",
      byteSize: 128,
      modifiedAt: 2,
      createdAt: 1,
      mediaType: "application/octet-stream",
      status: "available",
    };
    const note = {
      id: "note-1",
      chatId: chat.id,
      body: "",
      createdAt: 2,
      attachments: [file],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi
        .fn()
        .mockResolvedValueOnce({ ...chat, notes: [note] })
        .mockResolvedValue({
          ...chat,
          notes: [{ ...note, attachments: [{ ...file, modifiedAt: 3 }] }],
        }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Gallery" }),
    );
    const trigger = await screen.findByRole("button", {
      name: "View proof.PNG larger",
    });
    const image = trigger.querySelector("img")!;
    expect(image.getAttribute("src")).toMatch(
      /^\/api\/chats\/chat-1\/notes\/note-1\/attachments\/pic\/preview\?/,
    );
    fireEvent.load(image);
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "proof.PNG" });
    expect(within(dialog).getByRole("img")).toHaveAttribute(
      "src",
      image.getAttribute("src"),
    );
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.openAttachment).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "View proof.PNG larger" })
          .querySelector("img"),
      ).toHaveAttribute("src", expect.stringContaining("v=3-128-")),
    );
  });

  it("bounds picture reads and keeps native actions available when a mixed attachment cannot preview", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat",
      title: "Proofs",
      accent: "slate",
      createdAt: 1,
      updatedAt: 2,
    };
    const attachments = [
      "first.jpg",
      "spec.pdf",
      "second.png",
      "third.jpeg",
      "large.jpg",
      "gone.png",
    ].map((filename, i) => ({
      id: String(i),
      filename,
      byteSize: i === 4 ? 13 * 1024 * 1024 : 512,
      modifiedAt: 2,
      createdAt: 1,
      status: i === 5 ? "missing" : "available",
      actions: {
        open: i === 5 ? "unavailable" : "available",
        reveal: "available",
      },
    }));
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: chat.id,
            body: "Print these",
            createdAt: 2,
            attachments,
          },
        ],
      }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Proofs" }),
    );
    const previews = screen.getAllByRole("button", {
      name: /^View .+ larger$/,
    });
    expect(previews.map((el) => el.getAttribute("aria-label"))).toEqual([
      "View first.jpg larger",
      "View second.png larger",
      "View third.jpeg larger",
    ]);
    const images = previews.map((el) => el.querySelector("img")!);
    expect(images.filter((el) => el.hasAttribute("src"))).toHaveLength(2);
    expect(screen.getByText("Image is too large to preview.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Show gone.png in Folder" }),
    ).toBeEnabled();
    fireEvent.error(images[0]);
    expect(screen.getByText("Image preview unavailable.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open first.jpg" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Show first.jpg in Folder" }),
    ).toBeEnabled();
    expect(images[2]).toHaveAttribute("src");
    expect(api.openAttachment).not.toHaveBeenCalled();
    expect(api.revealAttachment).not.toHaveBeenCalled();
  });

  it("renders attachment cards and filters history to messages with files", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const notes = [
      {
        id: "note-1",
        chatId: "chat-1",
        body: "Plain update",
        createdAt: 1_000,
        attachments: [],
      },
      {
        id: "note-2",
        chatId: "chat-1",
        body: "Read this deck",
        createdAt: 2_000,
        attachments: [
          {
            id: "attachment-1",
            noteId: "note-2",
            filename: "roadmap.pptx",
            mediaType:
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            byteSize: 2048,
            modifiedAt: 2_000,
            createdAt: 2_000,
            status: "available" as const,
            actions: {
              open: "available" as const,
              reveal: "available" as const,
            },
          },
          {
            id: "attachment-missing",
            noteId: "note-2",
            filename: "missing.pdf",
            mediaType: "application/pdf",
            byteSize: 512,
            modifiedAt: 2_000,
            createdAt: 2_000,
            status: "missing" as const,
            actions: {
              open: "unavailable" as const,
              reveal: "available" as const,
            },
          },
          {
            id: "attachment-blocked",
            noteId: "note-2",
            filename: "installer.exe",
            mediaType: "application/octet-stream",
            byteSize: 256,
            modifiedAt: 2_000,
            createdAt: 2_000,
            status: "available" as const,
            actions: {
              open: "blocked" as const,
              reveal: "available" as const,
            },
          },
          {
            id: "attachment-unsupported",
            noteId: "note-2",
            filename: "unsupported.txt",
            mediaType: "text/plain",
            byteSize: 128,
            modifiedAt: 2_000,
            createdAt: 2_000,
            status: "available" as const,
            actions: {
              open: "unsupported" as const,
              reveal: "unsupported" as const,
            },
          },
        ],
      },
    ];
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({ ...chat, notes }),
      openAttachment: vi.fn().mockResolvedValue(undefined),
      revealAttachment: vi.fn().mockResolvedValue(undefined),
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );

    expect(screen.getByText("Plain update")).toBeVisible();
    expect(screen.getByText("roadmap.pptx")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open missing.pdf" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Show missing.pdf in Folder" }),
    ).toBeEnabled();
    expect(screen.getByText(/File is missing/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open installer.exe" }),
    ).toBeDisabled();
    expect(screen.getByText(/Opening is blocked/)).toBeVisible();
    expect(
      screen.getByText(/Native file actions are not supported/),
    ).toBeVisible();
    const attachmentMetadata = screen.getByText(/^2 KB ·/);
    expect(attachmentMetadata).not.toHaveTextContent("Modified");
    expect(attachmentMetadata).toHaveAttribute(
      "title",
      expect.stringMatching(/^Modified /),
    );
    expect(
      screen.getByRole("button", { name: "Open roadmap.pptx" }),
    ).toContainHTML("<svg");
    expect(
      screen.getByRole("button", { name: "Show roadmap.pptx in Folder" }),
    ).toContainHTML("<svg");
    expect(
      screen.getByText("roadmap.pptx").closest(".attachment-card")?.tagName,
    ).toBe("DIV");
    await user.click(screen.getByRole("button", { name: "Files 1" }));
    expect(screen.queryByText("Plain update")).not.toBeInTheDocument();
    expect(screen.getByText("Read this deck")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open roadmap.pptx" }));
    expect(api.openAttachment).toHaveBeenCalledWith(
      "chat-1",
      "note-2",
      "attachment-1",
    );
    await user.click(
      screen.getByRole("button", { name: "Show roadmap.pptx in Folder" }),
    );
    expect(api.revealAttachment).toHaveBeenCalledWith(
      "chat-1",
      "note-2",
      "attachment-1",
    );
  });

  it("shows native action progress and a recoverable card-local error", async () => {
    const user = userEvent.setup();
    const openRequest = deferred<void>();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "Deck",
            createdAt: 2_000,
            attachments: [
              {
                id: "attachment-1",
                noteId: "note-1",
                filename: "roadmap.pptx",
                mediaType: "application/octet-stream",
                byteSize: 1024,
                modifiedAt: 2_000,
                createdAt: 2_000,
                status: "available" as const,
                actions: {
                  open: "available" as const,
                  reveal: "available" as const,
                },
              },
            ],
          },
        ],
      }),
      openAttachment: vi.fn(() => openRequest.promise),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );

    await user.click(screen.getByRole("button", { name: "Open roadmap.pptx" }));
    expect(
      screen.getByRole("button", { name: "Open roadmap.pptx" }),
    ).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByRole("button", { name: "Open roadmap.pptx" }),
    ).toHaveTextContent("…");
    await act(async () =>
      openRequest.reject(new Error("Default application is busy.")),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Default application is busy.",
    );
    expect(
      screen.getByRole("button", { name: "Open roadmap.pptx" }),
    ).toBeEnabled();
  });

  it("refreshes attachment metadata on focus without clearing the draft", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const attachment = {
      id: "attachment-1",
      noteId: "note-1",
      filename: "roadmap.pptx",
      mediaType: "application/octet-stream",
      byteSize: 1024,
      modifiedAt: 2_000,
      createdAt: 2_000,
      status: "available" as const,
      actions: { open: "available" as const, reveal: "available" as const },
    };
    const getChat = vi
      .fn()
      .mockResolvedValueOnce({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "Deck",
            createdAt: 2_000,
            attachments: [attachment],
          },
        ],
      })
      .mockResolvedValueOnce({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "Deck",
            createdAt: 2_000,
            attachments: [{ ...attachment, byteSize: 3072, modifiedAt: 4_000 }],
          },
        ],
      });
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat,
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    await user.type(screen.getByLabelText("Add a note"), "Keep this draft");
    act(() => window.dispatchEvent(new Event("focus")));

    expect(await screen.findByText(/^3 KB ·/)).toBeVisible();
    expect(screen.getByLabelText("Add a note")).toHaveValue("Keep this draft");
  });

  it("does not let an older focus refresh overwrite a newer note mutation", async () => {
    const user = userEvent.setup();
    const focusRefresh = deferred<{
      id: string;
      title: string;
      accent: "ocean";
      createdAt: number;
      updatedAt: number;
      notes: never[];
    }>();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const getChat = vi
      .fn()
      .mockResolvedValueOnce({ ...chat, notes: [] })
      .mockImplementationOnce(() => focusRefresh.promise);
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat,
      appendNote: vi.fn().mockResolvedValue({
        id: "note-new",
        chatId: "chat-1",
        body: "Newer local note",
        createdAt: 3_000,
      }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );

    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(getChat).toHaveBeenCalledTimes(2));
    await user.type(screen.getByLabelText("Add a note"), "Newer local note");
    await user.click(screen.getByRole("button", { name: /Add note/ }));
    expect(
      await within(screen.getByRole("main")).findByText("Newer local note"),
    ).toBeVisible();
    await act(async () => focusRefresh.resolve({ ...chat, notes: [] }));

    expect(
      within(screen.getByRole("main")).getByText("Newer local note"),
    ).toBeVisible();
  });

  it("copies with icon feedback, edits message files from the composer, and deletes an existing message", async () => {
    const user = userEvent.setup();
    const originalTimestamp = new Date("2026-03-12T11:15:24.765").getTime();
    const revisedTimestamp = new Date("2026-03-12T12:00").getTime();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: originalTimestamp,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "Original **message**",
            createdAt: originalTimestamp,
            attachments: [
              {
                id: "attachment-keep",
                noteId: "note-1",
                filename: "keep.pdf",
                mediaType: "application/pdf",
                byteSize: 4,
                createdAt: originalTimestamp,
              },
              {
                id: "attachment-remove",
                noteId: "note-1",
                filename: "remove.pdf",
                mediaType: "application/pdf",
                byteSize: 6,
                createdAt: originalTimestamp,
              },
            ],
          },
        ],
      }),
      updateNote: vi.fn().mockResolvedValue({
        id: "note-1",
        chatId: "chat-1",
        body: "Revised **message**",
        createdAt: revisedTimestamp,
        attachments: [
          {
            id: "attachment-keep",
            noteId: "note-1",
            filename: "keep.pdf",
            mediaType: "application/pdf",
            byteSize: 4,
            createdAt: originalTimestamp,
          },
          {
            id: "attachment-new",
            noteId: "note-1",
            filename: "new.pdf",
            mediaType: "application/pdf",
            byteSize: 3,
            createdAt: revisedTimestamp,
          },
        ],
      }),
      deleteNote: vi.fn().mockResolvedValue(undefined),
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const note = await screen.findByText("Original");
    const noteItem = note.closest("li")!;
    await chooseMessageAction(user, "Copy message", noteItem);
    expect(writeText).toHaveBeenCalledWith("Original **message**");
    expect(within(noteItem).getByText("Message copied")).toBeVisible();

    await chooseMessageAction(user, "Edit message", noteItem);
    expect(screen.queryByRole("dialog", { name: "Edit message" })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(screen.queryByLabelText("Message time")).toBeNull();
    const editFiles = screen.getByLabelText("Pending files");
    expect(within(editFiles).getByText("keep.pdf")).toBeVisible();
    expect(within(editFiles).getByText("remove.pdf")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Remove remove.pdf" }));
    const newFile = new File(["new"], "new.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText("Attach files"), newFile);
    expect(screen.getByText("new.pdf")).toBeVisible();
    const editComposer = screen.getByRole("textbox", { name: "Edit message" });
    await user.clear(editComposer);
    await user.type(editComposer, "Revised **message**");
    await user.click(screen.getByRole("button", { name: "Choose timestamp" }));
    fireEvent.change(screen.getByLabelText("Message time"), {
      target: { value: "12:00" },
    });
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(api.updateNote).toHaveBeenCalledWith("chat-1", "note-1", {
      body: "Revised **message**",
      expectedBody: "Original **message**",
      expectedMetadata: {
        createdAt: originalTimestamp,
        sender: null,
        attachmentIds: ["attachment-keep", "attachment-remove"],
      },
      createdAt: revisedTimestamp,
      keepAttachmentIds: ["attachment-keep"],
      files: [newFile],
    });
    expect(await screen.findByText("Revised")).toBeVisible();

    const updatedItem = screen.getByText("Revised").closest("li")!;
    await chooseMessageAction(user, "Delete message", updatedItem);
    expect(api.deleteNote).toHaveBeenCalledWith("chat-1", "note-1");
    expect(screen.queryByText("Revised")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Add a note" })).toHaveFocus();
  });

  it("keeps composer editing active for invalid timestamps and cancelled deletes", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "Original message",
            createdAt: 2_000,
          },
        ],
      }),
      updateNote: vi.fn(),
      deleteNote: vi.fn(),
    });
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const noteItem = screen.getByText("Original message").closest("li")!;
    await chooseMessageAction(user, "Delete message", noteItem);
    expect(api.deleteNote).not.toHaveBeenCalled();

    vi.mocked(window.confirm).mockReturnValueOnce(true);
    vi.mocked(api.deleteNote).mockRejectedValueOnce(new Error("Database busy"));
    await chooseMessageAction(user, "Delete message", noteItem);
    expect(await screen.findByRole("alert")).toHaveTextContent("Database busy");
    expect(
      within(noteItem).getByRole("button", { name: "More message actions" }),
    ).toHaveFocus();

    await chooseMessageAction(user, "Edit message", noteItem);
    expect(screen.queryByLabelText("Message time")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Choose timestamp" }));
    fireEvent.change(screen.getByLabelText("Message time"), {
      target: { value: "" },
    });
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose a valid timestamp.",
    );
    await user.keyboard("{Escape}");
    expect(screen.getByRole("textbox", { name: "Edit message" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("shows an error when clipboard copying fails", async () => {
    const user = userEvent.setup();
    const chat = {
      id: "chat-1",
      title: "Delivery",
      accent: "ocean" as const,
      createdAt: 100,
      updatedAt: 2_000,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([chat]),
      getChat: vi.fn().mockResolvedValue({
        ...chat,
        notes: [
          {
            id: "note-1",
            chatId: "chat-1",
            body: "Original message",
            createdAt: 2_000,
          },
        ],
      }),
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    render(<App api={api} />);

    await user.click(
      await screen.findByRole("button", { name: "Open Delivery" }),
    );
    const noteItem = screen.getByText("Original message").closest("li")!;
    await chooseMessageAction(user, "Copy message", noteItem);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The message could not be copied.",
    );
  });

  it("keeps project form values when creation fails", async () => {
    const user = userEvent.setup();
    const api = createApi({
      createChat: vi.fn().mockRejectedValue(new Error("Database busy")),
    });
    render(<App api={api} />);

    await screen.findByText("A quiet place for every moving project.");
    await user.click(screen.getByRole("button", { name: "New project" }));
    await user.type(screen.getByLabelText("Project name"), "Important project");
    await user.click(screen.getByRole("button", { name: "Create project" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Database busy");
    expect(screen.getByLabelText("Project name")).toHaveValue(
      "Important project",
    );
  });

  it("keeps the latest project selection when requests resolve out of order", async () => {
    const user = userEvent.setup();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo", "milestone"] as ("todo" | "milestone")[],
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      accent: "moss" as const,
    };
    const alphaRequest = deferred<{ notes: never[] } & typeof alpha>();
    const betaRequest = deferred<{ notes: never[] } & typeof beta>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn((id: string) =>
        id === "alpha" ? alphaRequest.promise : betaRequest.promise,
      ),
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    await user.click(screen.getByRole("button", { name: "Open Beta" }));
    await act(async () => betaRequest.resolve({ ...beta, notes: [] }));
    expect(await screen.findByRole("heading", { name: "Beta" })).toBeVisible();
    await act(async () => alphaRequest.resolve({ ...alpha, notes: [] }));
    expect(screen.getByRole("heading", { name: "Beta" })).toBeVisible();
  });

  it("saves a project after navigation and reconciles its remembered filters when reopened", async () => {
    const user = userEvent.setup();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo", "milestone"] as ("todo" | "milestone")[],
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      accent: "moss" as const,
      updatedAt: 1,
    };
    const updateRequest = deferred<typeof alpha>();
    let storedAlpha = alpha;
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn(async (id: string) => ({
        ...(id === "alpha" ? storedAlpha : beta),
        notes: [],
      })),
      updateChat: vi.fn(() => updateRequest.promise),
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    await user.click(screen.getByRole("button", { name: "Tasks, 0" }));
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("checkbox", { name: "Task status" }));
    const input = screen.getByLabelText("Project name");
    await user.clear(input);
    await user.type(input, "Alpha updated");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(screen.getByRole("button", { name: "Open Beta" }));
    expect(await screen.findByRole("heading", { name: "Beta" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Tasks, 0" }));
    storedAlpha = {
      ...alpha,
      title: "Alpha updated",
      enabledLabels: ["milestone"],
      updatedAt: 3,
    };
    await act(async () => updateRequest.resolve(storedAlpha));

    expect(
      screen.getByRole("button", { name: "Open Alpha updated" }),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "Beta" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Tasks, 0" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(
      screen.getByRole("button", { name: "Open Alpha updated" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Alpha updated" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Tasks,/ })).toBeNull();
    expect(screen.getByRole("button", { name: "All 0" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("commits a pending note deletion to the sidebar after navigation", async () => {
    const user = userEvent.setup();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo", "milestone"] as ("todo" | "milestone")[],
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: 1,
      updatedAt: 3,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      accent: "moss" as const,
      updatedAt: 2,
    };
    const deleteRequest = deferred<void>();
    const note = {
      id: "note-alpha",
      chatId: "alpha",
      body: "Remove me",
      sender: null,
      createdAt: 3,
      labels: [],
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn(async (id: string) => ({
        ...(id === "alpha" ? alpha : beta),
        notes: id === "alpha" ? [note] : [],
      })),
      deleteNote: vi.fn(() => deleteRequest.promise),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    const noteItem = (
      await within(screen.getByRole("main")).findByText("Remove me")
    ).closest("li")!;
    await chooseMessageAction(user, "Delete message", noteItem);
    await user.click(screen.getByRole("button", { name: "Open Beta" }));
    expect(await screen.findByRole("heading", { name: "Beta" })).toBeVisible();

    await act(async () => deleteRequest.resolve());

    const projectButtons = within(
      screen.getByRole("navigation", { name: "Projects" }),
    )
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"))
      .filter((label) => label?.startsWith("Open "));
    expect(projectButtons).toEqual(["Open Beta", "Open Alpha"]);
    expect(screen.getByRole("heading", { name: "Beta" })).toBeVisible();
  });

  it("preserves the active project when another project deletion resolves", async () => {
    const user = userEvent.setup();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo", "milestone"] as ("todo" | "milestone")[],
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      accent: "moss" as const,
      updatedAt: 1,
    };
    const deleteRequest = deferred<void>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn(async (id: string) => ({
        ...(id === "alpha" ? alpha : beta),
        notes: [],
      })),
      deleteChat: vi.fn(() => deleteRequest.promise),
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(
      screen.getByRole("button", { name: "Shortcuts for Alpha" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete Alpha" }));
    await user.click(screen.getByRole("button", { name: "Open Beta" }));
    expect(await screen.findByRole("heading", { name: "Beta" })).toBeVisible();

    await act(async () => deleteRequest.resolve());

    expect(screen.queryByRole("button", { name: "Open Alpha" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Beta" })).toBeVisible();
  });

  it("keeps navigation stable while a note save is pending", async () => {
    const user = userEvent.setup();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      enabledLabels: ["todo", "milestone"] as ("todo" | "milestone")[],
      collapseLongMessages: true,
      manualAlert: false,
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      accent: "moss" as const,
    };
    const noteRequest = deferred<{
      id: string;
      chatId: string;
      body: string;
      sender: null;
      createdAt: number;
      labels: [];
    }>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn(async (id: string) => ({
        ...(id === "alpha" ? alpha : beta),
        notes: [],
      })),
      appendNote: vi.fn(() => noteRequest.promise),
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    await user.type(await screen.findByLabelText("Add a note"), "Alpha note");
    await user.click(screen.getByRole("button", { name: /Add note/ }));
    expect(screen.getByRole("button", { name: "Open Beta" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.click(screen.getByRole("link", { name: "Home" }));
    expect(screen.getByRole("heading", { name: "Alpha" })).toBeVisible();

    await act(async () =>
      noteRequest.resolve({
        id: "note-alpha",
        chatId: "alpha",
        body: "Alpha note",
        sender: null,
        createdAt: 3,
        labels: [],
      }),
    );

    expect(screen.getByRole("heading", { name: "Alpha" })).toBeVisible();
    expect(
      within(screen.getByRole("main")).getByText("Alpha note"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Open Beta" })).toBeEnabled();
  });

  it("preserves a rejected note and its error before allowing navigation", async () => {
    const user = userEvent.setup();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      createdAt: 1,
      updatedAt: 2,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      accent: "moss" as const,
    };
    const noteRequest = deferred<never>();
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn().mockResolvedValue({ ...alpha, notes: [] }),
      appendNote: vi.fn(() => noteRequest.promise),
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Alpha" }));
    await user.type(
      await screen.findByLabelText("Add a note"),
      "Do not lose me",
    );
    await user.click(screen.getByRole("button", { name: /Add note/ }));
    expect(screen.getByRole("button", { name: "Open Beta" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.click(screen.getByRole("link", { name: "Home" }));
    expect(screen.getByRole("heading", { name: "Alpha" })).toBeVisible();
    await act(async () => noteRequest.reject(new Error("Database busy")));

    expect(await screen.findByRole("alert")).toHaveTextContent("Database busy");
    expect(screen.getByLabelText("Add a note")).toHaveValue("Do not lose me");
    expect(screen.getByRole("button", { name: "Open Beta" })).toBeEnabled();
  });

  it("reorders a customized project by its latest activity", async () => {
    const user = userEvent.setup();
    const alpha = {
      id: "alpha",
      title: "Alpha",
      accent: "coral" as const,
      createdAt: 1,
      updatedAt: 2,
      pinnedAt: null,
      archivedAt: null,
      latestAttentionAt: null,
      nextAttentionAt: null,
    };
    const beta = {
      ...alpha,
      id: "beta",
      title: "Beta",
      accent: "moss" as const,
      updatedAt: 1,
    };
    const api = createApi({
      listChats: vi.fn().mockResolvedValue([alpha, beta]),
      getChat: vi.fn().mockResolvedValue({ ...beta, notes: [] }),
      updateChat: vi
        .fn()
        .mockResolvedValue({ ...beta, title: "Beta updated", updatedAt: 3 }),
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole("button", { name: "Open Beta" }));
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const input = screen.getByLabelText("Project name");
    await user.clear(input);
    await user.type(input, "Beta updated");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    const projectButtons = within(
      screen.getByRole("navigation", { name: "Projects" }),
    )
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"))
      .filter((label) => label?.startsWith("Open "));
    expect(projectButtons).toEqual(["Open Beta updated", "Open Alpha"]);
  });
});

it("keeps subthreads under Main, expands five then all, and collapses without closing Main", async () => {
  const root = {
    id: "root",
    title: "Website redesign",
    accent: "ocean",
    createdAt: 1,
    updatedAt: 1,
  };
  const children = Array.from({ length: 7 }, (_, index) => ({
    ...root,
    id: `child-${index}`,
    projectId: root.id,
    title: `Topic ${index}`,
    pinnedAt: index === 6 ? 3 : null,
  }));
  const api = createApi({
    listChats: vi.fn().mockResolvedValue([root, ...children]),
    getChat: vi.fn(
      async (id) =>
        ({
          ...[root, ...children].find((chat) => chat.id === id)!,
          notes: [],
        }) as never,
    ),
  });
  render(<App api={api} />);
  const open = await screen.findByRole("button", {
    name: "Open Website redesign",
  });
  expect(
    screen.queryByRole("button", { name: "Open Topic 6" }),
  ).not.toBeInTheDocument();
  fireEvent.click(open);
  await screen.findByRole("heading", { name: "Website redesign" });
  expect(
    screen.getByRole("button", { name: "Open Topic 6" }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: /^Open Topic/ })).toHaveLength(
    5,
  );
  fireEvent.click(screen.getByRole("button", { name: "Show all subthreads" }));
  expect(screen.getAllByRole("button", { name: /^Open Topic/ })).toHaveLength(
    7,
  );
  fireEvent.click(open);
  expect(
    screen.queryByRole("button", { name: /^Open Topic/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Website redesign" }),
  ).toBeInTheDocument();
});

it("offers continuation between labels and copy and creates an empty named subthread", async () => {
  const root = {
    id: "root",
    title: "Website redesign",
    accent: "ocean",
    createdAt: 1,
    updatedAt: 1,
  };
  const note = {
    id: "source",
    chatId: "root",
    body: "Try a simpler navigation",
    sender: null,
    labels: [],
    createdAt: 1,
  };
  const child = {
    ...root,
    id: "child",
    projectId: "root",
    title: "Navigation",
    origin: { sourceChatId: "root", sourceNoteId: "source" },
  };
  const api = createApi({
    listChats: vi.fn().mockResolvedValue([root]),
    getChat: vi.fn().mockResolvedValue({ ...root, notes: [note] }),
    createSubthread: vi.fn().mockResolvedValue(child),
  } as Partial<ApiClient>);
  render(<App api={api} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Open Website redesign" }),
  );
  const more = await screen.findByRole("button", {
    name: "More message actions",
  });
  const actions = more.closest(".message-actions") as HTMLElement;
  expect(
    within(actions)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Change labels", "More message actions"]);
  fireEvent.click(more);
  fireEvent.click(
    screen.getByRole("menuitem", { name: "Continue in subthread" }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Subthread name" }), {
    target: { value: "Navigation" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create subthread" }));
  await waitFor(() => expect(api.createSubthread).toHaveBeenCalled());
  await screen.findByRole("heading", { name: "Website redesign / Navigation" });
  expect(api.createSubthread).toHaveBeenCalledWith("root", {
    title: "Navigation",
    sourceNoteId: "source",
  });
  expect(screen.queryByText(note.body)).not.toBeInTheDocument();
  expect(screen.getByText("Subthread from")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(
    screen.queryByRole("group", { name: "Accent" }),
  ).not.toBeInTheDocument();
  expect(
    within(screen.getByRole("main", { name: "Edit subthread" })).queryByRole(
      "button",
      { name: /Delete|Archive|Restore/ },
    ),
  ).not.toBeInTheDocument();
});

it("preserves edits typed during navigation and clears cached work after replacement", async () => {
  const user = userEvent.setup();
  const root = {
    id: "draft-root",
    title: "Draft project",
    accent: "ocean" as const,
    enabledLabels: [],
    collapseLongMessages: true,
    manualAlert: false,
    archivedAt: null,
    pinnedAt: null,
    latestAttentionAt: null,
    nextAttentionAt: null,
    createdAt: 1,
    updatedAt: 1,
    notes: [],
  };
  const child = {
    ...root,
    id: "draft-child",
    title: "Side topic",
    projectId: root.id,
  };
  const pending = deferred<typeof child>();
  let waitForChild = true;
  const api = createApi({
    listChats: vi.fn().mockResolvedValue([root, child]),
    getChat: vi.fn((id) =>
      id === root.id
        ? Promise.resolve(root)
        : waitForChild
          ? pending.promise
          : Promise.resolve(child),
    ) as ApiClient["getChat"],
  });
  render(<App api={api} />);
  await user.click(
    await screen.findByRole("button", { name: "Open Draft project" }),
  );
  await user.type(screen.getByLabelText("Add a note"), "Before");
  fireEvent.click(screen.getByRole("button", { name: "Open Side topic" }));
  await user.type(screen.getByLabelText("Add a note"), " during navigation");
  await act(async () => {
    waitForChild = false;
    pending.resolve(child);
  });
  await user.click(screen.getByRole("button", { name: "Draft project" }));
  expect(screen.getByLabelText("Add a note")).toHaveValue(
    "Before during navigation",
  );
  await user.click(screen.getByRole("button", { name: "Open Side topic" }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await user.click(screen.getByRole("button", { name: /Settings/ }));
  await user.click(screen.getByRole("button", { name: /Backups/ }));
  await user.upload(
    screen.getByLabelText("Choose threadstr backup"),
    new File(["data"], "data.on-track-backup"),
  );
  await user.click(
    await screen.findByRole("radio", { name: "Replace whole DB" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Replace with selected (1)" }),
  );
  await waitFor(() => expect(api.importDatabase).toHaveBeenCalled());
  await user.click(screen.getByRole("button", { name: "Back to projects" }));
  await user.click(
    await screen.findByRole("button", { name: "Open Draft project" }),
  );
  expect(screen.getByLabelText("Add a note")).toHaveValue("");
});

it("retains a newly created subthread when a stale refresh finishes later", async () => {
  const root = {
    id: "race-root",
    title: "Race project",
    accent: "ocean",
    createdAt: 1,
    updatedAt: 1,
    notes: [],
  };
  const child = {
    ...root,
    id: "race-child",
    projectId: root.id,
    title: "New topic",
  };
  const creation = deferred<typeof child>();
  const staleList = deferred<(typeof root)[]>();
  const api = createApi({
    listChats: vi
      .fn()
      .mockResolvedValueOnce([root])
      .mockReturnValue(staleList.promise),
    getChat: vi.fn().mockResolvedValue(root),
    createSubthread: vi.fn().mockReturnValue(creation.promise),
  });
  render(<App api={api} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Open Race project" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "New subthread" }));
  fireEvent.change(screen.getByLabelText("Subthread name"), {
    target: { value: "New topic" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create subthread" }));
  fireEvent(window, new Event("focus"));
  await act(async () => creation.resolve(child));
  await act(async () => staleList.resolve([root]));
  expect(
    screen.getByRole("button", { name: "Open New topic" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Race project / New topic" }),
  ).toBeInTheDocument();
});

it("deduplicates a created child observed by a refresh before the create response", async () => {
  const root = {
    id: "observed-root",
    title: "Observed project",
    accent: "ocean",
    createdAt: 1,
    updatedAt: 1,
    notes: [],
  };
  const child = {
    ...root,
    id: "observed-child",
    projectId: root.id,
    title: "Observed topic",
  };
  const creation = deferred<typeof child>();
  const api = createApi({
    listChats: vi
      .fn()
      .mockResolvedValueOnce([root])
      .mockResolvedValue([root, child]),
    getChat: vi.fn().mockResolvedValue(root),
    createSubthread: vi.fn().mockReturnValue(creation.promise),
  });
  render(<App api={api} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Open Observed project" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "New subthread" }));
  fireEvent.change(screen.getByLabelText("Subthread name"), {
    target: { value: "Observed topic" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create subthread" }));
  fireEvent(window, new Event("focus"));
  await screen.findByRole("button", { name: "Open Observed topic" });
  await act(async () => creation.resolve(child));
  expect(
    screen.getAllByRole("button", { name: "Open Observed topic" }),
  ).toHaveLength(1);
});

it("updates the open child origin when its source deletion finishes after navigation", async () => {
  const root = {
    id: "deleted-root",
    title: "Source project",
    accent: "ocean",
    createdAt: 1,
    updatedAt: 1,
  };
  const note = {
    id: "deleted-note",
    chatId: root.id,
    body: "Original source",
    labels: [],
    sender: null,
    createdAt: 1,
  };
  const child = {
    ...root,
    id: "deleted-child",
    projectId: root.id,
    title: "Continued topic",
    origin: { sourceChatId: root.id, sourceNoteId: note.id },
  };
  const deletion = deferred<void>();
  const api = createApi({
    listChats: vi.fn().mockResolvedValue([root, child]),
    getChat: vi
      .fn()
      .mockImplementation(async (id) =>
        id === root.id ? { ...root, notes: [note] } : { ...child, notes: [] },
      ),
    deleteNote: vi.fn().mockReturnValue(deletion.promise),
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<App api={api} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Open Source project" }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "More message actions" }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete message" }));
  fireEvent.click(screen.getByRole("button", { name: "Open Continued topic" }));
  await screen.findByRole("heading", {
    name: "Source project / Continued topic",
  });
  await act(async () => deletion.resolve());
  expect(screen.getByText(/Original message deleted/)).toBeInTheDocument();
});

describe("bulk message actions", () => {
  const source: import("../domain/types.js").Chat = {
    id: "main",
    title: "Source",
    accent: "ocean",
    enabledLabels: [],
    collapseLongMessages: true,
    archivedAt: null,
    pinnedAt: null,
    manualAlert: false,
    latestAttentionAt: null,
    nextAttentionAt: null,
    createdAt: 10,
    updatedAt: 20,
  };
  const destination = {
    ...source,
    id: "child",
    title: "Launch",
    projectId: source.id,
  };
  const messages = ["Checklist", "Readiness"].map((body, i) => ({
    id: "note-" + i,
    chatId: source.id,
    body,
    sender: null,
    labels: [],
    attachments: [],
    createdAt: 10 + i,
  }));
  async function openSelection(api: ApiClient) {
    const user = userEvent.setup();
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Source" }),
    );
    const draft = await screen.findByRole("textbox", { name: "Add a note" });
    await user.type(draft, "Unsent draft");
    await chooseMessageAction(
      user,
      "Select messages",
      screen.getByText("Checklist").closest("li")!,
    );
    expect(
      screen.getByRole("checkbox", { name: "Select message: Checklist" }),
    ).toBeChecked();
    await user.click(
      screen.getByRole("checkbox", { name: "Select message: Readiness" }),
    );
    return user;
  }
  function batchApi(overrides: Partial<ApiClient> = {}) {
    return createApi({
      listChats: vi.fn().mockResolvedValue([source, destination]),
      getChat: vi.fn(async (id) => ({
        ...(id === source.id ? source : destination),
        notes: id === source.id ? messages : [],
      })),
      batchNotes: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });
  }
  it("exports through a message’s More menu and restores focus and draft", async () => {
    const user = userEvent.setup();
    const api = batchApi();
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Source" }),
    );
    await user.type(
      await screen.findByRole("textbox", { name: "Add a note" }),
      "private draft",
    );
    expect(
      screen.queryByRole("button", { name: "Select messages" }),
    ).not.toBeInTheDocument();
    const row = screen.getByText("Readiness").closest("li")!;
    await chooseMessageAction(user, "Select messages", row);
    const selected = within(row).getByRole("checkbox", {
      name: "Select message: Readiness",
    });
    expect(selected).toHaveFocus();
    expect(selected).toBeChecked();
    await user.click(selected);
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
    await user.click(selected);
    await user.click(screen.getByRole("button", { name: "Export" }));
    const preview = await screen.findByLabelText("Exact export text");
    expect(preview.textContent).toContain("# Source");
    expect(preview.textContent).toContain("Readiness");
    expect(preview.textContent).not.toMatch(/Checklist|private draft/);
    await user.click(screen.getByRole("radio", { name: /Plain text/ }));
    await waitFor(() =>
      expect(screen.getByLabelText("Exact export text").textContent).toMatch(
        /^Source\n/,
      ),
    );
    const copy = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("denied"));
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    const manual = await screen.findByRole("textbox", {
      name: "Exact export text",
    });
    expect(manual).toHaveFocus();
    expect((manual as HTMLTextAreaElement).selectionEnd).toBe(
      (manual as HTMLTextAreaElement).value.length,
    );
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    expect(copy).toHaveBeenLastCalledWith(
      (manual as HTMLTextAreaElement).value,
    );
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Export" })).toHaveFocus();
    expect(
      screen.getByRole("checkbox", { name: "Select message: Readiness" }),
    ).toBeChecked();
    await user.keyboard("{Escape}");
    expect(
      within(row).getByRole("button", { name: "More message actions" }),
    ).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Add a note" })).toHaveValue(
      "private draft",
    );
    expect(api.batchNotes).not.toHaveBeenCalled();
  });
  it("ignores a stale copy denial after switching formats and copying again", async () => {
    const user = await openSelection(batchApi());
    await user.click(screen.getByRole("button", { name: "Export" }));
    await screen.findByLabelText("Exact export text");
    const pending = deferred<void>();
    vi.spyOn(navigator.clipboard, "writeText")
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(undefined);
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    await user.click(screen.getByRole("radio", { name: /Plain text/ }));
    await waitFor(() =>
      expect(screen.getByLabelText("Exact export text").textContent).toMatch(
        /^Source\n/,
      ),
    );
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    expect(await screen.findByText("Text copied.")).toBeVisible();
    await act(async () => pending.reject(new Error("denied")));
    expect(screen.getByText("Text copied.")).toBeVisible();
    expect(
      screen.queryByRole("textbox", { name: "Exact export text" }),
    ).toBeNull();
  });
  it("closes export when a selected body changes under the same ID", async () => {
    const api = batchApi();
    const user = await openSelection(api);
    await user.click(screen.getByRole("button", { name: "Export" }));
    await screen.findByLabelText("Exact export text");
    vi.mocked(api.getChat).mockResolvedValue({
      ...source,
      notes: [{ ...messages[0], body: "Changed" }, messages[1]],
    });
    act(() => window.dispatchEvent(new Event("focus")));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Messages changed. Review your selection.",
    );
    expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
    expect(screen.getByText("2 selected")).toBeVisible();
  });
  it("selects inclusive Shift ranges in visible history order and keeps earlier choices", async () => {
    const user = userEvent.setup();
    const notes = [6, 1, 3, 2, 0, 5, 4].map((i) => ({
      ...messages[0],
      id: String(i),
      createdAt: 100 + i,
      body: i === 4 ? "[Review](https://example.com)" : `Message ${i}`,
      labels: i === 2 ? [] : ["pin"],
    }));
    const api = batchApi({
      getChat: vi.fn().mockResolvedValue({ ...source, notes }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Source" }),
    );
    await user.click(await screen.findByRole("button", { name: "Pin 6" }));
    await chooseMessageAction(
      user,
      "Select messages",
      screen.getByText("Message 0").closest("li")!,
    );
    const history = within(
      screen.getByRole("region", { name: "Source messages" }),
    );
    const checkbox = (i: number) =>
      history.getByRole("checkbox", { name: `Select message: Message ${i}` });
    const checked = () =>
      history
        .getAllByRole("checkbox", { checked: true })
        .map((item) => item.getAttribute("data-select-note"));
    await user.keyboard("{Shift>}");
    await user.click(checkbox(3));
    await user.click(checkbox(1).closest("label")!);
    await user.keyboard("{/Shift}");
    expect(checked()).toEqual(["0", "1", "3"]);
    await user.click(checkbox(6));
    await user.keyboard("{Shift>}");
    await user.click(history.getByRole("link", { name: "Review" }));
    expect(checked()).toEqual(["0", "1", "3", "6"]);
    await user.click(
      history.getByRole("link", { name: "Review" }).closest("li")!,
    );
    await user.keyboard("{/Shift}");
    expect(checked()).toEqual(["0", "1", "3", "4", "5", "6"]);
    await user.click(checkbox(1));
    await user.click(checkbox(3));
    checkbox(0).focus();
    await user.keyboard("{Shift>}[Space]{/Shift}");
    expect(checked()).toEqual(["0", "1", "3", "4", "5", "6"]);
  });
  it("selects all messages in the active filter and submits only those messages", async () => {
    const user = userEvent.setup();
    const notes = [
      ...messages,
      { ...messages[0], id: "other", body: "Other" },
    ].map((note) => ({ ...note, labels: note.id === "other" ? [] : ["pin"] }));
    const api = batchApi({
      getChat: vi.fn().mockResolvedValue({ ...source, notes }),
    });
    render(<App api={api} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Source" }),
    );
    await user.click(await screen.findByRole("button", { name: "Pin 2" }));
    await chooseMessageAction(
      user,
      "Select messages",
      screen.getByText("Checklist").closest("li")!,
    );
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText("2 selected")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("button", { name: "Select all" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Delete 2 messages" }));
    expect(api.batchNotes).toHaveBeenCalledWith(source.id, {
      action: "delete",
      noteIds: ["note-0", "note-1"],
    });
    expect(screen.getByRole("button", { name: "Pin 0" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
  it("reports oversized range and Select all attempts without partially selecting a batch", () => {
    const ids = Array.from({ length: 1001 }, (_, i) => `note-${i}`);
    const visible = new Set(ids);
    const ref = { current: null };
    const { result } = renderHook(() => useMessageSelection(ref, ref, visible));
    act(() => result.current.begin(messages[0]));
    act(() => result.current.toggle(ids[1000], true));
    expect([...result.current.selected]).toEqual([ids[0]]);
    expect(result.current.error).toMatch(/1,001.*1,000/);
    act(() => result.current.toggle(ids[10], true));
    expect(result.current.selected.size).toBe(11);
    expect(result.current.error).toBe("");
    act(() => result.current.selectAll());
    expect(result.current.selected.size).toBe(11);
    expect(result.current.error).toMatch(/1,001.*1,000/);
    act(() => result.current.toggle(ids[999], true));
    expect(result.current.selected.size).toBe(1000);
  });
  it("restores the selection entry reading position when cancelling after scrolling", async () => {
    const user = userEvent.setup();
    render(<App api={batchApi()} />);
    await user.click(
      await screen.findByRole("button", { name: "Open Source" }),
    );
    const history = await screen.findByRole("region", {
      name: "Source messages",
    });
    const rows = Array.from(
      history.querySelectorAll<HTMLElement>(".message-row"),
    );
    vi.spyOn(history, "getBoundingClientRect").mockImplementation(
      () => ({ top: 0, bottom: 200, height: 200 }) as DOMRect,
    );
    rows.forEach((row, index) =>
      vi.spyOn(row, "getBoundingClientRect").mockImplementation(
        () =>
          ({
            top: index * 200 - history.scrollTop,
            bottom: (index + 1) * 200 - history.scrollTop,
            height: 200,
          }) as DOMRect,
      ),
    );
    await act(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    });
    history.scrollTop = 36;
    await chooseMessageAction(user, "Select messages", rows[0]);
    history.scrollTop = 240;
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(history.scrollTop).toBe(36);
  });
  it("keeps selections and the draft across the workspace picker and copies to a subthread", async () => {
    const api = batchApi();
    const user = await openSelection(api);
    await user.click(screen.getByRole("button", { name: "Move" }));
    const move = screen.getByRole("main", { name: "Move messages" });
    expect(
      within(move).getByRole("button", { name: "Move 2 messages" }),
    ).toBeDisabled();
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(
      within(move).getByRole("button", { name: "Back to messages" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Select message: Readiness" }),
    ).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Copy" }));
    const picker = screen.getByRole("main", { name: "Copy messages" });
    await user.type(within(picker).getByRole("searchbox"), "Source / Launch");
    await user.click(
      within(picker).getByRole("button", { name: "Source / Launch" }),
    );
    await user.click(
      within(picker).getByRole("button", { name: "Copy 2 messages" }),
    );
    expect(api.batchNotes).toHaveBeenCalledWith("main", {
      action: "copy",
      destinationChatId: "child",
      noteIds: ["note-0", "note-1"],
    });
    expect(screen.getByRole("textbox", { name: "Add a note" })).toHaveValue(
      "Unsent draft",
    );
    expect(screen.getByText("Checklist")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open destination" }));
    expect(
      await screen.findByRole("heading", { name: "Source / Launch" }),
    ).toBeVisible();
  });
  it("returns a changed delete confirmation to the remaining visible selection after a refresh", async () => {
    const refreshed = deferred<import("../domain/types.js").ChatDetail>();
    const api = batchApi();
    vi.mocked(api.getChat)
      .mockImplementationOnce(
        async () =>
          ({
            ...source,
            notes: messages,
          }) as import("../domain/types.js").ChatDetail,
      )
      .mockReturnValueOnce(refreshed.promise);
    const user = await openSelection(api);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    act(() => window.dispatchEvent(new Event("focus")));
    await act(async () =>
      refreshed.resolve({
        ...source,
        notes: [messages[1]],
      }),
    );
    expect(
      screen.queryByRole("button", { name: "Delete 2 messages" }),
    ).toBeNull();
    expect(screen.getByText("1 selected")).toBeVisible();
    expect(
      screen.getByRole("checkbox", { name: "Select message: Readiness" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select message: Readiness" }),
    ).toHaveFocus();
    expect(api.batchNotes).not.toHaveBeenCalled();
  });
  it("confirms delete in the selection bar, retains the batch on failure and removes it on retry", async () => {
    const api = batchApi({
      batchNotes: vi
        .fn()
        .mockRejectedValueOnce(new Error("Try again"))
        .mockResolvedValue(undefined),
    });
    const user = await openSelection(api);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const confirm = screen.getByRole("button", { name: "Delete 2 messages" });
    expect(screen.getByText(/Delete 2 messages from Source/)).toBeVisible();
    expect(api.batchNotes).not.toHaveBeenCalled();
    await user.click(confirm);
    expect(await screen.findByText("Try again")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Delete 2 messages" }));
    expect(api.batchNotes).toHaveBeenLastCalledWith("main", {
      action: "delete",
      noteIds: ["note-0", "note-1"],
    });
    expect(screen.queryByText("Readiness")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Add a note" })).toHaveValue(
      "Unsent draft",
    );
  });
});

describe("Chats search", () => {
  it("finds titles without message reads, cancels stale searches and recovers on retry", async () => {
    const user = userEvent.setup();
    const first = deferred<{ hits: never[] }>();
    const searchMessages = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce(Error("offline"))
      .mockResolvedValue({ hits: [] });
    const api = createApi({
      searchMessages,
      listChats: vi.fn().mockResolvedValue([
        {
          id: "a",
          title: "Winter trip",
          accent: "iris",
          updatedAt: 2,
          createdAt: 1,
        },
      ]),
    });
    render(<App api={api} />);
    const input = await screen.findByRole("searchbox", {
      name: "Search all projects",
    });
    await user.type(input, "wi");
    expect(await screen.findByText(/at least 3 characters/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open Winter trip" }),
    ).toBeVisible();
    expect(searchMessages).not.toHaveBeenCalled();
    await user.type(input, "n");
    await waitFor(() => expect(searchMessages).toHaveBeenCalledTimes(1));
    await user.clear(input);
    await user.type(input, "other");
    await user.click(
      await screen.findByRole("button", { name: "Retry search" }),
    );
    expect(searchMessages.mock.calls[0][1].aborted).toBe(true);
    await act(async () => first.resolve({ hits: [] }));
    expect(await screen.findByText("No results")).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Clear global search" }),
    );
    expect(input).toHaveFocus();
    expect(
      screen.getByRole("button", { name: "Open Winter trip" }),
    ).toBeVisible();
  });
});
