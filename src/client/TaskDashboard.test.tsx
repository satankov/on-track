// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import type { DashboardPreferences } from "../domain/preferences.js";
import type { Chat, DashboardTask } from "../domain/types.js";
import type { TaskStatus } from "../domain/task-status.js";
import { TaskDashboard } from "./TaskDashboard.js";

const defaultView: DashboardPreferences = {
  sort: "default",
  reversed: false,
  compact: false,
  grouped: false,
  subthreads: false,
};
function conversation(id: string, title: string, projectId?: string): Chat {
  return {
    id,
    title,
    projectId,
    accent: "ocean",
    enabledLabels: [],
    collapseLongMessages: true,
    createdAt: 1,
    updatedAt: 2,
    archivedAt: null,
    pinnedAt: null,
    manualAlert: false,
    latestAttentionAt: null,
    nextAttentionAt: null,
  };
}
// Child and parent pins can be interleaved in the server's sorted conversation list.
const chats = [
  conversation("child", "Move day", "r"),
  conversation("r", "Riverside"),
  conversation("w", "Website"),
  conversation("empty", "Empty"),
];
function task(
  id: string,
  chatId: string,
  createdAt: number,
  options: Partial<DashboardTask> = {},
): DashboardTask {
  return {
    id,
    chatId,
    projectId: chatId === "child" ? "r" : chatId,
    body: id,
    createdAt,
    taskStatus: "todo",
    attention: false,
    firstFilename: null,
    fileCount: 0,
    ...options,
  };
}
const notes = [
  task("Proof page", "w", 3),
  task("Handover", "child", 5, { attention: true }),
  task("Deposit", "r", 1),
  task("Lift", "child", 2, { taskStatus: "in_progress" }),
  task("Logo", "w", 4, { taskStatus: "done" }),
];
function boardProps() {
  return {
    chats,
    tasks: notes,
    scope: null,
    onClearScope: vi.fn(),
    preferences: defaultView,
    onPreferences: vi.fn(),
    onOpenSource: vi.fn(),
    onChangeStatus: vi.fn(async () => {}),
    loading: false,
    error: "",
    onRetry: vi.fn(),
  };
}
function BoardFixture({
  tasks = notes,
  view = defaultView,
  save = async () => {},
  onOpenSource = vi.fn(),
}: {
  tasks?: DashboardTask[];
  view?: DashboardPreferences;
  save?: (note: DashboardTask, state: TaskStatus | null) => Promise<void>;
  onOpenSource?: (task: DashboardTask) => void;
}) {
  const [preferences, setPreferences] = useState(view);
  const [items, setItems] = useState(tasks);
  async function change(note: DashboardTask, status: TaskStatus | null) {
    await save(note, status);
    setItems((current) =>
      status
        ? current.map((t) =>
            t.id === note.id ? { ...t, taskStatus: status } : t,
          )
        : current.filter((t) => t.id !== note.id),
    );
  }
  return (
    <TaskDashboard
      {...boardProps()}
      tasks={items}
      preferences={preferences}
      onPreferences={(patch) =>
        setPreferences((current) => ({ ...current, ...patch }))
      }
      onChangeStatus={change}
      onOpenSource={onOpenSource}
    />
  );
}
function cardOrder() {
  return within(screen.getByRole("region", { name: "To do tasks" }))
    .getAllByRole("article")
    .map((card) => card.querySelector(".board-card-excerpt")?.textContent);
}

