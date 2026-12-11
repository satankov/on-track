import { z } from "zod";

export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_NAMES: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

const nullableTaskStatus = z.enum(TASK_STATUSES).nullable();

export const taskStatusChangeSchema = z.strictObject({
  expected: nullableTaskStatus,
  status: nullableTaskStatus,
});
export type TaskStatusChange = z.infer<typeof taskStatusChangeSchema>;

/** Only older note sources omit the status field and use the built-in label. */
export function taskStatusOf(note: {
  taskStatus?: TaskStatus | null;
  labels?: readonly string[];
}): TaskStatus | null {
  if (note.taskStatus !== undefined) return note.taskStatus;
  return note.labels?.includes("todo") ? "todo" : null;
}
