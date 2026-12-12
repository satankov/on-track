import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { DashboardPreferences } from "../domain/preferences.js";

const sortTypes = ["default", "attention", "date"] as const;
type Sort = DashboardPreferences["sort"];
const sortNames: Record<Sort, string> = {
  default: "Default",
  attention: "Attention",
  date: "Date",
};
function sortDescription(sort: Sort, reversed: boolean) {
  if (sort === "date") return reversed ? "Oldest first" : "Newest first";
  if (sort === "attention")
    return reversed ? "Unmarked first" : "Attention first";
  return "Chat order";
}

const shapes = {
  clear: <path d="m6 6 12 12M18 6 6 18" />,
  sort: <path d="M4 6h16M4 12h11M4 18h6" />,
  view: (
    <>
      <path d="M4 7h8m5 0h3M4 17h3m5 0h8" />
      <circle cx="14.5" cy="7" r="2.5" />
      <circle cx="9.5" cy="17" r="2.5" />
    </>
  ),
  default: (
    <>
      <path d="M6.5 4.5h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H10L6 17v-2.6a3 3 0 0 1-2.5-3v-4a3 3 0 0 1 3-2.9Z" />
      <path d="M20.5 9v7a2 2 0 0 1-2 2H17v2l-3.5-2H11" />
    </>
  ),
  date: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.8" />
      <path d="M7.5 3.5v4M16.5 3.5v4M4 10h16" />
    </>
  ),
  down: <path d="M12 5v14m-5-5 5 5 5-5" />,
  up: <path d="M12 19V5m-5 5 5-5 5 5" />,
} satisfies Record<string, ReactNode>;

function ToolIcon({ name }: { name: keyof typeof shapes | "attention" }) {
  if (name === "attention")
    return (
      <span className="label-glyph" aria-hidden="true">
        <span className="attention-dot attention-dot--today" />
      </span>
    );
  return (
    <svg
      className="board-tool-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {shapes[name]}
    </svg>
  );
}

