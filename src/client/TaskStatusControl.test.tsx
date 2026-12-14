// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TaskStatusControl, TaskStatusFilter } from "./TaskStatusControl.js";
import { MessagePopover } from "./MessagePopover.js";
import type { TaskStatus } from "../domain/task-status.js";

afterEach(() => vi.unstubAllGlobals());

function MessageFixture({ initial = "in_progress" }: { initial?: TaskStatus }) {
  const [status, setStatus] = useState<TaskStatus | null>(initial);
  return (
    <div className="message-row">
      <div className="message-labels">
        <TaskStatusControl
          placement="message"
          status={status}
          onChange={setStatus}
        />
        <span className="message-label">Vendor</span>
      </div>
      <button aria-label="Change labels">Labels</button>
    </div>
  );
}

it("browses without saving, confirms one state, restores focus on Escape and after removal", async () => {
  const user = userEvent.setup();
  render(<MessageFixture />);
  await user.tab();
  const toolbar = screen.getByRole("toolbar", { name: "Task status" });
  const progress = within(toolbar).getByRole("button", { name: "In progress" });
  const done = within(toolbar).getByRole("button", { name: "Done" });
  expect(progress).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(done).toHaveFocus();
  expect(progress).toHaveAttribute("aria-pressed", "true");
  await user.keyboard("{Enter}");
  expect(done).toHaveAttribute("aria-pressed", "true");
  await user.keyboard("{Escape}");
  const changed = screen.getByRole("button", {
    name: "Change task status, Done",
  });
  expect(changed).toHaveFocus();
  expect(changed).toHaveAttribute("aria-expanded", "false");
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("button", { name: "To do" })).toHaveFocus();
  await user.keyboard("{End}{Enter}");
  expect(screen.getByRole("button", { name: "Change labels" })).toHaveFocus();
  expect(screen.getByText("Vendor")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Change task status/ }),
  ).toBeNull();
});

it("reveals on pointer entry, preserves the state on first-click and folds on exit after a pointer choice", () => {
  const change = vi.fn();
  render(
    <TaskStatusControl
      placement="message"
      status="in_progress"
      onChange={change}
    />,
  );
  const zone = screen.getByRole("button", {
    name: "Change task status, In progress",
  }).parentElement!;
  fireEvent.pointerEnter(zone, {
    pointerType: "mouse",
    clientX: 4,
    clientY: 5,
  });
  const toDo = screen.getByRole("button", { name: "To do" });
  fireEvent.click(toDo, { detail: 1 });
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Done" }), { detail: 1 });
  expect(change).toHaveBeenCalledExactlyOnceWith("done");
  fireEvent.pointerLeave(zone, { pointerType: "mouse" });
  expect(screen.queryByRole("toolbar")).toBeNull();

  fireEvent.pointerEnter(zone, {
    pointerType: "mouse",
    clientX: 4,
    clientY: 5,
  });
  const clear = screen.getByRole("button", { name: "Clear task status" });
  fireEvent.pointerMove(clear, {
    pointerType: "mouse",
    clientX: 98,
    clientY: 5,
  });
  fireEvent.pointerDown(clear, { pointerType: "mouse" });
  fireEvent.pointerUp(clear, { pointerType: "mouse" });
  fireEvent.click(clear, { detail: 1 });
  expect(change).toHaveBeenLastCalledWith(null);
});

it("dismisses a hovered filter with Escape while the keyboard stays on a different control", () => {
  render(
    <>
      <button>All</button>
      <TaskStatusFilter selected={[]} count={2} onSelect={() => {}} />
    </>,
  );
  const all = screen.getByRole("button", { name: "All" });
  act(() => all.focus());
  const tasks = screen.getByRole("button", { name: "Tasks, 2" });
  fireEvent.pointerEnter(tasks.parentElement!, { pointerType: "mouse" });
  expect(screen.getByRole("toolbar", { name: "Filter tasks" })).toBeVisible();
  fireEvent.keyDown(all, { key: "Escape" });
  expect(screen.queryByRole("toolbar")).toBeNull();
  expect(all).toHaveFocus();
  expect(tasks).toHaveAttribute("aria-expanded", "false");
});

it("keeps pending writes single and a read-only message unmodifiable", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  const view = render(
    <TaskStatusControl
      placement="panel"
      status={null}
      busy
      onChange={change}
    />,
  );
  await user.tab();
  await user.keyboard("{Enter}");
  expect(change).not.toHaveBeenCalled();
  view.rerender(<TaskStatusControl placement="message" status="in_progress" />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("In progress")).toBeInTheDocument();
});

