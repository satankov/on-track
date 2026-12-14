// @vitest-environment jsdom
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Chat } from "../domain/types.js";
import type { DateRange } from "../domain/workspace-search.js";
import { DateFilter } from "./DateFilter.js";
import { WorkspaceSearch } from "./WorkspaceSearch.js";

const root: Chat = {
  id: "a",
  title: "Sketches",
  projectId: null,
  accent: "iris",
  enabledLabels: [],
  manualAlert: false,
  collapseLongMessages: true,
  createdAt: 1,
  updatedAt: 2,
  pinnedAt: 2,
  archivedAt: null,
  nextAttentionAt: null,
  latestAttentionAt: null,
};
const child = {
  ...root,
  id: "b",
  projectId: "a",
  title: "Prints",
  archivedAt: 3,
  pinnedAt: null,
};
const chats = [root, child];
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const day = (n: number) => new Date(2026, 11, n).getTime();
const range = { from: day(7), until: day(12) };
afterEach(() => vi.useRealTimers());

describe("calendar in Chats", () => {
  function Picker({
    apply,
    initial,
  }: {
    apply: (next?: DateRange) => void;
    initial?: DateRange;
  }) {
    const [current, set] = useState(initial);
    return (
      <DateFilter
        disabled={false}
        range={current}
        onChange={(next) => {
          set(next);
          apply(next);
        }}
      >
        <input aria-label="Outside" />
      </DateFilter>
    );
  }
  it("uses local midnights for the whole selection and only commits Apply", () => {
    vi.useFakeTimers({ now: day(14) });
    const apply = vi.fn();
    render(<Picker apply={apply} />);
    fireEvent.click(button("Filter by date"));
    expect(button("December 14, 2026")).toHaveFocus();
    fireEvent.click(button("December 7, 2026"));
    fireEvent.mouseEnter(button("December 11, 2026"));
    expect(button("Apply")).toBeDisabled();
    fireEvent.click(button("December 11, 2026"));
    fireEvent.click(button("Apply"));
    expect(apply).toHaveBeenCalledWith(range);
    expect(button(/Change date filter/)).toHaveTextContent("Dec 7–11");
    expect(button(/Change date filter/)).toHaveFocus();
    fireEvent.click(button(/Change date filter/));
    fireEvent.click(button(/^To/));
    fireEvent.click(button("December 7, 2026"));
    fireEvent.click(button("Cancel"));
    expect(button(/Change date filter/)).toHaveTextContent("Dec 7–11");
    fireEvent.click(button(/Change date filter/));
    fireEvent.click(button(/^From/));
    fireEvent.click(button("December 11, 2026"));
    fireEvent.click(button("Apply"));
    expect(button(/Change date filter/)).toHaveTextContent(/^Dec 11$/);
    expect(apply).toHaveBeenLastCalledWith({ from: day(11), until: day(12) });
    fireEvent.click(button("Clear date filter"));
    expect(apply).toHaveBeenLastCalledWith(undefined);
    expect(button("Filter by date")).toHaveFocus();
  });
  it("navigates across years, supports Escape and closes on outside focus", () => {
    vi.useFakeTimers({ now: day(14) });
    const apply = vi.fn();
    render(<Picker apply={apply} initial={range} />);
    fireEvent.click(button(/Change date filter/));
    fireEvent.click(button("Previous month"));
    fireEvent.click(button("Next month"));
    fireEvent.keyDown(button("December 7, 2026"), {
      key: "PageUp",
      shiftKey: true,
    });
    expect(button("December 7, 2025")).toHaveFocus();
    fireEvent.keyDown(button("December 7, 2025"), {
      key: "PageDown",
      shiftKey: true,
    });
    fireEvent.click(button("December 31, 2026"));
    fireEvent.keyDown(button("December 31, 2026"), { key: "ArrowRight" });
    expect(button("January 1, 2027")).toHaveFocus();
    fireEvent.click(button("January 1, 2027"));
    fireEvent.click(button("Apply"));
    expect(apply).toHaveBeenCalledWith({ from: day(31), until: day(33) });
    expect(button(/Change date filter/)).toHaveTextContent(
      "Dec 31, 2026 – Jan 1, 2027",
    );
    fireEvent.click(button(/Change date filter/));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(button(/Change date filter/)).toHaveFocus();
    fireEvent.click(button(/Change date filter/));
    fireEvent.pointerDown(screen.getByLabelText("Outside"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

it("shows only matching titles, waits for the index and pages hits with the same dates", async () => {
  vi.useFakeTimers();
  const onOpen = vi.fn();
  const hit = {
    id: "n",
    chatId: "b",
    createdAt: day(8),
    excerpt: "Sketches for the cover",
    sender: "Ada",
  };
  const next = { id: hit.id, createdAt: hit.createdAt };
  const searchMessages = vi
    .fn()
    .mockResolvedValueOnce({ indexing: true, indexed: 104, hits: [] })
    .mockResolvedValueOnce({ hits: [hit], next })
    .mockResolvedValueOnce({
      hits: [
        { ...hit, id: "older", createdAt: day(7), filename: "Sketches.pdf" },
      ],
    });
  const api = {
    matchingChats: vi.fn().mockResolvedValue(["b"]),
    searchMessages,
  };
  await act(async () => {
    render(
      <WorkspaceSearch
        api={api}
        range={range}
        onRange={vi.fn()}
        chats={chats}
        visible
        disabled={false}
        onOpen={onOpen}
      >
        {(_, results) => <nav id="workspace-project-list">{results}</nav>}
      </WorkspaceSearch>,
    );
  });
  const field = screen.getByRole("searchbox");
  fireEvent.change(field, { target: { value: "Sketches" } });
  expect(screen.queryByRole("button", { name: "Open Sketches" })).toBeNull();
  const title = button("Open Sketches / Prints");
  fireEvent.keyDown(field, { key: "ArrowDown" });
  expect(title).toHaveFocus();
  fireEvent.keyDown(title, { key: "ArrowUp" });
  expect(field).toHaveFocus();
  await act(async () => vi.advanceTimersByTimeAsync(150));
  expect(screen.getByText("104 messages indexed")).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(80));
  const messages = within(
    screen.getByRole("region", { name: "Matching messages" }),
  );
  const result = messages.getByRole("button", { name: /Ada/ });
  fireEvent.keyDown(title, { key: "ArrowDown" });
  expect(result).toHaveFocus();
  fireEvent.click(result);
  expect(onOpen).toHaveBeenCalledWith("b", "n");
  fireEvent.click(button("Show more"));
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(searchMessages).toHaveBeenLastCalledWith(
    { query: "Sketches", range, before: next },
    expect.any(AbortSignal),
  );
  expect(messages.getAllByRole("button")).toHaveLength(2);
  fireEvent.keyDown(field, { key: "Escape" });
  expect(field).toHaveValue("");
});

it("recovers from a failed date read and keeps the clear action in the empty state", async () => {
  const api = {
    matchingChats: vi
      .fn()
      .mockRejectedValueOnce(Error("offline"))
      .mockResolvedValue([]),
    searchMessages: vi.fn(),
  };
  const clear = vi.fn();
  render(
    <WorkspaceSearch
      api={api}
      range={range}
      onRange={clear}
      chats={chats}
      visible
      disabled={false}
      onOpen={vi.fn()}
    >
      {(_, results) => results}
    </WorkspaceSearch>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("No chats in this range")).toBeVisible();
  fireEvent.click(button("Clear date filter"));
  expect(clear).toHaveBeenCalledWith(undefined);
});