export function DashboardToolbar({
  preferences,
  onPreferences,
  scopeTitle,
  onClearScope,
}: {
  preferences: DashboardPreferences;
  onPreferences: (patch: Partial<DashboardPreferences>) => void;
  scopeTitle: string | null;
  onClearScope: () => void;
}) {
  const id = useId();
  const toolbar = useRef<HTMLDivElement>(null);
  const sort = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const viewTrigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<"sort" | "view" | null>(null);
  const [roving, setRoving] = useState<Sort | null>(null);
  const [reservedWidth, setReservedWidth] = useState(0);
  const keyboard = useRef(false);
  const skipFocus = useRef(false);
  const waitingChoice = useRef<Sort | null>(null);
  const viewChanged = preferences.compact || preferences.grouped;
  const sortState =
    sortNames[preferences.sort] +
    ", " +
    sortDescription(preferences.sort, preferences.reversed);
  const viewState =
    [
      preferences.compact && "Compact view",
      preferences.grouped && "Split rows by project",
      preferences.grouped && preferences.subthreads && "Split by subthread",
    ]
      .filter(Boolean)
      .join(", ") || "Default view";

  function close(restoreSort = false) {
    waitingChoice.current = null;
    keyboard.current = false;
    setOpen(null);
    setRoving(null);
    if (restoreSort) {
      skipFocus.current = true;
      trigger.current?.focus({ preventScroll: true });
      skipFocus.current = false;
    }
  }
  function focusChoice(option: Sort) {
    const button = sort.current?.querySelector<HTMLButtonElement>(
      '[data-sort="' + option + '"]',
    );
    if (button) button.focus({ preventScroll: true });
    else {
      waitingChoice.current = option;
      setOpen("sort");
    }
  }
  useLayoutEffect(() => {
    if (open === "sort" && waitingChoice.current) {
      const choice = waitingChoice.current;
      waitingChoice.current = null;
      focusChoice(choice);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (
        !(open === "view" ? view : toolbar).current?.contains(
          event.target as Node,
        )
      )
        close();
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (open === "view") {
        close();
        viewTrigger.current?.focus({ preventScroll: true });
      } else close(sort.current?.contains(document.activeElement));
      event.preventDefault();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open !== "view") return;
    const anchor = view.current!;
    const panel = anchor.querySelector("fieldset")!;
    const board = anchor.closest<HTMLElement>(".task-dashboard")!;
    function position() {
      const left = anchor.getBoundingClientRect().left;
      const bounds = board.getBoundingClientRect();
      panel.style.left =
        Math.max(
          bounds.left + 4 - left,
          Math.min(
            0,
            bounds.right - 4 - panel.getBoundingClientRect().width - left,
          ),
        ) + "px";
    }
    position();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(position)
        : undefined;
    observer?.observe(board);
    observer?.observe(panel);
    return () => observer?.disconnect();
  }, [open]);

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    keyboard.current = true;
    const value = (event.target as HTMLElement).dataset.sort as
      Sort | undefined;
    const index = value ? sortTypes.indexOf(value) : -1;
    let next: Sort | undefined;
    switch (event.key) {
      case "ArrowRight":
        next = sortTypes[(index + 1) % 3];
        break;
      case "ArrowLeft":
        next = sortTypes[index < 0 ? 2 : (index + 2) % 3];
        break;
      case "Home":
        next = "default";
        break;
      case "End":
        next = "date";
        break;
      case "Enter":
      case " ":
        if (!value) next = preferences.sort;
        if (event.repeat) {
          event.preventDefault();
          return;
        }
        break;
    }
    if (next) {
      event.preventDefault();
      focusChoice(next);
    }
  }
  function choose(option: Sort) {
    onPreferences({
      sort: option,
      reversed:
        option !== "default" &&
        option === preferences.sort &&
        !preferences.reversed,
    });
  }
  function toggleView() {
    if (open === "view") {
      close();
      return;
    }
    setReservedWidth(open === "sort" ? sort.current!.offsetWidth : 0);
    setOpen("view");
    setRoving(null);
  }
  return (
    <div
      ref={toolbar}
      className="board-toolbar"
      style={
        open === "view" && reservedWidth
          ? ({ "--board-sort-space": reservedWidth + "px" } as CSSProperties)
          : undefined
      }
      onPointerLeave={() => {
        if (
          open === "sort" &&
          !(keyboard.current && sort.current?.contains(document.activeElement))
        )
          close(
            document.activeElement instanceof HTMLElement &&
              !!document.activeElement.dataset.sort,
          );
      }}
    >
      <div
        ref={sort}
        className="task-status-zone board-sort"
        data-placement="filter"
        data-open={open === "sort"}
        onPointerEnter={() => {
          if (open !== "view") setOpen("sort");
        }}
        onPointerDownCapture={() => {
          keyboard.current = false;
        }}
        onBlur={(event) => {
          if (
            keyboard.current &&
            !event.currentTarget.contains(event.relatedTarget)
          )
            close();
        }}
        onKeyDown={handleKey}
      >
        <button
          ref={trigger}
          type="button"
          className={
            "history-filter-button task-status-summary board-tool" +
            (preferences.sort !== "default"
              ? " history-filter-button--active"
              : "")
          }
          aria-label="Sort"
          aria-expanded={open === "sort"}
          aria-controls={open === "sort" ? id + "-sort" : undefined}
          aria-describedby={id + "-sort-state"}
          title={sortState}
          onFocus={(event) => {
            if (
              !skipFocus.current &&
              event.currentTarget.matches(":focus-visible")
            ) {
              keyboard.current = true;
              setOpen("sort");
            }
          }}
          onClick={() => setOpen("sort")}
        >
          <span className="history-filter-icon">
            <ToolIcon name="sort" />
          </span>
          <span className="history-filter-label">Sort</span>
        </button>
        {open === "sort" && (
          <span
            id={id + "-sort"}
            role="toolbar"
            aria-label="Sort tasks"
            aria-orientation="horizontal"
            className="message-label task-status-options board-sort-options"
          >
            {sortTypes.map((option) => {
              const selected = option === preferences.sort;
              return (
                <button
                  type="button"
                  className="task-status-option"
                  key={option}
                  data-sort={option}
                  aria-label={sortNames[option]}
                  aria-pressed={selected}
                  aria-describedby={selected ? id + "-sort-state" : undefined}
                  tabIndex={(roving ?? preferences.sort) === option ? 0 : -1}
                  title={sortDescription(
                    option,
                    selected && !preferences.reversed,
                  )}
                  onFocus={() => setRoving(option)}
                  onClick={() => choose(option)}
                >
                  <ToolIcon name={option} />
                  {sortNames[option]}
                  {option !== "default" && (
                    <span className="board-sort-direction">
                      <ToolIcon name={preferences.reversed ? "up" : "down"} />
                    </span>
                  )}
                </button>
              );
            })}
          </span>
        )}
      </div>
      <div className="board-view" ref={view}>
        <button
          type="button"
          ref={viewTrigger}
          className={
            "history-filter-button board-tool" +
            (viewChanged ? " history-filter-button--active" : "")
          }
          aria-label="View"
          aria-expanded={open === "view"}
          aria-controls={open === "view" ? id + "-view" : undefined}
          aria-describedby={id + "-view-state"}
          onClick={toggleView}
        >
          <span className="history-filter-icon">
            <ToolIcon name="view" />
          </span>
          View
        </button>
        {open === "view" && (
          <fieldset id={id + "-view"} className="board-view-options">
            <legend className="visually-hidden">Board appearance</legend>
            <label className="project-label-option">
              <input
                type="checkbox"
                checked={preferences.compact}
                onChange={(e) => onPreferences({ compact: e.target.checked })}
              />
              Compact view
            </label>
            <label className="project-label-option">
              <input
                type="checkbox"
                checked={preferences.grouped}
                onChange={(e) => onPreferences({ grouped: e.target.checked })}
              />
              Split rows by project
            </label>
            {preferences.grouped && (
              <label className="project-label-option board-subthreads-option">
                <input
                  type="checkbox"
                  checked={preferences.subthreads}
                  onChange={(e) =>
                    onPreferences({ subthreads: e.target.checked })
                  }
                />
                Split by subthread
              </label>
            )}
          </fieldset>
        )}
      </div>
      {scopeTitle !== null && (
        <button
          type="button"
          className="history-filter-button board-tool board-clear-scope"
          title={`Show all threads (currently ${scopeTitle})`}
          onClick={() => {
            close();
            viewTrigger.current?.focus({ preventScroll: true });
            onClearScope();
          }}
        >
          <span className="history-filter-icon">
            <ToolIcon name="clear" />
          </span>
          Clear selection
        </button>
      )}
      <span className="visually-hidden" id={id + "-sort-state"} role="status">
        {sortState}
      </span>
      <span className="visually-hidden" id={id + "-view-state"}>
        {viewState}
      </span>
    </div>
  );
}
