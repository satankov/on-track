import { afterEach, describe, expect, it, vi } from "vitest";

import { apiClient, NoteBodyConflictError } from "./api.js";

afterEach(() => vi.unstubAllGlobals());

describe("browser API client", () => {
  it("requests dashboard-aware preference snapshots on every preference call", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    await apiClient.getPreferences();
    await apiClient.initializePreferences({});
    await apiClient.updatePreferences({ theme: "dark" });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/preferences?dashboard=2",
      "/api/preferences/initialize?dashboard=2",
      "/api/preferences?dashboard=2",
    ]);
  });

  it("reads dashboard cards and locates the current owner of an encoded message ID", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ chatId: "child" }))
      .mockResolvedValueOnce(
        Response.json({ message: "Message unavailable." }, { status: 404 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiClient.listDashboardTasks()).resolves.toEqual([]);
    await expect(apiClient.locateDashboardSource("note/one")).resolves.toEqual({
      chatId: "child",
    });
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      "/api/dashboard/tasks",
      "/api/dashboard/sources/note%2Fone",
    ]);
    await expect(apiClient.locateDashboardSource("gone")).rejects.toMatchObject(
      { status: 404 },
    );
  });

  it("sends exact Markdown source and reports a conditional note conflict", async () => {
    const rejected = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          { code: "note_body_conflict", message: "The message changed." },
          { status: 409 },
        ),
      );
    vi.stubGlobal("fetch", rejected);
    const input = {
      body: "> - [x] line\r\n  ",
      expectedBody: "> - [ ] line\r\n  ",
    };
    await expect(
      apiClient.updateNote("project", "note", input),
    ).rejects.toBeInstanceOf(NoteBodyConflictError);
    const init = rejected.mock.calls[0][1]!;
    expect(
      JSON.parse(String((init.body as FormData).get("bodyChange"))),
    ).toEqual(input);
  });

  it("submits one scoped batch and distinguishes rejection from an unknown result", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({ message: "Selection changed" }, { status: 409 }),
      )
      .mockRejectedValueOnce(new Error("Disconnected"))
      .mockResolvedValueOnce(new Response("", { status: 502 }));
    vi.stubGlobal("fetch", fetchMock);
    const input = {
      action: "copy" as const,
      noteIds: ["a", "b"],
      destinationChatId: "other",
    };
    await apiClient.batchNotes("project/one", input);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chats/project%2Fone/notes/batch",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    await expect(apiClient.batchNotes("source", input)).rejects.toThrow(
      "Selection changed",
    );
    for (let i = 0; i < 2; i++)
      await expect(apiClient.batchNotes("source", input)).rejects.toThrow(
        "could not be confirmed",
      );
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
  it("reads local Home info and explicitly posts an empty release check", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ version: "0.0.8", installation: "manual" }),
      )
      .mockResolvedValueOnce(
        Response.json({ status: "empty", checkedAt: 1, releases: [] }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(await apiClient.homeInfo()).toMatchObject({ version: "0.0.8" });
    expect(await apiClient.checkReleases()).toMatchObject({ status: "empty" });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/home/releases/check", {
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json" },
    });
  });
  it("reads example resources and reports ambiguous copies without retrying", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("[]"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ slug: "weekend-trip" })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "copied" }), { status: 201 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Reopen example" }), {
          status: 409,
        }),
      )
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce(new Response("bad response", { status: 201 }))
      .mockResolvedValueOnce(new Response("failure", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await apiClient.listExamples()).toEqual([]);
    expect(await apiClient.getExample("weekend-trip")).toEqual({
      slug: "weekend-trip",
    });
    expect(await apiClient.copyExample("weekend-trip", 1)).toEqual({
      id: "copied",
    });
    await expect(apiClient.copyExample("weekend-trip", 1)).rejects.toThrow(
      "Reopen example",
    );
    for (let i = 0; i < 3; i++)
      await expect(apiClient.copyExample("weekend-trip", 1)).rejects.toThrow(
        "could not be confirmed",
      );
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("sends selection options, validates preview flow, and distinguishes unknown import outcomes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("backup"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ digest: "a".repeat(64), projects: [] })),
      )
      .mockRejectedValueOnce(new Error("network lost"))
      .mockResolvedValueOnce(new Response("not-json"));
    vi.stubGlobal("fetch", fetchMock);
    await apiClient.exportDatabase(["project-a"]);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/database/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: ["project-a"] }),
    });
    expect(await apiClient.previewDatabase(new Blob(["backup"]))).toEqual({
      digest: "a".repeat(64),
      projects: [],
    });
    const options = {
      mode: "merge" as const,
      selection: "all" as const,
      digest: "a".repeat(64),
    };
    await expect(
      apiClient.importDatabase(new Blob(["backup"]), options),
    ).rejects.toThrow("Refresh and check your projects");
    await expect(
      apiClient.importDatabase(new Blob(["backup"]), options),
    ).rejects.toThrow("Refresh and check your projects");
    const form = fetchMock.mock.calls[2][1].body as FormData;
    expect([...form.keys()]).toEqual(["options", "file"]);
    expect(form.get("options")).toBe(JSON.stringify(options));
  });
  it("uses idempotent archive routes with encoded project IDs", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ archivedAt: null, pinnedAt: null }), {
          status: 200,
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await apiClient.setChatArchived("project/one", true);
    await apiClient.setChatArchived("project/one", false);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/chats/project%2Fone/archive",
      expect.objectContaining({ method: "PUT" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/chats/project%2Fone/archive",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("does not expose the removed browser attachment download API", () => {
    expect(apiClient).not.toHaveProperty("downloadAttachment");
  });

  it("sends body-only note writes as multipart and encodes project identifiers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "note-1" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.appendNote("project/one", {
      body: "Decision",
      createdAt: 123,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chats/project%2Fone/notes",
      expect.objectContaining({ method: "POST", body: expect.any(FormData) }),
    );
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get("body")).toBe("Decision");
    expect(form.get("createdAt")).toBe("123");
    expect(form.get("replaceAttachments")).toBeNull();
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined();
  });

  it("encodes named senders and an explicit switch back to You", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: "note-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.appendNote("project-one", {
      body: "Participant update",
      sender: "Maya Chen",
    });
    await apiClient.updateNote("project-one", "note-one", { sender: null });

    const createForm = fetchMock.mock.calls[0][1].body as FormData;
    const updateForm = fetchMock.mock.calls[1][1].body as FormData;
    expect(createForm.get("sender")).toBe("Maya Chen");
    expect(updateForm.has("sender")).toBe(true);
    expect(updateForm.get("sender")).toBe("");
  });

  it("covers project mutations and successful database export", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "chat-1" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "chat-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response("SQLite format 3", {
          status: 200,
          headers: {
            "Content-Type": "application/vnd.on-track.backup+sqlite",
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.createChat({ title: "Launch", accent: "coral" });
    await apiClient.updateChat("project/one", { title: "Delivery" });
    await apiClient.deleteChat("project/one");
    const exported = await apiClient.exportDatabase();

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/chats", {
      method: "POST",
      body: JSON.stringify({ title: "Launch", accent: "coral" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/chats/project%2Fone", {
      method: "PATCH",
      body: JSON.stringify({ title: "Delivery" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/chats/project%2Fone", {
      method: "DELETE",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/database/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: "all" }),
    });
    expect(await exported.text()).toBe("SQLite format 3");
  });

  it.each([
    [true, "PUT"],
    [false, "DELETE"],
  ] as const)(
    "saves manual alert %s to the targeted conversation",
    async (enabled, method) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(Response.json({ manualAlert: enabled }));
      vi.stubGlobal("fetch", fetchMock);
      expect(await apiClient.setChatAlert("project/one", enabled)).toEqual({
        manualAlert: enabled,
      });
      expect(fetchMock).toHaveBeenCalledWith("/api/chats/project%2Fone/alert", {
        method,
      });
    },
  );

  it("pins and unpins projects through encoded project routes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ pinnedAt: 1_234 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ pinnedAt: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiClient.setChatPinned("project/one", true)).resolves.toEqual(
      { pinnedAt: 1_234 },
    );
    await expect(
      apiClient.setChatPinned("project/one", false),
    ).resolves.toEqual({ pinnedAt: null });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/chats/project%2Fone/pin",
      { method: "PUT" },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/chats/project%2Fone/pin",
      { method: "DELETE" },
    );
  });

  it("sends note updates, deletes, and database imports through scoped routes", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: "note-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.updateNote("project/one", "note/two", {
      body: "Revised",
      createdAt: 123,
      keepAttachmentIds: undefined,
      files: [],
    });
    await apiClient.deleteNote("project/one", "note/two");
    await apiClient.importDatabase(new Blob(["SQLite format 3"]), {
      mode: "merge",
      selection: "all",
      digest: "a".repeat(64),
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/chats/project%2Fone/notes/note%2Ftwo",
      {
        method: "PATCH",
        body: expect.any(FormData),
      },
    );
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get("body")).toBe("Revised");
    expect(form.get("createdAt")).toBe("123");
    expect(form.get("replaceAttachments")).toBeNull();
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/chats/project%2Fone/notes/note%2Ftwo",
      { method: "DELETE" },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/database/import", {
      method: "POST",
      body: expect.any(FormData),
    });
  });

  it("compares the saved task status and reports the current status on a conflict", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ taskStatus: "in_progress" }))
      .mockResolvedValueOnce(
        Response.json(
          {
            code: "task_status_conflict",
            message: "Changed elsewhere",
            taskStatus: "done",
          },
          { status: 409 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const change = {
      expected: "todo" as const,
      status: "in_progress" as const,
    };
    await expect(
      apiClient.setTaskStatus("a/b", "c/d", change),
    ).resolves.toEqual({ taskStatus: "in_progress" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chats/a%2Fb/notes/c%2Fd/task-status",
      expect.objectContaining({ method: "PUT", body: JSON.stringify(change) }),
    );
    await expect(
      apiClient.setTaskStatus("a/b", "c/d", change),
    ).rejects.toMatchObject({
      taskStatus: "done",
      message: "Changed elsewhere",
    });
  });
  it("applies and removes encoded message labels", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(["open-question"]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.setNoteLabel(
      "project/one",
      "note/two",
      "open-question",
      true,
    );
    await apiClient.setNoteLabel(
      "project/one",
      "note/two",
      "open-question",
      false,
    );

    const path =
      "/api/chats/project%2Fone/notes/note%2Ftwo/labels/open-question";
    expect(fetchMock).toHaveBeenNthCalledWith(1, path, { method: "PUT" });
    expect(fetchMock).toHaveBeenNthCalledWith(2, path, { method: "DELETE" });
  });

  it("uploads note attachments with multipart form data", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "note-1" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["deck"], "roadmap.ppt", {
      type: "application/vnd.ms-powerpoint",
    });

    await apiClient.appendNote("project/one", {
      body: "Deck context",
      createdAt: 250,
      files: [file],
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/chats/project%2Fone/notes",
      expect.objectContaining({
        method: "POST",
        body: expect.any(FormData),
      }),
    );
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined();
  });

  it("updates note attachments with multipart form data", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "note-1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["new"], "new.pdf", { type: "application/pdf" });

    const expectedMetadata = {
      createdAt: 200,
      sender: null,
      attachmentIds: ["attachment/keep", "attachment/remove"],
    };
    await apiClient.updateNote("project/one", "note/two", {
      body: "Updated",
      expectedBody: "Original",
      expectedMetadata,
      createdAt: 300,
      keepAttachmentIds: ["attachment/keep"],
      files: [file],
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chats/project%2Fone/notes/note%2Ftwo",
      expect.objectContaining({
        method: "PATCH",
        body: expect.any(FormData),
      }),
    );
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined();
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get("replaceAttachments")).toBe("true");
    expect(JSON.parse(String(form.get("bodyChange")))).toEqual({
      body: "Updated",
      expectedBody: "Original",
      expectedMetadata,
    });
    expect(form.getAll("keepAttachmentIds")).toEqual(["attachment/keep"]);
  });

  it("posts empty JSON to scoped native attachment action routes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.openAttachment(
      "project/one",
      "note/two",
      "attachment/three",
    );
    await apiClient.revealAttachment(
      "project/one",
      "note/two",
      "attachment/three",
    );

    const base =
      "/api/chats/project%2Fone/notes/note%2Ftwo/attachments/attachment%2Fthree";
    expect(fetchMock).toHaveBeenNthCalledWith(1, `${base}/open`, {
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json" },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, `${base}/reveal`, {
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json" },
    });
  });

  it("uses a server error message without exposing response details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "Project not found." }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(apiClient.getChat("missing")).rejects.toThrow(
      "Project not found.",
    );
  });

  it("falls back safely when an error response is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("proxy failure", { status: 502 })),
    );

    await expect(apiClient.listChats()).rejects.toThrow(
      "The local service could not complete that request.",
    );
  });

  it("reports database transfer failures safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response("nope", { status: 500 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: "Invalid backup." }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          }),
        )
        .mockResolvedValueOnce(new Response("nope", { status: 500 })),
    );

    await expect(apiClient.exportDatabase()).rejects.toThrow(
      "The database could not be exported.",
    );
    await expect(
      apiClient.importDatabase(new Blob(["bad"]), {
        mode: "merge",
        selection: "all",
        digest: "a".repeat(64),
      }),
    ).rejects.toThrow("Invalid backup.");
    await expect(
      apiClient.importDatabase(new Blob(["bad"]), {
        mode: "merge",
        selection: "all",
        digest: "a".repeat(64),
      }),
    ).rejects.toThrow("The database could not be imported.");
  });
});