it("keeps keyboard focus inside the picker when its clear button disappears", async () => {
  function Picker() {
    const [status, setStatus] = useState<TaskStatus | null>("done");
    return (
      <TaskStatusControl
        placement="panel"
        status={status}
        onChange={setStatus}
      />
    );
  }
  const user = userEvent.setup();
  render(<Picker />);
  await user.tab();
  await user.keyboard("{End} ");
  expect(screen.getByRole("button", { name: "To do" })).toHaveFocus();
  expect(
    screen.queryByRole("button", { name: "Clear task status" }),
  ).toBeNull();
});

it("returns pointer focus from a removed clear button and respects focus moved during the save", async () => {
  const user = userEvent.setup();
  function panel(status: TaskStatus | null) {
    return (
      <>
        <TaskStatusControl
          placement="panel"
          status={status}
          onChange={() => {}}
        />
        <button>Another action</button>
      </>
    );
  }
  const view = render(panel("done"));
  await user.click(screen.getByRole("button", { name: "Clear task status" }));
  view.rerender(panel(null));
  expect(screen.getByRole("button", { name: "To do" })).toHaveFocus();
  view.rerender(panel("todo"));
  await user.click(screen.getByRole("button", { name: "Clear task status" }));
  await user.click(screen.getByRole("button", { name: "Another action" }));
  view.rerender(panel(null));
  expect(screen.getByRole("button", { name: "Another action" })).toHaveFocus();
});

it("focuses an ordinary label when clearing the last status removes the disabled task family's picker row", async () => {
  function Picker() {
    const [status, setStatus] = useState<TaskStatus | null>("done");
    return (
      <div className="message-label-popover">
        {status && (
          <TaskStatusControl
            placement="panel"
            status={status}
            onChange={setStatus}
          />
        )}
        <label>
          <input type="checkbox" />
          Pin
        </label>
      </div>
    );
  }
  const user = userEvent.setup();
  render(<Picker />);
  await user.tab();
  await user.keyboard("{End}{Enter}");
  expect(screen.getByRole("checkbox", { name: "Pin" })).toHaveFocus();
});

it("shows the full status row on opening the picker and returns focus to Labels on Escape", async () => {
  const user = userEvent.setup();
  render(
    <MessagePopover label="Change labels" icon="Labels">
      {() => (
        <TaskStatusControl
          placement="panel"
          status={null}
          onChange={() => {}}
        />
      )}
    </MessagePopover>,
  );
  await user.tab();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "To do" })).toHaveFocus();
  expect(screen.getByRole("toolbar", { name: "Task status" })).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("button", { name: "Change labels" })).toHaveFocus();
  expect(screen.queryByRole("toolbar")).toBeNull();
});

it("clicks or activates the Tasks row to select all statuses and uses arrows to reach a specific status", async () => {
  const user = userEvent.setup();
  const choose = vi.fn();
  render(<TaskStatusFilter selected={[]} count={3} onSelect={choose} />);
  const row = screen.getByRole("button", { name: "Tasks, 3" });
  await user.tab();
  expect(row).toHaveFocus();
  expect(screen.getByRole("toolbar", { name: "Filter tasks" })).toBeVisible();
  expect(choose).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(choose).toHaveBeenCalledExactlyOnceWith("tasks", false);
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("button", { name: "To do" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(row).toHaveFocus();
  await user.click(row);
  expect(choose).toHaveBeenCalledTimes(2);
});

it("exposes each selected filter separately and forwards native pointer and keyboard modifiers", () => {
  const choose = vi.fn();
  const triggerRef = createRef<HTMLButtonElement>();
  const view = render(
    <TaskStatusFilter
      selected={["todo", "done"]}
      count={3}
      onSelect={choose}
      triggerRef={triggerRef}
    />,
  );
  expect(triggerRef.current).toHaveAccessibleName("Tasks, To do or Done, 3");
  act(() => triggerRef.current!.focus());
  const toolbar = screen.getByRole("toolbar", { name: "Filter tasks" });
  expect(
    within(toolbar)
      .getAllByRole("button")
      .map((n) => n.textContent),
  ).toEqual(["To do", "In progress", "Done"]);
  expect(
    within(toolbar).getAllByRole("button", { pressed: true }),
  ).toHaveLength(2);
  const key = /Mac/i.test(navigator.platform || navigator.userAgent)
    ? "metaKey"
    : "ctrlKey";
  const progress = within(toolbar).getByRole("button", { name: "In progress" });
  fireEvent.keyDown(progress, { key: "Enter", [key]: true });
  expect(choose).toHaveBeenLastCalledWith("in_progress", true);
  fireEvent.click(progress, { [key]: true });
  expect(choose).toHaveBeenLastCalledWith("in_progress", true);
  fireEvent.click(progress);
  expect(choose).toHaveBeenLastCalledWith("in_progress", false);
  view.rerender(
    <TaskStatusFilter
      selected={["in_progress"]}
      count={1}
      onSelect={choose}
      triggerRef={triggerRef}
    />,
  );
  expect(triggerRef.current).toHaveAccessibleName("Tasks, In progress, 1");
});
