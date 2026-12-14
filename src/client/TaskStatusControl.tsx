import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import {
  TASK_STATUSES,
  TASK_STATUS_NAMES,
  type TaskStatus,
} from "../domain/task-status.js";
import { additiveModifier, isApplePlatform } from "./history-filters.js";
import { TaskStatusGlyph } from "./TaskStatusGlyph.js";

type MessageProps = {
  placement: "message" | "panel";
  status: TaskStatus | null;
  onChange?: (next: TaskStatus | null) => void;
  busy?: boolean;
};
type FilterProps = {
  selected: readonly TaskStatus[];
  count: number;
  onSelect: (status: TaskStatus | "tasks", additive: boolean) => void;
  describedBy?: string;
  triggerRef?: Ref<HTMLButtonElement>;
};
type SwitchProps =
  | (MessageProps & Required<Pick<MessageProps, "onChange">>)
  | (FilterProps & { placement: "filter" });

export function TaskStatusControl(props: MessageProps) {
  if (props.placement === "message" && !props.status) return null;
  if (props.onChange)
    return <StatusSwitch {...props} onChange={props.onChange} />;
  if (!props.status) return null;
  const name = TASK_STATUS_NAMES[props.status];
  return (
    <span className="task-status-zone" role="listitem" data-placement="message">
      <span
        className="message-label task-status-summary task-status-static"
        title={name}
      >
        <TaskStatusGlyph name={props.status} />
        <span className="visually-hidden">{name}</span>
      </span>
    </span>
  );
}

export function TaskStatusFilter(props: FilterProps) {
  return <StatusSwitch {...props} placement="filter" />;
}

function layoutSwitch(zone: HTMLElement) {
  const face = zone.querySelector<HTMLElement>(".task-status-options");
  const trigger = zone.querySelector<HTMLElement>(".task-status-summary");
  if (!face || zone.dataset.placement === "filter") return;
  const selected = face.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (selected) {
    face.style.setProperty("--thumb-x", selected.offsetLeft + "px");
    face.style.setProperty("--thumb-width", selected.offsetWidth + "px");
  }
  const labels = zone.parentElement;
  if (zone.dataset.placement !== "message" || !labels || !trigger) return;

  // Measure the compact row before reserving space for the revealed choices.
  // On a full line use the free gutter and preserve the positions of the other labels.
  zone.style.removeProperty("--inline-width");
  zone.style.removeProperty("--face-x");
  zone.removeAttribute("data-opens-left");
  const mark = trigger.getBoundingClientRect();
  let end = mark.right;
  for (const label of labels.querySelectorAll(":scope > .message-label")) {
    const box = label.getBoundingClientRect();
    if (box.top < mark.bottom && box.bottom > mark.top)
      end = Math.max(end, box.right);
  }
  const width = face.getBoundingClientRect().width;
  if (end + width - mark.width <= labels.getBoundingClientRect().right + 0.5) {
    zone.style.setProperty("--inline-width", face.offsetWidth + "px");
    return;
  }
  const history = zone.closest(".history")?.getBoundingClientRect();
  if (!history || !trigger.offsetWidth || !mark.width) return;
  const left = mark.right - width;
  const x =
    left >= history.left + 4
      ? left
      : Math.min(mark.left, history.right - width - 4);
  const shift = Math.max(history.left + 4, x) - mark.left;
  zone.style.setProperty(
    "--face-x",
    (shift * trigger.offsetWidth) / mark.width + "px",
  );
  zone.toggleAttribute("data-opens-left", shift < 0);
}

type Option = TaskStatus | "clear";

