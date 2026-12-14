import { TASK_STATUSES, type TaskStatus } from "../domain/task-status.js";
import type { DashboardPreferences } from "../domain/preferences.js";
import type { Chat, DashboardTask } from "../domain/types.js";

type TaskLanes = Record<TaskStatus, DashboardTask[]>;
function emptyLanes(): TaskLanes {
  return { todo: [], in_progress: [], done: [] };
}

/** Chats arrive in the same pin/activity order used to render the project rail. */
export function dashboardOrder(
  chats: Chat[],
  tasks: DashboardTask[],
  scope: string | null,
  sort: DashboardPreferences["sort"],
  reversed: boolean,
) {
  const conversations = new Map(chats.map((chat) => [chat.id, chat]));
  const roots = chats.filter(
    (chat) => !chat.projectId && chat.archivedAt == null,
  );
  const children = new Map<string, string[]>();
  for (const chat of chats) {
    if (!chat.projectId || chat.archivedAt != null) continue;
    const siblings = children.get(chat.projectId) ?? [];
    siblings.push(chat.id);
    children.set(chat.projectId, siblings);
  }
  const rank = new Map<string, number>();
  for (const root of roots) {
    rank.set(root.id, rank.size);
    for (const child of children.get(root.id) ?? []) rank.set(child, rank.size);
  }
  const lanes = emptyLanes();
  const matchingProjects = new Set<string>();
  for (const task of tasks) {
    if (!rank.has(task.chatId)) continue;
    if (scope && task.projectId !== scope && task.chatId !== scope) continue;
    lanes[task.taskStatus].push(task);
    matchingProjects.add(task.projectId);
  }
  function compare(a: DashboardTask, b: DashboardTask) {
    const date = a.createdAt - b.createdAt;
    let priority = 0;
    if (sort === "date") priority = -date;
    if (sort === "attention")
      priority = Number(b.attention) - Number(a.attention);
    return (
      (reversed ? -priority : priority) ||
      rank.get(a.chatId)! - rank.get(b.chatId)! ||
      date ||
      a.id.localeCompare(b.id)
    );
  }
  for (const status of TASK_STATUSES) lanes[status].sort(compare);
  return {
    conversations,
    projects: roots.filter((root) => matchingProjects.has(root.id)),
    children,
    lanes,
  };
}

export interface DashboardRow {
  visible: TaskLanes;
  doneCount: number;
}

/** The completion page is selected globally before splitting it by project or conversation. */
export function dashboardRows(
  lanes: TaskLanes,
  doneLimit: number,
  subthreads: boolean,
) {
  const rows = new Map<string, DashboardRow>();
  for (const status of TASK_STATUSES) {
    lanes[status].forEach((task, index) => {
      const owner = subthreads ? task.chatId : task.projectId;
      let row = rows.get(owner);
      if (!row) {
        row = { visible: emptyLanes(), doneCount: 0 };
        rows.set(owner, row);
      }
      if (status === "done") {
        row.doneCount++;
        if (index >= doneLimit) return;
      }
      row.visible[status].push(task);
    });
  }
  return rows;
}
