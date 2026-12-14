import { expect, it } from "vitest";
import {
  additiveModifier,
  filterKey,
  isApplePlatform,
  matchesHistoryFilter,
  describeHistoryFilter,
  reconcileHistoryFilters,
  selectFilter,
} from "./history-filters.js";

it("selects every tracked message from Tasks and toggles the family with the desktop modifier", () => {
  const tasks = selectFilter(["label:pin"], "tasks");
  expect(tasks).toEqual(["task:todo", "task:in_progress", "task:done"]);
  expect(describeHistoryFilter(tasks, () => "")).toBe("Tasks");
  expect(
    matchesHistoryFilter(tasks, { taskStatus: null, labels: [] }, false, false),
  ).toBe(false);
  expect(
    matchesHistoryFilter(
      tasks,
      { taskStatus: "done", labels: [] },
      false,
      false,
    ),
  ).toBe(true);
  const withPin = selectFilter(["label:pin", "task:done"], "tasks", true);
  expect(selectFilter(withPin, "tasks", true)).toEqual(["label:pin"]);
  expect(selectFilter(tasks, "task:done", true)).toEqual([
    "task:todo",
    "task:in_progress",
  ]);
});
it("uses canonical combination keys and clears All independently of modifiers", () => {
  expect(filterKey(["links", "label:pin"])).toBe(
    filterKey(["label:pin", "links", "links"]),
  );
  expect(selectFilter(["links"], "label:pin")).toEqual(["label:pin"]);
  expect(selectFilter(["links"], "label:pin", true)).toEqual([
    "links",
    "label:pin",
  ]);
  expect(selectFilter(["links"], "links", true)).toEqual([]);
  expect(selectFilter(["links"], "all", true)).toEqual([]);
  expect(filterKey([])).toBe("all");
});

it("removes disabled task statuses and keeps the other available filters", () => {
  const filters = selectFilter(
    ["links", "label:pin", "label:risk"],
    "tasks",
    true,
  );
  expect(reconcileHistoryFilters(filters, { enabledLabels: [] })).toEqual([
    "links",
    "label:pin",
  ]);
  expect(
    reconcileHistoryFilters(filters, {
      enabledLabels: ["todo", "risk"],
    }),
  ).toEqual(filters);
});
it.each(["MacIntel", "iPad", "iPhone"])("uses Command on %s", (platform) => {
  const apple = isApplePlatform(platform);
  expect(additiveModifier({ metaKey: true, ctrlKey: false }, apple)).toBe(true);
  expect(additiveModifier({ metaKey: false, ctrlKey: true }, apple)).toBe(
    false,
  );
});
it.each(["Win32", "Linux x86_64"])("uses Control on %s", (platform) => {
  const apple = isApplePlatform(platform);
  expect(additiveModifier({ metaKey: false, ctrlKey: true }, apple)).toBe(true);
  expect(additiveModifier({ metaKey: true, ctrlKey: false }, apple)).toBe(
    false,
  );
});

it("matches any selected status together with every ordinary filter", () => {
  const filters = selectFilter(
    selectFilter(["label:pin"], "task:todo", true),
    "task:in_progress",
    true,
  );
  const note = { taskStatus: "in_progress" as const, labels: ["pin" as const] };
  expect(matchesHistoryFilter(filters, note, false, false)).toBe(true);
  expect(
    matchesHistoryFilter(filters, { ...note, labels: [] }, false, false),
  ).toBe(false);
  expect(
    matchesHistoryFilter(
      filters,
      { ...note, taskStatus: "done" },
      false,
      false,
    ),
  ).toBe(false);
  expect(
    matchesHistoryFilter(filters, { labels: ["pin", "todo"] }, false, false),
  ).toBe(true);
  expect(
    matchesHistoryFilter(
      filters,
      { taskStatus: null, labels: ["pin", "todo"] },
      false,
      false,
    ),
  ).toBe(false);
  expect(describeHistoryFilter(filters, () => "Pin")).toContain(
    "To do or In progress",
  );
});