it("orders the entire rail tree before changing sort; keyboard preview leaves work in place", async () => {
  const user = userEvent.setup();
  render(<BoardFixture />);
  expect(cardOrder()).toEqual(["Deposit", "Handover", "Proof page"]);
  const sort = screen.getByRole("button", { name: "Sort" });
  await user.tab();
  expect(sort).toHaveFocus();
  expect(screen.getByRole("toolbar", { name: "Sort tasks" })).toBeVisible();
  await user.keyboard("{End}");
  expect(screen.getByRole("button", { name: "Date" })).toHaveFocus();
  expect(cardOrder()).toEqual(["Deposit", "Handover", "Proof page"]);
  await user.keyboard("{Enter}");
  expect(cardOrder()).toEqual(["Handover", "Proof page", "Deposit"]);
  expect(sort).toHaveAccessibleDescription(/Newest first/i);
  await user.keyboard("{Enter}");
  expect(cardOrder()).toEqual(["Deposit", "Proof page", "Handover"]);
  await user.keyboard("{ArrowLeft}{Enter}");
  expect(cardOrder()).toEqual(["Handover", "Deposit", "Proof page"]);
  await user.keyboard("{Enter}");
  expect(cardOrder()).toEqual(["Deposit", "Proof page", "Handover"]);
  await user.keyboard("{Home}{Enter}{Escape}");
  expect(sort).toHaveFocus();
  expect(sort).toHaveAttribute("aria-expanded", "false");
  expect(cardOrder()).toEqual(["Deposit", "Handover", "Proof page"]);
});

it("shares a single completion page across project rows and focuses the first newly shown source", async () => {
  const user = userEvent.setup();
  const completed = Array.from({ length: 53 }, (_, i) =>
    task("Done " + String(i).padStart(2, "0"), i % 3 === 0 ? "w" : "child", i, {
      taskStatus: "done",
    }),
  );
  render(<BoardFixture tasks={completed} />);
  const done = () => screen.getByRole("button", { name: "Done, 53 tasks" });
  expect(done()).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("article")).toBeNull();
  await user.click(screen.getByRole("button", { name: "View" }));
  await user.click(screen.getByLabelText("Compact view"));
  await user.click(screen.getByLabelText("Split rows by project"));
  expect(
    screen.getByRole("button", { name: "View" }),
  ).toHaveAccessibleDescription(/compact.+split/i);
  await user.keyboard("{Escape}");
  await user.click(done());
  expect(screen.getAllByRole("article")).toHaveLength(20);
  await user.click(screen.getByRole("button", { name: "Show 20 more" }));
  expect(screen.getAllByRole("article")).toHaveLength(40);
  expect(document.activeElement).toHaveAccessibleName(
    /Open message in Riverside \/ Move day: Done 31/,
  );
  await user.click(screen.getByRole("button", { name: "Show 13 more" }));
  expect(screen.getAllByRole("article")).toHaveLength(53);
  await user.click(done());
  expect(screen.queryByRole("article")).toBeNull();
});