function StatusSwitch(props: SwitchProps) {
  const { placement } = props;
  const inRail = placement === "filter";
  const inPicker = placement === "panel";
  const selected = inRail ? props.selected : props.status ? [props.status] : [];
  const busy = !inRail && props.busy;
  const entry =
    TASK_STATUSES.find((status) => selected.includes(status)) ?? "todo";
  const zoneRef = useRef<HTMLSpanElement>(null);
  const choicesRef = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const open = inPicker || expanded;
  const [roving, setRoving] = useState<Option | null>(null);
  const hovering = useRef(false);
  const keyboardOwner = useRef(false);
  const pointerDown = useRef(false);
  const hoverOrigin = useRef<{ x: number; y: number } | null>(null);
  const focusOnOpen = useRef<Option | null>(null);
  const restoreTrigger = useRef(false);
  const ignoreFocus = useRef(false);

  function focusOption(value: Option) {
    choicesRef.current
      ?.querySelector<HTMLButtonElement>('[data-value="' + value + '"]')
      ?.focus({ preventScroll: true });
  }
  function reveal(focus: Option | null) {
    if (focus) {
      keyboardOwner.current = true;
      if (open) focusOption(focus);
      else focusOnOpen.current = focus;
    }
    if (!open) setExpanded(true);
  }
  function fold(restore: boolean) {
    restoreTrigger.current = restore;
    keyboardOwner.current = false;
    focusOnOpen.current = null;
    hoverOrigin.current = null;
    setRoving(null);
    setExpanded(false);
  }

  useLayoutEffect(() => {
    const zone = zoneRef.current;
    if (!zone) return;
    if (open) {
      layoutSwitch(zone);
      if (focusOnOpen.current) {
        const next = focusOnOpen.current;
        focusOnOpen.current = null;
        focusOption(next);
      } else if (
        roving === "clear" &&
        !selected.length &&
        document.activeElement === document.body
      ) {
        focusOption(entry);
      }
    } else if (restoreTrigger.current) {
      restoreTrigger.current = false;
      ignoreFocus.current = true;
      zone
        .querySelector<HTMLButtonElement>(".task-status-summary")
        ?.focus({ preventScroll: true });
      ignoreFocus.current = false;
    }
  });

  useLayoutEffect(() => {
    const zone = zoneRef.current;
    return () => {
      if (!zone?.contains(document.activeElement)) return;
      if (placement === "filter") {
        const all = zone.parentElement?.querySelector<HTMLButtonElement>(
          ":scope > .history-filter-button",
        );
        // Navigation can remove the entire rail in the same commit.
        queueMicrotask(() => {
          if (all?.isConnected && document.activeElement === document.body)
            all.focus({ preventScroll: true });
        });
        return;
      }
      const nextLabel =
        placement === "panel"
          ? zone
              .closest(".message-label-popover")
              ?.querySelector<HTMLInputElement>(
                'input[type="checkbox"]:not(:disabled)',
              )
          : null;
      const labelAction = zone
        .closest(".message-row")
        ?.querySelector<HTMLButtonElement>(
          'button[aria-label="Change labels"]',
        );
      (nextLabel ?? labelAction)?.focus({ preventScroll: true });
    };
  }, [placement]);

  useEffect(() => {
    if (!open) return;
    const zone = zoneRef.current!;
    const reposition = () => layoutSwitch(zone);
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(reposition);
    if (zone.parentElement && !inRail) observer?.observe(zone.parentElement);
    window.addEventListener("resize", reposition);
    function dismissHover(event: globalThis.KeyboardEvent) {
      if (
        inPicker ||
        event.key !== "Escape" ||
        event.defaultPrevented ||
        !hovering.current ||
        zone.contains(event.target as Node)
      )
        return;
      event.preventDefault();
      fold(false);
    }
    document.addEventListener("keydown", dismissHover);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", reposition);
      document.removeEventListener("keydown", dismissHover);
    };
  }, [open, inRail, inPicker]);

  function choose(
    value: Option | "tasks",
    event: { ctrlKey: boolean; metaKey: boolean },
  ) {
    if (busy) return;
    if (props.placement === "filter") {
      if (value !== "clear")
        props.onSelect(
          value,
          additiveModifier(
            event,
            isApplePlatform(navigator.platform || navigator.userAgent),
          ),
        );
    } else if (value !== "tasks") {
      const next = value === "clear" ? null : value;
      if (next !== props.status) props.onChange(next);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    keyboardOwner.current = true;
    pointerDown.current = false;
    if (event.key === "Escape" && open && !inPicker) {
      event.preventDefault();
      event.stopPropagation();
      fold(true);
      return;
    }
    const target = event.target as HTMLButtonElement;
    const value = target.dataset.value as Option | undefined;
    if ((event.key === "Enter" || event.key === " ") && (value || inRail)) {
      event.preventDefault();
      if (!event.repeat) choose(value ?? "tasks", event);
      return;
    }
    const items: Option[] = [...TASK_STATUSES];
    if (!inRail && selected.length) items.push("clear");
    const index = value ? items.indexOf(value) : -1;
    const next = (
      {
        ArrowRight: (index + 1) % items.length,
        ArrowLeft:
          index < 0
            ? items.length - 1
            : (index + items.length - 1) % items.length,
        Home: 0,
        End: items.length - 1,
      } as Record<string, number>
    )[event.key];
    if (next !== undefined) {
      event.preventDefault();
      reveal(items[next]!);
    }
  }

  const initialTab =
    roving === "clear" && !selected.length ? entry : (roving ?? entry);
  const familyPressed =
    selected.length === TASK_STATUSES.length
      ? true
      : selected.length > 0
        ? "mixed"
        : false;
  const filterNames =
    inRail && familyPressed === "mixed"
      ? TASK_STATUSES.filter((status) => selected.includes(status)).map(
          (status) => TASK_STATUS_NAMES[status],
        )
      : [];
  const summaryName = inRail
    ? [
        "Tasks",
        ...(filterNames.length ? [filterNames.join(" or ")] : []),
        props.count,
      ].join(", ")
    : props.status
      ? "Change task status, " + TASK_STATUS_NAMES[props.status]
      : undefined;
  return (
    <span
      className="task-status-zone"
      data-placement={placement}
      data-open={open}
      role={placement === "message" ? "listitem" : undefined}
      aria-busy={busy || undefined}
      ref={zoneRef}
      onPointerEnter={(event) => {
        if (inPicker) return;
        hovering.current = true;
        if (!open && !inRail)
          hoverOrigin.current = { x: event.clientX, y: event.clientY };
        reveal(null);
      }}
      onPointerMove={(event) => {
        const origin = hoverOrigin.current;
        if (
          origin &&
          Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 4
        )
          hoverOrigin.current = null;
      }}
      onPointerDownCapture={() => {
        keyboardOwner.current = false;
        pointerDown.current = true;
      }}
      onPointerUpCapture={() => {
        pointerDown.current = false;
      }}
      onPointerCancel={() => {
        pointerDown.current = false;
      }}
      onPointerLeave={() => {
        if (inPicker) return;
        hovering.current = false;
        pointerDown.current = false;
        if (
          !keyboardOwner.current ||
          !zoneRef.current?.contains(document.activeElement)
        )
          fold(!!choicesRef.current?.contains(document.activeElement));
      }}
      onBlur={(event) => {
        if (inPicker || event.currentTarget.contains(event.relatedTarget))
          return;
        if (keyboardOwner.current || !hovering.current) fold(false);
      }}
      onKeyDown={onKeyDown}
    >
      {!inPicker && (
        <button
          type="button"
          ref={inRail ? props.triggerRef : undefined}
          className={
            (inRail
              ? "history-filter-button" +
                (selected.length ? " history-filter-button--active" : "")
              : "message-label") + " task-status-summary"
          }
          data-task-filter-trigger={inRail ? "" : undefined}
          aria-label={summaryName}
          aria-expanded={open}
          aria-pressed={inRail ? familyPressed : undefined}
          aria-controls={open ? id : undefined}
          aria-describedby={inRail ? props.describedBy : undefined}
          aria-hidden={(open && !inRail) || undefined}
          tabIndex={open && !inRail ? -1 : 0}
          onFocus={() => {
            if (!ignoreFocus.current && !pointerDown.current) {
              keyboardOwner.current = true;
              reveal(inRail ? null : entry);
            }
          }}
          onClick={(event) => {
            if (inRail) choose("tasks", event);
            reveal(!inRail && event.detail === 0 ? entry : null);
          }}
        >
          {inRail ? (
            <>
              <span className="history-filter-icon">
                <TaskStatusGlyph name="tasks" />
              </span>
              <span className="history-filter-label">Tasks</span>
              <span className="history-filter-count">{props.count}</span>
            </>
          ) : (
            props.status && <TaskStatusGlyph name={props.status} />
          )}
        </button>
      )}
      {open && (
        <span
          ref={choicesRef}
          id={id}
          role="toolbar"
          aria-orientation="horizontal"
          className="message-label task-status-options"
          aria-label={inRail ? "Filter tasks" : "Task status"}
          data-picked={selected.length ? "" : undefined}
          onFocus={(event) => {
            const button = event.target as HTMLButtonElement;
            setRoving(button.dataset.value as Option);
            if (!pointerDown.current) keyboardOwner.current = true;
          }}
          onClickCapture={(event) => {
            // A click on the original icon only reveals it. A choice can occupy
            // those same pixels once the strip opens.
            if (!hoverOrigin.current || event.detail === 0) return;
            hoverOrigin.current = null;
            event.stopPropagation();
            focusOption(entry);
            keyboardOwner.current = false;
          }}
        >
          {!inRail && <span aria-hidden="true" className="task-status-thumb" />}
          {TASK_STATUSES.map((status) => (
            <button
              type="button"
              className="task-status-option"
              key={status}
              data-value={status}
              aria-pressed={selected.includes(status)}
              aria-disabled={busy || undefined}
              tabIndex={initialTab === status ? 0 : -1}
              onClick={(event) => choose(status, event)}
            >
              <TaskStatusGlyph name={status} />
              <span>{TASK_STATUS_NAMES[status]}</span>
            </button>
          ))}
          {!inRail && selected.length > 0 && (
            <button
              type="button"
              data-value="clear"
              className="task-status-clear"
              title="Clear task status"
              aria-label="Clear task status"
              aria-disabled={busy || undefined}
              tabIndex={initialTab === "clear" ? 0 : -1}
              onClick={(event) => choose("clear", event)}
            >
              <TaskStatusGlyph name="clear" />
            </button>
          )}
        </span>
      )}
    </span>
  );
}
