import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import type { DashboardPreferences } from "../domain/preferences.js";
import {
  TASK_STATUSES,
  TASK_STATUS_NAMES,
  type TaskStatus,
} from "../domain/task-status.js";
import type { Chat, DashboardTask } from "../domain/types.js";
import {
  dashboardOrder,
  dashboardRows,
  type DashboardRow,
} from "./dashboard-order.js";
import { DashboardExcerpt } from "./DashboardExcerpt.js";
import { DashboardToolbar } from "./DashboardToolbar.js";
import { TaskStatusControl } from "./TaskStatusControl.js";
import { TaskStatusGlyph } from "./TaskStatusGlyph.js";
import "./task-dashboard.css";

interface DashboardProps {
  chats: Chat[];
  tasks: DashboardTask[];
  scope: string | null;
  onClearScope: () => void;
  preferences: DashboardPreferences;
  onPreferences: (patch: Partial<DashboardPreferences>) => void;
  onOpenSource: (task: DashboardTask) => void;
  onChangeStatus: (
    task: DashboardTask,
    status: TaskStatus | null,
  ) => Promise<void>;
  loading: boolean;
  error: string;
  onRetry: () => void;
  returnFocusId?: string;
  onReturnFocusRestored?: () => void;
  visible?: boolean;
}

function attachmentExcerpt(task: DashboardTask) {
  return (
    (task.firstFilename ?? "Message") +
    (task.fileCount > 1 ? " +" + (task.fileCount - 1) : "")
  );
}

type CardProps = Pick<DashboardProps, "onOpenSource"> & {
  task: DashboardTask;
  project: Chat;
  owner: Chat;
  grouping: "flat" | "project" | "subthread";
  sourceId: string;
  busy: boolean;
  moving: boolean;
  onChange: (task: DashboardTask, status: TaskStatus | null) => void;
  onStartDrag: (
    event: DragEvent<HTMLButtonElement>,
    task: DashboardTask,
  ) => void;
  onEndDrag: () => void;
};
function TaskCard({
  task,
  project,
  owner,
  grouping,
  sourceId,
  busy,
  moving,
  onOpenSource,
  onChange,
  onStartDrag,
  onEndDrag,
}: CardProps) {
  const main = owner.id === project.id;
  const source = project.title + " / " + (main ? "Main" : owner.title);
  const path =
    grouping === "flat"
      ? source
      : grouping === "project" && !main
        ? owner.title
        : null;
  const labelId = useId();
  const excerptId = labelId + "-excerpt";
  return (
    <article
      className="board-card"
      aria-labelledby={excerptId}
      data-card-id={task.id}
      data-accent={project.accent}
      data-moving={moving || undefined}
    >
      <button
        id={sourceId}
        className="board-card-source"
        type="button"
        aria-labelledby={labelId + "-action " + excerptId}
        onClick={() => onOpenSource(task)}
      >
        <span className="visually-hidden" id={labelId + "-action"}>
          Open message in {source}:
        </span>
      </button>
      <div className="board-card-excerpt note-body" id={excerptId}>
        {task.body.trim() ? (
          <DashboardExcerpt body={task.body} />
        ) : (
          attachmentExcerpt(task)
        )}
      </div>
      {path && (
        <span className="board-card-path" title={source}>
          {path}
        </span>
      )}
      <div
        className="message-labels board-card-marks"
        role="list"
        aria-label="Task marks"
      >
        <TaskStatusControl
          placement="message"
          status={task.taskStatus}
          busy={busy}
          onChange={(next) => onChange(task, next)}
        />
        {task.attention && (
          <span
            className="message-label message-label--icon-only"
            role="listitem"
            aria-label="Attention"
            title="Attention"
          >
            <span className="attention-dot attention-dot--today" />
          </span>
        )}
      </div>
      <button
        type="button"
        className="board-card-grip"
        draggable={!busy}
        aria-labelledby={labelId + "-move " + excerptId}
        title="Drag to another status or click for status choices"
        onDragStart={(event) => onStartDrag(event, task)}
        onDragEnd={onEndDrag}
        onClick={(event) =>
          event.currentTarget
            .closest("article")
            ?.querySelector<HTMLButtonElement>(".task-status-summary")
            ?.focus()
        }
      >
        <span className="visually-hidden" id={labelId + "-move"}>
          Move task:
        </span>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="currentColor"
        >
          <circle cx="9" cy="6" r="1.5" />
          <circle cx="15" cy="6" r="1.5" />
          <circle cx="9" cy="12" r="1.5" />
          <circle cx="15" cy="12" r="1.5" />
          <circle cx="9" cy="18" r="1.5" />
          <circle cx="15" cy="18" r="1.5" />
        </svg>
      </button>
    </article>
  );
}