it("shows file-only messages and opens the exact row; scope ignores unrelated tasks and can be cleared", async () => {
  const props = boardProps();
  const file = task("File-id", "child", 6, {
    body: "",
    firstFilename: "key.pdf",
    fileCount: 3,
  });
  const { rerender } = render(
    <TaskDashboard {...props} tasks={[...notes, file]} scope="r" />,
  );
  expect(cardOrder()).toEqual(["Deposit", "Handover", "key.pdf +2"]);
  const owner = screen.getByRole("button", {
    name: "Open message in Riverside / Move day: key.pdf +2",
  });
  fireEvent.click(owner);
  expect(props.onOpenSource).toHaveBeenCalledExactlyOnceWith(file);
  rerender(<TaskDashboard {...props} scope="child" />);
  expect(cardOrder()).toEqual(["Handover"]);
  rerender(<TaskDashboard {...props} scope="empty" />);
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(props.onClearScope).toHaveBeenCalledOnce();
  rerender(<TaskDashboard {...props} tasks={[]} loading />);
  expect(screen.getByText("Loading tasks…")).toBeInTheDocument();
  rerender(
    <TaskDashboard {...props} tasks={[]} error="Could not load tasks" />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load tasks");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(props.onRetry).toHaveBeenCalledOnce();
  rerender(<TaskDashboard {...props} tasks={[]} />);
  expect(
    screen.getByText(/set a status on a message in Chats/i),
  ).toBeInTheDocument();
});

it("moves a task through the approved status selector, focuses folded Done, and clears a status", async () => {
  const user = userEvent.setup();
  const save = vi.fn(async () => {});
  render(<BoardFixture save={save} />);
  let card = screen.getByRole("article", { name: "Lift" });
  act(() =>
    within(card)
      .getByRole("button", { name: "Change task status, In progress" })
      .focus(),
  );
  await user.keyboard("{ArrowRight}{Enter}");
  expect(save).toHaveBeenCalledWith(notes[3], "done");
  expect(screen.getByRole("button", { name: "Done, 2 tasks" })).toHaveFocus();
  expect(screen.queryByRole("article", { name: "Lift" })).toBeNull();
  card = screen.getByRole("article", { name: "Deposit" });
  act(() =>
    within(card)
      .getByRole("button", { name: "Change task status, To do" })
      .focus(),
  );
  await user.keyboard("{End}{Enter}");
  expect(save).toHaveBeenCalledWith(notes[2], null);
  expect(
    screen.getByRole("button", {
      name: /Open message in Riverside \/ Move day: Handover/,
    }),
  ).toHaveFocus();
});

it("refuses cross-project and external drops, accepts the folded cell in the task's own row", async () => {
  const save = vi.fn(async () => {});
  render(<BoardFixture save={save} view={{ ...defaultView, grouped: true }} />);
  const transfer = new Map<string, string>();
  const dataTransfer = {
    setData: (k: string, v: string) => transfer.set(k, v),
    getData: (k: string) => transfer.get(k),
    setDragImage: vi.fn(),
  };
  const grip = screen.getByRole("button", { name: "Move task: Deposit" });
  const wrong = screen.getByRole("region", { name: "Website, Done, 1" });
  const right = screen.getByRole("region", { name: "Riverside, Done, 0" });
  fireEvent.drop(right, { dataTransfer });
  fireEvent.dragStart(grip, { dataTransfer });
  fireEvent.dragOver(wrong, { dataTransfer });
  fireEvent.drop(wrong, { dataTransfer });
  expect(save).not.toHaveBeenCalled();
  fireEvent.dragStart(grip, { dataTransfer });
  fireEvent.dragOver(right, { dataTransfer });
  await act(async () => {
    fireEvent.drop(right, { dataTransfer });
  });
  expect(save).toHaveBeenCalledExactlyOnceWith(notes[2], "done");
  expect(screen.getByRole("button", { name: "Done, 2 tasks" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

it("keeps stable tie order after the rail's children are repinned and omits archived branches", () => {
  const second = conversation("packing", "Packing", "r");
  const archived = conversation("archived", "Archive");
  archived.archivedAt = 10;
  const closedChild = conversation("closed", "Old", "r");
  closedChild.archivedAt = 10;
  const orphan = conversation("stale", "Stale child", "archived");
  const tasks = [
    task("Website task", "w", 1),
    task("Z handover", "child", 1),
    task("A handover", "child", 1),
    task("Pack", "packing", 1, { projectId: "r" }),
    task("Excluded", "closed", 1, { projectId: "r" }),
    task("Archived root", "archived", 1),
    task("Archived branch", "stale", 1, { projectId: "archived" }),
    task("Root task", "r", 1),
  ];
  const props = {
    ...boardProps(),
    tasks,
    preferences: { ...defaultView, sort: "date" as const },
  };
  const { rerender } = render(
    <TaskDashboard
      {...props}
      chats={[...chats, second, archived, closedChild, orphan]}
    />,
  );
  expect(cardOrder()).toEqual([
    "Root task",
    "A handover",
    "Z handover",
    "Pack",
    "Website task",
  ]);
  rerender(
    <TaskDashboard
      {...props}
      preferences={{ ...props.preferences, reversed: true }}
      chats={[second, ...chats]}
    />,
  );
  expect(cardOrder()).toEqual([
    "Root task",
    "Pack",
    "A handover",
    "Z handover",
    "Website task",
  ]);
});

it("offers recovery after a failed status save and blocks a second write while the request is pending", async () => {
  const user = userEvent.setup();
  let reject!: (error: Error) => void;
  const save = vi.fn(
    () =>
      new Promise<void>((_resolve, no) => {
        reject = no;
      }),
  );
  const props = boardProps();
  render(<TaskDashboard {...props} onChangeStatus={save} />);
  const card = screen.getByRole("article", { name: "Deposit" });
  act(() =>
    within(card)
      .getByRole("button", { name: "Change task status, To do" })
      .focus(),
  );
  await user.keyboard("{ArrowRight}{Enter}{Enter}");
  expect(save).toHaveBeenCalledExactlyOnceWith(notes[2], "in_progress");
  expect(
    within(card).getByRole("toolbar", { name: "Task status" }).parentElement,
  ).toHaveAttribute("aria-busy", "true");
  await act(async () =>
    reject(new Error("The status was changed in another tab.")),
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "The status was changed in another tab.",
  );
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(props.onRetry).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("cancels a drag if the task leaves the current board before the drop", async () => {
  const props = boardProps();
  const { rerender } = render(<TaskDashboard {...props} />);
  const transfer = new Map<string, string>();
  const dataTransfer = {
    setData: (key: string, value: string) => transfer.set(key, value),
    getData: (key: string) => transfer.get(key),
  };
  fireEvent.dragStart(
    screen.getByRole("button", { name: "Move task: Deposit" }),
    { dataTransfer },
  );
  rerender(
    <TaskDashboard
      {...props}
      tasks={notes.filter((task) => task.id !== "Deposit")}
    />,
  );
  const done = screen.getByRole("region", { name: "Done tasks" });
  fireEvent.dragOver(done, { dataTransfer });
  await act(async () => {
    fireEvent.drop(done, { dataTransfer });
  });
  expect(props.onChangeStatus).not.toHaveBeenCalled();
});

it.each(["Deposit", "removed"])(
  "consumes the single pending return to a card or its fallback (%s)",
  (sourceId) => {
    const consumed = vi.fn();
    function Returning({ visible }: { visible: boolean }) {
      const [pending, setPending] = useState<string | undefined>(sourceId);
      return (
        <>
          <button>Navigation</button>
          <TaskDashboard
            {...boardProps()}
            visible={visible}
            returnFocusId={pending}
            onReturnFocusRestored={() => {
              setPending(undefined);
              consumed();
            }}
          />
        </>
      );
    }
    const { rerender } = render(<Returning visible={false} />);
    rerender(<Returning visible />);
    const target =
      sourceId === "Deposit"
        ? screen.getByRole("button", {
            name: "Open message in Riverside / Main: Deposit",
          })
        : screen.getByRole("heading", { name: "Dashboard" });
    expect(target).toHaveFocus();
    expect(consumed).toHaveBeenCalledOnce();
    const navigation = screen.getByRole("button", { name: "Navigation" });
    act(() => navigation.focus());
    rerender(<Returning visible={false} />);
    rerender(<Returning visible />);
    expect(navigation).toHaveFocus();
    expect(consumed).toHaveBeenCalledOnce();
  },
);

it("sends each preference change independently and always couples the sort with its direction", () => {
  const props = boardProps();
  const prefs = {
    ...defaultView,
    sort: "date" as const,
    reversed: true,
    grouped: true,
  };
  render(<TaskDashboard {...props} preferences={prefs} />);
  fireEvent.pointerEnter(screen.getByRole("button", { name: "Sort" }));
  fireEvent.click(screen.getByRole("button", { name: "Attention" }));
  expect(props.onPreferences).toHaveBeenLastCalledWith({
    sort: "attention",
    reversed: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Date" }));
  expect(props.onPreferences).toHaveBeenLastCalledWith({
    sort: "date",
    reversed: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Default" }));
  expect(props.onPreferences).toHaveBeenLastCalledWith({
    sort: "default",
    reversed: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "View" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Compact view" }));
  expect(props.onPreferences).toHaveBeenLastCalledWith({ compact: true });
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Split rows by project" }),
  );
  expect(props.onPreferences).toHaveBeenLastCalledWith({ grouped: false });
});

it("renders Markdown as a static, compact source preview without loading links or images", () => {
  const props = boardProps();
  const body =
    "**Approve** the *revised* `brief` and [read the draft](https://example.test/brief).\n\n- [x] File ![the sketch](https://example.test/private-drawing.png)\n\n<script>alert('never')</script>";
  const message = task("markdown", "child", 10, { body });
  render(<TaskDashboard {...props} tasks={[message]} />);
  const card = screen.getByRole("article");
  expect(card.querySelector("strong")).toHaveTextContent("Approve");
  expect(card.querySelector("em")).toHaveTextContent("revised");
  expect(card.querySelector("code")).toHaveTextContent("brief");
  expect(card).toHaveTextContent("the sketch");
  expect(card).not.toHaveTextContent("https://");
  expect(card).not.toHaveTextContent("alert('never')");
  expect(card.querySelector("a,img,input,script,iframe")).toBeNull();
  const source = within(card).getByRole("button", {
    name: /^Open message in Riverside \/ Move day: Approve the revised brief/,
  });
  fireEvent.click(source);
  expect(props.onOpenSource).toHaveBeenCalledExactlyOnceWith(message);
  expect(props.onChangeStatus).not.toHaveBeenCalled();
});

it("removes already visible source names from project cards and subdivides only matching conversations", () => {
  const props = boardProps();
  const packing = conversation("pack", "Packing", "r");
  const extra = task("Pack books", "pack", 7, { projectId: "r" });
  const items = [...notes, extra];
  const ordered = [packing, ...chats];
  const { rerender } = render(
    <TaskDashboard {...props} chats={ordered} tasks={items} />,
  );
  const main = () => screen.getByRole("article", { name: "Deposit" });
  const child = () => screen.getByRole("article", { name: "Handover" });
  expect(main()).toHaveTextContent("Riverside / Main");
  expect(child()).toHaveTextContent("Riverside / Move day");
  const grouped = { ...defaultView, grouped: true };
  rerender(
    <TaskDashboard
      {...props}
      chats={ordered}
      tasks={items}
      preferences={grouped}
    />,
  );
  expect(main().querySelector(".board-card-path")).toBeNull();
  expect(child()).toHaveTextContent("Move day");
  expect(child().querySelector(".board-card-path")).toHaveTextContent(
    /^Move day$/,
  );
  rerender(
    <TaskDashboard
      {...props}
      chats={ordered}
      tasks={items}
      preferences={{ ...grouped, subthreads: true }}
    />,
  );
  const root = screen.getByRole("region", { name: "Riverside tasks" });
  expect(
    within(root)
      .getAllByRole("heading", { level: 4 })
      .map((h) => h.textContent),
  ).toEqual(["Main", "Packing", "Move day"]);
  expect(
    within(root).getByRole("region", { name: "Riverside / Packing tasks" }),
  ).toContainElement(screen.getByRole("article", { name: "Pack books" }));
  expect(child().querySelector(".board-card-path")).toBeNull();
  expect(
    within(child()).getByRole("button", {
      name: "Open message in Riverside / Move day: Handover",
    }),
  ).toBeInTheDocument();
  rerender(
    <TaskDashboard
      {...props}
      chats={ordered}
      tasks={items}
      preferences={{ ...grouped, subthreads: true }}
      scope="child"
    />,
  );
  expect(
    within(screen.getByRole("region", { name: "Riverside tasks" }))
      .getAllByRole("heading", { level: 4 })
      .map((h) => h.textContent),
  ).toEqual(["Move day"]);
});

it("pages Done once across nested rows and rejects a drop into a sibling's cell", async () => {
  const user = userEvent.setup();
  const completions = Array.from({ length: 23 }, (_, i) =>
    task("Finished " + i, i % 2 === 0 ? "r" : "child", i, {
      taskStatus: "done",
    }),
  );
  const save = vi.fn(async () => {});
  render(
    <BoardFixture
      tasks={[...notes, ...completions]}
      view={{ ...defaultView, grouped: true, subthreads: true }}
      save={save}
    />,
  );
  const done = screen.getByRole("button", { name: "Done, 24 tasks" });
  expect(done).toHaveAttribute("aria-expanded", "false");
  const grip = screen.getByRole("button", { name: "Move task: Handover" });
  const transfer = new Map<string, string>();
  const dataTransfer = {
    setData: (k: string, v: string) => transfer.set(k, v),
    getData: (k: string) => transfer.get(k),
  };
  fireEvent.dragStart(grip, { dataTransfer });
  fireEvent.drop(
    screen.getByRole("region", { name: "Riverside / Main, Done, 12" }),
    { dataTransfer },
  );
  expect(save).not.toHaveBeenCalled();
  const own = screen.getByRole("region", {
    name: "Riverside / Move day, Done, 11",
  });
  fireEvent.dragStart(grip, { dataTransfer });
  await act(async () => fireEvent.drop(own, { dataTransfer }));
  expect(save).toHaveBeenCalledExactlyOnceWith(notes[1], "done");
  await user.click(screen.getByRole("button", { name: "Done, 25 tasks" }));
  const doneCards = () =>
    screen
      .getAllByRole("region", { name: /, Done, \d+$/ })
      .flatMap((cell) => within(cell).queryAllByRole("article"));
  expect(doneCards()).toHaveLength(20);
  await user.click(screen.getByRole("button", { name: "Show 5 more" }));
  expect(doneCards()).toHaveLength(25);
  expect(screen.queryByRole("button", { name: /Show .+ more/ })).toBeNull();
});

it.each([false, true])(
  "keeps expanded Done, page and scroll when returning to the same scope (grouped=%s)",
  async (grouped) => {
    const user = userEvent.setup();
    const props = boardProps();
    const preferences = { ...defaultView, grouped, subthreads: grouped };
    const tasks = Array.from({ length: 53 }, (_, i) =>
      task("Completion " + i, i % 3 === 0 ? "w" : "child", i, {
        taskStatus: "done",
      }),
    );
    const board = (
      visible: boolean,
      scope: string | null,
      items: DashboardTask[],
    ) => (
      <TaskDashboard
        {...props}
        tasks={items}
        scope={scope}
        preferences={preferences}
        visible={visible}
      />
    );
    const { container, rerender } = render(board(true, null, tasks));
    await user.click(screen.getByRole("button", { name: "Done, 53 tasks" }));
    await user.click(screen.getByRole("button", { name: "Show 20 more" }));
    const scroll = () =>
      container.querySelector<HTMLElement>(
        grouped
          ? ".board-lanes"
          : '.board-lane[data-lane="done"] .board-lane-list',
      )!;
    scroll().scrollTop = 200;
    rerender(board(false, null, tasks));
    const updated = [
      ...tasks,
      task("Another completion", "w", 54, { taskStatus: "done" }),
    ];
    rerender(board(true, null, updated));
    expect(
      screen.getByRole("button", { name: "Done, 54 tasks" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("article")).toHaveLength(40);
    expect(scroll().scrollTop).toBe(200);
    rerender(board(true, "r", updated));
    expect(screen.getAllByRole("article")).toHaveLength(20);
    expect(scroll().scrollTop).toBe(0);
  },
);

it("keeps an HTML-only or image-only original message reachable", () => {
  const props = boardProps();
  const tasks = [
    task("html", "r", 1, { body: "<script>alert('private')</script>" }),
    task("pic", "r", 2, { body: "![](https://example.test/private.jpg)" }),
  ];
  render(<TaskDashboard {...props} tasks={tasks} />);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Open message in Riverside / Main: Message",
    }),
  );
  expect(props.onOpenSource).toHaveBeenLastCalledWith(tasks[0]);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Open message in Riverside / Main: Image",
    }),
  );
  expect(props.onOpenSource).toHaveBeenLastCalledWith(tasks[1]);
  expect(document.querySelector("img")).toBeNull();
});

it("keeps original Markdown headings out of the board outline and isolates repeated footnote IDs", () => {
  const body = "# Paper stock\n\nConsider the finish[^1].\n\n[^1]: Uncoated.";
  render(
    <TaskDashboard
      {...boardProps()}
      tasks={[
        task("first", "r", 1, { body }),
        task("second", "child", 2, { body }),
      ]}
    />,
  );
  expect(screen.queryByRole("heading", { name: "Paper stock" })).toBeNull();
  expect(
    screen.getAllByText("Paper stock").every((el) => el.tagName === "STRONG"),
  ).toBe(true);
  const ids = Array.from(
    document.querySelectorAll(".board-card-excerpt [id]"),
    (el) => el.id,
  );
  expect(new Set(ids).size).toBe(ids.length);
});
