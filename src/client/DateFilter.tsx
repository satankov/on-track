import { localValue, timestampMillis } from "./message-timestamp.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { KeyboardEvent, RefObject, ReactNode } from "react";
import type { DateRange } from "../domain/workspace-search.js";
import { XIcon } from "./XIcon.js";
const noon = (day: number, month: number, year: number) =>
  new Date(year, month, day, 12).getTime();
function atNoon(time: number) {
  return new Date(time).setHours(12, 0, 0, 0);
}
type Days = [number, number];
function localDays([a, b]: Days): DateRange {
  return {
    from: d(a).setHours(0, 0, 0, 0),
    until: d(add(b, 1)).setHours(0, 0, 0, 0),
  };
}

const fmt = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", options);
const longDate = fmt({ month: "long", day: "numeric", year: "numeric" });
const shortDate = fmt({ month: "short", day: "numeric", year: "numeric" });
const month = fmt({ month: "long", year: "numeric" });
const monthName = fmt({ month: "short" });
const d = (t: number) => new Date(t);
const add = (t: number, i: number) =>
  noon(d(t).getDate() + i, d(t).getMonth(), d(t).getFullYear());
const monday = (t: number) => (d(t).getDay() + 6) % 7;
const first = (t: number) => noon(1, d(t).getMonth(), d(t).getFullYear());
const monthShift = (t: number, by: number) => {
  const m = d(t).getMonth() + by,
    y = d(t).getFullYear();
  return noon(Math.min(d(t).getDate(), d(noon(0, m + 1, y)).getDate()), m, y);
};
function rangeText([a, b]: Days, compact = false) {
  if (!compact)
    return a === b
      ? longDate.format(a)
      : longDate.format(a) + " – " + longDate.format(b);
  const year = d(b).getFullYear();
  if (d(a).getFullYear() !== year)
    return shortDate.format(a) + " – " + shortDate.format(b);
  const one = monthName.format(a) + " " + d(a).getDate();
  const suffix = year === new Date().getFullYear() ? "" : ", " + year;
  if (a === b) return one + suffix;
  return (
    one +
    "–" +
    (first(a) === first(b) ? "" : monthName.format(b) + " ") +
    d(b).getDate() +
    suffix
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="3.5" y="5" width="17" height="16" rx="3" />
      <path d="M7.5 3v4m9-4v4m-13 3h17M8 14h.1m3.9 0h.1m3.9 0h.1M8 17.5h.1m3.9 0h.1" />
    </svg>
  );
}
function Calendar({
  applied,
  close,
  commit,
  initialTime,
  opener,
}: {
  applied?: Days;
  close: (focus: boolean) => void;
  commit: (next: Days, time: string) => void;
  initialTime?: string;
  opener: RefObject<HTMLButtonElement | null>;
}) {
  const single = initialTime !== undefined;
  const [time, setTime] = useState(initialTime ?? "");
  const [from, setFrom] = useState(applied?.[0]);
  const [to, setTo] = useState(applied?.[1]);
  const [edge, setEdge] = useState(applied ? "both" : "from");
  const [today] = useState(() => atNoon(Date.now()));
  const [cursor, move] = useState(from ?? today);
  const [over, hover] = useState<number>();
  const panel = useRef<HTMLDivElement>(null),
    focusGrid = useRef(true);
  const start = first(cursor),
    last = add(monthShift(start, 1), -1);
  const cells = Array.from(
    { length: Math.ceil((monday(start) + d(last).getDate()) / 7) * 7 },
    (_, i) => add(start, i - monday(start)),
  );
  const provisional =
    from && edge === "to" && !to && over !== undefined && over >= from
      ? over
      : to;
  const invalidTime =
    single &&
    from !== undefined &&
    timestampMillis(localValue(from, time)) === undefined;
  const ready = !!(from && to && to >= from && !invalidTime);
  useLayoutEffect(() => {
    if (!single) return;
    function position() {
      const anchor = opener.current?.getBoundingClientRect();
      const popup = panel.current;
      if (!anchor || !popup) return;
      popup.style.left =
        Math.max(
          8,
          Math.min(anchor.left, window.innerWidth - popup.offsetWidth - 8),
        ) + "px";
      popup.style.bottom = window.innerHeight - anchor.top + 8 + "px";
      popup.style.maxHeight = Math.max(0, anchor.top - 16) + "px";
    }
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [single, opener]);
  function focusDay() {
    const active = panel.current?.querySelector<HTMLButtonElement>(
      '[data-day][tabindex="0"]',
    );
    active?.focus({ preventScroll: true });
    active?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    focusGrid.current = false;
  }
  useLayoutEffect(() => {
    if (focusGrid.current) focusDay();
  });
  useEffect(() => {
    function away(e: Event) {
      if (!(e.target instanceof Node)) return;
      if (
        !panel.current?.contains(e.target) &&
        !opener.current?.contains(e.target)
      )
        close(false);
    }
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
    };
  }, [close, opener]);
  const select = (t: number) => {
    move(t);
    hover(undefined);
    if (single) {
      setFrom(t);
      setTo(t);
      return;
    }
    if (edge === "editFrom" && to && t <= to) {
      setFrom(t);
      setEdge("both");
      return;
    }
    if (edge === "to" && from && t >= from) {
      setTo(t);
      setEdge("both");
      return;
    }
    setFrom(t);
    setTo(undefined);
    setEdge("to");
  };
  const keys = (e: KeyboardEvent) => {
    const step: Record<string, number> = {
      ArrowDown: 7,
      ArrowUp: -7,
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -monday(cursor),
      End: 6 - monday(cursor),
    };
    if (Object.hasOwn(step, e.key)) move(add(cursor, step[e.key]));
    else if (e.key === "PageUp" || e.key === "PageDown")
      move(
        monthShift(
          cursor,
          (e.key === "PageUp" ? -1 : 1) * (e.shiftKey ? 12 : 1),
        ),
      );
    else return;
    e.preventDefault();
    focusGrid.current = true;
    hover(undefined);
  };
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={single ? "Choose timestamp" : "Filter by message date"}
      className="message-label-popover date-pop"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
      }}
    >
      <div className="dates-pair">
        {single && from !== undefined ? (
          <>
            <button
              type="button"
              aria-pressed="true"
              onClick={() => {
                if (cursor === from) focusDay();
                else {
                  move(from);
                  focusGrid.current = true;
                }
              }}
            >
              <span>Date</span>
              <strong>{shortDate.format(from)}</strong>
            </button>
            <label className="message-time-field">
              <span>Time</span>
              <input
                type="time"
                aria-label="Message time"
                value={time}
                aria-invalid={invalidTime}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
          </>
        ) : (
          (
            [
              ["From", from],
              ["To", to],
            ] as const
          ).map(([name, t], i) => (
            <button
              key={name}
              type="button"
              disabled={!!i && !from}
              aria-pressed={
                i ? edge === "to" : edge === "from" || edge === "editFrom"
              }
              onClick={() => {
                setEdge(i ? "to" : "editFrom");
                move(t ?? from ?? cursor);
                focusGrid.current = true;
              }}
            >
              <span>{name}</span>
              <strong>{t ? shortDate.format(t) : "Select date"}</strong>
            </button>
          ))
        )}
      </div>
      <div className="month-bar">
        <button
          type="button"
          aria-label="Previous month"
          className="project-search-toggle"
          onClick={() => {
            move(monthShift(cursor, -1));
            hover(undefined);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m14 6-6 6 6 6" />
          </svg>
        </button>
        <strong aria-live="polite">{month.format(cursor)}</strong>
        <button
          type="button"
          aria-label="Next month"
          className="project-search-toggle"
          onClick={() => {
            move(monthShift(cursor, 1));
            hover(undefined);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m10 6 6 6-6 6" />
          </svg>
        </button>
      </div>
      <div
        className="days"
        role="group"
        aria-label={month.format(cursor)}
        onMouseLeave={() => hover(undefined)}
      >
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((v) => (
          <span aria-hidden="true" className="weekday" key={v}>
            {v}
          </span>
        ))}
        {cells.map((t) => {
          const chosen = !!from && t >= from && t <= (to ?? from);
          const inside = from && t >= from && t <= (provisional ?? from);
          const isEdge = t === from || t === to;
          return (
            <div
              className="day"
              key={t}
              data-fill={inside || undefined}
              data-start={t === from || undefined}
              data-end={t === (provisional ?? from) || undefined}
            >
              <button
                type="button"
                data-day={d(t).getDate()}
                data-away={first(t) !== start || undefined}
                data-endpoint={isEdge || undefined}
                tabIndex={cursor === t ? 0 : -1}
                aria-label={longDate.format(t)}
                aria-pressed={chosen}
                aria-current={t === today ? "date" : undefined}
                onKeyDown={keys}
                onMouseEnter={() => hover(t)}
                onClick={() => {
                  focusGrid.current = true;
                  select(t);
                }}
              >
                {d(t).getDate()}
              </button>
            </div>
          );
        })}
      </div>
      <p role="status" className="visually-hidden">
        {from && to
          ? rangeText([from, to])
          : from
            ? "From " + longDate.format(from) + ". Choose an end date."
            : "Choose a start date."}
      </p>
      {invalidTime && (
        <span role="alert" className="field-error">
          Choose a valid timestamp.
        </span>
      )}
      <div className="date-actions">
        <button
          type="button"
          className="button button-quiet"
          onClick={() => close(true)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={!ready}
          onClick={() => ready && commit([from, to], time)}
        >
          Apply
        </button>
      </div>
    </div>
  );
}

export function TimestampPicker({
  value,
  original,
  onChange,
  disabled,
}: {
  value: string;
  original?: number;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const instant = timestampMillis(value);
  return (
    <DateControl
      timestamp={{
        original,
        invalid: !!value && instant === undefined,
        time: instant === undefined ? undefined : value.slice(11, 16),
      }}
      days={
        instant === undefined ? undefined : [atNoon(instant), atNoon(instant)]
      }
      disabled={disabled}
      onChange={(days, time) => onChange(days ? localValue(days[0], time) : "")}
    />
  );
}

export function DateFilter({
  range,
  onChange,
  disabled,
  children,
}: {
  range?: DateRange;
  onChange: (range?: DateRange) => void;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <DateControl
      days={range ? [atNoon(range.from), atNoon(range.until - 1)] : undefined}
      onChange={(days) => onChange(days && localDays(days))}
      disabled={disabled}
    >
      {children}
    </DateControl>
  );
}

function DateControl({
  days,
  onChange,
  disabled,
  children,
  timestamp,
}: {
  days?: Days;
  timestamp?: { original?: number; time?: string; invalid: boolean };
  onChange: (days: Days | undefined, time: string) => void;
  disabled: boolean;
  children?: ReactNode;
}) {
  const [openedAt, setOpenedAt] = useState<number>();
  const open = openedAt !== undefined;
  const opener = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  useLayoutEffect(() => {
    if (!open && restore.current) {
      opener.current?.focus();
      restore.current = false;
    }
  }, [open, days]);
  const close = (focus: boolean) => {
    restore.current = focus;
    setOpenedAt(undefined);
  };
  const label = timestamp
    ? timestamp.invalid
      ? "Change invalid timestamp"
      : days
        ? "Change timestamp, " +
          longDate.format(days[0]) +
          " · " +
          timestamp.time
        : "Choose timestamp"
    : days
      ? "Change date filter, " + rangeText(days)
      : "Filter by date";
  const clear = timestamp ? "Clear timestamp" : "Clear date filter";
  const props = {
    ref: opener,
    type: "button" as const,
    "aria-expanded": open,
    "aria-haspopup": "dialog" as const,
    "aria-label": label,
    title: label,
    disabled,
    onClick: () => setOpenedAt(open ? undefined : Date.now()),
  };
  const initial = timestamp?.original ?? openedAt;
  const calendar = open && !disabled && (
    <Calendar
      applied={
        days ??
        (timestamp && initial !== undefined
          ? [atNoon(initial), atNoon(initial)]
          : undefined)
      }
      initialTime={
        timestamp && initial !== undefined
          ? (timestamp.time ?? d(initial).toTimeString().slice(0, 5))
          : undefined
      }
      opener={opener}
      close={close}
      commit={(next, time) => {
        close(true);
        onChange(next, time);
      }}
    />
  );
  return (
    <div
      className={timestamp ? "rail-tools composer-date" : "rail-tools"}
      data-dates={!!days}
    >
      {timestamp ? (
        !days &&
        !timestamp.invalid && (
          <button {...props} className="composer-icon-button rail-calendar">
            <CalendarIcon />
          </button>
        )
      ) : (
        <div className="search-tools">
          {children}
          {!days && (
            <button {...props} className="new-project-button rail-calendar">
              <CalendarIcon />
            </button>
          )}
        </div>
      )}
      {(days || timestamp?.invalid) && (
        <div className="board-toolbar selection">
          <div
            role="group"
            aria-label={timestamp ? "Active timestamp" : "Active date filter"}
            className="history-filter-button board-tool board-clear-scope range-pill"
          >
            <button {...props} className="change-range">
              <CalendarIcon />
              <span>
                {days
                  ? rangeText(days, true) +
                    (timestamp ? " · " + timestamp.time : "")
                  : "Invalid timestamp"}
              </span>
            </button>
            <button
              type="button"
              className="drop-range"
              aria-label={clear}
              title={clear}
              disabled={disabled}
              onClick={() => {
                close(true);
                onChange(undefined, "");
              }}
            >
              <XIcon />
            </button>
          </div>
        </div>
      )}
      {calendar && timestamp
        ? createPortal(
            <div className="rail-tools timestamp-popup">{calendar}</div>,
            document.body,
          )
        : calendar}
    </div>
  );
}