const PAGE_SIZE = 20;
const DRAG_TYPE = "application/x-threadstr-task";

export function TaskDashboard({
  chats,
  tasks,
  scope,
  onClearScope,
  preferences,
  onPreferences,
  onOpenSource,
  onChangeStatus,
  loading,
  error,
  onRetry,
  returnFocusId,
  onReturnFocusRestored,
  visible = true,
}: DashboardProps) {
  const id = useId();
  const region = useRef<HTMLElement>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const [page, setPage] = useState({ scope, count: PAGE_SIZE });
  if (page.scope !== scope) setPage({ scope, count: PAGE_SIZE });
  const limit = doneOpen ? page.count : 0;
  const [dragSource, setDragSource] = useState<DashboardTask | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pendingWrite = useRef(false);
  const [announcement, setAnnouncement] = useState("");
  const [writeError, setWriteError] = useState("");
  const pageFocus = useRef<string | undefined>(undefined);
  const afterWrite = useRef<
    | {
        id: string;
        next: TaskStatus | null;
        previous: TaskStatus;
        neighbor?: string;
      }
    | undefined
  >(undefined);
  const returnedTo = useRef<string | undefined>(undefined);
  const { conversations, projects, children, lanes } = useMemo(
    () =>
      dashboardOrder(
        chats,
        tasks,
        scope,
        preferences.sort,
        preferences.reversed,
      ),
    [chats, tasks, scope, preferences.sort, preferences.reversed],
  );
  const nested = preferences.grouped && preferences.subthreads;
  const groups = useMemo(() => {
    if (!preferences.grouped) return null;
    const rows = dashboardRows(lanes, limit, nested);
    return projects.map((project) => {
      const owners = nested
        ? [project.id, ...(children.get(project.id) ?? [])]
        : [project.id];
      return {
        project,
        sections: owners.flatMap((owner) => {
          const row = rows.get(owner);
          if (!row) return [];
          const title =
            owner === project.id ? "Main" : conversations.get(owner)!.title;
          return [{ owner, title, row }];
        }),
      };
    });
  }, [
    preferences.grouped,
    nested,
    children,
    conversations,
    projects,
    limit,
    lanes,
  ]);
  // A second tab can remove, move, or change the task during a drag.
  const dragging =
    visible && dragSource
      ? lanes[dragSource.taskStatus].find(
          (item) =>
            item.id === dragSource.id && item.chatId === dragSource.chatId,
        )
      : undefined;

  useLayoutEffect(() => {
    region.current
      ?.querySelectorAll(".board-lanes, .board-lane-list")
      .forEach((element) => {
        element.scrollTop = 0;
      });
  }, [
    scope,
    preferences.sort,
    preferences.reversed,
    preferences.grouped,
    nested,
  ]);
  useLayoutEffect(() => {
    if (!returnFocusId) returnedTo.current = undefined;
    if (!visible) {
      afterWrite.current = undefined;
      return;
    }
    const source = (taskId?: string) =>
      taskId ? document.getElementById(id + "-source-" + taskId) : null;
    if (pageFocus.current) {
      source(pageFocus.current)?.focus();
      pageFocus.current = undefined;
    }
    const move = afterWrite.current;
    if (move) {
      const heading = document.getElementById(
        id + "-heading-" + (move.next ?? move.previous),
      );
      const target =
        (move.next && source(move.id)) ||
        (move.next === "done" && heading?.querySelector("button")) ||
        source(move.neighbor) ||
        heading;
      target?.focus();
      afterWrite.current = undefined;
    }
    if (returnFocusId && returnedTo.current !== returnFocusId && !loading) {
      const target =
        source(returnFocusId) ?? document.getElementById(id + "-title");
      target?.focus();
      returnedTo.current = returnFocusId;
      onReturnFocusRestored?.();
    }
  });

  function finishDrag() {
    setDragSource(null);
    setOver(null);
  }
  function startDrag(event: DragEvent<HTMLButtonElement>, task: DashboardTask) {
    if (pendingWrite.current) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(DRAG_TYPE, task.id);
    const card = event.currentTarget.closest("article")!;
    event.dataTransfer.setDragImage?.(
      card,
      Math.min(36, card.offsetWidth / 2),
      18,
    );
    setDragSource(task);
  }
  async function changeStatus(task: DashboardTask, next: TaskStatus | null) {
    if (pendingWrite.current || task.taskStatus === next) return;
    const origin = document
      .getElementById(id + "-source-" + task.id)
      ?.closest("article");
    const neighbor =
      origin?.nextElementSibling?.getAttribute("data-card-id") ??
      origin?.previousElementSibling?.getAttribute("data-card-id") ??
      undefined;
    const previousFocus = document.activeElement;
    const summary =
      origin?.querySelector(".board-card-excerpt")?.textContent?.trim() ||
      attachmentExcerpt(task);
    pendingWrite.current = true;
    setSaving(true);
    setWriteError("");
    try {
      await onChangeStatus(task, next);
      setAnnouncement(
        (next ? "Moved to " + TASK_STATUS_NAMES[next] : "Task status cleared") +
          " · " +
          summary,
      );
      if (
        document.activeElement === previousFocus ||
        document.activeElement === document.body
      )
        afterWrite.current = {
          id: task.id,
          next,
          previous: task.taskStatus,
          neighbor,
        };
    } catch (caught) {
      setWriteError(
        caught instanceof Error
          ? caught.message
          : "The task status could not be updated.",
      );
    } finally {
      pendingWrite.current = false;
      setSaving(false);
    }
  }
  function dropProps(status: TaskStatus, projectId?: string, ownerId?: string) {
    const key = (ownerId ?? projectId ?? "all") + "/" + status;
    const target =
      !!dragging &&
      dragging.taskStatus !== status &&
      (!projectId || dragging.projectId === projectId) &&
      (!ownerId || dragging.chatId === ownerId);
    return {
      "data-target": target || undefined,
      "data-over": (target && over === key) || undefined,
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!target) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(key);
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (
          over === key &&
          !event.currentTarget.contains(
            event.relatedTarget instanceof Node ? event.relatedTarget : null,
          )
        )
          setOver(null);
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!dragSource) return;
        event.preventDefault();
        if (
          target &&
          dragging &&
          event.dataTransfer.getData(DRAG_TYPE) === dragging.id
        )
          void changeStatus(dragging, status);
        finishDrag();
      },
    };
  }
  function card(task: DashboardTask) {
    return (
      <TaskCard
        key={task.id}
        task={task}
        project={conversations.get(task.projectId)!}
        owner={conversations.get(task.chatId)!}
        grouping={
          nested ? "subthread" : preferences.grouped ? "project" : "flat"
        }
        sourceId={id + "-source-" + task.id}
        busy={saving}
        moving={dragging?.id === task.id}
        onOpenSource={onOpenSource}
        onChange={changeStatus}
        onStartDrag={startDrag}
        onEndDrag={finishDrag}
      />
    );
  }
  function heading(status: TaskStatus) {
    const done = status === "done";
    const count = lanes[status].length;
    const label = (
      <>
        <TaskStatusGlyph name={status} />
        <span>{TASK_STATUS_NAMES[status]}</span>
        <span className="history-filter-count">{count}</span>
      </>
    );
    const controls = groups
      ? groups
          .flatMap((group) =>
            group.sections.map((section) => id + "-done-" + section.owner),
          )
          .join(" ")
      : id + "-done";
    return (
      <h2
        key={status}
        tabIndex={-1}
        aria-label={
          TASK_STATUS_NAMES[status] +
          ", " +
          count +
          (count === 1 ? " task" : " tasks")
        }
        id={id + "-heading-" + status}
        className="board-lane-title"
        {...(preferences.grouped ? dropProps(status) : {})}
      >
        {done ? (
          <button
            type="button"
            aria-label={"Done, " + count + (count === 1 ? " task" : " tasks")}
            aria-expanded={doneOpen}
            aria-controls={controls || undefined}
            className="board-done-toggle"
            onClick={() => {
              if (doneOpen) setPage({ scope, count: PAGE_SIZE });
              setDoneOpen(!doneOpen);
            }}
          >
            {label}
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d={doneOpen ? "m3 6 5 5 5-5" : "m6 3 5 5-5 5"} />
            </svg>
          </button>
        ) : (
          label
        )}
      </h2>
    );
  }
  function rowCells(
    project: Chat,
    owner: string,
    label: string,
    row: DashboardRow,
  ) {
    const CellHeading = nested ? "h5" : "h4";
    return (
      <div key={owner} className="board-project-cells">
        {TASK_STATUSES.map((status) => {
          const done = status === "done";
          const count = done ? row.doneCount : row.visible[status].length;
          return (
            <section
              key={status}
              className="board-cell"
              data-lane={status}
              aria-label={
                label + ", " + TASK_STATUS_NAMES[status] + ", " + count
              }
              {...dropProps(status, project.id, nested ? owner : undefined)}
            >
              <CellHeading className="board-cell-title">
                <TaskStatusGlyph name={status} />
                {TASK_STATUS_NAMES[status]}
                <span className="history-filter-count">{count}</span>
              </CellHeading>
              <div
                id={done ? id + "-done-" + owner : undefined}
                hidden={done && !doneOpen}
              >
                {row.visible[status].map(card)}
              </div>
              {done && !doneOpen && (
                <span className="board-folded-count" aria-hidden="true">
                  {count}
                </span>
              )}
            </section>
          );
        })}
      </div>
    );
  }
  const moreCount = Math.min(PAGE_SIZE, lanes.done.length - limit);
  const more = doneOpen && moreCount > 0 && (
    <button
      type="button"
      className="board-show-more"
      onClick={() => {
        pageFocus.current = lanes.done[limit]?.id;
        setPage({ scope, count: limit + PAGE_SIZE });
      }}
    >
      Show {moreCount} more
    </button>
  );
  const empty = !projects.length;
  const selection = scope ? conversations.get(scope) : undefined;
  const project = selection?.projectId
    ? conversations.get(selection.projectId)
    : selection;
  const childCount = selection ? (children.get(selection.id)?.length ?? 0) : 0;
  return (
    <main
      className="task-dashboard"
      ref={region}
      aria-labelledby={id + "-title"}
      data-compact={preferences.compact || undefined}
    >
      <header className="board-header">
        <h1 id={id + "-title"} tabIndex={-1}>
          Dashboard
        </h1>
        {selection && project && (
          <span className="scope-line" role="status">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 5v9a4 4 0 0 0 4 4h9m-4-4 4 4-4 4" />
            </svg>
            <strong>{project.title}</strong>
            <span aria-hidden="true">/</span>
            <span>
              {selection.projectId
                ? selection.title
                : childCount
                  ? `Main + ${childCount} ${childCount === 1 ? "subthread" : "subthreads"}`
                  : "Main"}
            </span>
          </span>
        )}
        <DashboardToolbar
          key={String(visible)}
          preferences={preferences}
          onPreferences={onPreferences}
          scopeTitle={selection?.title ?? null}
          onClearScope={onClearScope}
        />
      </header>
      {(error || writeError) && (
        <div className="board-feedback" role="alert">
          {error || writeError}{" "}
          <button
            type="button"
            onClick={() => {
              setWriteError("");
              onRetry();
            }}
          >
            Retry
          </button>
        </div>
      )}
      {empty && !error && (
        <div className="board-feedback" role="status">
          {loading
            ? "Loading tasks…"
            : scope
              ? "No tasks in this selection."
              : "No tasks in active projects. Set a status on a message in Chats."}
        </div>
      )}
      <div className="visually-hidden" role="status">
        {announcement}
      </div>
      <div
        className="board-lanes"
        data-done-open={doneOpen || undefined}
        data-grouped={preferences.grouped || undefined}
        aria-busy={loading || undefined}
      >
        {groups ? (
          <>
            <div className="board-group-headings">
              {TASK_STATUSES.map(heading)}
            </div>
            {groups.map(({ project, sections }) => (
              <section
                className="board-project"
                key={project.id}
                data-project={project.id}
                data-accent={project.accent}
                aria-label={project.title + " tasks"}
              >
                <h3 className="board-project-title">{project.title}</h3>
                {sections.map(({ owner, title, row }) => {
                  const label = nested
                    ? project.title + " / " + title
                    : project.title;
                  return nested ? (
                    <section
                      key={owner}
                      className="board-owner"
                      data-owner={owner}
                      aria-label={label + " tasks"}
                    >
                      <h4 className="board-owner-title">{title}</h4>
                      {rowCells(project, owner, label, row)}
                    </section>
                  ) : (
                    rowCells(project, owner, label, row)
                  );
                })}
              </section>
            ))}
            {more && <div className="board-group-pagination">{more}</div>}
          </>
        ) : (
          TASK_STATUSES.map((status) => {
            const done = status === "done";
            const shown = done ? lanes.done.slice(0, limit) : lanes[status];
            return (
              <section
                key={status}
                className="board-lane"
                data-lane={status}
                aria-label={TASK_STATUS_NAMES[status] + " tasks"}
                {...dropProps(status)}
              >
                {heading(status)}
                <div
                  className="board-lane-list"
                  id={done ? id + "-done" : undefined}
                  hidden={done && !doneOpen}
                >
                  {shown.map(card)}
                  {done && more}
                </div>
              </section>
            );
          })
        )}
      </div>
    </main>
  );
}
