import { projectLabels, type Label } from "../domain/labels.js";
import {
  TASK_STATUSES,
  TASK_STATUS_NAMES,
  taskStatusOf,
  type TaskStatus,
} from "../domain/task-status.js";
import type { Chat } from "../domain/types.js";

export type FilterId =
  "attachments" | "links" | `label:${string}` | `task:${TaskStatus}`;
export type HistoryFilter = readonly FilterId[];
export type FilterAction = FilterId | "all" | "tasks";

export function selectedTaskStatuses(filters: HistoryFilter) {
  return TASK_STATUSES.filter((status) => filters.includes(`task:${status}`));
}

export function matchesHistoryFilter(
  filters: HistoryFilter,
  note: Parameters<typeof taskStatusOf>[0],
  hasFiles: boolean,
  hasLinks: boolean,
) {
  const status = taskStatusOf(note);
  const matchesTask = status !== null && filters.includes(`task:${status}`);
  return filters.every((filter) => {
    if (filter.startsWith("task:")) return matchesTask;
    if (filter === "attachments") return hasFiles;
    if (filter === "links") return hasLinks;
    return note.labels?.includes(filter.slice(6)) ?? false;
  });
}

export function describeHistoryFilter(
  filters: HistoryFilter,
  labelName: (id: Label) => string,
) {
  if (!filters.length) return "All messages";
  const statuses = selectedTaskStatuses(filters);
  const names =
    statuses.length === TASK_STATUSES.length
      ? ["Tasks"]
      : statuses.length
        ? [statuses.map((status) => TASK_STATUS_NAMES[status]).join(" or ")]
        : [];
  for (const filter of filters) {
    if (filter === "attachments") names.push("Files");
    else if (filter === "links") names.push("Links");
    else if (filter.startsWith("label:"))
      names.push(labelName(filter.slice(6) as Label));
  }
  return names.join(" + ");
}

export function reconcileHistoryFilters(
  filters: HistoryFilter,
  chat: Pick<Chat, "enabledLabels" | "labelDefinitions">,
): HistoryFilter {
  const enabled = new Set(
    projectLabels(chat)
      .filter((label) => label.enabled)
      .map((label) => label.id),
  );
  return filters.filter((filter) => {
    if (filter.startsWith("task:")) return enabled.has("todo");
    if (filter.startsWith("label:"))
      return filter !== "label:todo" && enabled.has(filter.slice(6) as Label);
    return true;
  });
}

export function filterKey(filters: HistoryFilter): string {
  return filters.length ? JSON.stringify([...new Set(filters)].sort()) : "all";
}

export function selectFilter(
  current: HistoryFilter,
  selected: FilterAction,
  multiple = false,
): HistoryFilter {
  if (selected === "all") return [];
  if (selected === "tasks") {
    const tasks = TASK_STATUSES.map((status) => `task:${status}` as const);
    if (!multiple) return tasks;
    const ordinary = current.filter((value) => !value.startsWith("task:"));
    return tasks.every((value) => current.includes(value))
      ? ordinary
      : [...ordinary, ...tasks];
  }
  if (!multiple) return [selected];
  return current.includes(selected)
    ? current.filter((value) => value !== selected)
    : [...current, selected];
}

export function isApplePlatform(platform: string): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(platform);
}

export function additiveModifier(
  event: { metaKey: boolean; ctrlKey: boolean },
  apple: boolean,
): boolean {
  return apple
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}
