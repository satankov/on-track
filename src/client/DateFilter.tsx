import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  opener,
}: {
  applied?: Days;
  close: (focus: boolean) => void;
  commit: (next: Days) => void;
  opener: RefObject<HTMLButtonElement | null>;
}) {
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
  const ready = !!(from && to && to >= from);
  useLayoutEffect(() => {
    if (focusGrid.current) {
      const active = panel.current?.querySelector<HTMLButtonElement>(
        '[data-day][tabindex="0"]',
      );
      active?.focus({ preventScroll: true });
      active?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      focusGrid.current = false;
    }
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
      aria-label="Filter by message date"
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
        {(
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
        ))}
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
        {ready
          ? rangeText([from, to])
          : from
            ? "From " + longDate.format(from) + ". Choose an end date."
            : "Choose a start date."}
      </p>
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
          onClick={() => ready && commit([from, to])}
        >
          Apply
        </button>
      </div>
    </div>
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
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  useLayoutEffect(() => {
    if (!open && restore.current) {
      opener.current?.focus();
      restore.current = false;
    }
  }, [open, range]);
  const close = (focus: boolean) => {
    restore.current = focus;
    setOpen(false);
  };
  const days: Days | undefined = range
    ? [atNoon(range.from), atNoon(range.until - 1)]
    : undefined;
  const label = days
    ? "Change date filter, " + rangeText(days)
    : "Filter by date";
  const props = {
    ref: opener,
    type: "button" as const,
    "aria-expanded": open,
    "aria-haspopup": "dialog" as const,
    "aria-label": label,
    title: label,
    disabled,
    onClick: () => setOpen(!open),
  };
  return (
    <div className="rail-tools" data-dates={!!days}>
      <div className="search-tools">
        {children}
        {!days && (
          <button {...props} className="new-project-button rail-calendar">
            <CalendarIcon />
          </button>
        )}
      </div>
      {days && (
        <div className="board-toolbar selection">
          <div
            role="group"
            aria-label="Active date filter"
            className="history-filter-button board-tool board-clear-scope range-pill"
          >
            <button {...props} className="change-range">
              <CalendarIcon />
              <span>{rangeText(days, true)}</span>
            </button>
            <button
              type="button"
              className="drop-range"
              aria-label="Clear date filter"
              title="Clear date filter"
              disabled={disabled}
              onClick={() => {
                close(true);
                onChange();
              }}
            >
              <XIcon />
            </button>
          </div>
        </div>
      )}
      {open && !disabled && (
        <Calendar
          applied={days}
          opener={opener}
          close={close}
          commit={(next) => {
            close(true);
            onChange(localDays(next));
          }}
        />
      )}
    </div>
  );
}
